/**
 * Boundary reader guard for legacy/incomplete fgd_transcripts.analysis_json.
 * Prevents runtime TypeError when analysis_json is '{}', null, malformed, or partial.
 */

export interface SafeTranscriptAnalysisShape {
  top_keywords: Array<{ keyword: string; count: number }>;
  theme_candidates: Array<{
    theme_category: string;
    candidate_quotes: string[];
    candidate_solutions: string[];
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

export function parseTranscriptAnalysisJsonSafe(
  raw: string | null | undefined
): SafeTranscriptAnalysisShape | null {
  if (!raw || typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.top_keywords) || !Array.isArray(obj.theme_candidates)) {
    return null;
  }
  const safeCandidates = obj.theme_candidates
    .filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null && !Array.isArray(c))
    .map((c) => ({
      ...c,
      theme_category: String(c.theme_category || ""),
      candidate_quotes: Array.isArray(c.candidate_quotes)
        ? c.candidate_quotes.filter((q): q is string => typeof q === "string")
        : [],
      candidate_solutions: Array.isArray(c.candidate_solutions)
        ? c.candidate_solutions.filter((s): s is string => typeof s === "string")
        : [],
    }));
  const safeKeywords = obj.top_keywords
    .filter((k): k is Record<string, unknown> => typeof k === "object" && k !== null && !Array.isArray(k))
    .map((k) => ({
      keyword: String(k.keyword || ""),
      count: typeof k.count === "number" && Number.isFinite(k.count) ? k.count : 0,
    }));

  return {
    ...obj,
    top_keywords: safeKeywords,
    theme_candidates: safeCandidates,
  };
}
