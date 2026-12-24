/**
 * MySQL persistence store for FGD Two-Layer Analysis runs, versions, checkpoints, and recovery.
 * Strictly additive & append-only for historical analysis runs (never overwrites or deletes prior runs).
 */

import { randomUUID } from "node:crypto";
import { execute, queryAll, queryOne, withTransaction } from "./db";
import {
  buildTranscriptChunks,
  canAcquireRunLock,
  computeNextAnalysisVersion,
  detectStaleRun,
} from "./fgd-ai-v2-foundation";
import type {
  AnalysisCheckpointRecord,
  AnalysisRunRecord,
  AnalysisRunStatus,
  TranscriptSegmentInput,
} from "./fgd-ai-v2-types";

export async function listAnalysisRunsForSession(
  sessionId: number
): Promise<AnalysisRunRecord[]> {
  return queryAll<AnalysisRunRecord>(
    `SELECT * FROM fgd_analysis_runs
     WHERE session_id = ?
     ORDER BY version_number DESC, id DESC`,
    [sessionId]
  );
}

export async function getAnalysisRunById(
  runId: number
): Promise<AnalysisRunRecord | null> {
  const row = await queryOne<AnalysisRunRecord>(
    "SELECT * FROM fgd_analysis_runs WHERE id = ? LIMIT 1",
    [runId]
  );
  return row ?? null;
}

export async function getRunCheckpoints(
  runId: number
): Promise<AnalysisCheckpointRecord[]> {
  return queryAll<AnalysisCheckpointRecord>(
    `SELECT * FROM fgd_analysis_checkpoints
     WHERE run_id = ?
     ORDER BY chunk_index ASC, id ASC`,
    [runId]
  );
}

function isDuplicateEntryError(err: unknown): boolean {
  const e = err as { code?: string; errno?: number };
  return e?.code === "ER_DUP_ENTRY" || e?.errno === 1062;
}

/**
 * Creates a new versioned analysis run and pre-populates chunk checkpoints idempotently.
 * Historical runs for the same session are preserved intact.
 * Retries safely on ER_DUP_ENTRY if two requests race for the same version_number.
 */
