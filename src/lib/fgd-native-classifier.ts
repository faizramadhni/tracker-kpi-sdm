/**
 * Context-aware, clause-level deterministic classifier for Native System 1 (Phase 5B).
 * Handles negation scope, dual issues in one sentence, appreciation+complaint,
 * limited fuzzy typo matching (>= 6 chars, distance <= 1), and prohibited claim rejection.
 */

import type { AspectCode } from "./fgd-ai-v2-types";
import {
  DICTIONARY_VERSION,
  EXPECTATION_INDICATORS,
  NEGATION_MARKERS,
  POSITIVE_INDICATORS,
  PROBLEM_INDICATORS,
  SUGGESTION_INDICATORS,
  UNCERTAINTY_MARKERS,
} from "./fgd-native-dictionary";
import { normalizeSegment } from "./fgd-native-normalizer";
import {
  NATIVE_TAXONOMY,
  TAXONOMY_VERSION,
  type NativeSubthemeSpec,
} from "./fgd-native-taxonomy";

export type StatementType =
  | "POSITIVE"
  | "PROBLEM"
  | "SUGGESTION"
  | "EXPECTATION"
  | "NEUTRAL"
  | "UNCERTAIN";

export type ClassificationStrength =
  | "STRONG"
  | "MODERATE"
  | "WEAK"
  | "REVIEW_REQUIRED";

export interface NativeClauseFinding {
  findingId: string;
  segmentSeq: number;
  clauseIndex: number;
  sharedEvidenceGroupId: string;
  sourceQuote: string;
  aspectCode: AspectCode;
  canonicalTopicId: string;
  subthemeCode: string;
  themeName: string;
  isSdmAuthority: boolean;
  surveyItems: string | null;
  statementType: StatementType;
  matchedRuleIds: string[];
  matchedKeywords: string[];
  classificationStrength: ClassificationStrength;
  directionConfidence: "HIGH" | "MEDIUM" | "LOW";
  relevanceScore: number;
  reviewReason: string | null;
  uncertaintyNotes: string | null;
  analysisMethod: "NATIVE_RULE_BASED";
  taxonomyVersion: string;
  dictionaryVersion: string;
  hasNegation: boolean;
}

export interface SegmentClassificationOutcome {
  segmentSeq: number;
  findings: NativeClauseFinding[];
  status: "CLASSIFIED" | "UNCLASSIFIED" | "REVIEW_REQUIRED" | "REJECTED_CLAIM";
  rejectionReason?: string;
}

const PROHIBITED_CLAIM_RE =
  /\b(\d+\s+(?:pegawai|orang|peserta)\s+(?:setuju|menyampaikan|mengeluh|mengatakan|mengalami)|mayoritas\s+pegawai|minoritas\s+pegawai|durasi\s+pembahasan\s+\d+\s+menit)\b/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function levenshtein1(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return 2;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  if (i < a.length || j < b.length) edits += 1;
  return edits;
}

function containsIndicator(clause: string, indicators: readonly string[]): string[] {
  const hits: string[] = [];
  for (const ind of indicators) {
    const re = new RegExp(`\\b${escapeRegex(ind)}\\b`, "i");
    if (re.test(clause)) hits.push(ind);
  }
  return hits;
}

const GENERIC_SECONDARY_TOKENS = new Set([
  "tim",
  "rekan",
  "adil",
  "program",
  "kelas",
  "kompetensi",
  "pekerjaan",
  "pembinaan",
  "komunikasi",
  "transportasi",
]);

