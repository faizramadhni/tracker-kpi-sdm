/**
 * Reconciles chunk-level System 1 findings into a single session-level list of DRAFT findings.
 * Preserves all quotes, segment references, context variations, and contradicting viewpoints.
 * Never merges genuinely distinct themes that only share a single generic word.
 */

import type {
  AnalyticalConfidence,
  DiscussionDepth,
  EvidenceStrength,
  ReconciledSystem1Finding,
  System1CandidateFinding,
  System1EvidenceQuote,
} from "./fgd-ai-v2-types";

export interface ChunkFindingInput {
  chunkIndex: number;
  finding: System1CandidateFinding;
}

const STOPWORDS = new Set([
  "yang",
  "dan",
  "atau",
  "di",
  "ke",
  "dari",
  "untuk",
  "pada",
  "dengan",
  "dalam",
  "kerja",
  "pegawai",
  "unit",
  "masalah",
  "isu",
]);

function tokenizeTitle(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t))
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function mergeDistinctStrings(values: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const trimmed = String(v ?? "").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out.join(" | ");
}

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

const STRENGTH_RANK: Record<EvidenceStrength, number> = { KUAT: 3, SEDANG: 2, LEMAH: 1 };
const CONFIDENCE_RANK: Record<AnalyticalConfidence, number> = { TINGGI: 3, SEDANG: 2, RENDAH: 1 };
const DEPTH_SCORE: Record<DiscussionDepth, number> = { TINGGI: 30, SEDANG: 20, RENDAH: 10 };

/**
 * Reconciles all chunk findings for one FGD session into unified DRAFT findings + top 3 AI priorities.
 * Throws if chunk coverage is incomplete.
 */
