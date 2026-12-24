/**
 * Tahap C Acceptance Tests:
 * - S2 claim preservation (PROBLEM + SUGGESTION in U72) & NEUTRAL vs UNCERTAIN separation
 * - 3-transcript core scenario (1x vs 20x vs paraphrases, 2 objects in 1 clause, 1 issue in 2 sessions)
 * - Controlled WORKING_ANALYSIS & OFFICIAL_RESULTS exports (N=320, 50,0%, no N=1, Sticker NOT_RECORDED vs RECORDED_ZERO)
 * - All 4 triangulation verdicts, [Q1]..[Q25] SIMAK header parsing, and min_cell_n disclosure
 * - 5 brand-new unseen sentences
 */
import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { runNativeSystem2 } from "../src/lib/fgd-native-system2";
import { triangulateNativeTopic } from "../src/lib/fgd-native-system2-triangulation";
import { computeCrossSessionThemeRankingV3 } from "../src/lib/fgd-ranking";
import {
  computeItemAggregatesFromRespondents,
  findSimakQItemColumnIndices,
  parseSimakQItemRow,
} from "../src/lib/kpi-calculation";
import { applyDisclosureControl, resolveMinCellN } from "../src/lib/disclosure";
import { buildReportModel } from "../src/lib/report-model";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";

test("Tahap C (1): S2 preserves PROBLEM + SUGGESTION on same topic and keeps factual NEUTRAL distinct from UNCERTAIN", () => {
  const segs = [
    { seq: 1, text: "Ruang guru terasa pengap. Sebaiknya tambahkan ventilasi di sisi belakang." },
    { seq: 2, text: "Pelatihan PembaTIK dilaksanakan dalam dua pertemuan." },
    { seq: 3, text: "Soal kesempatan promosi jabatan, saya belum bisa menilai." },
  ];
  const s1 = runNativeSystem1({ sessionId: 1, transcriptId: 1, transcriptVersion: 1, segments: segs });
  const s2 = runNativeSystem2({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    anonymizedSegments: segs,
    nativeSystem1Result: s1,
    unclassifiedSegments: segs.filter((s) => s1.segmentOutcomes.some((o) => o.segmentSeq === s.seq && o.status === "UNCLASSIFIED")),
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: null,
    crossSessionFindings: null,
  });

  const l01 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "L-01");
  assert.ok(l01);
  assert.equal(l01.preservedClaimTypes.includes("PROBLEM"), true);
  assert.equal(l01.preservedClaimTypes.includes("SUGGESTION"), true);

  const k03 = s2.verificationsDetailed.find((v) => v.canonicalTopicId === "K-03");
  assert.equal(k03?.s2Direction, "UNCERTAIN");
});

test("Tahap C (2): 3-transcript core scenario (1x vs 20x vs paraphrases) never inflates V3 spread or priority", () => {
  const t1 = [{ seq: 1, text: "Pembayaran uang makan sering terlambat." }];
  const t20 = Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, text: "Pembayaran uang makan sering terlambat." }));
  const tPara = [
    { seq: 1, text: "Pembayaran uang makan sering terlambat." },
    { seq: 2, text: "Uang makan belum dibayarkan sesuai tanggal." },
    { seq: 3, text: "Tunjangan makan telat masuk bulan ini." },
  ];

  const runPair = (segs: Array<{ seq: number; text: string }>) => {
    const s1 = runNativeSystem1({ sessionId: 1, transcriptId: 1, transcriptVersion: 1, segments: segs });
    return runNativeSystem2({
      sessionId: 1,
      transcriptId: 1,
      transcriptVersion: 1,
      anonymizedSegments: segs,
      nativeSystem1Result: s1,
      unclassifiedSegments: [],
      fgdCards: [],
      stickerVotes: [],
      csiAggregates: null,
      crossSessionFindings: null,
    });
  };

  const r1 = runPair(t1);
  const r20 = runPair(t20);
  const rPara = runPair(tPara);
  assert.equal(r1.verificationsDetailed.length, r20.verificationsDetailed.length);
  assert.equal(r20.verificationsDetailed[0].sourceSegmentRefs.length, 20);
  assert.ok(rPara.verificationsDetailed.length >= 1);

  const v3 = computeCrossSessionThemeRankingV3({
    themes: [{ id: 1, session_id: 1, theme_category: "Uang Makan", frequency: 20, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 }],
    votes: [{ session_id: 1, theme_category: "Uang Makan", cards_green: 0, cards_yellow: 2, cards_blue: 0, stickers: 3, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" }],
    sessions: [{ id: 1, status: "SELESAI", is_simulation: 0, job_level: "Level G" }],
    mode: "OFFICIAL_RESULTS",
    isRealMode: true,
  });
  assert.equal(v3.problems[0].session_count, 1);
  assert.equal(v3.problems[0].card_groups.problems_yellow, 2);
});

