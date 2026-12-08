import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";
import { queryAll, logAudit } from "@/lib/db";

interface TaskRow {
  id: number;
  parent_id: number | null;
  code: string;
  title: string;
  output_evidence: string;
  pic: string;
  start_date: string;
  end_date: string;
  actual_end_date: string | null;
  status: string;
  evidence_link: string | null;
}

interface DateLogRow {
  task_code: string;
  task_title: string;
  old_start: string;
  old_end: string;
  new_start: string;
  new_end: string;
  reason: string;
  changed_by: string;
  created_at: string;
}

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const tasks = await queryAll<TaskRow>(
    "SELECT * FROM workplan_tasks ORDER BY COALESCE(parent_id, id) ASC, (parent_id IS NOT NULL) ASC, code ASC, id ASC"
  );

  const dateLogs = await queryAll<DateLogRow>(
    `
      SELECT t.code as task_code, t.title as task_title,
        l.old_start, l.old_end, l.new_start, l.new_end, l.reason, l.changed_by, l.created_at
      FROM workplan_date_logs l
      JOIN workplan_tasks t ON l.task_id = t.id
      ORDER BY l.id DESC LIMIT 200
    `
  );

  const wb = XLSX.utils.book_new();

  const taskRows: Array<Array<string>> = [
    [
      "Kode",
      "Tahap / Sub-Tugas",
      "Output Bukti",
      "PIC",
      "Tanggal Mulai (YYYY-MM-DD)",
      "Tanggal Selesai (YYYY-MM-DD)",
      "Status",
      "Tanggal Selesai Aktual",
      "Tautan Bukti",
      "Alasan Ubah Tanggal",
    ],
  ];

  for (const t of tasks) {
    taskRows.push([
      t.code,
      t.parent_id ? `  └ ${t.title}` : t.title,
      t.output_evidence || "",
      t.pic || "",
      t.start_date || "",
      t.end_date || "",
      t.status || "BELUM",
      t.actual_end_date || "",
      t.evidence_link || "",
      "",
    ]);
  }

  const wsTasks = XLSX.utils.aoa_to_sheet(taskRows);
  wsTasks["!cols"] = [
    { wch: 8 },
    { wch: 52 },
    { wch: 34 },
    { wch: 28 },
    { wch: 24 },
    { wch: 24 },
    { wch: 14 },
    { wch: 22 },
    { wch: 32 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTasks, "Rencana Kerja & Timeline");

  const logRows: Array<Array<string>> = [
    [
      "Kode",
      "Tugas",
      "Mulai Lama",
      "Selesai Lama",
      "Mulai Baru",
      "Selesai Baru",
      "Alasan Perubahan",
      "Diubah Oleh",
      "Waktu Ubah",
    ],
  ];
  for (const l of dateLogs) {
    logRows.push([
      l.task_code,
      l.task_title,
      l.old_start,
      l.old_end,
      l.new_start,
      l.new_end,
      l.reason,
      l.changed_by,
      l.created_at,
    ]);
  }
  const wsLogs = XLSX.utils.aoa_to_sheet(logRows);
  wsLogs["!cols"] = [
    { wch: 8 },
    { wch: 42 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 36 },
    { wch: 22 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLogs, "Log Perubahan Tanggal");

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "EXPORT",
    entityType: "WORKPLAN_TASK",
    entityId: "all",
    summary: `Mengekspor Rencana Kerja & Timeline (${tasks.length} baris) ke Excel`,
  });

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="rencana_kerja_timeline_kpi_sdm.xlsx"',
    },
  });
}
