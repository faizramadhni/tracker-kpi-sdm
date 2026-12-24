/**
 * Pure foundation helpers for FGD Two-Layer AI Analysis (Phase 1):
 * - Internal overlapping chunking (without speaker attribution)
 * - Idempotency key generation
 * - Run versioning (append-only, never overwriting history)
 * - Worker lock & stale-run recovery detection
 * - Pre-send anonymization & indirect-identification safety checks
 */

import { createHash } from "node:crypto";
import type {
  AnalysisRunStatus,
  AnonymizationSafetyCheck,
  TranscriptChunk,
  TranscriptSegmentInput,
} from "./fgd-ai-v2-types";

export interface ChunkingOptions {
  chunkSize?: number;
  overlap?: number;
}

/**
 * Splits transcript segments into internal overlapping chunks for LLM processing.
 * Note: Chunk boundaries are purely technical; final synthesis reconciles all chunks per session.
 */
export function buildTranscriptChunks(
  segments: TranscriptSegmentInput[],
  options: ChunkingOptions = {}
): TranscriptChunk[] {
  const ordered = [...segments]
    .filter((s) => s.text && s.text.trim().length > 0)
    .sort((a, b) => a.seq - b.seq);

  if (ordered.length === 0) return [];

  const chunkSize = Math.max(1, Math.floor(options.chunkSize ?? 20));
  const overlap = Math.min(chunkSize - 1, Math.max(0, Math.floor(options.overlap ?? 2)));
  const step = Math.max(1, chunkSize - overlap);

  const chunks: TranscriptChunk[] = [];
  let cursor = 0;
  let chunkIndex = 0;

  while (cursor < ordered.length) {
    const slice = ordered.slice(cursor, cursor + chunkSize);
    const segmentStart = slice[0].seq;
    const segmentEnd = slice[slice.length - 1].seq;
    const combinedText = slice.map((s) => `[Segmen #${s.seq}] ${s.text}`).join("\n");
    const idempotencyKey = computeChunkIdempotencyKey({
      stage: "SYSTEM_1",
      chunkIndex,
      segmentStart,
      segmentEnd,
      text: combinedText,
    });

    chunks.push({
      chunkIndex,
      segmentStart,
      segmentEnd,
      idempotencyKey,
      segments: slice,
      combinedText,
    });

    if (cursor + chunkSize >= ordered.length) break;
    cursor += step;
    chunkIndex += 1;
  }

  return chunks;
}

export function computeChunkIdempotencyKey(params: {
  stage: string;
  chunkIndex: number;
  segmentStart: number;
  segmentEnd: number;
  text: string;
}): string {
  const textHash = createHash("sha256").update(params.text).digest("hex").slice(0, 16);
  return `${params.stage}:c${params.chunkIndex}:s${params.segmentStart}-${params.segmentEnd}:${textHash}`;
}

/**
 * Computes the next monotonic version_number for a session without overwriting prior runs.
 */
export function computeNextAnalysisVersion(existingVersions: number[]): number {
  if (existingVersions.length === 0) return 1;
  const maxVer = existingVersions.reduce((max, v) => (v > max ? v : max), 0);
  return maxVer + 1;
}

/**
 * Detects whether a RUNNING run is stale (e.g., server/container restarted mid-run).
 */
export function detectStaleRun(params: {
  status: AnalysisRunStatus;
  lastHeartbeatAt: string | null;
  lockedAt: string | null;
  nowMs?: number;
  staleThresholdMs?: number;
}): boolean {
  if (params.status !== "RUNNING") return false;
  const refTime = params.lastHeartbeatAt || params.lockedAt;
  if (!refTime) return true;
  const parsed = Date.parse(refTime.includes("T") ? refTime : refTime.replace(" ", "T") + "Z");
  if (Number.isNaN(parsed)) return true;
  const now = params.nowMs ?? Date.now();
  const threshold = params.staleThresholdMs ?? 5 * 60 * 1000;
  return now - parsed > threshold;
}

/**
 * Determines whether a worker can safely acquire a run lock.
 */