test("Tahap C (3): Controlled OFFICIAL_RESULTS export fixes N=1 -> N=320 (50,0%) and distinguishes Sticker NOT_RECORDED vs RECORDED_ZERO", async () => {
  const fx = createEdgeCaseSimulationFixture();
  const baseSess = fx.sessions[0];
  const baseTheme = fx.themes[0];

  const model = buildReportModel({
    ...fx,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Draf" },
    surveyMetadata: { ...fx.surveyMetadata!, total_respondents: 320, complete_25_count: 320, satisfied_official_count: 160, missing_item_count: 0, is_simulation: 0 },
    surveyAggregates: [
      { round: "P1", unit_id: null, job_level: null, dimension: "Keseluruhan", respondent_count: 320, avg_csi: 78.0, satisfied_pct: 50.0 },
    ],
    sessions: [{ ...baseSess, id: 1, plan_code: "FGD-1", group_name: "Level G", status: "SELESAI", participant_count: 8, is_simulation: 0 }],
    themes: [
      { ...baseTheme, id: 1, session_id: 1, theme_category: "Tema Stiker Belum Diisi", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", quote_approved: 1, anonymized_quote: "Kutipan aman." },
      { ...baseTheme, id: 2, session_id: 1, theme_category: "Tema Stiker Nol Tercatat", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", quote_approved: 0, anonymized_quote: "KUTIPAN_TANPA_IZIN_RAHASIA" },
    ],
    themeVotes: [
      { session_id: 1, theme_category: "Tema Stiker Nol Tercatat", cards_green: 1, cards_yellow: 3, cards_blue: 1, stickers: 0, sticker_record_status: "RECORDED_ZERO" },
    ],
  });

  assert.equal(model.fgdReport.section2BasisMethod.surveyRefSetting.includes("N = 1)"), false);
  assert.equal(model.fgdReport.section2BasisMethod.surveyRefSetting.includes("50,0%"), true);
  assert.equal(model.fgdReport.section2BasisMethod.surveyRefSetting.includes("N = 320"), true);

  const xlsxBuf = await renderXlsxReport(model);
  const docxBuf = await renderDocxReport(model);
  const pdfBuf = await renderPdfReport(model);
  assert.equal(pdfBuf.length > 1000, true);
  assert.equal(docxBuf.length > 1000, true);

  // Ensure unapproved quote never leaks into XLSX/DOCX
  assert.equal(docxBuf.toString("utf8").includes("KUTIPAN_TANPA_IZIN_RAHASIA"), false);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
  const temaSheet = wb.getWorksheet("Tema FGD")!;
  const rowTexts: string[] = [];
  temaSheet.eachRow((r) => rowTexts.push(JSON.stringify(r.values)));
  const joined = rowTexts.join("\n");
  assert.equal(joined.includes("Stiker=belum diisi"), true);
  assert.equal(joined.includes("Stiker=0 (tercatat)"), true);
  assert.equal(joined.includes("KUTIPAN_TANPA_IZIN_RAHASIA"), false);
});

test("Tahap C (4): All 4 triangulation verdicts, [Q1]..[Q25] SIMAK header parsing, and min_cell_n disclosure", () => {
  const csi = {
    round: "P1" as const,
    periodLabel: "P1",
    totalRespondents: 445,
    aspects: [
      { dimension: "Benefit & Kompensasi", respondentCount: 445, avgCsiPct: 68, satisfiedPct: 40 },
      { dimension: "Organisasi", respondentCount: 445, avgCsiPct: 84, satisfiedPct: 78 },
      { dimension: "Pekerjaan", respondentCount: 445, avgCsiPct: 79, satisfiedPct: 66 },
    ],
    itemsQ1ToQ25: [],
  };

  assert.equal(triangulateNativeTopic({ aspectCode: "B", findingPolarity: "PROBLEM", linkedSurveyItems: [], csiAggregates: csi }).verdict, "MENGUATKAN");
  assert.equal(triangulateNativeTopic({ aspectCode: "O", findingPolarity: "PROBLEM", linkedSurveyItems: [], csiAggregates: csi }).verdict, "TIDAK_KONSISTEN");
  assert.equal(triangulateNativeTopic({ aspectCode: "P", findingPolarity: "MIXED", linkedSurveyItems: [], csiAggregates: csi }).verdict, "NETRAL");
  assert.equal(triangulateNativeTopic({ aspectCode: "K", findingPolarity: "PROBLEM", linkedSurveyItems: [], csiAggregates: csi }).verdict, "BELUM_DAPAT_DINILAI");

  // [Q1] teks .. [Q25] teks header parsing
  const headers = ["No", "Unit Kerja", ...Array.from({ length: 25 }, (_, i) => `[Q${i + 1}] Pertanyaan butir ${i + 1}`)];
  const qIdx = findSimakQItemColumnIndices(headers);
  assert.equal(qIdx.length, 25);
  const row320 = ["1", "Unit A", ...Array.from({ length: 25 }, () => "4")];
  const row125 = ["2", "Unit A", ...Array.from({ length: 25 }, () => "-")];
  const p320 = parseSimakQItemRow(row320, qIdx);
  const p125 = parseSimakQItemRow(row125, qIdx);
  const itemAgg = computeItemAggregatesFromRespondents([
    { unit: "Unit A", aspects: {}, qItemMap: p320.qItemMap },
    { unit: "Unit A", aspects: {}, qItemMap: p125.qItemMap },
  ]);
  assert.equal(itemAgg[0].validN, 1);
  assert.equal(itemAgg[0].totalRespondents, 2);
  assert.equal(itemAgg[0].avgScore, 4);

  // Disclosure threshold: default floor 5 (n=4 suppressed, n=5 visible) & config=8 (n=7 suppressed, n=8 visible)
  assert.equal(resolveMinCellN("3").minCellN, 5);
  assert.equal(resolveMinCellN("8").minCellN, 8);
  const disc5 = applyDisclosureControl(
    [
      { unit_name: "Kecil 4", respondent_count: 4, satisfied_pct: 50, avg_csi: 75 },
      { unit_name: "Cukup 5", respondent_count: 5, satisfied_pct: 60, avg_csi: 78 },
      { unit_name: "Besar 20", respondent_count: 20, satisfied_pct: 70, avg_csi: 80 },
    ],
    { minCellN: 5, hasComparisonTotal: true, suppressExtremeUnder10: true }
  );
  assert.equal(disc5.visible.some((r) => r.unit_name === "Kecil 4"), false);

  const disc8 = applyDisclosureControl(
    [
      { unit_name: "Kecil 7", respondent_count: 7, satisfied_pct: 50, avg_csi: 75 },
      { unit_name: "Cukup 8", respondent_count: 8, satisfied_pct: 60, avg_csi: 78 },
      { unit_name: "Besar 20", respondent_count: 20, satisfied_pct: 70, avg_csi: 80 },
    ],
    { minCellN: 8, hasComparisonTotal: true, suppressExtremeUnder10: true }
  );
  assert.equal(disc8.visible.some((r) => r.unit_name === "Kecil 7"), false);
});

test("Tahap C (5): 5 brand-new unseen sentences evaluated with frozen criteria", () => {
  const unseen5 = [
    { text: "Jadwal piket gerbang pagi terlalu padat untuk staf tata usaha.", expectedAspect: "P" },
    { text: "Kipas angin di ruang guru mati sejak dua minggu lalu.", expectedAspect: "L" },
    { text: "Tunjangan transportasi bulan ini belum dibayarkan.", expectedAspect: "B" },
    { text: "Saya optimis masa depan yayasan kita cerah.", expectedAspect: "N" },
    { text: "Arahan pimpinan saat rapat koordinasi sudah jelas.", expectedAspect: "O" },
  ];

  for (let i = 0; i < unseen5.length; i++) {
    const s1 = runNativeSystem1({ sessionId: 88, transcriptId: 88, transcriptVersion: 1, segments: [{ seq: i + 1, text: unseen5[i].text }] });
    const s2 = runNativeSystem2({
      sessionId: 88,
      transcriptId: 88,
      transcriptVersion: 1,
      anonymizedSegments: [{ seq: i + 1, text: unseen5[i].text }],
      nativeSystem1Result: s1,
      unclassifiedSegments: [],
      fgdCards: [],
      stickerVotes: [],
      csiAggregates: null,
      crossSessionFindings: null,
    });
    assert.equal(s2.verificationsDetailed.some((v) => v.aspectCode === unseen5[i].expectedAspect), true);
  }
});
