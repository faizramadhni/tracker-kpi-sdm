/**
 * Evaluasi Panel & Pemungutan Suara D2 (Tahap Stiker, Pemilihan Ulang, dan Pilihan Akhir).
 *
 * Modul murni deterministik, aditif, tanpa ketergantungan database atau API AI eksternal.
 * Mematuhi kaidah metodologis IK FGD:
 * - Maksimal 8 tema per sesi pada panel D2.
 * - Validasi stiker: bilangan bulat >= 0, total = 3 × peserta, maksimal per tema = 2 × peserta.
 * - Membedakan NOT_RECORDED, RECORDED_ZERO, RECORDED_VALUE, dan UNKNOWN.
 * - Urutan 3 tema (top3) ditentukan murni dari stiker dan pemilihan ulang (runoff) resmi.
 *   Tidak pernah memecah seri menggunakan urutan baris, abjad, ID, jumlah kartu, atau frekuensi teks.
 * - Pemilihan ulang (runoff) hanya sah bila berisi tepat himpunan ID yang sedang seri dan berjumlah = peserta.
 * - Pilihan akhir (finalVotes) hanya sah setelah urutan 3 tema (top3) SIAP dan tidak pernah memecah seri tahap 6.
 * - Jalur kritis manual (manualCritical) terpisah sepenuhnya dari peringkat stiker.
 */

export const D2_VALID_ASPECTS = ["O", "P", "K", "L", "B", "N", "X"] as const;
export type D2AspectCode = (typeof D2_VALID_ASPECTS)[number];

export const D2_STICKER_RECORD_STATUSES = [
  "RECORDED_VALUE",
  "RECORDED_ZERO",
  "NOT_RECORDED",
  "UNKNOWN",
] as const;
export type D2StickerRecordStatus = (typeof D2_STICKER_RECORD_STATUSES)[number];

export type D2OrderStatus =
  | "SIAP"
  | "SERI"
  | "KOSONG"
  | "SEBAGIAN"
  | "TANPA_PANEL"
  | "PERLU_CEK"
  | "INVALID";

export type D2FinalStatus = "BELUM_ADA" | "PERLU_CEK" | "TUNGGAL" | "SERI" | "INVALID";

export const D2_MAX_THEMES_PER_SESSION = 8;
export const D2_STICKERS_PER_PARTICIPANT = 3;
export const D2_MAX_STICKERS_PER_THEME_FACTOR = 2;

export interface D2PanelThemeInput {
  id: string;
  name?: string | null;
  aspect?: string | null;
  stickers?: number | null;
  record?: string | null;
  manualCritical?: boolean | null;
}

export type D2RunoffRound = Record<string, number>;

export interface D2PanelSessionInput {
  id?: string;
  sessionId?: number | string | null;
  panelVersion?: number | null;
  simulation?: boolean | null;
  participants: number;
  panel: D2PanelThemeInput[] | null | undefined;
  countsCheckedTwice?: boolean | null;
  runoffs?: D2RunoffRound[] | null;
  finalVotes?: Record<string, number> | null;
  /** Kemunculan teks sintetis; sengaja diabaikan dalam perhitungan urutan/voting. */
  syntheticMentions?: Record<string, number> | null;
}

export interface D2ValidationIssue {
  stage: "PANEL" | "STICKERS" | "RUNOFF" | "FINAL_VOTES";
  code: string;
  message: string;
}

export interface D2RunoffResolutionStep {
  roundIndex: number;
  tiedIds: string[];
  votes: Record<string, number>;
  valid: boolean;
  reason?: string;
}

