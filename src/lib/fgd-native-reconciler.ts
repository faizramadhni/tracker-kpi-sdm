/**
 * Reconciler for Native System 1 (Phase 5B).
 * Groups strictly by canonicalTopicId (never merges distinct subthemes),
 * detects POSSIBLE_CONTRADICTION, and prevents duplication with existing manual themes.
 */

import type { AspectCode } from "./fgd-ai-v2-types";
import type {
  ClassificationStrength,
  NativeClauseFinding,
  StatementType,
} from "./fgd-native-classifier";

export interface ReconciledNativeTheme {
  findingId: string;
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  canonicalTopicId: string;
  subthemeCode: string;
  aspectCode: AspectCode;
  themeName: string;
  isSdmAuthority: boolean;
  surveyItems: string | null;
  statementTypes: StatementType[];
  dominantStatementType: StatementType;
  possibleContradiction: boolean;
  contradictionStatus: "NONE" | "POSSIBLE_CONTRADICTION";
  positiveQuotes: Array<{ segmentSeq: number; sourceQuote: string }>;
  problemQuotes: Array<{ segmentSeq: number; sourceQuote: string }>;
  suggestionQuotes: Array<{ segmentSeq: number; sourceQuote: string }>;
  expectationQuotes: Array<{ segmentSeq: number; sourceQuote: string }>;
  allEvidenceQuotes: Array<{ segmentSeq: number; sourceQuote: string; statementType: StatementType }>;
  sourceSegmentRefs: number[];
  matchedRuleIds: string[];
  matchedKeywords: string[];
  classificationStrength: ClassificationStrength;
  relevanceScore: number;
  sharedEvidenceGroupIds: string[];
  reviewReasons: string[];
  uncertaintyNotes: string | null;
  overlapsWithManualTheme: boolean;
  findingStatus: "DRAF";
  analysisMethod: "NATIVE_RULE_BASED";
  engineVersion: string;
  taxonomyVersion: string;
  dictionaryVersion: string;
  createdAt: string;
}

const STRENGTH_ORDER: Record<ClassificationStrength, number> = {
  STRONG: 4,
  MODERATE: 3,
  WEAK: 2,
  REVIEW_REQUIRED: 1,
};

