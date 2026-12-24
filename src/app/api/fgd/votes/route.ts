import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const sessionId = Number(searchParams.get("session_id") || 0);

  const votes = sessionId
    ? await queryAll(
        "SELECT * FROM fgd_theme_votes WHERE session_id = ? ORDER BY id DESC",
        [sessionId]
      )
    : await queryAll("SELECT * FROM fgd_theme_votes ORDER BY session_id ASC, id DESC");

  return NextResponse.json({ votes });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const sessionId = Number(body.session_id || 0);
    const themeId = body.theme_id ? Number(body.theme_id) : null;
    const themeCategory = String(body.theme_category || "").trim();
    const cardsGreen = Math.max(0, Number(body.cards_green || 0));
    const cardsYellow = Math.max(0, Number(body.cards_yellow || 0));
    const cardsBlue = Math.max(0, Number(body.cards_blue || 0));
    const stickers = Math.max(0, Number(body.stickers || 0));
    const tradeoffVotes = Math.max(0, Number(body.tradeoff_votes || 0));
    const stickerRecordStatus = stickers > 0 ? "RECORDED_VALUE" : "RECORDED_ZERO";

    if (!sessionId || !themeCategory) {
      return NextResponse.json(
        { error: "session_id dan nama tema wajib diisi." },
        { status: 400 }
      );
    }

    const existing = await queryOne<{ id: number }>(
      "SELECT id FROM fgd_theme_votes WHERE session_id = ? AND LOWER(theme_category) = LOWER(?) LIMIT 1",
      [sessionId, themeCategory]
    );

    if (existing) {
      await execute(
        `UPDATE fgd_theme_votes
         SET theme_id = COALESCE(?, theme_id),
             cards_green = ?, cards_yellow = ?, cards_blue = ?,
             stickers = ?, tradeoff_votes = ?,
             sticker_record_status = ?,
             entered_by = ?, entered_at = NOW()
         WHERE id = ?`,
        [
          themeId,
          cardsGreen,
          cardsYellow,
          cardsBlue,
          stickers,
          tradeoffVotes,
          stickerRecordStatus,
          user.name,
          existing.id,
        ]
      );
    } else {
      await execute(
        `INSERT INTO fgd_theme_votes
         (session_id, theme_id, theme_category, cards_green, cards_yellow, cards_blue, stickers, tradeoff_votes, sticker_record_status, entered_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sessionId,
          themeId,
          themeCategory,
          cardsGreen,
          cardsYellow,
          cardsBlue,
          stickers,
          tradeoffVotes,
          stickerRecordStatus,
          user.name,
        ]
      );
    }

    // Sinkronkan sticker_count pada baris tema terkait di sesi ini
    await execute(
      "UPDATE fgd_qualitative_themes SET sticker_count = ? WHERE session_id = ? AND LOWER(theme_category) = LOWER(?) AND deleted_at IS NULL",
      [stickers, sessionId, themeCategory]
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: existing ? "UPDATE" : "CREATE",
      entityType: "FGD_THEME_VOTES",
      entityId: existing?.id || sessionId,
      summary: `Menyimpan Format D2 (kartu & stiker) tema "${themeCategory}" sesi #${sessionId}`,
      newValue: {
        session_id: sessionId,
        theme_category: themeCategory,
        cards_green: cardsGreen,
        cards_yellow: cardsYellow,
        cards_blue: cardsBlue,
        stickers,
        tradeoff_votes: tradeoffVotes,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("FGD votes POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan data kartu & stiker (Format D2)." },
      { status: 500 }
    );
  }
}
