import { createHash } from "node:crypto";
import {
  applyDisclosureControl,
  GENERIC_SUPPRESSION_MESSAGE,
  resolveMinCellN,
} from "./disclosure";
import { normalizeThemeStatus } from "./fgd-governance";
import {
  computeCrossSessionThemeRanking,
  computeCrossSessionThemeRankingV3,
  normalizeTriangulationStatus,
  type RankingV3Result,
} from "./fgd-ranking";
import {
  computeOfficialKpiSummary,
  mergeSmallJobLevelCells,
} from "./kpi-calculation";

export type DataStatusBadge =
  | "SURVEI NYATA"
  | "FGD SIMULASI"
  | "DRAF"
  | "BELUM TERSEDIA";

export type EpistemicBadge =
  | "Fakta"
  | "Interpretasi"
  | "Hipotesis"
  | "Rekomendasi";

export type TriangulationStatus =
  | "DIDUKUNG_DATA"
  | "BELUM_DIDUKUNG"
  | "BELUM_DAPAT_DIUJI";

export type ReportLifecycleStatus = "Draf" | "Ditinjau" | "Final";

export const BELUM_TERSEDIA = "BELUM TERSEDIA";
export const BELUM_DITETAPKAN = "BELUM DITETAPKAN";
export const BELUM_DIGALI = "BELUM DIGALI";
export const WATERMARK_SIMULASI = "SIMULASI - BUKAN HASIL NYATA";

function isThemeRejected(th: {
  theme_status?: string | null;
  mapping_status?: string | null;
}): boolean {
  const tStatus = String(th.theme_status || "").trim().toUpperCase();
  const mStatus = String(th.mapping_status || "").trim().toUpperCase();
  return tStatus === "DITOLAK" || mStatus === "DITOLAK";
}

function isQuoteExportAllowed(th: {
  quote_approved?: number | null;
  anonymized_quote?: string | null;
  theme_status?: string | null;
  mapping_status?: string | null;
}): boolean {
  if (th.quote_approved !== 1 || !th.anonymized_quote?.trim()) return false;
  if (isThemeRejected(th)) return false;
  return true;
}

function extractNormalizedGroupKey(rawName?: string | null, rawCode?: string | null): string {
  const code = String(rawCode || "").trim().toUpperCase();
  if (code) return code.replace(/^LEVEL\s+/i, "").trim();
  const name = String(rawName || "").trim();
  const m = name.match(/\bLevel\s+([A-H](?:\s*[-&]\s*[A-H])?)/i);
  if (m) return m[1].replace(/\s+/g, "").replace("&", "-").toUpperCase();
  return name.toLowerCase();
}

export interface RawSurveyAggregateInput {
  round: string;
  unit_id: number | null;
  unit_name?: string | null;
  job_level: string | null;
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
}

export interface RawSurveyMetadataInput {
  round: string;
  snapshot_date: string | null;
  source_label: string | null;
  total_respondents: number;
  complete_25_count: number | null;
  satisfied_official_count: number | null;
  missing_item_count: number | null;
  duplicate_count: number | null;
  exact_threshold_count: number | null;
  csi_histogram_json: string | null;
  is_simulation: number;
}

export interface RawSessionInput {
  id: number;
  plan_code: string | null;
  group_code: string | null;
  group_name: string;
  session_date: string;
  participant_count: number;
  status: string;
  has_transcript: boolean;
  has_notulen?: boolean;
  has_observation?: boolean;
  is_simulation: number;
}

export interface RawThemeInput {
  id: number;
  session_id: number;
  plan_code: string | null;
  group_name: string;
  theme_category: string;
  csi_dimension: string | null;
  linked_survey_items: string | null;
  anonymized_quote: string;
  quote_approved: number;
  impact_note: string | null;
  root_cause_note: string | null;
  proposed_solution: string | null;
  action_category: string | null;
  team_urgency_score: number | null;
  consensus_level: string | null;
  relevance_score: number | null;
  is_simulation: number;
  theme_status?: string | null;
  mapping_status?: string | null;
  mapped_aspect?: string | null;
  mapped_items?: string | null;
  status_triangulasi?: string | null;
  bukti_triangulasi?: string | null;
  situasi?: string | null;
  perbedaan_pendapat?: string | null;
  keyakinan?: string | null;
  keyakinan_alasan?: string | null;
  analysis_source?: string | null;
  source_type?: string | null;
}

export interface RawThemeVoteInput {
  session_id: number;
  plan_code?: string | null;
  theme_category: string;
  cards_green: number;
  cards_yellow: number;
  cards_blue: number;
  stickers: number;
  tradeoff_votes?: number;
  sticker_record_status?: string | null;
}

export interface RawFgdRecommendationInput {
  id: number;
  jenis: string;
  theme_id?: number | null;
  aspek?: string | null;
  isi: string;
  golongan?: string | null;
  tipe?: string | null;
  bidang_terlibat?: string | null;
  indikator_awal?: string | null;
  opsi_dan_risiko?: string | null;
  batas_waktu?: string | null;
  status: string;
}

export interface RawTeamObservationSummaryInput {
  session_id: number;
  plan_code: string;
  consensus_level: string;
  has_notes: boolean;
}

export interface RawReviewTrailInput {
  approvers: string[];
  lastApprovedAt: string | null;
  aiFieldsModified: number;
  aiFieldsRejected: number;
  isStaleVersion?: boolean;
}

export interface RawPriorityIssueInput {
  id: number;
  problem_statement: string;
  evidence: string | null;
  root_cause: string | null;
  is_hypothesis: number;
  impact_score: number | null;
  urgency_score: number | null;
  cost_score: number | null;
  risk_score: number | null;
  feasibility_score: number | null;
  priority_level: string | null;
  priority_label: string | null;
  intervention_plan: string | null;
  pic: string | null;
  schedule: string | null;
  start_date: string | null;
  end_date: string | null;
  dependencies: string | null;
  estimated_cost: number | null;
  output_target: string | null;
  outcome_indicator: string | null;
  eval_method: string | null;
  renstra_ref: string | null;
  golongan: string | null;
  action_track: string | null;
  status: string;
}

export interface RawDecisionRequestInput {
  decision: string;
  options: string;
  cost: string;
  risk: string;
  recommendation: string;
  deadline: string;
}

export interface RawEmployeePiiInput {
  nama: string;
  nip?: string | null;
  email?: string | null;
}

export interface ReportModelInput {
  generatedAtIso: string;
  settings: Record<string, string>;
  activeEmployeesCount: number | null;
  surveyRespondedCount: number | null;
  surveyMetadata: RawSurveyMetadataInput | null;
  surveyAggregates: RawSurveyAggregateInput[];
  plannedSessionsTotal: number;
  plannedGroupNames: string[];
  sessions: RawSessionInput[];
  themes: RawThemeInput[];
  priorityIssues: RawPriorityIssueInput[];
  decisionRequests?: RawDecisionRequestInput[];
  piiDirectory?: RawEmployeePiiInput[];
  gatesPassedAll?: boolean;
  hasDistinctReviewer?: boolean;
  singleAdminApproved?: boolean;
  themeVotes?: RawThemeVoteInput[];
  fgdRecommendations?: RawFgdRecommendationInput[];
  teamObservationsSummary?: RawTeamObservationSummaryInput[];
  reviewTrail?: RawReviewTrailInput | null;
  isTestBranch?: boolean;
  /** Optional additive D2 panel session summaries from fgd-d2-panel evaluator. */
  d2Sessions?: D2ReportSessionSummary[];
}

export interface D2ReportSessionSummary {
  sessionId: number | string | null;
  sessionLabel?: string;
  panelVersion: number | null;
  simulation: boolean;
  participants: number;
  countsCheckedTwice?: boolean;
  orderStatus: string;
  canConfirmOrder: boolean;
  top3: string[];
  finalStatus: string;
  finalLeaders: string[];
  finalVotes: Record<string, number> | null;
  stickers: Record<string, number | null>;
  themeNames?: Record<string, string>;
  runoffTrace?: Array<{
    roundIndex: number;
    tiedIds: string[];
    votes: Record<string, number>;
    valid: boolean;
    reason?: string;
  }>;
  criticalIds: string[];
  expectedTotalStickers: number;
  actualTotalStickers: number | null;
  alasanPilihanAkhir?: string;
  keberatan?: string;
  reviewStatus?: string;
  ratificationStatus?: string;
}

export interface TraceabilityMeta {
  sourceTable: string;
  snapshotDate: string;
  formula: string;
  n: number | null;
}

export interface MetricCardModel {
  id: string;
  label: string;
  valueDisplay: string;
  numericValue: number | null;
  n: number | null;
  badge: string | null;
  subtext: string;
  trace: TraceabilityMeta;
}

export interface DimensionSurveyRow {
  dimension: string;
  n: number;
  satisfiedPct: number | null;
  avgScoreScale5: number | null;
  avgCsiPct: number | null;
  gapToTargetPts: number | null;
  suppressed: boolean;
}

export interface GroupSurveyRow {
  name: string;
  n: number;
  satisfiedPct: number | null;
  avgCsiPct: number | null;
  suppressed: boolean;
}

export interface HistogramBin {
  label: string;
  min: number;
  max: number;
  count: number;
  isThresholdBin: boolean;
}

export interface ThemeCardModel {
  id: number;
  themeName: string;
  dimension: string;
  linkedSurveyItems: string;
  sessionsAppeared: number;
  totalSessions: number;
  sessionCodes: string[];
  triangulationStatus: TriangulationStatus;
  situation: string;
  impact: string;
  rootCause: string;
  proposal: string;
  approvedQuote: string;
  hasApprovedQuote: boolean;
}

export interface TriangulationRow {
  themeName: string;
  dimension: string;
  dimensionSatisfiedPct: number | null;
  dimensionN: number | null;
  affectedLevelsOrUnits: string;
  status: TriangulationStatus;
  notes: string;
}

export interface PriorityMatrixRow {
  rank: number;
  topic: string;
  impact: number;
  urgency: number;
  cost: number;
  risk: number;
  feasibility: number;
  weightedTotal: number;
  label: "Prioritas" | "Dipantau";
}

export interface InterventionCardModel {
  code: string;
  problemStatement: string;
  evidence: string;
  rootCause: string;
  intervention: string;
  golongan: string;
  pic: string;
  startDate: string;
  endDate: string;
  dependencies: string;
  estimatedBudgetDisplay: string;
  estimatedBudgetNumeric: number | null;
  output: string;
  outcomeIndicator: string;
  evalMethod: string;
  renstraRef: string;
}

export interface ActionPlanItemModel {
  program: string;
  golongan: string;
  pic: string;
  startDate: string;
  endDate: string;
  fiscalQuarter: string;
  measurableInRound2: string;
  budgetDisplay: string;
  indicator: string;
  track: "PRA_P2" | "RAPB_RENSTRA";
  missingFields: string[];
}

