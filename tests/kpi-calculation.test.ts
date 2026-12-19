import test from "node:test";
import assert from "node:assert/strict";
import {
  computeOfficialKpiSummary,
  computeSurveyAggregatesFromRespondents,
  mergeSmallJobLevelCells,
  mergeSmallUnitCells,
  type RespondentSurveyRow,
} from "../src/lib/kpi-calculation";

function buildGolden20261210Fixture(): RespondentSurveyRow[] {
  const rows: RespondentSurveyRow[] = [];

  // Target per-aspect satisfied counts out of 445:
  // Organisasi: 347 (78.0%), Pekerjaan: 314 (70.6%), Pengembangan: 287 (64.5%),
  // Lingkungan: 284 (63.8%), Benefit: 268 (60.2%), Komitmen: 325 (73.0%)
  const aspectTargets = {
    Organisasi: 347,
    Pekerjaan: 314,
    "Pengembangan Diri & Karir": 287,
    "Lingkungan Kerja": 284,
    "Benefit & Kompensasi": 268,
    "Komitmen & Nilai Perusahaan": 325,
  };

  // Total sum of Q1..Q25 across 445 respondents so avg CSI = (sum * 0.8) / 445 = 77.47%
  // 43093 * 0.8 / 445 = 77.4683... -> 77.47%
  // 128 uniform rows each have 25 x 4 = 100 (sum = 12800).
  // Remaining 317 rows need sum = 43093 - 12800 = 30293.
  // 113 satisfied non-uniform rows: 113 * 110 = 12430.
  // 204 unsatisfied non-uniform rows: need 30293 - 12430 = 17863 (avg ~87.56).
  const totalNonUnifSat = 113;
  const totalNonUnifUnsat = 204;
  const unsatBaseSum = 87; // 204 * 87 = 17748; + 115 = 17863

  // Include small units (N < 5) to prove they are NOT dropped from overall totals
  const unitForIndex = (i: number): string => {
    if (i < 3) return "Unit Kecil A"; // N=3 (<5)
    if (i < 7) return "Unit Kecil B"; // N=4 (<5)
    if (i < 150) return "Unit Pendidikan SDIT";
    if (i < 300) return "Unit Pendidikan SMPIT & SMAIT";
    return "Yayasan & Sekretariat";
  };

  for (let i = 0; i < 445; i++) {
    let qScores: number[];
    if (i < 128) {
      // 128 straight-lining respondents: all 25 items = 4 (CSI = 80.0%, uniform)
      qScores = Array(25).fill(4);
    } else if (i < 128 + totalNonUnifSat) {
      // 113 satisfied non-uniform: sum = 110 (CSI = 88.0%)
      qScores = [...Array(10).fill(5), ...Array(15).fill(4)];
    } else {
      const unsatIdx = i - (128 + totalNonUnifSat);
      const targetSum = unsatIdx < 115 ? unsatBaseSum + 1 : unsatBaseSum; // 88 or 87 (<100)
      // Construct non-uniform 25 items summing to targetSum (all in 1..5)
      const base = Math.floor(targetSum / 25); // 3
      const rem = targetSum - base * 25; // 12 or 13
      qScores = Array.from({ length: 25 }, (_, j) => (j < rem ? base + 1 : base));
    }

    const aspects: Record<string, number> = {};
    for (const [dim, targetCount] of Object.entries(aspectTargets)) {
      aspects[dim] = i < targetCount ? 4.2 : 3.4;
    }

    rows.push({
      unit: unitForIndex(i),
      qScores,
      aspects,
    });
  }

  return rows;
}

test("Golden Test (Survei 2026-12-10): % puas, batas bawah, rata-rata CSI, aspek, dan jawaban seragam", () => {
  const respondents = buildGolden20261210Fixture();
  const agg = computeSurveyAggregatesFromRespondents(respondents, {
    csiThreshold: 80,
    activeEmployeesCount: 513,
  });

  // 1. % puas: 241/445 = 54,16% (tidak membuang unit N < 5!)
  assert.equal(agg.totalRespondents, 445);
  assert.equal(agg.satisfiedCount, 241);
  assert.equal(agg.satisfiedPct2Dec, 54.16);
  assert.equal(agg.satisfiedPct, 54.2);

  // 2. Batas bawah: 241/513 = 46,98%
  assert.equal(agg.lowerBoundPct2Dec, 46.98);
  assert.equal(agg.lowerBoundPct, 47.0);

  // 3. Rata-rata CSI: 77,47%
  assert.equal(agg.avgCsiPct2Dec, 77.47);
  assert.equal(agg.avgCsiPct, 77.5);

  // 4. % puas per aspek: 78,0 / 70,6 / 64,5 / 63,8 / 60,2 / 73,0
  const byDim = Object.fromEntries(agg.aspectStats.map((a) => [a.dimension, a.satisfiedPct]));
  assert.equal(byDim["Organisasi"], 78.0);
  assert.equal(byDim["Pekerjaan"], 70.6);
  assert.equal(byDim["Pengembangan Diri & Karir"], 64.5);
  assert.equal(byDim["Lingkungan Kerja"], 63.8);
  assert.equal(byDim["Benefit & Kompensasi"], 60.2);
  assert.equal(byDim["Komitmen & Nilai Perusahaan"], 73.0);

  // 5. Jawaban seragam: 128 dari 445 (28,8%); % puas tanpa mereka: 113/317 = 35,6%
  assert.equal(agg.quality.uniformCount, 128);
  assert.equal(agg.quality.uniformPct, 28.8);
  assert.equal(agg.quality.nonUniformTotal, 317);
  assert.equal(agg.quality.nonUniformSatisfiedCount, 113);
  assert.equal(agg.quality.nonUniformSatisfiedPct, 35.6);
});

