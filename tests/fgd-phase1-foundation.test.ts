import test from "node:test";
import assert from "node:assert/strict";
import { FGD_V2_PHASE1_TABLES_DDL } from "../src/lib/fgd-ai-v2-ddl";
import {
  assessIndirectIdentificationRisk,
  buildTranscriptChunks,
  canAcquireRunLock,
  computeChunkIdempotencyKey,
  computeNextAnalysisVersion,
  detectStaleRun,
  validateTranscriptAnonymizationSafety,
} from "../src/lib/fgd-ai-v2-foundation";
import { callModelV2 } from "../src/lib/ai-adapter-v2";

test("Phase 1 Versioning: computeNextAnalysisVersion is strictly monotonic and never overwrites", () => {
  assert.equal(computeNextAnalysisVersion([]), 1);
  assert.equal(computeNextAnalysisVersion([1]), 2);
  assert.equal(computeNextAnalysisVersion([1, 2, 4]), 5);
});

test("Phase 1 DDL: strictly additive (no DROP/DELETE/TRUNCATE) and includes required FKs & constraints", () => {
  assert.equal(FGD_V2_PHASE1_TABLES_DDL.length, 5);
  const allSql = FGD_V2_PHASE1_TABLES_DDL.join("\n");

  // No destructive SQL statements
  assert.equal(/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE\s+TABLE|DELETE\s+FROM)\b/i.test(allSql), false);

  // All 4 tables use CREATE TABLE IF NOT EXISTS
  for (const ddl of FGD_V2_PHASE1_TABLES_DDL) {
    assert.match(ddl, /^CREATE TABLE IF NOT EXISTS\s+fgd_/i);
  }

  // Required foreign key relations
  assert.match(allSql, /REFERENCES fgd_sessions\(id\)/);
  assert.match(allSql, /REFERENCES fgd_transcripts\(id\)/);
  assert.match(allSql, /REFERENCES fgd_analysis_runs\(id\)/);
  assert.match(allSql, /REFERENCES fgd_qualitative_themes\(id\)/);

  // Methodological constraints: forbidden columns must not exist
  assert.equal(/\bspeaker_pseudonym\b/i.test(allSql), false);
  assert.equal(/\bis_minority_voice\b/i.test(allSql), false);
  assert.equal(/\bemotion\b/i.test(allSql), false);

  // Official aspect codes O,P,K,L,B,N,X and S2 verification statuses
  assert.match(allSql, /'O', 'P', 'K', 'L', 'B', 'N', 'X'/);
  assert.match(allSql, /'TERVERIFIKASI', 'TERBANTAH', 'PARSIAL', 'PERLU_DATA_TAMBAHAN'/);
});

test("Phase 1 Chunking & Idempotency: overlapping chunks preserve order and deterministic keys", () => {
  const segments = Array.from({ length: 12 }, (_, idx) => ({
    seq: idx + 1,
    text: `Segmen diskusi nomor ${idx + 1} mengenai beban kerja dan koordinasi unit.`,
  }));

  const chunksA = buildTranscriptChunks(segments, { chunkSize: 5, overlap: 2 });
  const chunksB = buildTranscriptChunks(segments, { chunkSize: 5, overlap: 2 });

  assert.equal(chunksA.length, 4);
  assert.equal(chunksA[0].segmentStart, 1);
  assert.equal(chunksA[0].segmentEnd, 5);
  assert.equal(chunksA[1].segmentStart, 4); // overlap of 2 (seq 4, 5)
  assert.equal(chunksA[1].segmentEnd, 8);
  assert.equal(chunksA[3].segmentEnd, 12);

  // Idempotency keys are deterministic for identical content
  assert.deepEqual(
    chunksA.map((c) => c.idempotencyKey),
    chunksB.map((c) => c.idempotencyKey)
  );

  // Different content yields different idempotency key
  const altKey = computeChunkIdempotencyKey({
    stage: "SYSTEM_1",
    chunkIndex: 0,
    segmentStart: 1,
    segmentEnd: 5,
    text: "changed",
  });
  assert.notEqual(altKey, chunksA[0].idempotencyKey);
});

test("Phase 1 Recovery & Locking: detects stale RUNNING jobs and prevents concurrent worker locks", () => {
  const now = Date.UTC(2026, 11, 21, 10, 0, 0);
  const recent = "2026-12-21 09:58:00";
  const stale = "2026-12-21 09:50:00";

  // Active heartbeat -> stale is false, cannot acquire second lock
  assert.equal(
    detectStaleRun({ status: "RUNNING", lastHeartbeatAt: recent, lockedAt: recent, nowMs: now }),
    false
  );
  assert.equal(
    canAcquireRunLock({
      status: "RUNNING",
      workerLockId: "worker-1",
      lastHeartbeatAt: recent,
      lockedAt: recent,
      nowMs: now,
    }),
    false
  );

  // Stale heartbeat (> 5m) -> stale is true, recovery lock allowed
  assert.equal(
    detectStaleRun({ status: "RUNNING", lastHeartbeatAt: stale, lockedAt: stale, nowMs: now }),
    true
  );
  assert.equal(
    canAcquireRunLock({
      status: "RUNNING",
      workerLockId: "worker-1",
      lastHeartbeatAt: stale,
      lockedAt: stale,
      nowMs: now,
    }),
    true
  );

  // COMPLETED/CANCELLED runs cannot be locked
  assert.equal(
    canAcquireRunLock({
      status: "COMPLETED",
      workerLockId: null,
      lastHeartbeatAt: recent,
      lockedAt: recent,
      nowMs: now,
    }),
    false
  );
});

