/**
 * Pure Deterministic Triangulation for Native System 2 (Tahap B).
 * Reads ONLY authorized aggregate CSI/KPI & Q1-Q25 data (never individual respondent rows).
 * Respects disclosure control and distinguishes dimension-level vs item-level validity.
 */

import type { AspectCode } from "./fgd-ai-v2-types";
import type { NativeSystem2Input } from "./fgd-native-system2-contract";

export type NativeS2TriangulationVerdict =
  | "MENGUATKAN"
  | "TIDAK_KONSISTEN"
  | "NETRAL"
  | "BELUM_DAPAT_DINILAI";

export interface NativeTriangulationResult {
  verdict: NativeS2TriangulationVerdict;
  scopeLevel: "ITEM_DAN_DIMENSI" | "DIMENSI_SAJA" | "TIDAK_TERSEDIA";
  dimensionName: string | null;
  dimensionN: number | null;
  dimensionAvgCsiPct: number | null;
  dimensionSatisfiedPct: number | null;
  matchedItems: Array<{
    qCode: string;
    validN: number;
    avgScore: number | null;
    satisfiedPct: number | null;
  }>;
  notes: string;
}

const ASPECT_TO_CSI_DIMENSION: Record<AspectCode, string | null> = {
  O: "Organisasi",
  P: "Pekerjaan",
  K: "Pengembangan Diri & Karir",
  L: "Lingkungan Kerja",
  B: "Benefit & Kompensasi",
  N: "Komitmen & Nilai Perusahaan",
  X: null,
};

export function triangulateNativeTopic(params: {
  aspectCode: AspectCode;
  findingPolarity: "PROBLEM" | "POSITIVE" | "MIXED" | "UNCERTAIN";
  linkedSurveyItems: string[];
  csiAggregates: NativeSystem2Input["csiAggregates"];
  minCellN?: number;
}): NativeTriangulationResult {
  const minN = Math.max(5, params.minCellN ?? 5);
  const dimName = ASPECT_TO_CSI_DIMENSION[params.aspectCode];

  if (!dimName || !params.csiAggregates || params.csiAggregates.totalRespondents < minN) {
    return {
      verdict: "BELUM_DAPAT_DINILAI",
      scopeLevel: "TIDAK_TERSEDIA",
      dimensionName: dimName,
      dimensionN: null,
      dimensionAvgCsiPct: null,
      dimensionSatisfiedPct: null,
      matchedItems: [],
      notes: !dimName
        ? "Aspek X berada di luar 6 dimensi survei CSI resmi."
        : "Data agregat survei CSI belum tersedia atau jumlah responden berada di bawah ambang kerahasiaan (N < 5).",
    };
  }

  const dimRow = params.csiAggregates.aspects.find(
    (a) => a.dimension.toLowerCase() === dimName.toLowerCase()
  );

  if (!dimRow || dimRow.respondentCount < minN || dimRow.avgCsiPct === null) {
    return {
      verdict: "BELUM_DAPAT_DINILAI",
      scopeLevel: "TIDAK_TERSEDIA",
      dimensionName: dimName,
      dimensionN: dimRow?.respondentCount ?? null,
      dimensionAvgCsiPct: null,
      dimensionSatisfiedPct: null,
      matchedItems: [],
      notes: `Agregat dimensi ${dimName} belum tersedia atau ditekan oleh aturan N < ${minN}.`,
    };
  }

  // Only match explicit single Q-codes (never guess a single Q23/Q24/Q25 from a range "Q23-Q25")
  const explicitQCodes = params.linkedSurveyItems.filter((q) => /^Q\d+$/i.test(q.trim()));
  const matchedItems = explicitQCodes
    .map((q) =>
      params.csiAggregates!.itemsQ1ToQ25.find(
        (it) => it.qCode.toUpperCase() === q.trim().toUpperCase()
      )
    )
    .filter((it): it is NonNullable<typeof it> => Boolean(it && it.validN >= minN && it.avgScore !== null))
    .map((it) => ({
      qCode: it.qCode,
      validN: it.validN,
      avgScore: it.avgScore,
      satisfiedPct: it.satisfiedPct,
    }));

  const scopeLevel: NativeTriangulationResult["scopeLevel"] =
    matchedItems.length > 0 ? "ITEM_DAN_DIMENSI" : "DIMENSI_SAJA";

  const avgCsi = dimRow.avgCsiPct;
  const satPct = dimRow.satisfiedPct ?? null;
  const isLowDim = avgCsi < 80 || (satPct !== null && satPct < 65);
  const isHighDim = avgCsi >= 80 && (satPct === null || satPct >= 70);

  let verdict: NativeS2TriangulationVerdict = "NETRAL";
  let notes = "";

  if (params.findingPolarity === "PROBLEM") {
    if (isLowDim) {
      verdict = "MENGUATKAN";
      notes = `Temuan masalah FGD sejalan dengan skor dimensi ${dimName} (N=${dimRow.respondentCount}, rata-rata CSI=${avgCsi}%).`;
    } else if (isHighDim) {
      verdict = "TIDAK_KONSISTEN";
      notes = `Rata-rata dimensi ${dimName} tinggi (CSI=${avgCsi}%, N=${dimRow.respondentCount}), namun rata-rata survei tinggi tidak membatalkan pengalaman negatif dalam FGD.`;
    } else {
      verdict = "NETRAL";
      notes = `Skor dimensi ${dimName} berada pada rentang menengah (CSI=${avgCsi}%, N=${dimRow.respondentCount}).`;
    }
  } else if (params.findingPolarity === "POSITIVE") {
    if (isHighDim) {
      verdict = "MENGUATKAN";
      notes = `Apresiasi FGD sejalan dengan skor dimensi ${dimName} (CSI=${avgCsi}%, N=${dimRow.respondentCount}).`;
    } else if (isLowDim) {
      verdict = "TIDAK_KONSISTEN";
      notes = `Terdapat apresiasi FGD pada ${dimName}, namun agregat survei menunjukkan tekanan (CSI=${avgCsi}%, N=${dimRow.respondentCount}).`;
    } else {
      verdict = "NETRAL";
      notes = `Skor dimensi ${dimName} netral (CSI=${avgCsi}%, N=${dimRow.respondentCount}).`;
    }
  } else if (params.findingPolarity === "MIXED") {
    verdict = "NETRAL";
    notes = `Temuan FGD bersifat campuran pada ${dimName} (CSI=${avgCsi}%, N=${dimRow.respondentCount}).`;
  } else {
    verdict = "BELUM_DAPAT_DINILAI";
    notes = `Arah temuan kualitatif belum pasti sehingga triangulasi terhadap ${dimName} belum dapat disimpulkan.`;
  }

  if (scopeLevel === "DIMENSI_SAJA") {
    notes += " Pembandingan hanya pada tingkat dimensi (data rincian butir Q1–Q25 tidak tersedia atau pemetaan berupa rentang).";
  } else {
    const itemDesc = matchedItems
      .map((m) => `${m.qCode}: validN=${m.validN}, rerata=${m.avgScore}`)
      .join("; ");
    notes += ` Data butir valid: ${itemDesc}.`;
  }

  return {
    verdict,
    scopeLevel,
    dimensionName: dimName,
    dimensionN: dimRow.respondentCount,
    dimensionAvgCsiPct: avgCsi,
    dimensionSatisfiedPct: satPct,
    matchedItems,
    notes,
  };
}