export function reconcileSystem1Chunks(params: {
  runId: number;
  sessionId: number;
  totalChunks: number;
  completedChunkIndices: number[];
  chunkFindings: ChunkFindingInput[];
}): ReconciledSystem1Finding[] {
  const completedSet = new Set(params.completedChunkIndices);
  if (params.totalChunks <= 0 || completedSet.size < params.totalChunks) {
    throw new Error(
      `Rekonsiliasi ditolak: cakupan chunk belum lengkap (${completedSet.size}/${params.totalChunks} selesai).`
    );
  }

  interface Bucket {
    chunkIndices: Set<number>;
    items: System1CandidateFinding[];
    tokens: Set<string>;
  }

  const buckets: Bucket[] = [];

  for (const entry of params.chunkFindings) {
    const f = entry.finding;
    const tokens = tokenizeTitle(f.themeTitle);
    const normTitle = f.themeTitle.trim().toLowerCase();

    const existing = buckets.find((b) => {
      const rep = b.items[0];
      if (rep.dimensionCode !== f.dimensionCode) return false;
      if (rep.themeTitle.trim().toLowerCase() === normTitle) return true;
      return jaccardSimilarity(b.tokens, tokens) >= 0.55;
    });

    if (existing) {
      existing.chunkIndices.add(entry.chunkIndex);
      existing.items.push(f);
      for (const t of tokens) existing.tokens.add(t);
    } else {
      buckets.push({
        chunkIndices: new Set([entry.chunkIndex]),
        items: [f],
        tokens,
      });
    }
  }

  const reconciled: ReconciledSystem1Finding[] = buckets.map((bucket, idx) => {
    const primary = bucket.items[0];
    const evidenceQuotes = dedupeQuotes(bucket.items.flatMap((i) => i.evidenceQuotes));
    const contradictingQuotes = dedupeQuotes(
      bucket.items.flatMap((i) => i.contradictingQuotes)
    );
    const sourceSegmentRefs = Array.from(
      new Set([
        ...evidenceQuotes.map((q) => q.segmentSeq),
        ...contradictingQuotes.map((q) => q.segmentSeq),
        ...bucket.items.flatMap((i) => i.sourceSegmentRefs),
      ])
    ).sort((a, b) => a - b);

    const bestStrength = bucket.items.reduce<EvidenceStrength>(
      (best, cur) =>
        STRENGTH_RANK[cur.evidenceStrength] > STRENGTH_RANK[best]
          ? cur.evidenceStrength
          : best,
      primary.evidenceStrength
    );

    const bestConfidence = bucket.items.reduce<AnalyticalConfidence>(
      (best, cur) =>
        CONFIDENCE_RANK[cur.analyticalConfidence] > CONFIDENCE_RANK[best]
          ? cur.analyticalConfidence
          : best,
      primary.analyticalConfidence
    );

    const bestDepth = bucket.items.reduce<DiscussionDepth>(
      (best, cur) =>
        DEPTH_SCORE[cur.discussionDepth] > DEPTH_SCORE[best] ? cur.discussionDepth : best,
      primary.discussionDepth
    );

    const employeeExperience = mergeDistinctStrings(bucket.items.map((i) => i.employeeExperience));
    const expressedExpectation = mergeDistinctStrings(
      bucket.items.map((i) => i.expressedExpectation)
    );
    const proposedImprovement =
      mergeDistinctStrings(bucket.items.map((i) => i.proposedImprovement)) || null;
    const uncertaintyNotes =
      mergeDistinctStrings(bucket.items.map((i) => i.uncertaintyNotes)) || null;

    const discussionDepthScore =
      DEPTH_SCORE[bestDepth] +
      (employeeExperience ? 10 : 0) +
      (expressedExpectation ? 5 : 0) +
      (proposedImprovement ? 5 : 0);

    // Multi-factor prominence score (NOT raw word/mention frequency alone)
    const strengthWeight = bestStrength === "KUAT" ? 30 : bestStrength === "SEDANG" ? 18 : 8;
    const crossAspectBonus = primary.secondaryDimension ? 10 : 0;
    const nuanceBonus = contradictingQuotes.length > 0 ? 10 : 0;
    const prominenceScore =
      discussionDepthScore + strengthWeight + crossAspectBonus + nuanceBonus;

    return {
      findingId: `S1-R${params.runId}-F${idx + 1}`,
      runId: params.runId,
      sessionId: params.sessionId,
      chunkIndices: Array.from(bucket.chunkIndices).sort((a, b) => a - b),
      themeTitle: primary.themeTitle,
      subtheme: mergeDistinctStrings(bucket.items.map((i) => i.subtheme)) || null,
      dimensionCode: primary.dimensionCode,
      secondaryDimension:
        bucket.items.find((i) => i.secondaryDimension)?.secondaryDimension ?? null,
      isSdmAuthority: bucket.items.some((i) => i.isSdmAuthority),
      issueDescription: mergeDistinctStrings(bucket.items.map((i) => i.issueDescription)),
      employeeExperience,
      expressedExpectation,
      proposedImprovement,
      preliminaryHypothesis: mergeDistinctStrings(
        bucket.items.map((i) => i.preliminaryHypothesis)
      ),
      evidenceQuotes,
      contradictingQuotes,
      sourceSegmentRefs,
      evidenceStrength: bestStrength,
      analyticalConfidence: bestConfidence,
      uncertaintyNotes,
      discussionDepth: bestDepth,
      findingStatus: "DRAF",
      mentionSegmentCount: sourceSegmentRefs.length,
      discussionDepthScore,
      prominenceScore,
      isAiPriority: false,
      aiPriorityRank: null,
      aiPriorityRationale: null,
    };
  });

  // Rank by prominenceScore (depth, clarity, strength, cross-aspect, nuance) to highlight top 3 AI priorities
  const rankedIndices = reconciled
    .map((item, idx) => ({ idx, score: item.prominenceScore, segs: item.mentionSegmentCount }))
    .sort((a, b) => b.score - a.score || b.segs - a.segs)
    .slice(0, 3);

  rankedIndices.forEach((entry, rankIdx) => {
    const target = reconciled[entry.idx];
    target.isAiPriority = true;
    target.aiPriorityRank = rankIdx + 1;
    target.aiPriorityRationale = `Prioritas AI #${rankIdx + 1}: kedalaman pembahasan ${target.discussionDepth}, kekuatan bukti ${target.evidenceStrength}, dan dampak pada aspek ${target.dimensionCode}${target.secondaryDimension ? `/${target.secondaryDimension}` : ""} (terpisah dari voting stiker peserta).`;
  });

  return reconciled;
}