test("Phase 1 Anonymization & Indirect Identification: flags leftover PII and unique titles", () => {
  const unsafe = validateTranscriptAnonymizationSafety(
    "Hubungi budi@dareliman.or.id atau 081234567890 untuk konfirmasi."
  );
  assert.equal(unsafe.safeToSend, false);
  assert.equal(unsafe.warnings.length >= 2, true);

  const safe = validateTranscriptAnonymizationSafety(
    "Menurut [Peserta], koordinasi jadwal kerja perlu diperjelas antar bagian."
  );
  assert.equal(safe.safeToSend, true);
  assert.equal(safe.hasTimestampMarkers, false);

  const indirect = assessIndirectIdentificationRisk(
    "Kepala Bidang SDM menyampaikan bahwa keputusan itu belum disosialisasikan."
  );
  assert.equal(indirect.length >= 1, true);
});

test("Phase 1 AI Adapter v2: retries transient 429/503 and tracks token usage", async () => {
  let attempts = 0;
  const res = await callModelV2(
    {
      provider: "openai-compatible",
      model: "gpt-4o-mini",
      apiKey: "test-key",
      systemPrompt: "sys",
      userPrompt: "usr",
      maxRetries: 2,
    },
    async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error("Rate limited") as Error & { status?: number };
        err.status = 429;
        throw err;
      }
      return {
        text: "[]",
        usage: { inputTokens: 100, outputTokens: 25, totalTokens: 125, callsCount: 1 },
      };
    }
  );

  assert.equal(attempts, 2);
  assert.equal(res.text, "[]");
  assert.equal(res.usage.totalTokens, 125);
});

import { sanitizeProviderError } from "../src/lib/ai-adapter-v2";

test("Phase 1 Anonymization Risk Tiers: LOW vs REVIEW_REQUIRED vs HIGH_BLOCK and regex stability", () => {
  const highNip = validateTranscriptAnonymizationSafety("Data NIP: 198801012015011001 belum dihapus.");
  assert.equal(highNip.riskLevel, "HIGH_BLOCK");
  assert.equal(highNip.safeToSend, false);

  const reviewRole = validateTranscriptAnonymizationSafety(
    "Kepala Bagian Recruitment dan Pengembangan menyampaikan evaluasi."
  );
  assert.equal(reviewRole.riskLevel, "REVIEW_REQUIRED");
  assert.equal(reviewRole.safeToSend, true);

  // Repeated calls to assessIndirectIdentificationRisk must be deterministic (no /g lastIndex bug)
  const quote = "Pak Ahmad menyebut bahwa beban kerja meningkat.";
  assert.equal(assessIndirectIdentificationRisk(quote).length >= 1, true);
  assert.equal(assessIndirectIdentificationRisk(quote).length >= 1, true);
});

test("Phase 1 Adapter v2: retries network TypeError and sanitizes errors without leaking secrets", async () => {
  let attempts = 0;
  const res = await callModelV2(
    {
      provider: "anthropic",
      model: "claude-3-5-sonnet-latest",
      apiKey: "sk-ant-secret-key-12345",
      systemPrompt: "sys",
      userPrompt: "TRANSKRIP RAHASIA PEGAWAI",
      maxRetries: 1,
    },
    async () => {
      attempts += 1;
      if (attempts === 1) {
        const netErr = new TypeError("fetch failed");
        throw netErr;
      }
      return {
        text: "[]",
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, callsCount: 1 },
      };
    }
  );
  assert.equal(attempts, 2);
  assert.equal(res.usage.totalTokens, 15);

  const sanitized = sanitizeProviderError(
    new Error("Request failed with sk-ant-secret-key-12345 and TRANSKRIP RAHASIA")
  );
  assert.equal(sanitized.message.includes("sk-ant-secret-key-12345"), false);
  assert.equal(sanitized.message.includes("TRANSKRIP RAHASIA"), false);
});

test("Phase 1 Crash & Resume Simulation: skips completed checkpoints after stale-run recovery", () => {
  const segments = Array.from({ length: 12 }, (_, idx) => ({
    seq: idx + 1,
    text: `Segmen ke-${idx + 1} membahas koordinasi kerja dan prosedur.`,
  }));
  const chunks = buildTranscriptChunks(segments, { chunkSize: 5, overlap: 2 });
  assert.equal(chunks.length, 4);

  // Simulate 2 chunks completed before crash, chunk 2 was RUNNING when container restarted
  const checkpointStates = chunks.map((c, idx) => ({
    chunkIndex: c.chunkIndex,
    idempotencyKey: c.idempotencyKey,
    status: idx < 2 ? "COMPLETED" : idx === 2 ? "RUNNING" : "PENDING",
  }));

  // After recovery, RUNNING resets to PENDING while COMPLETED stays COMPLETED
  const recoveredStates = checkpointStates.map((ck) =>
    ck.status === "RUNNING" ? { ...ck, status: "PENDING" } : ck
  );
  const toProcessOnResume = recoveredStates.filter((ck) => ck.status !== "COMPLETED");

  assert.deepEqual(
    toProcessOnResume.map((ck) => ck.chunkIndex),
    [2, 3]
  );
});
