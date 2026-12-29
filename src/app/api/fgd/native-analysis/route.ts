import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryAll, queryOne, resolveActiveSurveyPeriodKey, withTransaction } from "@/lib/db";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";
import { runNativeSystem1 } from "@/lib/fgd-native-system1";
import { runNativeSystem2 } from "@/lib/fgd-native-system2";
import {
  listNativeSystem1Runs,
  persistNativeSystem1Run,
  promoteNativeS2ToQualitativeTheme,
  type NativeReviewSnapshotParam,
} from "@/lib/fgd-native-persistence";
import type { UserRole } from "@/lib/db";

/**
 * Computes sequential UTF-16 [charStart, charEnd) positions inside anonymized_text
 * without altering segmentation behavior. Returns null if any segment cannot be
 * matched strictly in order (never fabricates offsets or line numbers).
 */
function computeSequentialSegmentPositions(
  anonymizedText: string,
  segments: Array<{ seq: number; text: string }>
): Array<{ segmentSeq: number; charStart: number; charEnd: number }> | null {
  if (!segments.length || !anonymizedText.trim()) return null;
  const ordered = [...segments].sort((a, b) => a.seq - b.seq);
  const out: Array<{ segmentSeq: number; charStart: number; charEnd: number }> = [];
  let cursor = 0;
  for (const seg of ordered) {
    if (!Number.isSafeInteger(seg.seq) || seg.seq <= 0 || !seg.text?.trim()) return null;
    const idx = anonymizedText.indexOf(seg.text, cursor);
    if (idx === -1 || anonymizedText.slice(cursor, idx).trim()) return null;
    const end = idx + seg.text.length;
    if (anonymizedText.slice(idx, end) !== seg.text) return null;
    out.push({ segmentSeq: seg.seq, charStart: idx, charEnd: end });
    cursor = end;
  }
  return anonymizedText.slice(cursor).trim() ? null : out;
}

