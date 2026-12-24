/**
 * Strict validator for System 2 JSON output.
 * - Verifies exact substring quotes against source transcript segments
 * - Enforces anti-confirmation-bias guard (TERVERIFIKASI cannot rest on 1 weak quote)
 * - Forces BELUM_DAPAT_DINILAI when no triangulation dataset is available
 * - Rejects automated HR/personnel decisions (PHK, sanksi, promosi, mutasi individu)
 */

import type {
  AnalyticalConfidence,
  AspectCode,
  EvidenceStrength,
  RecommendationHorizon,
  System1EvidenceQuote,
  System2CrossDimensionLink,
  System2RecommendationItem,
  System2VerificationItem,
  TranscriptSegmentInput,
  TriangulationStatus,
  VerificationStatus,
} from "./fgd-ai-v2-types";

const VALID_ASPECTS = new Set<AspectCode>(["O", "P", "K", "L", "B", "N", "X"]);
const VALID_VERIFICATION_STATUS = new Set<VerificationStatus>([
  "TERVERIFIKASI",
  "TERBANTAH",
  "PARSIAL",
  "PERLU_DATA_TAMBAHAN",
]);
const VALID_TRIANGULATION_STATUS = new Set<TriangulationStatus>([
  "MENGUATKAN",
  "TIDAK_KONSISTEN",
  "NETRAL",
  "BELUM_DAPAT_DINILAI",
]);
const VALID_HORIZONS = new Set<RecommendationHorizon>([
  "QUICK_WIN",
  "PROSES_KEBIJAKAN",
  "JANGKA_MENENGAH",
  "STRATEGIS",
]);

const AUTOMATED_HR_DECISION_RE =
  /\b(rekomendasi\s+(?:phk|pemecatan|sanksi\s+disiplin|surat\s+peringatan|promosi\s+individu|mutasi\s+pegawai\s+tertentu)|berhentikan\s+pegawai)\b/i;

export interface System2ValidationResult {
  accepted: System2VerificationItem[];
  rejected: Array<{ reason: string; raw: unknown }>;
}

function verifyQuotes(
  rawList: unknown,
  segmentMap: Map<number, TranscriptSegmentInput>,
  allSegments: TranscriptSegmentInput[]
): System1EvidenceQuote[] {
  if (!Array.isArray(rawList)) return [];
  const verified: System1EvidenceQuote[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const quoteText = String(obj.quote_text ?? "").trim();
    if (quoteText.length < 8) continue;

    const seq = Number(obj.segment_seq ?? 0);
    if (seq > 0 && segmentMap.get(seq)?.text.includes(quoteText)) {
      verified.push({ segmentSeq: seq, quoteText });
      continue;
    }
    const found = allSegments.find((s) => s.text.includes(quoteText));
    if (found) {
      verified.push({ segmentSeq: found.seq, quoteText });
    }
  }
  return verified;
}

function normalizeStrength(val: unknown): EvidenceStrength {
  const s = String(val ?? "SEDANG").trim().toUpperCase();
  return s === "KUAT" || s === "LEMAH" ? s : "SEDANG";
}

function normalizeConfidence(val: unknown): AnalyticalConfidence {
  const s = String(val ?? "SEDANG").trim().toUpperCase();
  return s === "TINGGI" || s === "RENDAH" ? s : "SEDANG";
}

function normalizePriorityLevel(val: unknown): "TINGGI" | "SEDANG" | "RENDAH" {
  const s = String(val ?? "SEDANG").trim().toUpperCase();
  return s === "TINGGI" || s === "RENDAH" ? s : "SEDANG";
}

/**
 * Validates raw System 2 JSON output against full transcript segments and triangulation availability.
 */
