import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryAll } from "@/lib/db";

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const reason = String(body.reason || "").trim();
    if (reason.length < 5) {
      return NextResponse.json(
        {
          error:
            "Alasan pembukaan Audit Data wajib diisi (minimal 5 karakter) sebelum data penuh dapat ditampilkan.",
        },
        { status: 400 }
      );
    }

    const roundFilter = body.round ? String(body.round).trim().toUpperCase() : "ALL";
    const unitFilter = body.unit_id ? Number(body.unit_id) : null;
    const levelFilter = body.job_level ? String(body.job_level).trim() : null;

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];

    if (roundFilter === "P1" || roundFilter === "P2") {
      whereClauses.push("r.round = ?");
      params.push(roundFilter);
    }
    if (unitFilter && !Number.isNaN(unitFilter)) {
      whereClauses.push("r.unit_id = ?");
      params.push(unitFilter);
    }
    if (levelFilter) {
      whereClauses.push("r.job_level = ?");
      params.push(levelFilter);
    }

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const rows = await queryAll<{
      id: number;
      round: string;
      unit_id: number | null;
      unit_name: string | null;
      job_level: string | null;
      dimension: string;
      respondent_count: number;
      avg_csi: number | null;
      satisfied_pct: number | null;
    }>(
      `SELECT r.id, r.round, r.unit_id, u.name as unit_name, r.job_level,
              r.dimension, r.respondent_count, r.avg_csi, r.satisfied_pct
       FROM survey_aggregate_results r
       LEFT JOIN units u ON r.unit_id = u.id
       ${whereSql}
       ORDER BY r.round ASC, r.respondent_count ASC, r.id ASC`,
      params
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "AUDIT_VIEW",
      entityType: "AUDIT_DATA_FULL",
      summary: `Membuka layar Audit Data penuh (alasan: ${reason})`,
      newValue: {
        reason,
        filters: {
          round: roundFilter,
          unit_id: unitFilter,
          job_level: levelFilter,
        },
        rowCount: rows.length,
        openedAt: new Date().toISOString(),
      },
    });

    return NextResponse.json({
      auditLabel:
        "AUDIT DATA INTERNAL — KHUSUS SUPER_ADMIN & ADMIN — DILARANG EKSPOR / SALIN",
      openedBy: user.name,
      openedAt: new Date().toISOString(),
      reason,
      rows,
    });
  } catch (err) {
    console.error("Audit data POST error:", err);
    return NextResponse.json(
      { error: "Gagal memuat data audit internal." },
      { status: 500 }
    );
  }
}
