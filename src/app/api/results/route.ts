import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const db = getDb();

  const gatesRows = db
    .prepare("SELECT code, status FROM decision_gates")
    .all() as Array<{ code: string; status: string }>;
  const gates: Record<string, boolean> = {};
  for (const g of gatesRows) gates[g.code] = g.status === "TERPENUHI";

  const settingsRows = db
    .prepare("SELECT key, value FROM system_settings")
    .all() as Array<{ key: string; value: string }>;
  const settings: Record<string, string> = {};
  for (const s of settingsRows) settings[s.key] = s.value;

  const threshold = Number(settings.min_respondent_threshold || 5);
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

  const rawResults = db
    .prepare(
      `
      SELECT r.*, u.name as unit_name
      FROM survey_aggregate_results r
      LEFT JOIN units u ON r.unit_id = u.id
      ORDER BY r.round ASC, r.dimension ASC, r.id ASC
    `
    )
    .all() as Array<{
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
  }>;

  // Terapkan aturan kerahasiaan ambang n minimum per unit/level
  const results = rawResults.map((r) => {
    const isUnitOrLevel = Boolean(r.unit_id || r.job_level);
    if (isUnitOrLevel && r.respondent_count < threshold) {
      return {
        ...r,
        suppressed: true,
        avg_csi: null,
        satisfied_pct: null,
        enps_promoter_pct: null,
        enps_passive_pct: null,
        enps_detractor_pct: null,
        suppression_label: "Data tidak ditampilkan (n kecil)",
      };
    }
    return { ...r, suppressed: false, suppression_label: null };
  });

  const issues = db
    .prepare("SELECT * FROM priority_issues ORDER BY id DESC")
    .all() as Array<Record<string, unknown>>;

  const links = db
    .prepare("SELECT issue_id, fgd_session_id FROM issue_fgd_links")
    .all() as Array<{ issue_id: number; fgd_session_id: number }>;

  const fgdSessions = db
    .prepare(
      `
      SELECT s.id, s.session_date, g.name as group_name
      FROM fgd_sessions s
      JOIN fgd_job_groups g ON s.group_id = g.id
      ORDER BY s.session_date ASC
    `
    )
    .all();

  const issuesWithLinks = issues.map((iss) => ({
    ...iss,
    fgd_session_ids: links
      .filter((l) => l.issue_id === Number(iss.id))
      .map((l) => l.fgd_session_id),
  }));

  const units = db.prepare("SELECT id, name FROM units ORDER BY id ASC").all();

  return NextResponse.json({
    locked: false,
    gates,
    threshold,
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
    const db = getDb();

    if (body.type === "import_results") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const stmt = db.prepare(
        `
        INSERT INTO survey_aggregate_results
        (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      );
      let count = 0;
      for (const r of rows) {
        if (!r.dimension) continue;
        stmt.run(
          r.round || "P1",
          r.unit_id ? Number(r.unit_id) : null,
          r.job_level ? String(r.job_level) : null,
          String(r.dimension),
          Number(r.respondent_count || 0),
          r.avg_csi !== undefined && r.avg_csi !== "" ? Number(r.avg_csi) : null,
          r.satisfied_pct !== undefined && r.satisfied_pct !== ""
            ? Number(r.satisfied_pct)
            : null
        );
        count++;
      }

      logAudit({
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

    const res = db
      .prepare(
        `
      INSERT INTO priority_issues
      (problem_statement, evidence, root_cause, is_hypothesis, impact_score, urgency_score,
       cost_score, risk_score, feasibility_score, priority_level, intervention_plan, pic,
       schedule, estimated_cost, output_target, outcome_indicator, eval_method, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
      )
      .run(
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
        body.intervention_plan || null,
        body.pic || null,
        body.schedule || null,
        body.estimated_cost ? Number(body.estimated_cost) : null,
        body.output_target || null,
        body.outcome_indicator || null,
        body.eval_method || null,
        String(body.status || "TERBUKA")
      );

    const issueId = Number(res.lastInsertRowid);
    if (Array.isArray(body.fgd_session_ids)) {
      const linkStmt = db.prepare(
        "INSERT OR IGNORE INTO issue_fgd_links (issue_id, fgd_session_id) VALUES (?, ?)"
      );
      for (const sid of body.fgd_session_ids) {
        linkStmt.run(issueId, Number(sid));
      }
    }

    logAudit({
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
