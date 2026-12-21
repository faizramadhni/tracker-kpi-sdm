/**
 * Strict validator for System 1 JSON output.
 * Enforces aspect classification (O/P/K/L/B/N/X), exact substring quote verification,
 * and methodological prohibitions (no speaker attribution or employee-count prevalence claims).
 */

import type {
  AnalyticalConfidence,
  AspectCode,
  DiscussionDepth,
  EvidenceStrength,
  System1CandidateFinding,
  System1EvidenceQuote,
  TranscriptSegmentInput,
} from "./fgd-ai-v2-types";

const VALID_ASPECTS = new Set<AspectCode>(["O", "P", "K", "L", "B", "N", "X"]);

const PROHIBITED_CLAIM_RE =
  /\b(\d+\s+(?:pegawai|orang|peserta)\s+(?:setuju|menyampaikan|mengeluh|mengatakan)|mayoritas\s+pegawai|minoritas\s+pegawai|durasi\s+pembahasan\s+\d+\s+menit)\b/i;

export interface System1ValidationResult {
  accepted: System1CandidateFinding[];
  rejected: Array<{ reason: string; raw: unknown }>;
}

function normalizeAspect(val: unknown): AspectCode | null {
  const code = String(val ?? "").trim().toUpperCase() as AspectCode;
  return VALID_ASPECTS.has(code) ? code : null;
}

function normalizeStrength(val: unknown): EvidenceStrength {
  const s = String(val ?? "SEDANG").trim().toUpperCase();
  if (s === "KUAT" || s === "LEMAH") return s;
  return "SEDANG";
}

function normalizeConfidence(val: unknown): AnalyticalConfidence {
  const s = String(val ?? "SEDANG").trim().toUpperCase();
  if (s === "TINGGI" || s === "RENDAH") return s;
  return "SEDANG";
}

function normalizeDepth(val: unknown): DiscussionDepth {
  const s = String(val ?? "SEDANG").trim().toUpperCase();
  if (s === "TINGGI" || s === "RENDAH") return s;
  return "SEDANG";
}

function verifyQuoteAgainstSegments(
  rawQuote: unknown,
  segmentMap: Map<number, TranscriptSegmentInput>,
  allSegments: TranscriptSegmentInput[]
): System1EvidenceQuote | null {
  if (!rawQuote || typeof rawQuote !== "object") return null;
  const obj = rawQuote as Record<string, unknown>;
  const quoteText = String(obj.quote_text ?? "").trim();
  if (quoteText.length < 8) return null;

  const requestedSeq = Number(obj.segment_seq ?? 0);
  if (requestedSeq > 0) {
    const target = segmentMap.get(requestedSeq);
    if (target && target.text.includes(quoteText)) {
      return { segmentSeq: requestedSeq, quoteText };
    }
  }

  // Fallback: locate exact substring in any segment of this chunk
  const matched = allSegments.find((s) => s.text.includes(quoteText));
  if (!matched) return null;
  return { segmentSeq: matched.seq, quoteText };
}

/**
 * Validates raw LLM JSON output for a System 1 chunk against actual chunk segments.
 */
