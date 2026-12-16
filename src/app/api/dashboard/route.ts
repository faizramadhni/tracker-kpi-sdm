import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { queryAll, queryOne } from "@/lib/db";
import { resolveMinCellN } from "@/lib/disclosure";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  // 10 tahap utama (parent_id IS NULL)
  const mainTasks = await queryAll<{
    id: number;
    code: string;
    title: string;
    status: string;
    start_date: string;
    end_date: string;
    schedule_warning: string | null;
  }>(
    "SELECT id, code, title, status, start_date, end_date, schedule_warning FROM workplan_tasks WHERE parent_id IS NULL ORDER BY code ASC"
  );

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

  const settingsRows = await queryAll<{ key: string; value: string }>(
    "SELECT `key`, value FROM system_settings"
  );
  const settings: Record<string, string> = {};
  for (const r of settingsRows) settings[r.key] = r.value;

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

  const { minCellN } = resolveMinCellN(settings.min_respondent_threshold);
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

  const hasP1Agg = await queryOne<{
    tot_n: number | null;
    weighted_csi: number | null;
    weighted_sat: number | null;
  }>(
    `
      SELECT
        SUM(respondent_count) as tot_n,
        SUM(avg_csi * respondent_count) as weighted_csi,
        SUM(satisfied_pct * respondent_count) as weighted_sat
      FROM survey_aggregate_results
      WHERE round = 'P1' AND unit_id IS NOT NULL AND avg_csi IS NOT NULL
        AND respondent_count >= ?
    `,
    [minCellN]
  );

  const p1TotN = Number(hasP1Agg?.tot_n || 0);
  const dynamicAvgCsi =
    overallRow?.avg_csi != null
      ? Number(overallRow.avg_csi)
      : p1TotN > 0 && hasP1Agg?.weighted_csi != null
        ? Number((Number(hasP1Agg.weighted_csi) / p1TotN).toFixed(1))
        : null;
  const dynamicSatPct =
    overallRow?.satisfied_pct != null
      ? Number(overallRow.satisfied_pct)
      : p1TotN > 0 && hasP1Agg?.weighted_sat != null
        ? Number((Number(hasP1Agg.weighted_sat) / p1TotN).toFixed(1))
        : null;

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
      respondents: currentResponded,
      activeEmployees: currentInvited,
      responseRatePct: responseRate,
      avgCsiPct: dynamicAvgCsi,
      csiGe80Pct: dynamicSatPct,
    },
  });
}
