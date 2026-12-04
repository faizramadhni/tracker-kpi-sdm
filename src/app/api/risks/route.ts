import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const db = getDb();
  const risks = db
    .prepare("SELECT * FROM risks_issues ORDER BY id DESC")
    .all();

  return NextResponse.json({ risks });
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
    const description = String(body.description || "").trim();
    const impact = String(body.impact || "").trim();
    const mitigation = String(body.mitigation || "").trim();
    const pic = String(body.pic || "").trim();

    if (!description || !impact || !mitigation || !pic) {
      return NextResponse.json(
        { error: "Deskripsi, dampak, mitigasi, dan PIC wajib diisi." },
        { status: 400 }
      );
    }

    const db = getDb();
    const res = db
      .prepare(
        `
      INSERT INTO risks_issues
      (logged_date, description, related_stage_code, impact, risk_level, mitigation, pic, status, due_date, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'TERBUKA', ?, ?)
    `
      )
      .run(
        String(body.logged_date || new Date().toISOString().slice(0, 10)),
        description,
        body.related_stage_code ? String(body.related_stage_code) : null,
        impact,
        String(body.risk_level || "SEDANG"),
        mitigation,
        pic,
        body.due_date ? String(body.due_date) : null,
        user.name
      );

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "RISK_ISSUE",
      entityId: Number(res.lastInsertRowid),
      summary: `Mencatat kendala/risiko baru: ${description}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Create risk error:", err);
    return NextResponse.json(
      { error: "Gagal mencatat kendala/risiko." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const id = Number(body.id);
    const status = String(body.status || "");
    if (!id || !["TERBUKA", "MITIGASI", "SELESAI"].includes(status)) {
      return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT description, status FROM risks_issues WHERE id = ?")
      .get(id) as { description: string; status: string } | undefined;

    if (!existing) {
      return NextResponse.json({ error: "Data tidak ditemukan." }, { status: 404 });
    }

    db.prepare("UPDATE risks_issues SET status = ? WHERE id = ?").run(status, id);

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "RISK_ISSUE",
      entityId: id,
      summary: `Mengubah status risiko "${existing.description}" menjadi ${status}`,
      oldValue: { status: existing.status },
      newValue: { status },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update risk error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui risiko." },
      { status: 500 }
    );
  }
}
