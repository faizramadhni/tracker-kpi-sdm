/**
 * Modul perhitungan KPI SDM-CUS-002 terpusat (single source of truth).
 * Dipakai bersama oleh simak-import, dashboard, reports, dan report-model.
 * Definisi resmi tidak diubah: puas = jumlah skor Q1–Q25 >= 100 (CSI >= ambang, default 80%).
 * Aturan N minimum 5 hanya berlaku untuk penayangan subkelompok (unit, level), bukan total.
 */

export const SURVEY_ASPECT_COLS: Array<{ headerMatch: string; dimension: string }> = [
  { headerMatch: "Aspek Organisasi", dimension: "Organisasi" },
  { headerMatch: "Aspek Pekerjaan", dimension: "Pekerjaan" },
  {
    headerMatch: "Pengembangan Diri",
    dimension: "Pengembangan Diri & Karir",
  },
  { headerMatch: "Lingkungan Kerja", dimension: "Lingkungan Kerja" },
  { headerMatch: "Benefit", dimension: "Benefit & Kompensasi" },
  {
    headerMatch: "Komitmen",
    dimension: "Komitmen & Nilai Perusahaan",
  },
];

export const ITEM_TO_DIMENSION_MAP: Record<string, string> = {
  Q1: "Organisasi",
  Q2: "Organisasi",
  Q3: "Organisasi",
  Q4: "Organisasi",
  Q5: "Pekerjaan",
  Q6: "Pekerjaan",
  Q7: "Pekerjaan",
  Q8: "Pekerjaan",
  Q9: "Pekerjaan",
  Q10: "Pekerjaan",
  Q11: "Pengembangan Diri & Karir",
  Q12: "Pengembangan Diri & Karir",
  Q13: "Pengembangan Diri & Karir",
  Q14: "Pengembangan Diri & Karir",
  Q15: "Pengembangan Diri & Karir",
  Q16: "Lingkungan Kerja",
  Q17: "Lingkungan Kerja",
  Q18: "Lingkungan Kerja",
  Q19: "Lingkungan Kerja",
  Q20: "Benefit & Kompensasi",
  Q21: "Benefit & Kompensasi",
  Q22: "Benefit & Kompensasi",
  Q23: "Komitmen & Nilai Perusahaan",
  Q24: "Komitmen & Nilai Perusahaan",
  Q25: "Komitmen & Nilai Perusahaan",
};

export interface RespondentSurveyRow {
  unit: string;
  csiPct?: number;
  qScores?: number[];
  qItemMap?: Record<string, number | null>;
  enpsCat?: string;
  aspects: Record<string, number>;
}

export interface SurveyItemAggregate {
  qCode: string;
  dimension: string;
  validN: number;
  totalRespondents: number;
  avgScore: number | null;
  satisfiedPct: number | null;
}

export function findSimakQItemColumnIndices(
  header: string[]
): Array<{ idx: number; qCode: string }> {
  const qItemIndices: Array<{ idx: number; qCode: string }> = [];
  for (let qNum = 1; qNum <= 25; qNum++) {
    const qCode = `Q${qNum}`;
    // Matches "Q1", "Q01", "[Q1] teks...", "Q1. teks...", "Q1 - teks..." by header name (never by fixed column index)
    const re = new RegExp(`^(?:\\[\\s*)?q\\s*0?${qNum}(?:\\s*\\])?(?:\\b|\\s|:|-|\\.)`, "i");
    const idx = header.findIndex((c) => re.test(String(c || "").trim()));
    if (idx !== -1) qItemIndices.push({ idx, qCode });
  }
  return qItemIndices;
}

export function parseSimakQItemRow(
  cols: string[],
  qItemIndices: Array<{ idx: number; qCode: string }>
): { qItemMap: Record<string, number | null>; completeScores: number[] } {
  const qItemMap: Record<string, number | null> = {};
  const completeScores: number[] = [];
  for (const qi of qItemIndices) {
    const rawCell = (cols[qi.idx] || "").trim();
    if (!rawCell || rawCell === "-") {
      qItemMap[qi.qCode] = null;
    } else {
      const parsedVal = Number(rawCell.replace(",", "."));
      if (Number.isFinite(parsedVal) && parsedVal >= 1 && parsedVal <= 5) {
        qItemMap[qi.qCode] = parsedVal;
        completeScores.push(parsedVal);
      } else {
        qItemMap[qi.qCode] = null;
      }
    }
  }
  return { qItemMap, completeScores };
}

