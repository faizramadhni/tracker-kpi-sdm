import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";
import {
  anonymizeTranscriptText,
  type EmployeeIdentity,
} from "@/lib/fgd-transcript-analyzer";
import { parseCardStickerCsv, validateIkRules } from "@/lib/fgd-efficiency";

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const sessionId = Number(body.session_id || 0);
    const rawCsv = String(body.raw_text || "");
    const commit = Boolean(body.commit);

    if (!sessionId || !rawCsv.trim()) {
      return NextResponse.json(
        { error: "session_id dan teks CSV/tempel wajib diisi." },
        { status: 400 }
      );
    }

    const session = await queryOne<{ id: number; participant_count: number }>(
      "SELECT id, participant_count FROM fgd_sessions WHERE id = ?",
      [sessionId]
    );
    if (!session) {
      return NextResponse.json({ error: "Sesi FGD tidak ditemukan." }, { status: 404 });
    }

    const { rows, errors } = parseCardStickerCsv(rawCsv);
    const employees = await queryAll<EmployeeIdentity>(
      "SELECT nip, nama, email FROM employees"
    );

    let totalMasked = 0;
    const maskedRows = rows.map((r) => {
      const m = anonymizeTranscriptText(r.isi, employees);
      totalMasked += m.maskedCount;
      return { ...r, isi: m.anonymizedText };
    });

    const warnings = validateIkRules(Number(session.participant_count || 0), maskedRows);

    if (!commit) {
      return NextResponse.json({
        preview: true,
        rows: maskedRows,
        errors,
        warnings,
        maskedCount: totalMasked,
      });
    }

    if (errors.length > 0 && maskedRows.length === 0) {
      return NextResponse.json(
        { error: errors[0] || "Data CSV tidak valid." },
        { status: 400 }
      );
    }

    // Agregasikan per tema ke fgd_theme_votes
    const agg = new Map<
      string,
      { tema: string; green: number; yellow: number; blue: number; stickers: number }
    >();
    for (const r of maskedRows) {
      const key = r.tema.trim().toLowerCase();
      const cur = agg.get(key) || {
        tema: r.tema.trim(),
        green: 0,
        yellow: 0,
        blue: 0,
        stickers: 0,
      };
      if (r.warna === "HIJAU") cur.green += 1;
      else if (r.warna === "KUNING") cur.yellow += 1;
      else cur.blue += 1;
      cur.stickers += r.stiker;
      agg.set(key, cur);
    }

    for (const item of agg.values()) {
      const existing = await queryOne<{ id: number }>(
        "SELECT id FROM fgd_theme_votes WHERE session_id = ? AND LOWER(theme_category) = LOWER(?) LIMIT 1",
        [sessionId, item.tema]
      );
      if (existing) {
        await execute(
          `UPDATE fgd_theme_votes
           SET cards_green = ?, cards_yellow = ?, cards_blue = ?, stickers = ?, entered_by = ?, entered_at = NOW()
           WHERE id = ?`,
          [item.green, item.yellow, item.blue, item.stickers, user.name, existing.id]
        );
      } else {
        await execute(
          `INSERT INTO fgd_theme_votes
           (session_id, theme_category, cards_green, cards_yellow, cards_blue, stickers, tradeoff_votes, entered_by)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
          [sessionId, item.tema, item.green, item.yellow, item.blue, item.stickers, user.name]
        );
      }
      await execute(
        "UPDATE fgd_qualitative_themes SET sticker_count = ? WHERE session_id = ? AND LOWER(theme_category) = LOWER(?) AND deleted_at IS NULL",
        [item.stickers, sessionId, item.tema]
      );
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "FGD_CARDS_IMPORT",
      entityId: sessionId,
      summary: `Mengimpor ${maskedRows.length} kartu & stiker (${agg.size} tema, ${totalMasked} identitas disamarkan) ke sesi #${sessionId}`,
    });

    return NextResponse.json({
      ok: true,
      importedRows: maskedRows.length,
      themesUpdated: agg.size,
      maskedCount: totalMasked,
      warnings,
    });
  } catch (err) {
    console.error("Cards import error:", err);
    return NextResponse.json(
      { error: "Gagal mengimpor data kartu dan stiker." },
      { status: 500 }
    );
  }
}