export interface D2PanelEvaluationResult {
  id: string;
  sessionId: number | string | null;
  panelVersion: number | null;
  simulation: boolean;
  participants: number;
  orderStatus: D2OrderStatus;
  canConfirmOrder: boolean;
  top3: string[];
  finalStatus: D2FinalStatus;
  finalLeaders: string[];
  /** Hanya berisi rekap numerik yang valid. PERLU_CEK tetap merupakan draf. */
  finalVotes: Record<string, number> | null;
  stickers: Record<string, number | null>;
  criticalIds: string[];
  expectedTotalStickers: number;
  actualTotalStickers: number | null;
  maxStickersPerTheme: number;
  runoffTrace: D2RunoffResolutionStep[];
  issues: D2ValidationIssue[];
  /** Ringkasan yang aman untuk ditampilkan di UI/laporan tanpa klaim pengesahan final. */
  requiresHumanConfirmation: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && Number.isFinite(value) && value >= 0;
}

function normalizeRecordStatus(raw: string | null | undefined): D2StickerRecordStatus {
  const upper = String(raw || "").trim().toUpperCase();
  if (
    upper === "RECORDED_VALUE" ||
    upper === "RECORDED_ZERO" ||
    upper === "NOT_RECORDED" ||
    upper === "UNKNOWN"
  ) {
    return upper;
  }
  return "UNKNOWN";
}

function normalizeAspect(raw: string | null | undefined): D2AspectCode | null {
  const upper = String(raw || "").trim().toUpperCase();
  if ((D2_VALID_ASPECTS as readonly string[]).includes(upper)) {
    return upper as D2AspectCode;
  }
  return null;
}

function groupByDescendingValue(
  items: Array<{ id: string; value: number }>
): Array<{ value: number; ids: string[] }> {
  const buckets = new Map<number, string[]>();
  for (const item of items) {
    const list = buckets.get(item.value) ?? [];
    list.push(item.id);
    buckets.set(item.value, list);
  }
  return [...buckets.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([value, ids]) => ({ value, ids }));
}

function setsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  return b.every((item) => setA.has(item));
}

export function isValidD2RunoffRound(
  round: unknown,
  tiedIds: string[],
  participants: number
): { valid: boolean; reason?: string; votes: Record<string, number> } {
  if (!isPlainRecord(round)) {
    return { valid: false, reason: "Format putaran pemilihan ulang tidak berupa objek.", votes: {} };
  }
  const keys = Object.keys(round);
  if (!setsEqual(keys, tiedIds)) {
    return {
      valid: false,
      reason: `Pemilihan ulang harus memuat tepat tema yang seri (${[...tiedIds].sort().join(", ")}), diterima (${[...keys].sort().join(", ")}).`,
      votes: {},
    };
  }
  const votes: Record<string, number> = {};
  let sum = 0;
  for (const key of keys) {
    const val = round[key];
    if (!isNonNegativeInt(val)) {
      return {
        valid: false,
        reason: `Suara pemilihan ulang untuk ${key} harus bilangan bulat >= 0.`,
        votes: {},
      };
    }
    votes[key] = val;
    sum += val;
  }
  if (sum !== participants) {
    return {
      valid: false,
      reason: `Total suara pemilihan ulang (${sum}) harus sama dengan jumlah peserta (${participants}).`,
      votes,
    };
  }
  return { valid: true, votes };
}

