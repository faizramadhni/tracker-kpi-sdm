import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";

const TEMPLATE_ROWS = [
  [
    "NIP / NIY",
    "Nama Lengkap",
    "Email",
    "Unit Kerja",
    "Level Jabatan",
    "Status Kepegawaian",
    "Masa Kerja (Tahun)",
  ],
  [
    "24041541",
    "Contoh: Faiz Ramadhani",
    "faizramadhani63@gmail.com",
    "Bidang Sumber Daya Manusia",
    "Staf / Fungsional",
    "Aktif",
    2.5,
  ],
  [
    "21011001",
    "Contoh: Siti Mardiyah",
    "sitimardiyah0399@gmail.com",
    "Unit Pendidikan SMAIT Dar el-Iman - Padang",
    "Pendidik / Asatidz-Ustadzah",
    "Aktif",
    4,
  ],
];

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const format = searchParams.get("format") === "csv" ? "csv" : "xlsx";

  if (format === "csv") {
    const csvLines = TEMPLATE_ROWS.map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")
    ).join("\r\n");

    return new NextResponse("\uFEFF" + csvLines, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="template_data_pegawai_sdm.csv"',
      },
    });
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(TEMPLATE_ROWS);
  ws["!cols"] = [
    { wch: 15 },
    { wch: 28 },
    { wch: 30 },
    { wch: 42 },
    { wch: 26 },
    { wch: 20 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Data Pegawai");

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="template_data_pegawai_sdm.xlsx"',
    },
  });
}
