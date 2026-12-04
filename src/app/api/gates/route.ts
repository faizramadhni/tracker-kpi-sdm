import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const db = getDb();
  const gates = db
    .prepare("SELECT * FROM decision_gates ORDER BY code ASC")
    .all();
  const settingsRows = db
    .prepare("SELECT key, value, description FROM system_settings")
    .all();

  return NextResponse.json({ gates, settings: settingsRows });
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const code = String(body.code || "").toUpperCase();
    const status = String(body.status || "");
    const notes = body.notes !== undefined ? String(body.notes) : null;
    const evidenceUrl =
      body.evidence_url !== undefined ? String(body.evidence_url) : null;

    if (!["A", "B", "C", "D"].includes(code)) {
      return NextResponse.json({ error: "Kode gerbang tidak valid." }, { status: 400 });
    }
    if (!["BELUM", "TERPENUHI"].includes(status)) {
      return NextResponse.json({ error: "Status gerbang tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM decision_gates WHERE code = ?")
      .get(code) as { status: string; title: string } | undefined;

    if (!existing) {
      return NextResponse.json({ error: "Gerbang tidak ditemukan." }, { status: 404 });
    }

    const approvedBy = status === "TERPENUHI" ? user.name : null;
    const approvedAt = status === "TERPENUHI" ? new Date().toISOString() : null;

    db.prepare(
      `
      UPDATE decision_gates
      SET status = ?, approved_by = ?, approved_at = ?, notes = ?, evidence_url = ?
      WHERE code = ?
    `
    ).run(status, approvedBy, approvedAt, notes, evidenceUrl, code);

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "APPROVE",
      entityType: "DECISION_GATE",
      entityId: code,
      summary: `Mengubah status Gerbang ${code} (${existing.title}) menjadi ${status}`,
      oldValue: { status: existing.status },
      newValue: { status, notes, evidence_url: evidenceUrl },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update gate error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui status gerbang." },
      { status: 500 }
    );
  }
}
