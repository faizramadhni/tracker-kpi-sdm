import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth-utils";

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const currentPassword = String(body.currentPassword || "");
    const newPassword = String(body.newPassword || "");

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { error: "Kata sandi lama dan kata sandi baru wajib diisi." },
        { status: 400 }
      );
    }

    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: "Kata sandi baru minimal 6 karakter." },
        { status: 400 }
      );
    }

    const db = getDb();
    const row = db
      .prepare("SELECT password_hash FROM users WHERE id = ?")
      .get(user.userId) as { password_hash: string } | undefined;

    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return NextResponse.json(
        { error: "Kata sandi lama tidak sesuai." },
        { status: 400 }
      );
    }

    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
      hashPassword(newPassword),
      user.userId
    );

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "USER_PASSWORD",
      entityId: user.userId,
      summary: `Pengguna ${user.username} mengubah kata sandinya sendiri`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Change password error:", err);
    return NextResponse.json(
      { error: "Gagal mengubah kata sandi." },
      { status: 500 }
    );
  }
}
