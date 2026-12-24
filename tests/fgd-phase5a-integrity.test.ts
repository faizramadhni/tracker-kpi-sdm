import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeFgdTranscript,
  splitTranscriptSegments,
  validateCandidateEvidenceAgainstSegments,
} from "../src/lib/fgd-transcript-analyzer";
import {
  computeCrossSessionThemeRanking,
  computeCrossSessionThemeRankingV2,
  normalizeThemeSourceKind,
  resolveStickerRecordStatus,
} from "../src/lib/fgd-ranking";
import { getFgdV2Permissions } from "../src/lib/fgd-ai-v2-rbac";

test("Phase 5A (1-5): segmentation preserves meaningful short statements and candidate evidence uses actual segments (never [1] fallback)", () => {
  const transcript = [
    "Selamat pagi semua peserta sesi diskusi hari ini.",
    "Tidak adil.",
    "Beban kerja administrasi laporan sangat berat sehingga guru sering lembur.",
    "Belum jelas.",
    "Sudah baik.",
    "Tidak setuju.",
  ].join("\n");

  const segments = splitTranscriptSegments(transcript);
  assert.equal(segments.some((s) => s.text === "Tidak adil."), true);
  assert.equal(segments.some((s) => s.text === "Belum jelas."), true);
  assert.equal(segments.some((s) => s.text === "Sudah baik."), true);
  assert.equal(segments.some((s) => s.text === "Tidak setuju."), true);

  const analysis = analyzeFgdTranscript(transcript);
  const beban = analysis.theme_candidates.find((c) => c.theme_category === "Beban Kerja");
  assert.ok(beban);
  // Segment #1 is greeting; Beban Kerja appears in segment #3 -> matched_segment_seqs must be [3], NOT [1]
  assert.deepEqual(beban.matched_segment_seqs, [3]);
  assert.equal(beban.verified_quotes[0].segment_seq, 3);
  assert.equal(beban.evidence_status, "TERVERIFIKASI");

  // Fake evidence reference must be rejected
  const fakeCheck = validateCandidateEvidenceAgainstSegments(
    "Kalimat fiktif yang tidak ada",
    [1, 3],
    segments
  );
  assert.equal(fakeCheck.valid, false);
  assert.equal(fakeCheck.status, "PERLU_VERIFIKASI");
});

