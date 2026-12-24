/**
 * System 1 Worker Pipeline:
 * - Acquires exclusive run lock
 * - Resumes from incomplete checkpoints (skipping COMPLETED chunks)
 * - Calls AI Adapter v2 per chunk with exact substring validation
 * - Persists chunk findings idempotently
 * - Reconciles all completed chunks into session-level DRAFT findings + top 3 AI priorities
 */

import { randomUUID } from "node:crypto";
import { callModelV2, type AiAdapterV2Caller } from "./ai-adapter-v2";
import { execute, logAudit, queryAll } from "./db";
import { buildTranscriptChunks } from "./fgd-ai-v2-foundation";
import type {
  System1CandidateFinding,
  TokenUsageSummary,
  TranscriptSegmentInput,
} from "./fgd-ai-v2-types";
import {
  getAnalysisRunById,
  getRunCheckpoints,
  markCheckpointState,
  tryAcquireRunLock,
  updateRunHeartbeat,
  updateRunStatus,
} from "./fgd-analysis-run-store";
import {
  buildSystem1ChunkUserPrompt,
  SYSTEM1_EXTRACTION_PROMPT,
} from "./fgd-system1-prompts";
import { reconcileSystem1Chunks } from "./fgd-system1-reconciler";
import { validateSystem1Output } from "./fgd-system1-validator";

export interface RunSystem1Params {
  runId: number;
  apiKey: string;
  caller?: AiAdapterV2Caller;
  chunkSize?: number;
  overlap?: number;
}