/**
 * Menghitung agregat per butir Q1–Q25 secara dinamis.
 * Sel kosong atau "-" bernilai null dan TIDAK pernah diubah menjadi 0 maupun diimputasi.
 */
export function computeItemAggregatesFromRespondents(
  respondents: RespondentSurveyRow[]
): SurveyItemAggregate[] {
  const totalRespondents = respondents.length;
  const out: SurveyItemAggregate[] = [];

  for (let i = 1; i <= 25; i++) {
    const qCode = `Q${i}`;
    const dimension = ITEM_TO_DIMENSION_MAP[qCode] || "Lainnya";
    const validVals: number[] = [];

    for (const r of respondents) {
      let val: number | null = null;
      if (r.qItemMap && qCode in r.qItemMap) {
        val = r.qItemMap[qCode];
      } else if (Array.isArray(r.qScores) && r.qScores.length === 25) {
        val = r.qScores[i - 1];
      }
      if (typeof val === "number" && Number.isFinite(val) && val >= 1 && val <= 5) {
        validVals.push(val);
      }
    }

    const validN = validVals.length;
    const avgScore =
      validN > 0
        ? Number((validVals.reduce((a, b) => a + b, 0) / validN).toFixed(2))
        : null;
    const satisfiedPct =
      validN > 0
        ? Number(((validVals.filter((v) => v >= 4).length / validN) * 100).toFixed(1))
        : null;

    out.push({
      qCode,
      dimension,
      validN,
      totalRespondents,
      avgScore,
      satisfiedPct,
    });
  }

  return out;
}

export interface AspectStat {
  dimension: string;
  respondentCount: number;
  avgCsiPct: number;
  satisfiedCount: number;
  satisfiedPct: number;
}

export interface ResponseQualitySummary {
  uniformCount: number;
  uniformPct: number;
  nonUniformTotal: number;
  nonUniformSatisfiedCount: number;
  nonUniformSatisfiedPct: number;
}

export interface ComputedSurveyAggregates {
  totalRespondents: number;
  satisfiedCount: number;
  satisfiedPct: number;
  satisfiedPct2Dec: number;
  lowerBoundPct: number | null;
  lowerBoundPct2Dec: number | null;
  avgCsiPct: number;
  avgCsiPct2Dec: number;
  aspectStats: AspectStat[];
  quality: ResponseQualitySummary;
}

export function resolveRespondentCsiPct(row: RespondentSurveyRow): number {
  if (Array.isArray(row.qScores) && row.qScores.length > 0) {
    const sum = row.qScores.reduce((a, b) => a + b, 0);
    return (sum / (row.qScores.length * 5)) * 100;
  }
  return Number(row.csiPct ?? 0);
}

export function isRespondentSatisfied(
  row: RespondentSurveyRow,
  csiThreshold: number
): boolean {
  if (Array.isArray(row.qScores) && row.qScores.length === 25 && csiThreshold === 80) {
    const sum = row.qScores.reduce((a, b) => a + b, 0);
    return sum >= 100;
  }
  return resolveRespondentCsiPct(row) >= csiThreshold;
}

/**
 * Jawaban seragam (straight-lining):
 * - Bila skor butir Q1–Q25 tersedia: seluruh butir identik.
 * - Proksi bila butir tidak tersedia: seluruh skor aspek tepat 4,00.
 */
export function isUniformResponse(row: RespondentSurveyRow): boolean {
  if (Array.isArray(row.qScores) && row.qScores.length > 0) {
    return new Set(row.qScores).size === 1;
  }
  const aspectValues = Object.values(row.aspects || {});
  if (aspectValues.length < SURVEY_ASPECT_COLS.length) return false;
  return aspectValues.every((v) => Math.abs(v - 4) < 1e-6);
}