test("Phase 5A (6-12): V2 separates card colors, sticker zero vs unrecorded, DRAF vs DISETUJUI, simulation, superseded versions, and frequency=0 weight", () => {
  const sessions = [
    { id: 1, status: "SELESAI", is_simulation: 0 },
    { id: 2, status: "SELESAI", is_simulation: 0 },
    { id: 3, status: "Terjadwal", is_simulation: 1 }, // simulation + not finished
  ];

  const themes = [
    // Superseded old version of Beban Kerja in session 1 -> MUST be excluded from both modes
    {
      id: 10,
      session_id: 1,
      theme_category: "Beban Kerja",
      frequency: 50,
      theme_status: "DRAF",
      mapping_status: "USULAN",
      is_superseded: 1,
      source_type: "TRANSKRIP_OBSERVASI",
    },
    // Active approved Beban Kerja in session 1 & 2 (even if repeated 20 times in session 2)
    {
      id: 11,
      session_id: 1,
      theme_category: "Beban Kerja",
      frequency: 1,
      theme_status: "DISETUJUI",
      mapping_status: "DIKONFIRMASI",
      is_superseded: 0,
      source_type: "MANUAL",
      quote_approved: 1,
      anonymized_quote: "Beban administrasi perlu disederhanakan.",
    },
    {
      id: 12,
      session_id: 2,
      theme_category: "Beban Kerja",
      frequency: 20, // 20x repeated mention -> weight MUST be 0 on ranking
      theme_status: "DISETUJUI",
      mapping_status: "DIKONFIRMASI",
      is_superseded: 0,
      source_type: "TRANSKRIP_OBSERVASI",
    },
    // DRAF theme in session 1 & 2 with higher cards than Beban Kerja -> appears in WORKING, excluded from OFFICIAL
    {
      id: 13,
      session_id: 1,
      theme_category: "Kompensasi",
      frequency: 20,
      theme_status: "DRAF",
      mapping_status: "USULAN",
      is_superseded: 0,
      source_type: "TRANSKRIP_OBSERVASI",
    },
    {
      id: 14,
      session_id: 2,
      theme_category: "Kompensasi",
      frequency: 20,
      theme_status: "DRAF",
      mapping_status: "USULAN",
      is_superseded: 0,
      source_type: "TRANSKRIP_OBSERVASI",
    },
    // Simulation theme in session 3 -> excluded when isRealMode=true
    {
      id: 15,
      session_id: 3,
      theme_category: "Tema Simulasi",
      frequency: 10,
      theme_status: "DISETUJUI",
      mapping_status: "DIKONFIRMASI",
      is_simulation: 1,
    },
  ];

  const votes = [
    {
      session_id: 1,
      theme_category: "Beban Kerja",
      cards_green: 2,
      cards_yellow: 5,
      cards_blue: 3,
      stickers: 0,
      tradeoff_votes: 0,
      sticker_record_status: "RECORDED_ZERO",
    },
    {
      session_id: 2,
      theme_category: "Beban Kerja",
      cards_green: 1,
      cards_yellow: 4,
      cards_blue: 2,
      stickers: 6,
      tradeoff_votes: 2,
      sticker_record_status: "RECORDED_VALUE",
    },
    {
      session_id: 1,
      theme_category: "Kompensasi",
      cards_green: 0,
      cards_yellow: 10,
      cards_blue: 5,
      stickers: 0,
      tradeoff_votes: 0,
      // No sticker_record_status -> legacy UNKNOWN
    },
  ];

  const working = computeCrossSessionThemeRankingV2({
    themes,
    votes,
    sessions,
    mode: "WORKING_ANALYSIS",
    isRealMode: true,
    sessionPlanCodeMap: { 1: "FGD-1", 2: "FGD-2", 3: "FGD-3" },
  });

  // Simulation theme excluded in real mode
  assert.equal(working.items.some((i) => i.theme_category === "Tema Simulasi"), false);
  // Superseded version excluded -> Beban Kerja mention_count is 1 + 20 = 21 (NOT 71!)
  const bebanWorking = working.items.find((i) => i.theme_category === "Beban Kerja");
  assert.ok(bebanWorking);
  assert.equal(bebanWorking.mention_count, 21);
  // Card separation
  assert.deepEqual(bebanWorking.card_groups, {
    strengths_green: 3,
    problems_yellow: 9,
    improvements_blue: 5,
    administrative_total: 17,
  });
  // Sticker RECORDED_ZERO vs RECORDED_VALUE vs NOT_RECORDED vs UNKNOWN
  assert.equal(bebanWorking.stickers_detail[0].sticker_record_status, "RECORDED_ZERO");
  assert.equal(bebanWorking.stickers_detail[1].sticker_record_status, "RECORDED_VALUE");
  assert.equal(bebanWorking.has_all_stickers, true);

  const kompWorking = working.items.find((i) => i.theme_category === "Kompensasi");
  assert.ok(kompWorking);
  assert.equal(kompWorking.stickers_detail[0].sticker_record_status, "UNKNOWN");
  assert.equal(kompWorking.stickers_detail[1].sticker_record_status, "NOT_RECORDED");
  assert.equal(kompWorking.has_all_stickers, false);

  // OFFICIAL_RESULTS excludes DRAF/USULAN (Kompensasi) and only keeps DISETUJUI (Beban Kerja)
  const official = computeCrossSessionThemeRankingV2({
    themes,
    votes,
    sessions,
    mode: "OFFICIAL_RESULTS",
    isRealMode: true,
    sessionPlanCodeMap: { 1: "FGD-1", 2: "FGD-2", 3: "FGD-3" },
  });
  assert.equal(official.items.length, 1);
  assert.equal(official.items[0].theme_category, "Beban Kerja");
  assert.equal(official.eligible_sessions_count, 2);
  assert.equal(official.ineligible_sessions_count, 1);

  // Source kind normalization & sticker status helpers
  assert.equal(normalizeThemeSourceKind("TRANSKRIP_OBSERVASI", "MANUAL"), "NATIVE_TRANSCRIPT");
  assert.equal(normalizeThemeSourceKind("MANUAL", "SYSTEM_2_VERIFIED"), "SYSTEM_2_VERIFIED");
  assert.equal(resolveStickerRecordStatus(undefined), "NOT_RECORDED");
});

test("Phase 5A (13-15): legacy computeCrossSessionThemeRanking intact and 6-role RBAC preserved", () => {
  const legacy = computeCrossSessionThemeRanking(
    [
      { id: 1, session_id: 1, theme_category: "Beban Kerja", frequency: 1 },
      { id: 2, session_id: 2, theme_category: "Beban Kerja", frequency: 20 },
    ],
    [],
    2
  );
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].mention_note, "tidak memengaruhi peringkat");

  assert.equal(getFgdV2Permissions("SUPER_ADMIN").canReviewAndRatify, true);
  assert.equal(getFgdV2Permissions("PIMPINAN").canReviewAndRatify, true);
  assert.equal(getFgdV2Permissions("KOORDINATOR").canReviewAndRatify, false);
  assert.equal(getFgdV2Permissions("STAF_SDM").canReviewAndRatify, false);
  assert.equal(getFgdV2Permissions("VISITOR").canViewRuns, false);
});
