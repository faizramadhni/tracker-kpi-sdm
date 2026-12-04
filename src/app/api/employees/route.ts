import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

// KHUSUS BIDANG SDM (ADMIN, KOORDINATOR, STAF_SDM). Peran PIMPINAN diblokir.
export async function GET() {
  const { errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse) return errorResponse;

  const db = getDb();
  const employees = db
    .prepare(
      `
      SELECT e.*, u.name as unit_name
      FROM employees e
      LEFT JOIN units u ON e.unit_id = u.id
      ORDER BY e.id DESC LIMIT 500
    `
    )
    .all();
  const units = db.prepare("SELECT id, name FROM units ORDER BY id ASC").all();

  return NextResponse.json({ employees, units });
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

    const db = getDb();
    db.prepare(
      `
      INSERT INTO employees (nip, nama, email, unit_id, job_level, employment_status, tenure_years)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(nip) DO UPDATE SET
        nama = excluded.nama,
        email = excluded.email,
        unit_id = excluded.unit_id,
        job_level = excluded.job_level,
        employment_status = excluded.employment_status,
        tenure_years = excluded.tenure_years,
        updated_at = datetime('now')
    `
    ).run(nip, nama, email, unitId, jobLevel, employmentStatus, tenureYears);

    logAudit({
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