export interface ReportModel {
  meta: {
    title: string;
    kpiCode: string;
    cycle: string;
    version: string;
    snapshotDate: string;
    snapshotDateIso: string;
    generatedDate: string;
    status: ReportLifecycleStatus;
    statusBlockedReason: string | null;
    author: string;
    reviewer: string;
    hasSimulationData: boolean;
    isTestBranch?: boolean;
    dataOriginLabel?: string;
    watermarkText: string | null;
    shortHash8: string;
    missingRequiredCount: number;
    totalRequiredCount: number;
    nSourceLabel: string;
    nMismatchWarning: string | null;
    singleAdminApproved?: boolean;
    approvalNote?: string | null;
    sectionBadges: Record<number, DataStatusBadge>;
  };
  parameters: {
    satisfactionDefinition: string;
    satisfactionThresholdPct: number;
    minResponseRatePct: number | null;
    minResponseRateDisplay: string;
    minNPerCell: number;
    fiscalYearDefinition: string;
    round2Date: string;
    round2DateIso: string | null;
    reviewer: string;
    definitionApproval: string;
    themeMappingApproval: string;
  };
  toc: Array<{ sectionNumber: number; title: string }>;
  section1: {
    cards: MetricCardModel[];
    isIndicative: boolean;
    keyFindings: Array<{ badge: EpistemicBadge; text: string }>;
    decisionsRequested: RawDecisionRequestInput[];
  };
  section2: {
    answeredQuestions: string[];
    unansweredQuestions: string[];
  };
  section3: {
    definitionFormula: string;
    instrumentDesc: string;
    populationN: number | null;
    snapshotDate: string;
    totalRespondentsN: number;
    complete25N: number | null;
    validResponseRatePct: number | null;
    missingItemCount: number | null;
    duplicateCount: number | null;
    fgdCoverageText: string;
    representedLevels: string[];
    unrepresentedLevels: string[];
    sessionsWithoutTranscriptCount: number;
    hasSuppressedGroups: boolean;
    limitations: string[];
  };
  section4: {
    officialSatisfiedPct: number | null;
    officialN: number | null;
    lowerBoundPct: number | null;
    lowerBoundN: number | null;
    dimensions: DimensionSurveyRow[];
    histogram: HistogramBin[];
    exactThresholdCount: number | null;
    byLevel: GroupSurveyRow[];
    byUnit: GroupSurveyRow[];
    suppressedNote: string;
  };
  section5: {
    cards: ThemeCardModel[];
  };
  section6: {
    rows: TriangulationRow[];
  };
  section7: {
    weights: {
      impact: number;
      urgency: number;
      cost: number;
      risk: number;
      feasibility: number;
    };
    rows: PriorityMatrixRow[];
  };
  section8: {
    cards: InterventionCardModel[];
  };
  section9: {
    track1PreP2: ActionPlanItemModel[];
    track2RapbRenstra: ActionPlanItemModel[];
  };
  section10: {
    risks: string[];
    limitations: string[];
    conclusions: Array<{ badge: EpistemicBadge; text: string }>;
    appendices: {
      themeToItemMapping: Array<{
        themeName: string;
        dimension: string;
        linkedItems: string;
      }>;
      glossary: Array<{ term: string; definition: string }>;
      sessionList: Array<{
        code: string;
        date: string;
        status: string;
        hasTranscript: boolean;
        dataLabel: string;
      }>;
      versionHistory: Array<{
        version: string;
        date: string;
        status: string;
        note: string;
      }>;
    };
  };
  fgdReport: FgdReportModel;
}

export interface FgdReportThemeDetail {
  themeName: string;
  presenceLabel: string;
  totalCards: number;
  stickersPerSession: string;
  situasi: string;
  dampak: string;
  akarMasalah: string;
  perbedaanPendapat: string;
  quotes: string[];
  keyakinan: string;
  isDraftUnapproved: boolean;
  isRejected?: boolean;
  isMappingUnconfirmed: boolean;
  suggestedNearestAspect?: string;
}

