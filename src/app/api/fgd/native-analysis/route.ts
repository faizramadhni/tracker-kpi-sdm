import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryAll, queryOne, resolveActiveSurveyPeriodKey, withTransaction } from "@/lib/db";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";
import { runNativeSystem1 } from "@/lib/fgd-native-system1";
import { runNativeSystem2 } from "@/lib/fgd-native-system2";
import {
  listNativeSystem1Runs,
  persistNativeSystem1Run,
  promoteNativeS2ToQualitativeTheme,
} from "@/lib/fgd-native-persistence";

async function executeNativeAnalysisForSession(
  sessionId: number,
  user: { userId: number; name: string; role: string },
  isPost: boolean
) {
  const excluded = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
    [sessionId, user.userId]
  );
  if (excluded) {
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  const perms = getFgdV2Permissions(user.role as Parameters<typeof getFgdV2Permissions>[0]);
  if (!perms.canViewRuns) {
    return NextResponse.json(
      { error: "Akses ditolak untuk peran Anda." },
      { status: 403 }
    );
  }
  if (perms.requiresSessionAssignment) {
    const assigned = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_session_access WHERE session_id = ? AND user_id = ?",
      [sessionId, user.userId]
    );
    if (!assigned) {
      return NextResponse.json(
        { error: "Akses ditolak: sesi ini di luar penugasan Anda." },
        { status: 403 }
      );
    }
  }

  const transcript = await queryOne<{ id: number; version: number }>(
    `SELECT id, COALESCE(version, 1) as version
     FROM fgd_transcripts
     WHERE session_id = ? AND COALESCE(is_current, 1) = 1
     ORDER BY id DESC LIMIT 1`,
    [sessionId]
  );
  if (!transcript) {
    return NextResponse.json(
      { error: "Transkrip sesi ini belum tersedia." },
      { status: 404 }
    );
  }

  const segments = await queryAll<{ seq: number; text: string }>(
    "SELECT seq, text FROM fgd_transcript_segments WHERE transcript_id = ? ORDER BY seq ASC",
    [transcript.id]
  );

  const manualRows = await queryAll<{ theme_category: string }>(
    `SELECT DISTINCT theme_category
     FROM fgd_qualitative_themes
     WHERE session_id = ? AND source_type = 'MANUAL' AND deleted_at IS NULL`,
    [sessionId]
  );

  const result = runNativeSystem1({
    sessionId,
    transcriptId: transcript.id,
    transcriptVersion: Number(transcript.version),
    segments,
    existingManualThemeNames: manualRows.map((m) => m.theme_category),
  });

  const s2Result = runNativeSystem2({
    sessionId,
    transcriptId: transcript.id,
    transcriptVersion: Number(transcript.version),
    anonymizedSegments: segments,
    nativeSystem1Result: result,
    unclassifiedSegments: segments.filter((seg) =>
      result.segmentOutcomes.some(
        (o) => o.segmentSeq === seg.seq && o.status === "UNCLASSIFIED"
      )
    ),
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: await (async () => {
      const aggRows = await queryAll<
        RowDataPacket & {
          dimension: string;
          respondent_count: number;
          avg_csi: number | null;
          satisfied_pct: number | null;
        }
      >(
        `SELECT dimension, respondent_count, avg_csi, satisfied_pct
         FROM survey_aggregate_results
         WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
           AND LOWER(dimension) NOT IN ('keseluruhan', 'overall', 'total')`
      );
      if (aggRows.length === 0) return null;
      const periodKey = await resolveActiveSurveyPeriodKey("P1");
      const minSetting = await queryOne<RowDataPacket & { value: string | null }>(
        "SELECT value FROM system_settings WHERE `key` = 'min_respondent_threshold'"
      );
      const minCellN = Math.max(5, Number(minSetting?.value || 5) || 5);
      const itemRows = await queryAll<
        RowDataPacket & {
          q_code: string;
          dimension: string;
          valid_n: number;
          total_respondents: number;
          avg_score: number | null;
          satisfied_pct: number | null;
        }
      >(
        `SELECT q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct
         FROM survey_item_aggregates
         WHERE round = 'P1' AND unit_id IS NULL AND period_key = ?
         ORDER BY q_code ASC`,
        [periodKey]
      );
      return {
        round: "P1" as const,
        periodKey,
        periodLabel: `Survei P1 (${periodKey})`,
        scopeType: "YAYASAN" as const,
        unitId: null,
        minCellN,
        totalRespondents: Math.max(...aggRows.map((a) => Number(a.respondent_count || 0)), 0),
        aspects: aggRows.map((a) => ({
          dimension: a.dimension,
          respondentCount: Number(a.respondent_count || 0),
          avgCsiPct: a.avg_csi !== null ? Number(a.avg_csi) : null,
          satisfiedPct: a.satisfied_pct !== null ? Number(a.satisfied_pct) : null,
        })),
        itemsQ1ToQ25: itemRows.map((it) => ({
          qCode: it.q_code,
          dimension: it.dimension,
          validN: Number(it.valid_n || 0),
          totalRespondents: Number(it.total_respondents || 0),
          avgScore: it.avg_score !== null ? Number(it.avg_score) : null,
          satisfiedPct: it.satisfied_pct !== null ? Number(it.satisfied_pct) : null,
        })),
      };
    })(),
    crossSessionFindings: null,
  });

  let persistedRun: { runId: number; runUuid: string; versionNumber: number; reused: boolean } | null = null;
  if (isPost) {
    persistedRun = await persistNativeSystem1Run({
      result,
      s2Result,
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
    });
  }
  const history = await listNativeSystem1Runs(sessionId);

  // Redact raw quotes/unclassified text for PIMPINAN (who cannot view raw transcript)
  const safeResult = perms.canViewUnredactedQuotes
    ? result
    : {
        ...result,
        reconciledThemes: result.reconciledThemes.map((t) => ({
          ...t,
          positiveQuotes: [],
          problemQuotes: [],
          suggestionQuotes: [],
          expectationQuotes: [],
          allEvidenceQuotes: [],
        })),
      };
  const safeS2 = perms.canViewUnredactedQuotes
    ? s2Result
    : {
        ...s2Result,
        verificationsDetailed: s2Result.verificationsDetailed.map((v) => ({
          ...v,
          supportingEvidence: [],
          contradictingEvidence: [],
          contextualEvidence: [],
          rca: {
            ...v.rca,
            symptom: "[Kutipan disamarkan untuk peran Agregat/Pimpinan]",
            participantProposals: [],
          },
        })),
      };

  return NextResponse.json({
    ok: true,
    result: safeResult,
    s2Result: safeS2,
    persistedRun,
    history,
  });
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const sessionId = Number(new URL(req.url).searchParams.get("session_id") || 0);
  if (!sessionId) {
    return NextResponse.json({ error: "Parameter session_id wajib diisi." }, { status: 400 });
  }

  return executeNativeAnalysisForSession(sessionId, user, false);
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const sessionId = Number(body.session_id || 0);
    if (!sessionId) {
      return NextResponse.json({ error: "session_id wajib diisi." }, { status: 400 });
    }
    return executeNativeAnalysisForSession(sessionId, user, true);
  } catch (err) {
    console.error("Native System 1 error:", err);
    return NextResponse.json(
      { error: "Gagal menjalankan Native System 1." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role as Parameters<typeof getFgdV2Permissions>[0]);
  try {
    const body = await req.json();
    const action = String(body.action || "").trim().toUpperCase();
    const runId = Number(body.run_id || 0);
    if (!runId) {
      return NextResponse.json({ error: "run_id wajib diisi." }, { status: 400 });
    }

    const run = await queryOne<RowDataPacket & { id: number; session_id: number; version_number: number; ratification_status: string }>(
      "SELECT id, session_id, version_number, ratification_status FROM fgd_analysis_runs WHERE id = ? AND analysis_source = 'NATIVE'",
      [runId]
    );
    if (!run) {
      return NextResponse.json({ error: "Versi Native System 1 tidak ditemukan." }, { status: 404 });
    }

    if (action === "REVIEW_FINDING") {
      if (!perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak review temuan." }, { status: 403 });
      }
      const findingId = Number(body.finding_id || 0);
      const newStatus = String(body.new_status || "").trim().toUpperCase();
      if (!findingId || !["DISETUJUI", "DIKOREKSI", "DITOLAK"].includes(newStatus)) {
        return NextResponse.json({ error: "finding_id dan new_status (DISETUJUI/DIKOREKSI/DITOLAK) wajib diisi." }, { status: 400 });
      }
      await withTransaction(async (conn) => {
        const [rows] = await conn.execute<RowDataPacket[]>(
          "SELECT human_review_status FROM fgd_system1_findings WHERE id = ? AND run_id = ?",
          [findingId, runId]
        );
        const prev = String(rows[0]?.human_review_status || "DRAF");
        await conn.execute(
          `UPDATE fgd_system1_findings
           SET human_review_status = ?, human_review_notes = ?, reviewed_by = ?, reviewed_at = NOW()
           WHERE id = ? AND run_id = ?`,
          [newStatus, body.review_notes ? String(body.review_notes) : null, user.userId, findingId, runId]
        );
        await conn.execute(
          `INSERT INTO fgd_native_review_logs
           (finding_id, run_id, run_version, reviewer_id, reviewer_name, reviewer_role, action, previous_status, new_status, review_notes, corrected_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            findingId,
            runId,
            run.version_number,
            user.userId,
            user.name,
            user.role,
            action,
            prev,
            newStatus,
            body.review_notes ? String(body.review_notes) : null,
            body.corrected ? JSON.stringify(body.corrected) : null,
          ]
        );
      });
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_NATIVE_FINDING_REVIEW",
        entityId: findingId,
        summary: `Review temuan Native #${findingId} (run v${run.version_number}) -> ${newStatus}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "REVIEW_S2") {
      if (!perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak review System 2." }, { status: 403 });
      }
      const verificationId = Number(body.verification_id || 0);
      const newStatus = String(body.new_status || "").trim().toUpperCase();
      if (!verificationId || !["DISETUJUI", "DIKOREKSI", "DITOLAK"].includes(newStatus)) {
        return NextResponse.json({ error: "verification_id dan new_status (DISETUJUI/DIKOREKSI/DITOLAK) wajib diisi." }, { status: 400 });
      }
      await withTransaction(async (conn) => {
        const [rows] = await conn.execute<RowDataPacket[]>(
          "SELECT human_review_status FROM fgd_system2_verifications WHERE id = ? AND run_id = ?",
          [verificationId, runId]
        );
        const prev = String(rows[0]?.human_review_status || "DRAF");
        await conn.execute(
          `UPDATE fgd_system2_verifications
           SET human_review_status = ?, human_review_notes = ?, reviewed_by = ?, reviewed_at = NOW()
           WHERE id = ? AND run_id = ?`,
          [newStatus, body.review_notes ? String(body.review_notes) : null, user.userId, verificationId, runId]
        );
        await conn.execute(
          `INSERT INTO fgd_system2_review_logs
           (verification_id, run_id, run_version, reviewer_id, reviewer_name, reviewer_role, previous_status, new_status, review_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            verificationId,
            runId,
            run.version_number,
            user.userId,
            user.name,
            user.role,
            prev,
            newStatus,
            body.review_notes ? String(body.review_notes) : null,
          ]
        );
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "PROMOTE_TO_THEME") {
      if (!perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak promosi tema." }, { status: 403 });
      }
      const verificationId = Number(body.verification_id || 0);
      if (!verificationId) {
        return NextResponse.json({ error: "verification_id wajib diisi." }, { status: 400 });
      }
      const promoted = await promoteNativeS2ToQualitativeTheme({
        verificationId,
        runId,
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
      });
      return NextResponse.json({ ok: true, ...promoted });
    }

    if (action === "RATIFY_RUN" || action === "SET_ACTIVE") {
      if (action === "RATIFY_RUN" && !perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak pengesahan." }, { status: 403 });
      }
      if (action === "SET_ACTIVE" && !perms.canSetActiveVersion) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak menetapkan versi aktif." }, { status: 403 });
      }
      await withTransaction(async (conn) => {
        if (action === "RATIFY_RUN") {
          const ratStatus = String(body.ratification_status || "DISAHKAN").trim().toUpperCase();
          if (!["DISAHKAN", "DITOLAK_PENGESAHAN"].includes(ratStatus)) {
            throw new Error("Status pengesahan tidak valid.");
          }
          await conn.execute(
            `UPDATE fgd_analysis_runs
             SET ratification_status = ?, is_draft = ?, ratified_by = ?, ratified_by_role = ?, ratified_at = NOW(), ratification_notes = ?
             WHERE id = ?`,
            [ratStatus, ratStatus === "DISAHKAN" ? 0 : 1, user.userId, user.role, body.notes ? String(body.notes) : null, runId]
          );
        } else {
          await conn.execute(
            "UPDATE fgd_analysis_runs SET is_active = 0 WHERE session_id = ? AND analysis_source = 'NATIVE'",
            [run.session_id]
          );
          await conn.execute("UPDATE fgd_analysis_runs SET is_active = 1 WHERE id = ?", [runId]);
        }
      });
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_NATIVE_SYSTEM1_RUN",
        entityId: runId,
        summary: `${action} pada Native run #${runId} (v${run.version_number})`,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Action tidak dikenali." }, { status: 400 });
  } catch (err) {
    console.error("Native System 1 PATCH error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memperbarui status Native System 1." },
      { status: 500 }
    );
  }
}
