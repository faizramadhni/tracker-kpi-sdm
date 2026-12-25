/**
 * Input & Output Contracts for Native System 2 (Tahap A - Bagian 5).
 * Prepared cleanly before implementing Native System 2 logic in Tahap B/5C.
 */

import type { AspectCode } from "./fgd-ai-v2-types";
import type { NativeSystem1Result } from "./fgd-native-system1";
import type { RankingV3Result, StickerRecordStatus } from "./fgd-ranking";
import type { SurveyItemAggregate } from "./kpi-calculation";

export interface NativeSystem2CsiAspectAggregate {
  dimension: string;
  respondentCount: number;
  avgCsiPct: number | null;
  satisfiedPct: number | null;
}

export interface NativeSystem2CardInput {
  themeCategory: string;
  cardsGreen: number;
  cardsYellow: number;
  cardsBlue: number;
}

export interface NativeSystem2StickerInput {
  themeCategory: string;
  stickers: number;
  stickerRecordStatus: StickerRecordStatus;
}

export interface NativeSystem2Input {
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  nativeRunId?: number;
  nativeRunVersion?: number;
  anonymizedSegments: Array<{ seq: number; text: string }>;
  nativeSystem1Result: NativeSystem1Result;
  unclassifiedSegments: Array<{ seq: number; text: string }>;
  fgdCards: NativeSystem2CardInput[];
  stickerVotes: NativeSystem2StickerInput[];
  csiAggregates: {
    round: "P1" | "P2";
    periodKey?: string;
    periodLabel: string;
    scopeType?: "YAYASAN" | "UNIT";
    unitId?: number | null;
    unitName?: string | null;
    minCellN?: number;
    totalRespondents: number;
    aspects: NativeSystem2CsiAspectAggregate[];
    itemsQ1ToQ25: SurveyItemAggregate[];
  } | null;
  crossSessionFindings: RankingV3Result | null;
}

export type NativeS2VerificationStatus =
  | "TERVERIFIKASI"
  | "TERBANTAH"
  | "PARSIAL"
  | "PERLU_DATA_TAMBAHAN";

export type NativeS2TriangulationStatus =
  | "DIDUKUNG_DATA"
  | "TIDAK_DIDUKUNG"
  | "BELUM_DAPAT_DINILAI";

export interface NativeSystem2EvidenceRef {
  segmentSeq: number;
  sourceQuote: string;
  exactSubstringVerified: boolean;
}

export interface NativeSystem2VerificationItem {
  verificationId: string;
  canonicalTopicId: string;
  aspectCode: AspectCode;
  themeName: string;
  isSdmAuthority: boolean;
  verificationStatus: NativeS2VerificationStatus;
  supportingEvidence: NativeSystem2EvidenceRef[];
  contradictingEvidence: NativeSystem2EvidenceRef[];
  contextualEvidence: NativeSystem2EvidenceRef[];
  rcaCandidates: Array<{
    symptom: string;
    possibleFactor: string;
    evidenceBacked: boolean;
    isHypothesis: boolean;
  }>;
  triangulationStatus: NativeS2TriangulationStatus;
  triangulationNotes: string;
  linkedSurveyItems: string[];
  humanReviewStatus: "DRAF";
}

export interface NativeSystem2Output {
  analysisMethod: "NATIVE_RULE_BASED_SYSTEM_2";
  engineVersion: string;
  findingStatus: "DRAF";
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  verifications: NativeSystem2VerificationItem[];
  missedSegmentsReviewed: Array<{
    segmentSeq: number;
    reason: string;
    candidateAspect: AspectCode | null;
  }>;
  limitations: string[];
}
