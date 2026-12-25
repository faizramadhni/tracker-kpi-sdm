/**
 * Pure Deterministic Native System 2 Engine (Tahap B, v1.0-native-s2).
 *
 * Methodological invariants:
 * - Never calls external AI APIs or re-invokes S1 classifier as independent confirmation.
 * - Scans 100% of anonymized source segments with complementary S2 rules.
 * - Distinguishes temporal shifts ("dulu ... sekarang/sejak ..."), spatial differences ("gedung 1 vs gedung 2"),
 *   facilitator prompts, equipment/title false positives, and true same-object contradictions.
 * - Validates every quote with exact substring matching against source segments.
 * - Separates symptom, quoted impact, possible cause, missing info, follow-up questions,
 *   participant proposals vs rule-based suggestions, and SDM/NON_SDM/PERLU_KONFIRMASI authority.
 */

import type { AspectCode } from "./fgd-ai-v2-types";
import type { ReconciledNativeTheme } from "./fgd-native-reconciler";
import {
  buildCsiSnapshotForFingerprint,
  triangulateNativeTopic,
  type NativeTriangulationResult,
} from "./fgd-native-system2-triangulation";
import type {
  NativeS2TriangulationStatus,
  NativeS2VerificationStatus,
  NativeSystem2EvidenceRef,
  NativeSystem2Input,
  NativeSystem2Output,
} from "./fgd-native-system2-contract";
import { validateCandidateEvidenceAgainstSegments } from "./fgd-transcript-analyzer";

export const NATIVE_S2_ENGINE_VERSION = "v1.1-native-s2";

export interface ComplementaryS2Signal {
  signalId: string;
  segmentSeq: number;
  aspectCode: AspectCode;
  canonicalTopicId: string;
  themeName: string;
  polarity: "PROBLEM" | "POSITIVE" | "EXPECTATION" | "SUGGESTION" | "UNCERTAIN" | "HISTORICAL_RESOLVED" | "NO_COMPLAINT_ONLY";
  ruleCode: string;
  objectLabel: string;
  temporalTag: "CURRENT" | "HISTORICAL_RESOLVED" | "MIXED_TIME" | "UNSPECIFIED";
  spatialTag: string | null;
  sourceQuote: string;
  isFacilitatorPrompt: boolean;
  linkedSurveyItems: string[];
  authority: "SDM" | "NON_SDM" | "PERLU_KONFIRMASI";
}

export interface NativeSystem2VerificationDetail {
  verificationId: string;
  originLayer: "NATIVE_SYSTEM_1" | "NATIVE_SYSTEM_2_COMPLEMENTARY";
  canonicalTopicId: string;
  aspectCode: AspectCode;
  themeName: string;
  s1DominantType: string | null;
  s2Direction: "PROBLEM" | "POSITIVE" | "MIXED" | "HISTORICAL_RESOLVED" | "NO_COMPLAINT_ONLY" | "NEUTRAL" | "UNCERTAIN" | "SUGGESTION" | "EXPECTATION";
  preservedClaimTypes: Array<"PROBLEM" | "POSITIVE" | "SUGGESTION" | "EXPECTATION" | "NEUTRAL" | "UNCERTAIN">;
  droppedClaimsWithReason: Array<{ claimType: string; reason: string }>;
  verificationStatus: NativeS2VerificationStatus;
  contradictionResolution:
    | "NONE"
    | "TRUE_CONTRADICTION"
    | "DIFFERENT_LOCATION"
    | "TEMPORAL_IMPROVEMENT"
    | "DIFFERENT_OBJECT";
  supportingEvidence: NativeSystem2EvidenceRef[];
  contradictingEvidence: NativeSystem2EvidenceRef[];
  contextualEvidence: NativeSystem2EvidenceRef[];
  sourceSegmentRefs: number[];
  sharedEvidenceGroupIds: string[];
  triangulation: NativeTriangulationResult;
  triangulationStatus: NativeS2TriangulationStatus;
  rca: {
    symptom: string;
    quotedImpact: string | null;
    possibleCause: string;
    missingInformation: string[];
    followUpQuestions: string[];
    participantProposals: string[];
    ruleBasedSuggestions: string[];
  };
  authority: "SDM" | "NON_SDM" | "PERLU_KONFIRMASI";
  needsHumanReview: boolean;
  reviewReasons: string[];
  humanReviewStatus: "DRAF";
}

export interface NativeSystem2RunResult extends NativeSystem2Output {
  sourceLock: {
    sessionId: number;
    transcriptId: number;
    transcriptVersion: number;
    nativeRunId: number | null;
    nativeRunVersion: number | null;
    s1TaxonomyVersion: string;
    s1DictionaryVersion: string;
    s2EngineVersion: string;
    csiPeriodLabel: string;
    csiSnapshotHash?: string;
  };
  sourceCoverage: {
    totalSegments: number;
    scannedSegments: number;
    facilitatorPromptSegments: number;
    missedSegmentsCount: number;
    completenessStatus: "COMPLETE" | "INCOMPLETE";
  };
  verificationsDetailed: NativeSystem2VerificationDetail[];
}

