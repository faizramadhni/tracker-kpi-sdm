import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const db = getDb();
  const tasks = db
    .prepare(
      "SELECT * FROM workplan_tasks ORDER BY COALESCE(parent_id, id) ASC, parent_id IS NOT NULL ASC, code ASC, id ASC"
    )
    .all();

  const dateLogs = db
    .prepare(
      `
      SELECT l.*, t.code as task_code, t.title as task_title
      FROM workplan_date_logs l
      JOIN workplan_tasks t ON l.task_id = t.id
      ORDER BY l.id DESC LIMIT 100
    `
    )
    .all();

  const gates = db
    .prepare("SELECT code, status FROM decision_gates")
    .all() as Array<{ code: string; status: string }>;

  return NextResponse.json({ tasks, dateLogs, gates });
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
    const parentId = Number(body.parent_id);
    const title = String(body.title || "").trim();
    const outputEvidence = String(body.output_evidence || "").trim();
    const pic = String(body.pic || "").trim();
    const startDate = String(body.start_date || "").trim();
    const endDate = String(body.end_date || "").trim();

    if (!parentId || !title || !outputEvidence || !pic || !startDate || !endDate) {
      return NextResponse.json(
        { error: "Semua kolom sub-tugas wajib diisi." },
        { status: 400 }
      );
    }

    const db = getDb();
    const parent = db
      .prepare("SELECT code FROM workplan_tasks WHERE id = ?")
      .get(parentId) as { code: string } | undefined;
    if (!parent) {
      return NextResponse.json(
        { error: "Tahap induk tidak ditemukan." },
        { status: 404 }
      );
    }

    const subCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM workplan_tasks WHERE parent_id = ?")
        .get(parentId) as { cnt: number }
    ).cnt;
    const subCode = `${parent.code}.${subCount + 1}`;

    const res = db
      .prepare(
        `
      INSERT INTO workplan_tasks
      (parent_id, code, title, output_evidence, pic, start_date, end_date, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'BELUM')
    `
      )
      .run(parentId, subCode, title, outputEvidence, pic, startDate, endDate);

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "WORKPLAN_TASK",
      entityId: Number(res.lastInsertRowid),
      summary: `Menambahkan sub-tugas ${subCode}: ${title}`,
      newValue: { parent_id: parentId, code: subCode, title, pic, startDate, endDate },
    });

    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
  } catch (err) {
    console.error("Create subtask error:", err);
    return NextResponse.json(
      { error: "Gagal menambahkan sub-tugas." },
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
      return NextResponse.json({ error: "ID tugas wajib diisi." }, { status: 400 });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM workplan_tasks WHERE id = ?")
      .get(id) as
      | {
          id: number;
          code: string;
          title: string;
          status: string;
          start_date: string;
          end_date: string;
          actual_end_date: string | null;
          required_gate_code: string | null;
          evidence_file_path: string | null;
          evidence_link: string | null;
        }
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "Tugas tidak ditemukan." }, { status: 404 });
    }

    const newStatus = String(body.status ?? existing.status);
    const newStart = String(body.start_date ?? existing.start_date);
    const newEnd = String(body.end_date ?? existing.end_date);
    const newActualEnd =
      body.actual_end_date !== undefined
        ? body.actual_end_date || null
        : existing.actual_end_date;
    const newFile =
      body.evidence_file_path !== undefined
        ? body.evidence_file_path || null
        : existing.evidence_file_path;
    const newLink =
      body.evidence_link !== undefined
        ? body.evidence_link || null
        : existing.evidence_link;
    const dateChangeReason = String(body.date_change_reason || "").trim();

    // Validasi gerbang prasyarat jika mulai/selesai
    if (
      existing.required_gate_code &&
      ["BERJALAN", "SELESAI"].includes(newStatus)
    ) {
      const gate = db
        .prepare("SELECT status FROM decision_gates WHERE code = ?")
        .get(existing.required_gate_code) as { status: string } | undefined;
      if (!gate || gate.status !== "TERPENUHI") {
        return NextResponse.json(
          {
            error: `Tahap ${existing.code} terkunci sebelum Gerbang ${existing.required_gate_code} terpenuhi.`,
          },
          { status: 400 }
        );
      }
    }

    // Validasi WAJIB: Status SELESAI harus punya bukti
    if (newStatus === "SELESAI" && !newFile && !newLink) {
      return NextResponse.json(
        {
          error:
            'Status "Selesai" tidak dapat dipilih sebelum bukti penyelesaian (berkas atau tautan) diunggah.',
        },
        { status: 400 }
      );
    }

    // Validasi WAJIB: Ubah tanggal harus ada alasan
    const datesChanged =
      newStart !== existing.start_date || newEnd !== existing.end_date;
    if (datesChanged && !dateChangeReason) {
      return NextResponse.json(
        {
          error:
            "Alasan perubahan tanggal wajib diisi apabila tanggal mulai/selesai diubah.",
        },
        { status: 400 }
      );
    }

    const finalActualEnd =
      newStatus === "SELESAI" && !newActualEnd
        ? new Date().toISOString().slice(0, 10)
        : newActualEnd;

    db.prepare(
      `
      UPDATE workplan_tasks
      SET status = ?, start_date = ?, end_date = ?, actual_end_date = ?,
          evidence_file_path = ?, evidence_link = ?, updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(
      newStatus,
      newStart,
      newEnd,
      finalActualEnd,
      newFile,
      newLink,
      id
    );

    if (datesChanged) {
      db.prepare(
        `
        INSERT INTO workplan_date_logs
        (task_id, old_start, old_end, new_start, new_end, reason, changed_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      ).run(
        id,
        existing.start_date,
        existing.end_date,
        newStart,
        newEnd,
        dateChangeReason,
        user.name
      );
    }

    logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "WORKPLAN_TASK",
      entityId: id,
      summary: `Memperbarui Tahap ${existing.code} (${existing.title}) -> Status: ${newStatus}`,
      oldValue: {
        status: existing.status,
        start_date: existing.start_date,
        end_date: existing.end_date,
      },
      newValue: {
        status: newStatus,
        start_date: newStart,
        end_date: newEnd,
        evidence_file_path: newFile,
        evidence_link: newLink,
      },
      reason: datesChanged ? dateChangeReason : null,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Update workplan error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui rencana kerja." },
      { status: 500 }
    );
  }
}
