import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";
import { queryAll, logAudit } from "@/lib/db";

interface EmpRow {
  nip: string;
  nama: string;
  job_level: string;
  unit_name: string | null;
  filled: number;
}

// KHUSUS BIDANG SDM (ADMIN, KOORDINATOR, STAF_SDM). Peran PIMPINAN diblokir (403).
export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(req.url);
  const round = searchParams.get("round") === "P2" ? "P2" : "P1";
  const format = searchParams.get("format") || "xlsx";
  const filledCol = round === "P2" ? "survey_p2_filled" : "survey_p1_filled";

  const rows = await queryAll<EmpRow>(
    `
      SELECT e.nip, e.nama, e.job_level,
        COALESCE(u.name, 'Tanpa Unit') as unit_name,
        e.${filledCol} as filled
      FROM employees e
      LEFT JOIN units u ON e.unit_id = u.id
      WHERE e.is_active = 1 AND e.employment_status = 'Aktif'
      ORDER BY unit_name ASC, e.nama ASC
    `
  );

  const byUnit = new Map<
    string,
    { active: number; filled: number; missing: EmpRow[] }
  >();
  let totalFilled = 0;
  let totalMissing = 0;

  for (const r of rows) {
    const unit = r.unit_name || "Tanpa Unit";
    if (!byUnit.has(unit)) {
      byUnit.set(unit, { active: 0, filled: 0, missing: [] });
    }
    const entry = byUnit.get(unit)!;
    entry.active++;
    if (r.filled === 1) {
      entry.filled++;
      totalFilled++;
    } else {
      entry.missing.push(r);
      totalMissing++;
    }
  }

  const unitList = [...byUnit.entries()].sort((a, b) => {
    const rateA = a[1].active > 0 ? a[1].filled / a[1].active : 0;
    const rateB = b[1].active > 0 ? b[1].filled / b[1].active : 0;
    return rateA - rateB || b[1].missing.length - a[1].missing.length;
  });

  if (format === "json") {
    return NextResponse.json({
      round,
      totalActive: rows.length,
      totalFilled,
      totalMissing,
      units: unitList.map(([unit, info]) => ({
        unit,
        active: info.active,
        filled: info.filled,
        missingCount: info.missing.length,
      })),
    });
  }

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "EXPORT",
    entityType: "NON_RESPONDENTS",
    entityId: round,
    summary: `Mengekspor daftar ${totalMissing} pegawai belum mengisi survei (${round}) format ${format.toUpperCase()}`,
  });

  if (format === "csv") {
    const csvRows: Array<Array<string | number>> = [
      ["No", "Unit Kerja", "NIP / NIY", "Nama Lengkap", "Level Jabatan"],
    ];
    let no = 1;
    for (const [unit, info] of unitList) {
      for (const m of info.missing) {
        csvRows.push([no++, unit, m.nip, m.nama, m.job_level || "-"]);
      }
    }
    const csvText = csvRows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");

    return new NextResponse("\uFEFF" + csvText, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pegawai_belum_mengisi_${round}.csv"`,
      },
    });
  }

  // Format Excel (.xlsx) dengan 2 sheet: Ringkasan Per Unit + Belum Mengisi (AutoFilter)
  const wb = XLSX.utils.book_new();

  const summaryRows: Array<Array<string | number>> = [
    [
      "No",
      "Unit Kerja",
      "Pegawai Aktif",
      "Sudah Mengisi",
      "Belum Mengisi",
      "Partisipasi (%)",
    ],
  ];
  unitList.forEach(([unit, info], idx) => {
    const pct =
      info.active > 0
        ? Number(((info.filled / info.active) * 100).toFixed(1))
        : 0;
    summaryRows.push([
      idx + 1,
      unit,
      info.active,
      info.filled,
      info.missing.length,
      pct,
    ]);
  });
  summaryRows.push([
    "",
    "TOTAL",
    rows.length,
    totalFilled,
    totalMissing,
    rows.length > 0
      ? Number(((totalFilled / rows.length) * 100).toFixed(1))
      : 0,
  ]);

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [
    { wch: 5 },
    { wch: 52 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Ringkasan Per Unit");

  const detailRows: Array<Array<string | number>> = [
    ["No", "Unit Kerja", "NIP / NIY", "Nama Lengkap", "Level Jabatan"],
  ];
  let no = 1;
  for (const [unit, info] of unitList) {
    for (const m of info.missing) {
      detailRows.push([no++, unit, m.nip, m.nama, m.job_level || "-"]);
    }
  }
  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
  wsDetail["!cols"] = [
    { wch: 6 },
    { wch: 52 },
    { wch: 15 },
    { wch: 34 },
    { wch: 16 },
  ];
  wsDetail["!autofilter"] = { ref: `A1:E${detailRows.length}` };
  XLSX.utils.book_append_sheet(wb, wsDetail, "Belum Mengisi");

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="pegawai_belum_mengisi_${round}.xlsx"`,
    },
  });
}