const FACILITATOR_PROMPT_RE =
  /\b(?:silakan\s+tulis|kartu\s+biru|kartu\s+kuning|kartu\s+hijau|masukkan\s+ke\s+kotak|daftar\s+hadir|doa\s+bersama|terima\s+kasih\s+atas\s+kehadirannya|peserta\s+duduk|sesi\s+diskusi\s+ditutup|rapat\s+dimulai\s+pukul)\b/i;

const PHYSICAL_EQUIPMENT_RE =
  /\b(?:proyektor|mesin\s+fotokopi|printer|kipas\s+angin|ac\s+ruangan|lampu|lampunya|ventilasi|atap|ruang\s+guru|ruang\s+pelatihan|ruangan)\b/i;

const EQUIPMENT_FAULT_RE =
  /\b(?:rusak|mati|redup|panas|pengap|bocor|sempit|kurang|macet)\b/i;

const HISTORICAL_RESOLUTION_RE =
  /\b(?:dulu|dahulu)\b[\s\S]*\b(?:sejak|sekarang|kini)\b[\s\S]*\b(?:berjalan\s+baik|teratur|lancar|lebih\s+adil|membaik|tidak\s+.*lagi|tepat\s+waktu)\b/i;

const SPATIAL_MARKER_RE = /\b(gedung\s+(?:pertama|kedua|baru|lama|\d+)|lantai\s+\w+|unit\s+\w+|kampus\s+\w+)\b/gi;

function extractSpatialTags(text: string): string[] {
  const matches = text.match(SPATIAL_MARKER_RE) || [];
  return Array.from(new Set(matches.map((m) => m.trim().toLowerCase())));
}

