import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { queryAll } from "@/lib/db";

interface EmpSurveyRow {
  nip: string;
  nama: string;
  job_level: string;
  unit_id: number | null;
  unit_name: string | null;
  filled: number;
}

function normalizeNiyList(input: unknown): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  return String(input)
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

async function authorize(req: NextRequest) {
  const configuredKey = process.env.MONITORING_API_KEY;
  if (configuredKey) {
    const headerKey =
      req.headers.get("x-api-key") ||
      req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (headerKey && headerKey === configuredKey) {
      return { ok: true as const };
    }
  }

  const { errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse) {
    return { ok: false as const, errorResponse };
  }
  return { ok: true as const };
}

async function handleSurveyStatus(
  req: NextRequest,
  params: {
    niy?: unknown;
    round?: string | null;
    status?: string | null;
    unitId?: string | null;
  }
) {
  const auth = await authorize(req);
  if (!auth.ok) return auth.errorResponse;

  const round = String(params.round || "").toUpperCase() === "P2" ? "P2" : "P1";
  const filledCol = round === "P2" ? "survey_p2_filled" : "survey_p1_filled";
  const statusFilter = String(params.status || "all").toLowerCase();
  const niyList = normalizeNiyList(params.niy);
  const unitId = params.unitId ? Number(params.unitId) : null;

  const whereClauses: string[] = [
    "e.is_active = 1",
    "e.employment_status = 'Aktif'",
  ];
  const sqlParams: Array<string | number> = [];

  if (niyList.length > 0) {
    const placeholders = niyList.map(() => "?").join(", ");
    whereClauses.push(`e.nip IN (${placeholders})`);
    sqlParams.push(...niyList);
  }

  if (unitId && !Number.isNaN(unitId)) {
    whereClauses.push("e.unit_id = ?");
    sqlParams.push(unitId);
  }

  const rows = await queryAll<EmpSurveyRow>(
    `
      SELECT e.nip, e.nama, e.job_level, e.unit_id,
        COALESCE(u.name, 'Tanpa Unit') as unit_name,
        e.${filledCol} as filled
      FROM employees e
      LEFT JOIN units u ON e.unit_id = u.id
      WHERE ${whereClauses.join(" AND ")}
      ORDER BY unit_name ASC, e.nama ASC
    `,
    sqlParams
  );

  const mapped = rows.map((r) => ({
    niy: r.nip,
    nama: r.nama,
    unit_id: r.unit_id,
    unit_kerja: r.unit_name || "Tanpa Unit",
    level_jabatan: r.job_level || "-",
    sudah_survei: r.filled === 1,
    status_survei: r.filled === 1 ? ("SUDAH" as const) : ("BELUM" as const),
  }));

  const sudahSurvei = mapped.filter((r) => r.sudah_survei);
  const belumSurvei = mapped.filter((r) => !r.sudah_survei);

  const filteredData =
    statusFilter === "sudah" || statusFilter === "filled"
      ? sudahSurvei
      : statusFilter === "belum" || statusFilter === "unfilled"
        ? belumSurvei
        : mapped;

  const totalAktif = mapped.length;
  const responseRatePct =
    totalAktif > 0
      ? Number(((sudahSurvei.length / totalAktif) * 100).toFixed(1))
      : 0;

  return NextResponse.json({
    ok: true,
    round,
    filter: {
      niy: niyList.length > 0 ? niyList : null,
      status: statusFilter,
      unit_id: unitId,
    },
    summary: {
      total_aktif: totalAktif,
      total_sudah: sudahSurvei.length,
      total_belum: belumSurvei.length,
      response_rate_pct: responseRatePct,
    },
    sudah_survei: sudahSurvei,
    belum_survei: belumSurvei,
    data: filteredData,
  });
}

// GET /api/monitoring/survey-status?niy=...&round=P1&status=all|sudah|belum
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  return handleSurveyStatus(req, {
    niy: searchParams.get("niy") ?? searchParams.get("NIY"),
    round: searchParams.get("round"),
    status: searchParams.get("status"),
    unitId: searchParams.get("unit_id"),
  });
}

// POST /api/monitoring/survey-status  { "niy": "12345" | ["12345","67890"], "round": "P1", "status": "all" }
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    return handleSurveyStatus(req, {
      niy: body.niy ?? body.NIY,
      round: body.round,
      status: body.status,
      unitId: body.unit_id,
    });
  } catch {
    return NextResponse.json(
      { error: "Body JSON tidak valid." },
      { status: 400 }
    );
  }
}
