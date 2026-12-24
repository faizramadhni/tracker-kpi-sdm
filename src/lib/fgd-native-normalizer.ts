/**
 * Text Normalization Engine for Native System 1 (Phase 5B).
 * Strictly preserves `sourceText` untouched for exact quote traceability while
 * producing `normalizedText` for deterministic rule/dictionary matching.
 */

import {
  AMBIGUOUS_PRESERVED_WORDS,
  COLLOQUIAL_INDONESIAN_MAP,
  CONTRAST_CONJUNCTIONS,
  INTERNAL_TERM_VARIANTS,
  MINANGKABAU_MAP,
} from "./fgd-native-dictionary";

export interface NormalizedSegment {
  seq: number;
  sourceText: string;
  normalizedText: string;
  clauses: string[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Produces a normalized representation of `sourceText` without mutating `sourceText`.
 * Preserves negation words, time markers, and clause conjunctions.
 */
export function normalizeForMatching(sourceText: string): string {
  // Preserve uppercase "TU" (Tata Usaha) before lowercasing so Minangkabau "tu" ("itu") stays distinct
  let text = sourceText
    .normalize("NFC")
    .replace(/\bTU\b/g, "tata usaha")
    .toLowerCase();

  // Collapse exaggerated character repeats (>= 3 identical letters -> 1, e.g. "lamaaa" -> "lama")
  text = text.replace(/([a-z])\1{2,}/g, "$1");

  // Normalize punctuation spacing while keeping decimal/time colons
  text = text.replace(/[“”"()[\]]/g, " ");
  text = text.replace(/([,;!?])/g, " $1 ");
  text = text.replace(/(?<!\d)\.(?!\d)/g, " ; ");
  text = text.replace(/\s+/g, " ").trim();

  // Multi-word internal term variants
  for (const [variant, canonical] of Object.entries(INTERNAL_TERM_VARIANTS)) {
    const re = new RegExp(`\\b${escapeRegex(variant)}\\b`, "g");
    text = text.replace(re, canonical);
  }

  // Token-level colloquial & Minangkabau normalization (skipping ambiguous words)
  const tokens = text.split(" ").map((tok) => {
    if (!tok || AMBIGUOUS_PRESERVED_WORDS.has(tok)) return tok;
    if (COLLOQUIAL_INDONESIAN_MAP[tok]) return COLLOQUIAL_INDONESIAN_MAP[tok];
    if (MINANGKABAU_MAP[tok]) return MINANGKABAU_MAP[tok];
    return tok;
  });

  return tokens.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Splits normalized text into clauses on contrast conjunctions and semicolons
 * so negation & appreciation/problem scope stays bounded per clause.
 */
export function splitIntoClauses(normalizedText: string): string[] {
  if (!normalizedText) return [];
  const sortedConj = [...CONTRAST_CONJUNCTIONS].sort((a, b) => b.length - a.length);
  const conjPattern = sortedConj.map(escapeRegex).join("|");
  const splitRe = new RegExp(`(?:\\s*;\\s*|\\s*,?\\s+(?=(?:${conjPattern})\\b))`, "g");

  const rawClauses = normalizedText
    .split(splitRe)
    .map((c) => c.replace(/^[,;\s]+|[,;\s]+$/g, "").trim())
    .filter((c) => c.length > 0);

  // Also split leading concessive/temporal clauses and independent comma-separated clauses (>= 3 words each side)
  const out: string[] = [];
  for (const c of rawClauses) {
    const m = c.match(/^((?:meski|meskipun|walaupun|dahulu|dulu|sejak)\b[^,]+),\s+(.+)$/i);
    if (m) {
      out.push(m[1].trim(), m[2].trim());
      continue;
    }
    const commaMatch = c.match(/^(.+?)\s*,\s+(.+)$/);
    if (commaMatch) {
      const left = commaMatch[1].trim();
      const right = commaMatch[2].trim();
      const leftWords = left.split(/\s+/).length;
      const rightWords = right.split(/\s+/).length;
      if (
        leftWords >= 3 &&
        rightWords >= 3 &&
        !/^(?:kalau|jika|bila|saat|waktu|ketika|dari\s+pengalaman|di\s+gedung|di\s+sini|selain\s+itu|soal)\b/i.test(left)
      ) {
        out.push(left, right);
        continue;
      }
    }
    out.push(c);
  }
  return out;
}

export function normalizeSegment(seq: number, sourceText: string): NormalizedSegment {
  const normalizedText = normalizeForMatching(sourceText);
  const clauses = splitIntoClauses(normalizedText);
  return { seq, sourceText, normalizedText, clauses };
}
