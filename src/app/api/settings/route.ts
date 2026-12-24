import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryOne, logAudit } from "@/lib/db";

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
      "min_response_rate_pct",
      "survey_p2_date",
      "definition_approval",
      "theme_mapping_approval",
      "report_version",
      "report_status",
      "report_survey_ref",
      "fgd_data_mode",
      "transcript_retention_days",
      "ai_draft_enabled",
      "ai_two_layer_enabled",
      "ai_provider",
      "ai_model",
    ];

    const oldValues: Record<string, string> = {};
    const newValues: Record<string, string> = {};

    for (const [key, val] of Object.entries(updates)) {
      if (!allowedKeys.includes(key)) continue;
      const existing = await queryOne<{ value: string }>(
        "SELECT value FROM system_settings WHERE `key` = ?",
        [key]
      );
      oldValues[key] = existing?.value ?? "";
      newValues[key] = String(val ?? "").trim();
      await execute(
        `INSERT INTO system_settings (\`key\`, value, updated_by, updated_at)
         VALUES (?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           value = VALUES(value),
           updated_by = VALUES(updated_by),
           updated_at = NOW()`,
        [key, newValues[key], user.userId]
      );
    }

    await logAudit({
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
