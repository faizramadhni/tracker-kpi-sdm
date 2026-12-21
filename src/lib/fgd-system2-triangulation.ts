/**
 * Builds anonymized, aggregate-only CSI/KPI context for System 2 triangulation.
 * Never reads or exposes individual employee survey scores.
 */

import { queryAll, queryOne } from "./db";
import { computeOfficialKpiSummary } from "./kpi-calculation";

export interface TriangulationContext {
  hasData: boolean;
  summaryText: string;
  periodLabel: string;
}

export async function buildCsiTriangulationContext(): Promise<TriangulationContext> {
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

  const aspectRows = await queryAll<{
    dimension: string;
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
  }>(
    `SELECT dimension, respondent_count, avg_csi, satisfied_pct
     FROM survey_aggregate_results
     WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
       AND LOWER(dimension) NOT IN ('keseluruhan', 'overall', 'total')
     ORDER BY dimension ASC`
  );

  const meta = await queryOne<{
    total_respondents: number | null;
    satisfied_official_count: number | null;
    complete_25_count: number | null;
    snapshot_date: string | null;
  }>(
    `SELECT total_respondents, satisfied_official_count, complete_25_count, snapshot_date
     FROM survey_import_metadata
     WHERE round = 'P1'
     ORDER BY id DESC
     LIMIT 1`
  );

  const empRow = await queryOne<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
  );

  if (!overallRow && aspectRows.length === 0) {
    return {
      hasData: false,
      periodLabel: "-",
      summaryText:
        "Data survei CSI/KPI belum tersedia di database. Tetapkan status triangulasi = BELUM_DAPAT_DINILAI dan selesaikan analisis berdasarkan FGD.",
    };
  }

  const official = computeOfficialKpiSummary({
    overallRow,
    metadata: meta,
    activeEmployeesCount: Number(empRow?.cnt ?? 0),
  });

  const periodLabel = meta?.snapshot_date ? `Survei P1 (${meta.snapshot_date})` : "Survei P1";
  const lines: string[] = [
    `Sumber: Agregat Resmi ${periodLabel} (tanpa data individu)`,
    `Total Responden: ${official.totalRespondents ?? "-"} | Rata-rata CSI: ${official.avgCsiPct ?? "-"}% | Pegawai Puas (CSI >= ambang): ${official.satisfiedPct ?? "-"}%`,
    "Skor Agregat per Aspek:",
    ...aspectRows.map(
      (a) =>
        `- ${a.dimension}: N=${a.respondent_count}, avg_csi=${a.avg_csi ?? "-"}, satisfied_pct=${a.satisfied_pct ?? "-"}%`
    ),
    "Catatan Metodologis: Pergerakan angka agregat tidak membuktikan hubungan sebab-akibat langsung dengan FGD.",
  ];

  return {
    hasData: true,
    periodLabel,
    summaryText: lines.join("\n"),
  };
}
