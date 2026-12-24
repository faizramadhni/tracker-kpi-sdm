/**
 * Native System 1 Orchestrator (Phase 5B).
 * Runs 100% deterministically on anonymized transcript segments without AI_API_KEY
 * or external LLM providers.
 */

import { createHash } from "node:crypto";
import { validateCandidateEvidenceAgainstSegments } from "./fgd-transcript-analyzer";
import {
  classifySegmentNative,
  type NativeClauseFinding,
  type SegmentClassificationOutcome,
} from "./fgd-native-classifier";
import { DICTIONARY_VERSION } from "./fgd-native-dictionary";
import {
  reconcileNativeFindings,
  type ReconciledNativeTheme,
} from "./fgd-native-reconciler";
import { TAXONOMY_VERSION } from "./fgd-native-taxonomy";

export interface NativeSystem1CoverageMetrics {
  totalSourceSegments: number;
  processedSegments: number;
  segmentsWithFindings: number;
  unclassifiedSegments: number;
  reviewRequiredSegments: number;
  rejectedClaimSegments: number;
  totalCandidateFindings: number;
  totalReconciledThemes: number;
  validEvidenceCount: number;
  invalidEvidenceCount: number;
}

export interface NativeSystem1Result {
  analysisMethod: "NATIVE_RULE_BASED";
  findingStatus: "DRAF";
  taxonomyVersion: string;
  dictionaryVersion: string;
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  coverage: NativeSystem1CoverageMetrics;
  reconciledThemes: ReconciledNativeTheme[];
  segmentOutcomes: SegmentClassificationOutcome[];
}

export function runNativeSystem1(params: {
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  segments: Array<{ seq: number; text: string }>;
  existingManualThemeNames?: string[];
  createdAt?: string;
}): NativeSystem1Result {
  const ordered = [...params.segments].sort((a, b) => a.seq - b.seq);
  const outcomes: SegmentClassificationOutcome[] = [];
  const validFindings: NativeClauseFinding[] = [];
  let validEvidenceCount = 0;
  let invalidEvidenceCount = 0;

  for (const seg of ordered) {
    const outcome = classifySegmentNative(seg.seq, seg.text);
    outcomes.push(outcome);

    for (const f of outcome.findings) {
      const evCheck = validateCandidateEvidenceAgainstSegments(
        f.sourceQuote,
        [f.segmentSeq],
        ordered
      );
      if (evCheck.valid) {
        validEvidenceCount += 1;
        validFindings.push(f);
      } else {
        invalidEvidenceCount += 1;
      }
    }
  }

  const reconciledThemes = reconcileNativeFindings({
    sessionId: params.sessionId,
    transcriptId: params.transcriptId,
    transcriptVersion: params.transcriptVersion,
    clauseFindings: validFindings,
    existingManualThemeNames: params.existingManualThemeNames,
    createdAt: params.createdAt,
  });

  const segmentsWithFindings = outcomes.filter((o) => o.findings.length > 0).length;
  const unclassifiedSegments = outcomes.filter((o) => o.status === "UNCLASSIFIED").length;
  const reviewRequiredSegments = outcomes.filter(
    (o) => o.status === "REVIEW_REQUIRED"
  ).length;
  const rejectedClaimSegments = outcomes.filter(
    (o) => o.status === "REJECTED_CLAIM"
  ).length;

  return {
    analysisMethod: "NATIVE_RULE_BASED",
    findingStatus: "DRAF",
    taxonomyVersion: TAXONOMY_VERSION,
    dictionaryVersion: DICTIONARY_VERSION,
    sessionId: params.sessionId,
    transcriptId: params.transcriptId,
    transcriptVersion: params.transcriptVersion,
    coverage: {
      totalSourceSegments: ordered.length,
      processedSegments: outcomes.length,
      segmentsWithFindings,
      unclassifiedSegments,
      reviewRequiredSegments,
      rejectedClaimSegments,
      totalCandidateFindings: validFindings.length,
      totalReconciledThemes: reconciledThemes.length,
      validEvidenceCount,
      invalidEvidenceCount,
    },
    reconciledThemes,
    segmentOutcomes: outcomes,
  };
}

export function computeNativeRunFingerprint(params: {
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  taxonomyVersion: string;
  dictionaryVersion: string;
  engineVersion: string;
  s2EngineVersion?: string;
  s1Versions?: string;
  csiSnapshot?: string;
}): string {
  const parts = [
    "NATIVE_S1",
    params.sessionId,
    params.transcriptId,
    params.transcriptVersion,
    params.taxonomyVersion,
    params.dictionaryVersion,
    params.engineVersion,
  ];
  if (params.s2EngineVersion) parts.push(`S2:${params.s2EngineVersion}`);
  if (params.s1Versions) parts.push(`S1V:${params.s1Versions}`);
  if (params.csiSnapshot) parts.push(`CSI:${params.csiSnapshot}`);
  return createHash("sha256")
    .update(parts.join("|"))
    .digest("hex");
}
