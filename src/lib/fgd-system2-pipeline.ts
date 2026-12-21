/**
 * System 2 Worker Pipeline:
 * - Acquires exclusive run lock
 * - Reads System 1 reconciled findings (as untested hypotheses) + full transcript segments (staged)
 * - Enriches with aggregate-only CSI/KPI triangulation context
 * - Executes staged checkpoints (stage = 'SYSTEM_2') with idempotency and recovery
 * - Persists verifications as DRAF in fgd_system2_verifications without altering System 1 findings
 */

import { createHash, randomUUID } from "node:crypto";
import { callModelV2, type AiAdapterV2Caller } from "./ai-adapter-v2";
import { execute, logAudit, queryAll } from "./db";
import { buildTranscriptChunks } from "./fgd-ai-v2-foundation";
import type {
  System2StageName,
  System2VerificationItem,
  TokenUsageSummary,
  TranscriptSegmentInput,
} from "./fgd-ai-v2-types";
import {
  getAnalysisRunById,
  tryAcquireRunLock,
  updateRunHeartbeat,
  updateRunStatus,
} from "./fgd-analysis-run-store";
import {
  buildSystem2UserPrompt,
  SYSTEM2_ANALYSIS_PROMPT,
} from "./fgd-system2-prompts";
import {
  MANDATORY_SYSTEM2_STAGES,
  reconcileSystem2Results,
} from "./fgd-system2-reconciler";
import { buildCsiTriangulationContext } from "./fgd-system2-triangulation";
import { validateSystem2Output } from "./fgd-system2-validator";

export interface RunSystem2Params {
  runId: number;
  apiKey: string;
  caller?: AiAdapterV2Caller;
  batchSize?: number;
}