export function validateSystem2Output(
  rawJsonText: string,
  allSegments: TranscriptSegmentInput[],
  hasTriangulationData: boolean
): System2ValidationResult {
  const accepted: System2VerificationItem[] = [];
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
      rejected: [{ reason: "Keluaran System 2 bukan JSON valid.", raw: rawJsonText }],
    };
  }

  const items = Array.isArray(parsed) ? parsed : [parsed];
  const segmentMap = new Map<number, TranscriptSegmentInput>(
    allSegments.map((s) => [s.seq, s])
  );

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    if (!item || typeof item !== "object") {
      rejected.push({ reason: "Entri System 2 bukan objek.", raw: item });
      continue;
    }
    const obj = item as Record<string, unknown>;
    const aspectRaw = String(obj.aspect_code ?? "").trim().toUpperCase() as AspectCode;
    const aspectCode: AspectCode = VALID_ASPECTS.has(aspectRaw) ? aspectRaw : "X";
    const themeLabel = String(obj.theme_label ?? "").trim();
    const hypothesisText = String(obj.hypothesis_text ?? "").trim();

    if (!themeLabel || !hypothesisText) {
      rejected.push({
        reason: "Entri System 2 ditolak karena theme_label atau hypothesis_text kosong.",
        raw: item,
      });
      continue;
    }

    const statusRaw = String(obj.verification_status ?? "PERLU_DATA_TAMBAHAN")
      .trim()
      .toUpperCase() as VerificationStatus;
    let verificationStatus: VerificationStatus = VALID_VERIFICATION_STATUS.has(statusRaw)
      ? statusRaw
      : "PERLU_DATA_TAMBAHAN";

    const evidenceStrength = normalizeStrength(obj.evidence_strength);
    const analyticalConfidence = normalizeConfidence(obj.analytical_confidence);

    const supportingEvidence = verifyQuotes(obj.supporting_evidence, segmentMap, allSegments);
    const contradictingEvidence = verifyQuotes(obj.contradicting_evidence, segmentMap, allSegments);
    const contextualEvidence = verifyQuotes(obj.contextual_evidence, segmentMap, allSegments);

    // Anti-confirmation-bias & minimum-evidence guard
    let limitationNotes = obj.limitation_notes ? String(obj.limitation_notes).trim() || null : null;
    if (
      verificationStatus === "TERVERIFIKASI" &&
      (supportingEvidence.length === 0 || (supportingEvidence.length === 1 && evidenceStrength === "LEMAH"))
    ) {
      verificationStatus = supportingEvidence.length === 0 ? "PERLU_DATA_TAMBAHAN" : "PARSIAL";
      const guardNote =
        "Status diturunkan otomatis: TERVERIFIKASI membutuhkan lebih dari satu bukti lemah.";
      limitationNotes = limitationNotes ? `${limitationNotes} | ${guardNote}` : guardNote;
    }

    if (
      verificationStatus === "TERBANTAH" &&
      contradictingEvidence.length === 0
    ) {
      verificationStatus = "PERLU_DATA_TAMBAHAN";
      const guardNote =
        "Status TERBANTAH diturunkan karena kutipan bukti penyangkal tidak ditemukan persis di transkrip.";
      limitationNotes = limitationNotes ? `${limitationNotes} | ${guardNote}` : guardNote;
    }

    const rawRca = (obj.rca as Record<string, unknown>) || {};
    const causalFactors = Array.isArray(rawRca.causal_factors)
      ? rawRca.causal_factors
          .filter((cf) => cf && typeof cf === "object")
          .map((cf) => {
            const c = cf as Record<string, unknown>;
            const evStatus: "DIDUKUNG_BUKTI" | "HIPOTESIS" =
              String(c.evidence_status || "").toUpperCase() === "DIDUKUNG_BUKTI"
                ? "DIDUKUNG_BUKTI"
                : "HIPOTESIS";
            return {
              factor: String(c.factor ?? "").trim(),
              evidenceStatus: evStatus,
            };
          })
          .filter((cf) => cf.factor.length > 0)
      : [];

    const potentialRootCauses = Array.isArray(rawRca.potential_root_causes)
      ? rawRca.potential_root_causes.map((s) => String(s ?? "").trim()).filter(Boolean)
      : [];

    const certaintyRaw = String(rawRca.certainty_status ?? "").toUpperCase();
    const certaintyStatus: "TERIDENTIFIKASI" | "BELUM_DAPAT_DIPASTIKAN" =
      certaintyRaw === "TERIDENTIFIKASI" && potentialRootCauses.length > 0
        ? "TERIDENTIFIKASI"
        : "BELUM_DAPAT_DIPASTIKAN";

    const rawCross = Array.isArray(obj.cross_dimensions) ? obj.cross_dimensions : [];
    const crossDimensions: System2CrossDimensionLink[] = rawCross
      .filter((cd) => cd && typeof cd === "object")
      .map((cd) => {
        const c = cd as Record<string, unknown>;
        const fromA = String(c.from_aspect ?? aspectCode).toUpperCase() as AspectCode;
        const toA = String(c.to_aspect ?? "X").toUpperCase() as AspectCode;
        const linkRaw = String(c.link_type ?? "BELUM_DAPAT_DISIMPULKAN").toUpperCase();
        const linkType: System2CrossDimensionLink["linkType"] =
          linkRaw === "EKSPLISIT_FGD" || linkRaw === "POLA_BUKTI"
            ? linkRaw
            : "BELUM_DAPAT_DISIMPULKAN";
        return {
          fromAspect: VALID_ASPECTS.has(fromA) ? fromA : aspectCode,
          toAspect: VALID_ASPECTS.has(toA) ? toA : "X",
          linkType,
          explanation: String(c.explanation ?? "").trim(),
        };
      })
      .filter((cd) => cd.explanation.length > 0);

    const rawTri = (obj.triangulation as Record<string, unknown>) || {};
    const triStatusRaw = String(rawTri.status ?? "BELUM_DAPAT_DINILAI")
      .trim()
      .toUpperCase() as TriangulationStatus;
    const triStatus: TriangulationStatus = !hasTriangulationData
      ? "BELUM_DAPAT_DINILAI"
      : VALID_TRIANGULATION_STATUS.has(triStatusRaw)
      ? triStatusRaw
      : "BELUM_DAPAT_DINILAI";

    const rawRecs = Array.isArray(obj.recommendations) ? obj.recommendations : [];
    const recommendations: System2RecommendationItem[] = [];
    for (let rIdx = 0; rIdx < rawRecs.length; rIdx++) {
      const rec = rawRecs[rIdx];
      if (!rec || typeof rec !== "object") continue;
      const r = rec as Record<string, unknown>;
      const action = String(r.action ?? "").trim();
      if (!action) continue;
      if (AUTOMATED_HR_DECISION_RE.test(action)) {
        rejected.push({
          reason: "Rekomendasi ditolak karena mengarah pada keputusan kepegawaian otomatis.",
          raw: rec,
        });
        continue;
      }
      const horizonRaw = String(r.horizon ?? "PROSES_KEBIJAKAN")
        .trim()
        .toUpperCase() as RecommendationHorizon;
      recommendations.push({
        recommendationId: String(r.recommendation_id ?? `REC-${idx + 1}-${rIdx + 1}`).trim(),
        horizon: VALID_HORIZONS.has(horizonRaw) ? horizonRaw : "PROSES_KEBIJAKAN",
        action,
        goal: String(r.goal ?? "").trim(),
        responsibleParty: String(r.responsible_party ?? "Perlu penetapan unit berwenang").trim(),
        isSdmAuthority: r.is_sdm_authority !== false,
        priority: normalizePriorityLevel(r.priority),
        urgency: normalizePriorityLevel(r.urgency),
        riskIfIgnored: String(r.risk_if_ignored ?? "").trim(),
        successIndicator: String(r.success_indicator ?? "").trim(),
        additionalDataNeeded: r.additional_data_needed
          ? String(r.additional_data_needed).trim() || null
          : null,
      });
    }

    const sourceSegmentRefs = Array.from(
      new Set([
        ...supportingEvidence.map((q) => q.segmentSeq),
        ...contradictingEvidence.map((q) => q.segmentSeq),
        ...contextualEvidence.map((q) => q.segmentSeq),
      ])
    ).sort((a, b) => a - b);

    const originRaw = String(obj.origin_layer ?? "SYSTEM_1").trim().toUpperCase();
    const originLayer = originRaw === "SYSTEM_2_NEW" ? "SYSTEM_2_NEW" : "SYSTEM_1";

    accepted.push({
      hypothesisId: String(obj.hypothesis_id ?? `H-${idx + 1}`).trim(),
      system1FindingId:
        originLayer === "SYSTEM_2_NEW"
          ? null
          : Number(obj.system1_finding_id || 0) || null,
      originLayer,
      aspectCode,
      themeLabel,
      hypothesisText,
      verificationStatus,
      evidenceStrength,
      analyticalConfidence,
      supportingEvidence,
      contradictingEvidence,
      contextualEvidence,
      sourceSegmentRefs,
      verificationReason: String(obj.verification_reason ?? "").trim(),
      limitationNotes,
      factsVsInterpretation: String(obj.facts_vs_interpretation ?? "").trim(),
      rca: {
        symptoms: Array.isArray(rawRca.symptoms)
          ? rawRca.symptoms.map((s) => String(s ?? "").trim()).filter(Boolean)
          : [],
        causalFactors,
        potentialRootCauses,
        certaintyStatus,
        isSdmAuthority: rawRca.is_sdm_authority !== false,
        nonSdmAuthorityNote: rawRca.non_sdm_authority_note
          ? String(rawRca.non_sdm_authority_note).trim() || null
          : null,
      },
      crossDimensions,
      triangulation: {
        status: triStatus,
        sourceLabel: String(rawTri.source_label ?? (hasTriangulationData ? "Survei CSI Putaran 1" : "Tidak tersedia")).trim(),
        periodLabel: String(rawTri.period_label ?? "-").trim(),
        indicatorDefinition: String(rawTri.indicator_definition ?? "-").trim(),
        comparisonNotes: String(
          hasTriangulationData
            ? rawTri.comparison_notes ?? ""
            : "Data triangulasi CSI/KPI tidak tersedia; analisis diselesaikan berbasis bukti FGD."
        ).trim(),
        limitations: String(rawTri.limitations ?? "Data agregat tidak menunjukkan kausalitas langsung.").trim(),
      },
      recommendations,
      humanReviewStatus: "DRAF",
    });
  }

  return { accepted, rejected };
}
