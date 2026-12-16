import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";
import {
  analyzeFgdTranscript,
  anonymizeTranscriptText,
  calculateThemeRelevanceScore,
  extractTranscriptTextFromBuffer,
  splitTranscriptSegments,
  type EmployeeIdentity,
} from "@/lib/fgd-transcript-analyzer";

const ALLOWED_EXTENSIONS = [".txt", ".md", ".csv", ".srt", ".vtt", ".docx"];

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(req.url);
  const sessionId = Number(searchParams.get("session_id") || 0);
  if (!sessionId) {
    return NextResponse.json(
      { error: "Parameter session_id wajib diisi." },
      { status: 400 }
    );
  }

  const excluded = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
    [sessionId, user.userId]
  );
  if (excluded) {
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "VIEW",
      entityType: "FGD_TRANSCRIPT_DENIED",
      entityId: sessionId,
      summary: `Percobaan akses transkrip FGD sesi #${sessionId} ditolak (daftar pengecualian)`,
    });
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  const transcript = await queryOne<{
    id: number;
    session_id: number;
    source_filename: string | null;
    anonymized_text: string;
    team_observation_notes: string | null;
    version: number;
    retention_until: string | null;
    recording_deleted_at: string | null;
    updated_at: string;
  }>(
    `SELECT id, session_id, source_filename, anonymized_text, team_observation_notes,
            COALESCE(version, 1) as version, retention_until, recording_deleted_at, updated_at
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

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "VIEW",
    entityType: "FGD_TRANSCRIPT_RAW",
    entityId: transcript.id,
    summary: `Membuka teks transkrip & catatan observasi sesi #${sessionId} (versi ${transcript.version})`,
  });

  return NextResponse.json({ transcript });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const formData = await req.formData();
    const sessionId = Number(formData.get("session_id") || 0);
    if (!sessionId) {
      return NextResponse.json(
        { error: "Pilih sesi FGD terlebih dahulu." },
        { status: 400 }
      );
    }

    const sessionRow = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_sessions WHERE id = ?",
      [sessionId]
    );
    if (!sessionRow) {
      return NextResponse.json(
        { error: "Sesi FGD tidak ditemukan." },
        { status: 404 }
      );
    }

    const excluded = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
      [sessionId, user.userId]
    );
    if (excluded) {
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_TRANSCRIPT_DENIED",
        entityId: sessionId,
        summary: `Percobaan unggah transkrip FGD sesi #${sessionId} ditolak (daftar pengecualian)`,
      });
      return NextResponse.json(
        { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
        { status: 403 }
      );
    }

    const fileEntry = formData.get("file");
    const rawTextInput = String(formData.get("raw_text") || "").trim();
    const teamObservationNotes = String(
      formData.get("team_observation_notes") || ""
    ).trim();
    const teamConsensusLevelRaw = String(
      formData.get("team_consensus_level") || "SEBAGIAN"
    )
      .trim()
      .toUpperCase();
    const teamConsensusLevel = ["MAYORITAS", "SEBAGIAN", "TUNGGAL"].includes(
      teamConsensusLevelRaw
    )
      ? teamConsensusLevelRaw
      : "SEBAGIAN";
    const teamUrgencyScore = Math.min(
      5,
      Math.max(1, Number(formData.get("team_urgency_score") || 3))
    );
    const extraMaskWordsRaw = String(formData.get("extra_mask_words") || "").trim();
    const extraMaskWords = extraMaskWordsRaw
      ? extraMaskWordsRaw
          .split(/[\n,;]+/)
          .map((w) => w.trim())
          .filter(Boolean)
      : [];

    let extractedText = rawTextInput;
    let sourceFilename = "Input Teks Langsung";

    if (fileEntry && fileEntry instanceof File && fileEntry.size > 0) {
      const lowerName = fileEntry.name.toLowerCase();
      const hasValidExt = ALLOWED_EXTENSIONS.some((ext) =>
        lowerName.endsWith(ext)
      );
      if (!hasValidExt) {
        return NextResponse.json(
          {
            error:
              "Format file tidak didukung. Gunakan .txt, .docx, .srt, .vtt, .md, atau .csv.",
          },
          { status: 400 }
        );
      }
      if (fileEntry.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { error: "Ukuran file transkrip maksimal 5 MB." },
          { status: 400 }
        );
      }

      const arrayBuffer = await fileEntry.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      extractedText = extractTranscriptTextFromBuffer(fileEntry.name, buffer);
      sourceFilename = fileEntry.name;
    }

    if (!extractedText || extractedText.length < 20) {
      return NextResponse.json(
        {
          error:
            "Isi transkrip terlalu singkat atau kosong (minimal 20 karakter).",
        },
        { status: 400 }
      );
    }

    // Ambil daftar seluruh pegawai (aktif & nonaktif) untuk penyamaran nama, email & NIP otomatis
    const employees = await queryAll<EmployeeIdentity>(
      "SELECT nip, nama, email FROM employees"
    );

    const { anonymizedText, maskedCount, maskBreakdown } = anonymizeTranscriptText(
      extractedText,
      employees,
      extraMaskWords
    );

    const analysis = analyzeFgdTranscript(anonymizedText, {
      consensusLevel: teamConsensusLevel,
      urgencyScore: teamUrgencyScore,
    });

    const existing = await queryOne<{ id: number; version: number }>(
      "SELECT id, COALESCE(version, 1) as version FROM fgd_transcripts WHERE session_id = ? AND COALESCE(is_current, 1) = 1 ORDER BY id DESC LIMIT 1",
      [sessionId]
    );

    const nextVersion = existing ? Number(existing.version) + 1 : 1;
    if (existing) {
      await execute(
        "UPDATE fgd_transcripts SET is_current = 0 WHERE session_id = ?",
        [sessionId]
      );
    }

    const res = await execute(
      `INSERT INTO fgd_transcripts
       (session_id, source_filename, anonymized_text, pii_masked_count, word_count,
        segment_count, analysis_json, team_observation_notes, team_consensus_level,
        team_urgency_score, extra_mask_words, version, is_current, uploaded_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NOW())`,
      [
        sessionId,
        sourceFilename,
        anonymizedText,
        maskedCount,
        analysis.word_count,
        analysis.segment_count,
        JSON.stringify(analysis),
        teamObservationNotes || null,
        teamConsensusLevel,
        teamUrgencyScore,
        extraMaskWordsRaw || null,
        nextVersion,
        user.name,
      ]
    );
    const transcriptId = Number(res.insertId);

    const segments = splitTranscriptSegments(anonymizedText);
    for (const seg of segments) {
      await execute(
        "INSERT INTO fgd_transcript_segments (transcript_id, seq, text) VALUES (?, ?, ?)",
        [transcriptId, seg.seq, seg.text]
      );
    }

    // Sumber Primer: Otomatis sinkronkan kandidat tema dari transkrip ke fgd_qualitative_themes
    // Hapus tema otomatis sebelumnya pada sesi yang sama agar re-upload tidak menduplikasi (tema MANUAL tetap aman)
    await execute(
      "DELETE FROM fgd_qualitative_themes WHERE session_id = ? AND source_type IN ('TRANSKRIP', 'TRIANGULASI', 'TRANSKRIP_OBSERVASI')",
      [sessionId]
    );

    const autoSourceType = "TRANSKRIP_OBSERVASI";
    let autoSavedThemesCount = 0;

    for (const cand of analysis.theme_candidates) {
      const otherSessions = await queryAll<{ session_id: number }>(
        "SELECT DISTINCT session_id FROM fgd_qualitative_themes WHERE LOWER(theme_category) = LOWER(?) AND session_id != ?",
        [cand.theme_category, sessionId]
      );
      const isStrongTheme = otherSessions.length >= 1 ? 1 : 0;
      const relevanceScore = 0;

      const quote =
        cand.candidate_quotes[0] ||
        `Tema "${cand.theme_category}" dibahas dalam diskusi sesi.`;
      const solution = cand.candidate_solutions[0] || null;
      const autoSituasi = cand.candidate_quotes[0] || null;
      const autoBukti = JSON.stringify({ segments: [1], cards: [] });

      await execute(
        `INSERT INTO fgd_qualitative_themes
         (session_id, theme_category, frequency, sticker_count, anonymized_quote,
          situasi, impact_note, root_cause_note, proposed_solution, bukti, action_category, is_strong_theme,
          csi_dimension, mapped_aspect, linked_survey_items, mapped_items, source_type, team_urgency_score, consensus_level, relevance_score,
          mapping_status, theme_status)
         VALUES (?, ?, ?, 0, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USULAN', 'DRAF')`,
        [
          sessionId,
          cand.theme_category,
          Math.max(1, cand.mention_count),
          quote,
          autoSituasi,
          solution,
          autoBukti,
          cand.suggested_action_category,
          isStrongTheme,
          cand.csi_dimension,
          cand.theme_category === "Atasan" ? null : cand.csi_dimension,
          cand.suggested_survey_items,
          cand.suggested_survey_items,
          autoSourceType,
          teamUrgencyScore,
          teamConsensusLevel,
          relevanceScore,
        ]
      );

      if (otherSessions.length >= 1) {
        await execute(
          "UPDATE fgd_qualitative_themes SET is_strong_theme = 1 WHERE LOWER(theme_category) = LOWER(?)",
          [cand.theme_category]
        );
      }
      autoSavedThemesCount += 1;
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: existing ? "UPDATE" : "CREATE",
      entityType: "FGD_TRANSCRIPT",
      entityId: transcriptId,
      summary: `Mengimpor & menganalisis transkrip FGD sesi #${sessionId} (${sourceFilename}, ${analysis.word_count} kata, ${maskedCount} identitas disamarkan, ${autoSavedThemesCount} tema otomatis disimpan)`,
    });

    return NextResponse.json({
      ok: true,
      transcriptId,
      sourceFilename,
      piiMaskedCount: maskedCount,
      maskBreakdown,
      autoSavedThemesCount,
      analysis,
    });
  } catch (err) {
    console.error("FGD transcript POST error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal memproses file transkrip FGD.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id") || 0);
    if (!id) {
      return NextResponse.json(
        { error: "ID transkrip tidak valid." },
        { status: 400 }
      );
    }

    const existing = await queryOne<{ session_id: number }>(
      "SELECT session_id FROM fgd_transcripts WHERE id = ?",
      [id]
    );

    await execute("DELETE FROM fgd_transcripts WHERE id = ?", [id]);
    if (existing?.session_id) {
      await execute(
        "DELETE FROM fgd_qualitative_themes WHERE session_id = ? AND source_type IN ('TRANSKRIP', 'TRIANGULASI')",
        [existing.session_id]
      );
    }
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "DELETE",
      entityType: "FGD_TRANSCRIPT",
      entityId: id,
      summary: `Menghapus transkrip FGD #${id}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("FGD transcript DELETE error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus transkrip FGD." },
      { status: 500 }
    );
  }
}