export function computeSurveyAggregatesFromRespondents(
  respondents: RespondentSurveyRow[],
  options: {
    csiThreshold: number;
    activeEmployeesCount?: number | null;
  }
): ComputedSurveyAggregates {
  const total = respondents.length;
  const threshold = options.csiThreshold;

  if (total === 0) {
    return {
      totalRespondents: 0,
      satisfiedCount: 0,
      satisfiedPct: 0,
      satisfiedPct2Dec: 0,
      lowerBoundPct: null,
      lowerBoundPct2Dec: null,
      avgCsiPct: 0,
      avgCsiPct2Dec: 0,
      aspectStats: [],
      quality: {
        uniformCount: 0,
        uniformPct: 0,
        nonUniformTotal: 0,
        nonUniformSatisfiedCount: 0,
        nonUniformSatisfiedPct: 0,
      },
    };
  }

  let satisfiedCount = 0;
  let csiSum = 0;
  let uniformCount = 0;
  let nonUniformTotal = 0;
  let nonUniformSatisfiedCount = 0;

  for (const r of respondents) {
    const csi = resolveRespondentCsiPct(r);
    const sat = isRespondentSatisfied(r, threshold);
    const uniform = isUniformResponse(r);

    csiSum += csi;
    if (sat) satisfiedCount += 1;
    if (uniform) {
      uniformCount += 1;
    } else {
      nonUniformTotal += 1;
      if (sat) nonUniformSatisfiedCount += 1;
    }
  }

  const satisfiedPct2Dec = Number(((satisfiedCount / total) * 100).toFixed(2));
  const satisfiedPct = Number(((satisfiedCount / total) * 100).toFixed(1));
  const avgCsiPct2Dec = Number((csiSum / total).toFixed(2));
  const avgCsiPct = Number((csiSum / total).toFixed(1));

  const active = options.activeEmployeesCount ?? null;
  const lowerBoundPct2Dec =
    active && active > 0
      ? Number(((satisfiedCount / active) * 100).toFixed(2))
      : null;
  const lowerBoundPct =
    active && active > 0
      ? Number(((satisfiedCount / active) * 100).toFixed(1))
      : null;

  const aspectStats: AspectStat[] = [];
  for (const ac of SURVEY_ASPECT_COLS) {
    const vals = respondents
      .map((r) => r.aspects[ac.dimension])
      .filter((v): v is number => v !== undefined);
    if (vals.length === 0) continue;

    const avg15 = vals.reduce((a, b) => a + b, 0) / vals.length;
    const avgAspectCsi = Number(((avg15 / 5) * 100).toFixed(1));
    const satCount = vals.filter((v) => (v / 5) * 100 >= threshold).length;
    const satPct = Number(((satCount / vals.length) * 100).toFixed(1));

    aspectStats.push({
      dimension: ac.dimension,
      respondentCount: vals.length,
      avgCsiPct: avgAspectCsi,
      satisfiedCount: satCount,
      satisfiedPct: satPct,
    });
  }

  return {
    totalRespondents: total,
    satisfiedCount,
    satisfiedPct,
    satisfiedPct2Dec,
    lowerBoundPct,
    lowerBoundPct2Dec,
    avgCsiPct,
    avgCsiPct2Dec,
    aspectStats,
    quality: {
      uniformCount,
      uniformPct: Number(((uniformCount / total) * 100).toFixed(1)),
      nonUniformTotal,
      nonUniformSatisfiedCount,
      nonUniformSatisfiedPct:
        nonUniformTotal > 0
          ? Number(((nonUniformSatisfiedCount / nonUniformTotal) * 100).toFixed(1))
          : 0,
    },
  };
}

export interface OfficialKpiSummaryInput {
  overallRow?: {
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
  } | null;
  metadata?: {
    total_respondents?: number | null;
    satisfied_official_count?: number | null;
    complete_25_count?: number | null;
  } | null;
  /** Semua baris unit (termasuk N < 5, tidak pernah difilter min_cell_n untuk total). */
  unitRows?: Array<{
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
  }>;
  activeEmployeesCount?: number | null;
}

export interface OfficialKpiSummary {
  totalRespondents: number | null;
  satisfiedCount: number | null;
  satisfiedPct: number | null;
  satisfiedPct2Dec: number | null;
  lowerBoundPct: number | null;
  lowerBoundPct2Dec: number | null;
  avgCsiPct: number | null;
}

/**
 * Fungsi bersama untuk menghitung ringkasan KPI resmi di Dashboard, Pelaporan, dan ReportModel.
 * Tidak membuang unit ber-N < 5 dari total keseluruhan.
 */
