/**
 * Pure ranking, mapping suggestion, and completeness helpers for FGD themes (PR3 Butir 2).
 */

export interface MappingSuggestionItem {
  id: string;
  themePattern: string;
  aspek: string;
  butir: string;
  golongan: string;
  note: string;
  autoMapDisabled?: boolean;
}

export const MAPPING_SUGGESTION_TABLE_STATUS =
  "diusulkan, belum disetujui Kepala Bidang SDM";

export const THEME_MAPPING_SUGGESTIONS: MappingSuggestionItem[] = [
  {
    id: "beban-kerja",
    themePattern: "Beban Kerja",
    aspek: "Pekerjaan",
    butir: "Q5-Q10",
    golongan: "B; A bila perlu SK",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
  },
  {
    id: "fasilitas-tik",
    themePattern: "Fasilitas jaringan/aplikasi/proyektor",
    aspek: "Pekerjaan",
    butir: "Q8",
    golongan: "C + D",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
  },
  {
    id: "fasilitas-ruang",
    themePattern: "Fasilitas kondisi fisik ruang",
    aspek: "Lingkungan Kerja",
    butir: "Q19",
    golongan: "C + D",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
  },
  {
    id: "atasan-umpan-balik",
    themePattern: "Atasan umpan balik/bimbingan",
    aspek: "Pengembangan Diri & Karir",
    butir: "Q14",
    golongan: "B",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
    autoMapDisabled: true,
  },
  {
    id: "atasan-aturan-sop",
    themePattern: "Atasan aturan turun mendadak tanpa SOP",
    aspek: "Lingkungan Kerja",
    butir: "Q18",
    golongan: "B",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
    autoMapDisabled: true,
  },
  {
    id: "atasan-perlakuan",
    themePattern: "Atasan perlakuan pimpinan",
    aspek: "Organisasi",
    butir: "Q2",
    golongan: "B",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
    autoMapDisabled: true,
  },
  {
    id: "pengembangan",
    themePattern: "Pengembangan",
    aspek: "Pengembangan Diri & Karir",
    butir: "Q11-Q15",
    golongan: "B; C bila berbiaya",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
  },
  {
    id: "kompensasi",
    themePattern: "Kompensasi termasuk insentif lembur",
    aspek: "Benefit & Kompensasi",
    butir: "Q20-Q22",
    golongan: "C",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
  },
  {
    id: "budaya",
    themePattern: "Budaya",
    aspek: "Komitmen & Nilai",
    butir: "Q23-Q25",
    golongan: "B",
    note: MAPPING_SUGGESTION_TABLE_STATUS,
  },
];

export type ThemeSourceLabel =
  | "KODE_A_PRIORI"
  | "PESERTA"
  | "MANUAL"
  | "TRANSKRIP_OBSERVASI";

export function normalizeThemeSourceLabel(raw?: string | null): ThemeSourceLabel {
  const val = String(raw || "").trim().toUpperCase();
  if (val === "KODE_A_PRIORI") return "KODE_A_PRIORI";
  if (val === "PESERTA") return "PESERTA";
  if (val === "TRANSKRIP" || val === "TRIANGULASI" || val === "TRANSKRIP_OBSERVASI") {
    return "TRANSKRIP_OBSERVASI";
  }
  return "MANUAL";
}

export type HumanTriangulationStatus =
  | "DIDUKUNG_DATA"
  | "BELUM_DIDUKUNG"
  | "BELUM_DAPAT_DIUJI"
  | null;

export function normalizeTriangulationStatus(
  raw?: string | null
): HumanTriangulationStatus {
  const val = String(raw || "").trim().toUpperCase();
  if (val === "DIDUKUNG_DATA" || val === "BELUM_DIDUKUNG" || val === "BELUM_DAPAT_DIUJI") {
    return val;
  }
  return null;
}

/**
 * Strips raw transcript template fragments ("Usul saya", "Namun", orphan fragments)
 * from system-generated recommendations/proposals. Leaves human-entered text untouched.
 */
