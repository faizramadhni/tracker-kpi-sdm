import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";

export function calculateRetentionUntil(
  approvedDateIso: string,
  retentionDays: number
): string {
  const d = new Date(approvedDateIso);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Tanggal persetujuan Final tidak valid.");
  }
  d.setUTCDate(d.getUTCDate() + Math.max(1, retentionDays));
  return d.toISOString().slice(0, 10);
}

/**
 * Daftar pengingat retensi bagi Peninjau (is_reviewer = 1) atau SUPER_ADMIN / ADMIN.
 */
export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const userRow = await queryOne<{ is_reviewer: number }>(
    "SELECT COALESCE(is_reviewer, 0) as is_reviewer FROM users WHERE id = ?",
    [user.userId]
  );
  const isAuthorized =
    user.role === "SUPER_ADMIN" ||
    user.role === "ADMIN" ||
    Number(userRow?.is_reviewer || 0) === 1;

  if (!isAuthorized) {
    return NextResponse.json(
      { error: "Hanya Peninjau atau Admin yang dapat melihat pengingat retensi." },
      { status: 403 }
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const reminders = await queryAll(
    `SELECT tr.id, tr.session_id, s.plan_code, g.name as group_name,
            tr.retention_until, tr.recording_deleted_at, tr.version
     FROM fgd_transcripts tr
     JOIN fgd_sessions s ON tr.session_id = s.id
     JOIN fgd_job_groups g ON s.group_id = g.id
     WHERE COALESCE(tr.is_current, 1) = 1
       AND tr.retention_until IS NOT NULL
       AND tr.retention_until <= ?
       AND tr.recording_deleted_at IS NULL
     ORDER BY tr.retention_until ASC`,
    [todayIso]
  );

  return NextResponse.json({ todayIso, reminders });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const type = String(body.type || "");

    if (type === "set_retention") {
      const settingRow = await queryOne<{ value: string }>(
        "SELECT value FROM system_settings WHERE `key` = 'transcript_retention_days'"
      );
      const days = Math.max(1, Number(settingRow?.value || 30));
      const approvedDate = String(
        body.approved_date || new Date().toISOString().slice(0, 10)
      );
      const retentionUntil = calculateRetentionUntil(approvedDate, days);

      await execute(
        "UPDATE fgd_transcripts SET retention_until = ? WHERE COALESCE(is_current, 1) = 1",
        [retentionUntil]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_RETENTION",
        summary: `Menetapkan batas retensi transkrip hingga ${retentionUntil} (${days} hari sejak persetujuan Final ${approvedDate})`,
        newValue: { approvedDate, retentionDays: days, retentionUntil },
      });

      return NextResponse.json({ ok: true, retentionUntil, retentionDays: days });
    }

    if (type === "mark_recording_deleted") {
      const sessionId = Number(body.session_id || 0);
      if (!sessionId) {
        return NextResponse.json({ error: "session_id wajib diisi." }, { status: 400 });
      }
      const deletedAt = new Date().toISOString().slice(0, 19).replace("T", " ");
      await execute(
        "UPDATE fgd_sessions SET recording_deleted_at = ? WHERE id = ?",
        [deletedAt, sessionId]
      );
      await execute(
        "UPDATE fgd_transcripts SET recording_deleted_at = ? WHERE session_id = ?",
        [deletedAt, sessionId]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_RETENTION",
        entityId: sessionId,
        summary: `Menandai rekaman & transkrip sesi FGD #${sessionId} telah dihapus secara fisik/manual pada ${deletedAt}`,
        reason: String(body.reason || "Penghapusan rekaman sesuai masa retensi"),
        newValue: { recording_deleted_at: deletedAt },
      });

      return NextResponse.json({ ok: true, recording_deleted_at: deletedAt });
    }

    return NextResponse.json({ error: "Aksi retensi tidak valid." }, { status: 400 });
  } catch (err) {
    console.error("Retention POST error:", err);
    return NextResponse.json(
      { error: "Gagal memproses aksi retensi." },
      { status: 500 }
    );
  }
}
