import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryAll, queryOne } from "@/lib/db";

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
      entityType: "FGD_SEGMENTS_DENIED",
      entityId: sessionId,
      summary: `Percobaan akses segmen transkrip sesi #${sessionId} ditolak (daftar pengecualian)`,
    });
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  const transcript = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_transcripts WHERE session_id = ? AND COALESCE(is_current, 1) = 1 ORDER BY id DESC LIMIT 1",
    [sessionId]
  );
  if (!transcript) {
    return NextResponse.json({ segments: [] });
  }

  const segments = await queryAll<{ id: number; seq: number; text: string }>(
    "SELECT id, seq, text FROM fgd_transcript_segments WHERE transcript_id = ? ORDER BY seq ASC",
    [transcript.id]
  );

  return NextResponse.json({ transcriptId: transcript.id, segments });
}