function dedupeQuotes(
  items: Array<{ segmentSeq: number; sourceQuote: string }>
): Array<{ segmentSeq: number; sourceQuote: string }> {
  const seen = new Set<string>();
  const out: Array<{ segmentSeq: number; sourceQuote: string }> = [];
  for (const it of items) {
    const k = `${it.segmentSeq}::${it.sourceQuote}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(it);
    }
  }
  return out;
}

export function reconcileNativeFindings(params: {
  sessionId: number;
  transcriptId: number;
  transcriptVersion: number;
  clauseFindings: NativeClauseFinding[];
  existingManualThemeNames?: string[];
  createdAt?: string;
}): ReconciledNativeTheme[] {
  const manualSet = new Set(
    (params.existingManualThemeNames || []).map((n) => n.trim().toLowerCase())
  );
  const createdAt = params.createdAt || new Date().toISOString();

  const buckets = new Map<string, NativeClauseFinding[]>();
  for (const f of params.clauseFindings) {
    const list = buckets.get(f.canonicalTopicId) || [];
    list.push(f);
    buckets.set(f.canonicalTopicId, list);
  }

  const out: ReconciledNativeTheme[] = [];

  for (const [topicId, list] of buckets.entries()) {
    const first = list[0];
    const positiveQuotes = dedupeQuotes(
      list
        .filter((f) => f.statementType === "POSITIVE")
        .map((f) => ({ segmentSeq: f.segmentSeq, sourceQuote: f.sourceQuote }))
    );
    const problemQuotes = dedupeQuotes(
      list
        .filter((f) => f.statementType === "PROBLEM")
        .map((f) => ({ segmentSeq: f.segmentSeq, sourceQuote: f.sourceQuote }))
    );
    const suggestionQuotes = dedupeQuotes(
      list
        .filter((f) => f.statementType === "SUGGESTION")
        .map((f) => ({ segmentSeq: f.segmentSeq, sourceQuote: f.sourceQuote }))
    );
    const expectationQuotes = dedupeQuotes(
      list
        .filter((f) => f.statementType === "EXPECTATION")
        .map((f) => ({ segmentSeq: f.segmentSeq, sourceQuote: f.sourceQuote }))
    );

    const possibleContradiction =
      positiveQuotes.length > 0 && problemQuotes.length > 0;

    const statementTypes = Array.from(new Set(list.map((f) => f.statementType)));
    const dominantStatementType: StatementType =
      problemQuotes.length > 0
        ? "PROBLEM"
        : suggestionQuotes.length > 0
        ? "SUGGESTION"
        : expectationQuotes.length > 0
        ? "EXPECTATION"
        : positiveQuotes.length > 0
        ? "POSITIVE"
        : statementTypes[0] || "NEUTRAL";

    const bestStrength = list.reduce<ClassificationStrength>(
      (best, cur) =>
        STRENGTH_ORDER[cur.classificationStrength] > STRENGTH_ORDER[best]
          ? cur.classificationStrength
          : best,
      first.classificationStrength
    );

    const allEvidenceMap = new Map<
      string,
      { segmentSeq: number; sourceQuote: string; statementType: StatementType }
    >();
    for (const f of list) {
      const k = `${f.segmentSeq}::${f.sourceQuote}::${f.statementType}`;
      if (!allEvidenceMap.has(k)) {
        allEvidenceMap.set(k, {
          segmentSeq: f.segmentSeq,
          sourceQuote: f.sourceQuote,
          statementType: f.statementType,
        });
      }
    }

    const overlapsWithManualTheme =
      manualSet.has(first.themeName.toLowerCase()) ||
      manualSet.has(first.subthemeCode.toLowerCase());

    const uncertaintyNotes =
      Array.from(
        new Set(list.map((f) => f.uncertaintyNotes).filter((n): n is string => Boolean(n)))
      ).join(" | ") ||
      (possibleContradiction
        ? "Ditemukan pernyataan positif sekaligus indikasi masalah pada topik yang sama; perlu tinjauan konteks."
        : null);

    out.push({
      findingId: `NS1-S${params.sessionId}-T${params.transcriptId}-${topicId}`,
      sessionId: params.sessionId,
      transcriptId: params.transcriptId,
      transcriptVersion: params.transcriptVersion,
      canonicalTopicId: topicId,
      subthemeCode: first.subthemeCode,
      aspectCode: first.aspectCode,
      themeName: first.themeName,
      isSdmAuthority: first.isSdmAuthority,
      surveyItems: first.surveyItems,
      statementTypes,
      dominantStatementType,
      possibleContradiction,
      contradictionStatus: possibleContradiction
        ? "POSSIBLE_CONTRADICTION"
        : "NONE",
      positiveQuotes,
      problemQuotes,
      suggestionQuotes,
      expectationQuotes,
      allEvidenceQuotes: Array.from(allEvidenceMap.values()),
      sourceSegmentRefs: Array.from(new Set(list.map((f) => f.segmentSeq))).sort(
        (a, b) => a - b
      ),
      matchedRuleIds: Array.from(new Set(list.flatMap((f) => f.matchedRuleIds))),
      matchedKeywords: Array.from(new Set(list.flatMap((f) => f.matchedKeywords))),
      classificationStrength: bestStrength,
      relevanceScore: Math.max(...list.map((f) => f.relevanceScore || 0)),
      sharedEvidenceGroupIds: Array.from(new Set(list.map((f) => f.sharedEvidenceGroupId))),
      reviewReasons: Array.from(
        new Set(list.map((f) => f.reviewReason).filter((r): r is string => Boolean(r)))
      ),
      uncertaintyNotes,
      overlapsWithManualTheme,
      findingStatus: "DRAF",
      analysisMethod: "NATIVE_RULE_BASED",
      engineVersion: "v1.2-native-s1",
      taxonomyVersion: first.taxonomyVersion,
      dictionaryVersion: first.dictionaryVersion,
      createdAt,
    });
  }

  return out.sort((a, b) => a.subthemeCode.localeCompare(b.subthemeCode));
}