function scanSegmentComplementary(
  seq: number,
  sourceText: string
): { isFacilitator: boolean; signals: ComplementaryS2Signal[] } {
  const trimmed = sourceText.trim();
  if (!trimmed) return { isFacilitator: false, signals: [] };

  if (FACILITATOR_PROMPT_RE.test(trimmed)) {
    return { isFacilitator: true, signals: [] };
  }

  const low = trimmed.normalize("NFC").toLowerCase();
  const signals: ComplementaryS2Signal[] = [];
  const spatialTags = extractSpatialTags(trimmed);
  const spatialTag = spatialTags.length > 0 ? spatialTags.join(" vs ") : null;

  // 1. Historical resolution detection ("Dulu ... Sejak/Sekarang ... berjalan baik/tepat waktu/lebih adil")
  if (HISTORICAL_RESOLUTION_RE.test(low)) {
    const aspect: AspectCode = /\b(?:pelatihan|diklat|workshop)\b/i.test(low)
      ? "K"
      : /\b(?:insentif|gaji|tunjangan)\b/i.test(low)
      ? "B"
      : /\b(?:pembagian\s+tugas|beban|piket)\b/i.test(low)
      ? "P"
      : "O";
    const topicId =
      aspect === "K" ? "K-01" : aspect === "B" ? "B-02" : aspect === "P" ? "P-02" : "O-01";
    signals.push({
      signalId: `S2-HIST-${seq}`,
      segmentSeq: seq,
      aspectCode: aspect,
      canonicalTopicId: topicId,
      themeName:
        aspect === "K"
          ? "Pelatihan & Pembelajaran"
          : aspect === "B"
          ? "Tunjangan & Insentif"
          : aspect === "P"
          ? "Distribusi Pekerjaan"
          : "Tata Kelola & Kebijakan",
      polarity: "HISTORICAL_RESOLVED",
      ruleCode: "S2_TEMPORAL_RESOLUTION",
      objectLabel: aspect === "K" ? "pelatihan" : aspect === "B" ? "insentif" : "pembagian tugas",
      temporalTag: "HISTORICAL_RESOLVED",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: aspect === "K" ? ["Q11-Q15"] : aspect === "B" ? ["Q20-Q22"] : ["Q5-Q10"],
      authority: "SDM",
    });
  }

  // 2. Physical equipment fault during culture/socialization event ("proyektor rusak saat sosialisasi budaya")
  if (PHYSICAL_EQUIPMENT_RE.test(low) && EQUIPMENT_FAULT_RE.test(low)) {
    signals.push({
      signalId: `S2-EQUIP-${seq}`,
      segmentSeq: seq,
      aspectCode: "L",
      canonicalTopicId: "L-01",
      themeName: "Fasilitas Kerja & Sarana Fisik",
      polarity: "PROBLEM",
      ruleCode: "S2_PHYSICAL_OBJECT_CHECK",
      objectLabel: (low.match(PHYSICAL_EQUIPMENT_RE)?.[0] || "fasilitas fisik").trim(),
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q8", "Q19"],
      authority: "NON_SDM",
    });
  }

  // 3. No-complaint phrasing ("tidak ada masalah", "tidak ada kendala", "ndak ado masalah") -> NO_COMPLAINT_ONLY (not high praise!)
  if (
    /\b(?:tidak\s+ada\s+masalah|tidak\s+ada\s+kendala|ndak\s+ado\s+masalah|indak\s+ado\s+masalah)\b/i.test(low)
  ) {
    const isSalary = /\b(?:gaji|tunjangan|slip|pembayaran)\b/i.test(low);
    const salaryItems = /\btunjangan\b/i.test(low)
      ? ["Q21"]
      : /\b(?:slip|pembayaran|kebijakan|sistem)\b/i.test(low)
      ? ["Q22"]
      : ["Q20"];
    signals.push({
      signalId: `S2-NOCOMP-${seq}`,
      segmentSeq: seq,
      aspectCode: isSalary ? "B" : "O",
      canonicalTopicId: isSalary ? (/\btunjangan\b/i.test(low) ? "B-02" : "B-01") : "O-01",
      themeName: isSalary ? "Gaji & Ketepatan Pembayaran" : "Komunikasi & Kebijakan",
      polarity: "NO_COMPLAINT_ONLY",
      ruleCode: "S2_NO_COMPLAINT_NOT_PRAISE",
      objectLabel: isSalary ? "gaji/tunjangan" : "kebijakan",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: isSalary ? salaryItems : ["Q1-Q4"],
      authority: "SDM",
    });
  }

  // 4. Masked problem after "melainkan" or unmet promised info ("sudah dijanjikan" + "belum tersedia")
  if (/\bmelainkan\b/i.test(low) || (/\bsudah\s+dijanjikan\b/i.test(low) && /\bbelum\b/i.test(low))) {
    const isTime = /\bwaktu\s+istirahat\b/i.test(low);
    const isTunj = /\btunjangan\b/i.test(low);
    signals.push({
      signalId: `S2-MASKED-${seq}`,
      segmentSeq: seq,
      aspectCode: isTime ? "P" : isTunj ? "B" : "O",
      canonicalTopicId: isTime ? "P-05" : isTunj ? "B-02" : "O-01",
      themeName: isTime
        ? "Keseimbangan Kerja & Waktu"
        : isTunj
        ? "Tunjangan, Insentif & Penghargaan"
        : "Komunikasi Kebijakan",
      polarity: "PROBLEM",
      ruleCode: "S2_MASKED_CLAUSE_PROBLEM",
      objectLabel: isTime ? "waktu istirahat" : isTunj ? "informasi tunjangan" : "kebijakan",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: isTime ? ["Q5-Q10"] : isTunj ? ["Q21"] : ["Q1-Q4"],
      authority: "SDM",
    });
  }

  // 5. Complementary O (Organization: Q3 pride, fair treatment, policy delivery)
  if (
    (/\b(?:ambo\s+bangga|bangga\s+menyebut|memperlakukan\s+saya\s+dengan\s+baik)\b/i.test(low)) &&
    !/\bdakwah\b|\bislam\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-O-PRIDE-${seq}`,
      segmentSeq: seq,
      aspectCode: "O",
      canonicalTopicId: "O-04",
      themeName: "Keadilan & Kebanggaan Organisasi",
      polarity: "POSITIVE",
      ruleCode: "S2_ORG_PRIDE_TREATMENT",
      objectLabel: "perlakuan & kebanggaan organisasi",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q3"],
      authority: "SDM",
    });
  }

  // 6. Complementary N (Q23 org future, Q24 implied grit without "daya juang", Q25 values practiced vs ignored)
  if (
    /\b(?:yayasan|lembaga)\b/i.test(low) &&
    /\b(?:optimis\s+masa\s+depan|cerah|tumbuh\s+untuk\s+waktu\s+yang\s+panjang|tetap\s+maju|ka\s+makin\s+maju)\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-N-Q23-POS-${seq}`,
      segmentSeq: seq,
      aspectCode: "N",
      canonicalTopicId: "N-01",
      themeName: "Komitmen Organisasi & Optimisme Masa Depan",
      polarity: "POSITIVE",
      ruleCode: "S2_N_Q23_OPTIMISM",
      objectLabel: "masa depan yayasan",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q23"],
      authority: "SDM",
    });
  } else if (
    /\b(?:yayasan|lembaga)\b/i.test(low) &&
    /\b(?:pesimis|tidak\s+mampu\s+bertahan|keyakinan\s+itu\s+sudah\s+hilang)\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-N-Q23-NEG-${seq}`,
      segmentSeq: seq,
      aspectCode: "N",
      canonicalTopicId: "N-01",
      themeName: "Komitmen Organisasi & Optimisme Masa Depan",
      polarity: "PROBLEM",
      ruleCode: "S2_N_Q23_PESSIMISM",
      objectLabel: "keyakinan masa depan lembaga",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q23"],
      authority: "SDM",
    });
  }

  // Q24 implied grit ("terus mencari jalan", "tetap berjuang", "tetap kuat dalam keadaan sulit") vs giving up ("berhenti berusaha", "langsung menyerah", "daya juang ... lemah")
  if (
    /\b(?:terus\s+mencari\s+jalan|tetap\s+berjuang|tetap\s+kuat\s+dalam\s+keadaan\s+sulit)\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-N-Q24-POS-${seq}`,
      segmentSeq: seq,
      aspectCode: "N",
      canonicalTopicId: "N-01",
      themeName: "Komitmen & Daya Juang Bersama",
      polarity: "POSITIVE",
      ruleCode: "S2_N_Q24_IMPLIED_GRIT",
      objectLabel: "daya juang tim",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q24"],
      authority: "SDM",
    });
  } else if (
    /\b(?:berhenti\s+berusaha|langsung\s+menyerah|daya\s+juang\s+.*\blemah)\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-N-Q24-NEG-${seq}`,
      segmentSeq: seq,
      aspectCode: "N",
      canonicalTopicId: "N-01",
      themeName: "Komitmen & Daya Juang Bersama",
      polarity: "PROBLEM",
      ruleCode: "S2_N_Q24_LOW_GRIT",
      objectLabel: "daya juang tim",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q24"],
      authority: "SDM",
    });
  }

  // Q25 value application ("amanah ... terlihat", "ramah ... sudah diterapkan", "kejujuran ... praktikkan") vs gap ("amanah ... alun dipraktikkan", "ramah ... belum terlihat", "peduli ... diabaikan")
  if (
    /\b(?:amanah|ramah|jujur|kejujuran|peduli)\b/i.test(low) &&
    /\b(?:praktikkan|sudah\s+diterapkan|terlihat\s+saat|mulai\s+terlihat)\b/i.test(low) &&
    !/\bbelum\s+terlihat\b|\balun\b|\bdiabaikan\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-N-Q25-POS-${seq}`,
      segmentSeq: seq,
      aspectCode: "N",
      canonicalTopicId: "N-02",
      themeName: "Penerapan Nilai & Budaya Kerja",
      polarity: "POSITIVE",
      ruleCode: "S2_N_Q25_VALUE_PRACTICED",
      objectLabel: "penerapan nilai",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q25"],
      authority: "SDM",
    });
  } else if (
    /\b(?:amanah|ramah|jujur|kejujuran|peduli)\b/i.test(low) &&
    /\b(?:alun\s+dipraktikkan|belum\s+terlihat|sering\s+diabaikan|diabaikan)\b/i.test(low)
  ) {
    signals.push({
      signalId: `S2-N-Q25-NEG-${seq}`,
      segmentSeq: seq,
      aspectCode: "N",
      canonicalTopicId: "N-02",
      themeName: "Penerapan Nilai & Budaya Kerja",
      polarity: "PROBLEM",
      ruleCode: "S2_N_Q25_VALUE_GAP",
      objectLabel: "penerapan nilai",
      temporalTag: "CURRENT",
      spatialTag,
      sourceQuote: trimmed,
      isFacilitatorPrompt: false,
      linkedSurveyItems: ["Q25"],
      authority: "SDM",
    });
  }

  return { isFacilitator: false, signals };
}

