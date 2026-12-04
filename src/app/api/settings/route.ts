import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const updates = body.updates as Record<string, string>;
    if (!updates || typeof updates !== "object") {
      return NextResponse.json({ error: "Format pembaruan tidak valid." }, { status: 400 });
    }

    const allowedKeys = [
      "min_respondent_threshold",
      "target_response_rate",
      "kpi_satisfied_definition",
      "kpi_csi_threshold",
      "kpi_target_pct",
      "survey_close_date",
    ];

    const db = getDb();
    const oldValues: Record<string, string> = {};
    const newValues: Record<string, string> = {};

    const stmtGet = db.prepare("SELECT value FROM system_settings WHERE key = ?");
    const stmtUpsert = db.prepare(`
      INSERT INTO system_settings (key, value, updated_by, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_by = excluded.updated_by,
        updated_at = datetime('now')
    `);

    for (const [key, val] of Object.entries(updates)) {
      if (!allowedKeys.includes(key)) continue;
      const existing = stmtGet.get(key) as { value: string } | undefined;
      oldValues[key] = existing?.value ?? "";
      newValues[key] = String(val ?? "").trim();
      stmtUpsert.run(key, newValues[key], user.userId);
    }

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "SYSTEM_SETTINGS",
      entityId: "kpi_config",
      summary: "Memperbarui pengaturan KPI & ambang kerahasiaan",
      oldValue: oldValues,
      newValue: newValues,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update settings error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui pengaturan." },
      { status: 500 }
    );
  }
}