function evaluateFinalVotes(
  finalVotes: Record<string, number> | null | undefined,
  orderStatus: D2OrderStatus,
  top3: string[],
  participants: number,
  issues: D2ValidationIssue[]
): { finalStatus: D2FinalStatus; finalLeaders: string[] } {
  if (finalVotes === null || finalVotes === undefined) {
    return { finalStatus: "BELUM_ADA", finalLeaders: [] };
  }

  if (orderStatus !== "SIAP") {
    issues.push({
      stage: "FINAL_VOTES",
      code: "FINAL_VOTES_BEFORE_ORDER_READY",
      message:
        "Suara akhir tidak boleh digunakan untuk menyelesaikan seri atau menentukan prioritas sebelum urutan 3 tema tahap stiker selesai.",
    });
    return { finalStatus: "INVALID", finalLeaders: [] };
  }

  if (!isPlainRecord(finalVotes)) {
    issues.push({
      stage: "FINAL_VOTES",
      code: "FINAL_VOTES_NOT_OBJECT",
      message: "Format suara akhir tidak valid.",
    });
    return { finalStatus: "INVALID", finalLeaders: [] };
  }

  const keys = Object.keys(finalVotes);
  if (keys.length === 0) {
    return { finalStatus: "BELUM_ADA", finalLeaders: [] };
  }

  const top3Set = new Set(top3);
  const invalidKeys = keys.filter((k) => !top3Set.has(k));
  if (invalidKeys.length > 0) {
    issues.push({
      stage: "FINAL_VOTES",
      code: "FINAL_VOTES_OUTSIDE_TOP3",
      message: `Pilihan akhir memuat tema di luar 3 tema teratas (${invalidKeys.join(", ")}).`,
    });
    return { finalStatus: "INVALID", finalLeaders: [] };
  }

  let totalVotes = 0;
  let maxVote = -1;
  for (const key of keys) {
    const val = finalVotes[key];
    if (!isNonNegativeInt(val)) {
      issues.push({
        stage: "FINAL_VOTES",
        code: "FINAL_VOTES_NON_INTEGER",
        message: `Suara akhir untuk ${key} harus bilangan bulat >= 0.`,
      });
      return { finalStatus: "INVALID", finalLeaders: [] };
    }
    totalVotes += val;
    if (val > maxVote) maxVote = val;
  }

  if (totalVotes > participants) {
    issues.push({
      stage: "FINAL_VOTES",
      code: "FINAL_VOTES_EXCEED_PARTICIPANTS",
      message: `Total suara akhir (${totalVotes}) melebihi jumlah peserta hadir (${participants}).`,
    });
    return { finalStatus: "INVALID", finalLeaders: [] };
  }

  // Rekap parsial tidak boleh menghasilkan pemenang atau membatalkan urutan pendalaman.
  if (totalVotes < participants || keys.length !== top3.length) {
    issues.push({
      stage: "FINAL_VOTES",
      code: "FINAL_VOTES_INCOMPLETE",
      message: `Rekap pilihan akhir belum lengkap (${totalVotes}/${participants} suara, ${keys.length}/${top3.length} tema). Konfirmasikan kepada fasilitator. Catat nol secara eksplisit.`,
    });
    return { finalStatus: "PERLU_CEK", finalLeaders: [] };
  }

  const leaders = keys.filter((k) => finalVotes[k] === maxVote).sort();
  return {
    finalStatus: leaders.length === 1 ? "TUNGGAL" : "SERI",
    finalLeaders: leaders,
  };
}

/**
 * Mengevaluasi satu sesi D2 secara deterministik dan menyeluruh.
 */
export function evaluateD2PanelSession(
  input: D2PanelSessionInput
): D2PanelEvaluationResult {
  return evaluateD2Internal(input);
}

/** The UI uses the same resolution as the server, including repeat ballots. */
export function previewD2PanelSession(input: D2PanelSessionInput) {
  const nextTiedIds: string[] = [];
  const result = evaluateD2Internal(input, nextTiedIds);
  return { result, nextTiedIds };
}