export interface FgdReportModel {
  title: string;
  rankingV3?: RankingV3Result;
  d2Sessions?: D2ReportSessionSummary[];
  rejectedHistory?: Array<{ themeName: string; aspek: string; status: "DITOLAK" }>;
  section1Summary: {
    sessionCoverageText: string;
    totalParticipants: number;
    topFindings: Array<{
      themeName: string;
      presenceLabel: string;
      confidence: string;
      summaryText: string;
      isDraftUnapproved: boolean;
    }>;
    decisionsRequested: Array<{
      isi: string;
      opsiDanRisiko: string;
      batasWaktu: string;
      isDraftUnapproved: boolean;
    }>;
  };
  section2BasisMethod: {
    surveyRefSetting: string;
    surveySource: string;
    snapshotDate: string;
    nDisplay: string;
    csiFormula: string;
    satisfiedDef: string;
    aspectRows: Array<{
      aspek: string;
      nDisplay: string;
      satisfiedPctDisplay: string;
      avgScoreDisplay: string;
    }>;
    fgdMethodDesc: string;
    sessionDataSources: Array<{
      code: string;
      level: string;
      participantCount: number;
      sourcesLabel: string;
    }>;
    methodLimitations: string[];
  };
  section3ByAspect: {
    aspects: Array<{
      aspectName: string;
      surveyNDisplay: string;
      surveySatisfiedPctDisplay: string;
      surveyAvgScoreDisplay: string;
      themes: FgdReportThemeDetail[];
    }>;
    otherTopics: FgdReportThemeDetail[];
  };
  section4CrossGroupMatrix: {
    sessionCodes: string[];
    rows: Array<{
      themeName: string;
      cells: Array<{ sessionCode: string; present: boolean; stickerDisplay: string }>;
    }>;
  };
  section5SurveyRelation: {
    aligned: Array<{ themeName: string; aspek: string; bukti: string }>;
    notAligned: Array<{ themeName: string; aspek: string; bukti: string }>;
    untestable: Array<{ themeName: string; aspek: string; bukti: string }>;
    unassessedCount: number;
  };
  section6SdmObservations: {
    available: boolean;
    rows: Array<{ sessionCode: string; consensusLevel: string; noteStatus: string }>;
  };
  section7FollowUp: {
    recommendations: Array<{
      aspek: string;
      isi: string;
      golongan: string;
      tipe: string;
      bidangTerlibat: string;
      indikatorAwal: string;
      isDraftUnapproved: boolean;
    }>;
    decisions: Array<{
      isi: string;
      opsiDanRisiko: string;
      batasWaktu: string;
      isDraftUnapproved: boolean;
    }>;
    additionalDataNeeded: string[];
    handoverNote: string;
  };
  section8LimitationsAppendices: {
    limitations: string[];
    themeToItemMapping: Array<{
      themeName: string;
      aspek: string;
      linkedItems: string;
      mappingStatus: string;
    }>;
    sessionList: Array<{
      code: string;
      level: string;
      participantCount: number;
      sourcesLabel: string;
    }>;
    glossary: Array<{ term: string; definition: string }>;
    reviewTrail: {
      approvers: string;
      lastApprovedAt: string;
      aiFieldsModified: number;
      aiFieldsRejected: number;
      singleAdminNote: string | null;
    };
  };
}

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export function formatDateId(isoOrStr: string | null | undefined): string {
  if (!isoOrStr || isUnsetParam(isoOrStr)) return BELUM_DITETAPKAN;
  const trimmed = isoOrStr.trim();
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return `${d.getDate()} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatNumberId(
  value: number | null | undefined,
  decimals = 1
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return BELUM_TERSEDIA;
  }
  const fixed = value.toFixed(decimals);
  const [intPart, decPart] = fixed.split(".");
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return decPart !== undefined ? `${withThousands},${decPart}` : withThousands;
}

export function formatPctId(value: number | null | undefined, n?: number | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return BELUM_TERSEDIA;
  }
  const pctStr = `${formatNumberId(value, 1)}%`;
  if (n !== undefined && n !== null) {
    return `${pctStr} (N = ${formatNumberId(n, 0)})`;
  }
  return pctStr;
}

export function formatRupiahId(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return BELUM_DITETAPKAN;
  }
  return `Rp${formatNumberId(value, 0)}`;
}

function isUnsetParam(val: string | null | undefined): boolean {
  if (!val) return true;
  const t = val.trim();
  if (!t) return true;
  if (/^\[?ISI/i.test(t)) return true;
  if (t.toUpperCase() === BELUM_DITETAPKAN || t.toUpperCase() === BELUM_TERSEDIA) {
    return true;
  }
  return false;
}

function parseFiscalQuarter(isoDate: string | null | undefined): string {
  if (!isoDate || isUnsetParam(isoDate)) return BELUM_DITETAPKAN;
  const d = new Date(isoDate.trim());
  if (Number.isNaN(d.getTime())) return BELUM_DITETAPKAN;
  const m = d.getMonth() + 1;
  const y = d.getFullYear();
  if (m >= 7 && m <= 9) return `Q1 TA ${y}/${String((y + 1) % 100).padStart(2, "0")} (Jul–Sep ${y})`;
  if (m >= 10 && m <= 12) return `Q2 TA ${y}/${String((y + 1) % 100).padStart(2, "0")} (Okt–Des ${y})`;
  if (m >= 1 && m <= 3) return `Q3 TA ${y - 1}/${String(y % 100).padStart(2, "0")} (Jan–Mar ${y})`;
  return `Q4 TA ${y - 1}/${String(y % 100).padStart(2, "0")} (Apr–Jun ${y})`;
}

const CAUSAL_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  { re: /\bdipicu oleh\b/gi, replacement: "beriringan dengan temuan" },
  { re: /\bpenyebab utama\b/gi, replacement: "faktor yang paling sering disebut" },
  { re: /\bdisebabkan oleh\b/gi, replacement: "berkaitan dengan" },
  { re: /\bmengakibatkan\b/gi, replacement: "berpotensi berkaitan dengan" },
  { re: /\bberdampak langsung pada\b/gi, replacement: "sering dikaitkan dengan" },
  { re: /\bmenjadi pemicu\b/gi, replacement: "muncul bersamaan dengan" },
];

export function enforceNonCausalLanguage(
  text: string,
  status: TriangulationStatus
): string {
  if (status === "DIDUKUNG_DATA") return text;
  let out = text;
  for (const { re, replacement } of CAUSAL_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

export function sanitizePiiFromText(
  text: string,
  piiDirectory: RawEmployeePiiInput[]
): string {
  if (!text) return "";
  let out = text;
  // Hapus penanda pembicara & peran di awal baris/kalimat
  out = out.replace(
    /(^|\n|\.\s+)(Pembicara\s*\d+|Peserta\s*\d*|Moderator|Fasilitator|Notulen|Narasumber|Pewawancara|Ibu|Bapak|Ustadz|Ustadzah)\s*([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*){0,2})?\s*:/gi,
    "$1"
  );
  // Hapus email
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[email-disamarkan]");
  // Hapus NIP dan nama dari direktori
  for (const emp of piiDirectory) {
    if (emp.nip && emp.nip.trim().length >= 4) {
      const escNip = emp.nip.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`\\b${escNip}\\b`, "gi"), "[NIP-disamarkan]");
    }
    if (emp.nama && emp.nama.trim().length >= 3) {
      const escName = emp.nama.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`\\b${escName}\\b`, "gi"), "[Peserta]");
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

export function limitToTwoSentences(text: string): string {
  const cleaned = text.trim();
  if (!cleaned) return "";
  const parts = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g);
  if (!parts) return cleaned;
  return parts.slice(0, 2).join(" ").trim();
}

export function buildReportModel(input: ReportModelInput): ReportModel {
  const s = input.settings || {};
  const { minCellN: minN } = resolveMinCellN(s.min_respondent_threshold);
  const targetPct = Number(s.satisfaction_target_pct || 80);

  const minRespRateRaw = s.min_response_rate_pct;
  const minRespRate =
    !isUnsetParam(minRespRateRaw) && !Number.isNaN(Number(minRespRateRaw))
      ? Number(minRespRateRaw)
      : null;

  const round2DateRaw = s.survey_p2_date;
  const round2DateIso = !isUnsetParam(round2DateRaw) ? round2DateRaw.trim() : null;
  const round2DateDisplay = round2DateIso ? formatDateId(round2DateIso) : BELUM_DITETAPKAN;

  const defApproval = !isUnsetParam(s.definition_approval)
    ? s.definition_approval.trim()
    : BELUM_DITETAPKAN;
  const themeApproval = !isUnsetParam(s.theme_mapping_approval)
    ? s.theme_mapping_approval.trim()
    : BELUM_DITETAPKAN;

  const snapshotIso =
    input.surveyMetadata?.snapshot_date ||
    s.survey_p1_snapshot_date ||
    input.generatedAtIso.slice(0, 10);
  const snapshotDateDisplay = formatDateId(snapshotIso);
  const generatedDateDisplay = formatDateId(input.generatedAtIso);

  const hasSimFgd =
    input.sessions.some((sess) => sess.is_simulation === 1) ||
    input.themes.some((th) => th.is_simulation === 1) ||
    input.sessions.length > 0; // FGD saat ini berstatus simulasi jika belum ditandai nyata secara eksplisit kecuali is_simulation === 0 dan setting fgd_data_mode === 'REAL'
  const fgdIsSimulation =
    s.fgd_data_mode === "REAL"
      ? input.sessions.some((sess) => sess.is_simulation === 1) ||
        input.themes.some((th) => th.is_simulation === 1)
      : input.sessions.length > 0 || input.themes.length > 0 || hasSimFgd;
  const surveyIsSimulation = input.surveyMetadata?.is_simulation === 1;
  const hasSimulationData = fgdIsSimulation || surveyIsSimulation;

  const requestedStatus = (s.report_status || "Draf") as ReportLifecycleStatus;
  let finalStatus: ReportLifecycleStatus = requestedStatus;
  let statusBlockedReason: string | null = null;
  if (hasSimulationData && requestedStatus === "Final") {
    finalStatus = "Draf";
    statusBlockedReason =
      "Status Final diblokir karena laporan masih memuat data simulasi (FGD/uji sistem).";
  }
  if (requestedStatus === "Final" && input.gatesPassedAll === false) {
    finalStatus = "Draf";
    statusBlockedReason =
      statusBlockedReason ||
      "Status Final diblokir karena Gerbang Keputusan (A–D) belum seluruhnya terpenuhi.";
  }
  if (requestedStatus === "Final" && input.hasDistinctReviewer === false) {
    finalStatus = "Draf";
    statusBlockedReason =
      statusBlockedReason ||
      "Status Final diblokir karena belum ada admin penyetuju aktif yang berbeda dari pengubah terakhir.";
  }
  if (
    requestedStatus === "Final" &&
    ((input.isTestBranch && input.reviewTrail === undefined) ||
      input.reviewTrail === null ||
      (input.reviewTrail !== undefined &&
        (input.reviewTrail.approvers.length === 0 ||
          !input.reviewTrail.lastApprovedAt ||
          input.reviewTrail.isStaleVersion === true)))
  ) {
    finalStatus = "Draf";
    statusBlockedReason =
      statusBlockedReason ||
      "Status Final diblokir karena belum ada keputusan pengesahan sah untuk versi ini (penyetuju/tanggal kosong atau versi lama).";
  }

  // Survey calculations
  const p1Rows = input.surveyAggregates.filter((r) => r.round === "P1");
  const overallRow = p1Rows.find(
    (r) =>
      !r.unit_id &&
      !r.job_level &&
      ["keseluruhan", "overall", "total"].includes(r.dimension.toLowerCase())
  );

  const totalRespondentsN =
    input.surveyMetadata?.total_respondents ??
    overallRow?.respondent_count ??
    input.surveyRespondedCount ??
    0;

  const nSourceLabel =
    input.surveyMetadata?.total_respondents !== undefined &&
    input.surveyMetadata?.total_respondents !== null
      ? "survey_import_metadata (total_respondents)"
      : overallRow?.respondent_count !== undefined
      ? "survey_aggregate_results (baris Keseluruhan)"
      : input.surveyRespondedCount !== null
      ? "employees (survey_p1_filled = 1)"
      : BELUM_TERSEDIA;

  const aggNForCompare =
    input.surveyMetadata?.total_respondents ?? overallRow?.respondent_count ?? null;
  const empFilledNForCompare = input.surveyRespondedCount;
  let nMismatchWarning: string | null = null;
  if (
    aggNForCompare !== null &&
    empFilledNForCompare !== null &&
    aggNForCompare !== empFilledNForCompare
  ) {
    nMismatchWarning = `Peringatan rekonsiliasi N (T3): sumber agregat mencatat N=${aggNForCompare} (${nSourceLabel}) sedangkan penanda employees.survey_p1_filled=1 mencatat N=${empFilledNForCompare} (selisih ${Math.abs(
      aggNForCompare - empFilledNForCompare
    )}).`;
    if (requestedStatus === "Final") {
      finalStatus = "Draf";
      statusBlockedReason = statusBlockedReason
        ? `${statusBlockedReason} Selain itu, terdapat selisih N antar sumber (${aggNForCompare} vs ${empFilledNForCompare}).`
        : `Status Final diblokir karena terdapat selisih N antar sumber (${aggNForCompare} vs ${empFilledNForCompare}).`;
    }
  }

  const complete25N = input.surveyMetadata?.complete_25_count ?? null;
  const kpiSummary = computeOfficialKpiSummary({
    overallRow: overallRow ?? null,
    metadata: input.surveyMetadata ?? null,
    unitRows: p1Rows.filter((r) => r.unit_id !== null && !r.job_level),
    activeEmployeesCount: input.activeEmployeesCount,
  });
  const satisfiedOfficialCount = kpiSummary.satisfiedCount;

  const officialN =
    kpiSummary.totalRespondents ??
    overallRow?.respondent_count ??
    (totalRespondentsN > 0 ? totalRespondentsN : null);
  // PENTING: Tidak pernah fallback ke rata-rata 6 dimensi
  const officialSatisfiedPct = kpiSummary.satisfiedPct;

  const activePop = input.activeEmployeesCount;
  const lowerBoundPct = kpiSummary.lowerBoundPct;

  const validResponseBasis = officialN;
  const validResponseRatePct =
    validResponseBasis !== null && activePop && activePop > 0
      ? Number(((validResponseBasis / activePop) * 100).toFixed(1))
      : null;

  const isIndicative =
    minRespRate === null ||
    validResponseRatePct === null ||
    validResponseRatePct < minRespRate;

  const gapToTargetPts =
    officialSatisfiedPct !== null
      ? Number((officialSatisfiedPct - targetPct).toFixed(1))
      : null;

  // Dimensions
  const dimRowsRaw = p1Rows.filter(
    (r) =>
      !r.unit_id &&
      !r.job_level &&
      !["keseluruhan", "overall", "total", "ringkasan csi unit"].includes(
        r.dimension.toLowerCase()
      )
  );
  const dDims = applyDisclosureControl(dimRowsRaw, {
    minCellN: minN,
    hasComparisonTotal: false,
  });
  const dimensions: DimensionSurveyRow[] = dDims.visible.map((r) => {
    const n = Number(r.respondent_count || 0);
    const sat = r.satisfied_pct !== null ? Number(r.satisfied_pct) : null;
    const avgCsi = r.avg_csi !== null ? Number(r.avg_csi) : null;
    const avgScale5 = avgCsi !== null ? Number(((avgCsi / 100) * 5).toFixed(2)) : null;
    const gap = sat !== null ? Number((sat - targetPct).toFixed(1)) : null;
    return {
      dimension: r.dimension,
      n,
      satisfiedPct: sat,
      avgScoreScale5: avgScale5,
      avgCsiPct: avgCsi,
      gapToTargetPts: gap,
      suppressed: false,
    };
  });

  // Units, Levels, and Unit x Level via centralized applyDisclosureControl()
  const hasOverallTotal = officialSatisfiedPct !== null;
  const unitRowsRaw = p1Rows.filter((r) => r.unit_id !== null && !r.job_level);
  const dUnits = applyDisclosureControl(unitRowsRaw, {
    minCellN: minN,
    hasComparisonTotal: hasOverallTotal,
  });
  const byUnit: GroupSurveyRow[] = dUnits.visible.map((r) => ({
    name: r.unit_name || `Unit #${r.unit_id}`,
    n: Number(r.respondent_count || 0),
    satisfiedPct: r.satisfied_pct !== null ? Number(r.satisfied_pct) : null,
    avgCsiPct: r.avg_csi !== null ? Number(r.avg_csi) : null,
    suppressed: false,
  }));

  const levelRowsRaw = mergeSmallJobLevelCells(
    p1Rows.filter((r) => Boolean(r.job_level) && !r.unit_id),
    minN
  );
  const dLevels = applyDisclosureControl(levelRowsRaw, {
    minCellN: minN,
    hasComparisonTotal: hasOverallTotal,
  });
  const byLevel: GroupSurveyRow[] = dLevels.visible.map((r) => ({
    name: r.job_level || BELUM_TERSEDIA,
    n: Number(r.respondent_count || 0),
    satisfiedPct: r.satisfied_pct !== null ? Number(r.satisfied_pct) : null,
    avgCsiPct: r.avg_csi !== null ? Number(r.avg_csi) : null,
    suppressed: false,
  }));

  const unitLevelRowsRaw = p1Rows.filter((r) => r.unit_id !== null && Boolean(r.job_level));
  const dUnitLevels = applyDisclosureControl(unitLevelRowsRaw, {
    minCellN: minN,
    hasComparisonTotal: hasOverallTotal,
  });
  for (const r of dUnitLevels.visible) {
    byLevel.push({
      name: `${r.unit_name || `Unit #${r.unit_id}`} - ${r.job_level}`,
      n: Number(r.respondent_count || 0),
      satisfiedPct: r.satisfied_pct !== null ? Number(r.satisfied_pct) : null,
      avgCsiPct: r.avg_csi !== null ? Number(r.avg_csi) : null,
      suppressed: false,
    });
  }

  const hasSuppressedGroups =
    dDims.hasSuppressed ||
    dUnits.hasSuppressed ||
    dLevels.hasSuppressed ||
    dUnitLevels.hasSuppressed;

  // Histogram
  let histogram: HistogramBin[] = [];
  if (input.surveyMetadata?.csi_histogram_json) {
    try {
      const parsed = JSON.parse(input.surveyMetadata.csi_histogram_json);
      if (Array.isArray(parsed)) {
        histogram = parsed.map((b) => ({
          label: String(b.label || ""),
          min: Number(b.min || 0),
          max: Number(b.max || 0),
          count: Number(b.count || 0),
          isThresholdBin: Boolean(b.isThresholdBin),
        }));
      }
    } catch {
      histogram = [];
    }
  }

  // FGD Themes grouping
  const piiDir = input.piiDirectory || [];
  const totalSessionsExecuted = input.sessions.length;
  const themeGrouped = new Map<
    string,
    {
      themeName: string;
      dims: Set<string>;
      items: Set<string>;
      sessionIds: Set<number>;
      sessionCodes: Set<string>;
      impacts: Set<string>;
      rootCauses: Set<string>;
      solutions: Set<string>;
      approvedQuotes: string[];
      actionCodes: string[];
      urgencySum: number;
      count: number;
    }
  >();

  for (const th of input.themes) {
    if (
      finalStatus === "Final" &&
      (normalizeThemeStatus(th.theme_status) !== "DISETUJUI" ||
        String(th.mapping_status || "USULAN").toUpperCase() === "USULAN" ||
        isThemeRejected(th))
    ) {
      continue;
    }
    const rawKey = th.theme_category.trim();
    const key = isThemeRejected(th) ? `[DITOLAK] ${rawKey}` : rawKey;
    let g = themeGrouped.get(key);
    if (!g) {
      g = {
        themeName: key,
        dims: new Set(),
        items: new Set(),
        sessionIds: new Set(),
        sessionCodes: new Set(),
        impacts: new Set(),
        rootCauses: new Set(),
        solutions: new Set(),
        approvedQuotes: [],
        actionCodes: [],
        urgencySum: 0,
        count: 0,
      };
      themeGrouped.set(key, g);
    }
    if (th.csi_dimension) g.dims.add(th.csi_dimension);
    if (th.linked_survey_items) g.items.add(th.linked_survey_items);
    g.sessionIds.add(th.session_id);
    g.sessionCodes.add(th.plan_code || `FGD-${th.session_id}`);
    if (th.impact_note?.trim()) g.impacts.add(sanitizePiiFromText(th.impact_note, piiDir));
    if (th.root_cause_note?.trim()) g.rootCauses.add(sanitizePiiFromText(th.root_cause_note, piiDir));
    if (th.proposed_solution?.trim()) g.solutions.add(sanitizePiiFromText(th.proposed_solution, piiDir));
    if (isQuoteExportAllowed(th) && th.anonymized_quote?.trim()) {
      const cleanQuote = limitToTwoSentences(sanitizePiiFromText(th.anonymized_quote, piiDir));
      if (cleanQuote) g.approvedQuotes.push(cleanQuote);
    }
    if (th.action_category) g.actionCodes.push(th.action_category);
    g.urgencySum += Number(th.team_urgency_score || 3);
    g.count += 1;
  }

  // Triangulation & Theme Cards
  const triangulationRows: TriangulationRow[] = [];
  const themeCards: ThemeCardModel[] = [];

  let themeIdx = 1;
  for (const g of themeGrouped.values()) {
    const primaryDim = Array.from(g.dims)[0] || BELUM_DITETAPKAN;
    const matchedDim = dimensions.find(
      (d) => d.dimension.toLowerCase() === primaryDim.toLowerCase()
    );
    let triStatus: TriangulationStatus = "BELUM_DAPAT_DIUJI";
    let triNote = "Dimensi pembanding atau data survei tingkat unit/level belum memadai untuk diuji.";
    if (matchedDim && !matchedDim.suppressed && matchedDim.satisfiedPct !== null) {
      if (matchedDim.satisfiedPct < targetPct) {
        triStatus = "DIDUKUNG_DATA";
        triNote = `Capaian dimensi ${matchedDim.dimension} sebesar ${formatPctId(
          matchedDim.satisfiedPct,
          matchedDim.n
        )} berada di bawah target ${targetPct}%.`;
      } else {
        triStatus = "BELUM_DIDUKUNG";
        triNote = `Capaian dimensi ${matchedDim.dimension} sebesar ${formatPctId(
          matchedDim.satisfiedPct,
          matchedDim.n
        )} sudah mencapai target ${targetPct}%, sehingga temuan FGD bersifat lokal/persepsi.`;
      }
    }

    const sessionCodesArr = Array.from(g.sessionCodes);
    triangulationRows.push({
      themeName: g.themeName,
      dimension: primaryDim,
      dimensionSatisfiedPct: matchedDim?.satisfiedPct ?? null,
      dimensionN: matchedDim?.n ?? null,
      affectedLevelsOrUnits: sessionCodesArr.join(", ") || BELUM_TERSEDIA,
      status: triStatus,
      notes: enforceNonCausalLanguage(triNote, triStatus),
    });

    const rawSituation = `Tema ${g.themeName} muncul pada ${g.sessionIds.size} dari ${totalSessionsExecuted} sesi (${sessionCodesArr.join(", ")}).`;
    const rawImpact = Array.from(g.impacts).join(" ") || BELUM_DIGALI;
    const rawRoot = Array.from(g.rootCauses).join(" ") || BELUM_DIGALI;
    const rawProposal = Array.from(g.solutions).join(" ") || BELUM_DIGALI;

    themeCards.push({
      id: themeIdx++,
      themeName: g.themeName,
      dimension: primaryDim,
      linkedSurveyItems: Array.from(g.items).join(", ") || BELUM_DITETAPKAN,
      sessionsAppeared: g.sessionIds.size,
      totalSessions: totalSessionsExecuted,
      sessionCodes: sessionCodesArr,
      triangulationStatus: triStatus,
      situation: enforceNonCausalLanguage(rawSituation, triStatus),
      impact: rawImpact === BELUM_DIGALI ? BELUM_DIGALI : enforceNonCausalLanguage(rawImpact, triStatus),
      rootCause: rawRoot === BELUM_DIGALI ? BELUM_DIGALI : enforceNonCausalLanguage(rawRoot, triStatus),
      proposal: rawProposal === BELUM_DIGALI ? BELUM_DIGALI : enforceNonCausalLanguage(rawProposal, triStatus),
      approvedQuote:
        g.approvedQuotes[0] || "BELUM TERSEDIA (belum ada kutipan disetujui)",
      hasApprovedQuote: g.approvedQuotes.length > 0,
    });
  }

  // Priority Matrix (5 weighted criteria, max 5 "Prioritas", no default "Sangat Mendesak")
  const weights = {
    impact: 0.25,
    urgency: 0.25,
    cost: 0.15,
    risk: 0.15,
    feasibility: 0.2,
  };

  const prioritySource =
    input.priorityIssues.length > 0
      ? input.priorityIssues.map((pi) => {
          const imp = Number(pi.impact_score ?? 3);
          const urg = Number(pi.urgency_score ?? 3);
          const cost = Number(pi.cost_score ?? 3);
          const risk = Number(pi.risk_score ?? 3);
          const feas = Number(pi.feasibility_score ?? 3);
          const total = Number(
            (
              imp * weights.impact +
              urg * weights.urgency +
              cost * weights.cost +
              risk * weights.risk +
              feas * weights.feasibility
            ).toFixed(2)
          );
          return { topic: sanitizePiiFromText(pi.problem_statement, piiDir), imp, urg, cost, risk, feas, total };
        })
      : Array.from(themeGrouped.values()).map((g) => {
          const imp = Math.min(5, Math.max(1, Math.round(g.urgencySum / Math.max(1, g.count))));
          const urg = Math.min(5, Math.max(1, Math.round(g.urgencySum / Math.max(1, g.count))));
          const cost = 3;
          const risk = 3;
          const feas = 3;
          const total = Number(
            (
              imp * weights.impact +
              urg * weights.urgency +
              cost * weights.cost +
              risk * weights.risk +
              feas * weights.feasibility
            ).toFixed(2)
          );
          return { topic: g.themeName, imp, urg, cost, risk, feas, total };
        });

  const priorityRows: PriorityMatrixRow[] = prioritySource
    .sort((a, b) => b.total - a.total)
    .map((item, idx) => ({
      rank: idx + 1,
      topic: item.topic,
      impact: item.imp,
      urgency: item.urg,
      cost: item.cost,
      risk: item.risk,
      feasibility: item.feas,
      weightedTotal: item.total,
      label: idx < 5 ? "Prioritas" : "Dipantau",
    }));

  // Section 8: Intervention Cards (only from priorityIssues that exist or top 5)
  const interventionCards: InterventionCardModel[] = input.priorityIssues
    .slice(0, 5)
    .map((pi, idx) => ({
      code: `INT-${idx + 1}`,
      problemStatement: sanitizePiiFromText(pi.problem_statement, piiDir) || BELUM_TERSEDIA,
      evidence: pi.evidence?.trim() ? sanitizePiiFromText(pi.evidence, piiDir) : BELUM_TERSEDIA,
      rootCause: pi.root_cause?.trim() ? sanitizePiiFromText(pi.root_cause, piiDir) : BELUM_DIGALI,
      intervention: pi.intervention_plan?.trim()
        ? sanitizePiiFromText(pi.intervention_plan, piiDir)
        : BELUM_DITETAPKAN,
      golongan: pi.golongan?.trim() ? `Golongan ${pi.golongan.trim()}` : BELUM_DITETAPKAN,
      pic: pi.pic?.trim() || BELUM_DITETAPKAN,
      startDate: formatDateId(pi.start_date),
      endDate: formatDateId(pi.end_date),
      dependencies: pi.dependencies?.trim() || BELUM_DITETAPKAN,
      estimatedBudgetDisplay:
        pi.estimated_cost !== null && pi.estimated_cost !== undefined
          ? formatRupiahId(Number(pi.estimated_cost))
          : BELUM_DITETAPKAN,
      estimatedBudgetNumeric:
        pi.estimated_cost !== null && pi.estimated_cost !== undefined
          ? Number(pi.estimated_cost)
          : null,
      output: pi.output_target?.trim() || BELUM_DITETAPKAN,
      outcomeIndicator: pi.outcome_indicator?.trim() || BELUM_DITETAPKAN,
      evalMethod: pi.eval_method?.trim() || BELUM_DITETAPKAN,
      renstraRef: pi.renstra_ref?.trim() || BELUM_DITETAPKAN,
    }));

  // Section 9: Two-Track Action Plan
  const buildActionItem = (
    pi: RawPriorityIssueInput,
    track: "PRA_P2" | "RAPB_RENSTRA"
  ): ActionPlanItemModel => {
    const startDisplay = formatDateId(pi.start_date);
    const endDisplay = formatDateId(pi.end_date);
    const picDisplay = pi.pic?.trim() || BELUM_DITETAPKAN;
    const golDisplay = pi.golongan?.trim() ? `Golongan ${pi.golongan.trim()}` : BELUM_DITETAPKAN;
    const budgetDisplay =
      pi.estimated_cost !== null && pi.estimated_cost !== undefined
        ? formatRupiahId(Number(pi.estimated_cost))
        : BELUM_DITETAPKAN;
    const indicatorDisplay =
      track === "RAPB_RENSTRA"
        ? pi.output_target?.trim() || "Baseline tahun berikutnya (tanpa target kenaikan)"
        : pi.outcome_indicator?.trim() || BELUM_DITETAPKAN;

    let measurableInRound2 = BELUM_DITETAPKAN;
    if (round2DateIso && pi.end_date && !isUnsetParam(pi.end_date)) {
      const endMs = new Date(pi.end_date).getTime();
      const r2Ms = new Date(round2DateIso).getTime();
      if (!Number.isNaN(endMs) && !Number.isNaN(r2Ms)) {
        measurableInRound2 = endMs <= r2Ms ? "Ya" : "Tidak (selesai setelah Putaran 2)";
      }
    }

    const missingFields: string[] = [];
    if (picDisplay === BELUM_DITETAPKAN) missingFields.push("PIC");
    if (startDisplay === BELUM_DITETAPKAN) missingFields.push("Tanggal Mulai");
    if (endDisplay === BELUM_DITETAPKAN) missingFields.push("Tanggal Selesai");
    if (golDisplay === BELUM_DITETAPKAN) missingFields.push("Golongan");

    return {
      program: sanitizePiiFromText(pi.intervention_plan || pi.problem_statement, piiDir),
      golongan: golDisplay,
      pic: picDisplay,
      startDate: startDisplay,
      endDate: endDisplay,
      fiscalQuarter: parseFiscalQuarter(pi.end_date || pi.start_date),
      measurableInRound2,
      budgetDisplay,
      indicator: indicatorDisplay,
      track,
      missingFields,
    };
  };

  const track1PreP2: ActionPlanItemModel[] = [];
  const track2RapbRenstra: ActionPlanItemModel[] = [];
  for (const pi of input.priorityIssues) {
    const tr = pi.action_track === "RAPB_RENSTRA" ? "RAPB_RENSTRA" : "PRA_P2";
    const item = buildActionItem(pi, tr);
    if (tr === "PRA_P2") track1PreP2.push(item);
    else track2RapbRenstra.push(item);
  }

  // Count missing required fields across parameters + action plan + interventions
  let totalRequiredCount = 3; // minResponseRate, round2Date, definitionApproval/themeApproval
  let missingRequiredCount = 0;
  if (minRespRate === null) missingRequiredCount += 1;
  if (!round2DateIso) missingRequiredCount += 1;
  if (defApproval === BELUM_DITETAPKAN || themeApproval === BELUM_DITETAPKAN) {
    missingRequiredCount += 1;
  }
  for (const item of [...track1PreP2, ...track2RapbRenstra]) {
    totalRequiredCount += 4;
    missingRequiredCount += item.missingFields.length;
  }

  // Section 3: FGD coverage & auto-limitations
  const representedLevels = Array.from(
    new Set(input.sessions.map((sess) => sess.group_name))
  );
  const representedGroupKeys = new Set(
    input.sessions.map((sess) => extractNormalizedGroupKey(sess.group_name, sess.group_code))
  );
  const unrepresentedLevels = input.plannedGroupNames.filter(
    (name) =>
      !representedLevels.includes(name) &&
      !representedGroupKeys.has(extractNormalizedGroupKey(name))
  );
  const sessionsWithoutTranscriptCount = input.sessions.filter(
    (sess) => !sess.has_transcript
  ).length;
  const missingItemCount = input.surveyMetadata?.missing_item_count ?? null;
  const duplicateCount = input.surveyMetadata?.duplicate_count ?? null;

  const limitations: string[] = [];
  if (fgdIsSimulation) {
    limitations.push(
      "Data FGD masih berstatus SIMULASI / uji sistem sehingga tidak dapat dijadikan dasar keputusan final."
    );
  }
  if (isIndicative) {
    limitations.push(
      `Status capaian survei berlabel INDIKATIF karena ambang minimum response rate (${minRespRate !== null ? `${minRespRate}%` : BELUM_DITETAPKAN}) belum terpenuhi atau belum ditetapkan.`
    );
  }
  if (missingItemCount !== null && missingItemCount > 0) {
    limitations.push(
      `Terdapat ${formatNumberId(missingItemCount, 0)} responden tanpa data butir Q1–Q25 lengkap sehingga memengaruhi analisis per dimensi.`
    );
  }
  if (hasSuppressedGroups) {
    limitations.push(GENERIC_SUPPRESSION_MESSAGE);
  }
  if (sessionsWithoutTranscriptCount > 0) {
    limitations.push(
      `Terdapat ${sessionsWithoutTranscriptCount} sesi FGD yang belum memiliki transkrip terunggah.`
    );
  }
  if (unrepresentedLevels.length > 0) {
    limitations.push(
      `Kelompok jabatan yang belum terwakili di FGD: ${unrepresentedLevels.join(", ")}.`
    );
  }

  // Executive Summary Cards & Key Findings
  const cards: MetricCardModel[] = [
    {
      id: "official_satisfied",
      label: "% Puas Resmi (CSI >= 80%)",
      valueDisplay: formatPctId(officialSatisfiedPct, totalRespondentsN || officialN),
      numericValue: officialSatisfiedPct,
      n: totalRespondentsN || officialN,
      badge: isIndicative ? "INDIKATIF" : "SURVEI NYATA",
      subtext: `Target KPI Yayasan: >= ${targetPct}%`,
      trace: {
        sourceTable: "survey_aggregate_results",
        snapshotDate: snapshotDateDisplay,
        formula: "Jumlah responden dengan CSI >= 80 / N responden survei x 100%",
        n: totalRespondentsN || officialN,
      },
    },
    {
      id: "lower_bound",
      label: "Batas Bawah (Terhadap Populasi Aktif)",
      valueDisplay: formatPctId(lowerBoundPct, activePop),
      numericValue: lowerBoundPct,
      n: activePop,
      badge: null,
      subtext:
        satisfiedOfficialCount !== null && activePop
          ? `${formatNumberId(satisfiedOfficialCount, 0)} responden puas dari ${formatNumberId(activePop, 0)} pegawai aktif`
          : BELUM_TERSEDIA,
      trace: {
        sourceTable: "survey_aggregate_results + employees",
        snapshotDate: snapshotDateDisplay,
        formula: "Responden CSI >= 80 / Total pegawai aktif x 100%",
        n: activePop,
      },
    },
    {
      id: "valid_response_rate",
      label: "Response Rate Valid (25 Butir Lengkap)",
      valueDisplay: formatPctId(validResponseRatePct, validResponseBasis),
      numericValue: validResponseRatePct,
      n: validResponseBasis,
      badge: isIndicative ? "INDIKATIF" : "MEMENUHI",
      subtext: `Ambang minimum: ${minRespRate !== null ? `${formatNumberId(minRespRate, 1)}%` : BELUM_DITETAPKAN}`,
      trace: {
        sourceTable: "survey_import_metadata + employees",
        snapshotDate: snapshotDateDisplay,
        formula: "Responden 25 butir lengkap / Total pegawai aktif x 100%",
        n: validResponseBasis,
      },
    },
    {
      id: "gap_to_target",
      label: `Jarak ke Target ${targetPct}%`,
      valueDisplay:
        gapToTargetPts !== null
          ? `${gapToTargetPts > 0 ? "+" : ""}${formatNumberId(gapToTargetPts, 1)} poin`
          : BELUM_TERSEDIA,
      numericValue: gapToTargetPts,
      n: totalRespondentsN || officialN,
      badge: gapToTargetPts !== null && gapToTargetPts < 0 ? "DI BAWAH TARGET" : null,
      subtext: "Selisih poin persentase terhadap target KPI SDM-CUS-002",
      trace: {
        sourceTable: "survey_aggregate_results",
        snapshotDate: snapshotDateDisplay,
        formula: `% Puas Resmi - ${targetPct}%`,
        n: totalRespondentsN || officialN,
      },
    },
  ];

  const lowestDim = [...dimensions]
    .filter((d) => !d.suppressed && d.satisfiedPct !== null)
    .sort((a, b) => (a.satisfiedPct ?? 100) - (b.satisfiedPct ?? 100))[0];

  const keyFindings: Array<{ badge: EpistemicBadge; text: string }> = [
    {
      badge: "Fakta",
      text: `Pada snapshot ${snapshotDateDisplay}, capaian kepuasan resmi tercatat ${formatPctId(
        officialSatisfiedPct,
        totalRespondentsN || officialN
      )} dengan batas bawah ${formatPctId(lowerBoundPct, activePop)} terhadap total pegawai aktif.`,
    },
    {
      badge: "Fakta",
      text: lowestDim
        ? `Dimensi dengan capaian terendah adalah ${lowestDim.dimension} sebesar ${formatPctId(
            lowestDim.satisfiedPct,
            lowestDim.n
          )} (rata-rata skor ${formatNumberId(lowestDim.avgScoreScale5, 2)} dari 5,00).`
        : `Data rincian dimensi survei berstatus ${BELUM_TERSEDIA}.`,
    },
    {
      badge: fgdIsSimulation ? "Hipotesis" : "Interpretasi",
      text:
        themeCards.length > 0
          ? `Dari ${totalSessionsExecuted} sesi FGD (${fgdIsSimulation ? "SIMULASI" : "NYATA"}), tema yang paling menonjol adalah ${themeCards
              .slice(0, 3)
              .map((c) => c.themeName)
              .join(", ")}.`
          : `Belum ada tema FGD yang terdata untuk disandingkan dengan hasil survei.`,
    },
  ];

  const sectionBadges: Record<number, DataStatusBadge> = {
    1: hasSimulationData ? "DRAF" : "SURVEI NYATA",
    2: "DRAF",
    3: totalRespondentsN > 0 ? "SURVEI NYATA" : "BELUM TERSEDIA",
    4: totalRespondentsN > 0 ? "SURVEI NYATA" : "BELUM TERSEDIA",
    5: fgdIsSimulation ? "FGD SIMULASI" : themeCards.length > 0 ? "SURVEI NYATA" : "BELUM TERSEDIA",
    6: hasSimulationData ? "FGD SIMULASI" : "SURVEI NYATA",
    7: hasSimulationData ? "DRAF" : "SURVEI NYATA",
    8: interventionCards.length > 0 ? "DRAF" : "BELUM TERSEDIA",
    9: track1PreP2.length + track2RapbRenstra.length > 0 ? "DRAF" : "BELUM TERSEDIA",
    10: hasSimulationData ? "DRAF" : "SURVEI NYATA",
  };

  const fgdReport = buildFgdReportSection({
    input,
    finalStatus,
    singleAdminApproved: Boolean(input.singleAdminApproved),
    piiDirectory: input.piiDirectory || [],
    officialN,
    officialSatisfiedPct,
    snapshotDisplay: snapshotDateDisplay,
    dimensionsTable: dimensions,
    plannedTotal: input.plannedSessionsTotal || input.sessions.length,
    totalParticipants: input.sessions.reduce((acc, sess) => acc + Number(sess.participant_count || 0), 0),
    autoLimitations: limitations,
  });

  const modelWithoutHash = {
    meta: {
      title: "Laporan Kebijakan HC/OD & Hasil Kepuasan Pegawai",
      kpiCode: "SDM-CUS-002",
      cycle: "Jul 2026–Jun 2027",
      version: s.report_version || "v1.0",
      snapshotDate: snapshotDateDisplay,
      snapshotDateIso: snapshotIso,
      generatedDate: generatedDateDisplay,
      status: finalStatus,
      statusBlockedReason,
      author: "Bidang SDM / HC Yayasan Dar el-Iman",
      reviewer: "Kepala Bidang SDM",
      hasSimulationData,
      isTestBranch: Boolean(input.isTestBranch),
      dataOriginLabel: hasSimulationData
        ? "SIMULASI"
        : input.isTestBranch
        ? "UJI (DATA SINTETIS TERISOLASI)"
        : "NYATA",
      watermarkText: hasSimulationData
        ? WATERMARK_SIMULASI
        : input.isTestBranch
        ? "UJI SINTETIS - CABANG TERISOLASI"
        : statusBlockedReason
        ? "DRAF - BELUM LOLOS GERBANG TINJAUAN"
        : null,
      shortHash8: "",
      missingRequiredCount,
      totalRequiredCount,
      nSourceLabel,
      nMismatchWarning,
      singleAdminApproved: Boolean(input.singleAdminApproved),
      approvalNote:
        finalStatus === "Final" && input.singleAdminApproved
          ? "disetujui tanpa pemeriksa kedua"
          : null,
      sectionBadges,
    },
    parameters: {
      satisfactionDefinition:
        "CSI individu >= 80% (skala 1–5; CSI = rata-rata Q1–Q25 / 5 x 100; implementasi: jumlah skor Q1–Q25 >= 100, tanpa pembulatan)",
      satisfactionThresholdPct: targetPct,
      minResponseRatePct: minRespRate,
      minResponseRateDisplay:
        minRespRate !== null ? `${formatNumberId(minRespRate, 1)}%` : BELUM_DITETAPKAN,
      minNPerCell: minN,
      fiscalYearDefinition: "Juli–Juni (Q1=Jul–Sep, Q2=Okt–Des, Q3=Jan–Mar, Q4=Apr–Jun)",
      round2Date: round2DateDisplay,
      round2DateIso,
      reviewer: "Kepala Bidang SDM",
      definitionApproval: defApproval,
      themeMappingApproval: themeApproval,
    },
    toc: [
      { sectionNumber: 1, title: "Ringkasan Eksekutif" },
      { sectionNumber: 2, title: "Tujuan dan Ruang Lingkup" },
      { sectionNumber: 3, title: "Metodologi dan Kualitas Data" },
      { sectionNumber: 4, title: "Hasil Survei" },
      { sectionNumber: 5, title: "Temuan FGD per Tema" },
      { sectionNumber: 6, title: "Triangulasi: Penyandingan Hasil Survei dan Temuan FGD" },
      { sectionNumber: 7, title: "Prioritas Intervensi (Matriks 5 Kriteria)" },
      { sectionNumber: 8, title: "Kartu Intervensi" },
      { sectionNumber: 9, title: "Rencana Aksi Dua Jalur" },
      { sectionNumber: 10, title: "Risiko, Keterbatasan, Kesimpulan, dan Lampiran" },
    ],
    section1: {
      cards,
      isIndicative,
      keyFindings,
      decisionsRequested: input.decisionRequests || [],
    },
    section2: {
      answeredQuestions: [
        "Tingkat kepuasan pegawai Yayasan secara keseluruhan dan per dimensi berdasarkan survei Putaran 1.",
        "Sebaran indeks CSI responden dan perbandingan terhadap target KPI SDM-CUS-002 (80%).",
        "Pemetaan aspirasi tematik FGD per kelompok jabatan serta penyandingannya dengan data survei.",
        "Prioritas intervensi dan rencana aksi dua jalur (sebelum Putaran 2 dan RAPB/Renstra tahun berikutnya).",
      ],
      unansweredQuestions: [
        "Penilaian kinerja individu pegawai (survei bersifat anonim dan agregat).",
        "Hubungan sebab-akibat definitif pada tema yang belum berstatus DIDUKUNG_DATA.",
        "Realisasi anggaran final sebelum penetapan RAPB oleh Pengurus Yayasan.",
      ],
    },
    section3: {
      definitionFormula:
        "CSI = (rata-rata skor Q1–Q25 / 5) x 100; Pegawai puas apabila jumlah skor Q1–Q25 >= 100 (tanpa pembulatan).",
      instrumentDesc: "Kuesioner 25 butir (Q1–Q25) pada 6 dimensi kepuasan kerja, skala Likert 1–5.",
      populationN: activePop,
      snapshotDate: snapshotDateDisplay,
      totalRespondentsN,
      complete25N,
      validResponseRatePct,
      missingItemCount,
      duplicateCount,
      fgdCoverageText: `${totalSessionsExecuted} dari ${input.plannedSessionsTotal} sesi terencana`,
      representedLevels,
      unrepresentedLevels,
      sessionsWithoutTranscriptCount,
      hasSuppressedGroups,
      limitations,
    },
    section4: {
      officialSatisfiedPct,
      officialN: totalRespondentsN || officialN,
      lowerBoundPct,
      lowerBoundN: activePop,
      dimensions,
      histogram,
      exactThresholdCount: input.surveyMetadata?.exact_threshold_count ?? null,
      byLevel,
      byUnit,
      suppressedNote: hasSuppressedGroups
        ? GENERIC_SUPPRESSION_MESSAGE
        : "Seluruh kelompok memenuhi ambang minimum N >= 5.",
    },
    section5: {
      cards: themeCards,
    },
    section6: {
      rows: triangulationRows,
    },
    section7: {
      weights,
      rows: priorityRows,
    },
    section8: {
      cards: interventionCards,
    },
    section9: {
      track1PreP2,
      track2RapbRenstra,
    },
    section10: {
      risks: [
        "Risiko bias persepsi apabila response rate valid berada di bawah ambang minimum.",
        "Risiko ketidakakuratan sasaran program jika kolom PIC, tanggal, atau anggaran masih berstatus BELUM DITETAPKAN.",
      ],
      limitations,
      conclusions: [
        {
          badge: "Fakta" as EpistemicBadge,
          text: `Kepuasan resmi Putaran 1 sebesar ${formatPctId(
            officialSatisfiedPct,
            totalRespondentsN || officialN
          )} masih berjarak ${
            gapToTargetPts !== null ? `${formatNumberId(Math.abs(gapToTargetPts), 1)} poin` : BELUM_TERSEDIA
          } dari target ${targetPct}%.`,
        },
        {
          badge: "Rekomendasi" as EpistemicBadge,
          text: "Pengurus Yayasan disarankan memprioritaskan intervensi pada tema berstatus DIDUKUNG_DATA dan melengkapi parameter/PIC yang masih berstatus BELUM DITETAPKAN sebelum Putaran 2.",
        },
      ],
      appendices: {
        themeToItemMapping: themeCards.map((c) => ({
          themeName: c.themeName,
          dimension: c.dimension,
          linkedItems: c.linkedSurveyItems,
        })),
        glossary: [
          {
            term: "CSI (Customer/Employee Satisfaction Index)",
            definition: "Indeks kepuasan pegawai skala 0–100 dari rata-rata 25 butir dibagi 5 dikali 100.",
          },
          {
            term: "Batas Bawah",
            definition: "Proporsi responden puas terhadap seluruh populasi pegawai aktif.",
          },
          {
            term: "DIDUKUNG_DATA",
            definition: "Temuan FGD yang selaras dengan skor survei di bawah target pada dimensi terkait.",
          },
          {
            term: "Golongan A–D",
            definition: "A: Kebijakan Yayasan; B: SOP & Komunikasi; C: Anggaran/RAPB; D: Lintas Bidang.",
          },
        ],
        sessionList: input.sessions.map((sess) => ({
          code: sess.plan_code || `FGD-${sess.id}`,
          date: formatDateId(sess.session_date),
          status: sess.status,
          hasTranscript: sess.has_transcript,
          dataLabel: fgdIsSimulation || sess.is_simulation === 1 ? "SIMULASI" : "NYATA",
        })),
        versionHistory: [
          {
            version: s.report_version || "v1.0",
            date: generatedDateDisplay,
            status: finalStatus,
            note: hasSimulationData
              ? "Ekspor memuat data simulasi; status Final diblokir."
              : "Ekspor laporan kebijakan HC/OD.",
          },
        ],
      },
    },
    fgdReport,
  };

  const hash8 = createHash("sha256")
    .update(JSON.stringify(modelWithoutHash))
    .digest("hex")
    .slice(0, 8);
  modelWithoutHash.meta.shortHash8 = hash8;

  return modelWithoutHash;
}

