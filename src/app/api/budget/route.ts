import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, queryOne, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const items = await queryAll("SELECT * FROM budget_items ORDER BY id ASC");

  return NextResponse.json({ items });
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const id = Number(body.id);
    if (!id) {
      return NextResponse.json({ error: "ID pos anggaran wajib diisi." }, { status: 400 });
    }

    const existing = await queryOne<{
      id: number;
      category: string;
      planned_amount: number | null;
      actual_amount: number | null;
      status: string;
      evidence_path: string | null;
    }>("SELECT * FROM budget_items WHERE id = ?", [id]);

    if (!existing) {
      return NextResponse.json(
        { error: "Pos anggaran tidak ditemukan." },
        { status: 404 }
      );
    }

    const planned =
      body.planned_amount !== undefined && body.planned_amount !== ""
        ? Number(body.planned_amount)
        : null;
    const actual =
      body.actual_amount !== undefined && body.actual_amount !== ""
        ? Number(body.actual_amount)
        : null;
    const status = String(body.status || existing.status);
    const evidence =
      body.evidence_path !== undefined
        ? body.evidence_path || null
        : existing.evidence_path;

    await execute(
      `
      UPDATE budget_items
      SET planned_amount = ?, actual_amount = ?, status = ?, evidence_path = ?,
          updated_by = ?, updated_at = NOW()
      WHERE id = ?
    `,
      [planned, actual, status, evidence, user.name, id]
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "BUDGET_ITEM",
      entityId: id,
      summary: `Memperbarui anggaran pos "${existing.category}"`,
      oldValue: {
        planned_amount: existing.planned_amount,
        actual_amount: existing.actual_amount,
        status: existing.status,
      },
      newValue: {
        planned_amount: planned,
        actual_amount: actual,
        status,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update budget error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui anggaran." },
      { status: 500 }
    );
  }
}