export function computeOfficialKpiSummary(
  input: OfficialKpiSummaryInput
): OfficialKpiSummary {
  const overall = input.overallRow ?? null;
  const meta = input.metadata ?? null;
  const units = (input.unitRows || []).filter((u) => u.respondent_count > 0);

  const unitTotalN = units.reduce((acc, u) => acc + u.respondent_count, 0);
  const totalRespondents =
    meta?.total_respondents && meta.total_respondents > 0
      ? Number(meta.total_respondents)
      : overall?.respondent_count && overall.respondent_count > 0
      ? Number(overall.respondent_count)
      : unitTotalN > 0
      ? unitTotalN
      : null;

  const satisfiedCount =
    meta?.satisfied_official_count !== null &&
    meta?.satisfied_official_count !== undefined
      ? Number(meta.satisfied_official_count)
      : overall?.satisfied_pct !== null &&
        overall?.satisfied_pct !== undefined &&
        overall.respondent_count > 0
      ? Math.round((Number(overall.satisfied_pct) / 100) * overall.respondent_count)
      : null;

  let avgCsiPct: number | null = null;
  if (overall?.avg_csi !== null && overall?.avg_csi !== undefined) {
    avgCsiPct = Number(overall.avg_csi);
  } else if (unitTotalN > 0) {
    const validCsiUnits = units.filter((u) => u.avg_csi !== null);
    const csiDenom = validCsiUnits.reduce((acc, u) => acc + u.respondent_count, 0);
    if (csiDenom > 0) {
      const weighted = validCsiUnits.reduce(
        (acc, u) => acc + Number(u.avg_csi) * u.respondent_count,
        0
      );
      avgCsiPct = Number((weighted / csiDenom).toFixed(1));
    }
  }

  let satisfiedPct: number | null = null;
  let satisfiedPct2Dec: number | null = null;
  if (overall?.satisfied_pct !== null && overall?.satisfied_pct !== undefined) {
    satisfiedPct = Number(overall.satisfied_pct);
    satisfiedPct2Dec =
      satisfiedCount !== null && totalRespondents && totalRespondents > 0
        ? Number(((satisfiedCount / totalRespondents) * 100).toFixed(2))
        : satisfiedPct;
  } else if (satisfiedCount !== null && totalRespondents && totalRespondents > 0) {
    satisfiedPct2Dec = Number(((satisfiedCount / totalRespondents) * 100).toFixed(2));
    satisfiedPct = Number(((satisfiedCount / totalRespondents) * 100).toFixed(1));
  } else if (unitTotalN > 0) {
    const validSatUnits = units.filter((u) => u.satisfied_pct !== null);
    const satDenom = validSatUnits.reduce((acc, u) => acc + u.respondent_count, 0);
    if (satDenom > 0) {
      const weighted = validSatUnits.reduce(
        (acc, u) => acc + Number(u.satisfied_pct) * u.respondent_count,
        0
      );
      satisfiedPct = Number((weighted / satDenom).toFixed(1));
      satisfiedPct2Dec = Number((weighted / satDenom).toFixed(2));
    }
  }

  const active = input.activeEmployeesCount ?? null;
  const lowerBoundPct =
    satisfiedCount !== null && active && active > 0
      ? Number(((satisfiedCount / active) * 100).toFixed(1))
      : null;
  const lowerBoundPct2Dec =
    satisfiedCount !== null && active && active > 0
      ? Number(((satisfiedCount / active) * 100).toFixed(2))
      : null;

  return {
    totalRespondents,
    satisfiedCount,
    satisfiedPct,
    satisfiedPct2Dec,
    lowerBoundPct,
    lowerBoundPct2Dec,
    avgCsiPct,
  };
}

export interface JobLevelAggregateRow {
  round: string;
  unit_id: number | null;
  job_level: string | null;
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
  enps_promoter_pct?: number | null;
  enps_passive_pct?: number | null;
  enps_detractor_pct?: number | null;
}

const MERGE_AC_LEVELS = new Set(["A", "B", "C"]);

/**
 * Menggabungkan sel level jabatan A, B, C apabila terdapat sel dengan N < minCellN
 * menjadi satu baris agregat "Level A–C" per (round, dimension).
 */
export function mergeSmallJobLevelCells<T extends JobLevelAggregateRow>(
  rows: T[],
  minCellN = 5
): T[] {
  const byGroup = new Map<string, T[]>();
  const passthrough: T[] = [];

  for (const r of rows) {
    const lvl = (r.job_level || "").trim().toUpperCase();
    if (!r.unit_id && MERGE_AC_LEVELS.has(lvl)) {
      const key = `${r.round}::${r.dimension}`;
      const list = byGroup.get(key) || [];
      list.push(r);
      byGroup.set(key, list);
    } else {
      passthrough.push(r);
    }
  }

  const mergedRows: T[] = [];
  for (const groupRows of byGroup.values()) {
    const needsMerge = groupRows.some((r) => r.respondent_count < minCellN);
    if (!needsMerge || groupRows.length <= 1) {
      mergedRows.push(...groupRows);
      continue;
    }

    const totalN = groupRows.reduce((s, r) => s + r.respondent_count, 0);
    const csiRows = groupRows.filter((r) => r.avg_csi !== null);
    const csiN = csiRows.reduce((s, r) => s + r.respondent_count, 0);
    const avgCsi =
      csiN > 0
        ? Number(
            (
              csiRows.reduce(
                (s, r) => s + Number(r.avg_csi) * r.respondent_count,
                0
              ) / csiN
            ).toFixed(1)
          )
        : null;

    const satRows = groupRows.filter((r) => r.satisfied_pct !== null);
    const satN = satRows.reduce((s, r) => s + r.respondent_count, 0);
    const satPct =
      satN > 0
        ? Number(
            (
              satRows.reduce(
                (s, r) => s + Number(r.satisfied_pct) * r.respondent_count,
                0
              ) / satN
            ).toFixed(1)
          )
        : null;

    const template = groupRows[0];
    mergedRows.push({
      ...template,
      job_level: "Level A–C",
      respondent_count: totalN,
      avg_csi: avgCsi,
      satisfied_pct: satPct,
    });
  }

  return [...mergedRows, ...passthrough];
}

