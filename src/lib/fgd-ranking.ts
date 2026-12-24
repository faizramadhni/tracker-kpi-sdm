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

export type ThemeSourceKind =
  | "MANUAL"
  | "NATIVE_TRANSCRIPT"
  | "CARD"
  | "AI_DRAFT"
  | "SYSTEM_2_VERIFIED";

export type StickerRecordStatus =
  | "NOT_RECORDED"
  | "RECORDED_ZERO"
  | "RECORDED_VALUE"
  | "UNKNOWN";

export type RingkasanGabunganMode = "WORKING_ANALYSIS" | "OFFICIAL_RESULTS";

export interface ThemeForRankingV2 extends ThemeForRanking {
  theme_status?: string | null;
  source_type?: string | null;
  analysis_source?: string | null;
  team_urgency_score?: number | null;
  consensus_level?: string | null;
  is_superseded?: number | null;
  is_simulation?: number | null;
  evidence_verification_status?: string | null;
}

export interface ThemeVoteRowV2 extends ThemeVoteRow {
  sticker_record_status?: StickerRecordStatus | string | null;
}

export interface SessionMetaForRankingV2 {
  id: number;
  status?: string | null;
  is_simulation?: number | null;
}

export interface RankedThemeV2Extended extends RankedThemeV2 {
  card_groups: {
    strengths_green: number;
    problems_yellow: number;
    improvements_blue: number;
    administrative_total: number;
  };
  stickers_detail: Array<
    SessionStickerEntry & { sticker_record_status: StickerRecordStatus }
  >;
  team_urgency_values: number[];
  consensus_values: string[];
  source_kinds: ThemeSourceKind[];
  evidence_statuses: string[];
  approval_summary: {
    approved_count: number;
    draft_count: number;
  };
}

export interface RankingV2Result {
  mode: RingkasanGabunganMode;
  eligible_sessions_count: number;
  ineligible_sessions_count: number;
  ranking_rule_note: string;
  items: RankedThemeV2Extended[];
}

export function normalizeThemeSourceKind(
  sourceType?: string | null,
  analysisSource?: string | null
): ThemeSourceKind {
  const s = String(sourceType || "").trim().toUpperCase();
  const a = String(analysisSource || "").trim().toUpperCase();
  if (a === "SYSTEM_2_VERIFIED" || s === "SYSTEM_2_VERIFIED") return "SYSTEM_2_VERIFIED";
  if (a === "AI_DRAFT" || s === "AI_DRAFT") return "AI_DRAFT";
  if (s === "KARTU" || s === "CARD") return "CARD";
  if (s === "TRANSKRIP" || s === "TRIANGULASI" || s === "TRANSKRIP_OBSERVASI" || s === "NATIVE_TRANSCRIPT") {
    return "NATIVE_TRANSCRIPT";
  }
  return "MANUAL";
}

export function resolveStickerRecordStatus(
  vote?: ThemeVoteRowV2 | null
): StickerRecordStatus {
  if (!vote) return "NOT_RECORDED";
  const raw = String(vote.sticker_record_status || "").trim().toUpperCase();
  if (
    raw === "NOT_RECORDED" ||
    raw === "RECORDED_ZERO" ||
    raw === "RECORDED_VALUE" ||
    raw === "UNKNOWN"
  ) {
    return raw;
  }
  const st = Number(vote.stickers || 0);
  if (st > 0) return "RECORDED_VALUE";
  return "UNKNOWN";
}

/**
 * Ringkasan Gabungan V2 (Tahap 5A):
 * - Memisahkan MODE ANALISIS KERJA vs MODE HASIL RESMI
 * - Mencegah duplikasi lintas versi transkrip (mengabaikan is_superseded = 1)
 * - Memisahkan makna kartu (Hijau = kekuatan, Kuning = masalah, Biru = usulan)
 * - Memisahkan status stiker (NOT_RECORDED, RECORDED_ZERO, RECORDED_VALUE, UNKNOWN)
 * - Mempertahankan formula ranking deterministik V1 (session_count DESC, total_cards DESC, alfabet)
 */