function evaluateD2Internal(
  input: D2PanelSessionInput,
  pendingTie?: string[]
): D2PanelEvaluationResult {
  const id = String(input.id ?? "");
  const sessionId = input.sessionId ?? null;
  const panelVersion =
    typeof input.panelVersion === "number" ? input.panelVersion : null;
  const simulation = Boolean(input.simulation);
  const participants = input.participants;
  const expectedTotalStickers =
    isNonNegativeInt(participants) && participants > 0
      ? participants * D2_STICKERS_PER_PARTICIPANT
      : 0;
  const maxStickersPerTheme =
    isNonNegativeInt(participants) && participants > 0
      ? participants * D2_MAX_STICKERS_PER_THEME_FACTOR
      : 0;

  const issues: D2ValidationIssue[] = [];
  const runoffTrace: D2RunoffResolutionStep[] = [];
  const stickers: Record<string, number | null> = {};
  const criticalSet = new Set<string>();

  const makeResult = (
    orderStatus: D2OrderStatus,
    top3: string[],
    actualTotalStickers: number | null
  ): D2PanelEvaluationResult => {
    const canConfirmOrder = orderStatus === "SIAP";
    const finalEval = evaluateFinalVotes(
      input.finalVotes,
      orderStatus,
      top3,
      participants,
      issues
    );
    return {
      id,
      sessionId,
      panelVersion,
      simulation,
      participants,
      orderStatus,
      canConfirmOrder,
      top3: canConfirmOrder ? top3 : [],
      finalStatus: finalEval.finalStatus,
      finalLeaders: finalEval.finalLeaders,
      finalVotes: input.finalVotes != null &&
        finalEval.finalStatus !== "INVALID" && finalEval.finalStatus !== "BELUM_ADA"
        ? { ...input.finalVotes } : null,
      stickers,
      criticalIds: [...criticalSet].sort(),
      expectedTotalStickers,
      actualTotalStickers,
      maxStickersPerTheme,
      runoffTrace,
      issues,
      requiresHumanConfirmation: true,
    };
  };

  if (input.panel === null || input.panel === undefined) {
    return makeResult("TANPA_PANEL", [], null);
  }

  if (!Array.isArray(input.panel)) {
    issues.push({
      stage: "PANEL",
      code: "PANEL_NOT_ARRAY",
      message: "Data panel D2 tidak berupa daftar tema.",
    });
    return makeResult("INVALID", [], null);
  }

  if (!isNonNegativeInt(participants) || participants <= 0) {
    issues.push({
      stage: "PANEL",
      code: "INVALID_PARTICIPANTS",
      message: "Jumlah peserta hadir harus bilangan bulat positif.",
    });
    return makeResult("INVALID", [], null);
  }

  const seenIds = new Set<string>();
  const normalizedItems: Array<{
    id: string;
    aspect: D2AspectCode | null;
    record: D2StickerRecordStatus;
    rawStickers: unknown;
    numericStickers: number | null;
  }> = [];

  for (const theme of input.panel) {
    const themeId = String(theme?.id ?? "").trim();
    if (!themeId) {
      issues.push({
        stage: "PANEL",
        code: "EMPTY_THEME_ID",
        message: "Ditemukan tema tanpa ID pada panel D2.",
      });
      return makeResult("INVALID", [], null);
    }
    if (seenIds.has(themeId)) {
      issues.push({
        stage: "PANEL",
        code: "DUPLICATE_THEME_ID",
        message: `ID tema duplikat terdeteksi pada panel: ${themeId}.`,
      });
      return makeResult("INVALID", [], null);
    }
    seenIds.add(themeId);

    if (theme.manualCritical === true) {
      criticalSet.add(themeId);
    }

    const record = normalizeRecordStatus(theme.record);
    const aspect = normalizeAspect(theme.aspect);
    let numericStickers: number | null = null;

    if (record === "RECORDED_ZERO") {
      numericStickers = typeof theme.stickers === "number" ? theme.stickers : null;
      stickers[themeId] = numericStickers === 0 ? 0 : null;
    } else if (record === "RECORDED_VALUE") {
      numericStickers =
        typeof theme.stickers === "number" && Number.isFinite(theme.stickers)
          ? theme.stickers
          : null;
      stickers[themeId] = numericStickers;
    } else {
      stickers[themeId] = null;
    }

    normalizedItems.push({
      id: themeId,
      aspect,
      record,
      rawStickers: theme.stickers,
      numericStickers,
    });
  }

  if (input.panel.length > D2_MAX_THEMES_PER_SESSION) {
    issues.push({
      stage: "PANEL",
      code: "PANEL_EXCEEDS_MAX_THEMES",
      message: `Jumlah tema pada panel (${input.panel.length}) melebihi batas maksimal ${D2_MAX_THEMES_PER_SESSION} tema per sesi.`,
    });
    return makeResult("INVALID", [], null);
  }

  const invalidAspects = normalizedItems.filter((item) => item.aspect === null);
  if (invalidAspects.length > 0) {
    issues.push({
      stage: "PANEL",
      code: "INVALID_ASPECT",
      message: `Aspek tidak valid pada tema: ${invalidAspects.map((x) => x.id).join(", ")}.`,
    });
    return makeResult("INVALID", [], null);
  }

  if (normalizedItems.length === 0) {
    return makeResult("KOSONG", [], null);
  }

  const hasUnknown = normalizedItems.some((item) => item.record === "UNKNOWN");
  if (hasUnknown) {
    issues.push({
      stage: "STICKERS",
      code: "UNKNOWN_RECORD_STATUS",
      message:
        "Terdapat catatan stiker berstatus UNKNOWN (warisan/tak pasti) yang wajib diperiksa ulang.",
    });
    return makeResult("PERLU_CEK", [], null);
  }

  const notRecordedCount = normalizedItems.filter(
    (item) => item.record === "NOT_RECORDED"
  ).length;

  if (notRecordedCount === normalizedItems.length) {
    return makeResult("KOSONG", [], null);
  }

  if (notRecordedCount > 0) {
    return makeResult("SEBAGIAN", [], null);
  }

  if (input.countsCheckedTwice !== true) {
    issues.push({
      stage: "STICKERS",
      code: "COUNTS_NOT_CHECKED_TWICE",
      message: "Rekap stiker belum diperiksa dua kali oleh notulen.",
    });
    return makeResult("PERLU_CEK", [], null);
  }

  // Validasi nilai stiker untuk seluruh tema tercatat
  let totalStickers = 0;
  for (const item of normalizedItems) {
    if (!isNonNegativeInt(item.rawStickers)) {
      issues.push({
        stage: "STICKERS",
        code: "INVALID_STICKER_VALUE",
        message: `Nilai stiker tema ${item.id} harus bilangan bulat >= 0.`,
      });
      return makeResult("INVALID", [], null);
    }
    const val = item.rawStickers;
    if (item.record === "RECORDED_VALUE" && val === 0) {
      issues.push({
        stage: "STICKERS",
        code: "RECORDED_VALUE_IS_ZERO",
        message: `Gunakan RECORDED_ZERO untuk nol yang sudah dikonfirmasi pada tema ${item.id}.`,
      });
      return makeResult("INVALID", [], null);
    }
    if (item.record === "RECORDED_ZERO" && val !== 0) {
      issues.push({
        stage: "STICKERS",
        code: "RECORDED_ZERO_NON_ZERO",
        message: `Tema ${item.id} bertanda RECORDED_ZERO tetapi bernilai ${val}.`,
      });
      return makeResult("INVALID", [], null);
    }
    if (val > maxStickersPerTheme) {
      issues.push({
        stage: "STICKERS",
        code: "STICKER_EXCEEDS_2N",
        message: `Stiker tema ${item.id} (${val}) melampaui batas maksimal 2 × peserta (${maxStickersPerTheme}).`,
      });
      return makeResult("INVALID", [], totalStickers + val);
    }
    stickers[item.id] = val;
    totalStickers += val;
  }

  if (totalStickers !== expectedTotalStickers) {
    issues.push({
      stage: "STICKERS",
      code: "STICKER_TOTAL_MISMATCH",
      message: `Total stiker (${totalStickers}) tidak sama dengan 3 × peserta (${expectedTotalStickers}).`,
    });
    return makeResult("INVALID", [], totalStickers);
  }

  // Penentuan urutan 3 tema teratas berdasarkan stiker dan pemilihan ulang (runoffs)
  const targetSlots = 3;
  if (normalizedItems.length < targetSlots) {
    issues.push({
      stage: "PANEL",
      code: "FEWER_THAN_THREE_THEMES",
      message: "Tema kurang dari tiga. Simpan draf dan minta konfirmasi fasilitator.",
    });
    return makeResult("PERLU_CEK", [], totalStickers);
  }
  if (input.runoffs != null && !Array.isArray(input.runoffs)) {
    issues.push({
      stage: "RUNOFF",
      code: "INVALID_RUNOFF_FORMAT",
      message: "Putaran pemilihan ulang harus berupa daftar.",
    });
    return makeResult("INVALID", [], totalStickers);
  }
  const runoffs = input.runoffs ?? [];
  let runoffCursor = 0;
  const resolvedOrder: string[] = [];

  const resolveGroups = (
    groups: Array<{ value: number; ids: string[] }>
  ): "OK" | "SERI" | "INVALID" => {
    for (const group of groups) {
      if (resolvedOrder.length >= targetSlots) {
        return "OK";
      }
      if (group.ids.length === 1) {
        resolvedOrder.push(group.ids[0]);
        continue;
      }

      // Ada seri di dalam rentang slot 1..targetSlots
      if (runoffCursor >= runoffs.length) {
        pendingTie?.push(...group.ids);
        return "SERI";
      }

      const roundIdx = runoffCursor;
      const round = runoffs[runoffCursor++];
      const check = isValidD2RunoffRound(round, group.ids, participants);
      runoffTrace.push({
        roundIndex: roundIdx,
        tiedIds: [...group.ids].sort(),
        votes: check.votes,
        valid: check.valid,
        reason: check.reason,
      });

      if (!check.valid) {
        issues.push({
          stage: "RUNOFF",
          code: "INVALID_RUNOFF_ROUND",
          message: check.reason || "Putaran pemilihan ulang tidak valid.",
        });
        return "INVALID";
      }

      const subGroups = groupByDescendingValue(
        group.ids.map((tid) => ({ id: tid, value: check.votes[tid] }))
      );
      const status = resolveGroups(subGroups);
      if (status !== "OK") {
        return status;
      }
    }
    return "OK";
  };

  const initialGroups = groupByDescendingValue(
    normalizedItems.map((item) => ({
      id: item.id,
      value: item.numericStickers ?? 0,
    }))
  );

  const resolution = resolveGroups(initialGroups);
  if (resolution === "INVALID") {
    return makeResult("INVALID", [], totalStickers);
  }
  if (resolution === "SERI") {
    return makeResult("SERI", [], totalStickers);
  }

  if (runoffCursor < runoffs.length) {
    issues.push({
      stage: "RUNOFF",
      code: "UNEXPECTED_EXTRA_RUNOFF",
      message: "Terdapat putaran pemilihan ulang tambahan padahal urutan 3 tema sudah selesai.",
    });
    return makeResult("INVALID", [], totalStickers);
  }

  return makeResult("SIAP", resolvedOrder.slice(0, targetSlots), totalStickers);
}

/**
 * Mengonversi hasil evaluasi D2 ke bentuk ringkas siap-ekspor/UI.
 */
export function summarizeD2PanelForReport(result: D2PanelEvaluationResult) {
  return {
    orderStatus: result.orderStatus,
    canConfirmOrder: result.canConfirmOrder,
    top3: result.top3,
    finalStatus: result.finalStatus,
    finalLeaders: result.finalLeaders,
    sessionId: result.sessionId,
    panelVersion: result.panelVersion,
    simulation: result.simulation,
    participants: result.participants,
    stickers: result.stickers,
    runoffTrace: result.runoffTrace,
    finalVotes: result.finalVotes,
    criticalIds: result.criticalIds,
    expectedTotalStickers: result.expectedTotalStickers,
    actualTotalStickers: result.actualTotalStickers,
    requiresHumanConfirmation: result.requiresHumanConfirmation,
    issueCount: result.issues.length,
    issues: result.issues.map((i) => ({ stage: i.stage, code: i.code, message: i.message })),
  };
}