test("Proksi jawaban seragam (tanpa Q1-Q25): semua skor aspek tepat 4,00", () => {
  const proxyRows: RespondentSurveyRow[] = [
    {
      unit: "Unit A",
      csiPct: 80,
      aspects: {
        Organisasi: 4.0,
        Pekerjaan: 4.0,
        "Pengembangan Diri & Karir": 4.0,
        "Lingkungan Kerja": 4.0,
        "Benefit & Kompensasi": 4.0,
        "Komitmen & Nilai Perusahaan": 4.0,
      },
    },
    {
      unit: "Unit A",
      csiPct: 76,
      aspects: {
        Organisasi: 4.2,
        Pekerjaan: 3.5,
        "Pengembangan Diri & Karir": 3.8,
        "Lingkungan Kerja": 3.8,
        "Benefit & Kompensasi": 3.7,
        "Komitmen & Nilai Perusahaan": 3.8,
      },
    },
  ];
  const agg = computeSurveyAggregatesFromRespondents(proxyRows, {
    csiThreshold: 80,
    activeEmployeesCount: 10,
  });
  assert.equal(agg.quality.uniformCount, 1);
  assert.equal(agg.quality.uniformPct, 50.0);
  assert.equal(agg.quality.nonUniformTotal, 1);
  assert.equal(agg.quality.nonUniformSatisfiedCount, 0);
  assert.equal(agg.quality.nonUniformSatisfiedPct, 0);
});

test("Konsistensi fungsi bersama computeOfficialKpiSummary (Dashboard, Reports, ReportModel)", () => {
  const summary = computeOfficialKpiSummary({
    overallRow: {
      respondent_count: 445,
      avg_csi: 77.5,
      satisfied_pct: 54.2,
    },
    metadata: {
      total_respondents: 445,
      satisfied_official_count: 241,
      complete_25_count: 445,
    },
    unitRows: [
      { respondent_count: 3, avg_csi: 60.0, satisfied_pct: 33.3 },
      { respondent_count: 4, avg_csi: 70.0, satisfied_pct: 50.0 },
      { respondent_count: 438, avg_csi: 77.7, satisfied_pct: 54.3 },
    ],
    activeEmployeesCount: 513,
  });

  assert.equal(summary.totalRespondents, 445);
  assert.equal(summary.satisfiedCount, 241);
  assert.equal(summary.satisfiedPct, 54.2);
  assert.equal(summary.satisfiedPct2Dec, 54.16);
  assert.equal(summary.lowerBoundPct, 47.0);
  assert.equal(summary.lowerBoundPct2Dec, 46.98);
  assert.equal(summary.avgCsiPct, 77.5);
});

test("Penggabungan sel level jabatan N < 5 (A-C) pada laporan", () => {
  const merged = mergeSmallJobLevelCells(
    [
      { round: "P1", unit_id: null, job_level: "A", dimension: "Keseluruhan", respondent_count: 2, avg_csi: 85.0, satisfied_pct: 100.0 },
      { round: "P1", unit_id: null, job_level: "B", dimension: "Keseluruhan", respondent_count: 2, avg_csi: 80.0, satisfied_pct: 50.0 },
      { round: "P1", unit_id: null, job_level: "C", dimension: "Keseluruhan", respondent_count: 4, avg_csi: 75.0, satisfied_pct: 50.0 },
      { round: "P1", unit_id: null, job_level: "G", dimension: "Keseluruhan", respondent_count: 150, avg_csi: 76.0, satisfied_pct: 52.0 },
    ],
    5
  );

  const ac = merged.find((r) => r.job_level === "Level A–C");
  assert.ok(ac, "Sel A, B, C yang N < 5 harus digabung menjadi Level A–C");
  assert.equal(ac.respondent_count, 8);
  assert.equal(ac.avg_csi, 78.8);
  assert.equal(ac.satisfied_pct, 62.5);
  assert.equal(merged.some((r) => r.job_level === "A"), false);
  assert.equal(merged.some((r) => r.job_level === "G"), true);
});

test("Penggabungan unit ber-N < 5 menjadi Gabungan Unit saat total >= 5", () => {
  const merged = mergeSmallUnitCells(
    [
      { round: "P1", unit_id: 1, unit_name: "Unit Kecil 1", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 2, avg_csi: 80.0, satisfied_pct: 50.0 },
      { round: "P1", unit_id: 2, unit_name: "Unit Kecil 2", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 4, avg_csi: 75.0, satisfied_pct: 50.0 },
      { round: "P1", unit_id: 3, unit_name: "Unit Besar", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 50, avg_csi: 78.0, satisfied_pct: 56.0 },
    ],
    5
  );

  const combined = merged.find((r) => r.unit_name === "Gabungan Unit (N < 5)");
  assert.ok(combined, "Unit kecil N < 5 harus digabung bila total >= 5");
  assert.equal(combined.respondent_count, 6);
  assert.equal(combined.avg_csi, 76.7);
  assert.equal(combined.satisfied_pct, 50.0);
  assert.equal(merged.some((r) => r.unit_name === "Unit Kecil 1"), false);
  assert.equal(merged.some((r) => r.unit_name === "Unit Besar"), true);
});
