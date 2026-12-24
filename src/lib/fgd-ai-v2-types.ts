/**
 * Type definitions and methodological constants for FGD Two-Layer AI Analysis (Phase 1).
 */

export type AspectCode = "O" | "P" | "K" | "L" | "B" | "N" | "X";

export const ASPECT_LABELS: Record<AspectCode, string> = {
  O: "Organization",
  P: "Work",
  K: "Personal Development & Career",
  L: "Work Environment",
  B: "Benefits & Compensation",
  N: "Commitment & Values",
  X: "Other / di luar enam aspek",
};

export type AnalysisRunStatus =
  | "PENDING"
  | "RUNNING"
  | "PAUSED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type AnalysisStage = "INIT" | "SYSTEM_1" | "SYSTEM_2" | "DONE";

export type CheckpointStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

export type VerificationStatus =
  | "TERVERIFIKASI"
  | "TERBANTAH"
  | "PARSIAL"
  | "PERLU_DATA_TAMBAHAN";

export type EvidenceStrength = "KUAT" | "SEDANG" | "LEMAH";
export type AnalyticalConfidence = "TINGGI" | "SEDANG" | "RENDAH";
export type HumanReviewStatus = "DRAF" | "DISETUJUI" | "DIKOREKSI" | "DITOLAK";

export interface TranscriptSegmentInput {
  seq: number;
  text: string;
}

export interface TranscriptChunk {
  chunkIndex: number;
  segmentStart: number;
  segmentEnd: number;
  idempotencyKey: string;
  segments: TranscriptSegmentInput[];
  combinedText: string;
}

export interface TokenUsageSummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  callsCount: number;
}

export interface AnalysisRunRecord {
  id: number;
  run_uuid: string;
  session_id: number;
  transcript_id: number;
  version_number: number;
  is_active: number;
  is_draft: number;
  method_version: string;
  provider: string;
  model: string;
  status: AnalysisRunStatus;
  current_stage: AnalysisStage;
  progress_current: number;
  progress_total: number;
  worker_lock_id: string | null;
  locked_at: string | null;
  last_heartbeat_at: string | null;
  token_usage_json: string | null;
  error_message: string | null;
  started_by: number;
  started_by_name: string;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnalysisCheckpointRecord {
  id: number;
  run_id: number;
  stage: string;
  chunk_index: number;
  segment_start: number;
  segment_end: number;
  idempotency_key: string;
  status: CheckpointStatus;
  attempt_count: number;
  error_message: string | null;
  completed_at: string | null;
}

export type AnonymizationRiskLevel = "LOW" | "REVIEW_REQUIRED" | "HIGH_BLOCK";

export interface AnonymizationSafetyCheck {
  safeToSend: boolean;
  riskLevel: AnonymizationRiskLevel;
  warnings: string[];
  hasTimestampMarkers: boolean;
}

export type DiscussionDepth = "TINGGI" | "SEDANG" | "RENDAH";

export interface System1EvidenceQuote {
  segmentSeq: number;
  quoteText: string;
}

export interface System1CandidateFinding {
  themeTitle: string;
  subtheme: string | null;
  dimensionCode: AspectCode;
  secondaryDimension: AspectCode | null;
  isSdmAuthority: boolean;
  issueDescription: string;
  employeeExperience: string;
  expressedExpectation: string;
  proposedImprovement: string | null;
  preliminaryHypothesis: string;
  evidenceQuotes: System1EvidenceQuote[];
  contradictingQuotes: System1EvidenceQuote[];
  sourceSegmentRefs: number[];
  evidenceStrength: EvidenceStrength;
  analyticalConfidence: AnalyticalConfidence;
  uncertaintyNotes: string | null;
  discussionDepth: DiscussionDepth;
  findingStatus: "DRAF";
}

export interface ReconciledSystem1Finding extends System1CandidateFinding {
  findingId: string;
  runId: number;
  sessionId: number;
  chunkIndices: number[];
  mentionSegmentCount: number;
  discussionDepthScore: number;
  prominenceScore: number;
  isAiPriority: boolean;
  aiPriorityRank: number | null;
  aiPriorityRationale: string | null;
}

export type TriangulationStatus =
  | "MENGUATKAN"
  | "TIDAK_KONSISTEN"
  | "NETRAL"
  | "BELUM_DAPAT_DINILAI";

export type System2OriginLayer = "SYSTEM_1" | "SYSTEM_2_NEW";

export type RecommendationHorizon =
  | "QUICK_WIN"
  | "PROSES_KEBIJAKAN"
  | "JANGKA_MENENGAH"
  | "STRATEGIS";

export type System2StageName =
  | "SOURCE_COVERAGE"
  | "HYPOTHESIS_VERIFICATION"
  | "CONTRADICTING_EVIDENCE"
  | "ROOT_CAUSE_ANALYSIS"
  | "CROSS_DIMENSION_ANALYSIS"
  | "DATA_TRIANGULATION"
  | "RECOMMENDATIONS"
  | "FINAL_RECONCILIATION";

export interface System2RcaResult {
  symptoms: string[];
  causalFactors: Array<{ factor: string; evidenceStatus: "DIDUKUNG_BUKTI" | "HIPOTESIS" }>;
  potentialRootCauses: string[];
  certaintyStatus: "TERIDENTIFIKASI" | "BELUM_DAPAT_DIPASTIKAN";
  isSdmAuthority: boolean;
  nonSdmAuthorityNote: string | null;
}

export interface System2CrossDimensionLink {
  fromAspect: AspectCode;
  toAspect: AspectCode;
  linkType: "EKSPLISIT_FGD" | "POLA_BUKTI" | "BELUM_DAPAT_DISIMPULKAN";
  explanation: string;
}

export interface System2TriangulationResult {
  status: TriangulationStatus;
  sourceLabel: string;
  periodLabel: string;
  indicatorDefinition: string;
  comparisonNotes: string;
  limitations: string;
}

export interface System2RecommendationItem {
  recommendationId: string;
  horizon: RecommendationHorizon;
  action: string;
  goal: string;
  responsibleParty: string;
  isSdmAuthority: boolean;
  priority: "TINGGI" | "SEDANG" | "RENDAH";
  urgency: "TINGGI" | "SEDANG" | "RENDAH";
  riskIfIgnored: string;
  successIndicator: string;
  additionalDataNeeded: string | null;
}

export interface System2VerificationItem {
  hypothesisId: string;
  system1FindingId: number | null;
  originLayer: System2OriginLayer;
  aspectCode: AspectCode;
  themeLabel: string;
  hypothesisText: string;
  verificationStatus: VerificationStatus;
  evidenceStrength: EvidenceStrength;
  analyticalConfidence: AnalyticalConfidence;
  supportingEvidence: System1EvidenceQuote[];
  contradictingEvidence: System1EvidenceQuote[];
  contextualEvidence: System1EvidenceQuote[];
  sourceSegmentRefs: number[];
  verificationReason: string;
  limitationNotes: string | null;
  factsVsInterpretation: string;
  rca: System2RcaResult;
  crossDimensions: System2CrossDimensionLink[];
  triangulation: System2TriangulationResult;
  recommendations: System2RecommendationItem[];
  humanReviewStatus: HumanReviewStatus;
}

export type RatificationStatus =
  | "BELUM_DISAHKAN"
  | "DISAHKAN"
  | "DITOLAK_PENGESAHAN";