export interface UnitAggregateRow {
  round: string;
  unit_id: number | null;
  unit_name?: string | null;
  job_level: string | null;
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
}

/**
 * Menggabungkan unit kerja ber-N < minCellN menjadi satu baris agregat
 * "Gabungan Unit (N < 5)" per (round, dimension) apabila total gabungannya >= minCellN.
 * Jika total gabungan masih < minCellN, baris dibiarkan agar ditekan oleh applyDisclosureControl().
 */
export function mergeSmallUnitCells<T extends UnitAggregateRow>(
  rows: T[],
  minCellN = 5
): T[] {
  const byGroup = new Map<string, T[]>();
  const passthrough: T[] = [];

  for (const r of rows) {
    if (
      (r.unit_id || r.unit_name) &&
      !r.job_level &&
      r.respondent_count > 0 &&
      r.respondent_count < minCellN
    ) {
      const key = `${r.round}::${r.dimension}`;
      const list = byGroup.get(key) || [];
      list.push(r);
      byGroup.set(key, list);
    } else {
      passthrough.push(r);
    }
  }

  const mergedRows: T[] = [];
  for (const groupRows of byGroup.values()) {
    const totalN = groupRows.reduce((s, r) => s + r.respondent_count, 0);
    if (totalN < minCellN || groupRows.length <= 1) {
      mergedRows.push(...groupRows);
      continue;
    }

    const csiRows = groupRows.filter((r) => r.avg_csi !== null);
    const csiN = csiRows.reduce((s, r) => s + r.respondent_count, 0);
    const avgCsi =
      csiN > 0
        ? Number(
            (
              csiRows.reduce(
                (s, r) => s + Number(r.avg_csi) * r.respondent_count,
                0
              ) / csiN
            ).toFixed(1)
          )
        : null;

    const satRows = groupRows.filter((r) => r.satisfied_pct !== null);
    const satN = satRows.reduce((s, r) => s + r.respondent_count, 0);
    const satPct =
      satN > 0
        ? Number(
            (
              satRows.reduce(
                (s, r) => s + Number(r.satisfied_pct) * r.respondent_count,
                0
              ) / satN
            ).toFixed(1)
          )
        : null;

    const template = groupRows[0];
    mergedRows.push({
      ...template,
      unit_id: -1,
      unit_name: `Gabungan Unit (N < ${minCellN})`,
      respondent_count: totalN,
      avg_csi: avgCsi,
      satisfied_pct: satPct,
    });
  }

  return [...passthrough, ...mergedRows];
}

export const ITEM_SHORT_LABEL_MAP: Record<string, string> = {
  Q20: "Besaran gaji",
  Q21: "Paket benefit dan tunjangan",
  Q22: "Kebijakan dan sistem pengupahan",
};

/**
 * Menentukan identitas siklus/periode survei secara dinamis (siklus Jul–Jun Yayasan),
 * tanpa hardcode DEFAULT '2026-2027'.
 */
export function resolveSurveyPeriodKey(params?: {
  explicitPeriodKey?: string | null;
  closeDate?: string | null;
  snapshotDate?: string | null;
  fallbackDate?: Date;
}): string {
  const explicit = String(params?.explicitPeriodKey ?? "").trim();
  if (/^\d{4}-\d{4}$/.test(explicit) || /^[A-Za-z0-9_-]{4,40}$/.test(explicit)) {
    return explicit;
  }

  const candidateDate = String(params?.closeDate ?? params?.snapshotDate ?? "").trim();
  const isoMatch = candidateDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (Number.isFinite(year) && Number.isFinite(month) && month >= 1 && month <= 12) {
      return month >= 7 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
    }
  }

  const d = params?.fallbackDate ?? new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  return m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
