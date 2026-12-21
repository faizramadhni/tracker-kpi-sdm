import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryOne } from "@/lib/db";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";
import { getAnalysisRunById } from "@/lib/fgd-analysis-run-store";
import { runSystem2Worker } from "@/lib/fgd-system2-pipeline";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role);
  if (!perms.canRunSystem2) {
    return NextResponse.json(
      { error: "Akses ditolak: hanya Super Admin atau Admin SDM yang dapat menjalankan System 2." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const runId = Number(id || 0);
  if (!runId) {
    return NextResponse.json({ error: "ID run tidak valid." }, { status: 400 });
  }

  const flagRow = await queryOne<{ value: string }>(
    "SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'"
  );
  if (flagRow?.value !== "1") {
    return NextResponse.json(
      { error: "Fitur analisis dua lapisan belum diaktifkan (ai_two_layer_enabled = 0)." },
      { status: 403 }
    );
  }

  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Environment variable AI_API_KEY belum dikonfigurasi di server." },
      { status: 400 }
    );
  }

  const run = await getAnalysisRunById(runId);
  if (!run) {
    return NextResponse.json({ error: "Run analisis tidak ditemukan." }, { status: 404 });
  }

  const excluded = await queryOne<{ id: number }>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ?",
    [run.session_id, user.userId]
  );
  if (excluded) {
    return NextResponse.json(
      { error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini." },
      { status: 403 }
    );
  }

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "UPDATE",
    entityType: "FGD_SYSTEM2_TRIGGER",
    entityId: runId,
    summary: `Memulai analisis System 2 pada run v${run.version_number} sesi #${run.session_id}`,
  });

  void runSystem2Worker({ runId, apiKey });

  return NextResponse.json(
    { ok: true, runId, message: "System 2 dimulai secara asinkron." },
    { status: 202 }
  );
}