function matchTaxonomyInClause(clause: string): Array<{
  spec: NativeSubthemeSpec;
  matchedKeywords: string[];
  matchType: "EXACT_PHRASE" | "TOKEN" | "FUZZY";
  relevanceScore: number;
}> {
  const clauseTokens = clause.split(/\s+/).filter(Boolean);
  const results: Array<{
    spec: NativeSubthemeSpec;
    matchedKeywords: string[];
    matchType: "EXACT_PHRASE" | "TOKEN" | "FUZZY";
    relevanceScore: number;
  }> = [];

  // Suppress "waktu" -> P-05 when "waktu" only appears inside "tepat waktu" (punctuality/payment) or "waktu yang panjang"
  const clauseForTokens = clause.replace(/\btepat waktu\b|\bwaktu yang panjang\b/gi, " ");
  // Suppress "pintar"/values -> N-02 when used as physical room, event/book title, or training title
  const clauseForValues = clause
    .replace(/\b(?:ruang|ruangan|kelas|gedung|aula)(?:\s+\w+){0,2}\s+pintar\b/gi, " ")
    .replace(/\b(?:acara\s+pengenalan\s+budaya(?:\s+kerja)?|buku\s+panduan\s+budaya(?:\s+yayasan)?|pelatihan\s+pintar)\b/gi, " ")
    .replace(/\bamanah\s+mengajar\b/gi, " ");

  const isPersonalFinance = /\bcicilan\s+pribadi\b|\bpribadi\b/i.test(clause) && !/\byayasan\b|\blembaga\b/i.test(clause);
  const isPersonalCareerOptimism = /\b(?:naik\s+jenjang|mendapat\s+promosi|promosi\s+jabatan)\b/i.test(clause);

  for (const spec of NATIVE_TAXONOMY) {
    if (isPersonalFinance && spec.aspectCode === "N") continue;
    const targetClause =
      spec.aspectCode === "N"
        ? isPersonalCareerOptimism
          ? clauseForValues.replace(/\boptimis\b|\byakin\b/gi, " ")
          : clauseForValues
        : clause;

    const phraseHits = spec.exactPhrases.filter((p) => {
      const re = new RegExp(`\\b${escapeRegex(p)}\\b`, "i");
      return re.test(targetClause);
    });
    if (phraseHits.length > 0) {
      results.push({
        spec,
        matchedKeywords: phraseHits,
        matchType: "EXACT_PHRASE",
        relevanceScore: 30 + phraseHits.length * 5,
      });
      continue;
    }

    const tokenTargetClause = spec.canonicalTopicId === "P-05" ? clauseForTokens : targetClause;
    const tokenHits = spec.tokens.filter((t) => {
      const re = new RegExp(`\\b${escapeRegex(t)}\\b`, "i");
      return re.test(tokenTargetClause);
    });
    if (tokenHits.length > 0) {
      results.push({
        spec,
        matchedKeywords: tokenHits,
        matchType: "TOKEN",
        relevanceScore: 15 + tokenHits.length * 3,
      });
      continue;
    }

    // Strictly bounded fuzzy match: only tokens >= 6 chars, Levenshtein <= 1, never negations
    const fuzzyHits: string[] = [];
    for (const target of spec.tokens) {
      if (target.length < 6) continue;
      for (const ct of clauseTokens) {
        if (ct.length < 6 || NEGATION_MARKERS.includes(ct)) continue;
        if (levenshtein1(ct, target) <= 1) {
          fuzzyHits.push(`${ct}~${target}`);
          break;
        }
      }
    }
    if (fuzzyHits.length > 0) {
      results.push({
        spec,
        matchedKeywords: fuzzyHits,
        matchType: "FUZZY",
        relevanceScore: 8,
      });
    }
  }

  // Prefer exact phrase matches over weak single-token/fuzzy matches, and drop lone generic secondary tokens
  const hasExact = results.some((r) => r.matchType === "EXACT_PHRASE");
  const filtered = results.filter((r) => {
    if (hasExact && r.matchType === "FUZZY") return false;
    if (
      hasExact &&
      r.matchType === "TOKEN" &&
      r.matchedKeywords.length === 1 &&
      GENERIC_SECONDARY_TOKENS.has(r.matchedKeywords[0])
    ) {
      return false;
    }
    return true;
  });

  const finalList = filtered.length > 0 ? filtered : results;
  return finalList.sort((a, b) => b.relevanceScore - a.relevanceScore);
}

