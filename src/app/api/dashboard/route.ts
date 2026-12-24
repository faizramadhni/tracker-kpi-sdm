import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { queryAll, queryOne } from "@/lib/db";
import { computeOfficialKpiSummary, type ResponseQualitySummary } from "@/lib/kpi-calculation";
import { applyDynamicScheduleWarnings } from "@/lib/schedule-sync";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  // 10 tahap utama (parent_id IS NULL)
  const rawMainTasks = await queryAll<{
    id: number;
    code: string;
    title: string;
    status: string;
    start_date: string;
    end_date: string;
    actual_end_date: string | null;
    schedule_warning: string | null;
  }>(
    "SELECT id, code, title, status, start_date, end_date, actual_end_date, schedule_warning FROM workplan_tasks WHERE parent_id IS NULL ORDER BY code ASC"
  );

  const settingsRows = await queryAll<{ key: string; value: string }>(
    "SELECT `key`, value FROM system_settings"
  );
  const settings: Record<string, string> = {};
  for (const r of settingsRows) settings[r.key] = r.value;

  const mainTasks = applyDynamicScheduleWarnings(rawMainTasks, settings);

  const totalStages = mainTasks.length;
  const completedStages = mainTasks.filter((t) => t.status === "SELESAI").length;
  const progressPct =
    totalStages > 0 ? Math.round((completedStages / totalStages) * 100) : 0;

  const todayStr = new Date().toISOString().slice(0, 10);
  const overdueTasks = mainTasks.filter(
    (t) =>
      t.status === "TERLAMBAT" ||
      (t.status !== "SELESAI" && t.end_date < todayStr)
  ).length;

  const openRiskRow = await queryOne<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM risks_issues WHERE status != 'SELESAI'"
  );
  const openRisks = Number(openRiskRow?.cnt ?? 0);

  const gates = await queryAll<{
    id: number;
    code: string;
    title: string;
    description: string;
    status: string;
    approved_by: string | null;
    approved_at: string | null;
  }>("SELECT * FROM decision_gates ORDER BY code ASC");

  // Monitoring snapshot terbaru per unit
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
  const hasMonitoringData = Number(monitoring?.snapshot_count || 0) > 0;
  const currentResponded = hasMonitoringData ? Number(monitoring?.responded || 0) : 0;
  const currentInvited = activeEmployees;
  const responseRate =
    currentInvited > 0
      ? Number(((currentResponded / currentInvited) * 100).toFixed(1))
      : 0;

  // Tanggal penting terdekat (dari tugas belum selesai & penutupan survei)
  const upcomingDates: Array<{ label: string; date: string; type: string }> = [];
  if (settings.survey_close_date) {
    upcomingDates.push({
      label: "Penutupan Survei Putaran 1",
      date: settings.survey_close_date,
      type: "Survei",
    });
  }
  for (const t of mainTasks) {
    if (t.status !== "SELESAI") {
      upcomingDates.push({
        label: `Tahap ${t.code}: ${t.title}`,
        date: t.end_date,
        type: "Tahap Kerja",
      });
    }
  }
  upcomingDates.sort((a, b) => a.date.localeCompare(b.date));

  const overallRow = await queryOne<{
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
  }>(
    `SELECT respondent_count, avg_csi, satisfied_pct
     FROM survey_aggregate_results
     WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
       AND LOWER(dimension) IN ('keseluruhan', 'overall', 'total')
     LIMIT 1`
  );

  const importMeta = await queryOne<{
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

  // Semua baris unit (aturan N >= 5 hanya untuk penayangan subkelompok, bukan angka total)
  const allUnitRows = await queryAll<{
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
  }>(
    `SELECT respondent_count, avg_csi, satisfied_pct
     FROM survey_aggregate_results
     WHERE round = 'P1' AND unit_id IS NOT NULL AND (job_level IS NULL OR job_level = '')`
  );

  const kpiSummary = computeOfficialKpiSummary({
    overallRow,
    metadata: importMeta,
    unitRows: allUnitRows,
    activeEmployeesCount: activeEmployees,
  });

  let responseQuality: ResponseQualitySummary | null = null;
  if (settings.simak_p1_quality_json) {
    try {
      responseQuality = JSON.parse(settings.simak_p1_quality_json) as ResponseQualitySummary;
    } catch {
      responseQuality = null;
    }
  }

  const gateAOk = gates.some((g) => g.code === "A" && g.status === "TERPENUHI");
  const gateDOk = gates.some((g) => g.code === "D" && g.status === "TERPENUHI");

  return NextResponse.json({
    summary: {
      totalStages,
      completedStages,
      progressPct,
      overdueTasks,
      openRisks,
      responseRate,
      currentResponded,
      currentInvited,
      hasMonitoringData,
      gatesFulfilled: gates.filter((g) => g.status === "TERPENUHI").length,
      gatesTotal: gates.length,
    },
    gates,
    settings,
    upcomingDates: upcomingDates.slice(0, 5),
    mainTasks,
    provisionalBaseline: {
      label: gateAOk && gateDOk ? "DATA PUTARAN 1 TERKINI" : "SEMENTARA - BELUM VALID",
      respondents: kpiSummary.totalRespondents ?? currentResponded,
      activeEmployees: currentInvited,
      responseRatePct: responseRate,
      avgCsiPct: kpiSummary.avgCsiPct,
      csiGe80Pct: kpiSummary.satisfiedPct,
      csiGe80Pct2Dec: kpiSummary.satisfiedPct2Dec,
      satisfiedCount: kpiSummary.satisfiedCount,
      lowerBoundPct: kpiSummary.lowerBoundPct,
      lowerBoundPct2Dec: kpiSummary.lowerBoundPct2Dec,
      responseQuality,
    },
  });
}
