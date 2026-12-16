import { NextRequest, NextResponse } from "next/server";
import { queryOne, logAudit, UserRole } from "@/lib/db";
import { verifyPassword } from "@/lib/auth-utils";
import { setSessionCookie } from "@/lib/auth";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from "@/lib/security";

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

    const clientIp =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "local";
    const rateKey = `${clientIp}::${username}`;
    const rateCheck = checkLoginRateLimit(rateKey);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak percobaan masuk gagal. Coba lagi dalam ${rateCheck.retryAfterSeconds} detik.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
        }
      );
    }

    const user = await queryOne<{
      id: number;
      username: string;
      name: string;
      role: UserRole;
      job_title: string;
      password_hash: string;
      is_active: number;
    }>(
      "SELECT id, username, name, role, job_title, password_hash, is_active FROM users WHERE LOWER(username) = ?",
      [username]
    );

    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      recordLoginFailure(rateKey);
      return NextResponse.json(
        { error: "Nama pengguna atau kata sandi salah." },
        { status: 401 }
      );
    }

    clearLoginFailures(rateKey);

    await setSessionCookie({
      userId: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
    });

    await logAudit({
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
