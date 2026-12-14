import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";
import {
  analyzeFgdTranscript,
  anonymizeTranscriptText,
  extractTranscriptTextFromBuffer,
  type EmployeeIdentity,
} from "@/lib/fgd-transcript-analyzer";

const ALLOWED_EXTENSIONS = [".txt", ".md", ".csv", ".srt", ".vtt", ".docx"];

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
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

    // Ambil daftar pegawai untuk penyamaran nama & NIP otomatis (aturan kerahasiaan SDM)
    const employees = await queryAll<EmployeeIdentity>(
      "SELECT nip, nama FROM employees WHERE is_active = 1"
    );

    const { anonymizedText, maskedCount } = anonymizeTranscriptText(
      extractedText,
      employees
    );

    const analysis = analyzeFgdTranscript(anonymizedText, {
      consensusLevel: teamConsensusLevel,
      urgencyScore: teamUrgencyScore,
    });

    const existing = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_transcripts WHERE session_id = ? ORDER BY id DESC LIMIT 1",
      [sessionId]
    );

    let transcriptId: number;
    if (existing) {
      await execute(
        `UPDATE fgd_transcripts
         SET source_filename = ?, anonymized_text = ?, pii_masked_count = ?,
             word_count = ?, segment_count = ?, analysis_json = ?,
             team_observation_notes = ?, team_consensus_level = ?, team_urgency_score = ?,
             uploaded_by = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          sourceFilename,
          anonymizedText,
          maskedCount,
          analysis.word_count,
          analysis.segment_count,
          JSON.stringify(analysis),
          teamObservationNotes || null,
          teamConsensusLevel,
          teamUrgencyScore,
          user.name,
          existing.id,
        ]
      );
      transcriptId = existing.id;
    } else {
      const res = await execute(
        `INSERT INTO fgd_transcripts
         (session_id, source_filename, anonymized_text, pii_masked_count, word_count,
          segment_count, analysis_json, team_observation_notes, team_consensus_level,
          team_urgency_score, uploaded_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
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
          user.name,
        ]
      );
      transcriptId = Number(res.insertId);
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: existing ? "UPDATE" : "CREATE",
      entityType: "FGD_TRANSCRIPT",
      entityId: transcriptId,
      summary: `Mengimpor & menganalisis transkrip FGD sesi #${sessionId} (${sourceFilename}, ${analysis.word_count} kata, ${maskedCount} identitas disamarkan)`,
    });

    return NextResponse.json({
      ok: true,
      transcriptId,
      sourceFilename,
      piiMaskedCount: maskedCount,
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
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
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

    await execute("DELETE FROM fgd_transcripts WHERE id = ?", [id]);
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
