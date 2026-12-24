import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryAll, queryOne } from "@/lib/db";
import { validateTranscriptAnonymizationSafety, detectStaleRun } from "@/lib/fgd-ai-v2-foundation";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";
import {
  createVersionedAnalysisRun,
  listAnalysisRunsForSession,
} from "@/lib/fgd-analysis-run-store";
import { runSystem1Worker } from "@/lib/fgd-system1-pipeline";
import type { TranscriptSegmentInput } from "@/lib/fgd-ai-v2-types";

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role);
  if (!perms.canViewRuns) {
    return NextResponse.json(
      { error: "Akses ditolak: peran Anda tidak memiliki izin melihat analisis FGD." },
      { status: 403 }
    );
  }

  const sessionId = Number(new URL(req.url).searchParams.get("session_id") || 0);
  if (!sessionId) {
    return NextResponse.json({ error: "Parameter session_id wajib diisi." }, { status: 400 });
  }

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

  const rawRuns = await listAnalysisRunsForSession(sessionId);
  const runs = rawRuns.map((r) => ({
    ...r,
    is_stale: detectStaleRun({
      status: r.status,
      lastHeartbeatAt: r.last_heartbeat_at,
      lockedAt: r.locked_at,
    }),
  }));

  const flagRow = await queryOne<{ value: string }>(
    "SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'"
  );

  return NextResponse.json({
    enabled: flagRow?.value === "1",
    permissions: perms,
    runs,
  });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role);
  if (!perms.canRunSystem1) {
    return NextResponse.json(
      { error: "Akses ditolak: hanya Super Admin atau Admin SDM yang dapat menjalankan System 1." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const sessionId = Number(body.session_id || 0);
    if (!sessionId) {
      return NextResponse.json({ error: "session_id wajib diisi." }, { status: 400 });
    }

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

    const settingRows = await queryAll<{ key: string; value: string }>(
      "SELECT `key`, value FROM system_settings WHERE `key` IN ('ai_two_layer_enabled', 'ai_provider', 'ai_model')"
    );
    const settings: Record<string, string> = {};
    for (const r of settingRows) settings[r.key] = r.value;

    if (settings.ai_two_layer_enabled !== "1") {
      return NextResponse.json(
        { error: "Fitur analisis dua lapisan belum diaktifkan (ai_two_layer_enabled = 0)." },
        { status: 403 }
      );
    }

    const transcript = await queryOne<{
      id: number;
      anonymized_text: string;
    }>(
      "SELECT id, anonymized_text FROM fgd_transcripts WHERE session_id = ? AND COALESCE(is_current, 1) = 1 ORDER BY id DESC LIMIT 1",
      [sessionId]
    );
    if (!transcript) {
      return NextResponse.json(
        { error: "Transkrip sesi ini belum tersedia." },
        { status: 404 }
      );
    }

    const safety = validateTranscriptAnonymizationSafety(transcript.anonymized_text);
    if (!safety.safeToSend) {
      return NextResponse.json(
        {
          error: "Transkrip gagal melewati pemeriksaan anonimitas sebelum analisis AI.",
          warnings: safety.warnings,
        },
        { status: 400 }
      );
    }

    const segments = await queryAll<TranscriptSegmentInput>(
      "SELECT seq, text FROM fgd_transcript_segments WHERE transcript_id = ? ORDER BY seq ASC",
      [transcript.id]
    );
    if (segments.length === 0) {
      return NextResponse.json(
        { error: "Segmen transkrip tidak ditemukan untuk sesi ini." },
        { status: 400 }
      );
    }

    const autoStart = body.auto_start !== false;
    const apiKey = process.env.AI_API_KEY;
    if (autoStart && !apiKey) {
      return NextResponse.json(
        { error: "Environment variable AI_API_KEY belum dikonfigurasi di server." },
        { status: 400 }
      );
    }

    const provider = settings.ai_provider === "anthropic" ? "anthropic" : "openai-compatible";
    const model =
      settings.ai_model ||
      (provider === "anthropic" ? "claude-3-5-sonnet-latest" : "gpt-4o-mini");

    const created = await createVersionedAnalysisRun({
      sessionId,
      transcriptId: transcript.id,
      provider,
      model,
      startedBy: user.userId,
      startedByName: user.name,
      segments,
    });

    if (autoStart && apiKey) {
      void runSystem1Worker({ runId: created.runId, apiKey });
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "FGD_ANALYSIS_RUN",
      entityId: created.runId,
      summary: `Membuat versi analisis v${created.versionNumber} sesi #${sessionId} (${created.totalChunks} chunk, ${provider}/${model})`,
      newValue: {
        run_id: created.runId,
        run_uuid: created.runUuid,
        session_id: sessionId,
        transcript_id: transcript.id,
        version_number: created.versionNumber,
        total_chunks: created.totalChunks,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        ...created,
        riskLevel: safety.riskLevel,
        safetyWarnings: safety.warnings,
        hasTimestampMarkers: safety.hasTimestampMarkers,
      },
      { status: 202 }
    );
  } catch (err) {
    console.error("Create FGD analysis run error:", err);
    return NextResponse.json(
      { error: "Gagal membuat jadwal analisis FGD." },
      { status: 500 }
    );
  }
}
