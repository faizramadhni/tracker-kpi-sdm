/**
 * Tahap B Native System 2, Triangulation, V3 Critical Signals & Export Verification Tests.
 */
import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { runNativeSystem2 } from "../src/lib/fgd-native-system2";
import { triangulateNativeTopic } from "../src/lib/fgd-native-system2-triangulation";
import { computeCrossSessionThemeRankingV3 } from "../src/lib/fgd-ranking";
import { buildReportModel } from "../src/lib/report-model";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";

test("Native System 2: detects missed implied grit, resolves historical improvement, distinguishes locations & projector-in-culture-event", () => {
  const segments = [
    { seq: 1, text: "Dulu pelatihan sering dibatalkan. Sejak semester baru pelatihan berjalan baik dan teratur." },
    { seq: 2, text: "Di gedung pertama fasilitas kerja memadai. Di gedung kedua ruang guru masih bocor." },
    { seq: 3, text: "Mesin proyektor rusak saat acara sosialisasi budaya kerja." },
    { seq: 4, text: "Waktu program yayasan hampir berhenti, tim kami terus mencari jalan sampai program itu berjalan lagi." },
    { seq: 5, text: "Tidak ada masalah dengan ketepatan gaji bulan ini." },
    { seq: 6, text: "Silakan tulis satu usulan pada kartu biru, lalu masukkan ke kotak." },
  ];

  const s1 = runNativeSystem1({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    segments,
  });

  const s2 = runNativeSystem2({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    anonymizedSegments: segments,
    nativeSystem1Result: s1,
    unclassifiedSegments: segments.filter((seg) =>
      s1.segmentOutcomes.some((o) => o.segmentSeq === seg.seq && o.status === "UNCLASSIFIED")
    ),
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: {
      round: "P1",
      periodLabel: "Survei P1 (2026-12-10)",
      totalRespondents: 445,
      aspects: [
        { dimension: "Lingkungan Kerja", respondentCount: 445, avgCsiPct: 82.5, satisfiedPct: 72 },
        { dimension: "Komitmen & Nilai Perusahaan", respondentCount: 445, avgCsiPct: 85.0, satisfiedPct: 80 },
      ],
      itemsQ1ToQ25: [],
    },
    crossSessionFindings: null,
  });

  assert.equal(s2.sourceCoverage.completenessStatus, "COMPLETE");
  assert.equal(s2.sourceCoverage.facilitatorPromptSegments, 1);

  // 1. Historical resolution on K-01
  const k01 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "K-01");
  assert.equal(k01?.s2Direction, "HISTORICAL_RESOLVED");
  assert.equal(k01?.contradictionResolution, "TEMPORAL_IMPROVEMENT");
  assert.equal(k01?.verificationStatus, "PARSIAL");

  // 2. Different locations on L-01 -> DIFFERENT_LOCATION
  const l01 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "L-01");
  assert.equal(l01?.authority, "NON_SDM");
  assert.ok(l01 && l01.supportingEvidence.some((e) => e.segmentSeq === 3));

  // 3. Implied grit (seq 4) caught by S2 complementary rule -> N-01 POSITIVE
  const n01 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "N-01");
  assert.equal(n01?.s2Direction, "POSITIVE");
  assert.ok(n01 && n01.sourceSegmentRefs.includes(4));

  // 4. "Tidak ada masalah" -> NO_COMPLAINT_ONLY (not overstated as high satisfaction)
  const b01 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "B-01");
  assert.equal(b01?.s2Direction, "NO_COMPLAINT_ONLY");
});

test("Native System 2: 20x repetition keeps 1 consolidated verification and 20 segment refs", () => {
  const segs = Array.from({ length: 20 }, (_, i) => ({
    seq: i + 1,
    text: "Pembayaran uang makan sering terlambat.",
  }));
  const s1 = runNativeSystem1({ sessionId: 2, transcriptId: 2, transcriptVersion: 1, segments: segs });
  const s2 = runNativeSystem2({
    sessionId: 2,
    transcriptId: 2,
    transcriptVersion: 1,
    anonymizedSegments: segs,
    nativeSystem1Result: s1,
    unclassifiedSegments: [],
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: null,
    crossSessionFindings: null,
  });

  const b02 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "B-02");
  assert.ok(b02);
  assert.equal(b02.sourceSegmentRefs.length, 20);
  assert.equal(b02.triangulation.verdict, "BELUM_DAPAT_DINILAI");
});

