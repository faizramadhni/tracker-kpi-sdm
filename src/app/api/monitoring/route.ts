import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, queryOne, logAudit } from "@/lib/db";
import {
  applyDisclosureControl,
  GENERIC_SUPPRESSION_MESSAGE,
  resolveMinCellN,
} from "@/lib/disclosure";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const units = await queryAll<{
    id: number;
    name: string;
    active_employees: number;
    invited_count: number;
    responded_count: number;
    recorded_at: string | null;
  }>(
    `
      SELECT u.id, u.name, u.active_employees,
        CASE
          WHEN u.active_employees > 0 THEN u.active_employees
          ELSE COALESCE(latest.invited_count, 0)
        END as invited_count,
        COALESCE(latest.responded_count, 0) as responded_count,
        latest.recorded_at
      FROM units u
      LEFT JOIN (
        SELECT s1.*
        FROM survey_monitoring_snapshots s1
        INNER JOIN (
          SELECT unit_id, MAX(id) as max_id
          FROM survey_monitoring_snapshots
          GROUP BY unit_id
        ) s2 ON s1.id = s2.max_id
      ) latest ON u.id = latest.unit_id
      WHERE u.active_employees > 0
      ORDER BY u.id ASC
    `
  );

  const nudgeLogs = await queryAll(
    `
      SELECT n.*, u.name as unit_name
      FROM survey_nudge_logs n
      LEFT JOIN units u ON n.unit_id = u.id
      ORDER BY n.id DESC LIMIT 100
    `
  );

  const settingsRows = await queryAll<{ key: string; value: string }>(
    "SELECT `key`, value FROM system_settings WHERE `key` IN ('target_response_rate', 'survey_close_date', 'min_respondent_threshold')"
  );
  const settings: Record<string, string> = {};
  for (const r of settingsRows) settings[r.key] = r.value;

  const isSdmRole = ["SUPER_ADMIN", "ADMIN", "KOORDINATOR", "STAF_SDM"].includes(
    user.role
  );
  const { minCellN } = resolveMinCellN(settings.min_respondent_threshold);

  let visibleUnits = units;
  let suppressionNotice: string | null = null;

  if (isSdmRole) {
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "VIEW",
      entityType: "SURVEY_MONITORING",
      summary: `Mengakses data monitoring partisipasi survei per unit (${units.length} unit)`,
    });
  } else {
    const wrapped = units.map((u) => ({
      ...u,
      respondent_count: Math.min(Number(u.invited_count || 0), Number(u.responded_count || 0)),
    }));
    const dRes = applyDisclosureControl(wrapped, {
      minCellN,
      hasComparisonTotal: false,
      suppressExtremeUnder10: false,
    });
    visibleUnits = dRes.visible.map(({ respondent_count: _rc, ...rest }) => rest);
    if (dRes.hasSuppressed) {
      suppressionNotice = GENERIC_SUPPRESSION_MESSAGE;
    }
  }

  return NextResponse.json({
    units: visibleUnits,
    nudgeLogs: isSdmRole ? nudgeLogs : [],
    settings,
    suppressionNotice,
  });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();

    if (body.type === "nudge") {
      const unitId = body.unit_id ? Number(body.unit_id) : null;
      const actionDate = String(
        body.action_date || new Date().toISOString().slice(0, 10)
      );
      const actionTaken = String(body.action_taken || "").trim();
      const pic = String(body.pic || user.name).trim();

      if (!actionTaken) {
        return NextResponse.json(
          { error: "Deskripsi tindakan dorongan wajib diisi." },
          { status: 400 }
        );
      }

      await execute(
        "INSERT INTO survey_nudge_logs (unit_id, action_date, action_taken, pic, created_by) VALUES (?, ?, ?, ?, ?)",
        [unitId, actionDate, actionTaken, pic, user.name]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "SURVEY_NUDGE",
        entityId: unitId ?? "all",
        summary: `Mencatat aksi dorongan survei: ${actionTaken}`,
      });

      return NextResponse.json({ ok: true });
    }

    // Input snapshot manual atau array hasil parsing CSV (tanpa nama responden)
    const rows = Array.isArray(body.rows)
      ? body.rows
      : [
          {
            unit_id: body.unit_id,
            invited_count: body.invited_count,
            responded_count: body.responded_count,
          },
        ];

    let inserted = 0;
    for (const r of rows) {
      let unitId = r.unit_id ? Number(r.unit_id) : 0;
      if (!unitId && r.unit_name) {
        const u = await queryOne<{ id: number }>(
          "SELECT id FROM units WHERE LOWER(name) = LOWER(?)",
          [String(r.unit_name).trim()]
        );
        if (u) unitId = u.id;
      }
      if (!unitId) continue;

      const invited = Math.max(0, Number(r.invited_count || 0));
      const responded = Math.max(0, Number(r.responded_count || 0));
      await execute(
        "INSERT INTO survey_monitoring_snapshots (unit_id, invited_count, responded_count, recorded_by) VALUES (?, ?, ?, ?)",
        [unitId, invited, responded, user.name]
      );
      inserted++;
    }

    if (inserted === 0) {
      return NextResponse.json(
        { error: "Tidak ada baris unit yang valid untuk disimpan." },
        { status: 400 }
      );
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "SURVEY_MONITORING",
      entityId: inserted,
      summary: `Memperbarui data monitoring agregat survei untuk ${inserted} unit`,
    });

    return NextResponse.json({ ok: true, inserted });
  } catch (err) {
    console.error("Monitoring POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan data monitoring." },
      { status: 500 }
    );
  }
}