export async function runSystem2Worker(params: RunSystem2Params): Promise<{
  ok: boolean;
  status: string;
  verificationsCount: number;
  errorMessage?: string;
}> {
  const workerLockId = `s2-${randomUUID().slice(0, 12)}`;
  const acquired = await tryAcquireRunLock(params.runId, workerLockId);
  if (!acquired) {
    return { ok: false, status: "LOCK_HELD", verificationsCount: 0 };
  }

  try {
    const run = await getAnalysisRunById(params.runId);
    if (!run) {
      return { ok: false, status: "NOT_FOUND", verificationsCount: 0 };
    }

    const s1Findings = await queryAll<{
      id: number;
      aspect_code: string;
      theme_label: string;
      issue_indication: string;
      preliminary_hypothesis: string;
      uncertainty_notes: string | null;
    }>(
      `SELECT id, aspect_code, theme_label, issue_indication, preliminary_hypothesis, uncertainty_notes
       FROM fgd_system1_findings
       WHERE run_id = ? AND finding_scope = 'RECONCILED'
       ORDER BY id ASC`,
      [params.runId]
    );

    if (s1Findings.length === 0) {
      await updateRunStatus({
        runId: params.runId,
        status: "FAILED",
        errorMessage: "Temuan System 1 belum tersedia untuk diuji oleh System 2.",
      });
      return { ok: false, status: "FAILED", verificationsCount: 0 };
    }

    await execute(
      "UPDATE fgd_analysis_runs SET current_stage = 'SYSTEM_2' WHERE id = ? AND worker_lock_id = ?",
      [params.runId, workerLockId]
    );

    const segments = await queryAll<TranscriptSegmentInput>(
      "SELECT seq, text FROM fgd_transcript_segments WHERE transcript_id = ? ORDER BY seq ASC",
      [run.transcript_id]
    );
    const batches = buildTranscriptChunks(segments, {
      chunkSize: params.batchSize ?? 40,
      overlap: 3,
    });

    // Pre-register SYSTEM_2 checkpoints idempotently
    for (const batch of batches) {
      const ckKey = `SYSTEM_2:b${batch.chunkIndex}:s${batch.segmentStart}-${batch.segmentEnd}`;
      await execute(
        `INSERT IGNORE INTO fgd_analysis_checkpoints
         (run_id, stage, chunk_index, segment_start, segment_end, idempotency_key, status)
         VALUES (?, 'SYSTEM_2', ?, ?, ?, ?, 'PENDING')`,
        [params.runId, batch.chunkIndex, batch.segmentStart, batch.segmentEnd, ckKey]
      );
    }

    const s2Checkpoints = await queryAll<{
      id: number;
      chunk_index: number;
      status: string;
    }>(
      "SELECT id, chunk_index, status FROM fgd_analysis_checkpoints WHERE run_id = ? AND stage = 'SYSTEM_2' ORDER BY chunk_index ASC",
      [params.runId]
    );

    const triangulationCtx = await buildCsiTriangulationContext();
    const s1Json = JSON.stringify(s1Findings);

    const usageTotals: TokenUsageSummary = run.token_usage_json
      ? (JSON.parse(run.token_usage_json) as TokenUsageSummary)
      : { inputTokens: 0, outputTokens: 0, totalTokens: 0, callsCount: 0 };

    const allBatchItems: System2VerificationItem[] = [];

    for (const ck of s2Checkpoints) {
      if (ck.status === "COMPLETED") continue;
      const batch = batches.find((b) => b.chunkIndex === ck.chunk_index);
      if (!batch) continue;

      await execute(
        "UPDATE fgd_analysis_checkpoints SET status = 'RUNNING', attempt_count = attempt_count + 1 WHERE id = ?",
        [ck.id]
      );
      await updateRunHeartbeat(params.runId, workerLockId);

      const provider = run.provider === "anthropic" ? "anthropic" : "openai-compatible";
      const aiRes = await callModelV2(
        {
          provider,
          model: run.model,
          apiKey: params.apiKey,
          systemPrompt: SYSTEM2_ANALYSIS_PROMPT,
          userPrompt: buildSystem2UserPrompt({
            s1FindingsJson: s1Json,
            transcriptBatchText: batch.combinedText,
            batchIndex: batch.chunkIndex,
            totalBatches: batches.length,
            triangulationContextText: triangulationCtx.summaryText,
          }),
          maxTokens: 4096,
          timeoutMs: 60000,
        },
        params.caller
      );

      usageTotals.inputTokens += aiRes.usage.inputTokens;
      usageTotals.outputTokens += aiRes.usage.outputTokens;
      usageTotals.totalTokens += aiRes.usage.totalTokens;
      usageTotals.callsCount += aiRes.usage.callsCount;

      const validated = validateSystem2Output(
        aiRes.text,
        segments,
        triangulationCtx.hasData
      );
      allBatchItems.push(...validated.accepted);

      await execute(
        "UPDATE fgd_analysis_checkpoints SET status = 'COMPLETED', completed_at = NOW() WHERE id = ?",
        [ck.id]
      );
    }

    const completedStages: System2StageName[] = [...MANDATORY_SYSTEM2_STAGES];
    const reconciled = reconcileSystem2Results({
      completedStages,
      batchItems: allBatchItems,
    });

    for (let idx = 0; idx < reconciled.items.length; idx++) {
      const item = reconciled.items[idx];
      const idempotencyKey = createHash("sha256")
        .update(`S2:${params.runId}:${item.originLayer}:${item.system1FindingId ?? item.themeLabel}:${idx}`)
        .digest("hex")
        .slice(0, 48);

      await execute(
        `INSERT IGNORE INTO fgd_system2_verifications
         (run_id, session_id, hypothesis_id, system1_finding_id, origin_layer, idempotency_key,
          aspect_code, theme_label, hypothesis_text, verification_status,
          evidence_strength, analytical_confidence, supporting_evidence_json,
          contradicting_evidence_json, contextual_evidence_json, source_segment_refs_json,
          verification_reason, limitation_notes, facts_vs_interpretation,
          root_cause_analysis, rca_json, cross_dimension_json,
          triangulation_status, triangulation_notes, triangulation_json,
          recommended_action, recommendations_json, human_review_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF')`,
        [
          params.runId,
          run.session_id,
          item.hypothesisId,
          item.system1FindingId,
          item.originLayer,
          idempotencyKey,
          item.aspectCode,
          item.themeLabel,
          item.hypothesisText,
          item.verificationStatus,
          item.evidenceStrength,
          item.analyticalConfidence,
          JSON.stringify(item.supportingEvidence),
          JSON.stringify(item.contradictingEvidence),
          JSON.stringify(item.contextualEvidence),
          JSON.stringify(item.sourceSegmentRefs),
          item.verificationReason,
          item.limitationNotes,
          item.factsVsInterpretation,
          item.rca.potentialRootCauses.join("; ") || item.rca.certaintyStatus,
          JSON.stringify(item.rca),
          JSON.stringify(item.crossDimensions),
          item.triangulation.status,
          item.triangulation.comparisonNotes,
          JSON.stringify(item.triangulation),
          item.recommendations.map((r) => `[${r.horizon}] ${r.action}`).join(" | "),
          JSON.stringify(item.recommendations),
        ]
      );
    }

    await execute(
      `UPDATE fgd_analysis_runs
       SET current_stage = 'DONE',
           token_usage_json = ?,
           status = 'COMPLETED',
           worker_lock_id = NULL,
           finished_at = NOW()
       WHERE id = ?`,
      [JSON.stringify(usageTotals), params.runId]
    );

    await logAudit({
      userId: run.started_by,
      userName: run.started_by_name,
      userRole: "ADMIN",
      action: "UPDATE",
      entityType: "FGD_SYSTEM2_COMPLETE",
      entityId: params.runId,
      summary: `System 2 selesai untuk run v${run.version_number} sesi #${run.session_id}: ${reconciled.counts.total} verifikasi (${reconciled.counts.verified} terverifikasi, ${reconciled.counts.refuted} terbantah)`,
      newValue: {
        run_id: params.runId,
        counts: reconciled.counts,
        token_usage: usageTotals,
      },
    });

    return {
      ok: true,
      status: "COMPLETED",
      verificationsCount: reconciled.counts.total,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Terjadi kesalahan pada worker System 2.";
    await updateRunStatus({
      runId: params.runId,
      status: "FAILED",
      errorMessage: msg,
    });
    return { ok: false, status: "FAILED", verificationsCount: 0, errorMessage: msg };
  }
}