test("Native System 2 Triangulation: high survey average does NOT cancel FGD problem and enforces N >= 5", () => {
  const resHigh = triangulateNativeTopic({
    aspectCode: "P",
    findingPolarity: "PROBLEM",
    linkedSurveyItems: ["Q5-Q10"],
    csiAggregates: {
      round: "P1",
      periodLabel: "P1",
      totalRespondents: 445,
      aspects: [{ dimension: "Pekerjaan", respondentCount: 445, avgCsiPct: 84, satisfiedPct: 76 }],
      itemsQ1ToQ25: [],
    },
  });
  assert.equal(resHigh.verdict, "TIDAK_KONSISTEN");
  assert.equal(resHigh.scopeLevel, "DIMENSI_SAJA");
  assert.equal(resHigh.notes.includes("tidak membatalkan pengalaman negatif"), true);

  const resSuppressed = triangulateNativeTopic({
    aspectCode: "P",
    findingPolarity: "PROBLEM",
    linkedSurveyItems: ["Q5"],
    csiAggregates: {
      round: "P1",
      periodLabel: "P1",
      totalRespondents: 3,
      aspects: [{ dimension: "Pekerjaan", respondentCount: 3, avgCsiPct: 60, satisfiedPct: 20 }],
      itemsQ1ToQ25: [],
    },
  });
  assert.equal(resSuppressed.verdict, "BELUM_DAPAT_DINILAI");
});

test("Tahap B V3: separates verification_queue from critical_signals & renders V3 into PDF/DOCX/XLSX", async () => {
  const v3 = computeCrossSessionThemeRankingV3({
    themes: [
      { id: 1, session_id: 1, theme_category: "Draf Biasa", theme_status: "DRAF", mapping_status: "USULAN", is_superseded: 0, evidence_verification_status: "PERLU_VERIFIKASI" },
      { id: 2, session_id: 1, theme_category: "Masalah Kritis Manual", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0, manual_critical_flag: 1, manual_critical_reason: "Dampak operasional langsung" },
    ],
    votes: [
      { session_id: 1, theme_category: "Draf Biasa", cards_green: 0, cards_yellow: 2, cards_blue: 0, stickers: 1, tradeoff_votes: 0 },
      { session_id: 1, theme_category: "Masalah Kritis Manual", cards_green: 0, cards_yellow: 4, cards_blue: 1, stickers: 3, tradeoff_votes: 0 },
    ],
    sessions: [{ id: 1, status: "SELESAI", is_simulation: 0, job_level: "Level F" }],
    mode: "WORKING_ANALYSIS",
    isRealMode: true,
  });

  // Draf Biasa is in verification_queue, NOT critical_signals!
  assert.equal(v3.verification_queue.some((x) => x.theme_category === "Draf Biasa"), true);
  assert.equal(v3.critical_signals.some((x) => x.theme_category === "Draf Biasa"), false);
  assert.equal(v3.critical_signals.some((x) => x.theme_category === "Masalah Kritis Manual"), true);

  // Real PDF, DOCX, XLSX generation check
  const fx = createEdgeCaseSimulationFixture();
  const model = buildReportModel(fx);
  const pdfBuf = await renderPdfReport(model);
  const docxBuf = await renderDocxReport(model);
  const xlsxBuf = await renderXlsxReport(model);
  assert.equal(pdfBuf.length > 1000, true);
  assert.equal(docxBuf.length > 1000, true);
  assert.equal(xlsxBuf.length > 1000, true);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
  const sheetNames = wb.worksheets.map((w) => w.name);
  assert.deepEqual(sheetNames, ["Tema FGD", "Matriks Tema x Sesi", "Daftar Sesi", "Catatan Data"]);
  const temaSheet = wb.getWorksheet("Tema FGD")!;
  let foundV3 = false;
  temaSheet.eachRow((row) => {
    if (String(row.getCell(1).value || "").includes("Ringkasan Gabungan V3")) foundV3 = true;
  });
  assert.equal(foundV3, true);
  assert.equal(pdfBuf.toString("latin1").startsWith("%PDF-"), true);
});