export async function runSystem1Worker(params: RunSystem1Params): Promise<{
  ok: boolean;
  status: string;
  reconciledCount: number;
  errorMessage?: string;
}> {
  const workerLockId = `s1-${randomUUID().slice(0, 12)}`;
  const acquired = await tryAcquireRunLock(params.runId, workerLockId);
  if (!acquired) {
    return { ok: false, status: "LOCK_HELD", reconciledCount: 0 };
  }

  try {
    const run = await getAnalysisRunById(params.runId);
    if (!run) {
      return { ok: false, status: "NOT_FOUND", reconciledCount: 0 };
    }

    await execute(
      "UPDATE fgd_analysis_runs SET current_stage = 'SYSTEM_1' WHERE id = ? AND worker_lock_id = ?",
      [params.runId, workerLockId]
    );

    const segments = await queryAll<TranscriptSegmentInput>(
      "SELECT seq, text FROM fgd_transcript_segments WHERE transcript_id = ? ORDER BY seq ASC",
      [run.transcript_id]
    );
    const chunks = buildTranscriptChunks(segments, {
      chunkSize: params.chunkSize,
      overlap: params.overlap,
    });
    const checkpoints = await getRunCheckpoints(params.runId);

    const usageTotals: TokenUsageSummary = run.token_usage_json
      ? (JSON.parse(run.token_usage_json) as TokenUsageSummary)
      : { inputTokens: 0, outputTokens: 0, totalTokens: 0, callsCount: 0 };

    for (const ck of checkpoints) {
      if (ck.status === "COMPLETED") continue;

      const latestRun = await getAnalysisRunById(params.runId);
      if (!latestRun || latestRun.status === "PAUSED" || latestRun.status === "CANCELLED") {
        return { ok: false, status: latestRun?.status || "CANCELLED", reconciledCount: 0 };
      }

      const chunk = chunks.find((c) => c.chunkIndex === ck.chunk_index);
      if (!chunk) {
        await markCheckpointState({
          runId: params.runId,
          workerLockId,
          chunkIndex: ck.chunk_index,
          status: "FAILED",
          errorMessage: `Chunk #${ck.chunk_index} tidak ditemukan pada segmen transkrip.`,
        });
        await updateRunStatus({
          runId: params.runId,
          status: "FAILED",
          errorMessage: `Chunk #${ck.chunk_index} tidak ditemukan; run tidak dapat diselesaikan.`,
        });
        return { ok: false, status: "FAILED", reconciledCount: 0 };
      }

      await markCheckpointState({
        runId: params.runId,
        workerLockId,
        chunkIndex: ck.chunk_index,
        status: "RUNNING",
      });
      await updateRunHeartbeat(params.runId, workerLockId);

      try {
        const provider = run.provider === "anthropic" ? "anthropic" : "openai-compatible";
        const aiRes = await callModelV2(
          {
            provider,
            model: run.model,
            apiKey: params.apiKey,
            systemPrompt: SYSTEM1_EXTRACTION_PROMPT,
            userPrompt: buildSystem1ChunkUserPrompt({
              chunkIndex: chunk.chunkIndex,
              totalChunks: chunks.length,
              combinedText: chunk.combinedText,
            }),
            maxTokens: 4096,
            timeoutMs: 45000,
          },
          params.caller
        );

        usageTotals.inputTokens += aiRes.usage.inputTokens;
        usageTotals.outputTokens += aiRes.usage.outputTokens;
        usageTotals.totalTokens += aiRes.usage.totalTokens;
        usageTotals.callsCount += aiRes.usage.callsCount;

        const validated = validateSystem1Output(aiRes.text, chunk.segments);
        for (let fIdx = 0; fIdx < validated.accepted.length; fIdx++) {
          const finding = validated.accepted[fIdx];
          const findingKey = `${chunk.idempotencyKey}:f${fIdx}`;
          await execute(
            `INSERT IGNORE INTO fgd_system1_findings
             (run_id, session_id, chunk_index, idempotency_key, aspect_code, secondary_aspect_code,
              theme_label, subtheme_label, is_sdm_authority, issue_indication, employee_experience,
              expressed_expectation, proposed_improvement, preliminary_hypothesis, contradiction_flag,
              ambiguity_notes, evidence_json, contradicting_evidence_json, evidence_strength,
              analytical_confidence, uncertainty_notes, finding_status, finding_scope, raw_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF', 'CHUNK', ?)`,
            [
              params.runId,
              run.session_id,
              chunk.chunkIndex,
              findingKey,
              finding.dimensionCode,
              finding.secondaryDimension,
              finding.themeTitle,
              finding.subtheme,
              finding.isSdmAuthority ? 1 : 0,
              finding.issueDescription,
              finding.employeeExperience || null,
              finding.expressedExpectation || null,
              finding.proposedImprovement,
              finding.preliminaryHypothesis,
              finding.contradictingQuotes.length > 0 ? 1 : 0,
              finding.uncertaintyNotes,
              JSON.stringify(finding.evidenceQuotes),
              finding.contradictingQuotes.length > 0
                ? JSON.stringify(finding.contradictingQuotes)
                : null,
              finding.evidenceStrength,
              finding.analyticalConfidence,
              finding.uncertaintyNotes,
              JSON.stringify(finding),
            ]
          );
        }

        await execute(
          "UPDATE fgd_analysis_runs SET token_usage_json = ? WHERE id = ? AND worker_lock_id = ?",
          [JSON.stringify(usageTotals), params.runId, workerLockId]
        );

        await markCheckpointState({
          runId: params.runId,
          workerLockId,
          chunkIndex: ck.chunk_index,
          status: "COMPLETED",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal memproses chunk System 1.";
        await markCheckpointState({
          runId: params.runId,
          workerLockId,
          chunkIndex: ck.chunk_index,
          status: "FAILED",
          errorMessage: msg,
        });
        await updateRunStatus({
          runId: params.runId,
          status: "FAILED",
          errorMessage: `Chunk #${ck.chunk_index} gagal: ${msg}`,
        });
        return { ok: false, status: "FAILED", reconciledCount: 0, errorMessage: msg };
      }
    }

    // Verify 100% chunk completion before reconciliation
    const finalCheckpoints = await getRunCheckpoints(params.runId);
    const completedChunkIndices = finalCheckpoints
      .filter((c) => c.status === "COMPLETED")
      .map((c) => c.chunk_index);

    const chunkRows = await queryAll<{ chunk_index: number; raw_json: string | null }>(
      `SELECT chunk_index, raw_json FROM fgd_system1_findings
       WHERE run_id = ? AND finding_scope = 'CHUNK'
       ORDER BY chunk_index ASC, id ASC`,
      [params.runId]
    );

    const chunkFindings = chunkRows
      .filter((r) => Boolean(r.raw_json))
      .map((r) => ({
        chunkIndex: r.chunk_index,
        finding: JSON.parse(String(r.raw_json)) as System1CandidateFinding,
      }));

    const reconciled = reconcileSystem1Chunks({
      runId: params.runId,
      sessionId: run.session_id,
      totalChunks: chunks.length,
      completedChunkIndices,
      chunkFindings,
    });

    for (let rIdx = 0; rIdx < reconciled.length; rIdx++) {
      const rec = reconciled[rIdx];
      const recKey = `RECONCILED:r${params.runId}:f${rIdx}`;
      await execute(
        `INSERT IGNORE INTO fgd_system1_findings
         (run_id, session_id, chunk_index, idempotency_key, aspect_code, secondary_aspect_code,
          theme_label, subtheme_label, is_sdm_authority, issue_indication, employee_experience,
          expressed_expectation, proposed_improvement, preliminary_hypothesis, contradiction_flag,
          ambiguity_notes, evidence_json, contradicting_evidence_json, evidence_strength,
          analytical_confidence, uncertainty_notes, finding_status, finding_scope,
          discussion_depth_score, is_ai_priority, ai_priority_rank, ai_priority_rationale, raw_json)
         VALUES (?, ?, -1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF', 'RECONCILED', ?, ?, ?, ?, ?)`,
        [
          params.runId,
          run.session_id,
          recKey,
          rec.dimensionCode,
          rec.secondaryDimension,
          rec.themeTitle,
          rec.subtheme,
          rec.isSdmAuthority ? 1 : 0,
          rec.issueDescription,
          rec.employeeExperience || null,
          rec.expressedExpectation || null,
          rec.proposedImprovement,
          rec.preliminaryHypothesis,
          rec.contradictingQuotes.length > 0 ? 1 : 0,
          rec.uncertaintyNotes,
          JSON.stringify(rec.evidenceQuotes),
          rec.contradictingQuotes.length > 0
            ? JSON.stringify(rec.contradictingQuotes)
            : null,
          rec.evidenceStrength,
          rec.analyticalConfidence,
          rec.uncertaintyNotes,
          rec.discussionDepthScore,
          rec.isAiPriority ? 1 : 0,
          rec.aiPriorityRank,
          rec.aiPriorityRationale,
          JSON.stringify(rec),
        ]
      );
    }

    await updateRunStatus({ runId: params.runId, status: "COMPLETED" });
    await logAudit({
      userId: run.started_by,
      userName: run.started_by_name,
      userRole: "ADMIN",
      action: "UPDATE",
      entityType: "FGD_SYSTEM1_COMPLETE",
      entityId: params.runId,
      summary: `System 1 selesai untuk run v${run.version_number} sesi #${run.session_id}: ${reconciled.length} temuan draf direkonsiliasi`,
      newValue: {
        run_id: params.runId,
        reconciled_count: reconciled.length,
        total_chunks: chunks.length,
        token_usage: usageTotals,
      },
    });

    return { ok: true, status: "COMPLETED", reconciledCount: reconciled.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Terjadi kesalahan pada worker System 1.";
    await updateRunStatus({
      runId: params.runId,
      status: "FAILED",
      errorMessage: msg,
    });
    return { ok: false, status: "FAILED", reconciledCount: 0, errorMessage: msg };
  }
}
