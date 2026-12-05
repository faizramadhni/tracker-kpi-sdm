import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const db = getDb();
  const isPimpinan = user.role === "PIMPINAN";

  const gatesRows = db
    .prepare("SELECT code, status FROM decision_gates WHERE code IN ('C', 'D')")
    .all() as Array<{ code: string; status: string }>;
  const gates: Record<string, boolean> = {};
  for (const g of gatesRows) gates[g.code] = g.status === "TERPENUHI";

  const groups = db
    .prepare("SELECT * FROM fgd_job_groups ORDER BY sort_order ASC, id ASC")
    .all();

  const questions = db
    .prepare(
      `
      SELECT q.*, g.name as group_name
      FROM fgd_questions q
      LEFT JOIN fgd_job_groups g ON q.target_group_id = g.id
      ORDER BY q.dimension ASC, q.sort_order ASC, q.id ASC
    `
    )
    .all();

  const rawSessions = db
    .prepare(
      `
      SELECT s.*, g.name as group_name
      FROM fgd_sessions s
      JOIN fgd_job_groups g ON s.group_id = g.id
      ORDER BY s.session_date ASC, s.id ASC
    `
    )
    .all() as Array<Record<string, unknown>>;

  // ATURAN KERAHASIAAN: Daftar/catatan peserta FGD tidak boleh dikirim ke peran PIMPINAN
  const sessions = rawSessions.map((s) => {
    if (isPimpinan) {
      const { participant_notes_internal: _omit, ...safeSession } = s;
      return safeSession;
    }
    return s;
  });

  const notes = db
    .prepare(
      `
      SELECT n.*, q.core_question
      FROM fgd_notes n
      LEFT JOIN fgd_questions q ON n.question_id = q.id
      ORDER BY n.id DESC
    `
    )
    .all();

  const themes = db
    .prepare(
      `
      SELECT t.*, g.name as group_name
      FROM fgd_qualitative_themes t
      JOIN fgd_sessions s ON t.session_id = s.id
      JOIN fgd_job_groups g ON s.group_id = g.id
      ORDER BY t.id DESC
    `
    )
    .all();

  return NextResponse.json({
    fgdExecutionUnlocked: Boolean(gates["C"] && gates["D"]),
    gates,
    groups,
    questions,
    sessions,
    notes,
    themes,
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
    const db = getDb();

    if (body.type === "group") {
      if (user.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Hanya Admin yang dapat mengubah kelompok level jabatan." },
          { status: 403 }
        );
      }
      const res = db
        .prepare(
          "INSERT INTO fgd_job_groups (name, level_mapping_desc, target_participants, sort_order) VALUES (?, ?, ?, ?)"
        )
        .run(
          String(body.name || "").trim(),
          String(body.level_mapping_desc || "").trim(),
          Number(body.target_participants || 7),
          Number(body.sort_order || 10)
        );
      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_GROUP",
        entityId: Number(res.lastInsertRowid),
        summary: `Menambahkan kelompok FGD: ${body.name}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "question") {
      const res = db
        .prepare(
          "INSERT INTO fgd_questions (dimension, target_group_id, core_question, probing_notes, purpose, sort_order) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run(
          String(body.dimension),
          body.target_group_id ? Number(body.target_group_id) : null,
          String(body.core_question || "").trim(),
          body.probing_notes ? String(body.probing_notes) : null,
          body.purpose ? String(body.purpose) : null,
          Number(body.sort_order || 1)
        );
      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_QUESTION",
        entityId: Number(res.lastInsertRowid),
        summary: `Menambahkan pertanyaan FGD pada dimensi ${body.dimension}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "import_questions") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (rows.length === 0) {
        return NextResponse.json(
          { error: "Tidak ada baris pertanyaan yang valid untuk diimpor." },
          { status: 400 }
        );
      }

      const allGroups = db
        .prepare("SELECT id, name FROM fgd_job_groups")
        .all() as Array<{ id: number; name: string }>;

      const stmt = db.prepare(
        "INSERT INTO fgd_questions (dimension, target_group_id, core_question, probing_notes, purpose, sort_order) VALUES (?, ?, ?, ?, ?, ?)"
      );

      let inserted = 0;
      for (const r of rows) {
        const coreQ = String(r.core_question || "").trim();
        const dim = String(r.dimension || "").trim();
        if (!coreQ || !dim) continue;

        let groupId: number | null = r.target_group_id
          ? Number(r.target_group_id)
          : null;
        if (!groupId && r.target_group_name) {
          const targetName = String(r.target_group_name).trim().toLowerCase();
          const matched = allGroups.find((g) =>
            g.name.toLowerCase().includes(targetName)
          );
          if (matched) groupId = matched.id;
        }

        stmt.run(
          dim,
          groupId,
          coreQ,
          r.probing_notes ? String(r.probing_notes).trim() : null,
          r.purpose ? String(r.purpose).trim() : null,
          Number(r.sort_order || inserted + 1)
        );
        inserted++;
      }

      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_QUESTION",
        entityId: inserted,
        summary: `Mengimpor ${inserted} pertanyaan FGD ke bank pertanyaan`,
      });

      return NextResponse.json({ ok: true, inserted });
    }

    // Cek Gerbang C & D sebelum membuat/melaksanakan sesi FGD
    const gatesRows = db
      .prepare("SELECT code, status FROM decision_gates WHERE code IN ('C', 'D')")
      .all() as Array<{ code: string; status: string }>;
    const cOk = gatesRows.some((g) => g.code === "C" && g.status === "TERPENUHI");
    const dOk = gatesRows.some((g) => g.code === "D" && g.status === "TERPENUHI");
    if (!cOk || !dOk) {
      return NextResponse.json(
        {
          error:
            "Sesi & pelaksanaan FGD terkunci sebelum Gerbang C (Protokol Kerahasiaan) dan Gerbang D (Survei P1 Ditutup) terpenuhi.",
        },
        { status: 400 }
      );
    }

    if (body.type === "session") {
      const res = db
        .prepare(
          `
          INSERT INTO fgd_sessions
          (group_id, session_date, session_time, location, duration_minutes, facilitator,
           notetaker, participant_count, participant_notes_internal, logistics_needs, invitation_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
        )
        .run(
          Number(body.group_id),
          String(body.session_date),
          String(body.session_time),
          String(body.location),
          Number(body.duration_minutes || 90),
          String(body.facilitator),
          String(body.notetaker),
          Number(body.participant_count || 0),
          body.participant_notes_internal
            ? String(body.participant_notes_internal)
            : null,
          body.logistics_needs ? String(body.logistics_needs) : null,
          String(body.invitation_status || "Direncanakan")
        );
      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_SESSION",
        entityId: Number(res.lastInsertRowid),
        summary: `Menjadwalkan sesi FGD pada ${body.session_date} di ${body.location}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "note") {
      const res = db
        .prepare(
          "INSERT INTO fgd_notes (session_id, question_id, structured_notes, created_by) VALUES (?, ?, ?, ?)"
        )
        .run(
          Number(body.session_id),
          body.question_id ? Number(body.question_id) : null,
          String(body.structured_notes || "").trim(),
          user.name
        );
      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_NOTE",
        entityId: Number(res.lastInsertRowid),
        summary: `Mencatat notulen terstruktur sesi FGD #${body.session_id}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "theme") {
      const res = db
        .prepare(
          "INSERT INTO fgd_qualitative_themes (session_id, theme_category, frequency, anonymized_quote) VALUES (?, ?, ?, ?)"
        )
        .run(
          Number(body.session_id),
          String(body.theme_category),
          Number(body.frequency || 1),
          String(body.anonymized_quote || "").trim()
        );
      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_THEME",
        entityId: Number(res.lastInsertRowid),
        summary: `Menambahkan kode tema kualitatif (${body.theme_category}) pada sesi FGD #${body.session_id}`,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Tipe aksi tidak dikenali." }, { status: 400 });
  } catch (err) {
    console.error("FGD POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan data FGD." },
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
    const db = getDb();
    if (body.type === "session_upload") {
      db.prepare(
        "UPDATE fgd_sessions SET recording_or_doc_path = ?, status = ? WHERE id = ?"
      ).run(
        body.recording_or_doc_path || null,
        String(body.status || "Selesai"),
        Number(body.id)
      );
      logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_SESSION",
        entityId: Number(body.id),
        summary: `Memperbarui berkas/status sesi FGD #${body.id}`,
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Aksi tidak valid." }, { status: 400 });
  } catch (err) {
    console.error("FGD PATCH error:", err);
    return NextResponse.json({ error: "Gagal memperbarui FGD." }, { status: 500 });
  }
}
