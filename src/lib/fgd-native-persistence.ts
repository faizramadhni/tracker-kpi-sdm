/**
 * Persistence & Versioning for Native System 1 (Tahap A - Bagian 3).
 * Reuses fgd_analysis_runs, fgd_system1_findings, and fgd_native_review_logs
 * with analysis_source = 'NATIVE' so Native and External AI runs remain cleanly separated.
 */

import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { queryAll, queryOne, withTransaction, logAudit } from "./db";
import {
  computeNativeRunFingerprint,
  type NativeSystem1Result,
} from "./fgd-native-system1";
import type { NativeSystem2RunResult } from "./fgd-native-system2";

export { computeNativeRunFingerprint };

export interface PersistedNativeRunSummary {
  id: number;
  run_uuid: string;
  session_id: number;
  transcript_id: number;
  transcript_version: number;
  version_number: number;
  analysis_source: string;
  taxonomy_version: string | null;
  dictionary_version: string | null;
  engine_version: string | null;
  status: string;
  is_active: number;
  is_draft: number;
  ratification_status: string;
  created_at: string;
}

export async function persistNativeSystem1Run(params: {
  result: NativeSystem1Result;
  s2Result?: NativeSystem2RunResult | null;
  userId: number;
  userName: string;
  userRole: string;
  forceNewVersion?: boolean;
}): Promise<{ runId: number; runUuid: string; versionNumber: number; reused: boolean }> {
  const { result, s2Result } = params;
  const engineVersion = s2Result ? `v1.2-s1+${s2Result.engineVersion}` : "v1.2-native-s1";
  const fingerprint = computeNativeRunFingerprint({
    sessionId: result.sessionId,
    transcriptId: result.transcriptId,
    transcriptVersion: result.transcriptVersion,
    taxonomyVersion: result.taxonomyVersion,
    dictionaryVersion: result.dictionaryVersion,
    engineVersion,
    s2EngineVersion: s2Result?.engineVersion,
    s1Versions: s2Result
      ? `${s2Result.sourceLock.s1TaxonomyVersion}:${s2Result.sourceLock.s1DictionaryVersion}`
      : undefined,
    csiSnapshot: s2Result?.sourceLock.csiSnapshotHash || s2Result?.sourceLock.csiPeriodLabel,
  });

  if (!params.forceNewVersion) {
    const existing = await queryOne<RowDataPacket & { id: number; run_uuid: string; version_number: number }>(
      `SELECT id, run_uuid, version_number
       FROM fgd_analysis_runs
       WHERE session_id = ? AND analysis_source = 'NATIVE' AND input_fingerprint = ? AND status = 'COMPLETED'
       ORDER BY version_number DESC LIMIT 1`,
      [result.sessionId, fingerprint]
    );
    if (existing) {
      return {
        runId: Number(existing.id),
        runUuid: String(existing.run_uuid),
        versionNumber: Number(existing.version_number),
        reused: true,
      };
    }
  }

  const runUuid = randomUUID();
  const created = await withTransaction(async (conn) => {
    const [verRows] = await conn.execute<RowDataPacket[]>(
      "SELECT COALESCE(MAX(version_number), 0) + 1 as next_ver FROM fgd_analysis_runs WHERE session_id = ?",
      [result.sessionId]
    );
    const versionNumber = Number(verRows[0]?.next_ver || 1);

    const [insRun] = await conn.execute<ResultSetHeader>(
      `INSERT INTO fgd_analysis_runs
       (run_uuid, session_id, transcript_id, transcript_version, version_number,
        is_active, is_draft, ratification_status, method_version, provider, model,
        analysis_source, taxonomy_version, dictionary_version, engine_version, input_fingerprint,
        status, current_stage, progress_current, progress_total,
        started_by, started_by_name, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, 'BELUM_DISAHKAN', ?, 'NATIVE_ENGINE', ?, 'NATIVE', ?, ?, ?, ?, 'COMPLETED', 'SYSTEM_1', ?, ?, ?, ?, NOW(), NOW())`,
      [
        runUuid,
        result.sessionId,
        result.transcriptId,
        result.transcriptVersion,
        versionNumber,
        engineVersion,
        engineVersion,
        result.taxonomyVersion,
        result.dictionaryVersion,
        engineVersion,
        fingerprint,
        result.coverage.processedSegments,
        result.coverage.totalSourceSegments,
        params.userId,
        params.userName,
      ]
    );
    const runId = Number(insRun.insertId);

    for (const t of result.reconciledThemes) {
      const idemKey = `NS1:${runUuid}:${t.canonicalTopicId}`;
      const reviewReason = t.reviewReasons.join(", ") || null;
      await conn.execute(
        `INSERT IGNORE INTO fgd_system1_findings
         (run_id, session_id, chunk_index, idempotency_key, aspect_code, theme_label, subtheme_label,
          is_sdm_authority, issue_indication, preliminary_hypothesis, contradiction_flag,
          evidence_json, evidence_strength, analytical_confidence, uncertainty_notes,
          finding_status, finding_scope, review_reason, human_review_status, raw_json)
         VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF', 'SESSION', ?, 'DRAF', ?)`,
        [
          runId,
          result.sessionId,
          idemKey,
          t.aspectCode,
          t.themeName,
          t.subthemeCode,
          t.isSdmAuthority ? 1 : 0,
          t.dominantStatementType,
          `${t.themeName} (${t.statementTypes.join(", ")})`,
          t.possibleContradiction ? 1 : 0,
          JSON.stringify(t.allEvidenceQuotes),
          t.classificationStrength === "STRONG" ? "KUAT" : t.classificationStrength === "MODERATE" ? "SEDANG" : "LEMAH",
          t.classificationStrength === "REVIEW_REQUIRED" ? "RENDAH" : "SEDANG",
          t.uncertaintyNotes,
          reviewReason,
          JSON.stringify(t),
        ]
      );
    }

    if (s2Result) {
      for (const v of s2Result.verificationsDetailed) {
        const s2Key = `NS2:${runUuid}:${v.canonicalTopicId}`;
        await conn.execute(
          `INSERT IGNORE INTO fgd_system2_verifications
           (run_id, session_id, hypothesis_id, origin_layer, idempotency_key,
            aspect_code, theme_label, hypothesis_text, verification_status,
            evidence_strength, analytical_confidence, supporting_evidence_json,
            contradicting_evidence_json, contextual_evidence_json, source_segment_refs_json,
            verification_reason, limitation_notes, root_cause_analysis, rca_json,
            triangulation_status, triangulation_notes, triangulation_json,
            recommended_action, recommendations_json, human_review_status)
           VALUES (?, ?, ?, 'NATIVE_SYSTEM_2', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF')`,
          [
            runId,
            result.sessionId,
            v.verificationId,
            s2Key,
            v.aspectCode,
            v.themeName,
            v.rca.symptom,
            v.verificationStatus,
            v.supportingEvidence.length >= 2 ? "KUAT" : v.supportingEvidence.length === 1 ? "SEDANG" : "LEMAH",
            v.needsHumanReview ? "SEDANG" : "TINGGI",
            JSON.stringify(v.supportingEvidence),
            JSON.stringify(v.contradictingEvidence),
            JSON.stringify(v.contextualEvidence),
            JSON.stringify(v.sourceSegmentRefs),
            v.reviewReasons.join("; ") || v.contradictionResolution,
            s2Result.limitations.join(" | "),
            v.rca.possibleCause,
            JSON.stringify(v.rca),
            v.triangulationStatus,
            v.triangulation.notes,
            JSON.stringify(v.triangulation),
            v.rca.ruleBasedSuggestions.join("; ") || null,
            JSON.stringify({
              participantProposals: v.rca.participantProposals,
              ruleBasedSuggestions: v.rca.ruleBasedSuggestions,
              authority: v.authority,
            }),
          ]
        );
      }
      await conn.execute(
        "UPDATE fgd_analysis_runs SET current_stage = 'DONE' WHERE id = ?",
        [runId]
      );
    }

    return { runId, runUuid, versionNumber };
  });

  await logAudit({
    userId: params.userId,
    userName: params.userName,
    userRole: params.userRole,
    action: "CREATE",
    entityType: "FGD_NATIVE_SYSTEM1_RUN",
    entityId: created.runId,
    summary: `Menyimpan versi Native System 1 v${created.versionNumber} sesi #${result.sessionId} (${result.coverage.totalReconciledThemes} topik)`,
    newValue: {
      run_id: created.runId,
      run_uuid: created.runUuid,
      version_number: created.versionNumber,
      analysis_source: "NATIVE",
      taxonomy_version: result.taxonomyVersion,
      dictionary_version: result.dictionaryVersion,
      engine_version: engineVersion,
      coverage: result.coverage,
    },
  });

  return { ...created, reused: false };
}

