import { NextRequest, NextResponse } from "next/server";
import { getDb, logAudit, UserRole } from "@/lib/db";
import { verifyPassword } from "@/lib/auth-utils";
import { setSessionCookie } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!username || !password) {
      return NextResponse.json(
        { error: "Nama pengguna dan kata sandi wajib diisi." },
        { status: 400 }
      );
    }

    const db = getDb();
    const user = db
      .prepare(
        "SELECT id, username, name, role, job_title, password_hash, is_active FROM users WHERE LOWER(username) = ?"
      )
      .get(username) as
      | {
          id: number;
          username: string;
          name: string;
          role: UserRole;
          job_title: string;
          password_hash: string;
          is_active: number;
        }
      | undefined;

    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json(
        { error: "Nama pengguna atau kata sandi salah." },
        { status: 401 }
      );
    }

    await setSessionCookie({
      userId: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
    });

    logAudit({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: "LOGIN",
      entityType: "AUTH",
      entityId: user.id,
      summary: `Pengguna ${user.username} (${user.role}) berhasil masuk ke sistem`,
    });

    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        job_title: user.job_title,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses login." },
      { status: 500 }
    );
  }
}
