/**
 * Tahap A Integrated Verification Tests:
 * - Ringkasan Gabungan V3 (separating green/yellow/blue/stickers/critical/spread)
 * - Export ReportModel consistency with V3
 * - Native System 1 persistence fingerprint & additive DDL
 * - SIMAK Q1-Q25 dynamic item-level aggregates (320 valid + 125 missing, 0 valid)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { computeCrossSessionThemeRankingV3 } from "../src/lib/fgd-ranking";
import { buildReportModel } from "../src/lib/report-model";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { computeNativeRunFingerprint } from "../src/lib/fgd-native-system1";
import {
  FGD_NATIVE_REVIEW_LOG_DDL,
  FGD_V2_PHASE1_TABLES_DDL,
} from "../src/lib/fgd-ai-v2-ddl";
import {
  computeItemAggregatesFromRespondents,
  type RespondentSurveyRow,
} from "../src/lib/kpi-calculation";

test("Tahap A (Bagian 2): Ringkasan Gabungan V3 separates green strengths from yellow problem priority", () => {
  const v3 = computeCrossSessionThemeRankingV3({
    themes: [
      { id: 1, session_id: 1, theme_category: "Tema A", mapped_aspect: "Lingkungan Kerja", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0, frequency: 1 },
      { id: 2, session_id: 2, theme_category: "Tema A", mapped_aspect: "Lingkungan Kerja", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0, frequency: 1 },
      { id: 3, session_id: 1, theme_category: "Tema B", mapped_aspect: "Pekerjaan", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0, frequency: 20 },
      { id: 4, session_id: 2, theme_category: "Tema B", mapped_aspect: "Pekerjaan", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0, frequency: 1 },
    ],
    votes: [
      { session_id: 1, theme_category: "Tema A", cards_green: 5, cards_yellow: 1, cards_blue: 0, stickers: 0, tradeoff_votes: 0, sticker_record_status: "RECORDED_ZERO" },
      { session_id: 2, theme_category: "Tema A", cards_green: 5, cards_yellow: 0, cards_blue: 0, stickers: 0, tradeoff_votes: 0, sticker_record_status: "RECORDED_ZERO" },
      { session_id: 1, theme_category: "Tema B", cards_green: 0, cards_yellow: 4, cards_blue: 2, stickers: 2, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" },
      { session_id: 2, theme_category: "Tema B", cards_green: 0, cards_yellow: 4, cards_blue: 1, stickers: 3, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" },
    ],
    sessions: [
      { id: 1, status: "SELESAI", is_simulation: 0, job_level: "Level F" },
      { id: 2, status: "SELESAI", is_simulation: 0, job_level: "Level G" },
    ],
    mode: "OFFICIAL_RESULTS",
    isRealMode: true,
  });

  // Strengths: Tema A (#1 with 10 green)
  assert.equal(v3.strengths[0]?.theme_category, "Tema A");
  assert.equal(v3.strengths[0]?.card_groups.strengths_green, 10);

  // Problems: Tema B (#1 with 8 yellow, NOT beaten by Tema A's 10 green!)
  assert.equal(v3.problems[0]?.theme_category, "Tema B");
  assert.equal(v3.problems[0]?.card_groups.problems_yellow, 8);

  // Proposals: Tema B (3 blue)
  assert.equal(v3.proposals[0]?.theme_category, "Tema B");
  assert.equal(v3.proposals[0]?.card_groups.improvements_blue, 3);

  // Stickers: Tema B (5 stickers)
  assert.equal(v3.sticker_priorities[0]?.theme_category, "Tema B");
  assert.equal(v3.sticker_priorities[0]?.total_stickers, 5);

  // Cross-session spread: 2 sessions, 2 job levels, repetition=20 does NOT inflate session_count
  assert.equal(v3.problems[0]?.session_count, 2);
  assert.deepEqual(v3.problems[0]?.job_levels, ["Level F", "Level G"]);
});

test("Tahap A (Bagian 2): buildReportModel embeds fgdReport.rankingV3 consistent with Final", () => {
  const fx = createEdgeCaseSimulationFixture();
  const baseSess = fx.sessions[0];
  const baseTheme = fx.themes[0];
  const model = buildReportModel({
    ...fx,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    reviewTrail: {
      approvers: ["Admin A", "Admin B"],
      lastApprovedAt: "2026-12-20 10:00:00",
      aiFieldsModified: 0,
      aiFieldsRejected: 0,
    },
    surveyMetadata: fx.surveyMetadata ? { ...fx.surveyMetadata, is_simulation: 0 } : null,
    sessions: [{ ...baseSess, id: 1, plan_code: "FGD-1", group_name: "Level F", status: "SELESAI", participant_count: 8, is_simulation: 0 }],
    themes: [
      { ...baseTheme, id: 1, session_id: 1, theme_category: "Beban Kerja", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", mapped_aspect: "Pekerjaan" },
      { ...baseTheme, id: 2, session_id: 1, theme_category: "Draf Belum Sah", theme_status: "DRAF", mapping_status: "USULAN", mapped_aspect: "Organisasi" },
    ],
    themeVotes: [
      { session_id: 1, theme_category: "Beban Kerja", cards_green: 0, cards_yellow: 4, cards_blue: 1, stickers: 2 },
      { session_id: 1, theme_category: "Draf Belum Sah", cards_green: 0, cards_yellow: 2, cards_blue: 0, stickers: 0 },
    ],
  });

  assert.ok(model.fgdReport.rankingV3);
  assert.equal(model.fgdReport.rankingV3?.problems[0]?.theme_category, "Beban Kerja");
});

test("Tahap A (Bagian 3): Native run fingerprint is deterministic and DDL includes fgd_native_review_logs", () => {
  const fp1 = computeNativeRunFingerprint({
    sessionId: 1,
    transcriptId: 10,
    transcriptVersion: 2,
    taxonomyVersion: "v1.2-native-s1",
    dictionaryVersion: "v1.2-native-s1",
    engineVersion: "v1.2-native-s1",
  });
  const fp2 = computeNativeRunFingerprint({
    sessionId: 1,
    transcriptId: 10,
    transcriptVersion: 2,
    taxonomyVersion: "v1.2-native-s1",
    dictionaryVersion: "v1.2-native-s1",
    engineVersion: "v1.2-native-s1",
  });
  const fp3 = computeNativeRunFingerprint({
    sessionId: 1,
    transcriptId: 10,
    transcriptVersion: 3,
    taxonomyVersion: "v1.2-native-s1",
    dictionaryVersion: "v1.2-native-s1",
    engineVersion: "v1.2-native-s1",
  });
  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fp3);

  const allDdl = [
    ...FGD_V2_PHASE1_TABLES_DDL,
    FGD_NATIVE_REVIEW_LOG_DDL,
  ].join("\n");
  assert.equal(allDdl.includes("CREATE TABLE IF NOT EXISTS fgd_native_review_logs"), true);
  assert.equal(/\b(DROP|TRUNCATE|DELETE\s+FROM)\b/i.test(allDdl), false);
});

test("Tahap A (Bagian 4): Q1-Q25 dynamic item aggregates handle 320 valid + 125 missing without zero-imputation", () => {
  const rows320: RespondentSurveyRow[] = Array.from({ length: 320 }, () => {
    const qItemMap: Record<string, number | null> = {};
    for (let i = 1; i <= 25; i++) {
      qItemMap[`Q${i}`] = i >= 20 && i <= 22 ? 3 : 4;
    }
    return {
      unit: "Unit A",
      qItemMap,
      aspects: { Organisasi: 4, Pekerjaan: 4, "Pengembangan Diri & Karir": 4, "Lingkungan Kerja": 4, "Benefit & Kompensasi": 3, "Komitmen & Nilai Perusahaan": 4 },
    };
  });
  const rows125: RespondentSurveyRow[] = Array.from({ length: 125 }, () => {
    const qItemMap: Record<string, number | null> = {};
    for (let i = 1; i <= 25; i++) qItemMap[`Q${i}`] = null;
    return {
      unit: "Unit B",
      qItemMap,
      aspects: { Organisasi: 4, Pekerjaan: 4, "Pengembangan Diri & Karir": 4, "Lingkungan Kerja": 4, "Benefit & Kompensasi": 3, "Komitmen & Nilai Perusahaan": 5 },
    };
  });

  const items = computeItemAggregatesFromRespondents([...rows320, ...rows125]);
  assert.equal(items.length, 25);
  const q20 = items.find((x) => x.qCode === "Q20")!;
  const q23 = items.find((x) => x.qCode === "Q23")!;
  assert.equal(q20.validN, 320);
  assert.equal(q20.totalRespondents, 445);
  assert.equal(q20.avgScore, 3);
  assert.equal(q20.satisfiedPct, 0);
  assert.equal(q23.validN, 320);
  assert.equal(q23.avgScore, 4);
  assert.equal(q23.satisfiedPct, 100);

  // Zero valid answers -> null avgScore (never 0)
  const emptyItems = computeItemAggregatesFromRespondents(rows125);
  assert.equal(emptyItems[0].validN, 0);
  assert.equal(emptyItems[0].avgScore, null);
  assert.equal(emptyItems[0].satisfiedPct, null);
});