export async function listNativeSystem1Runs(sessionId: number): Promise<PersistedNativeRunSummary[]> {
  return queryAll<RowDataPacket & PersistedNativeRunSummary>(
    `SELECT id, run_uuid, session_id, transcript_id, transcript_version, version_number,
            analysis_source, taxonomy_version, dictionary_version, engine_version,
            status, is_active, is_draft, ratification_status, created_at
     FROM fgd_analysis_runs
     WHERE session_id = ? AND analysis_source = 'NATIVE'
     ORDER BY version_number DESC`,
    [sessionId]
  );
}

export async function promoteNativeS2ToQualitativeTheme(params: {
  verificationId: number;
  runId: number;
  userId: number;
  userName: string;
  userRole: string;
}): Promise<{
  themeId: number;
  alreadyPromoted: boolean;
  conflictRequiresUserDecision: boolean;
  existingSourceType?: string;
}> {
  const result = await withTransaction(async (conn) => {
    const [vRows] = await conn.execute<RowDataPacket[]>(
      `SELECT v.*, r.session_id, r.transcript_id, r.transcript_version
       FROM fgd_system2_verifications v
       JOIN fgd_analysis_runs r ON r.id = v.run_id
       WHERE v.id = ? AND v.run_id = ? AND r.analysis_source = 'NATIVE'`,
      [params.verificationId, params.runId]
    );
    const v = vRows[0];
    if (!v) throw new Error("Verifikasi Native System 2 tidak ditemukan.");

    if (v.promoted_theme_id) {
      return {
        themeId: Number(v.promoted_theme_id),
        alreadyPromoted: true,
        conflictRequiresUserDecision: false,
      };
    }

    const [existingRows] = await conn.execute<RowDataPacket[]>(
      `SELECT id, source_type, theme_status
       FROM fgd_qualitative_themes
       WHERE session_id = ? AND LOWER(TRIM(theme_category)) = LOWER(TRIM(?))
         AND COALESCE(is_superseded, 0) = 0 AND deleted_at IS NULL
       ORDER BY id DESC LIMIT 1`,
      [v.session_id, v.theme_label]
    );
    const existing = existingRows[0];
    if (existing) {
      await conn.execute(
        "UPDATE fgd_system2_verifications SET promoted_theme_id = ? WHERE id = ?",
        [existing.id, v.id]
      );
      return {
        themeId: Number(existing.id),
        alreadyPromoted: false,
        conflictRequiresUserDecision: true,
        existingSourceType: String(existing.source_type || "MANUAL"),
      };
    }

    const [insTheme] = await conn.execute<ResultSetHeader>(
      `INSERT INTO fgd_qualitative_themes
       (session_id, theme_category, frequency, csi_dimension, mapped_aspect,
        anonymized_quote, quote_approved, theme_status, mapping_status,
        source_type, analysis_source, transcript_id, transcript_version,
        is_superseded, evidence_verification_status, situasi, root_cause_note, proposed_solution)
       VALUES (?, ?, 1, ?, ?, NULL, 0, 'DRAF', 'USULAN', 'TRANSKRIP_OBSERVASI', 'NATIVE_S2', ?, ?, 0, 'TERVERIFIKASI', ?, ?, ?)`,
      [
        v.session_id,
        v.theme_label,
        v.aspect_code,
        v.aspect_code,
        v.transcript_id,
        v.transcript_version,
        v.hypothesis_text || null,
        v.root_cause_analysis || null,
        v.recommended_action || null,
      ]
    );
    const newThemeId = Number(insTheme.insertId);
    await conn.execute(
      "UPDATE fgd_system2_verifications SET promoted_theme_id = ? WHERE id = ?",
      [newThemeId, v.id]
    );
    return {
      themeId: newThemeId,
      alreadyPromoted: false,
      conflictRequiresUserDecision: false,
    };
  });

  await logAudit({
    userId: params.userId,
    userName: params.userName,
    userRole: params.userRole,
    action: "CREATE",
    entityType: "FGD_NATIVE_S2_PROMOTION",
    entityId: result.themeId,
    summary: `Promosi verifikasi Native S2 #${params.verificationId} -> tema #${result.themeId} (DRAF, quote_approved=0)`,
  });

  return result;
}
