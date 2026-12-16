import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";

const VALID_ROLES = ["FASILITATOR", "NOTULEN", "ANALIS"];

export async function GET() {
  const { errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse) return errorResponse;

  const accessList = await queryAll(
    `SELECT a.id, a.session_id, a.user_id, a.role_in_session, a.created_at,
            u.name as user_name, u.username, u.role as user_role,
            s.plan_code, g.name as group_name
     FROM fgd_session_access a
     JOIN users u ON a.user_id = u.id
     JOIN fgd_sessions s ON a.session_id = s.id
     JOIN fgd_job_groups g ON s.group_id = g.id
     ORDER BY a.session_id ASC, a.id DESC`
  );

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
    "SELECT id, username, name, role, job_title FROM users WHERE is_active = 1 ORDER BY name ASC"
  );

  return NextResponse.json({ accessList, exclusionsList, users });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const type = String(body.type || "");
    const sessionId = Number(body.session_id || 0);
    const targetUserId = Number(body.user_id || 0);

    if (!sessionId || !targetUserId) {
      return NextResponse.json(
        { error: "session_id dan user_id wajib diisi." },
        { status: 400 }
      );
    }

    if (type === "assign") {
      const roleInSession = String(body.role_in_session || "").trim().toUpperCase();
      if (!VALID_ROLES.includes(roleInSession)) {
        return NextResponse.json(
          { error: "Peran sesi harus FASILITATOR, NOTULEN, atau ANALIS." },
          { status: 400 }
        );
      }

      const excluded = await queryOne<{ id: number; reason: string }>(
        "SELECT id, reason FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
        [sessionId, targetUserId]
      );
      if (excluded) {
        return NextResponse.json(
          {
            error:
              "Pengguna berada dalam daftar pengecualian sesi ini (konflik kepentingan) dan tidak dapat ditugaskan.",
          },
          { status: 409 }
        );
      }

      const res = await execute(
        `INSERT INTO fgd_session_access (session_id, user_id, role_in_session, assigned_by)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE role_in_session = VALUES(role_in_session), assigned_by = VALUES(assigned_by)`,
        [sessionId, targetUserId, roleInSession, user.userId]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_SESSION_ACCESS",
        entityId: Number(res.insertId || 0),
        summary: `Menugaskan user #${targetUserId} ke sesi FGD #${sessionId} sebagai ${roleInSession}`,
        newValue: { session_id: sessionId, user_id: targetUserId, role_in_session: roleInSession },
      });

      return NextResponse.json({ ok: true });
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
  if (!id || (type !== "access" && type !== "exclusion")) {
    return NextResponse.json({ error: "Parameter hapus tidak valid." }, { status: 400 });
  }

  const table = type === "access" ? "fgd_session_access" : "fgd_session_exclusions";
  await execute(`DELETE FROM ${table} WHERE id = ?`, [id]);

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "DELETE",
    entityType: type === "access" ? "FGD_SESSION_ACCESS" : "FGD_SESSION_EXCLUSION",
    entityId: id,
    summary: `Menghapus entri ${type} sesi FGD #${id}`,
  });

  return NextResponse.json({ ok: true });
}
