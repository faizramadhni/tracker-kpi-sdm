import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";
import { detectStaleRun } from "@/lib/fgd-ai-v2-foundation";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";
import {
  getAnalysisRunById,
  getRunCheckpoints,
  ratifyAnalysisRun,
  recoverStaleRuns,
  setActiveAnalysisVersion,
  updateRunStatus,
} from "@/lib/fgd-analysis-run-store";
import { runSystem1Worker } from "@/lib/fgd-system1-pipeline";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role);
  if (!perms.canViewRuns) {
    return NextResponse.json(
      { error: "Akses ditolak: peran Anda tidak memiliki izin melihat analisis FGD." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const runId = Number(id || 0);
  if (!runId) {
    return NextResponse.json({ error: "ID run tidak valid." }, { status: 400 });
  }

  const run = await getAnalysisRunById(runId);
  if (!run) {
    return NextResponse.json({ error: "Run analisis tidak ditemukan." }, { status: 404 });
  }

  const excluded = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
    [run.session_id, user.userId]
  );
  if (excluded) {
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  if (perms.requiresSessionAssignment) {
    const assigned = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_session_access WHERE session_id = ? AND user_id = ?",
      [run.session_id, user.userId]
    );
    if (!assigned) {
      return NextResponse.json(
        { error: "Akses ditolak: sesi ini di luar penugasan Anda." },
        { status: 403 }
      );
    }
  }

  const checkpoints = await getRunCheckpoints(runId);
  const reconciledFindings = await queryAll(
    `SELECT id, aspect_code, secondary_aspect_code, theme_label, subtheme_label,
            is_sdm_authority, issue_indication, employee_experience, expressed_expectation,
            proposed_improvement, preliminary_hypothesis, contradiction_flag,
            evidence_json, contradicting_evidence_json, evidence_strength,
            analytical_confidence, uncertainty_notes, finding_status,
            discussion_depth_score, is_ai_priority, ai_priority_rank, ai_priority_rationale
     FROM fgd_system1_findings
     WHERE run_id = ? AND finding_scope = 'RECONCILED'
     ORDER BY is_ai_priority DESC, ai_priority_rank ASC, discussion_depth_score DESC, id ASC`,
    [runId]
  );
  const participantVotes = await queryAll(
    `SELECT theme_category, cards_green, cards_yellow, cards_blue, stickers, tradeoff_votes
     FROM fgd_theme_votes
     WHERE session_id = ?`,
    [run.session_id]
  );
  const system2Verifications = await queryAll(
    `SELECT * FROM fgd_system2_verifications
     WHERE run_id = ?
     ORDER BY is_top_priority DESC, prominence_score DESC, id ASC`,
    [runId]
  );
  const reviewLogs = await queryAll(
    `SELECT * FROM fgd_system2_review_logs
     WHERE run_id = ?
     ORDER BY id DESC`,
    [runId]
  );
  const isStale = detectStaleRun({
    status: run.status,
    lastHeartbeatAt: run.last_heartbeat_at,
    lockedAt: run.locked_at,
  });
  return NextResponse.json({
    run: { ...run, is_stale: isStale },
    permissions: perms,
    checkpoints,
    reconciledFindings,
    system2Verifications,
    reviewLogs,
    participantVotes,
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role);

  const { id } = await context.params;
  const runId = Number(id || 0);
  if (!runId) {
    return NextResponse.json({ error: "ID run tidak valid." }, { status: 400 });
  }

  const run = await getAnalysisRunById(runId);
  if (!run) {
    return NextResponse.json({ error: "Run analisis tidak ditemukan." }, { status: 404 });
  }

  const excluded = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
    [run.session_id, user.userId]
  );
  if (excluded) {
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const action = String(body.action || "").toLowerCase();

    if (["pause", "cancel", "recover", "resume"].includes(action) && !perms.canControlRun) {
      return NextResponse.json(
        { error: "Akses ditolak: peran Anda tidak berwenang mengontrol eksekusi analisis." },
        { status: 403 }
      );
    }

    if (action === "set_active" && !perms.canSetActiveVersion) {
      return NextResponse.json(
        { error: "Akses ditolak: peran Anda tidak berwenang menetapkan versi aktif." },
        { status: 403 }
      );
    }

    if (["review_s2", "ratify"].includes(action) && !perms.canReviewAndRatify) {
      return NextResponse.json(
        { error: "Akses ditolak: hanya Super Admin, Admin SDM, atau Pimpinan yang berwenang meninjau dan mengesahkan hasil FGD." },
        { status: 403 }
      );
    }

    if (action === "request_reanalysis" && !perms.canRequestReanalysis) {
      return NextResponse.json(
        { error: "Akses ditolak: peran Anda tidak berwenang meminta analisis ulang." },
        { status: 403 }
      );
    }

    if (action === "pause" && run.status === "RUNNING") {
      await updateRunStatus({ runId, status: "PAUSED" });
    } else if (action === "cancel" && ["PENDING", "RUNNING", "PAUSED"].includes(run.status)) {
      await updateRunStatus({ runId, status: "CANCELLED" });
    } else if (action === "recover") {
      await recoverStaleRuns();
    } else if (action === "resume" && ["PAUSED", "FAILED", "RUNNING"].includes(run.status)) {
      if (run.status === "RUNNING") {
        await recoverStaleRuns();
        const refreshed = await getAnalysisRunById(runId);
        if (!refreshed || refreshed.status === "RUNNING") {
          return NextResponse.json(
            { error: "Run masih aktif diproses oleh worker." },
            { status: 409 }
          );
        }
      }
      await updateRunStatus({ runId, status: "PENDING", errorMessage: null });
      const flagRow = await queryOne<{ value: string }>(
        "SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'"
      );
      if (flagRow?.value === "1" && process.env.AI_API_KEY) {
        void runSystem1Worker({ runId, apiKey: process.env.AI_API_KEY });
      }
    } else if (action === "set_active") {
      await setActiveAnalysisVersion(run.session_id, runId);
    } else if (action === "review_s2") {
      const verificationId = Number(body.verification_id || 0);
      const nextStatus = String(body.human_review_status || "").trim().toUpperCase();
      if (!verificationId || !["DRAF", "DISETUJUI", "DIKOREKSI", "DITOLAK"].includes(nextStatus)) {
        return NextResponse.json(
          { error: "verification_id dan human_review_status (DRAF|DISETUJUI|DIKOREKSI|DITOLAK) wajib valid." },
          { status: 400 }
        );
      }
      const existingVerif = await queryOne<{
        id: number;
        human_review_status: string;
        root_cause_analysis: string | null;
        recommended_action: string | null;
      }>(
        "SELECT id, human_review_status, root_cause_analysis, recommended_action FROM fgd_system2_verifications WHERE id = ? AND run_id = ? LIMIT 1",
        [verificationId, runId]
      );
      if (!existingVerif) {
        return NextResponse.json(
          { error: "Verifikasi System 2 tidak ditemukan pada run ini." },
          { status: 404 }
        );
      }
      const reviewNotes = body.human_review_notes !== undefined ? String(body.human_review_notes || "").trim() || null : null;
      const flaggedRecheck = body.evidence_recheck_flagged ? 1 : 0;
      const updatedRca =
        body.root_cause_analysis !== undefined
          ? String(body.root_cause_analysis || "").trim() || null
          : existingVerif.root_cause_analysis;
      const updatedRec =
        body.recommended_action !== undefined
          ? String(body.recommended_action || "").trim() || null
          : existingVerif.recommended_action;

      await execute(
        `UPDATE fgd_system2_verifications
         SET human_review_status = ?,
             human_review_notes = ?,
             evidence_recheck_flagged = ?,
             root_cause_analysis = ?,
             recommended_action = ?,
             reviewed_by = ?,
             reviewed_at = NOW()
         WHERE id = ? AND run_id = ?`,
        [
          nextStatus,
          reviewNotes,
          flaggedRecheck,
          updatedRca,
          updatedRec,
          user.userId,
          verificationId,
          runId,
        ]
      );

      await execute(
        `INSERT INTO fgd_system2_review_logs
         (verification_id, run_id, run_version, reviewer_id, reviewer_name, reviewer_role, previous_status, new_status, review_notes, flagged_recheck)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          verificationId,
          runId,
          run.version_number,
          user.userId,
          user.name,
          user.role,
          existingVerif.human_review_status,
          nextStatus,
          reviewNotes,
          flaggedRecheck,
        ]
      );
    } else if (action === "ratify") {
      if (run.status !== "COMPLETED") {
        return NextResponse.json(
          { error: "Pengesahan hanya dapat dilakukan pada versi analisis yang sudah COMPLETED." },
          { status: 400 }
        );
      }
      const nextRatification = String(body.ratification_status || "DISAHKAN").trim().toUpperCase();
      if (nextRatification !== "DISAHKAN" && nextRatification !== "DITOLAK_PENGESAHAN") {
        return NextResponse.json(
          { error: "ratification_status harus DISAHKAN atau DITOLAK_PENGESAHAN." },
          { status: 400 }
        );
      }
      const ratNotes = body.ratification_notes ? String(body.ratification_notes).trim() : null;
      await ratifyAnalysisRun({
        runId,
        ratificationStatus: nextRatification,
        ratifiedBy: user.userId,
        ratifiedByRole: user.role,
        notes: ratNotes,
      });
    } else if (action === "request_reanalysis") {
      const reason = String(body.reason || "Permintaan analisis ulang oleh reviewer/pimpinan.").trim();
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_REANALYSIS_REQUEST",
        entityId: runId,
        summary: `Permintaan analisis ulang untuk versi v${run.version_number} sesi #${run.session_id} oleh ${user.role}`,
        reason,
      });
    } else {
      return NextResponse.json(
        { error: "Aksi tidak valid atau tidak sesuai dengan status run saat ini." },
        { status: 400 }
      );
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "FGD_ANALYSIS_RUN",
      entityId: runId,
      summary: `Aksi '${action}' pada run analisis v${run.version_number} sesi #${run.session_id}`,
    });

    const updated = await getAnalysisRunById(runId);
    return NextResponse.json({ ok: true, run: updated });
  } catch (err) {
    console.error("Update FGD analysis run error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui status run analisis." },
      { status: 500 }
    );
  }
}
