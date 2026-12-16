import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, queryOne, logAudit, UserRole } from "@/lib/db";
import { hashPassword } from "@/lib/auth-utils";

export async function GET() {
  const { errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse) return errorResponse;

  const users = await queryAll(
    "SELECT id, username, name, role, job_title, is_active, COALESCE(is_reviewer, 0) as is_reviewer, created_at FROM users ORDER BY id ASC"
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

export async function PATCH(req: NextRequest) {
  const { user: currentUser, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !currentUser) return errorResponse;

  try {
    const body = await req.json();
    const id = Number(body.id);
    if (!id) {
      return NextResponse.json(
        { error: "ID pengguna wajib diisi." },
        { status: 400 }
      );
    }

    const existing = await queryOne<{
      id: number;
      username: string;
      name: string;
      role: UserRole;
      job_title: string;
      is_active: number;
      is_reviewer: number;
    }>(
      "SELECT id, username, name, role, job_title, is_active, COALESCE(is_reviewer, 0) as is_reviewer FROM users WHERE id = ?",
      [id]
    );

    if (!existing) {
      return NextResponse.json(
        { error: "Pengguna tidak ditemukan." },
        { status: 404 }
      );
    }

    const nextRole = (body.role !== undefined
      ? String(body.role)
      : existing.role) as UserRole;
    const nextActive =
      body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

    if (
      !["SUPER_ADMIN", "ADMIN", "KOORDINATOR", "STAF_SDM", "PIMPINAN", "VISITOR"].includes(
        nextRole
      )
    ) {
      return NextResponse.json({ error: "Peran tidak valid." }, { status: 400 });
    }

    const isActualSuperAdmin =
      currentUser.actualRole === "SUPER_ADMIN" ||
      currentUser.role === "SUPER_ADMIN";

    if (
      (existing.role === "SUPER_ADMIN" || nextRole === "SUPER_ADMIN") &&
      !isActualSuperAdmin
    ) {
      return NextResponse.json(
        { error: "Hanya Super Admin yang dapat mengubah akun Super Admin." },
        { status: 403 }
      );
    }

    if (id === currentUser.userId && (nextRole !== existing.role || nextActive === 0)) {
      return NextResponse.json(
        { error: "Anda tidak dapat mengubah peran atau menonaktifkan akun sendiri." },
        { status: 400 }
      );
    }

    if (body.is_reviewer !== undefined && !isActualSuperAdmin) {
      return NextResponse.json(
        { error: "Hanya Super Admin yang dapat mengatur status Peninjau (is_reviewer)." },
        { status: 403 }
      );
    }
    const nextReviewer =
      body.is_reviewer !== undefined
        ? body.is_reviewer
          ? 1
          : 0
        : existing.is_reviewer;

    await execute(
      "UPDATE users SET role = ?, is_active = ?, is_reviewer = ? WHERE id = ?",
      [nextRole, nextActive, nextReviewer, id]
    );

    await logAudit({
      userId: currentUser.userId,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: "UPDATE",
      entityType: "USER",
      entityId: id,
      summary: `Mengubah akun ${existing.username} (${existing.name}): peran ${existing.role} -> ${nextRole}, status ${nextActive ? "Aktif" : "Nonaktif"}, peninjau ${nextReviewer}`,
      oldValue: { role: existing.role, is_active: existing.is_active, is_reviewer: existing.is_reviewer },
      newValue: { role: nextRole, is_active: nextActive, is_reviewer: nextReviewer },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update user error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui pengguna." },
      { status: 500 }
    );
  }
}