export function computeCrossSessionThemeRankingV2(params: {
  themes: ThemeForRankingV2[];
  votes: ThemeVoteRowV2[];
  sessions: SessionMetaForRankingV2[];
  mode: RingkasanGabunganMode;
  isRealMode: boolean;
  sessionPlanCodeMap?: Record<number, string>;
}): RankingV2Result {
  const sessionPlanCodeMap = params.sessionPlanCodeMap || {};
  const simSessionIds = new Set(
    params.sessions.filter((s) => Number(s.is_simulation || 0) === 1).map((s) => Number(s.id))
  );

  const eligibleSessions = params.sessions.filter((s) => {
    if (params.isRealMode && Number(s.is_simulation || 0) === 1) return false;
    if (params.mode === "OFFICIAL_RESULTS") {
      return String(s.status || "").trim().toUpperCase() === "SELESAI";
    }
    return true;
  });
  const eligibleSessionIds = new Set(eligibleSessions.map((s) => Number(s.id)));
  const ineligibleCount = Math.max(0, params.sessions.length - eligibleSessions.length);

  const filteredThemes = params.themes.filter((t) => {
    if (Number(t.is_superseded || 0) === 1) return false;
    if (params.isRealMode && (Number(t.is_simulation || 0) === 1 || simSessionIds.has(t.session_id))) {
      return false;
    }
    if (params.mode === "OFFICIAL_RESULTS") {
      const status = String(t.theme_status || "DRAF").trim().toUpperCase();
      const mapStatus = String(t.mapping_status || "USULAN").trim().toUpperCase();
      const isApproved = status === "DISETUJUI" || status === "DITINJAU" || status === "FINAL";
      return isApproved && mapStatus !== "USULAN" && mapStatus !== "DITOLAK";
    }
    return true;
  });

  const voteBySessionCat = new Map<string, ThemeVoteRowV2>();
  for (const v of params.votes) {
    if (params.isRealMode && simSessionIds.has(v.session_id)) continue;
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
      if (existing.stickers > 0) existing.sticker_record_status = "RECORDED_VALUE";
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
      urgencyValues: Set<number>;
      consensusValues: Set<string>;
      sourceKinds: Set<ThemeSourceKind>;
      evidenceStatuses: Set<string>;
      approvedCount: number;
      draftCount: number;
    }
  >();

  for (const t of filteredThemes) {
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
          Number(t.quote_approved || 0) === 1 && t.anonymized_quote ? t.anonymized_quote : "",
        urgencyValues: new Set<number>(),
        consensusValues: new Set<string>(),
        sourceKinds: new Set<ThemeSourceKind>(),
        evidenceStatuses: new Set<string>(),
        approvedCount: 0,
        draftCount: 0,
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
    if (t.team_urgency_score) entry.urgencyValues.add(Number(t.team_urgency_score));
    if (t.consensus_level) entry.consensusValues.add(String(t.consensus_level).toUpperCase());
    entry.sourceKinds.add(normalizeThemeSourceKind(t.source_type, t.analysis_source));
    if (t.evidence_verification_status) {
      entry.evidenceStatuses.add(String(t.evidence_verification_status).toUpperCase());
    }
    const tStatus = String(t.theme_status || "DRAF").trim().toUpperCase();
    if (tStatus === "DISETUJUI" || tStatus === "DITINJAU" || tStatus === "FINAL") {
      entry.approvedCount += 1;
    } else {
      entry.draftCount += 1;
    }
  }

  const totalSessions = Math.max(1, eligibleSessionIds.size || new Set(filteredThemes.map((t) => t.session_id)).size);

  const items: RankedThemeV2Extended[] = Array.from(aggMap.values()).map((e) => {
    const normCat = e.theme_category.toLowerCase();
    let cardsGreen = 0;
    let cardsYellow = 0;
    let cardsBlue = 0;
    const stickersBySession: SessionStickerEntry[] = [];
    const stickersDetail: Array<
      SessionStickerEntry & { sticker_record_status: StickerRecordStatus }
    > = [];
    let allStickersRecorded = e.sessionIds.size > 0;

    for (const sid of Array.from(e.sessionIds).sort((a, b) => a - b)) {
      const vote = voteBySessionCat.get(`${sid}::${normCat}`);
      const g = Number(vote?.cards_green || 0);
      const y = Number(vote?.cards_yellow || 0);
      const b = Number(vote?.cards_blue || 0);
      const st = Number(vote?.stickers || 0);
      const tr = Number(vote?.tradeoff_votes || 0);
      const recordStatus = resolveStickerRecordStatus(vote);
      cardsGreen += g;
      cardsYellow += y;
      cardsBlue += b;
      const isRecorded = recordStatus === "RECORDED_VALUE" || recordStatus === "RECORDED_ZERO";
      if (!isRecorded) allStickersRecorded = false;

      const statusNote =
        recordStatus === "RECORDED_VALUE"
          ? `${st} stiker`
          : recordStatus === "RECORDED_ZERO"
          ? "0 stiker (tercatat)"
          : recordStatus === "NOT_RECORDED"
          ? "voting belum dicatat"
          : "status stiker historis tidak diketahui";

      const baseEntry: SessionStickerEntry = {
        session_id: sid,
        plan_code: vote?.plan_code || sessionPlanCodeMap[sid] || `FGD-${sid}`,
        stickers: st,
        tradeoff_votes: tr,
        cards_total: g + y + b,
        has_sticker_data: isRecorded,
        status_note: statusNote,
      };
      stickersBySession.push(baseEntry);
      stickersDetail.push({ ...baseEntry, sticker_record_status: recordStatus });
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
      has_all_stickers: allStickersRecorded,
      stickers_by_session: stickersBySession,
      ranking_status: allStickersRecorded ? "FINAL" : "SEMENTARA",
      is_priority: false,
      priority_label: allStickersRecorded ? "Saran" : "Sementara (data stiker belum diisi)",
      csi_dimensions: Array.from(e.csi_dimensions),
      action_categories: Array.from(e.action_categories),
      sample_quote: e.sample_quote,
      card_groups: {
        strengths_green: cardsGreen,
        problems_yellow: cardsYellow,
        improvements_blue: cardsBlue,
        administrative_total: totalCards,
      },
      stickers_detail: stickersDetail,
      team_urgency_values: Array.from(e.urgencyValues).sort((a, b) => a - b),
      consensus_values: Array.from(e.consensusValues),
      source_kinds: Array.from(e.sourceKinds),
      evidence_statuses: Array.from(e.evidenceStatuses),
      approval_summary: {
        approved_count: e.approvedCount,
        draft_count: e.draftCount,
      },
    };
  });

  items.sort(
    (a, b) =>
      b.session_count - a.session_count ||
      b.total_cards - a.total_cards ||
      a.theme_category.localeCompare(b.theme_category, "id")
  );

  let priorityAssigned = 0;
  for (const row of items) {
    if (row.has_all_stickers && priorityAssigned < 5) {
      row.is_priority = true;
      row.priority_label = "Prioritas";
      priorityAssigned += 1;
    }
  }

  return {
    mode: params.mode,
    eligible_sessions_count: eligibleSessions.length,
    ineligible_sessions_count: ineligibleCount,
    ranking_rule_note:
      "Urutan ditentukan oleh: (1) jumlah sesi unik, (2) total kartu H+K+B saat jumlah sesi sama, (3) urutan alfabet. Frekuensi penyebutan, urgensi tim, konsensus, dan jumlah stiker ditampilkan sebagai indikator terpisah dan tidak menentukan peringkat.",
    items,
  };
}

