import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, logAudit } from "@/lib/db";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const isPimpinan = user.role === "PIMPINAN" || user.role === "VISITOR";

  const gatesRows = await queryAll<{ code: string; status: string }>(
    "SELECT code, status FROM decision_gates WHERE code IN ('C', 'D')"
  );
  const gates: Record<string, boolean> = {};
  for (const g of gatesRows) gates[g.code] = g.status === "TERPENUHI";

  const rawGroups = await queryAll<{
    id: number;
    name: string;
    level_mapping_desc: string;
    mapped_job_levels: string | null;
    target_participants: number;
    sort_order: number;
  }>("SELECT * FROM fgd_job_groups ORDER BY sort_order ASC, id ASC");

  const jobLevels = await queryAll<{ job_level: string; cnt: number }>(
    "SELECT job_level, COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif' GROUP BY job_level ORDER BY cnt DESC, job_level ASC"
  );

  const levelCountMap = new Map<string, number>();
  for (const jl of jobLevels) {
    levelCountMap.set(String(jl.job_level).trim().toLowerCase(), Number(jl.cnt));
  }

  // ATURAN KERAHASIAAN: Daftar kandidat pegawai per level hanya untuk Bidang SDM (diblokir untuk PIMPINAN)
  const allEmployees = isPimpinan
    ? []
    : await queryAll<{
        nip: string;
        nama: string;
        job_level: string;
        unit_name: string | null;
      }>(
        `
        SELECT e.nip, e.nama, e.job_level, COALESCE(u.name, '-') as unit_name
        FROM employees e
        LEFT JOIN units u ON e.unit_id = u.id
        WHERE e.is_active = 1 AND e.employment_status = 'Aktif'
        ORDER BY u.name ASC, e.nama ASC
      `
      );

  const groups = rawGroups.map((g) => {
    const mapped = (g.mapped_job_levels || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const mappedLower = new Set(mapped.map((m) => m.toLowerCase()));
    const matchedEmployeeCount = mapped.reduce(
      (sum, lvl) => sum + (levelCountMap.get(lvl.toLowerCase()) || 0),
      0
    );
    const candidates = isPimpinan
      ? []
      : allEmployees.filter((emp) =>
          mappedLower.has(String(emp.job_level).trim().toLowerCase())
        );
    return {
      ...g,
      mapped_levels: mapped,
      matched_employee_count: matchedEmployeeCount,
      candidates,
    };
  });

  const questions = await queryAll(
    `
      SELECT q.*, g.name as group_name
      FROM fgd_questions q
      LEFT JOIN fgd_job_groups g ON q.target_group_id = g.id
      ORDER BY q.dimension ASC, q.sort_order ASC, q.id ASC
    `
  );

  const rawSessions = await queryAll<Record<string, unknown>>(
    `
      SELECT s.*, g.name as group_name
      FROM fgd_sessions s
      JOIN fgd_job_groups g ON s.group_id = g.id
      ORDER BY s.session_date ASC, s.id ASC
    `
  );

  // ATURAN KERAHASIAAN: Daftar/catatan peserta FGD tidak boleh dikirim ke peran PIMPINAN
  const sessions = rawSessions.map((s) => {
    if (isPimpinan) {
      const { participant_notes_internal: _omit, ...safeSession } = s;
      return safeSession;
    }
    return s;
  });

  const notes = await queryAll(
    `
      SELECT n.*, q.core_question
      FROM fgd_notes n
      LEFT JOIN fgd_questions q ON n.question_id = q.id
      ORDER BY n.id DESC
    `
  );

  const themes = await queryAll(
    `
      SELECT t.*, g.name as group_name
      FROM fgd_qualitative_themes t
      JOIN fgd_sessions s ON t.session_id = s.id
      JOIN fgd_job_groups g ON s.group_id = g.id
      ORDER BY t.id DESC
    `
  );

  return NextResponse.json({
    fgdExecutionUnlocked: Boolean(gates["C"] && gates["D"]),
    gates,
    groups,
    jobLevels,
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

    if (body.type === "group") {
      if (user.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Hanya Admin yang dapat mengubah kelompok level jabatan." },
          { status: 403 }
        );
      }
      const res = await execute(
        "INSERT INTO fgd_job_groups (name, level_mapping_desc, mapped_job_levels, target_participants, sort_order) VALUES (?, ?, ?, ?, ?)",
        [
          String(body.name || "").trim(),
          String(body.level_mapping_desc || "").trim(),
          body.mapped_job_levels ? String(body.mapped_job_levels).trim() : null,
          Number(body.target_participants || 7),
          Number(body.sort_order || 10),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_GROUP",
        entityId: Number(res.insertId),
        summary: `Menambahkan kelompok FGD: ${body.name}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "question") {
      const res = await execute(
        "INSERT INTO fgd_questions (dimension, target_group_id, core_question, probing_notes, purpose, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
        [
          String(body.dimension),
          body.target_group_id ? Number(body.target_group_id) : null,
          String(body.core_question || "").trim(),
          body.probing_notes ? String(body.probing_notes) : null,
          body.purpose ? String(body.purpose) : null,
          Number(body.sort_order || 1),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_QUESTION",
        entityId: Number(res.insertId),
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

      const allGroups = await queryAll<{ id: number; name: string; sort_order: number }>(
        "SELECT id, name, sort_order FROM fgd_job_groups ORDER BY sort_order ASC, id ASC"
      );
      let nextGroupOrder =
        allGroups.reduce((max, g) => Math.max(max, Number(g.sort_order || 0)), 0) + 1;

      let inserted = 0;
      let updated = 0;
      for (const r of rows) {
        const coreQ = String(r.core_question || "").trim();
        const dim = String(r.dimension || "").trim();
        if (!coreQ || !dim) continue;

        let groupId: number | null = r.target_group_id
          ? Number(r.target_group_id)
          : null;
        if (!groupId && r.target_group_name) {
          const rawGroupName = String(r.target_group_name).trim();
          const targetLower = rawGroupName.toLowerCase();
          const isAll =
            !targetLower ||
            targetLower === "semua kelompok" ||
            targetLower === "semua" ||
            targetLower === "all";

          if (!isAll) {
            let matched = allGroups.find(
              (g) => g.name.trim().toLowerCase() === targetLower
            );
            if (!matched) {
              // Padankan nama kelompok deskriptif ke kelompok Level DB (A-I) jika tersedia
              const aliasRules: Array<[RegExp, string]> = [
                [/pimpinan yayasan|kabid|kepala bidang/, "level a & b"],
                [/kepala unit|mudir|kabag|kepala bagian/, "level c"],
                [/wakil/, "level d"],
                [/koordinator|pengawas|bendahara|tata usaha/, "level e"],
                [/keamanan|kebersihan|tendik|administrasi|operasional/, "level f"],
                [/wali kelas|ustadz|guru|pendidik/, "level g"],
                [/pendukung|kontrak khusus/, "level i"],
              ];
              for (const [re, targetGroupKey] of aliasRules) {
                if (re.test(targetLower)) {
                  matched = allGroups.find(
                    (g) => g.name.trim().toLowerCase() === targetGroupKey
                  );
                  if (matched) break;
                }
              }
            }
            if (!matched) {
              const gRes = await execute(
                "INSERT INTO fgd_job_groups (name, level_mapping_desc, target_participants, sort_order) VALUES (?, ?, 7, ?)",
                [rawGroupName, `Kelompok FGD: ${rawGroupName}`, nextGroupOrder]
              );
              matched = {
                id: Number(gRes.insertId),
                name: rawGroupName,
                sort_order: nextGroupOrder,
              };
              allGroups.push(matched);
              nextGroupOrder++;
            }
            groupId = matched.id;
          }
        }

        const existingQ = await queryAll<{ id: number }>(
          "SELECT id FROM fgd_questions WHERE LOWER(dimension) = LOWER(?) AND LOWER(core_question) = LOWER(?) LIMIT 1",
          [dim, coreQ]
        );

        const probing = r.probing_notes ? String(r.probing_notes).trim() : null;
        const purpose = r.purpose ? String(r.purpose).trim() : null;
        const sortOrder = Number(r.sort_order || inserted + updated + 1);

        if (existingQ.length > 0) {
          await execute(
            "UPDATE fgd_questions SET target_group_id = ?, probing_notes = COALESCE(?, probing_notes), purpose = COALESCE(?, purpose), sort_order = ? WHERE id = ?",
            [groupId, probing, purpose, sortOrder, existingQ[0].id]
          );
          updated++;
        } else {
          await execute(
            "INSERT INTO fgd_questions (dimension, target_group_id, core_question, probing_notes, purpose, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
            [dim, groupId, coreQ, probing, purpose, sortOrder]
          );
          inserted++;
        }
      }

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_QUESTION",
        entityId: inserted + updated,
        summary: `Mengimpor bank pertanyaan FGD (${inserted} baru, ${updated} diperbarui)`,
      });

      return NextResponse.json({ ok: true, inserted, updated });
    }

    // Cek Gerbang C & D sebelum membuat/melaksanakan sesi FGD
    const gatesRows = await queryAll<{ code: string; status: string }>(
      "SELECT code, status FROM decision_gates WHERE code IN ('C', 'D')"
    );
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
      const res = await execute(
        `
          INSERT INTO fgd_sessions
          (group_id, session_date, session_time, location, duration_minutes, facilitator,
           notetaker, participant_count, participant_notes_internal, logistics_needs, invitation_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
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
          String(body.invitation_status || "Direncanakan"),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_SESSION",
        entityId: Number(res.insertId),
        summary: `Menjadwalkan sesi FGD pada ${body.session_date} di ${body.location}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "note") {
      const res = await execute(
        "INSERT INTO fgd_notes (session_id, question_id, structured_notes, created_by) VALUES (?, ?, ?, ?)",
        [
          Number(body.session_id),
          body.question_id ? Number(body.question_id) : null,
          String(body.structured_notes || "").trim(),
          user.name,
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_NOTE",
        entityId: Number(res.insertId),
        summary: `Mencatat notulen terstruktur sesi FGD #${body.session_id}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "theme") {
      const res = await execute(
        "INSERT INTO fgd_qualitative_themes (session_id, theme_category, frequency, anonymized_quote) VALUES (?, ?, ?, ?)",
        [
          Number(body.session_id),
          String(body.theme_category),
          Number(body.frequency || 1),
          String(body.anonymized_quote || "").trim(),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_THEME",
        entityId: Number(res.insertId),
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
    if (body.type === "session_upload") {
      await execute(
        "UPDATE fgd_sessions SET recording_or_doc_path = ?, status = ? WHERE id = ?",
        [
          body.recording_or_doc_path || null,
          String(body.status || "Selesai"),
          Number(body.id),
        ]
      );
      await logAudit({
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
    if (body.type === "group_mapping") {
      if (!["ADMIN", "SUPER_ADMIN"].includes(user.role)) {
        return NextResponse.json(
          { error: "Hanya Admin yang dapat mengubah padanan level jabatan FGD." },
          { status: 403 }
        );
      }
      const groupId = Number(body.id);
      const mappedLevels = String(body.mapped_job_levels || "").trim();
      const desc =
        body.level_mapping_desc !== undefined
          ? String(body.level_mapping_desc).trim()
          : undefined;

      if (desc !== undefined) {
        await execute(
          "UPDATE fgd_job_groups SET mapped_job_levels = ?, level_mapping_desc = ? WHERE id = ?",
          [mappedLevels || null, desc, groupId]
        );
      } else {
        await execute(
          "UPDATE fgd_job_groups SET mapped_job_levels = ? WHERE id = ?",
          [mappedLevels || null, groupId]
        );
      }
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_GROUP",
        entityId: groupId,
        summary: `Memperbarui padanan level jabatan DB (${mappedLevels || "-"}) pada kelompok FGD #${groupId}`,
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Aksi tidak valid." }, { status: 400 });
  } catch (err) {
    console.error("FGD PATCH error:", err);
    return NextResponse.json({ error: "Gagal memperbarui FGD." }, { status: 500 });
  }
}