const SIX_ASPECTS = [
  "Organisasi",
  "Pekerjaan",
  "Pengembangan Diri & Karir",
  "Lingkungan Kerja",
  "Benefit & Kompensasi",
  "Komitmen & Nilai",
] as const;

const ASPECT_CODE_TO_SIX_ASPECT: Record<string, string> = {
  o: "Organisasi",
  p: "Pekerjaan",
  k: "Pengembangan Diri & Karir",
  l: "Lingkungan Kerja",
  b: "Benefit & Kompensasi",
  n: "Komitmen & Nilai",
};

function matchSixAspect(rawAspect: string | null | undefined): string | null {
  const val = String(rawAspect || "").trim().toLowerCase();
  if (!val) return null;
  if (ASPECT_CODE_TO_SIX_ASPECT[val]) return ASPECT_CODE_TO_SIX_ASPECT[val];
  for (const aspect of SIX_ASPECTS) {
    if (val === aspect.toLowerCase() || val.includes(aspect.toLowerCase())) {
      return aspect;
    }
  }
  return null;
}

function suggestNearestAspect(themeCategory: string, rawAspect: string | null | undefined): string {
  const text = `${themeCategory} ${rawAspect || ""}`.toLowerCase();
  if (text.includes("beban") || text.includes("tugas") || text.includes("proyektor") || text.includes("aplikasi")) {
    return "Pekerjaan";
  }
  if (text.includes("kembang") || text.includes("pelatihan") || text.includes("karir") || text.includes("bimbing")) {
    return "Pengembangan Diri & Karir";
  }
  if (text.includes("ruang") || text.includes("fasilitas") || text.includes("sop") || text.includes("lingkungan")) {
    return "Lingkungan Kerja";
  }
  if (text.includes("gaji") || text.includes("lembur") || text.includes("kompensasi") || text.includes("tunjangan")) {
    return "Benefit & Kompensasi";
  }
  if (text.includes("budaya") || text.includes("nilai") || text.includes("komitmen")) {
    return "Komitmen & Nilai";
  }
  return "Organisasi";
}