export function cleanSystemGeneratedFragment(text: string | null | undefined): string | null {
  if (!text) return null;
  let cleaned = String(text).trim();
  if (!cleaned) return null;

  cleaned = cleaned
    .replace(/^(?:usul\s+saya\s*[:,-]?\s*|saran\s+saya\s*[:,-]?\s*|namun\s*[:,]?\s*|tapi\s*[:,]?\s*|kalau\s+boleh\s+usul\s*[:,]?\s*)/i, "")
    .replace(/(?:\s+(?:namun|tetapi|sedangkan|atau|dan)\s*\.?)$/i, "")
    .trim();

  if (cleaned.length < 10) return null;
  return cleaned;
}

export interface ThemeCompletenessInput {
  situasi?: string | null;
  impact_note?: string | null;
  root_cause_note?: string | null;
  proposed_solution?: string | null;
}

export function isThemeCompleteForApproval(theme: ThemeCompletenessInput): {
  complete: boolean;
  label: "Lengkap" | "Belum digali";
  missingFields: string[];
} {
  const missing: string[] = [];
  if (!String(theme.situasi || "").trim()) missing.push("situasi");
  if (!String(theme.impact_note || "").trim()) missing.push("dampak");
  if (!String(theme.root_cause_note || "").trim()) missing.push("akar masalah");
  if (!String(theme.proposed_solution || "").trim()) missing.push("usulan");
  return {
    complete: missing.length === 0,
    label: missing.length === 0 ? "Lengkap" : "Belum digali",
    missingFields: missing,
  };
}

export interface ThemeVoteRow {
  session_id: number;
  plan_code?: string | null;
  theme_id?: number | null;
  theme_category: string;
  cards_green: number;
  cards_yellow: number;
  cards_blue: number;
  stickers: number;
  tradeoff_votes: number;
}

export interface ThemeForRanking {
  id: number;
  session_id: number;
  plan_code?: string | null;
  theme_category: string;
  frequency?: number | null;
  csi_dimension?: string | null;
  mapped_aspect?: string | null;
  action_category?: string | null;
  anonymized_quote?: string | null;
  quote_approved?: number | null;
  mapping_status?: string | null;
}

export interface SessionStickerEntry {
  session_id: number;
  plan_code: string;
  stickers: number;
  tradeoff_votes: number;
  cards_total: number;
  has_sticker_data: boolean;
  status_note: string;
}

export interface RankedThemeV2 {
  theme_category: string;
  session_count: number;
  total_sessions: number;
  presence_label: string;
  total_cards: number;
  cards_green: number;
  cards_yellow: number;
  cards_blue: number;
  mention_count: number;
  mention_note: string;
  has_all_stickers: boolean;
  stickers_by_session: SessionStickerEntry[];
  ranking_status: "FINAL" | "SEMENTARA";
  is_priority: boolean;
  priority_label: "Prioritas" | "Saran" | "Sementara (data stiker belum diisi)";
  csi_dimensions: string[];
  action_categories: string[];
  sample_quote: string;
}

/**
 * Ranks themes strictly by:
 * (1) session_count (number of distinct sessions where theme appears)
 * (2) total_cards (cards_green + cards_yellow + cards_blue)
 * Stickers are NEVER summed across sessions; displayed per session.
 * mention_count is returned only as secondary info ("tidak memengaruhi peringkat").
 */
