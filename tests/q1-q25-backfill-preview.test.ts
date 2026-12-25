import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import XLSX from "xlsx";
import { computeNativeRunFingerprint } from "../src/lib/fgd-native-system1";

const dynamicImport = new Function("p", "return import(p);") as (p: string) => Promise<any>;

// Load ESM preview helper via native dynamic import so tests compile cleanly under CJS tsconfig.test.json
async function loadPreview() {
  const targetUrl = pathToFileURL(path.join(process.cwd(), "scripts", "preview-q1-q25-backfill.mjs")).href;
  return await dynamicImport(targetUrl);
}

function buildSyntheticWorkbookBuffer(rows: unknown[][], sheetName = "Respon Pegawai") {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

function makeStandardHeader(permuted = false) {
  const qs = Array.from({ length: 25 }, (_, i) => `[Q${i + 1}] Butir ${i + 1}`);
  if (permuted) qs.reverse();
  return ["Unit Kerja", "CSI Index", ...qs];
}

test("Q1-Q25 Preview: handles permuted header order, different validN, and empty/dash without zero-imputation", async () => {
  const { previewSimakQ1ToQ25Buffer } = await loadPreview();
  const header = makeStandardHeader(true); // reversed order Q25..Q1
  const rows = [
    ["Periode: 12 Sep - 9 Des 2026"],
    header,
    ...Array.from({ length: 6 }, () => ["Unit A", "80", ...Array(25).fill("4")]),
    ["Unit A", "60", "-", ...Array(24).fill("")], // Q25 is '-', Q24..Q1 are '' -> validN stays 6 (NOT 7)
  ];
  const buf = buildSyntheticWorkbookBuffer(rows);
  const res = previewSimakQ1ToQ25Buffer(buf, { expectedPeriodSubstr: "12 sep - 9 des 2026" });

  assert.equal(res.totalRespondents, 7);
  assert.equal(res.complete25Count, 6);
  assert.equal(res.missingItemRespondents, 1);
  assert.equal(res.items.length, 25);
  assert.equal(res.items[0].qCode, "Q1");
  assert.equal(res.items[0].validN, 6);
  assert.equal(res.items[0].avgScore, 4);
  assert.equal(res.items[0].satisfiedPct, 100);
});

test("Q1-Q25 Preview: rejects value 0, duplicate Q headers, and wrong period", async () => {
  const { previewSimakQ1ToQ25Buffer } = await loadPreview();

  // 1. Value 0 rejected
  const header = makeStandardHeader(false);
  const badValBuf = buildSyntheticWorkbookBuffer([
    header,
    ["Unit A", "80", "0", ...Array(24).fill("4")],
  ]);
  assert.throws(() => previewSimakQ1ToQ25Buffer(badValBuf), /bilangan bulat 1-5/);

  // 2. Duplicate Q1 header rejected
  const dupHeader = [...header, "[Q1] Duplikat"];
  const dupBuf = buildSyntheticWorkbookBuffer([
    dupHeader,
    ["Unit A", "80", ...Array(26).fill("4")],
  ]);
  assert.throws(() => previewSimakQ1ToQ25Buffer(dupBuf), /duplikat/);

  // 3. Wrong period rejected
  const periodBuf = buildSyntheticWorkbookBuffer([
    ["Periode: Putaran 2 2027"],
    header,
    ["Unit A", "80", ...Array(25).fill("4")],
  ]);
  assert.throws(
    () => previewSimakQ1ToQ25Buffer(periodBuf, { expectedPeriodSubstr: "12 sep - 9 des 2026" }),
    /Periode survei tidak cocok/
  );
});

test("Q1-Q25 Preview: enforces max(5, config) suppression and unit filtering", async () => {
  const { previewSimakQ1ToQ25Buffer } = await loadPreview();
  const header = makeStandardHeader(false);
  const rows = [
    header,
    ...Array.from({ length: 6 }, () => ["Unit A", "80", ...Array(25).fill("5")]),
    ...Array.from({ length: 3 }, () => ["Unit B", "60", ...Array(25).fill("3")]),
  ];
  const buf = buildSyntheticWorkbookBuffer(rows);

  // Filter only Unit B (N=3) -> suppressed under floor 5
  const resUnitB = previewSimakQ1ToQ25Buffer(buf, { unitFilter: "Unit B", minCellN: 3 });
  assert.equal(resUnitB.minCellN, 5);
  assert.equal(resUnitB.items[0].suppressed, true);
  assert.equal(resUnitB.items[0].avgScore, null);
  assert.equal(resUnitB.items[0].satisfiedPct, null);

  // All units with minCellN=7 -> N=9 is visible, whereas Unit A alone (N=6) is suppressed
  const resUnitA = previewSimakQ1ToQ25Buffer(buf, { unitFilter: "Unit A", minCellN: 7 });
  assert.equal(resUnitA.items[0].suppressed, true);
});

test("Native S2 Fingerprint: changes when csiSnapshot reflects Q1-Q25 backfill", () => {
  const base = {
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    taxonomyVersion: "v1.2-taxonomy",
    dictionaryVersion: "v1.2-dict",
    engineVersion: "v1.2-s1+v1.1-native-s2",
    s2EngineVersion: "v1.1-native-s2",
    s1Versions: "v1.2-taxonomy:v1.2-dict",
  };
  const hNoItems = computeNativeRunFingerprint({ ...base, csiSnapshot: "Survei P1|items=0" });
  const hWithItems = computeNativeRunFingerprint({ ...base, csiSnapshot: "Survei P1|items=25:n320" });
  assert.notEqual(hNoItems, hWithItems);
});

test("resolveSurveyPeriodKey resolves Jul-Jun cycle dynamically without hardcoded default", async () => {
  const { resolveSurveyPeriodKey } = await import("../src/lib/kpi-calculation");
  assert.equal(resolveSurveyPeriodKey({ closeDate: "2026-12-09" }), "2026-2027");
  assert.equal(resolveSurveyPeriodKey({ closeDate: "2027-05-31" }), "2026-2027");
  assert.equal(resolveSurveyPeriodKey({ closeDate: "2027-07-01" }), "2027-2028");
  assert.equal(resolveSurveyPeriodKey({ closeDate: "2025-11-10" }), "2025-2026");
  assert.equal(resolveSurveyPeriodKey({ explicitPeriodKey: "2028-2029", closeDate: "2026-12-09" }), "2028-2029");
});

test("buildCsiSnapshotForFingerprint: order-invariant, sensitive to Q1-Q25 availability, period, scope & disclosure", async () => {
  const { buildCsiSnapshotForFingerprint } = await import("../src/lib/fgd-native-system2-triangulation");
  const aspectsA = [
    { dimension: "Organisasi", respondentCount: 445, avgCsiPct: 79.1, satisfiedPct: 60.0 },
    { dimension: "Benefit & Kompensasi", respondentCount: 445, avgCsiPct: 71.2, satisfiedPct: 45.0 },
  ];
  const aspectsReversed = [...aspectsA].reverse();
  const itemsA = [
    { qCode: "Q20", dimension: "Benefit & Kompensasi", validN: 320, totalRespondents: 445, avgScore: 3.57, satisfiedPct: 62.2 },
    { qCode: "Q21", dimension: "Benefit & Kompensasi", validN: 320, totalRespondents: 445, avgScore: 3.67, satisfiedPct: 68.4 },
  ];
  const itemsReversed = [...itemsA].reverse();

  const sDimOnly = buildCsiSnapshotForFingerprint({
    round: "P1",
    periodKey: "2026-2027",
    periodLabel: "Survei P1 (2026-2027)",
    scopeType: "YAYASAN",
    totalRespondents: 445,
    aspects: aspectsA,
    itemsQ1ToQ25: [],
  });
  const sWithItems = buildCsiSnapshotForFingerprint({
    round: "P1",
    periodKey: "2026-2027",
    periodLabel: "Survei P1 (2026-2027)",
    scopeType: "YAYASAN",
    totalRespondents: 445,
    aspects: aspectsA,
    itemsQ1ToQ25: itemsA,
  });
  const sWithItemsReordered = buildCsiSnapshotForFingerprint({
    round: "P1",
    periodKey: "2026-2027",
    periodLabel: "Survei P1 (2026-2027)",
    scopeType: "YAYASAN",
    totalRespondents: 445,
    aspects: aspectsReversed,
    itemsQ1ToQ25: itemsReversed,
  });
  const sDifferentPeriod = buildCsiSnapshotForFingerprint({
    round: "P1",
    periodKey: "2027-2028",
    periodLabel: "Survei P1 (2027-2028)",
    scopeType: "YAYASAN",
    totalRespondents: 445,
    aspects: aspectsA,
    itemsQ1ToQ25: itemsA,
  });
  const sSuppressedItem = buildCsiSnapshotForFingerprint({
    round: "P1",
    periodKey: "2026-2027",
    periodLabel: "Survei P1 (2026-2027)",
    scopeType: "YAYASAN",
    totalRespondents: 445,
    aspects: aspectsA,
    itemsQ1ToQ25: [
      { ...itemsA[0], validN: 4 },
      itemsA[1],
    ],
  });

  assert.notEqual(sDimOnly, sWithItems);
  assert.equal(sWithItems, sWithItemsReordered);
  assert.notEqual(sWithItems, sDifferentPeriod);
  assert.notEqual(sWithItems, sSuppressedItem);
});

test("Native S2 Triangulation: DIMENSI_SAJA vs ITEM_DAN_DIMENSI, Q20/Q21/Q22 distinction, Yayasan scope & negative FGD preservation", async () => {
  const { runNativeSystem1 } = await import("../src/lib/fgd-native-system1");
  const { runNativeSystem2 } = await import("../src/lib/fgd-native-system2");

  const segments = [
    { seq: 1, text: "Besaran gaji pokok masih dirasakan kurang dibandingkan beban tugas di unit kami." },
    { seq: 2, text: "Tunjangan transportasi dan uang makan belum merata untuk staf operasional." },
    { seq: 3, text: "Informasi kebijakan dan sistem pengupahan serta slip gaji sering terlambat dijelaskan." },
    { seq: 4, text: "Lingkungan kerja dan hubungan tim sudah cukup baik dan mendukung." },
  ];

  const s1 = runNativeSystem1({
    sessionId: 99,
    transcriptId: 1,
    transcriptVersion: 1,
    segments,
    existingManualThemeNames: [],
  });

  const aspects = [
    { dimension: "Organisasi", respondentCount: 445, avgCsiPct: 79.7, satisfiedPct: 62.0 },
    { dimension: "Pekerjaan", respondentCount: 445, avgCsiPct: 78.6, satisfiedPct: 58.0 },
    { dimension: "Pengembangan Diri & Karir", respondentCount: 445, avgCsiPct: 75.7, satisfiedPct: 52.0 },
    { dimension: "Lingkungan Kerja", respondentCount: 445, avgCsiPct: 75.6, satisfiedPct: 51.0 },
    { dimension: "Benefit & Kompensasi", respondentCount: 445, avgCsiPct: 72.2, satisfiedPct: 45.0 },
    { dimension: "Komitmen & Nilai Perusahaan", respondentCount: 445, avgCsiPct: 76.8, satisfiedPct: 55.0 },
  ];

  const s2DimOnly = runNativeSystem2({
    sessionId: 99,
    transcriptId: 1,
    transcriptVersion: 1,
    anonymizedSegments: segments,
    nativeSystem1Result: s1,
    unclassifiedSegments: [],
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: {
      round: "P1",
      periodKey: "2026-2027",
      periodLabel: "Survei P1 (2026-2027)",
      scopeType: "YAYASAN",
      totalRespondents: 445,
      aspects,
      itemsQ1ToQ25: [],
    },
    crossSessionFindings: null,
  });

  const s2WithItems = runNativeSystem2({
    sessionId: 99,
    transcriptId: 1,
    transcriptVersion: 1,
    anonymizedSegments: segments,
    nativeSystem1Result: s1,
    unclassifiedSegments: [],
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: {
      round: "P1",
      periodKey: "2026-2027",
      periodLabel: "Survei P1 (2026-2027)",
      scopeType: "YAYASAN",
      totalRespondents: 445,
      aspects,
      itemsQ1ToQ25: [
        { qCode: "Q20", dimension: "Benefit & Kompensasi", validN: 320, totalRespondents: 445, avgScore: 3.57, satisfiedPct: 62.2 },
        { qCode: "Q21", dimension: "Benefit & Kompensasi", validN: 320, totalRespondents: 445, avgScore: 3.67, satisfiedPct: 68.4 },
        { qCode: "Q22", dimension: "Benefit & Kompensasi", validN: 320, totalRespondents: 445, avgScore: 3.6, satisfiedPct: 65.0 },
      ],
    },
    crossSessionFindings: null,
  });

  assert.notEqual(s2DimOnly.sourceLock.csiSnapshotHash, s2WithItems.sourceLock.csiSnapshotHash);
  const benefitDimOnly = s2DimOnly.verificationsDetailed.filter((v) => v.aspectCode === "B");
  const benefitWithItems = s2WithItems.verificationsDetailed.filter((v) => v.aspectCode === "B");
  assert.ok(benefitDimOnly.length >= 1);
  assert.ok(benefitDimOnly.every((v) => v.triangulation.scopeLevel === "DIMENSI_SAJA"));
  assert.ok(benefitWithItems.some((v) => v.triangulation.scopeLevel === "ITEM_DAN_DIMENSI"));
  const allNotes = benefitWithItems.map((v) => v.triangulation.notes).join(" | ");
  assert.ok(allNotes.includes("Besaran gaji") || allNotes.includes("Paket benefit dan tunjangan"));
  assert.ok(allNotes.includes("Cakupan agregat tingkat Yayasan"));
});
