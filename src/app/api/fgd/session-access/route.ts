import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";

const VALID_ROLES = ["FASILITATOR", "NOTULEN", "ANALIS"];

export async function GET() {
  const { errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse) return errorResponse;

  // Penugasan FASILITATOR/NOTULEN/ANALIS dinonaktifkan; hanya daftar pengecualian sesi yang aktif.
  const exclusionsList = await queryAll(
    `SELECT e.id, e.session_id, e.user_id, e.reason, e.created_at,
            u.name as user_name, u.username, u.role as user_role,
            s.plan_code, g.name as group_name
     FROM fgd_session_exclusions e
     JOIN users u ON e.user_id = u.id
     JOIN fgd_sessions s ON e.session_id = s.id
     JOIN fgd_job_groups g ON s.group_id = g.id
     ORDER BY e.session_id ASC, e.id DESC`
  );

  const users = await queryAll(
    "SELECT id, username, name, role, job_title FROM users WHERE is_active = 1 AND role IN ('SUPER_ADMIN', 'ADMIN') ORDER BY name ASC"
  );

  return NextResponse.json({ accessList: [], exclusionsList, users });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const type = String(body.type || "");
    const sessionId = Number(body.session_id || 0);
    const targetUserId = Number(body.user_id || 0);

    if (type === "set_exclusions") {
      if (!sessionId) {
        return NextResponse.json({ error: "session_id wajib diisi." }, { status: 400 });
      }
      const userIds = Array.isArray(body.user_ids)
        ? body.user_ids.map((v: unknown) => Number(v)).filter((n: number) => n > 0)
        : [];
      const reason = String(body.reason || "Konflik kepentingan / pengecualian sesi").trim();

      await execute("DELETE FROM fgd_session_exclusions WHERE session_id = ?", [sessionId]);
      for (const uid of userIds) {
        await execute(
          `INSERT INTO fgd_session_exclusions (session_id, user_id, reason, excluded_by)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE reason = VALUES(reason), excluded_by = VALUES(excluded_by)`,
          [sessionId, uid, reason, user.userId]
        );
      }

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_SESSION_EXCLUSION",
        entityId: sessionId,
        summary: `Memperbarui daftar pengecualian sesi FGD #${sessionId} (${userIds.length} akun dikecualikan)`,
        newValue: { session_id: sessionId, user_ids: userIds, reason },
      });

      return NextResponse.json({ ok: true, count: userIds.length });
    }

    if (!sessionId || !targetUserId) {
      return NextResponse.json(
        { error: "session_id dan user_id wajib diisi." },
        { status: 400 }
      );
    }

    if (type === "assign") {
      return NextResponse.json(
        {
          error:
            "Penugasan peran sesi (FASILITATOR/NOTULEN/ANALIS) dinonaktifkan. Gunakan daftar pengecualian sesi.",
        },
        { status: 410 }
      );
    }

    if (type === "exclude") {
      const reason = String(body.reason || "").trim();
      if (reason.length < 3) {
        return NextResponse.json(
          { error: "Alasan pengecualian wajib diisi (minimal 3 karakter)." },
          { status: 400 }
        );
      }

      await execute(
        "DELETE FROM fgd_session_access WHERE session_id = ? AND user_id = ?",
        [sessionId, targetUserId]
      );

      const res = await execute(
        `INSERT INTO fgd_session_exclusions (session_id, user_id, reason, excluded_by)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE reason = VALUES(reason), excluded_by = VALUES(excluded_by)`,
        [sessionId, targetUserId, reason, user.userId]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_SESSION_EXCLUSION",
        entityId: Number(res.insertId || 0),
        summary: `Mengecualikan user #${targetUserId} dari sesi FGD #${sessionId}`,
        reason,
        newValue: { session_id: sessionId, user_id: targetUserId, reason },
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Tipe operasi tidak dikenali." }, { status: 400 });
  } catch (err) {
    console.error("FGD session-access POST error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui akses atau pengecualian sesi FGD." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");
  const id = Number(searchParams.get("id") || 0);
  if (!id || type !== "exclusion") {
    if (type === "access") {
      return NextResponse.json(
        { error: "Penugasan peran sesi (FASILITATOR/NOTULEN/ANALIS) dinonaktifkan." },
        { status: 410 }
      );
    }
    return NextResponse.json({ error: "Parameter hapus tidak valid." }, { status: 400 });
  }

  await execute("DELETE FROM fgd_session_exclusions WHERE id = ?", [id]);

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "DELETE",
    entityType: "FGD_SESSION_EXCLUSION",
    entityId: id,
    summary: `Menghapus entri pengecualian sesi FGD #${id}`,
  });

  return NextResponse.json({ ok: true });
}