function toEvidenceRef(
  seq: number,
  quote: string,
  segments: Array<{ seq: number; text: string }>
): NativeSystem2EvidenceRef {
  const check = validateCandidateEvidenceAgainstSegments(quote, [seq], segments);
  return {
    segmentSeq: seq,
    sourceQuote: quote,
    exactSubstringVerified: check.valid,
  };
}

function inferAuthority(
  aspectCode: AspectCode,
  themeName: string,
  defaultSdm: boolean
): "SDM" | "NON_SDM" | "PERLU_KONFIRMASI" {
  const low = themeName.toLowerCase();
  if (aspectCode === "L" && /\b(?:fasilitas|ruang|gedung|parkir|internet|wifi|proyektor|kipas|ac)\b/.test(low)) {
    return "NON_SDM";
  }
  if (aspectCode === "X") return "NON_SDM";
  if (aspectCode === "O" && /\b(?:koordinasi|tata\s+kelola|struktur|sop)\b/.test(low)) {
    return "PERLU_KONFIRMASI";
  }
  return defaultSdm ? "SDM" : "PERLU_KONFIRMASI";
}

function extractImpactIfQuoted(quotes: string[]): string | null {
  for (const q of quotes) {
    const m = q.match(/\b(?:sehingga|akibatnya|membuat)\s+([^.;]+)/i);
    if (m) return m[1].trim();
  }
  return null;
}

