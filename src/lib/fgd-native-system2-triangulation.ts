/**
 * Pure Deterministic Triangulation for Native System 2 (Tahap B).
 * Reads ONLY authorized aggregate CSI/KPI & Q1-Q25 data (never individual respondent rows).
 * Respects disclosure control and distinguishes dimension-level vs item-level validity.
 */

import { createHash } from "node:crypto";
import type { AspectCode } from "./fgd-ai-v2-types";
import type { NativeSystem2Input } from "./fgd-native-system2-contract";
import { ITEM_SHORT_LABEL_MAP } from "./kpi-calculation";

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
      .map((m) => {
        const lbl = ITEM_SHORT_LABEL_MAP[m.qCode.toUpperCase()];
        return lbl
          ? `${m.qCode} (${lbl}): validN=${m.validN}, rerata=${m.avgScore}`
          : `${m.qCode}: validN=${m.validN}, rerata=${m.avgScore}`;
      })
      .join("; ");
    notes += ` Data butir valid: ${itemDesc}.`;
  }

  const scopeType = params.csiAggregates.scopeType ?? "YAYASAN";
  if (scopeType === "YAYASAN") {
    notes += " Cakupan agregat tingkat Yayasan (konteks pembanding lintas unit, bukan skor khusus satu level jabatan).";
  } else if (params.csiAggregates.unitName) {
    notes += ` Cakupan unit: ${params.csiAggregates.unitName}.`;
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

/**
 * Menghasilkan ringkasan deterministik & terurut atas seluruh agregat CSI + Q1-Q25
 * untuk kebutuhan input_fingerprint Native System 2.
 * Perubahan urutan baris tidak mengubah hash; perubahan substansi data/periode/disclosure mengubah hash.
 */
export function buildCsiSnapshotForFingerprint(
  csiAggregates: NativeSystem2Input["csiAggregates"],
  minCellN = 5
): string {
  if (!csiAggregates) return "BELUM_TERSEDIA";
  const floor = Math.max(5, minCellN);
  const aspects = [...(csiAggregates.aspects || [])]
    .map((a) => ({
      dimension: String(a.dimension || "").trim(),
      n: Number(a.respondentCount || 0),
      avg: a.avgCsiPct !== null && a.avgCsiPct !== undefined ? Number(Number(a.avgCsiPct).toFixed(2)) : null,
      sat: a.satisfiedPct !== null && a.satisfiedPct !== undefined ? Number(Number(a.satisfiedPct).toFixed(2)) : null,
      suppressed: Number(a.respondentCount || 0) < floor,
    }))
    .sort((a, b) => a.dimension.toLowerCase().localeCompare(b.dimension.toLowerCase()));

  const items = [...(csiAggregates.itemsQ1ToQ25 || [])]
    .map((it) => ({
      qCode: String(it.qCode || "").trim().toUpperCase(),
      validN: Number(it.validN || 0),
      totalRespondents: Number(it.totalRespondents || 0),
      avgScore: it.avgScore !== null && it.avgScore !== undefined ? Number(Number(it.avgScore).toFixed(2)) : null,
      satisfiedPct:
        it.satisfiedPct !== null && it.satisfiedPct !== undefined ? Number(Number(it.satisfiedPct).toFixed(2)) : null,
      suppressed: Number(it.validN || 0) < floor,
    }))
    .sort((a, b) => a.qCode.localeCompare(b.qCode));

  const canonical = {
    periodKey: String(csiAggregates.periodKey || csiAggregates.periodLabel || "UNKNOWN").trim(),
    round: csiAggregates.round,
    scopeType: csiAggregates.scopeType ?? (csiAggregates.unitId ? "UNIT" : "YAYASAN"),
    unitId: csiAggregates.unitId ?? null,
    minCellN: floor,
    totalRespondents: Number(csiAggregates.totalRespondents || 0),
    hasItemsQ1ToQ25: items.length > 0,
    aspects,
    items,
  };

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
