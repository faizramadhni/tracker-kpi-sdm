import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanSystemGeneratedFragment,
  computeCrossSessionThemeRanking,
  isThemeCompleteForApproval,
  normalizeThemeSourceLabel,
  normalizeTriangulationStatus,
  THEME_MAPPING_SUGGESTIONS,
} from "../src/lib/fgd-ranking";

test("Butir 2.1/2.2: ranking does not change when mention_count changes", () => {
  const baseThemes = [
    { id: 1, session_id: 1, theme_category: "Beban Kerja", frequency: 2 },
    { id: 2, session_id: 2, theme_category: "Beban Kerja", frequency: 3 },
    { id: 3, session_id: 1, theme_category: "Kompensasi", frequency: 50 },
  ];
  const votes = [
    { session_id: 1, theme_category: "Beban Kerja", cards_green: 4, cards_yellow: 2, cards_blue: 1, stickers: 5, tradeoff_votes: 0 },
    { session_id: 2, theme_category: "Beban Kerja", cards_green: 3, cards_yellow: 1, cards_blue: 0, stickers: 4, tradeoff_votes: 0 },
    { session_id: 1, theme_category: "Kompensasi", cards_green: 10, cards_yellow: 5, cards_blue: 2, stickers: 8, tradeoff_votes: 0 },
  ];

  const rankA = computeCrossSessionThemeRanking(baseThemes, votes, 7);
  const rankB = computeCrossSessionThemeRanking(
    baseThemes.map((t) =>
      t.theme_category === "Kompensasi" ? { ...t, frequency: 999 } : { ...t, frequency: 1 }
    ),
    votes,
    7
  );

  assert.equal(rankA[0].theme_category, "Beban Kerja");
  assert.equal(rankB[0].theme_category, "Beban Kerja");
  assert.equal(rankA[0].presence_label, "muncul di 2 dari 7 sesi");
  assert.equal(rankA[0].mention_note, "tidak memengaruhi peringkat");
  // Stickers are per-session, NOT summed across sessions
  assert.equal(rankA[0].stickers_by_session.length, 2);
  assert.equal(rankA[0].stickers_by_session[0].stickers, 5);
  assert.equal(rankA[0].stickers_by_session[1].stickers, 4);
});

test("Butir 2.2: sessions without sticker data get no Prioritas label and show data stiker belum diisi", () => {
  const themes = [
    { id: 1, session_id: 1, theme_category: "Pengembangan", frequency: 5 },
  ];
  const votes = [
    { session_id: 1, theme_category: "Pengembangan", cards_green: 3, cards_yellow: 0, cards_blue: 0, stickers: 0, tradeoff_votes: 0 },
  ];
  const ranked = computeCrossSessionThemeRanking(themes, votes, 7);
  assert.equal(ranked[0].has_all_stickers, false);
  assert.equal(ranked[0].is_priority, false);
  assert.equal(ranked[0].ranking_status, "SEMENTARA");
  assert.equal(ranked[0].stickers_by_session[0].status_note, "data stiker belum diisi");
});

test("Butir 2.3/2.4/2.5: suggestion table has no auto-mapping for Atasan, source normalized, and Belum digali blocks approval", () => {
  const atasanSuggestions = THEME_MAPPING_SUGGESTIONS.filter((s) =>
    s.themePattern.toLowerCase().startsWith("atasan")
  );
  assert.equal(atasanSuggestions.length, 3);
  for (const s of atasanSuggestions) {
    assert.equal(s.autoMapDisabled, true);
  }

  assert.equal(normalizeThemeSourceLabel("TRIANGULASI"), "TRANSKRIP_OBSERVASI");
  assert.equal(normalizeTriangulationStatus(null), null);

  const comp = isThemeCompleteForApproval({
    situasi: "Ada beban berlebih",
    impact_note: "Kelelahan",
    root_cause_note: null,
    proposed_solution: "Tambah staf",
  });
  assert.equal(comp.complete, false);
  assert.equal(comp.label, "Belum digali");

  assert.equal(
    cleanSystemGeneratedFragment("Usul saya: perlu ditambah proyektor di kelas."),
    "perlu ditambah proyektor di kelas."
  );
  assert.equal(cleanSystemGeneratedFragment("Namun"), null);
});