function classifyClauseStatementType(clause: string): {
  statementType: StatementType;
  hasNegation: boolean;
  isUncertain: boolean;
  isNegatedProblemSubject: boolean;
} {
  const hasNegation = containsIndicator(clause, NEGATION_MARKERS).length > 0;
  const uncertaintyHits = containsIndicator(clause, UNCERTAINTY_MARKERS);

  // Strip concessive background phrases ("di tengah kesulitan", "dalam keadaan sulit") before checking PROBLEM_INDICATORS
  const clauseWithoutConcessiveBg = clause.replace(
    /\b(?:di tengah kesulitan|dalam keadaan sulit|menghadapi banyak kendala|tidak saling bertabrakan lagi)\b/gi,
    " "
  );
  const posHits = containsIndicator(clause, POSITIVE_INDICATORS);
  const clauseWithoutNegatedProblem = clauseWithoutConcessiveBg.replace(
    /\b(?:tidak ada masalah|tidak ada kendala|bukan masalah)\b/gi,
    " "
  );
  const probHits = containsIndicator(clauseWithoutNegatedProblem, PROBLEM_INDICATORS);
  const sugHits = containsIndicator(clause, SUGGESTION_INDICATORS);
  const expHits = containsIndicator(clause, EXPECTATION_INDICATORS);

  // Resolved past problem: "tidak ... lagi" ("tidak saling bertabrakan lagi")
  if (/\btidak\b.*\blagi\b/i.test(clause) && !/\bbelum\b/i.test(clause)) {
    return {
      statementType: "POSITIVE",
      hasNegation: true,
      isUncertain: false,
      isNegatedProblemSubject: false,
    };
  }

  // Negated-problem pattern: "bukan gajinya yang menjadi persoalan/masalah"
  const isNegatedProblemSubject =
    /\bbukan\b.*\b(persoalan|masalah|penyebab|kendala)\b/i.test(clause);
  if (isNegatedProblemSubject) {
    return {
      statementType: "NEUTRAL",
      hasNegation: true,
      isUncertain: false,
      isNegatedProblemSubject: true,
    };
  }

  // Explicit epistemic uncertainty ("belum tahu apakah ...", "belum bisa menilai") takes precedence over trailing adjectives
  if (
    uncertaintyHits.length > 0 &&
    /\b(?:belum tahu|belum bisa menilai|belum pasti|apakah)\b/i.test(clause)
  ) {
    return {
      statementType: "UNCERTAIN",
      hasNegation,
      isUncertain: true,
      isNegatedProblemSubject: false,
    };
  }

  // "tidak ada masalah" / "sudah baik" / "sudah ada"
  if (posHits.length > 0 && probHits.length === 0) {
    return {
      statementType: "POSITIVE",
      hasNegation,
      isUncertain: uncertaintyHits.length > 0,
      isNegatedProblemSubject: false,
    };
  }
  if (/\bsudah\s+ada\b/i.test(clause) && probHits.length === 0) {
    return {
      statementType: "POSITIVE",
      hasNegation,
      isUncertain: uncertaintyHits.length > 0,
      isNegatedProblemSubject: false,
    };
  }

  if (sugHits.length > 0) {
    return {
      statementType: "SUGGESTION",
      hasNegation,
      isUncertain: uncertaintyHits.length > 0,
      isNegatedProblemSubject: false,
    };
  }

  // "belum sesuai harapan" is a PROBLEM, not EXPECTATION
  if (probHits.some((p) => p === "belum sesuai" || p === "tidak sesuai")) {
    return {
      statementType: "PROBLEM",
      hasNegation,
      isUncertain: uncertaintyHits.length > 0,
      isNegatedProblemSubject: false,
    };
  }

  if (expHits.length > 0) {
    return {
      statementType: "EXPECTATION",
      hasNegation,
      isUncertain: uncertaintyHits.length > 0,
      isNegatedProblemSubject: false,
    };
  }

  if (probHits.length > 0) {
    return {
      statementType: "PROBLEM",
      hasNegation,
      isUncertain: uncertaintyHits.length > 0,
      isNegatedProblemSubject: false,
    };
  }

  if (uncertaintyHits.length > 0) {
    return {
      statementType: "UNCERTAIN",
      hasNegation,
      isUncertain: true,
      isNegatedProblemSubject: false,
    };
  }

  return {
    statementType: "NEUTRAL",
    hasNegation,
    isUncertain: false,
    isNegatedProblemSubject: false,
  };
}

/**
 * Classifies one anonymized transcript segment into 0..N structured Native System 1 findings.
 * Quote is always taken verbatim from `sourceText`.
 */
