import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, queryOne, logAudit, UserRole } from "@/lib/db";
import { hashPassword } from "@/lib/auth-utils";

export async function GET() {
  const { errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse) return errorResponse;

  const users = await queryAll(
    "SELECT id, username, name, role, job_title, is_active, created_at FROM users ORDER BY id ASC"
  );

  return NextResponse.json({ users });
}

export async function POST(req: NextRequest) {
  const { user: currentUser, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !currentUser) return errorResponse;

  try {
    const body = await req.json();
    const username = String(body.username || "").trim().toLowerCase();
    const name = String(body.name || "").trim();
    const role = String(body.role || "") as UserRole;
    const jobTitle = String(body.job_title || "").trim();
    const password = String(body.password || "");

    if (!username || !name || !jobTitle || !password) {
      return NextResponse.json(
        { error: "Semua kolom wajib diisi." },
        { status: 400 }
      );
    }

    if (!["SUPER_ADMIN", "ADMIN", "KOORDINATOR", "STAF_SDM", "PIMPINAN", "VISITOR"].includes(role)) {
      return NextResponse.json({ error: "Peran tidak valid." }, { status: 400 });
    }
    if (role === "SUPER_ADMIN" && currentUser.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Hanya Super Admin yang dapat membuat akun Super Admin." },
        { status: 403 }
      );
    }

    const existing = await queryOne(
      "SELECT id FROM users WHERE LOWER(username) = ?",
      [username]
    );
    if (existing) {
      return NextResponse.json(
        { error: "Nama pengguna sudah terdaftar." },
        { status: 409 }
      );
    }

    const result = await execute(
      "INSERT INTO users (username, name, role, job_title, password_hash) VALUES (?, ?, ?, ?, ?)",
      [username, name, role, jobTitle, hashPassword(password)]
    );

    await logAudit({
      userId: currentUser.userId,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: "CREATE",
      entityType: "USER",
      entityId: Number(result.insertId),
      summary: `Menambahkan pengguna baru: ${username} (${role})`,
      newValue: { username, name, role, job_title: jobTitle },
    });

    return NextResponse.json({ ok: true, id: Number(result.insertId) });
  } catch (err) {
    console.error("Create user error:", err);
    return NextResponse.json(
      { error: "Gagal menambahkan pengguna." },
      { status: 500 }
    );
  }
}
