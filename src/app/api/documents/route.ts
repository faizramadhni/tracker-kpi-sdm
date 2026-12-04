import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const db = getDb();
  const documents = db
    .prepare("SELECT * FROM data_documents ORDER BY id ASC")
    .all();

  return NextResponse.json({ documents });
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
    const title = String(body.title || "").trim();
    const category = String(body.category || "Umum").trim();
    const pic = String(body.pic || "").trim();
    const dueDate = body.due_date ? String(body.due_date) : null;
    const blockingStageCode = body.blocking_stage_code
      ? String(body.blocking_stage_code)
      : null;
    const notes = body.notes ? String(body.notes) : null;
    const filePath = body.file_path ? String(body.file_path) : null;

    if (!title || !pic) {
      return NextResponse.json(
        { error: "Judul dokumen dan PIC wajib diisi." },
        { status: 400 }
      );
    }

    const db = getDb();
    const res = db
      .prepare(
        `
      INSERT INTO data_documents
      (title, category, status, pic, due_date, blocking_stage_code, notes, file_path, owner_name)
      VALUES (?, ?, 'DIMINTA', ?, ?, ?, ?, ?, ?)
    `
      )
      .run(
        title,
        category,
        pic,
        dueDate,
        blockingStageCode,
        notes,
        filePath,
        user.name
      );

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "DATA_DOCUMENT",
      entityId: Number(res.lastInsertRowid),
      summary: `Menambahkan item dokumen: ${title}`,
      newValue: { title, category, pic, dueDate, blockingStageCode },
    });

    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
  } catch (err) {
    console.error("Create document error:", err);
    return NextResponse.json(
      { error: "Gagal menambahkan dokumen." },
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
    if (!id) {
      return NextResponse.json({ error: "ID dokumen wajib diisi." }, { status: 400 });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM data_documents WHERE id = ?")
      .get(id) as
      | {
          id: number;
          title: string;
          status: string;
          version: string;
          received_date: string | null;
          notes: string | null;
          file_path: string | null;
        }
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "Dokumen tidak ditemukan." }, { status: 404 });
    }

    const newStatus = String(body.status ?? existing.status);
    if (
      newStatus === "DIVERIFIKASI" &&
      !["ADMIN", "KOORDINATOR"].includes(user.role)
    ) {
      return NextResponse.json(
        { error: "Hanya Admin atau Koordinator yang dapat memverifikasi dokumen." },
        { status: 403 }
      );
    }

    const newVersion = String(body.version ?? existing.version);
    const newNotes =
      body.notes !== undefined ? String(body.notes) : existing.notes;
    const newFile =
      body.file_path !== undefined ? body.file_path || null : existing.file_path;
    const receivedDate =
      body.received_date !== undefined
        ? body.received_date || null
        : ["DITERIMA", "DIVERIFIKASI"].includes(newStatus) && !existing.received_date
          ? new Date().toISOString().slice(0, 10)
          : existing.received_date;

    const approvedBy =
      newStatus === "DIVERIFIKASI" ? user.name : null;
    const approvedAt =
      newStatus === "DIVERIFIKASI" ? new Date().toISOString() : null;

    db.prepare(
      `
      UPDATE data_documents
      SET status = ?, version = ?, notes = ?, file_path = ?, received_date = ?,
          approved_by = COALESCE(?, approved_by),
          approved_at = COALESCE(?, approved_at),
          updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(
      newStatus,
      newVersion,
      newNotes,
      newFile,
      receivedDate,
      approvedBy,
      approvedAt,
      id
    );

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: newStatus === "DIVERIFIKASI" ? "APPROVE" : "UPDATE",
      entityType: "DATA_DOCUMENT",
      entityId: id,
      summary: `Memperbarui dokumen "${existing.title}" (${newStatus}, ${newVersion})`,
      oldValue: { status: existing.status, version: existing.version },
      newValue: { status: newStatus, version: newVersion, notes: newNotes },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update document error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui dokumen." },
      { status: 500 }
    );
  }
}
