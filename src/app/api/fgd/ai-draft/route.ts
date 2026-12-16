import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";
import {
  anonymizeTranscriptText,
  splitTranscriptSegments,
  type EmployeeIdentity,
} from "@/lib/fgd-transcript-analyzer";
import {
  runAiDraftPipeline,
  type AiProviderName,
} from "@/lib/ai-draft";

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const action = String(body.action || "preview").toLowerCase();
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

    const settingsRows = await queryAll<{ key: string; value: string }>(
      "SELECT `key`, value FROM system_settings WHERE `key` IN ('ai_draft_enabled', 'ai_provider', 'ai_model')"
    );
    const settings: Record<string, string> = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    const aiEnabled = settings.ai_draft_enabled === "1";
    const provider: AiProviderName =
      settings.ai_provider === "anthropic" ? "anthropic" : "openai-compatible";
    const model = settings.ai_model || (provider === "anthropic" ? "claude-3-5-sonnet-latest" : "gpt-4o-mini");
    const apiKey = process.env.AI_API_KEY;

    const transcript = await queryOne<{
      id: number;
      anonymized_text: string;
      extra_mask_words: string | null;
    }>(
      "SELECT id, anonymized_text, extra_mask_words FROM fgd_transcripts WHERE session_id = ? AND COALESCE(is_current, 1) = 1 ORDER BY id DESC LIMIT 1",
      [sessionId]
    );
    if (!transcript) {
      return NextResponse.json(
        { error: "Transkrip sesi ini belum tersedia." },
        { status: 404 }
      );
    }

    const employees = await queryAll<EmployeeIdentity>(
      "SELECT nip, nama, email FROM employees"
    );
    const extraWords = transcript.extra_mask_words
      ? transcript.extra_mask_words.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const { anonymizedText } = anonymizeTranscriptText(
      transcript.anonymized_text,
      employees,
      extraWords
    );
    const segments = splitTranscriptSegments(anonymizedText);

    const votes = await queryAll<{
      theme_category: string;
      cards_green: number;
      cards_yellow: number;
      cards_blue: number;
      stickers: number;
    }>(
      "SELECT theme_category, cards_green, cards_yellow, cards_blue, stickers FROM fgd_theme_votes WHERE session_id = ?",
      [sessionId]
    );

    const payloadText = [
      "SEGMEN TRANSKRIP TERSAMARKAN:",
      ...segments.map((s) => `[Segmen #${s.seq}] ${s.text}`),
      "",
      "DATA KARTU & STIKER (FORMAT D2):",
      ...(votes.length > 0
        ? votes.map(
            (v) =>
              `- ${v.theme_category}: hijau=${v.cards_green}, kuning=${v.cards_yellow}, biru=${v.cards_blue}, stiker=${v.stickers}`
          )
        : ["Belum ada data kartu/stiker."]),
    ].join("\n");

    const textHash = createHash("sha256").update(payloadText).digest("hex");

    if (action === "preview") {
      return NextResponse.json({
        aiEnabled,
        hasApiKey: Boolean(apiKey),
        provider,
        model,
        textSize: payloadText.length,
        textHash,
        previewText: payloadText,
        segmentCount: segments.length,
      });
    }

    if (action === "send") {
      if (!aiEnabled) {
        return NextResponse.json(
          { error: "Fitur Draf Analisis AI belum diaktifkan (ai_draft_enabled = 0)." },
          { status: 403 }
        );
      }
      if (!apiKey) {
        return NextResponse.json(
          { error: "Environment variable AI_API_KEY belum dikonfigurasi di server." },
          { status: 400 }
        );
      }

      // Catat di audit_logs tanpa menyimpan isi teks transkrip
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_AI_DRAFT_SEND",
        entityId: sessionId,
        summary: `Mengirim teks tersamarkan sesi #${sessionId} ke ${provider}/${model} (${payloadText.length} karakter, hash: ${textHash.slice(0, 12)})`,
        newValue: {
          session_id: sessionId,
          provider,
          model,
          size: payloadText.length,
          hash: textHash,
        },
      });

      const result = await runAiDraftPipeline({
        aiDraftEnabled: aiEnabled,
        provider,
        model,
        apiKey,
        segments,
        userPrompt: payloadText,
      });

      let savedCount = 0;
      for (const item of result.accepted) {
        await execute(
          `INSERT INTO fgd_qualitative_themes
           (session_id, theme_category, frequency, sticker_count, anonymized_quote,
            situasi, impact_note, root_cause_note, proposed_solution, perbedaan_pendapat,
            keyakinan, keyakinan_alasan, bukti, analysis_source, theme_status,
            mapping_status, mapped_aspect, mapped_items, source_type, updated_by)
           VALUES (?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AI_DRAFT', 'DRAF', 'USULAN', ?, ?, 'TRANSKRIP_OBSERVASI', ?)`,
          [
            sessionId,
            item.label_tema,
            item.kutipan_kandidat || "",
            item.situasi || null,
            item.dampak || null,
            item.akar_masalah || null,
            null,
            item.perbedaan_pendapat || null,
            item.keyakinan,
            item.keyakinan_alasan || null,
            JSON.stringify(item.bukti),
            item.aspek_diusulkan,
            item.butir_diusulkan || null,
            user.userId,
          ]
        );
        savedCount += 1;
      }

      return NextResponse.json({
        ok: true,
        savedCount,
        rejectedCount: result.rejected.length,
        rejectedReasons: result.rejected.map((r) => r.reason),
      });
    }

    return NextResponse.json({ error: "Aksi tidak valid." }, { status: 400 });
  } catch (err) {
    console.error("FGD AI draft error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memproses draf analisis AI." },
      { status: 500 }
    );
  }
}