export async function createVersionedAnalysisRun(params: {
  sessionId: number;
  transcriptId: number;
  provider: string;
  model: string;
  startedBy: number;
  startedByName: string;
  segments: TranscriptSegmentInput[];
  chunkSize?: number;
  overlap?: number;
}): Promise<{ runId: number; runUuid: string; versionNumber: number; totalChunks: number }> {
  const chunks = buildTranscriptChunks(params.segments, {
    chunkSize: params.chunkSize,
    overlap: params.overlap,
  });
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const runUuid = randomUUID();
    try {
      return await withTransaction(async (conn) => {
        const [existingRows] = await conn.query(
          "SELECT version_number FROM fgd_analysis_runs WHERE session_id = ? ORDER BY version_number DESC FOR UPDATE",
          [params.sessionId]
        );
        const versions = Array.isArray(existingRows)
          ? existingRows.map((r) => Number((r as { version_number: number }).version_number))
          : [];
        const versionNumber = computeNextAnalysisVersion(versions);

        const [insertRes] = await conn.execute(
          `INSERT INTO fgd_analysis_runs
           (run_uuid, session_id, transcript_id, version_number, is_active, is_draft,
            method_version, provider, model, status, current_stage,
            progress_current, progress_total, started_by, started_by_name)
           VALUES (?, ?, ?, ?, 0, 1, 'v2.0-two-layer', ?, ?, 'PENDING', 'INIT', 0, ?, ?, ?)`,
          [
            runUuid,
            params.sessionId,
            params.transcriptId,
            versionNumber,
            params.provider,
            params.model,
            chunks.length,
            params.startedBy,
            params.startedByName,
          ]
        );

        const runId = Number((insertRes as { insertId: number }).insertId);

        for (const chunk of chunks) {
          await conn.execute(
            `INSERT IGNORE INTO fgd_analysis_checkpoints
             (run_id, stage, chunk_index, segment_start, segment_end, idempotency_key, status)
             VALUES (?, 'SYSTEM_1', ?, ?, ?, ?, 'PENDING')`,
            [
              runId,
              chunk.chunkIndex,
              chunk.segmentStart,
              chunk.segmentEnd,
              chunk.idempotencyKey,
            ]
          );
        }

        return { runId, runUuid, versionNumber, totalChunks: chunks.length };
      });
    } catch (err) {
      if (isDuplicateEntryError(err) && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Gagal membuat versi analisis baru karena konflik konkurensi.");
}

/**
 * Attempts to acquire an exclusive worker lock for a run atomically at the DB row level.
 * Prevents two workers from processing the same run concurrently.
 */
export async function tryAcquireRunLock(
  runId: number,
  workerLockId: string,
  staleThresholdSeconds = 300
): Promise<boolean> {
  const res = await execute(
    `UPDATE fgd_analysis_runs
     SET status = 'RUNNING',
         worker_lock_id = ?,
         locked_at = NOW(),
         last_heartbeat_at = NOW(),
         started_at = COALESCE(started_at, NOW()),
         error_message = NULL
     WHERE id = ?
       AND (
         (status IN ('PENDING', 'PAUSED') AND worker_lock_id IS NULL)
         OR (
           status = 'RUNNING'
           AND COALESCE(last_heartbeat_at, locked_at) < DATE_SUB(NOW(), INTERVAL ? SECOND)
         )
       )`,
    [workerLockId, runId, Math.max(30, staleThresholdSeconds)]
  );
  return res.affectedRows === 1;
}

/**
 * Updates worker heartbeat while processing so active runs are never treated as stale.
 */
export async function updateRunHeartbeat(
  runId: number,
  workerLockId: string
): Promise<boolean> {
  const res = await execute(
    `UPDATE fgd_analysis_runs
     SET last_heartbeat_at = NOW()
     WHERE id = ? AND status = 'RUNNING' AND worker_lock_id = ?`,
    [runId, workerLockId]
  );
  return res.affectedRows === 1;
}

/**
 * Updates checkpoint status and run progress only if the caller still holds the active lock.
 */
export async function markCheckpointState(params: {
  runId: number;
  workerLockId: string;
  chunkIndex: number;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  errorMessage?: string | null;
}): Promise<void> {
  await withTransaction(async (conn) => {
    const [lockRows] = await conn.query(
      "SELECT id FROM fgd_analysis_runs WHERE id = ? AND worker_lock_id = ? LIMIT 1",
      [params.runId, params.workerLockId]
    );
    if (!Array.isArray(lockRows) || lockRows.length === 0) {
      throw new Error("Worker kehilangan lock eksklusif untuk run ini.");
    }

    await conn.execute(
      `UPDATE fgd_analysis_checkpoints
       SET status = ?,
           attempt_count = attempt_count + CASE WHEN ? = 'RUNNING' THEN 1 ELSE 0 END,
           error_message = ?,
           completed_at = CASE WHEN ? = 'COMPLETED' THEN NOW() ELSE completed_at END
       WHERE run_id = ? AND chunk_index = ?`,
      [
        params.status,
        params.status,
        params.errorMessage ?? null,
        params.status,
        params.runId,
        params.chunkIndex,
      ]
    );

    if (params.status === "COMPLETED") {
      await conn.execute(
        `UPDATE fgd_analysis_runs
         SET progress_current = (
               SELECT COUNT(*) FROM fgd_analysis_checkpoints
               WHERE run_id = ? AND status = 'COMPLETED'
             ),
             last_heartbeat_at = NOW()
         WHERE id = ? AND worker_lock_id = ?`,
        [params.runId, params.runId, params.workerLockId]
      );
    }
  });
}

/**
 * Marks stale RUNNING runs (e.g., after container restart) as PAUSED so they can resume from the last checkpoint.
 */
export async function recoverStaleRuns(staleThresholdMs = 5 * 60 * 1000): Promise<number> {
  const running = await queryAll<AnalysisRunRecord>(
    "SELECT * FROM fgd_analysis_runs WHERE status = 'RUNNING'"
  );
  let recovered = 0;

  for (const run of running) {
    if (
      detectStaleRun({
        status: run.status,
        lastHeartbeatAt: run.last_heartbeat_at,
        lockedAt: run.locked_at,
        staleThresholdMs,
      })
    ) {
      await execute(
        `UPDATE fgd_analysis_runs
         SET status = 'PAUSED',
             worker_lock_id = NULL,
             error_message = 'Proses terhenti karena server/container restart; siap dilanjutkan dari checkpoint terakhir.'
         WHERE id = ? AND status = 'RUNNING'`,
        [run.id]
      );
      await execute(
        `UPDATE fgd_analysis_checkpoints
         SET status = 'PENDING'
         WHERE run_id = ? AND status = 'RUNNING'`,
        [run.id]
      );
      recovered += 1;
    }
  }

  return recovered;
}

export async function updateRunStatus(params: {
  runId: number;
  status: AnalysisRunStatus;
  errorMessage?: string | null;
}): Promise<void> {
  await execute(
    `UPDATE fgd_analysis_runs
     SET status = ?,
         worker_lock_id = CASE WHEN ? IN ('PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED') THEN NULL ELSE worker_lock_id END,
         error_message = COALESCE(?, error_message),
         finished_at = CASE WHEN ? IN ('COMPLETED', 'FAILED', 'CANCELLED') THEN NOW() ELSE finished_at END
     WHERE id = ?`,
    [
      params.status,
      params.status,
      params.errorMessage ?? null,
      params.status,
      params.runId,
    ]
  );
}

/**
 * Marks one versioned run as active for its session without deleting or modifying other versions.
 */
export async function setActiveAnalysisVersion(
  sessionId: number,
  runId: number
): Promise<boolean> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      "SELECT id FROM fgd_analysis_runs WHERE id = ? AND session_id = ? LIMIT 1",
      [runId, sessionId]
    );
    if (!Array.isArray(rows) || rows.length === 0) return false;

    await conn.execute(
      "UPDATE fgd_analysis_runs SET is_active = 0 WHERE session_id = ?",
      [sessionId]
    );
    await conn.execute(
      "UPDATE fgd_analysis_runs SET is_active = 1 WHERE id = ?",
      [runId]
    );
    return true;
  });
}

/**
 * Ratifies or rejects ratification for a specific COMPLETED analysis run version.
 * Separate from is_active (active version) and human_review_status (per-item review).
 */
export async function ratifyAnalysisRun(params: {
  runId: number;
  ratificationStatus: "DISAHKAN" | "DITOLAK_PENGESAHAN";
  ratifiedBy: number;
  ratifiedByRole: string;
  notes: string | null;
}): Promise<boolean> {
  const res = await execute(
    `UPDATE fgd_analysis_runs
     SET ratification_status = ?,
         ratified_by = ?,
         ratified_by_role = ?,
         ratified_at = NOW(),
         ratification_notes = ?,
         is_draft = CASE WHEN ? = 'DISAHKAN' THEN 0 ELSE 1 END
     WHERE id = ? AND status = 'COMPLETED'`,
    [
      params.ratificationStatus,
      params.ratifiedBy,
      params.ratifiedByRole,
      params.notes,
      params.ratificationStatus,
      params.runId,
    ]
  );
  return res.affectedRows > 0;
}