function buildFgdReportSection(params: {
  input: ReportModelInput;
  finalStatus: ReportLifecycleStatus;
  singleAdminApproved: boolean;
  piiDirectory: RawEmployeePiiInput[];
  officialN: number | null;
  officialSatisfiedPct: number | null;
  snapshotDisplay: string;
  dimensionsTable: DimensionSurveyRow[];
  plannedTotal: number;
  totalParticipants: number;
  autoLimitations: string[];
}): FgdReportModel {
  const { input, finalStatus, singleAdminApproved, piiDirectory } = params;
  const isFinal = finalStatus === "Final";

  // Filter tema sesuai status laporan:
  // Tema DITOLAK tidak pernah masuk prioritas aktif, ranking, atau total stiker (dipertahankan di rejectedHistory).
  const rejectedHistory = input.themes
    .filter((t) => isThemeRejected(t))
    .map((t) => ({
      themeName: t.theme_category,
      aspek: t.mapped_aspect || t.csi_dimension || "belum tersedia",
      status: "DITOLAK" as const,
    }));

  const eligibleThemes = input.themes.filter((t) => {
    if (isThemeRejected(t)) return false;
    const tStatus = normalizeThemeStatus(t.theme_status);
    const mStatus = String(t.mapping_status || "USULAN").toUpperCase();
    if (isFinal) {
      return tStatus === "DISETUJUI" && mStatus !== "USULAN";
    }
    return true;
  });

  const sessionPlanMap: Record<number, string> = {};
  for (const sess of input.sessions) {
    sessionPlanMap[sess.id] = sess.plan_code || `FGD-${sess.id}`;
  }

  const votes = input.themeVotes || [];
  const ranked = computeCrossSessionThemeRanking(
    eligibleThemes.map((t) => ({
      id: t.id,
      session_id: t.session_id,
      plan_code: sessionPlanMap[t.session_id] || t.plan_code,
      theme_category: t.theme_category,
      frequency: 0,
      csi_dimension: t.csi_dimension,
      mapped_aspect: t.mapped_aspect,
      action_category: t.action_category,
      anonymized_quote:
        isQuoteExportAllowed(t) && t.anonymized_quote
          ? sanitizePiiFromText(t.anonymized_quote, piiDirectory)
          : "",
      quote_approved: isQuoteExportAllowed(t) ? 1 : 0,
      mapping_status: t.mapping_status,
    })),
    votes.map((v) => ({ ...v, tradeoff_votes: Number(v.tradeoff_votes || 0) })),
    Math.max(1, input.sessions.length),
    sessionPlanMap
  );

  const rankingV3 = computeCrossSessionThemeRankingV3({
    themes: eligibleThemes.map((t) => ({
      id: t.id,
      session_id: t.session_id,
      theme_category: t.theme_category,
      frequency: 0,
      csi_dimension: t.csi_dimension,
      mapped_aspect: t.mapped_aspect,
      action_category: t.action_category,
      anonymized_quote:
        isQuoteExportAllowed(t) && t.anonymized_quote
          ? sanitizePiiFromText(t.anonymized_quote, piiDirectory)
          : "",
      quote_approved: isQuoteExportAllowed(t) ? 1 : 0,
      theme_status: t.theme_status,
      mapping_status: t.mapping_status,
      source_type: t.source_type,
      analysis_source: t.analysis_source,
      is_superseded: 0,
    })),
    votes: votes.map((v) => ({ ...v, tradeoff_votes: Number(v.tradeoff_votes || 0) })),
    sessions: input.sessions.map((s) => ({
      id: s.id,
      status: s.status,
      is_simulation: s.is_simulation,
      job_level: s.group_name || null,
    })),
    mode: isFinal ? "OFFICIAL_RESULTS" : "WORKING_ANALYSIS",
    isRealMode: input.sessions.every((s) => Number(s.is_simulation || 0) === 0),
    sessionPlanCodeMap: sessionPlanMap,
  });

  // Build grouped detail per theme_category
  const themesByCat = new Map<string, RawThemeInput[]>();
  for (const t of eligibleThemes) {
    const key = t.theme_category.trim().toLowerCase();
    const list = themesByCat.get(key) || [];
    list.push(t);
    themesByCat.set(key, list);
  }

  const toThemeDetail = (r: (typeof ranked)[number]): FgdReportThemeDetail => {
    const rows = themesByCat.get(r.theme_category.trim().toLowerCase()) || [];
    const first = rows[0];
    const approvedQuotes: string[] = [];
    for (const row of rows) {
      if (isQuoteExportAllowed(row) && row.anonymized_quote) {
        const cleaned = limitToTwoSentences(
          sanitizePiiFromText(row.anonymized_quote, piiDirectory)
        );
        if (cleaned && !approvedQuotes.includes(cleaned) && approvedQuotes.length < 2) {
          approvedQuotes.push(cleaned);
        }
      }
    }
    const isRejected = rows.some((row) => isThemeRejected(row));
    const isDraftUnapproved =
      !isRejected &&
      rows.some((row) => normalizeThemeStatus(row.theme_status) !== "DISETUJUI");
    const isMappingUnconfirmed = rows.some(
      (row) => String(row.mapping_status || "USULAN").toUpperCase() === "USULAN"
    );
    const stickersStr = r.stickers_by_session
      .map((s) => `${s.plan_code}: ${s.status_note}`)
      .join("; ");

    return {
      themeName: r.theme_category,
      presenceLabel: r.presence_label,
      totalCards: r.total_cards,
      stickersPerSession: stickersStr || "belum tersedia",
      situasi:
        rows.map((x) => x.situasi?.trim()).find(Boolean) || "belum tersedia",
      dampak:
        rows.map((x) => x.impact_note?.trim()).find(Boolean) || "belum tersedia",
      akarMasalah:
        rows.map((x) => x.root_cause_note?.trim()).find(Boolean) || "belum tersedia",
      perbedaanPendapat:
        rows.map((x) => x.perbedaan_pendapat?.trim()).find(Boolean) ||
        "tidak ada catatan perbedaan pendapat",
      quotes: approvedQuotes,
      keyakinan:
        rows.map((x) => x.keyakinan?.trim()).find(Boolean) || "belum tersedia",
      isDraftUnapproved,
      isRejected,
      isMappingUnconfirmed,
      suggestedNearestAspect: !matchSixAspect(first?.mapped_aspect || first?.csi_dimension)
        ? suggestNearestAspect(r.theme_category, first?.mapped_aspect || first?.csi_dimension)
        : undefined,
    };
  };

  // Section 3: 6 aspek + Kelompok Bahasan Lainnya
  const aspectBuckets = new Map<string, FgdReportThemeDetail[]>();
  for (const asp of SIX_ASPECTS) aspectBuckets.set(asp, []);
  const otherTopics: FgdReportThemeDetail[] = [];

  for (const r of ranked) {
    const rows = themesByCat.get(r.theme_category.trim().toLowerCase()) || [];
    const rawAspect = rows[0]?.mapped_aspect || rows[0]?.csi_dimension || r.csi_dimensions[0];
    const matched = matchSixAspect(rawAspect);
    const detail = toThemeDetail(r);
    if (matched) {
      const arr = aspectBuckets.get(matched)!;
      if (arr.length < 5) arr.push(detail);
    } else {
      otherTopics.push(detail);
    }
  }

  const aspectRows = SIX_ASPECTS.map((aspectName) => {
    const dim = params.dimensionsTable.find((d) => {
      const dl = d.dimension.toLowerCase();
      const al = aspectName.toLowerCase();
      return dl === al || dl.includes(al) || al.includes(dl);
    });
    return {
      aspek: aspectName,
      nDisplay: dim && !dim.suppressed ? formatNumberId(dim.n, 0) : "belum tersedia",
      satisfiedPctDisplay:
        dim && !dim.suppressed && dim.satisfiedPct !== null ? formatPctId(dim.satisfiedPct) : "belum tersedia",
      avgScoreDisplay:
        dim && !dim.suppressed && dim.avgScoreScale5 !== null ? formatNumberId(dim.avgScoreScale5, 2) : "belum tersedia",
    };
  });

  // Section 4: Matriks Tema x Sesi
  const sessionCodes = input.sessions.map((s) => s.plan_code || `FGD-${s.id}`);
  const matrixRows = ranked.map((r) => ({
    themeName: r.theme_category,
    cells: input.sessions.map((sess) => {
      const code = sess.plan_code || `FGD-${sess.id}`;
      const st = r.stickers_by_session.find((x) => x.session_id === sess.id);
      return {
        sessionCode: code,
        present: Boolean(st),
        stickerDisplay: st ? st.status_note : "-",
      };
    }),
  }));

  // Section 5: Hubungan dengan Survei (hanya status_triangulasi manusia)
  const aligned: Array<{ themeName: string; aspek: string; bukti: string }> = [];
  const notAligned: Array<{ themeName: string; aspek: string; bukti: string }> = [];
  const untestable: Array<{ themeName: string; aspek: string; bukti: string }> = [];
  let unassessedCount = 0;

  const { minCellN: effectiveMinN } = resolveMinCellN(input.settings?.min_respondent_threshold);
  const isPlaceholderEvidence = (s: string) =>
    /^(?:belum\s+tersedia|belum\s+ditetapkan|-|n\/a|null|undefined)$/i.test(s.trim());

  for (const t of eligibleThemes) {
    const st = normalizeTriangulationStatus(t.status_triangulasi);
    const aspek = t.mapped_aspect || t.csi_dimension || "belum tersedia";
    const rawBukti = t.bukti_triangulasi?.trim() || "";
    let bukti = isPlaceholderEvidence(rawBukti) ? "" : rawBukti;
    if (!bukti && st === "DIDUKUNG_DATA") {
      const matchedAspectName = matchSixAspect(aspek);
      const dim = matchedAspectName
        ? params.dimensionsTable.find((d) => {
            const dl = d.dimension.toLowerCase();
            const al = matchedAspectName.toLowerCase();
            return dl === al || dl.includes(al) || al.includes(dl);
          })
        : undefined;
      if (dim && !dim.suppressed && dim.n >= effectiveMinN && dim.avgScoreScale5 !== null) {
        bukti = `${dim.dimension}: N=${formatNumberId(dim.n, 0)}, skor=${formatNumberId(dim.avgScoreScale5, 2)}/5${
          dim.satisfiedPct !== null ? `, puas=${formatPctId(dim.satisfiedPct)}` : ""
        } (agregat Yayasan; pembanding tersedia, tidak membatalkan konteks unit/level).`;
      }
    }
    if (st === "DIDUKUNG_DATA") {
      if (bukti) {
        aligned.push({ themeName: t.theme_category, aspek, bukti });
      } else {
        untestable.push({
          themeName: t.theme_category,
          aspek,
          bukti: "Pembanding belum dapat dinilai (agregat atau bukti survei belum tersedia).",
        });
      }
    } else if (st === "BELUM_DIDUKUNG") {
      notAligned.push({ themeName: t.theme_category, aspek, bukti: bukti || "belum tersedia" });
    } else if (st === "BELUM_DAPAT_DIUJI") {
      untestable.push({ themeName: t.theme_category, aspek, bukti: bukti || "belum tersedia" });
    } else {
      unassessedCount += 1;
    }
  }

  // Section 6: Observasi Tim SDM
  const obsList = input.teamObservationsSummary || [];
  const obsAvailable = obsList.some((o) => o.has_notes);
  const obsLimitations = obsAvailable
    ? []
    : ["Catatan proses & observasi tim SDM belum tersedia untuk sesi FGD."];

  // Section 7: Saran Tindak Lanjut & Keputusan
  const rawRecs = input.fgdRecommendations || [];
  const eligibleRecs = rawRecs.filter((r) =>
    isFinal ? String(r.status).toUpperCase() === "DISETUJUI" : true
  );
  const recommendations = eligibleRecs
    .filter((r) => String(r.jenis).toUpperCase() !== "KEPUTUSAN")
    .map((r) => ({
      aspek: r.aspek || "Umum",
      isi: r.isi,
      golongan: r.golongan || "belum tersedia",
      tipe: r.tipe || "belum tersedia",
      bidangTerlibat: r.bidang_terlibat || "belum tersedia",
      indikatorAwal: r.indikator_awal || "belum tersedia",
      isDraftUnapproved: String(r.status).toUpperCase() !== "DISETUJUI",
    }));
  const decisions = eligibleRecs
    .filter((r) => String(r.jenis).toUpperCase() === "KEPUTUSAN")
    .map((r) => ({
      isi: r.isi,
      opsiDanRisiko: r.opsi_dan_risiko || "belum tersedia",
      batasWaktu: r.batas_waktu || "belum tersedia",
      isDraftUnapproved: String(r.status).toUpperCase() !== "DISETUJUI",
    }));

  const surveyRefSetting =
    input.settings.report_survey_ref && !isUnsetParam(input.settings.report_survey_ref)
      ? input.settings.report_survey_ref.trim()
      : params.officialSatisfiedPct !== null && params.officialN !== null
      ? `Survei Putaran 1 (${params.snapshotDisplay}): ${formatPctId(params.officialSatisfiedPct)} pegawai puas (CSI >= 80%, N = ${formatNumberId(params.officialN, 0)})`
      : "belum tersedia";

  const sessionDataSources = input.sessions.map((sess) => {
    const sources: string[] = [];
    if (sess.has_transcript) sources.push("Transkrip");
    if (sess.has_notulen) sources.push("Notulen manual");
    if (sess.has_observation) sources.push("Observasi tim");
    return {
      code: sess.plan_code || `FGD-${sess.id}`,
      level: sess.group_name,
      participantCount: sess.participant_count,
      sourcesLabel: sources.length > 0 ? sources.join(", ") : "belum tersedia",
    };
  });

  const additionalDataNeeded: string[] = [];
  if (surveyRefSetting === "belum ditetapkan") {
    additionalDataNeeded.push("Rujukan angka resmi survei (setting report_survey_ref) belum ditetapkan.");
  }
  if (ranked.some((r) => !r.has_all_stickers)) {
    additionalDataNeeded.push("Kelengkapan data stiker Format D2 pada seluruh sesi FGD.");
  }
  if (unassessedCount > 0) {
    additionalDataNeeded.push(`Penilaian triangulasi manusia untuk ${unassessedCount} tema.`);
  }

  return {
    title: "Laporan Hasil FGD Kepuasan Kerja - Pendalaman Survei Putaran 1",
    rankingV3,
    d2Sessions: input.d2Sessions ?? [],
    rejectedHistory: !isFinal ? rejectedHistory : [],
    section1Summary: {
      sessionCoverageText: `${input.sessions.length} dari ${Math.max(params.plannedTotal, input.sessions.length)} sesi terencana`,
      totalParticipants: params.totalParticipants,
      topFindings: ranked.slice(0, 5).map((r) => {
        const d = toThemeDetail(r);
        return {
          themeName: d.themeName,
          presenceLabel: d.presenceLabel,
          confidence: d.keyakinan,
          summaryText: d.situasi !== "belum tersedia" ? d.situasi : d.dampak,
          isDraftUnapproved: d.isDraftUnapproved,
        };
      }),
      decisionsRequested: decisions,
    },
    section2BasisMethod: {
      surveyRefSetting,
      surveySource: input.surveyMetadata?.source_label || "survey_aggregate_results",
      snapshotDate: params.snapshotDisplay,
      nDisplay: params.officialN !== null ? formatNumberId(params.officialN, 0) : "belum tersedia",
      csiFormula: "CSI = (rata-rata skor Q1–Q25 / 5) x 100",
      satisfiedDef: "Proporsi responden dengan jumlah skor Q1–Q25 >= 100 (CSI >= 80%)",
      aspectRows,
      fgdMethodDesc:
        "Diskusi kelompok terarah (FGD) per kelompok level jabatan menggunakan kartu hijau/kuning/biru dan pemungutan suara stiker (Format D2 IK).",
      sessionDataSources,
      methodLimitations: [...params.autoLimitations, ...obsLimitations],
    },
    section3ByAspect: {
      aspects: aspectRows.map((ar) => ({
        aspectName: ar.aspek,
        surveyNDisplay: ar.nDisplay,
        surveySatisfiedPctDisplay: ar.satisfiedPctDisplay,
        surveyAvgScoreDisplay: ar.avgScoreDisplay,
        themes: aspectBuckets.get(ar.aspek) || [],
      })),
      otherTopics,
    },
    section4CrossGroupMatrix: {
      sessionCodes,
      rows: matrixRows,
    },
    section5SurveyRelation: {
      aligned,
      notAligned,
      untestable,
      unassessedCount,
    },
    section6SdmObservations: {
      available: obsAvailable,
      rows: obsList.map((o) => ({
        sessionCode: o.plan_code,
        consensusLevel: o.consensus_level || "belum tersedia",
        noteStatus: o.has_notes ? "Tersedia (ringkasan proses)" : "Tidak tersedia",
      })),
    },
    section7FollowUp: {
      recommendations,
      decisions,
      additionalDataNeeded,
      handoverNote:
        "Dokumen ini merupakan hasil FGD pendalaman Survei Putaran 1 dan diserahterimakan sebagai masukan penyusunan dokumen rencana intervensi (Intervention Plan).",
    },
    section8LimitationsAppendices: {
      limitations: [...params.autoLimitations, ...obsLimitations],
      themeToItemMapping: eligibleThemes.map((t) => {
        const catLow = t.theme_category.toLowerCase();
        const fallbackItems = catLow.includes("beban")
          ? "Q5-Q10 (usulan)"
          : catLow.includes("kompensasi")
          ? "Q20-Q22 (usulan)"
          : catLow.includes("fasilitas")
          ? "Q8, Q19 (usulan)"
          : catLow.includes("pengembangan")
          ? "Q11-Q15 (usulan)"
          : catLow.includes("budaya") || catLow.includes("komitmen")
          ? "Q23-Q25 (usulan)"
          : "belum tersedia";
        return {
          themeName: t.theme_category,
          aspek: t.mapped_aspect || t.csi_dimension || "belum tersedia",
          linkedItems: t.mapped_items || t.linked_survey_items || fallbackItems,
          mappingStatus: String(t.mapping_status || "USULAN"),
        };
      }),
      sessionList: sessionDataSources,
      glossary: [
        { term: "CSI", definition: "Customer/Employee Satisfaction Index skala 0–100." },
        { term: "Format D2", definition: "Rekapitulasi kartu hijau/kuning/biru dan stiker per sesi FGD." },
        { term: "DIDUKUNG_DATA", definition: "Temuan FGD dinilai sejalan dengan data survei oleh peninjau manusia." },
      ],
      reviewTrail: {
        approvers:
          input.reviewTrail && input.reviewTrail.approvers.length > 0
            ? input.reviewTrail.approvers.join(", ")
            : "belum tersedia",
        lastApprovedAt: input.reviewTrail?.lastApprovedAt || "belum tersedia",
        aiFieldsModified: input.reviewTrail?.aiFieldsModified || 0,
        aiFieldsRejected: input.reviewTrail?.aiFieldsRejected || 0,
        singleAdminNote:
          finalStatus === "Final" && singleAdminApproved
            ? "disetujui tanpa pemeriksa kedua"
            : null,
      },
    },
  };
}
