import test from "node:test";
import assert from "node:assert/strict";
import { computeCrossSessionThemeRankingV3 } from "../src/lib/fgd-ranking";
import { computeNativeRunFingerprint } from "../src/lib/fgd-native-system1";
import { NATIVE_S2_ENGINE_VERSION } from "../src/lib/fgd-native-system2";
import { triangulateNativeTopic } from "../src/lib/fgd-native-system2-triangulation";
import {
  findSimakQItemColumnIndices,
  parseSimakQItemRow,
  computeItemAggregatesFromRespondents,
} from "../src/lib/kpi-calculation";
import { applyDisclosureControl, resolveMinCellN } from "../src/lib/disclosure";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { buildReportModel } from "../src/lib/report-model";

test("Final Validation 1: Dual-mode identical snapshot produces WORKING_ANALYSIS vs OFFICIAL_RESULTS cleanly", () => {
  const fx = createEdgeCaseSimulationFixture();
  const baseSess = fx.sessions[0];
  const baseTheme = fx.themes[0];

  const sharedSnapshot = {
    ...fx,
    surveyRespondedCount: 320,
    gatesPassedAll: true,
    hasDistinctReviewer: true,
    surveyMetadata: {
      ...fx.surveyMetadata!,
      total_respondents: 320,
      complete_25_count: 320,
      satisfied_official_count: 160,
      missing_item_count: 0,
      is_simulation: 0,
    },
    surveyAggregates: [
      {
        round: "P1",
        unit_id: null,
        job_level: null,
        dimension: "Keseluruhan",
        respondent_count: 320,
        avg_csi: 78.0,
        satisfied_pct: 50.0,
      },
    ],
    sessions: [
      {
        ...baseSess,
        id: 1,
        plan_code: "FGD-2",
        group_name: "Level G",
        status: "SELESAI",
        participant_count: 8,
        is_simulation: 0,
      },
    ],
    themes: [
      {
        ...baseTheme,
        id: 1,
        session_id: 1,
        theme_category: "Tema Resmi Disetujui",
        theme_status: "DISETUJUI",
        mapping_status: "DISETUJUI",
        quote_approved: 1,
        anonymized_quote: "Kutipan resmi aman untuk dipublikasikan.",
        is_simulation: 0,
      },
      {
        ...baseTheme,
        id: 2,
        session_id: 1,
        theme_category: "Tema Draf Internal",
        theme_status: "DRAF",
        mapping_status: "USULAN",
        quote_approved: 0,
        anonymized_quote: "KUTIPAN_DRAF_RAHASIA",
        is_simulation: 0,
      },
      {
        ...baseTheme,
        id: 3,
        session_id: 1,
        theme_category: "Tema Ditolak Reviewer",
        theme_status: "DITOLAK",
        mapping_status: "DITOLAK",
        quote_approved: 1,
        anonymized_quote: "KUTIPAN_DITOLAK_RAHASIA",
        is_simulation: 0,
      },
    ],
    themeVotes: [
      {
        session_id: 1,
        theme_category: "Tema Resmi Disetujui",
        cards_green: 2,
        cards_yellow: 4,
        cards_blue: 1,
        stickers: 9,
        sticker_record_status: "RECORDED_VALUE" as const,
      },
      {
        session_id: 1,
        theme_category: "Tema Draf Internal",
        cards_green: 0,
        cards_yellow: 2,
        cards_blue: 1,
        stickers: 0,
        sticker_record_status: "NOT_RECORDED" as const,
      },
    ],
  };

  const workingModel = buildReportModel({
    ...sharedSnapshot,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Draf" },
  });
  const officialModel = buildReportModel({
    ...sharedSnapshot,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
  });

  assert.equal(workingModel.meta.status, "Draf");
  assert.equal(workingModel.fgdReport.rankingV3?.mode, "WORKING_ANALYSIS");
  assert.equal(workingModel.fgdReport.rankingV3?.items.length, 2);
  assert.equal(workingModel.fgdReport.rejectedHistory?.length, 1);

  assert.equal(officialModel.meta.status, "Final");
  assert.equal(officialModel.fgdReport.rankingV3?.mode, "OFFICIAL_RESULTS");
  assert.equal(officialModel.fgdReport.rankingV3?.items.length, 1);
  assert.equal(officialModel.fgdReport.rankingV3?.items[0].theme_category, "Tema Resmi Disetujui");
  assert.equal(officialModel.section4.officialSatisfiedPct, 50);
  assert.equal(officialModel.section3.totalRespondentsN, 320);
});