export interface RankedThemeV3Item extends RankedThemeV2Extended {
  total_stickers: number;
  job_levels: string[];
  has_critical_signal: boolean;
  critical_signal_reasons: string[];
  needs_verification_queue: boolean;
  verification_queue_reasons: string[];
}

export interface RankingV3Result {
  version: "v3";
  mode: RingkasanGabunganMode;
  eligible_sessions_count: number;
  ineligible_sessions_count: number;
  methodology_note: string;
  strengths: RankedThemeV3Item[];
  problems: RankedThemeV3Item[];
  proposals: RankedThemeV3Item[];
  sticker_priorities: RankedThemeV3Item[];
  critical_signals: RankedThemeV3Item[];
  verification_queue: RankedThemeV3Item[];
  items: RankedThemeV3Item[];
}

/**
 * Ringkasan Gabungan V3 (Tahap A):
 * Memisahkan secara tegas:
 * 1. Kekuatan organisasi (kartu hijau)
 * 2. Permasalahan (kartu kuning — TIDAK pernah dijumlahkan dengan kartu hijau)
 * 3. Usulan perbaikan (kartu biru)
 * 4. Prioritas voting stiker peserta
 * 5. Sinyal kritis (PERLU_VERIFIKASI / kontradiksi / review)
 * 6. Sebaran lintas sesi & kelompok jabatan (1 isu di 1 sesi = 1 kontribusi sebaran)
 */