export function computeCrossSessionThemeRanking(
  themes: ThemeForRanking[],
  votes: ThemeVoteRow[],
  totalSessionsCount: number,
  sessionPlanCodeMap: Record<number, string> = {}
): RankedThemeV2[] {
  const totalSessions = Math.max(
    1,
    totalSessionsCount,
    new Set(themes.map((t) => t.session_id)).size
  );

  const voteBySessionCat = new Map<string, ThemeVoteRow>();
  for (const v of votes) {
    const key = `${v.session_id}::${v.theme_category.trim().toLowerCase()}`;
    const existing = voteBySessionCat.get(key);
    if (!existing) {
      voteBySessionCat.set(key, { ...v });
    } else {
      existing.cards_green += Number(v.cards_green || 0);
      existing.cards_yellow += Number(v.cards_yellow || 0);
      existing.cards_blue += Number(v.cards_blue || 0);
      existing.stickers += Number(v.stickers || 0);
      existing.tradeoff_votes += Number(v.tradeoff_votes || 0);
    }
  }

  const aggMap = new Map<
    string,
    {
      theme_category: string;
      sessionIds: Set<number>;
      mention_count: number;
      csi_dimensions: Set<string>;
      action_categories: Set<string>;
      sample_quote: string;
    }
  >();

  for (const t of themes) {
    const normKey = t.theme_category.trim().toLowerCase();
    let entry = aggMap.get(normKey);
    if (!entry) {
      entry = {
        theme_category: t.theme_category.trim(),
        sessionIds: new Set<number>(),
        mention_count: 0,
        csi_dimensions: new Set<string>(),
        action_categories: new Set<string>(),
        sample_quote:
          Number(t.quote_approved || 0) === 1 && t.anonymized_quote
            ? t.anonymized_quote
            : "",
      };
      aggMap.set(normKey, entry);
    }
    entry.sessionIds.add(t.session_id);
    entry.mention_count += Number(t.frequency || 0);
    if (t.mapped_aspect) entry.csi_dimensions.add(t.mapped_aspect);
    else if (t.csi_dimension) entry.csi_dimensions.add(t.csi_dimension);
    if (t.action_category) entry.action_categories.add(t.action_category);
    if (!entry.sample_quote && Number(t.quote_approved || 0) === 1 && t.anonymized_quote) {
      entry.sample_quote = t.anonymized_quote;
    }
  }

  const rows: RankedThemeV2[] = Array.from(aggMap.values()).map((e) => {
    const normCat = e.theme_category.toLowerCase();
    let cardsGreen = 0;
    let cardsYellow = 0;
    let cardsBlue = 0;
    const stickersBySession: SessionStickerEntry[] = [];
    let allStickersFilled = e.sessionIds.size > 0;

    for (const sid of Array.from(e.sessionIds).sort((a, b) => a - b)) {
      const vote = voteBySessionCat.get(`${sid}::${normCat}`);
      const g = Number(vote?.cards_green || 0);
      const y = Number(vote?.cards_yellow || 0);
      const b = Number(vote?.cards_blue || 0);
      const st = Number(vote?.stickers || 0);
      const tr = Number(vote?.tradeoff_votes || 0);
      cardsGreen += g;
      cardsYellow += y;
      cardsBlue += b;
      const hasSticker = Boolean(vote && vote.stickers > 0);
      if (!hasSticker) allStickersFilled = false;
      stickersBySession.push({
        session_id: sid,
        plan_code: vote?.plan_code || sessionPlanCodeMap[sid] || `FGD-${sid}`,
        stickers: st,
        tradeoff_votes: tr,
        cards_total: g + y + b,
        has_sticker_data: hasSticker,
        status_note: hasSticker ? `${st} stiker` : "data stiker belum diisi",
      });
    }

    const totalCards = cardsGreen + cardsYellow + cardsBlue;
    const sessionCount = e.sessionIds.size;
    return {
      theme_category: e.theme_category,
      session_count: sessionCount,
      total_sessions: totalSessions,
      presence_label: `muncul di ${sessionCount} dari ${totalSessions} sesi`,
      total_cards: totalCards,
      cards_green: cardsGreen,
      cards_yellow: cardsYellow,
      cards_blue: cardsBlue,
      mention_count: e.mention_count,
      mention_note: "tidak memengaruhi peringkat",
      has_all_stickers: allStickersFilled,
      stickers_by_session: stickersBySession,
      ranking_status: allStickersFilled ? "FINAL" : "SEMENTARA",
      is_priority: false,
      priority_label: allStickersFilled ? "Saran" : "Sementara (data stiker belum diisi)",
      csi_dimensions: Array.from(e.csi_dimensions),
      action_categories: Array.from(e.action_categories),
      sample_quote: e.sample_quote,
    };
  });

  // Sort strictly by (1) session_count DESC, (2) total_cards DESC, then alphabetical tie-breaker
  rows.sort(
    (a, b) =>
      b.session_count - a.session_count ||
      b.total_cards - a.total_cards ||
      a.theme_category.localeCompare(b.theme_category, "id")
  );

  // Label Prioritas only for top 3-5 themes when sticker data is filled
  let priorityAssigned = 0;
  for (const row of rows) {
    if (row.has_all_stickers && priorityAssigned < 5) {
      row.is_priority = true;
      row.priority_label = "Prioritas";
      priorityAssigned += 1;
    }
  }

  return rows;
}