export function classifySegmentNative(
  segmentSeq: number,
  sourceText: string
): SegmentClassificationOutcome {
  if (PROHIBITED_CLAIM_RE.test(sourceText)) {
    return {
      segmentSeq,
      findings: [],
      status: "REJECTED_CLAIM",
      rejectionReason:
        "Pernyataan ditolak karena memuat klaim jumlah pegawai, mayoritas/minoritas, atau durasi tanpa timestamp.",
    };
  }

  const norm = normalizeSegment(segmentSeq, sourceText);
  const findings: NativeClauseFinding[] = [];
  let previousClauseTopic: NativeSubthemeSpec | null = null;
  let anyFuzzyOrUncertain = false;

  for (let cIdx = 0; cIdx < norm.clauses.length; cIdx++) {
    const clause = norm.clauses[cIdx];
    const stmt = classifyClauseStatementType(clause);
    if (stmt.isUncertain) anyFuzzyOrUncertain = true;

    let matches = matchTaxonomyInClause(clause);
    const isConcessiveClause = /^(?:meski|meskipun|walaupun)\b/i.test(clause);
    const hasVagueQuantity = /\b(?:segelintir|seolah)\b/i.test(clause);

    // Inherit previous clause topic when second contrast clause has no explicit topic
    // EXCEPT for concessive background clauses ("meski ada kendala", "meski menghadapi banyak kendala")
    if (
      matches.length === 0 &&
      cIdx > 0 &&
      previousClauseTopic &&
      stmt.statementType !== "NEUTRAL" &&
      !isConcessiveClause
    ) {
      matches = [
        {
          spec: previousClauseTopic,
          matchedKeywords: ["konteks-klausa-sebelumnya"],
          matchType: "TOKEN",
          relevanceScore: 15,
        },
      ];
    }

    if (matches.length === 0) continue;
    previousClauseTopic = matches[0].spec;

    for (const m of matches) {
      if (m.matchType === "FUZZY") anyFuzzyOrUncertain = true;

      // Skip turning negated-problem subject ("bukan gajinya yang menjadi persoalan") into a complaint
      if (stmt.isNegatedProblemSubject) {
        continue;
      }

      const isAmbiguousNeutral =
        stmt.statementType === "NEUTRAL" && !stmt.hasNegation;

      const reviewReason: string | null = stmt.isUncertain
        ? "arah belum pasti"
        : m.matchType === "FUZZY"
        ? "kecocokan fuzzy"
        : hasVagueQuantity
        ? "kuantitas tidak pasti"
        : isAmbiguousNeutral
        ? "arah belum pasti"
        : null;

      const strength: ClassificationStrength =
        reviewReason !== null
          ? "REVIEW_REQUIRED"
          : m.matchType === "EXACT_PHRASE" && stmt.statementType !== "NEUTRAL"
          ? "STRONG"
          : m.matchType === "EXACT_PHRASE" || stmt.statementType !== "NEUTRAL"
          ? "MODERATE"
          : "WEAK";

      const directionConfidence: "HIGH" | "MEDIUM" | "LOW" =
        reviewReason !== null
          ? "LOW"
          : m.matchType === "EXACT_PHRASE" && stmt.statementType !== "NEUTRAL"
          ? "HIGH"
          : "MEDIUM";

      findings.push({
        findingId: `NS1-S${segmentSeq}-C${cIdx}-${m.spec.canonicalTopicId}`,
        segmentSeq,
        clauseIndex: cIdx,
        sharedEvidenceGroupId: `NS1-S${segmentSeq}-C${cIdx}`,
        sourceQuote: sourceText.trim(),
        aspectCode: m.spec.aspectCode,
        canonicalTopicId: m.spec.canonicalTopicId,
        subthemeCode: m.spec.subthemeCode,
        themeName: m.spec.themeName,
        isSdmAuthority: m.spec.defaultSdmAuthority,
        surveyItems: m.spec.surveyItems,
        statementType: stmt.statementType,
        matchedRuleIds: [`RULE_${m.spec.canonicalTopicId}_${m.matchType}`],
        matchedKeywords: m.matchedKeywords,
        classificationStrength: strength,
        directionConfidence,
        relevanceScore: m.relevanceScore,
        reviewReason,
        uncertaintyNotes:
          reviewReason !== null
            ? `Perlu tinjauan manusia (${reviewReason}).`
            : null,
        analysisMethod: "NATIVE_RULE_BASED",
        taxonomyVersion: TAXONOMY_VERSION,
        dictionaryVersion: DICTIONARY_VERSION,
        hasNegation: stmt.hasNegation,
      });
    }
  }

  if (findings.length === 0) {
    return {
      segmentSeq,
      findings: [],
      status: anyFuzzyOrUncertain ? "REVIEW_REQUIRED" : "UNCLASSIFIED",
    };
  }

  const needsReview = findings.some((f) => f.classificationStrength === "REVIEW_REQUIRED");
  return {
    segmentSeq,
    findings,
    status: needsReview ? "REVIEW_REQUIRED" : "CLASSIFIED",
  };
}