test("Final Validation 2: Scenarios A-E without speaker attribution & sticker 4-state + D2=24", () => {
  const sessions = [
    { id: 1, status: "SELESAI", is_simulation: 0, job_level: "Level G" },
    { id: 2, status: "SELESAI", is_simulation: 0, job_level: "Level F" },
  ];

  // A: 1 mention, B: 20 mentions in 1 session, C: 2 paraphrases in 1 session, D: 2 sessions, E: 2 distinct issues in aspect B
  const themes = [
    { id: 1, session_id: 1, theme_category: "A_Satu_Sebut", frequency: 1, csi_dimension: "Work", mapped_aspect: "P", action_category: "TINGGI", anonymized_quote: "q1", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
    ...Array.from({ length: 20 }, (_, i) => ({
      id: 10 + i,
      session_id: 1,
      theme_category: "B_Ulang_20x",
      frequency: 1,
      csi_dimension: "Work",
      mapped_aspect: "P",
      action_category: "TINGGI",
      anonymized_quote: `qB${i}`,
      quote_approved: 1,
      theme_status: "DISETUJUI",
      mapping_status: "DISETUJUI",
      is_superseded: 0,
    })),
    { id: 40, session_id: 1, theme_category: "C_Parafrase", frequency: 1, csi_dimension: "Organization", mapped_aspect: "O", action_category: "SEDANG", anonymized_quote: "qC1", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
    { id: 41, session_id: 1, theme_category: "C_Parafrase", frequency: 1, csi_dimension: "Organization", mapped_aspect: "O", action_category: "SEDANG", anonymized_quote: "qC2", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
    { id: 50, session_id: 1, theme_category: "D_Lintas_Sesi", frequency: 1, csi_dimension: "Personal Development", mapped_aspect: "K", action_category: "TINGGI", anonymized_quote: "qD1", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
    { id: 51, session_id: 2, theme_category: "D_Lintas_Sesi", frequency: 1, csi_dimension: "Personal Development", mapped_aspect: "K", action_category: "TINGGI", anonymized_quote: "qD2", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
    { id: 60, session_id: 1, theme_category: "E_Isu_B1_Gaji", frequency: 1, csi_dimension: "Benefits & Compensation", mapped_aspect: "B", action_category: "TINGGI", anonymized_quote: "qE1", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
    { id: 61, session_id: 1, theme_category: "E_Isu_B2_Tunjangan", frequency: 1, csi_dimension: "Benefits & Compensation", mapped_aspect: "B", action_category: "SEDANG", anonymized_quote: "qE2", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
  ];

  // D2 complete 8-participant stickers: 9 + 7 + 5 + 3 + 0 = 24 + NOT_RECORDED & UNKNOWN cases
  const votes = [
    { session_id: 1, theme_category: "D_Lintas_Sesi", cards_green: 1, cards_yellow: 3, cards_blue: 2, stickers: 9, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" as const },
    { session_id: 1, theme_category: "B_Ulang_20x", cards_green: 0, cards_yellow: 4, cards_blue: 1, stickers: 7, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" as const },
    { session_id: 1, theme_category: "E_Isu_B1_Gaji", cards_green: 0, cards_yellow: 2, cards_blue: 1, stickers: 5, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" as const },
    { session_id: 1, theme_category: "E_Isu_B2_Tunjangan", cards_green: 0, cards_yellow: 1, cards_blue: 1, stickers: 3, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" as const },
    { session_id: 1, theme_category: "A_Satu_Sebut", cards_green: 0, cards_yellow: 1, cards_blue: 0, stickers: 0, tradeoff_votes: 0, sticker_record_status: "RECORDED_ZERO" as const },
    { session_id: 1, theme_category: "C_Parafrase", cards_green: 1, cards_yellow: 0, cards_blue: 0, stickers: 0, tradeoff_votes: 0, sticker_record_status: "NOT_RECORDED" as const },
    { session_id: 2, theme_category: "D_Lintas_Sesi", cards_green: 0, cards_yellow: 2, cards_blue: 1, stickers: 0, tradeoff_votes: 0, sticker_record_status: "UNKNOWN" as const },
  ];

  const v3 = computeCrossSessionThemeRankingV3({
    themes,
    votes,
    sessions,
    mode: "OFFICIAL_RESULTS",
    isRealMode: true,
    sessionPlanCodeMap: { 1: "FGD-2", 2: "FGD-3" },
  });

  const itemB = v3.items.find((x) => x.theme_category === "B_Ulang_20x")!;
  const itemD = v3.items.find((x) => x.theme_category === "D_Lintas_Sesi")!;
  const itemE1 = v3.items.find((x) => x.theme_category === "E_Isu_B1_Gaji")!;
  const itemE2 = v3.items.find((x) => x.theme_category === "E_Isu_B2_Tunjangan")!;
  const itemA = v3.items.find((x) => x.theme_category === "A_Satu_Sebut")!;
  const itemC = v3.items.find((x) => x.theme_category === "C_Parafrase")!;

  assert.equal(itemB.session_count, 1);
  assert.equal(itemD.session_count, 2);
  assert.equal(itemE1.session_count, 1);
  assert.equal(itemE2.session_count, 1);

  const d2StickersTotal =
    itemD.stickers_detail.find((s) => s.session_id === 1)!.stickers +
    itemB.total_stickers +
    itemE1.total_stickers +
    itemE2.total_stickers +
    itemA.total_stickers;
  assert.equal(d2StickersTotal, 24);
  assert.equal(itemA.stickers_detail[0].sticker_record_status, "RECORDED_ZERO");
  assert.equal(itemC.stickers_detail[0].sticker_record_status, "NOT_RECORDED");
  assert.equal(itemD.stickers_detail.find((s) => s.session_id === 2)!.sticker_record_status, "UNKNOWN");
});

test("Final Validation 3: S2 version identity & input_fingerprint sensitivity", () => {
  assert.equal(NATIVE_S2_ENGINE_VERSION, "v1.1-native-s2");
  const base = {
    sessionId: 1,
    transcriptId: 10,
    transcriptVersion: 1,
    taxonomyVersion: "v1.2-taxonomy",
    dictionaryVersion: "v1.2-dict",
    engineVersion: "v1.2-s1+v1.0-native-s2",
    s2EngineVersion: "v1.0-native-s2",
    s1Versions: "v1.2-taxonomy:v1.2-dict",
    csiSnapshot: "P1-2026",
  };
  const h1 = computeNativeRunFingerprint(base);
  const h2 = computeNativeRunFingerprint({
    ...base,
    engineVersion: "v1.2-s1+v1.1-native-s2",
    s2EngineVersion: "v1.1-native-s2",
  });
  const h3 = computeNativeRunFingerprint({ ...base, csiSnapshot: "P2-2027" });
  assert.notEqual(h1, h2);
  assert.notEqual(h1, h3);
});

test("Final Validation 4: 4 Triangulation Verdicts", () => {
  const csiAggregates = {
    round: "P1" as const,
    periodLabel: "P1-2026",
    totalRespondents: 320,
    aspects: [
      { dimension: "Benefit & Kompensasi", respondentCount: 320, avgCsiPct: 68.5, satisfiedPct: 42.0 },
      { dimension: "Komitmen & Nilai Perusahaan", respondentCount: 320, avgCsiPct: 86.2, satisfiedPct: 81.0 },
      { dimension: "Pekerjaan", respondentCount: 320, avgCsiPct: 79.0, satisfiedPct: 68.0 },
    ],
    itemsQ1ToQ25: [{ qCode: "Q20", dimension: "Benefit & Kompensasi", validN: 320, totalRespondents: 320, avgScore: 3.1, satisfiedPct: 40.0 }],
  };

  const r1 = triangulateNativeTopic({ aspectCode: "B", findingPolarity: "PROBLEM", linkedSurveyItems: ["Q20"], csiAggregates });
  const r2 = triangulateNativeTopic({ aspectCode: "N", findingPolarity: "PROBLEM", linkedSurveyItems: [], csiAggregates });
  const r3 = triangulateNativeTopic({ aspectCode: "P", findingPolarity: "MIXED", linkedSurveyItems: [], csiAggregates });
  const r4 = triangulateNativeTopic({ aspectCode: "X", findingPolarity: "PROBLEM", linkedSurveyItems: [], csiAggregates });

  assert.equal(r1.verdict, "MENGUATKAN");
  assert.equal(r2.verdict, "TIDAK_KONSISTEN");
  assert.equal(r3.verdict, "NETRAL");
  assert.equal(r4.verdict, "BELUM_DAPAT_DINILAI");
});

test("Final Validation 5: [Q1]-[Q25] random order, empty/minus -> null (never 0)", () => {
  const header = ["Timestamp", "[Q25] Loyalitas", "[Q1] Kebijakan", "[Q12] Pelatihan"];
  const indices = findSimakQItemColumnIndices(header);
  assert.deepEqual(indices.map((x) => x.qCode).sort(), ["Q1", "Q12", "Q25"]);

  const row1 = parseSimakQItemRow(["2026-12-01", "5", "", "-"], indices);
  assert.equal(row1.qItemMap.Q25, 5);
  assert.equal(row1.qItemMap.Q1, null);
  assert.equal(row1.qItemMap.Q12, null);

  const aggs = computeItemAggregatesFromRespondents([
    { unit: "Unit Uji", qItemMap: row1.qItemMap, aspects: {} },
    { unit: "Unit Uji", qItemMap: { Q1: 4, Q12: 2, Q25: null }, aspects: {} },
  ]);
  const q1 = aggs.find((a) => a.qCode === "Q1")!;
  const q25 = aggs.find((a) => a.qCode === "Q25")!;
  assert.equal(q1.validN, 1);
  assert.equal(q1.avgScore, 4);
  assert.equal(q25.validN, 1);
  assert.equal(q25.avgScore, 5);
});

test("Final Validation 6: Disclosure control floor max(5, config) for 4/5 and 7/8", () => {
  const lowCfg = resolveMinCellN("4");
  assert.equal(lowCfg.minCellN, 5);
  assert.equal(lowCfg.belowFloorWarning, true);

  const highCfg = resolveMinCellN("7");
  assert.equal(highCfg.minCellN, 7);
  assert.equal(highCfg.belowFloorWarning, false);

  const disc = applyDisclosureControl(
    [
      { unit_id: 1, unit_name: "Unit A", respondent_count: 6, avg_csi: 75, satisfied_pct: 50 },
      { unit_id: 2, unit_name: "Unit B", respondent_count: 8, avg_csi: 82, satisfied_pct: 75 },
      { unit_id: 3, unit_name: "Unit C", respondent_count: 15, avg_csi: 85, satisfied_pct: 80 },
    ],
    { minCellN: highCfg.minCellN, hasComparisonTotal: true }
  );
  // Unit A (N=6 < 7) suppressed + 1 complementary suppression (Unit B N=8) -> only Unit C visible
  assert.equal(disc.visible.length, 1);
  assert.equal(disc.visible[0].unit_name, "Unit C");
});
