import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, logAudit } from "@/lib/db";
import { applyDisclosureControl, GENERIC_SUPPRESSION_MESSAGE, resolveMinCellN } from "@/lib/disclosure";
import { mergeSmallJobLevelCells, mergeSmallUnitCells } from "@/lib/kpi-calculation";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const gatesRows = await queryAll<{ code: string; status: string }>(
    "SELECT code, status FROM decision_gates"
  );
  const gates: Record<string, boolean> = {};
  for (const g of gatesRows) gates[g.code] = g.status === "TERPENUHI";

  const settingsRows = await queryAll<{ key: string; value: string }>(
    "SELECT `key`, value FROM system_settings"
  );
  const settings: Record<string, string> = {};
  for (const s of settingsRows) settings[s.key] = s.value;

  const { minCellN: threshold } = resolveMinCellN(settings.min_respondent_threshold);
  const gatesUnlocked = Boolean(gates["A"] && gates["B"] && gates["D"]);

  // Jika Gerbang A belum selesai, wajib kembalikan status terkunci
  if (!gates["A"]) {
    return NextResponse.json({
      locked: true,
      lockMessage: "Definisi belum dikunci",
      gates,
      threshold,
      results: [],
      issues: [],
      fgdSessions: [],
    });
  }

  if (!gatesUnlocked) {
    return NextResponse.json({
      locked: true,
      lockMessage:
        "Hasil & Tindak Lanjut terkunci sampai Gerbang A, B, dan D terpenuhi.",
      gates,
      threshold,
      results: [],
      issues: [],
      fgdSessions: [],
    });
  }

  const rawResults = await queryAll<{
    id: number;
    round: string;
    unit_id: number | null;
    unit_name: string | null;
    job_level: string | null;
    dimension: string;
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
    enps_promoter_pct: number | null;
    enps_passive_pct: number | null;
    enps_detractor_pct: number | null;
  }>(
    `
      SELECT r.*, u.name as unit_name
      FROM survey_aggregate_results r
      LEFT JOIN units u ON r.unit_id = u.id
      ORDER BY r.round ASC, r.dimension ASC, r.id ASC
    `
  );

  // Terapkan aturan kerahasiaan terpusat: hapus sel N < min_cell_n dari data di server
  const globalRows = rawResults.filter((r) => !r.unit_id && !r.job_level);
  const unitRows = mergeSmallUnitCells(
    rawResults.filter((r) => Boolean(r.unit_id) && !r.job_level),
    threshold
  );
  const levelRows = mergeSmallJobLevelCells(
    rawResults.filter((r) => !r.unit_id && Boolean(r.job_level)),
    threshold
  );
  const unitLevelRows = rawResults.filter((r) => Boolean(r.unit_id) && Boolean(r.job_level));

  const dGlobal = applyDisclosureControl(globalRows, { minCellN: threshold, hasComparisonTotal: false });
  const dUnit = applyDisclosureControl(unitRows, { minCellN: threshold, hasComparisonTotal: dGlobal.visible.length > 0 });
  const dLevel = applyDisclosureControl(levelRows, { minCellN: threshold, hasComparisonTotal: dGlobal.visible.length > 0 });
  const dUnitLevel = applyDisclosureControl(unitLevelRows, { minCellN: threshold, hasComparisonTotal: dGlobal.visible.length > 0 });

  const results = [
    ...dGlobal.visible,
    ...dUnit.visible,
    ...dLevel.visible,
    ...dUnitLevel.visible,
  ];
  const hasSuppressed =
    dGlobal.hasSuppressed || dUnit.hasSuppressed || dLevel.hasSuppressed || dUnitLevel.hasSuppressed;
  const suppressionNotice = hasSuppressed ? GENERIC_SUPPRESSION_MESSAGE : null;

  const issues = await queryAll<Record<string, unknown>>(
    "SELECT * FROM priority_issues ORDER BY id DESC"
  );

  const links = await queryAll<{ issue_id: number; fgd_session_id: number }>(
    "SELECT issue_id, fgd_session_id FROM issue_fgd_links"
  );

  const fgdSessions = await queryAll(
    `
      SELECT s.id, s.session_date, g.name as group_name
      FROM fgd_sessions s
      JOIN fgd_job_groups g ON s.group_id = g.id
      ORDER BY s.session_date ASC
    `
  );

  const issuesWithLinks = issues.map((iss) => ({
    ...iss,
    fgd_session_ids: links
      .filter((l) => l.issue_id === Number(iss.id))
      .map((l) => l.fgd_session_id),
  }));

  const units = await queryAll("SELECT id, name FROM units ORDER BY id ASC");

  return NextResponse.json({
    locked: false,
    gates,
    threshold,
    suppressionNotice,
    settings,
    results,
    issues: issuesWithLinks,
    fgdSessions,
    units,
  });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();

    if (body.type === "import_results") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      let count = 0;
      for (const r of rows) {
        if (!r.dimension) continue;
        await execute(
          `
          INSERT INTO survey_aggregate_results
          (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
          [
            r.round || "P1",
            r.unit_id ? Number(r.unit_id) : null,
            r.job_level ? String(r.job_level) : null,
            String(r.dimension),
            Number(r.respondent_count || 0),
            r.avg_csi !== undefined && r.avg_csi !== "" ? Number(r.avg_csi) : null,
            r.satisfied_pct !== undefined && r.satisfied_pct !== ""
              ? Number(r.satisfied_pct)
              : null,
          ]
        );
        count++;
      }

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "SURVEY_RESULTS",
        entityId: count,
        summary: `Mengimpor ${count} baris hasil agregat survei`,
      });

      return NextResponse.json({ ok: true, count });
    }

    // Tambah Masalah Prioritas
    const problemStatement = String(body.problem_statement || "").trim();
    if (!problemStatement) {
      return NextResponse.json(
        { error: "Pernyataan masalah wajib diisi." },
        { status: 400 }
      );
    }

    const res = await execute(
      `
      INSERT INTO priority_issues
      (problem_statement, evidence, root_cause, is_hypothesis, impact_score, urgency_score,
       cost_score, risk_score, feasibility_score, priority_level, priority_label, intervention_plan, pic,
       schedule, start_date, end_date, dependencies, estimated_cost, output_target, outcome_indicator,
       eval_method, renstra_ref, golongan, action_track, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        problemStatement,
        body.evidence || null,
        body.root_cause || null,
        body.is_hypothesis ? 1 : 0,
        Number(body.impact_score || 3),
        Number(body.urgency_score || 3),
        Number(body.cost_score || 3),
        Number(body.risk_score || 3),
        Number(body.feasibility_score || 3),
        String(body.priority_level || "SEDANG"),
        body.priority_label || null,
        body.intervention_plan || null,
        body.pic || null,
        body.schedule || null,
        body.start_date || null,
        body.end_date || null,
        body.dependencies || null,
        body.estimated_cost ? Number(body.estimated_cost) : null,
        body.output_target || null,
        body.outcome_indicator || null,
        body.eval_method || null,
        body.renstra_ref || null,
        body.golongan || null,
        body.action_track || null,
        String(body.status || "TERBUKA"),
      ]
    );

    const issueId = Number(res.insertId);
    if (Array.isArray(body.fgd_session_ids)) {
      for (const sid of body.fgd_session_ids) {
        await execute(
          "INSERT IGNORE INTO issue_fgd_links (issue_id, fgd_session_id) VALUES (?, ?)",
          [issueId, Number(sid)]
        );
      }
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "PRIORITY_ISSUE",
      entityId: issueId,
      summary: `Menambahkan Masalah Prioritas: ${problemStatement}`,
    });

    return NextResponse.json({ ok: true, id: issueId });
  } catch (err) {
    console.error("Results POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan data hasil/tindak lanjut." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const id = Number(body.id);
    if (!id) {
      return NextResponse.json(
        { error: "ID masalah prioritas tidak valid." },
        { status: 400 }
      );
    }
    const problemStatement = String(body.problem_statement || "").trim();
    if (!problemStatement) {
      return NextResponse.json(
        { error: "Pernyataan masalah wajib diisi." },
        { status: 400 }
      );
    }

    await execute(
      `UPDATE priority_issues
       SET problem_statement = ?, evidence = ?, root_cause = ?, is_hypothesis = ?,
           impact_score = ?, urgency_score = ?, cost_score = ?, risk_score = ?,
           feasibility_score = ?, priority_level = ?, priority_label = ?,
           intervention_plan = ?, pic = ?, schedule = ?, start_date = ?, end_date = ?,
           dependencies = ?, estimated_cost = ?, output_target = ?,
           outcome_indicator = ?, eval_method = ?, renstra_ref = ?,
           golongan = ?, action_track = ?, status = ?
       WHERE id = ?`,
      [
        problemStatement,
        body.evidence || null,
        body.root_cause || null,
        body.is_hypothesis ? 1 : 0,
        Number(body.impact_score || 3),
        Number(body.urgency_score || 3),
        Number(body.cost_score || 3),
        Number(body.risk_score || 3),
        Number(body.feasibility_score || 3),
        String(body.priority_level || "SEDANG"),
        body.priority_label || null,
        body.intervention_plan || null,
        body.pic || null,
        body.schedule || null,
        body.start_date || null,
        body.end_date || null,
        body.dependencies || null,
        body.estimated_cost !== undefined && body.estimated_cost !== null && body.estimated_cost !== ""
          ? Number(body.estimated_cost)
          : null,
        body.output_target || null,
        body.outcome_indicator || null,
        body.eval_method || null,
        body.renstra_ref || null,
        body.golongan || null,
        body.action_track || null,
        String(body.status || "TERBUKA"),
        id,
      ]
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "PRIORITY_ISSUE",
      entityId: id,
      summary: `Memperbarui Masalah Prioritas #${id}: ${problemStatement}`,
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error("Results PATCH error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui masalah prioritas." },
      { status: 500 }
    );
  }
}
