import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { queryAll, queryOne, logAudit } from "@/lib/db";
import { applyDisclosureControl, GENERIC_SUPPRESSION_MESSAGE, resolveMinCellN } from "@/lib/disclosure";
import { sanitizePiiFromText } from "@/lib/report-model";
import {
  computeOfficialKpiSummary,
  mergeSmallJobLevelCells,
  mergeSmallUnitCells,
  type ResponseQualitySummary,
} from "@/lib/kpi-calculation";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const gatesRows = await queryAll<{
    code: string;
    title: string;
    status: string;
  }>("SELECT code, title, status FROM decision_gates ORDER BY code ASC");
  const gateMap: Record<string, boolean> = {};
  for (const g of gatesRows) gateMap[g.code] = g.status === "TERPENUHI";

  const findingsUnlocked = Boolean(gateMap["A"] && gateMap["B"] && gateMap["D"]);

  const settingsRows = await queryAll<{ key: string; value: string }>(
    "SELECT `key`, value FROM system_settings"
  );
  const settings: Record<string, string> = {};
  for (const s of settingsRows) settings[s.key] = s.value;

  const { minCellN: threshold } = resolveMinCellN(settings.min_respondent_threshold);

  const tasks = await queryAll<{
    code: string;
    title: string;
    status: string;
    start_date: string;
    end_date: string;
  }>(
    "SELECT code, title, status, start_date, end_date FROM workplan_tasks WHERE parent_id IS NULL ORDER BY code ASC"
  );
  const doneCount = tasks.filter((t) => t.status === "SELESAI").length;

  const risks = await queryAll<{
    description: string;
    risk_level: string;
    mitigation: string;
    status: string;
  }>(
    "SELECT description, risk_level, mitigation, status FROM risks_issues ORDER BY id ASC"
  );

  const issues = await queryAll<{
    problem_statement: string;
    priority_level: string;
    intervention_plan: string | null;
    pic: string | null;
    schedule: string | null;
    status: string;
  }>(
    "SELECT problem_statement, priority_level, intervention_plan, pic, schedule, status FROM priority_issues ORDER BY id ASC"
  );

  const rawResults = await queryAll<{
    round: string;
    unit_id: number | null;
    dimension: string;
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
    unit_name: string | null;
    job_level: string | null;
  }>(
    `
      SELECT r.round, r.unit_id, r.dimension, r.respondent_count, r.avg_csi, r.satisfied_pct, u.name as unit_name, r.job_level
      FROM survey_aggregate_results r
      LEFT JOIN units u ON r.unit_id = u.id
      ORDER BY r.round ASC, r.dimension ASC
    `
  );

  const globalRows = rawResults.filter((r) => !r.unit_name && !r.job_level);
  const unitRows = mergeSmallUnitCells(
    rawResults.filter((r) => Boolean(r.unit_name) && !r.job_level),
    threshold
  );
  const levelRows = mergeSmallJobLevelCells(
    rawResults.filter((r) => !r.unit_name && Boolean(r.job_level)),
    threshold
  );
  const unitLevelRows = rawResults.filter((r) => Boolean(r.unit_name) && Boolean(r.job_level));

  const dGlobal = applyDisclosureControl(globalRows, { minCellN: threshold, hasComparisonTotal: false });
  const dUnit = applyDisclosureControl(unitRows, { minCellN: threshold, hasComparisonTotal: dGlobal.visible.length > 0 });
  const dLevel = applyDisclosureControl(levelRows, { minCellN: threshold, hasComparisonTotal: dGlobal.visible.length > 0 });
  const dUnitLevel = applyDisclosureControl(unitLevelRows, { minCellN: threshold, hasComparisonTotal: dGlobal.visible.length > 0 });

  const filteredResults = [
    ...dGlobal.visible,
    ...dUnit.visible,
    ...dLevel.visible,
    ...dUnitLevel.visible,
  ];
  const hasSuppressed =
    dGlobal.hasSuppressed || dUnit.hasSuppressed || dLevel.hasSuppressed || dUnitLevel.hasSuppressed;

  const themes = await queryAll<{
    theme_category: string;
    frequency: number;
    anonymized_quote: string;
    group_name: string;
  }>(
    `
      SELECT t.theme_category, t.frequency, t.anonymized_quote, g.name as group_name
      FROM fgd_qualitative_themes t
      JOIN fgd_sessions s ON t.session_id = s.id
      JOIN fgd_job_groups g ON s.group_id = g.id
      WHERE COALESCE(t.quote_approved, 0) = 1 AND t.deleted_at IS NULL
    `
  );

  const empTotals = await queryOne<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
  );
  const unitTotals = await queryOne<{ total_active: number | null }>(
    "SELECT SUM(active_employees) as total_active FROM units WHERE active_employees > 0"
  );
  const activeEmployees = Number(
    (empTotals?.cnt && empTotals.cnt > 0 ? empTotals.cnt : unitTotals?.total_active) ||
      settings.active_employees_total ||
      0
  );

  const monitoring = await queryOne<{
    responded: number | null;
    snapshot_count: number;
  }>(
    `
      SELECT SUM(s.responded_count) as responded, COUNT(s.id) as snapshot_count
      FROM survey_monitoring_snapshots s
      INNER JOIN (
        SELECT unit_id, MAX(id) as max_id
        FROM survey_monitoring_snapshots
        GROUP BY unit_id
      ) latest ON s.id = latest.max_id
      INNER JOIN units u ON u.id = s.unit_id
      WHERE u.active_employees > 0
    `
  );
  const hasMonitoringData = Number(monitoring?.snapshot_count || 0) > 0;
  const currentResponded = hasMonitoringData ? Number(monitoring?.responded || 0) : 0;
  const responseRate =
    activeEmployees > 0
      ? Number(((currentResponded / activeEmployees) * 100).toFixed(1))
      : 0;

  const p1OverallRow = rawResults.find(
    (r) =>
      r.round === "P1" &&
      !r.unit_name &&
      !r.job_level &&
      ["keseluruhan", "overall", "total"].includes(r.dimension.toLowerCase())
  );
  const p1ImportMeta = await queryOne<{
    total_respondents: number | null;
    satisfied_official_count: number | null;
    complete_25_count: number | null;
  }>(
    `SELECT total_respondents, satisfied_official_count, complete_25_count
     FROM survey_import_metadata
     WHERE round = 'P1'
     ORDER BY id DESC
     LIMIT 1`
  );
  const p1Kpi = computeOfficialKpiSummary({
    overallRow: p1OverallRow || null,
    metadata: p1ImportMeta,
    unitRows: unitRows.filter((r) => r.round === "P1"),
    activeEmployeesCount: activeEmployees,
  });
  const avgCsiText =
    p1Kpi.avgCsiPct !== null ? `${p1Kpi.avgCsiPct.toFixed(1)}%` : "belum tersedia";
  const satPctText =
    p1Kpi.satisfiedPct !== null ? `${p1Kpi.satisfiedPct.toFixed(1)}%` : "belum tersedia";
  const lowerBoundText =
    p1Kpi.lowerBoundPct !== null ? `${p1Kpi.lowerBoundPct.toFixed(1)}%` : "belum tersedia";

  let qualityNote = "";
  if (settings.simak_p1_quality_json) {
    try {
      const q = JSON.parse(settings.simak_p1_quality_json) as ResponseQualitySummary;
      qualityNote = ` Sensitivitas kualitas jawaban: ${q.uniformCount} dari ${p1Kpi.totalRespondents ?? currentResponded} responden (${q.uniformPct}%) berpola jawaban seragam; tanpa kelompok ini proporsi puas sebesar ${q.nonUniformSatisfiedCount}/${q.nonUniformTotal} (${q.nonUniformSatisfiedPct}%).`;
    } catch {
      qualityNote = "";
    }
  }

  const fgdPlanRow = await queryOne<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM fgd_session_plans"
  );
  const fgdPlanCount = fgdPlanRow?.cnt !== undefined ? Number(fgdPlanRow.cnt) : null;

  const csiThresholdDisplay = settings.kpi_csi_threshold || "belum ditetapkan";
  const targetPctDisplay = settings.satisfaction_target_pct || settings.kpi_target_pct || "belum ditetapkan";

  const defStatus = settings.kpi_satisfied_definition
    ? settings.kpi_satisfied_definition === "PROPORTION"
      ? `Proporsi pegawai dengan CSI >= ${csiThresholdDisplay}`
      : settings.kpi_satisfied_definition === "AVERAGE"
      ? "Rata-rata CSI keseluruhan"
      : settings.kpi_satisfied_definition
    : "Definisi belum dikunci (menunggu persetujuan Kepala Bidang SDM dan Ketua Yayasan)";

  const isDataFinal = Boolean(gateMap["A"] && gateMap["D"]);
  const evidenceStatusLabel = isDataFinal
    ? "Data resmi Survei Putaran 1"
    : "Baseline sementara (SEMENTARA - BELUM VALID)";

  const sections = [
    {
      title: "1. Executive Summary",
      content: `Laporan ini merangkum pengelolaan siklus KPI SDM-CUS-002 (Tingkat Kepuasan Kerja Pegawai) Bidang SDM Yayasan Dar el-Iman untuk periode Jul 2026–Jun 2027 (bobot 15%, target ${targetPctDisplay === "belum ditetapkan" ? "belum ditetapkan" : `${targetPctDisplay}%`}). Saat ini ${doneCount} dari ${tasks.length} tahap utama telah selesai. Status definisi "puas": ${defStatus}.`,
    },
    {
      title: "2. Objective dan Scope",
      content:
        `Tujuan program adalah mengukur, memantau, dan menindaklanjuti tingkat kepuasan kerja pegawai Yayasan Dar el-Iman secara terstruktur melalui survei SIMAK (6 dimensi), FGD per level jabatan, serta program quick wins/intervensi. Ruang lingkup mencakup ${activeEmployees > 0 ? `${activeEmployees} pegawai aktif` : "belum tersedia"} pada seluruh unit kerja Yayasan.`,
    },
    {
      title: "3. Methodology",
      content:
        `Pengukuran kuantitatif dilakukan menggunakan instrumen survei pada SIMAK yang mencakup 6 dimensi: Organisasi, Pekerjaan, Pengembangan Diri & Karir, Lingkungan Kerja, Benefit & Kompensasi, serta Komitmen & Nilai Perusahaan. Pendalaman kualitatif dilakukan melalui FGD terstruktur pada ${fgdPlanCount !== null ? `${fgdPlanCount} sesi` : "belum tersedia"} kelompok level jabatan (hasil ditandai sebagai temuan kualitatif tanpa kesimpulan kausal otomatis). Kerahasiaan dijaga dengan ambang pelaporan minimum n >= ${threshold}.`,
    },
    {
      title: "4. Data dan Evidence",
      content:
        `${evidenceStatusLabel}: ${p1Kpi.totalRespondents ?? currentResponded} responden dari ${activeEmployees > 0 ? `${activeEmployees} pegawai aktif` : "belum tersedia"} (response rate ${responseRate}%), rata-rata CSI ${avgCsiText}, proporsi CSI >= ${csiThresholdDisplay} sebesar ${satPctText}, batas bawah terhadap seluruh pegawai aktif sebesar ${lowerBoundText}.${qualityNote} Total dokumen/data terinventarisasi dan jejak audit tersimpan dalam register sistem.`,
    },
    {
      title: "5. Findings",
      locked: !findingsUnlocked,
      content: !findingsUnlocked
        ? !gateMap["A"]
          ? "Definisi belum dikunci. Bagian Findings hanya terisi setelah Gerbang A, B, dan D terpenuhi."
          : "Terkunci: Bagian Findings hanya terisi setelah Gerbang A, B, dan D selesai."
        : filteredResults.length === 0
          ? "Gerbang A, B, dan D telah terpenuhi. Belum ada data hasil agregat yang diimpor."
          : filteredResults
              .map(
                (r) =>
                  `- [${r.round}] ${r.dimension} (${r.unit_name || "Yayasan"}${r.job_level ? ` - ${r.job_level}` : ""}, n=${r.respondent_count}): CSI ${r.avg_csi ?? "-"}%, Puas ${r.satisfied_pct !== null && r.satisfied_pct !== undefined ? `${r.satisfied_pct}%` : "tidak ditampilkan"}`
              )
              .join("\n") +
            (hasSuppressed ? `\n\nCatatan: ${GENERIC_SUPPRESSION_MESSAGE}` : "") +
            (themes.length > 0
              ? "\n\nTemuan Kualitatif FGD:\n" +
                themes
                  .map(
                    (t) =>
                      `- [${t.group_name}] Tema ${t.theme_category} (frekuensi: ${t.frequency}): "${sanitizePiiFromText(t.anonymized_quote, [])}"`
                  )
                  .join("\n")
              : ""),
    },
    {
      title: "6. Analysis",
      locked: !findingsUnlocked,
      content: !findingsUnlocked
        ? !gateMap["A"]
          ? "Definisi belum dikunci. Bagian Analysis hanya terisi setelah Gerbang A, B, dan D terpenuhi."
          : "Terkunci: Bagian Analysis hanya terisi setelah Gerbang A, B, dan D selesai."
        : issues.length === 0
          ? "Belum ada analisis Masalah Prioritas yang dicatat."
          : issues
              .map(
                (i) =>
                  `- [${i.priority_level}] ${i.problem_statement} -> Intervensi: ${i.intervention_plan || "-"}`
              )
              .join("\n"),
    },
    {
      title: "7. Risks and Limitations",
      content:
        risks.length === 0
          ? "Tidak ada risiko tercatat."
          : risks
              .map(
                (r) =>
                  `- [${r.risk_level} | ${r.status}] ${r.description}. Mitigasi: ${r.mitigation}`
              )
              .join("\n"),
    },
    {
      title: "8. Recommendations",
      content:
        "1) Segera mengunci definisi resmi 'puas' (opsi proporsi CSI vs rata-rata CSI) oleh Kepala Bidang SDM dan Ketua Yayasan.\n2) Meningkatkan cakupan respons pada unit prioritas sebelum penutupan survei.\n3) Memastikan seluruh protokol kerahasiaan disetujui sebelum pelaksanaan FGD.",
    },
    {
      title: "9. Action Plan",
      content:
        issues.length === 0
          ? "Rencana aksi merujuk pada Tahap 19 (Eksekusi tindak lanjut quick wins & FGD Des 2026–Mar 2027)."
          : issues
              .map(
                (i) =>
                  `- ${i.intervention_plan || i.problem_statement} | PIC: ${i.pic || "-"} | Jadwal: ${i.schedule || "-"} | Status: ${i.status}`
              )
              .join("\n"),
    },
    {
      title: "10. Conclusion",
      content:
        "Tracker KPI SDM-CUS-002 memastikan seluruh siklus pengelolaan kepuasan kerja pegawai Yayasan Dar el-Iman berjalan akuntabel, menjaga kerahasiaan responden, dan terdokumentasi secara penuh hingga Survei Putaran 2 dan Laporan Akhir.",
    },
  ];

  return NextResponse.json({
    findingsUnlocked,
    gates: gatesRows,
    sections,
  });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const gatesRows = await queryAll<{ code: string; status: string }>(
    "SELECT code, status FROM decision_gates"
  );
  const gateMap: Record<string, boolean> = {};
  for (const g of gatesRows) gateMap[g.code] = g.status === "TERPENUHI";
  if (!(gateMap["A"] && gateMap["B"] && gateMap["D"])) {
    return NextResponse.json(
      { error: "Ekspor diblokir sampai Gerbang A, B, dan D terpenuhi." },
      { status: 403 }
    );
  }

  const body = await req.json();
  const format = String(body.format || "PDF");

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "EXPORT",
    entityType: "REPORT",
    entityId: format,
    summary: `Mengekspor Laporan KPI SDM-CUS-002 ke format ${format}`,
  });

  return NextResponse.json({ ok: true });
}