export function validateSystem1Output(
  rawJsonText: string,
  chunkSegments: TranscriptSegmentInput[]
): System1ValidationResult {
  const accepted: System1CandidateFinding[] = [];
  const rejected: Array<{ reason: string; raw: unknown }> = [];

  let parsed: unknown;
  try {
    const cleaned = rawJsonText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    parsed = JSON.parse(cleaned);
  } catch {
    return {
      accepted: [],
      rejected: [{ reason: "Keluaran System 1 bukan JSON valid.", raw: rawJsonText }],
    };
  }

  const items = Array.isArray(parsed) ? parsed : [parsed];
  const segmentMap = new Map<number, TranscriptSegmentInput>(
    chunkSegments.map((s) => [s.seq, s])
  );

  for (const item of items) {
    if (!item || typeof item !== "object") {
      rejected.push({ reason: "Entri temuan bukan objek.", raw: item });
      continue;
    }
    const obj = item as Record<string, unknown>;
    const themeTitle = String(obj.theme_title ?? "").trim();
    const issueDescription = String(obj.issue_description ?? "").trim();
    const dimensionCode = normalizeAspect(obj.dimension_code);

    if (!themeTitle || !issueDescription) {
      rejected.push({ reason: "Temuan ditolak karena theme_title atau issue_description kosong.", raw: item });
      continue;
    }
    if (!dimensionCode) {
      rejected.push({
        reason: `Kode aspek tidak valid (${String(obj.dimension_code ?? "")}); wajib O, P, K, L, B, N, atau X.`,
        raw: item,
      });
      continue;
    }

    const secRaw = obj.secondary_dimension ? normalizeAspect(obj.secondary_dimension) : null;
    const secondaryDimension = secRaw && secRaw !== dimensionCode ? secRaw : null;

    const combinedNarrative = `${issueDescription} ${String(obj.preliminary_hypothesis ?? "")}`;
    if (PROHIBITED_CLAIM_RE.test(combinedNarrative)) {
      rejected.push({
        reason: "Temuan ditolak karena memuat klaim terlarang (jumlah pegawai, mayoritas/minoritas, atau durasi tanpa timestamp).",
        raw: item,
      });
      continue;
    }

    const rawEvidence = Array.isArray(obj.evidence_quotes) ? obj.evidence_quotes : [];
    const verifiedEvidence: System1EvidenceQuote[] = [];
    for (const q of rawEvidence) {
      const valid = verifyQuoteAgainstSegments(q, segmentMap, chunkSegments);
      if (valid) verifiedEvidence.push(valid);
    }

    if (verifiedEvidence.length === 0) {
      rejected.push({
        reason: "Temuan ditolak karena tidak memiliki kutipan exact substring yang valid dari transkrip.",
        raw: item,
      });
      continue;
    }

    const rawContradicting = Array.isArray(obj.contradicting_quotes) ? obj.contradicting_quotes : [];
    const verifiedContradicting: System1EvidenceQuote[] = [];
    for (const q of rawContradicting) {
      const valid = verifyQuoteAgainstSegments(q, segmentMap, chunkSegments);
      if (valid) verifiedContradicting.push(valid);
    }

    const sourceSegmentRefs = Array.from(
      new Set([
        ...verifiedEvidence.map((e) => e.segmentSeq),
        ...verifiedContradicting.map((c) => c.segmentSeq),
      ])
    ).sort((a, b) => a - b);

    accepted.push({
      themeTitle,
      subtheme: obj.subtheme ? String(obj.subtheme).trim() || null : null,
      dimensionCode,
      secondaryDimension,
      isSdmAuthority: obj.is_sdm_authority !== false,
      issueDescription,
      employeeExperience: String(obj.employee_experience ?? "").trim(),
      expressedExpectation: String(obj.expressed_expectation ?? "").trim(),
      proposedImprovement: obj.proposed_improvement
        ? String(obj.proposed_improvement).trim() || null
        : null,
      preliminaryHypothesis:
        String(obj.preliminary_hypothesis ?? "").trim() ||
        `Perlu pengujian lebih lanjut pada aspek ${dimensionCode} terkait ${themeTitle}.`,
      evidenceQuotes: verifiedEvidence,
      contradictingQuotes: verifiedContradicting,
      sourceSegmentRefs,
      evidenceStrength: normalizeStrength(obj.evidence_strength),
      analyticalConfidence: normalizeConfidence(obj.analytical_confidence),
      uncertaintyNotes: obj.uncertainty_notes
        ? String(obj.uncertainty_notes).trim() || null
        : null,
      discussionDepth: normalizeDepth(obj.discussion_depth),
      findingStatus: "DRAF",
    });
  }

  return { accepted, rejected };
}