export function canAcquireRunLock(params: {
  status: AnalysisRunStatus;
  workerLockId: string | null;
  lastHeartbeatAt: string | null;
  lockedAt: string | null;
  nowMs?: number;
  staleThresholdMs?: number;
}): boolean {
  if (params.status === "PENDING" || params.status === "PAUSED") {
    return !params.workerLockId || detectStaleRun({ ...params, status: "RUNNING" });
  }
  if (params.status === "RUNNING") {
    return detectStaleRun(params);
  }
  return false;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+62|62|08)\d[\d\s-]{7,13}\d/;
const NIP_RE = /\bNIP\s*[:#-]?\s*\d{6,18}\b/i;
const HONORIFIC_NAME_GLOBAL_RE =
  /\b(?:[Uu]st\.?|[Uu]stadz(?:ah)?|[Bb]apak|[Ii]bu|[Pp]ak|[Bb]u|[Dd]r\.?|[Hh]\.?|[Hh]j\.?)\s+[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?/g;
const HONORIFIC_NAME_TEST_RE =
  /\b(?:[Uu]st\.?|[Uu]stadz(?:ah)?|[Bb]apak|[Ii]bu|[Pp]ak|[Bb]u|[Dd]r\.?|[Hh]\.?|[Hh]j\.?)\s+[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?/;
const UNIQUE_ROLE_RE =
  /\b(kepala\s+(?:bidang|bagian|unit|sekolah)|ketua\s+yayasan|direktur|mudir|bendahara\s+yayasan)\b/i;
const TIMESTAMP_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;

/**
 * Checks anonymized transcript text for leftover PII or indirect identification risks
 * before sending to an external LLM provider or approving quotes.
 * Classifies risk into LOW, REVIEW_REQUIRED, or HIGH_BLOCK.
 */
export function validateTranscriptAnonymizationSafety(
  anonymizedText: string
): AnonymizationSafetyCheck {
  const warnings: string[] = [];
  let hasHighRisk = false;
  let needsReview = false;

  if (EMAIL_RE.test(anonymizedText)) {
    hasHighRisk = true;
    warnings.push("[RISIKO TINGGI] Terdeteksi pola alamat email yang belum tersamarkan.");
  }
  if (PHONE_RE.test(anonymizedText)) {
    hasHighRisk = true;
    warnings.push("[RISIKO TINGGI] Terdeteksi pola nomor telepon yang belum tersamarkan.");
  }
  if (NIP_RE.test(anonymizedText)) {
    hasHighRisk = true;
    warnings.push("[RISIKO TINGGI] Terdeteksi pola NIP yang belum tersamarkan.");
  }

  const honorificMatches = anonymizedText.match(HONORIFIC_NAME_GLOBAL_RE);
  if (honorificMatches && honorificMatches.length > 0) {
    needsReview = true;
    warnings.push(
      `[PERLU TINJAUAN] Terdeteksi ${honorificMatches.length} frasa gelar+nama kapital yang berpotensi mengidentifikasi individu.`
    );
  }
  if (UNIQUE_ROLE_RE.test(anonymizedText)) {
    needsReview = true;
    warnings.push(
      "[PERLU TINJAUAN] Terdeteksi penyebutan jabatan tunggal/spesifik yang berisiko identifikasi tidak langsung."
    );
  }

  const riskLevel = hasHighRisk
    ? "HIGH_BLOCK"
    : needsReview
    ? "REVIEW_REQUIRED"
    : "LOW";
  const hasTimestampMarkers = TIMESTAMP_RE.test(anonymizedText);

  return {
    safeToSend: riskLevel !== "HIGH_BLOCK",
    riskLevel,
    warnings,
    hasTimestampMarkers,
  };
}

/**
 * Checks a candidate quote for indirect identification risks (unique roles, units, or titles).
 */
export function assessIndirectIdentificationRisk(quoteText: string): string[] {
  const risks: string[] = [];
  if (HONORIFIC_NAME_TEST_RE.test(quoteText)) {
    risks.push("Kutipan memuat gelar diikuti nama kapital; periksa kembali anonimitas.");
  }
  if (UNIQUE_ROLE_RE.test(quoteText)) {
    risks.push("Kutipan menyebut jabatan tunggal/spesifik yang berisiko identifikasi tidak langsung.");
  }
  if (EMAIL_RE.test(quoteText) || PHONE_RE.test(quoteText) || NIP_RE.test(quoteText)) {
    risks.push("Kutipan mengandung pola identitas/kontak pribadi (email/telepon/NIP).");
  }
  return risks;
}