export function runNativeSystem2(input: NativeSystem2Input): NativeSystem2RunResult {
  const orderedSegs = [...input.anonymizedSegments].sort((a, b) => a.seq - b.seq);
  let facilitatorPromptSegments = 0;
  const allSignals: ComplementaryS2Signal[] = [];

  for (const seg of orderedSegs) {
    const res = scanSegmentComplementary(seg.seq, seg.text);
    if (res.isFacilitator) facilitatorPromptSegments += 1;
    allSignals.push(...res.signals);
  }

  const signalsByTopic = new Map<string, ComplementaryS2Signal[]>();
  for (const sig of allSignals) {
    const arr = signalsByTopic.get(sig.canonicalTopicId) || [];
    arr.push(sig);
    signalsByTopic.set(sig.canonicalTopicId, arr);
  }

  const verificationsDetailed: NativeSystem2VerificationDetail[] = [];
  const handledTopics = new Set<string>();

  // 1. Independently verify every S1 reconciled theme
  for (const s1Theme of input.nativeSystem1Result.reconciledThemes) {
    handledTopics.add(s1Theme.canonicalTopicId);
    const compSignals = signalsByTopic.get(s1Theme.canonicalTopicId) || [];
    const segSet = new Set(s1Theme.sourceSegmentRefs);
    const segSignals = allSignals.filter((s) => segSet.has(s.segmentSeq));

    const supportingEvidence: NativeSystem2EvidenceRef[] = [];
    const contradictingEvidence: NativeSystem2EvidenceRef[] = [];
    const contextualEvidence: NativeSystem2EvidenceRef[] = [];

    // Verify all S1 quotes as exact substrings
    for (const q of s1Theme.allEvidenceQuotes) {
      const ref = toEvidenceRef(q.segmentSeq, q.sourceQuote, orderedSegs);
      if (!ref.exactSubstringVerified) continue;
      if (q.statementType === "PROBLEM" || q.statementType === "POSITIVE" || q.statementType === "SUGGESTION" || q.statementType === "EXPECTATION") {
        if (s1Theme.dominantStatementType === "PROBLEM" && q.statementType === "POSITIVE") {
          contradictingEvidence.push(ref);
        } else if (s1Theme.dominantStatementType === "POSITIVE" && q.statementType === "PROBLEM") {
          contradictingEvidence.push(ref);
        } else {
          supportingEvidence.push(ref);
        }
      } else {
        contextualEvidence.push(ref);
      }
    }

    // Merge complementary S2 signals for the same canonicalTopicId (e.g. projector caught by S2)
    for (const cs of compSignals) {
      const ref = toEvidenceRef(cs.segmentSeq, cs.sourceQuote, orderedSegs);
      if (!ref.exactSubstringVerified) continue;
      if (!supportingEvidence.some((e) => e.segmentSeq === ref.segmentSeq && e.sourceQuote === ref.sourceQuote)) {
        if (cs.polarity === "PROBLEM" || cs.polarity === "POSITIVE") {
          supportingEvidence.push(ref);
        } else {
          contextualEvidence.push(ref);
        }
      }
      if (!segSet.has(cs.segmentSeq)) {
        segSet.add(cs.segmentSeq);
      }
    }

    // Check complementary S2 signals on the same segments or topic
    const hasHistoricalResolved =
      compSignals.some((s) => s.polarity === "HISTORICAL_RESOLVED") ||
      segSignals.some((s) => s.ruleCode === "S2_TEMPORAL_RESOLUTION");
    const hasEquipmentInsteadOfCulture =
      s1Theme.aspectCode === "N" &&
      segSignals.some((s) => s.ruleCode === "S2_PHYSICAL_OBJECT_CHECK");
    const hasNoComplaintOnly =
      compSignals.some((s) => s.polarity === "NO_COMPLAINT_ONLY") &&
      s1Theme.positiveQuotes.every((pq) =>
        /\b(?:tidak\s+ada\s+masalah|tidak\s+ada\s+kendala|ndak\s+ado\s+masalah)\b/i.test(pq.sourceQuote)
      );

    // Spatial differentiation across quotes
    const allQuotesText = s1Theme.allEvidenceQuotes.map((q) => q.sourceQuote);
    const spatialMarkers = Array.from(
      new Set(allQuotesText.flatMap((t) => extractSpatialTags(t)))
    );

    let contradictionResolution: NativeSystem2VerificationDetail["contradictionResolution"] = "NONE";
    let verificationStatus: NativeS2VerificationStatus = "PERLU_DATA_TAMBAHAN";
    let s2Direction: NativeSystem2VerificationDetail["s2Direction"] =
      s1Theme.dominantStatementType === "PROBLEM"
        ? "PROBLEM"
        : s1Theme.dominantStatementType === "POSITIVE"
        ? "POSITIVE"
        : s1Theme.dominantStatementType === "SUGGESTION"
        ? "SUGGESTION"
        : s1Theme.dominantStatementType === "EXPECTATION"
        ? "EXPECTATION"
        : s1Theme.dominantStatementType === "NEUTRAL"
        ? "NEUTRAL"
        : "UNCERTAIN";

    const droppedClaimsWithReason: Array<{ claimType: string; reason: string }> = [];
    let preservedClaimTypes = [...s1Theme.statementTypes];

    const reviewReasons = [...s1Theme.reviewReasons];

    if (hasEquipmentInsteadOfCulture) {
      verificationStatus = "TERBANTAH";
      s2Direction = "UNCERTAIN";
      contradictionResolution = "DIFFERENT_OBJECT";
      reviewReasons.push("objek fisik rusak bukan isu nilai budaya");
      droppedClaimsWithReason.push(
        ...preservedClaimTypes.map((c) => ({
          claimType: c,
          reason: "TERBANTAH: objek fisik rusak bukan isu nilai budaya",
        }))
      );
      preservedClaimTypes = [];
    } else if (hasHistoricalResolved) {
      s2Direction = "HISTORICAL_RESOLVED";
      contradictionResolution = "TEMPORAL_IMPROVEMENT";
      verificationStatus = "PARSIAL";
      reviewReasons.push("riwayat masalah lama sudah membaik pada periode baru");
      // Preserve both historical problem and current positive if present
      if (!preservedClaimTypes.includes("POSITIVE")) preservedClaimTypes.push("POSITIVE");
    } else if (hasNoComplaintOnly && s1Theme.dominantStatementType === "POSITIVE") {
      s2Direction = "NO_COMPLAINT_ONLY";
      verificationStatus = "PARSIAL";
      reviewReasons.push("bebas keluhan tidak otomatis bermakna kepuasan tinggi");
      preservedClaimTypes = preservedClaimTypes.map((c) => (c === "POSITIVE" ? "NEUTRAL" : c));
    } else if (s1Theme.possibleContradiction) {
      if (spatialMarkers.length >= 2) {
        contradictionResolution = "DIFFERENT_LOCATION";
        verificationStatus = "PARSIAL";
        s2Direction = "MIXED";
        reviewReasons.push(`perbedaan lokasi (${spatialMarkers.join(" vs ")})`);
      } else {
        contradictionResolution = "TRUE_CONTRADICTION";
        verificationStatus = "PARSIAL";
        s2Direction = "MIXED";
        reviewReasons.push("terdapat bukti mendukung dan penyangkal pada objek yang sama");
      }
    } else if (supportingEvidence.length > 0 && contradictingEvidence.length === 0) {
      if (s1Theme.classificationStrength === "REVIEW_REQUIRED" || s1Theme.classificationStrength === "WEAK") {
        verificationStatus = "PERLU_DATA_TAMBAHAN";
      } else {
        verificationStatus = "TERVERIFIKASI";
      }
    } else if (contradictingEvidence.length > 0 && supportingEvidence.length === 0) {
      verificationStatus = "TERBANTAH";
    }

    const triPolarity: "PROBLEM" | "POSITIVE" | "MIXED" | "UNCERTAIN" =
      s2Direction === "PROBLEM"
        ? "PROBLEM"
        : s2Direction === "POSITIVE"
        ? "POSITIVE"
        : s2Direction === "MIXED" || s2Direction === "HISTORICAL_RESOLVED"
        ? "MIXED"
        : "UNCERTAIN";

    const linkedItems = s1Theme.surveyItems
      ? s1Theme.surveyItems.split(",").map((x) => x.trim()).filter(Boolean)
      : compSignals.flatMap((c) => c.linkedSurveyItems);

    const triangulation = triangulateNativeTopic({
      aspectCode: s1Theme.aspectCode,
      findingPolarity: triPolarity,
      linkedSurveyItems: linkedItems,
      csiAggregates: input.csiAggregates,
      minCellN: input.csiAggregates?.minCellN,
    });

    const triangulationStatus: NativeS2TriangulationStatus =
      triangulation.verdict === "MENGUATKAN"
        ? "DIDUKUNG_DATA"
        : triangulation.verdict === "TIDAK_KONSISTEN"
        ? "TIDAK_DIDUKUNG"
        : "BELUM_DAPAT_DINILAI";

    const authority = inferAuthority(
      s1Theme.aspectCode,
      s1Theme.themeName,
      s1Theme.isSdmAuthority
    );

    const participantProposals = s1Theme.suggestionQuotes.map((q) => q.sourceQuote);
    const quotedImpact = extractImpactIfQuoted(allQuotesText);
    const missingInfo: string[] = [];
    if (!quotedImpact) missingInfo.push("Dampak spesifik belum disebutkan secara eksplisit dalam kutipan.");
    if (triangulation.scopeLevel === "DIMENSI_SAJA") {
      missingInfo.push("Data agregat tingkat butir Q1–Q25 belum tersedia untuk topik ini.");
    }

    const needsHumanReview =
      reviewReasons.length > 0 ||
      verificationStatus !== "TERVERIFIKASI" ||
      s1Theme.classificationStrength === "REVIEW_REQUIRED" ||
      s1Theme.classificationStrength === "WEAK";

    verificationsDetailed.push({
      verificationId: `NS2-V-${s1Theme.canonicalTopicId}`,
      originLayer: "NATIVE_SYSTEM_1",
      canonicalTopicId: s1Theme.canonicalTopicId,
      aspectCode: s1Theme.aspectCode,
      themeName: s1Theme.themeName,
      s1DominantType: s1Theme.dominantStatementType,
      s2Direction,
      preservedClaimTypes: Array.from(new Set(preservedClaimTypes)),
      droppedClaimsWithReason,
      verificationStatus,
      contradictionResolution,
      supportingEvidence,
      contradictingEvidence,
      contextualEvidence,
      sourceSegmentRefs: s1Theme.sourceSegmentRefs,
      sharedEvidenceGroupIds: s1Theme.sharedEvidenceGroupIds,
      triangulation,
      triangulationStatus,
      rca: {
        symptom: supportingEvidence[0]?.sourceQuote || allQuotesText[0] || s1Theme.themeName,
        quotedImpact,
        possibleCause: "Penyebab belum dapat dipastikan dari transkrip tanpa pendalaman.",
        missingInformation: missingInfo,
        followUpQuestions: [
          `Apa faktor pemicu utama terkait ${s1Theme.themeName} pada unit yang mengalami kendala?`,
        ],
        participantProposals,
        ruleBasedSuggestions:
          s2Direction === "PROBLEM"
            ? [`Tinjau akar kendala ${s1Theme.themeName} bersama penanggung jawab (${authority}).`]
            : [],
      },
      authority,
      needsHumanReview,
      reviewReasons: Array.from(new Set(reviewReasons)),
      humanReviewStatus: "DRAF",
    });
  }

  // 2. Add newly discovered complementary S2 findings that S1 missed
  for (const [topicId, sigs] of signalsByTopic.entries()) {
    if (handledTopics.has(topicId)) continue;
    const first = sigs[0];
    const validRefs = sigs
      .map((s) => toEvidenceRef(s.segmentSeq, s.sourceQuote, orderedSegs))
      .filter((r) => r.exactSubstringVerified);
    if (validRefs.length === 0) continue;

    const hasPos = sigs.some((s) => s.polarity === "POSITIVE");
    const hasProb = sigs.some((s) => s.polarity === "PROBLEM");
    const hasHist = sigs.some((s) => s.polarity === "HISTORICAL_RESOLVED");
    const s2Dir: NativeSystem2VerificationDetail["s2Direction"] = hasHist
      ? "HISTORICAL_RESOLVED"
      : hasPos && hasProb
      ? "MIXED"
      : hasProb
      ? "PROBLEM"
      : hasPos
      ? "POSITIVE"
      : "UNCERTAIN";

    const tri = triangulateNativeTopic({
      aspectCode: first.aspectCode,
      findingPolarity: s2Dir === "PROBLEM" ? "PROBLEM" : s2Dir === "POSITIVE" ? "POSITIVE" : "MIXED",
      linkedSurveyItems: first.linkedSurveyItems,
      csiAggregates: input.csiAggregates,
    });

    verificationsDetailed.push({
      verificationId: `NS2-NEW-${topicId}`,
      originLayer: "NATIVE_SYSTEM_2_COMPLEMENTARY",
      canonicalTopicId: topicId,
      aspectCode: first.aspectCode,
      themeName: first.themeName,
      s1DominantType: null,
      s2Direction: s2Dir,
      preservedClaimTypes: [
        ...(hasProb ? (["PROBLEM"] as const) : []),
        ...(hasPos ? (["POSITIVE"] as const) : []),
        ...(!hasProb && !hasPos ? (["UNCERTAIN"] as const) : []),
      ],
      droppedClaimsWithReason: [],
      verificationStatus: hasPos && hasProb ? "PARSIAL" : "TERVERIFIKASI",
      contradictionResolution: hasPos && hasProb ? "TRUE_CONTRADICTION" : hasHist ? "TEMPORAL_IMPROVEMENT" : "NONE",
      supportingEvidence: validRefs,
      contradictingEvidence: [],
      contextualEvidence: [],
      sourceSegmentRefs: Array.from(new Set(sigs.map((s) => s.segmentSeq))).sort((a, b) => a - b),
      sharedEvidenceGroupIds: sigs.map((s) => s.signalId),
      triangulation: tri,
      triangulationStatus:
        tri.verdict === "MENGUATKAN"
          ? "DIDUKUNG_DATA"
          : tri.verdict === "TIDAK_KONSISTEN"
          ? "TIDAK_DIDUKUNG"
          : "BELUM_DAPAT_DINILAI",
      rca: {
        symptom: validRefs[0].sourceQuote,
        quotedImpact: extractImpactIfQuoted(validRefs.map((r) => r.sourceQuote)),
        possibleCause: "Ditemukan melalui pemindaian pelengkap System 2; penyebab belum dapat dipastikan dari transkrip.",
        missingInformation: ["Perlu konfirmasi fasilitator karena tidak terjaring di System 1."],
        followUpQuestions: [`Konfirmasikan konteks temuan tambahan pada ${first.themeName}.`],
        participantProposals: [],
        ruleBasedSuggestions:
          s2Dir === "PROBLEM" ? [`Tindak lanjuti temuan tambahan ${first.themeName} (${first.authority}).`] : [],
      },
      authority: first.authority,
      needsHumanReview: true,
      reviewReasons: ["temuan baru dari aturan pelengkap System 2"],
      humanReviewStatus: "DRAF",
    });
  }

  const missedSegmentsReviewed = input.unclassifiedSegments.map((seg) => {
    const comp = allSignals.find((s) => s.segmentSeq === seg.seq);
    const isFac = FACILITATOR_PROMPT_RE.test(seg.text);
    return {
      segmentSeq: seg.seq,
      reason: isFac
        ? "Instruksi fasilitator / tata tertib sesi (bukan pendapat pegawai)."
        : comp
        ? `Terdeteksi oleh aturan pelengkap System 2 (${comp.ruleCode}).`
        : "Tidak memuat keluhan, pujian, maupun usulan kerja yang dapat dipastikan.",
      candidateAspect: comp ? comp.aspectCode : null,
    };
  });

  return {
    analysisMethod: "NATIVE_RULE_BASED_SYSTEM_2",
    engineVersion: NATIVE_S2_ENGINE_VERSION,
    findingStatus: "DRAF",
    sessionId: input.sessionId,
    transcriptId: input.transcriptId,
    transcriptVersion: input.transcriptVersion,
    sourceLock: {
      sessionId: input.sessionId,
      transcriptId: input.transcriptId,
      transcriptVersion: input.transcriptVersion,
      nativeRunId: input.nativeRunId ?? null,
      nativeRunVersion: input.nativeRunVersion ?? null,
      s1TaxonomyVersion: input.nativeSystem1Result.taxonomyVersion,
      s1DictionaryVersion: input.nativeSystem1Result.dictionaryVersion,
      s2EngineVersion: NATIVE_S2_ENGINE_VERSION,
      csiPeriodLabel: input.csiAggregates?.periodLabel || "BELUM_TERSEDIA",
      csiSnapshotHash: buildCsiSnapshotForFingerprint(
        input.csiAggregates,
        input.csiAggregates?.minCellN ?? 5
      ),
    },
    sourceCoverage: {
      totalSegments: orderedSegs.length,
      scannedSegments: orderedSegs.length,
      facilitatorPromptSegments,
      missedSegmentsCount: allSignals.filter((s) =>
        input.unclassifiedSegments.some((u) => u.seq === s.segmentSeq)
      ).length,
      completenessStatus: "COMPLETE",
    },
    verifications: verificationsDetailed.map((v) => ({
      verificationId: v.verificationId,
      canonicalTopicId: v.canonicalTopicId,
      aspectCode: v.aspectCode,
      themeName: v.themeName,
      isSdmAuthority: v.authority === "SDM",
      verificationStatus: v.verificationStatus,
      supportingEvidence: v.supportingEvidence,
      contradictingEvidence: v.contradictingEvidence,
      contextualEvidence: v.contextualEvidence,
      rcaCandidates: [
        {
          symptom: v.rca.symptom,
          possibleFactor: v.rca.possibleCause,
          evidenceBacked: v.supportingEvidence.length > 0,
          isHypothesis: true,
        },
      ],
      triangulationStatus: v.triangulationStatus,
      triangulationNotes: v.triangulation.notes,
      linkedSurveyItems: v.triangulation.matchedItems.map((m) => m.qCode),
      humanReviewStatus: "DRAF",
    })),
    verificationsDetailed,
    missedSegmentsReviewed,
    limitations: [
      "Hasil Native System 2 bersifat deterministik berbasis aturan dan berstatus DRAF hingga ditinjau manusia.",
      "Tidak ada atribusi pembicara, estimasi jumlah pegawai, atau keputusan kepegawaian otomatis.",
    ],
  };
}
