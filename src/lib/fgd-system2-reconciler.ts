/**
 * Reconciles System 2 verification results across staged transcript batches.
 * Verifies all 8 mandatory System 2 stages completed and preserves System 1 findings untouched.
 */

import type {
  System1EvidenceQuote,
  System2StageName,
  System2VerificationItem,
} from "./fgd-ai-v2-types";

export const MANDATORY_SYSTEM2_STAGES: readonly System2StageName[] = [
  "SOURCE_COVERAGE",
  "HYPOTHESIS_VERIFICATION",
  "CONTRADICTING_EVIDENCE",
  "ROOT_CAUSE_ANALYSIS",
  "CROSS_DIMENSION_ANALYSIS",
  "DATA_TRIANGULATION",
  "RECOMMENDATIONS",
  "FINAL_RECONCILIATION",
];

function dedupeQuotes(quotes: System1EvidenceQuote[]): System1EvidenceQuote[] {
  const seen = new Set<string>();
  const out: System1EvidenceQuote[] = [];
  for (const q of quotes) {
    const key = `${q.segmentSeq}::${q.quoteText}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(q);
    }
  }
  return out;
}

export interface System2ReconciliationSummary {
  items: System2VerificationItem[];
  counts: {
    total: number;
    verified: number;
    refuted: number;
    partial: number;
    needsMoreData: number;
    newFromSystem2: number;
  };
}

/**
 * Reconciles System 2 verification items across transcript batches.
 * Throws if any mandatory System 2 stage is missing.
 */
export function reconcileSystem2Results(params: {
  completedStages: System2StageName[];
  batchItems: System2VerificationItem[];
}): System2ReconciliationSummary {
  const stageSet = new Set(params.completedStages);
  const missing = MANDATORY_SYSTEM2_STAGES.filter((s) => !stageSet.has(s));
  if (missing.length > 0) {
    throw new Error(
      `Rekonsiliasi System 2 ditolak: tahapan wajib belum selesai (${missing.join(", ")}).`
    );
  }

  const byKey = new Map<string, System2VerificationItem>();

  for (const item of params.batchItems) {
    const key =
      item.originLayer === "SYSTEM_1" && item.system1FindingId
        ? `S1:${item.system1FindingId}`
        : `${item.originLayer}:${item.aspectCode}:${item.themeLabel.trim().toLowerCase()}`;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...item,
        supportingEvidence: dedupeQuotes(item.supportingEvidence),
        contradictingEvidence: dedupeQuotes(item.contradictingEvidence),
        contextualEvidence: dedupeQuotes(item.contextualEvidence),
      });
      continue;
    }

    const supportingEvidence = dedupeQuotes([
      ...existing.supportingEvidence,
      ...item.supportingEvidence,
    ]);
    const contradictingEvidence = dedupeQuotes([
      ...existing.contradictingEvidence,
      ...item.contradictingEvidence,
    ]);
    const contextualEvidence = dedupeQuotes([
      ...existing.contextualEvidence,
      ...item.contextualEvidence,
    ]);

    const sourceSegmentRefs = Array.from(
      new Set([
        ...supportingEvidence.map((q) => q.segmentSeq),
        ...contradictingEvidence.map((q) => q.segmentSeq),
        ...contextualEvidence.map((q) => q.segmentSeq),
      ])
    ).sort((a, b) => a - b);

    // If conflicting evidence appears in later batches while earlier was TERVERIFIKASI, downgrade to PARSIAL
    let verificationStatus = existing.verificationStatus;
    if (
      existing.verificationStatus === "TERVERIFIKASI" &&
      (item.verificationStatus === "TERBANTAH" || contradictingEvidence.length > 0)
    ) {
      verificationStatus = "PARSIAL";
    } else if (existing.verificationStatus === "PERLU_DATA_TAMBAHAN") {
      verificationStatus = item.verificationStatus;
    }

    byKey.set(key, {
      ...existing,
      verificationStatus,
      supportingEvidence,
      contradictingEvidence,
      contextualEvidence,
      sourceSegmentRefs,
      verificationReason: [existing.verificationReason, item.verificationReason]
        .filter(Boolean)
        .join(" | "),
      recommendations: [...existing.recommendations, ...item.recommendations],
    });
  }

  const items = Array.from(byKey.values());
  return {
    items,
    counts: {
      total: items.length,
      verified: items.filter((i) => i.verificationStatus === "TERVERIFIKASI").length,
      refuted: items.filter((i) => i.verificationStatus === "TERBANTAH").length,
      partial: items.filter((i) => i.verificationStatus === "PARSIAL").length,
      needsMoreData: items.filter((i) => i.verificationStatus === "PERLU_DATA_TAMBAHAN").length,
      newFromSystem2: items.filter((i) => i.originLayer === "SYSTEM_2_NEW").length,
    },
  };
}
