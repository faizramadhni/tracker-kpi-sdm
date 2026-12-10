import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";
import { execute, queryAll, queryOne, withTransaction, logAudit } from "@/lib/db";

function findCol(headers: string[], candidates: string[]): number {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const c of candidates) {
    const idx = lower.findIndex((h) => h === c || h.includes(c));
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseTenureYears(raw: string): number {
  const text = raw.trim().toLowerCase();
  if (!text) return 0;

  if (/(tahun|thn|th|bulan|bln|hari|hr)/.test(text)) {
    const yrMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:tahun|thn|th)\b/);
    const moMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:bulan|bln)\b/);
    const dyMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:hari|hr)\b/);

    const years = yrMatch ? parseFloat(yrMatch[1].replace(",", ".")) : 0;
    const months = moMatch ? parseFloat(moMatch[1].replace(",", ".")) : 0;
    const days = dyMatch ? parseFloat(dyMatch[1].replace(",", ".")) : 0;

    const total = years + months / 12 + days / 365;
    return isNaN(total) ? 0 : Number(total.toFixed(2));
  }

  const num = parseFloat(text.replace(",", "."));
  return isNaN(num) ? 0 : num;
}

// KHUSUS BIDANG SDM (ADMIN, KOORDINATOR, STAF_SDM). Peran PIMPINAN diblokir.
export async function GET() {
  const { errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse) return errorResponse;

  const employees = await queryAll(
    `
      SELECT e.*, u.name as unit_name
      FROM employees e
      LEFT JOIN units u ON e.unit_id = u.id
      ORDER BY e.id DESC LIMIT 1000
    `
  );
  const countRow = await queryOne<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
  );
  const units = await queryAll("SELECT id, name, active_employees FROM units ORDER BY id ASC");

  return NextResponse.json({
    employees,
    units,
    activeCount: Number(countRow?.cnt ?? 0),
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
    const contentType = req.headers.get("content-type") || "";

    // Mode 1: Bulk Import Excel / CSV
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Berkas Excel/CSV wajib diunggah." },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) {
        return NextResponse.json(
          { error: "Berkas tidak memiliki lembar data yang valid." },
          { status: 400 }
        );
      }

      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: "",
      });
      const rows = rawRows
        .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : []))
        .filter((r) => r.some((c) => c !== ""));

      if (rows.length < 2) {
        return NextResponse.json(
          { error: "Berkas kosong atau hanya berisi header." },
          { status: 400 }
        );
      }

      const headers = rows[0];
      const colNip = findCol(headers, ["nip", "niy"]);
      const colNama = findCol(headers, ["nama", "name"]);
      const colEmail = findCol(headers, ["email", "surel"]);
      const colUnit = findCol(headers, ["unit kerja", "unit", "bagian", "bidang"]);
      const colLevel = findCol(headers, ["level jabatan", "job_level", "jabatan", "level"]);
      const colStatus = findCol(headers, ["status kepegawaian", "employment_status", "status"]);
      const colTenure = findCol(headers, ["masa kerja", "tenure"]);

      if (colNip === -1 || colNama === -1) {
        return NextResponse.json(
          {
            error:
              "Kolom wajib 'NIP / NIY' dan 'Nama Lengkap' tidak ditemukan di baris header.",
          },
          { status: 400 }
        );
      }

      let imported = 0;
      let skipped = 0;
      const importedNips: string[] = [];

      await withTransaction(async (conn) => {
        const [existingUnits] = await conn.query<RowDataPacket[]>(
          "SELECT id, name FROM units"
        );
        const unitMap = new Map<string, number>();
        for (const u of existingUnits) {
          unitMap.set(String(u.name).trim().toLowerCase(), Number(u.id));
        }

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const nip = (r[colNip] || "").trim();
          const nama = (r[colNama] || "").trim();
          if (!nip || !nama) {
            skipped++;
            continue;
          }

          const email = colEmail !== -1 ? (r[colEmail] || "").trim() || null : null;
          const unitName = colUnit !== -1 ? (r[colUnit] || "").trim() : "";
          const jobLevel =
            colLevel !== -1 && r[colLevel]
              ? r[colLevel].trim()
              : "Staf / Fungsional";
          const empStatus =
            colStatus !== -1 && r[colStatus] ? r[colStatus].trim() : "Aktif";
          const tenureYears =
            colTenure !== -1 ? parseTenureYears(r[colTenure] || "") : 0;
          const isActive = empStatus.toLowerCase() === "nonaktif" ? 0 : 1;

          let unitId: number | null = null;
          if (unitName) {
            const key = unitName.toLowerCase();
            if (unitMap.has(key)) {
              unitId = unitMap.get(key)!;
            } else {
              const [uRes] = await conn.execute<ResultSetHeader>(
                "INSERT INTO units (name, active_employees) VALUES (?, 0)",
                [unitName]
              );
              unitId = Number(uRes.insertId);
              unitMap.set(key, unitId);
            }
          }

          await conn.execute(
            `
            INSERT INTO employees (nip, nama, email, unit_id, job_level, employment_status, tenure_years, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              nama = VALUES(nama),
              email = VALUES(email),
              unit_id = VALUES(unit_id),
              job_level = VALUES(job_level),
              employment_status = VALUES(employment_status),
              tenure_years = VALUES(tenure_years),
              is_active = VALUES(is_active),
              updated_at = NOW()
          `,
            [nip, nama, email, unitId, jobLevel, empStatus, tenureYears, isActive]
          );
          importedNips.push(nip);
          imported++;
        }

        // Nonaktifkan pegawai lama yang tidak ada di berkas unggahan terbaru agar jumlah pegawai sinkron
        if (importedNips.length > 0) {
          const placeholders = importedNips.map(() => "?").join(", ");
          await conn.execute(
            `UPDATE employees SET is_active = 0, employment_status = 'Nonaktif', updated_at = NOW() WHERE nip NOT IN (${placeholders})`,
            importedNips
          );
        }

        // Hitung ulang active_employees per unit (termasuk mereset unit yang sudah tidak memiliki pegawai aktif)
        await conn.execute(`
          UPDATE units u
          LEFT JOIN (
            SELECT unit_id, COUNT(*) as cnt
            FROM employees
            WHERE unit_id IS NOT NULL AND is_active = 1 AND employment_status = 'Aktif'
            GROUP BY unit_id
          ) c ON u.id = c.unit_id
          SET u.active_employees = COALESCE(c.cnt, 0)
        `);

        // Bersihkan unit dummy awal yang tidak punya pegawai maupun data survei
        await conn.execute(`
          DELETE u FROM units u
          LEFT JOIN employees e ON e.unit_id = u.id
          LEFT JOIN survey_monitoring_snapshots s ON s.unit_id = u.id
          LEFT JOIN survey_aggregate_results r ON r.unit_id = u.id
          LEFT JOIN survey_nudge_logs n ON n.unit_id = u.id
          WHERE e.id IS NULL AND s.id IS NULL AND r.id IS NULL AND n.id IS NULL
        `);

        // Sinkronkan invited_count pada snapshot terbaru dengan active_employees
        await conn.execute(`
          UPDATE survey_monitoring_snapshots s
          INNER JOIN (
            SELECT unit_id, MAX(id) as max_id
            FROM survey_monitoring_snapshots
            GROUP BY unit_id
          ) latest ON s.id = latest.max_id
          INNER JOIN units u ON u.id = s.unit_id
          SET s.invited_count = u.active_employees
          WHERE u.active_employees > 0
        `);

        const [totRows] = await conn.query<RowDataPacket[]>(
          "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
        );
        const totalActive = Number(totRows[0]?.cnt ?? 0);
        if (totalActive > 0) {
          await conn.execute(
            "UPDATE system_settings SET value = ?, updated_by = ?, updated_at = NOW() WHERE `key` = 'active_employees_total'",
            [String(totalActive), user.userId]
          );
        }
      });

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "EMPLOYEE_FRAME",
        entityId: imported,
        summary: `Mengimpor ${imported} data pegawai ke kerangka sampel SDM (${file.name})`,
      });

      return NextResponse.json({ ok: true, imported, skipped });
    }

    // Mode 2: Input / Update Satuan (JSON)
    const body = await req.json();
    const nip = String(body.nip || "").trim();
    const nama = String(body.nama || "").trim();
    const email = body.email ? String(body.email).trim() : null;
    const unitId = body.unit_id ? Number(body.unit_id) : null;
    const jobLevel = String(body.job_level || "Staf / Fungsional").trim();
    const employmentStatus = String(body.employment_status || "Aktif").trim();
    const tenureYears = Number(body.tenure_years || 0);

    if (!nip || !nama) {
      return NextResponse.json(
        { error: "NIP dan Nama pegawai wajib diisi." },
        { status: 400 }
      );
    }

    await execute(
      `
      INSERT INTO employees (nip, nama, email, unit_id, job_level, employment_status, tenure_years)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        nama = VALUES(nama),
        email = VALUES(email),
        unit_id = VALUES(unit_id),
        job_level = VALUES(job_level),
        employment_status = VALUES(employment_status),
        tenure_years = VALUES(tenure_years),
        updated_at = NOW()
    `,
      [nip, nama, email, unitId, jobLevel, employmentStatus, tenureYears]
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "EMPLOYEE_FRAME",
      entityId: nip,
      summary: `Menyimpan/memperbarui data kerangka sampel pegawai NIP ${nip}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Save employee error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan data pegawai." },
      { status: 500 }
    );
  }
}