export function computeCrossSessionThemeRankingV3(params: {
  themes: Array<
    ThemeForRankingV2 & {
      manual_critical_flag?: number | boolean | null;
      manual_critical_reason?: string | null;
    }
  >;
  votes: ThemeVoteRowV2[];
  sessions: Array<SessionMetaForRankingV2 & { job_level?: string | null }>;
  mode: RingkasanGabunganMode;
  isRealMode: boolean;
  sessionPlanCodeMap?: Record<number, string>;
}): RankingV3Result {
  const v2 = computeCrossSessionThemeRankingV2(params);
  const sessionJobLevelMap = new Map<number, string>();
  const themeJobLevelsByCat = new Map<string, Set<string>>();
  const manualCriticalByCat = new Map<string, Set<string>>();

  for (const s of params.sessions) {
    if (s.job_level && String(s.job_level).trim()) {
      sessionJobLevelMap.set(Number(s.id), String(s.job_level).trim());
    }
  }
  for (const t of params.themes) {
    if (Number(t.is_superseded || 0) === 1) continue;
    const cat = t.theme_category.trim().toLowerCase();
    const jl = sessionJobLevelMap.get(Number(t.session_id));
    if (jl) {
      const set = themeJobLevelsByCat.get(cat) || new Set<string>();
      set.add(jl);
      themeJobLevelsByCat.set(cat, set);
    }
    if (t.manual_critical_flag === 1 || t.manual_critical_flag === true) {
      const cset = manualCriticalByCat.get(cat) || new Set<string>();
      cset.add(
        t.manual_critical_reason?.trim() || "Penanda kritis manual oleh peninjau"
      );
      manualCriticalByCat.set(cat, cset);
    }
  }

  const v3Items: RankedThemeV3Item[] = v2.items.map((it) => {
    const totalStickers = it.stickers_detail.reduce(
      (acc, s) => acc + (s.sticker_record_status === "RECORDED_VALUE" ? Number(s.stickers || 0) : 0),
      0
    );
    const verificationQueueReasons: string[] = [];
    if (it.evidence_statuses.includes("PERLU_VERIFIKASI")) {
      verificationQueueReasons.push("PERLU_VERIFIKASI");
    }
    if (it.approval_summary.draft_count > 0 && params.mode === "WORKING_ANALYSIS") {
      verificationQueueReasons.push("DRAF_BELUM_DISETUJUI");
    }

    const catKey = it.theme_category.trim().toLowerCase();
    const criticalReasons: string[] = Array.from(manualCriticalByCat.get(catKey) || []);
    if (it.team_urgency_values.some((u) => u >= 4)) {
      criticalReasons.push("URGENSI_TINGGI");
    }
    if (it.action_categories.some((a) => a.toUpperCase() === "KRITIS")) {
      criticalReasons.push("KATEGORI_KRITIS");
    }

    const jobLevels = Array.from(themeJobLevelsByCat.get(catKey) || []).sort();

    return {
      ...it,
      total_stickers: totalStickers,
      job_levels: jobLevels,
      has_critical_signal: criticalReasons.length > 0,
      critical_signal_reasons: criticalReasons,
      needs_verification_queue: verificationQueueReasons.length > 0,
      verification_queue_reasons: verificationQueueReasons,
    };
  });

  const strengths = v3Items
    .filter((x) => x.card_groups.strengths_green > 0)
    .sort(
      (a, b) =>
        b.session_count - a.session_count ||
        b.card_groups.strengths_green - a.card_groups.strengths_green ||
        a.theme_category.localeCompare(b.theme_category, "id")
    );

  const problems = v3Items
    .filter((x) => x.card_groups.problems_yellow > 0)
    .sort(
      (a, b) =>
        b.session_count - a.session_count ||
        b.card_groups.problems_yellow - a.card_groups.problems_yellow ||
        b.total_stickers - a.total_stickers ||
        a.theme_category.localeCompare(b.theme_category, "id")
    );

  const proposals = v3Items
    .filter((x) => x.card_groups.improvements_blue > 0)
    .sort(
      (a, b) =>
        b.session_count - a.session_count ||
        b.card_groups.improvements_blue - a.card_groups.improvements_blue ||
        a.theme_category.localeCompare(b.theme_category, "id")
    );

  const sticker_priorities = v3Items
    .filter((x) => x.total_stickers > 0)
    .sort(
      (a, b) =>
        b.total_stickers - a.total_stickers ||
        b.session_count - a.session_count ||
        a.theme_category.localeCompare(b.theme_category, "id")
    );

  const critical_signals = v3Items.filter((x) => x.has_critical_signal);
  const verification_queue = v3Items.filter((x) => x.needs_verification_queue);

  return {
    version: "v3",
    mode: v2.mode,
    eligible_sessions_count: v2.eligible_sessions_count,
    ineligible_sessions_count: v2.ineligible_sessions_count,
    methodology_note:
      "V3 memisahkan kekuatan (hijau), masalah (kuning), usulan (biru), prioritas stiker, sinyal kritis berdampak/manual, antrean verifikasi, dan sebaran lintas sesi/level (1 isu per sesi = 1 kontribusi sebaran; frekuensi pengulangan tidak menambah bobot).",
    strengths,
    problems,
    proposals,
    sticker_priorities,
    critical_signals,
    verification_queue,
    items: v3Items,
  };
}