async function executeNativeAnalysisForSession(
  sessionId: number,
  user: { userId: number; name: string; role: string },
  isPost: boolean,
  replaceUnindexedRunId?: number
) {
  const excluded = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
    [sessionId, user.userId]
  );
  if (excluded) {
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  const perms = getFgdV2Permissions(user.role as Parameters<typeof getFgdV2Permissions>[0]);
  if (!perms.canViewRuns) {
    return NextResponse.json(
      { error: "Akses ditolak untuk peran Anda." },
      { status: 403 }
    );
  }
  if (perms.requiresSessionAssignment) {
    const assigned = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_session_access WHERE session_id = ? AND user_id = ?",
      [sessionId, user.userId]
    );
    if (!assigned) {
      return NextResponse.json(
        { error: "Akses ditolak: sesi ini di luar penugasan Anda." },
        { status: 403 }
      );
    }
  }

  const transcript = await queryOne<{ id: number; version: number; anonymized_text: string }>(
    `SELECT id, COALESCE(version, 1) as version, anonymized_text
     FROM fgd_transcripts
     WHERE session_id = ? AND COALESCE(is_current, 1) = 1
     ORDER BY id DESC LIMIT 1`,
    [sessionId]
  );
  if (!transcript) {
    return NextResponse.json(
      { error: "Transkrip sesi ini belum tersedia." },
      { status: 404 }
    );
  }

  const segments = await queryAll<{ seq: number; text: string }>(
    "SELECT seq, text FROM fgd_transcript_segments WHERE transcript_id = ? ORDER BY seq ASC",
    [transcript.id]
  );

  const manualRows = await queryAll<{ theme_category: string }>(
    `SELECT DISTINCT theme_category
     FROM fgd_qualitative_themes
     WHERE session_id = ? AND source_type = 'MANUAL' AND deleted_at IS NULL`,
    [sessionId]
  );

  const result = runNativeSystem1({
    sessionId,
    transcriptId: transcript.id,
    transcriptVersion: Number(transcript.version),
    segments,
    existingManualThemeNames: manualRows.map((m) => m.theme_category),
  });

  const s2Result = runNativeSystem2({
    sessionId,
    transcriptId: transcript.id,
    transcriptVersion: Number(transcript.version),
    anonymizedSegments: segments,
    nativeSystem1Result: result,
    unclassifiedSegments: segments.filter((seg) =>
      result.segmentOutcomes.some(
        (o) => o.segmentSeq === seg.seq && o.status === "UNCLASSIFIED"
      )
    ),
    fgdCards: [],
    stickerVotes: [],
    csiAggregates: await (async () => {
      const aggRows = await queryAll<
        RowDataPacket & {
          dimension: string;
          respondent_count: number;
          avg_csi: number | null;
          satisfied_pct: number | null;
        }
      >(
        `SELECT dimension, respondent_count, avg_csi, satisfied_pct
         FROM survey_aggregate_results
         WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
           AND LOWER(dimension) NOT IN ('keseluruhan', 'overall', 'total')`
      );
      if (aggRows.length === 0) return null;
      const periodKey = await resolveActiveSurveyPeriodKey("P1");
      const minSetting = await queryOne<RowDataPacket & { value: string | null }>(
        "SELECT value FROM system_settings WHERE `key` = 'min_respondent_threshold'"
      );
      const minCellN = Math.max(5, Number(minSetting?.value || 5) || 5);
      const itemRows = await queryAll<
        RowDataPacket & {
          q_code: string;
          dimension: string;
          valid_n: number;
          total_respondents: number;
          avg_score: number | null;
          satisfied_pct: number | null;
        }
      >(
        `SELECT q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct
         FROM survey_item_aggregates
         WHERE round = 'P1' AND unit_id IS NULL AND period_key = ?
         ORDER BY q_code ASC`,
        [periodKey]
      );
      return {
        round: "P1" as const,
        periodKey,
        periodLabel: `Survei P1 (${periodKey})`,
        scopeType: "YAYASAN" as const,
        unitId: null,
        minCellN,
        totalRespondents: Math.max(...aggRows.map((a) => Number(a.respondent_count || 0)), 0),
        aspects: aggRows.map((a) => ({
          dimension: a.dimension,
          respondentCount: Number(a.respondent_count || 0),
          avgCsiPct: a.avg_csi !== null ? Number(a.avg_csi) : null,
          satisfiedPct: a.satisfied_pct !== null ? Number(a.satisfied_pct) : null,
        })),
        itemsQ1ToQ25: itemRows.map((it) => ({
          qCode: it.q_code,
          dimension: it.dimension,
          validN: Number(it.valid_n || 0),
          totalRespondents: Number(it.total_respondents || 0),
          avgScore: it.avg_score !== null ? Number(it.avg_score) : null,
          satisfiedPct: it.satisfied_pct !== null ? Number(it.satisfied_pct) : null,
        })),
      };
    })(),
    crossSessionFindings: null,
  });

  let persistedRun: { runId: number; runUuid: string; versionNumber: number; reused: boolean } | null = null;
  if (isPost) {
    const positions =
      typeof transcript.anonymized_text === "string" && transcript.anonymized_text.length > 0
        ? computeSequentialSegmentPositions(transcript.anonymized_text, segments)
        : null;
    if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }
    if (!positions) {
      return NextResponse.json({
        code: "SEGMENT_SOURCE_MISMATCH",
        error: "Segmen dan transkrip belum cocok. Analisis baru tidak disimpan."
      }, { status: 422 });
    }
    // No provable link between the historical dimension rows and a survey cycle in this schema.
    // Preserve the existing Native computation; withhold comparison numbers in the new panel.
    const reviewSnapshot: NativeReviewSnapshotParam = {
      actor: { userId: user.userId, role: user.role as UserRole, isExcluded: Boolean(excluded) },
      text: transcript.anonymized_text, positions, proof: null,
      input: {
        source: { sessionId, transcriptId: transcript.id, transcriptVersion: Number(transcript.version),
          runKey: "pending", segments: segments.map(s => ({ segmentSeq: s.seq, text: s.text })) },
        s1: result, s2: s2Result,
        context: { foundationSnapshot: false, minN: 5, itemData: "UNKNOWN" },
      },
    };

    persistedRun = await persistNativeSystem1Run({
      result,
      s2Result,
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      reviewSnapshot,
      replaceUnindexedRunId,
    });
  }
  const history = await listNativeSystem1Runs(sessionId);

  // Aggregate readers get a fixed schema. Never spread a raw engine response into this branch.
  const raw = perms.canViewUnredactedQuotes && (user.role === "ADMIN" || user.role === "SUPER_ADMIN");
  const identity = {sessionId, transcriptId: transcript.id, transcriptVersion: Number(transcript.version)};
  const safeResult = raw ? result : {
    ...identity, coverage: result.coverage, taxonomyVersion: result.taxonomyVersion,
    dictionaryVersion: result.dictionaryVersion, segmentOutcomes: [],
    analysisMethod: result.analysisMethod, findingStatus: result.findingStatus,
    reconciledThemes: result.reconciledThemes.map(t => ({
      findingId: t.findingId, canonicalTopicId:t.canonicalTopicId, themeName:t.themeName,
      aspectCode:t.aspectCode, subthemeCode:t.subthemeCode, isSdmAuthority:t.isSdmAuthority,
      dominantStatementType:t.dominantStatementType, statementTypes:t.statementTypes,
      classificationStrength:t.classificationStrength, relevanceScore:t.relevanceScore,
      possibleContradiction:t.possibleContradiction, reviewReasons:[], matchedRuleIds:[],
      matchedKeywords:[], sourceSegmentRefs:[], sharedEvidenceGroupIds:[], positiveQuotes:[],
      problemQuotes:[], suggestionQuotes:[], expectationQuotes:[], allEvidenceQuotes:[],
    })),
  };
  const emptyEvidence = {supportingEvidence:[], contradictingEvidence:[], contextualEvidence:[]};
  const safeS2 = raw ? s2Result : {
    ...identity, engineVersion:s2Result.engineVersion, sourceCoverage:s2Result.sourceCoverage,
    analysisMethod:s2Result.analysisMethod, findingStatus:s2Result.findingStatus,
    sourceLock:s2Result.sourceLock, missedSegmentsReviewed:[], limitations:[],
    verifications:s2Result.verifications.map(v => ({
      verificationId:v.verificationId, canonicalTopicId:v.canonicalTopicId, themeName:v.themeName,
      aspectCode:v.aspectCode, verificationStatus:v.verificationStatus,
      humanReviewStatus:v.humanReviewStatus, triangulationStatus:v.triangulationStatus,
      ...emptyEvidence, rcaCandidates:[], linkedSurveyItems:[], triangulationNotes:"",
    })),
    verificationsDetailed:s2Result.verificationsDetailed.map(v => ({
      verificationId:v.verificationId, canonicalTopicId:v.canonicalTopicId, themeName:v.themeName,
      aspectCode:v.aspectCode, verificationStatus:v.verificationStatus, s2Direction:v.s2Direction,
      needsHumanReview:v.needsHumanReview, humanReviewStatus:v.humanReviewStatus, authority:v.authority,
      s1DominantType:v.s1DominantType, originLayer:v.originLayer,
      contradictionResolution:v.contradictionResolution, preservedClaimTypes:v.preservedClaimTypes,
      triangulationStatus:v.triangulationStatus,
      triangulation:{verdict:v.triangulation.verdict, scopeLevel:v.triangulation.scopeLevel, notes:"",
        dimensionName:null,dimensionN:null,dimensionAvgCsiPct:null,dimensionSatisfiedPct:null,matchedItems:[]},
      ...emptyEvidence, droppedClaimsWithReason:[], reviewReasons:[], sourceSegmentRefs:[], sharedEvidenceGroupIds:[],
      rca:{symptom:"Kutipan dibatasi sesuai peran.",quotedImpact:null,possibleCause:"",
        missingInformation:[], followUpQuestions:[], participantProposals:[],ruleBasedSuggestions:[]},
    })),
  };

  return NextResponse.json({
    ok: true,
    result: safeResult,
    s2Result: safeS2,
    persistedRun,
    history,
  }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const sessionId = Number(new URL(req.url).searchParams.get("session_id") || 0);
  if (!sessionId) {
    return NextResponse.json({ error: "Parameter session_id wajib diisi." }, { status: 400 });
  }

  try {
    return await executeNativeAnalysisForSession(sessionId, user, false);
  } catch {
    return NextResponse.json({error:"Analisis belum dapat ditampilkan."},{status:500});
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN", "SUPER_ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const sessionId = Number(body.session_id || 0);
    if (!sessionId) {
      return NextResponse.json({ error: "session_id wajib diisi." }, { status: 400 });
    }
    const target = body.replaceUnindexedRunId;
    if (target !== undefined && (!Number.isSafeInteger(target) || target <= 0)) {
      return NextResponse.json({error:"Versi acuan tidak valid."},{status:400});
    }
    return await executeNativeAnalysisForSession(sessionId, user, true, target);
  } catch (err) {
    if (err instanceof Error && err.message === "REVIEW_VERSION_CONFLICT") {
      return NextResponse.json({code:"VERSION_CONFLICT",error:"Versi telah berubah. Muat ulang daftar."},{status:409});
    }
    return NextResponse.json(
      { error: "Gagal menjalankan Native System 1." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role as Parameters<typeof getFgdV2Permissions>[0]);
  try {
    const body = await req.json();
    const action = String(body.action || "").trim().toUpperCase();
    const runId = Number(body.run_id || 0);
    if (!runId) {
      return NextResponse.json({ error: "run_id wajib diisi." }, { status: 400 });
    }

    const run = await queryOne<RowDataPacket & { id: number; session_id: number; version_number: number; ratification_status: string }>(
      "SELECT id, session_id, version_number, ratification_status FROM fgd_analysis_runs WHERE id = ? AND analysis_source = 'NATIVE'",
      [runId]
    );
    if (!run) {
      return NextResponse.json({ error: "Versi Native System 1 tidak ditemukan." }, { status: 404 });
    }

    const excluded = await queryOne<{id:number}>(
      "SELECT id FROM fgd_session_exclusions WHERE session_id=? AND user_id=? LIMIT 1",
      [run.session_id,user.userId]);
    if (excluded) return NextResponse.json({error:"Akses sesi ditolak."},{status:403});
    if (action === "REVIEW_FINDING") {
      if (!perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak review temuan." }, { status: 403 });
      }
      const findingId = Number(body.finding_id || 0);
      const newStatus = String(body.new_status || "").trim().toUpperCase();
      if (!findingId || !["DISETUJUI", "DIKOREKSI", "DITOLAK"].includes(newStatus)) {
        return NextResponse.json({ error: "finding_id dan new_status (DISETUJUI/DIKOREKSI/DITOLAK) wajib diisi." }, { status: 400 });
      }
      await withTransaction(async (conn) => {
        const [rows] = await conn.execute<RowDataPacket[]>(
          "SELECT human_review_status FROM fgd_system1_findings WHERE id = ? AND run_id = ?",
          [findingId, runId]
        );
        const prev = String(rows[0]?.human_review_status || "DRAF");
        await conn.execute(
          `UPDATE fgd_system1_findings
           SET human_review_status = ?, human_review_notes = ?, reviewed_by = ?, reviewed_at = NOW()
           WHERE id = ? AND run_id = ?`,
          [newStatus, body.review_notes ? String(body.review_notes) : null, user.userId, findingId, runId]
        );
        await conn.execute(
          `INSERT INTO fgd_native_review_logs
           (finding_id, run_id, run_version, reviewer_id, reviewer_name, reviewer_role, action, previous_status, new_status, review_notes, corrected_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            findingId,
            runId,
            run.version_number,
            user.userId,
            user.name,
            user.role,
            action,
            prev,
            newStatus,
            body.review_notes ? String(body.review_notes) : null,
            body.corrected ? JSON.stringify(body.corrected) : null,
          ]
        );
      });
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_NATIVE_FINDING_REVIEW",
        entityId: findingId,
        summary: `Review temuan Native #${findingId} (run v${run.version_number}) -> ${newStatus}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "REVIEW_S2") {
      if (!perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak review System 2." }, { status: 403 });
      }
      const verificationId = Number(body.verification_id || 0);
      const newStatus = String(body.new_status || "").trim().toUpperCase();
      if (!verificationId || !["DISETUJUI", "DIKOREKSI", "DITOLAK"].includes(newStatus)) {
        return NextResponse.json({ error: "verification_id dan new_status (DISETUJUI/DIKOREKSI/DITOLAK) wajib diisi." }, { status: 400 });
      }
      await withTransaction(async (conn) => {
        const [rows] = await conn.execute<RowDataPacket[]>(
          "SELECT human_review_status FROM fgd_system2_verifications WHERE id = ? AND run_id = ?",
          [verificationId, runId]
        );
        const prev = String(rows[0]?.human_review_status || "DRAF");
        await conn.execute(
          `UPDATE fgd_system2_verifications
           SET human_review_status = ?, human_review_notes = ?, reviewed_by = ?, reviewed_at = NOW()
           WHERE id = ? AND run_id = ?`,
          [newStatus, body.review_notes ? String(body.review_notes) : null, user.userId, verificationId, runId]
        );
        await conn.execute(
          `INSERT INTO fgd_system2_review_logs
           (verification_id, run_id, run_version, reviewer_id, reviewer_name, reviewer_role, previous_status, new_status, review_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            verificationId,
            runId,
            run.version_number,
            user.userId,
            user.name,
            user.role,
            prev,
            newStatus,
            body.review_notes ? String(body.review_notes) : null,
          ]
        );
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "PROMOTE_TO_THEME") {
      if (!perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak promosi tema." }, { status: 403 });
      }
      const verificationId = Number(body.verification_id || 0);
      if (!verificationId) {
        return NextResponse.json({ error: "verification_id wajib diisi." }, { status: 400 });
      }
      const promoted = await promoteNativeS2ToQualitativeTheme({
        verificationId,
        runId,
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
      });
      return NextResponse.json({ ok: true, ...promoted });
    }

    if (action === "RATIFY_RUN" || action === "SET_ACTIVE") {
      if (action === "RATIFY_RUN" && !perms.canReviewAndRatify) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak pengesahan." }, { status: 403 });
      }
      if (action === "SET_ACTIVE" && !perms.canSetActiveVersion) {
        return NextResponse.json({ error: "Peran Anda tidak memiliki hak menetapkan versi aktif." }, { status: 403 });
      }
      await withTransaction(async (conn) => {
        if (action === "RATIFY_RUN") {
          const ratStatus = String(body.ratification_status || "DISAHKAN").trim().toUpperCase();
          if (!["DISAHKAN", "DITOLAK_PENGESAHAN"].includes(ratStatus)) {
            throw new Error("Status pengesahan tidak valid.");
          }
          await conn.execute(
            `UPDATE fgd_analysis_runs
             SET ratification_status = ?, is_draft = ?, ratified_by = ?, ratified_by_role = ?, ratified_at = NOW(), ratification_notes = ?
             WHERE id = ?`,
            [ratStatus, ratStatus === "DISAHKAN" ? 0 : 1, user.userId, user.role, body.notes ? String(body.notes) : null, runId]
          );
        } else {
          await conn.execute(
            "UPDATE fgd_analysis_runs SET is_active = 0 WHERE session_id = ? AND analysis_source = 'NATIVE'",
            [run.session_id]
          );
          await conn.execute("UPDATE fgd_analysis_runs SET is_active = 1 WHERE id = ?", [runId]);
        }
      });
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_NATIVE_SYSTEM1_RUN",
        entityId: runId,
        summary: `${action} pada Native run #${runId} (v${run.version_number})`,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Action tidak dikenali." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Gagal memperbarui status Native System 1." },
      { status: 500 }
    );
  }
}
