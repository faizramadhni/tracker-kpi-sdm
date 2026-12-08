"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
  CalendarRange,
  Plus,
  Upload,
  Download,
  ExternalLink,
  AlertTriangle,
  Clock,
  Edit3,
  X,
  Lock,
} from "lucide-react";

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
  status: "BELUM" | "BERJALAN" | "SELESAI" | "TERLAMBAT" | "TERBLOKIR";
  dependency_codes: string | null;
  required_gate_code: string | null;
  schedule_warning: string | null;
  evidence_file_path: string | null;
  evidence_link: string | null;
}

interface DateLogRow {
  id: number;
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

const MONTHS = [
  { key: "2026-07", label: "Jul" },
  { key: "2026-08", label: "Ags" },
  { key: "2026-09", label: "Sep" },
  { key: "2026-10", label: "Okt" },
  { key: "2026-11", label: "Nov" },
  { key: "2026-12", label: "Des" },
  { key: "2027-01", label: "Jan" },
  { key: "2027-02", label: "Feb" },
  { key: "2027-03", label: "Mar" },
  { key: "2027-04", label: "Apr" },
  { key: "2027-05", label: "Mei" },
  { key: "2027-06", label: "Jun" },
];

const STATUS_CLS: Record<string, string> = {
  BELUM: "bg-slate-100 text-slate-700",
  BERJALAN: "bg-blue-100 text-blue-800",
  SELESAI: "bg-emerald-100 text-emerald-800",
  TERLAMBAT: "bg-rose-100 text-rose-800",
  TERBLOKIR: "bg-amber-100 text-amber-800",
};

function getDeadlineBadge(task: TaskRow): { label: string; cls: string } | null {
  if (task.status === "SELESAI") return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(task.end_date + "T00:00:00");
  const diffDays = Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return { label: `Lewat ${Math.abs(diffDays)} hari`, cls: "bg-rose-100 text-rose-800" };
  }
  if (diffDays <= 1) {
    return { label: "Peringatan H-1", cls: "bg-red-100 text-red-800" };
  }
  if (diffDays <= 7) {
    return { label: `Peringatan H-${diffDays}`, cls: "bg-amber-100 text-amber-800" };
  }
  return null;
}

export default function RencanaKerjaClient({ user }: { user: ClientUser }) {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [dateLogs, setDateLogs] = useState<DateLogRow[]>([]);
  const [gates, setGates] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<"table" | "gantt">("table");
  const [loading, setLoading] = useState(true);

  const [editingTask, setEditingTask] = useState<TaskRow | null>(null);
  const [editStatus, setEditStatus] = useState("");
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editActualEnd, setEditActualEnd] = useState("");
  const [editFile, setEditFile] = useState("");
  const [editLink, setEditLink] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editError, setEditError] = useState("");
  const [uploading, setUploading] = useState(false);

  const [showAddSub, setShowAddSub] = useState(false);
  const [subParentId, setSubParentId] = useState<number>(0);
  const [subTitle, setSubTitle] = useState("");
  const [subOutput, setSubOutput] = useState("");
  const [subPic, setSubPic] = useState("Staf SDM");
  const [subStart, setSubStart] = useState("2026-10-01");
  const [subEnd, setSubEnd] = useState("2026-10-31");
  const [bulkMsg, setBulkMsg] = useState("");

  const canEdit = user.role !== "PIMPINAN" && user.role !== "VISITOR";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/workplan");
    if (res.ok) {
      const data = await res.json();
      setTasks(data.tasks || []);
      setDateLogs(data.dateLogs || []);
      const gMap: Record<string, string> = {};
      for (const g of data.gates || []) gMap[g.code] = g.status;
      setGates(gMap);
      if (data.tasks?.length && !subParentId) {
        const firstMain = data.tasks.find((t: TaskRow) => !t.parent_id);
        if (firstMain) setSubParentId(firstMain.id);
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  function openEdit(t: TaskRow) {
    setEditingTask(t);
    setEditStatus(t.status);
    setEditStart(t.start_date);
    setEditEnd(t.end_date);
    setEditActualEnd(t.actual_end_date || "");
    setEditFile(t.evidence_file_path || "");
    setEditLink(t.evidence_link || "");
    setEditReason("");
    setEditError("");
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    setUploading(false);
    if (res.ok) {
      const data = await res.json();
      setEditFile(data.filePath);
    } else {
      setEditError("Gagal mengunggah berkas bukti.");
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTask) return;
    setEditError("");

    const res = await fetch("/api/workplan", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingTask.id,
        status: editStatus,
        start_date: editStart,
        end_date: editEnd,
        actual_end_date: editActualEnd || null,
        evidence_file_path: editFile || null,
        evidence_link: editLink || null,
        date_change_reason: editReason,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setEditError(data.error || "Gagal memperbarui tugas.");
      return;
    }
    setEditingTask(null);
    loadData();
  }

  async function handleBulkImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkMsg("");
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/workplan", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      setBulkMsg(data.error || "Gagal mengimpor pembaruan jadwal.");
    } else {
      setBulkMsg(
        `Berhasil memperbarui ${data.updated} tugas dari ${file.name} (${data.dateChanges} perubahan tanggal tercatat di log).`
      );
      loadData();
    }
    e.target.value = "";
  }

  async function handleAddSubtask(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/workplan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        parent_id: subParentId,
        title: subTitle,
        output_evidence: subOutput,
        pic: subPic,
        start_date: subStart,
        end_date: subEnd,
      }),
    });
    if (res.ok) {
      setShowAddSub(false);
      setSubTitle("");
      setSubOutput("");
      loadData();
    }
  }

  const mainTasks = tasks.filter((t) => !t.parent_id);
  const alerts = tasks.filter((t) => getDeadlineBadge(t) !== null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <CalendarRange className="w-5 h-5 text-emerald-700" />
            Rencana Kerja & Timeline (Jul 2026 – Jun 2027)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Pengelolaan 10 tahap kerja (kode 12–21), sub-tugas, bukti
            penyelesaian, dan Gantt bulanan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            <button
              onClick={() => setViewMode("table")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                viewMode === "table"
                  ? "bg-emerald-700 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Tampilan Tabel
            </button>
            <button
              onClick={() => setViewMode("gantt")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                viewMode === "gantt"
                  ? "bg-emerald-700 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Gantt Bulanan
            </button>
          </div>

          <a
            href="/api/workplan/export"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg"
          >
            <Download className="w-4 h-4" />
            Export Excel (.xlsx)
          </a>

          {canEdit && (
            <>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer">
                <Upload className="w-4 h-4" />
                Impor Update Jadwal
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleBulkImport}
                  className="hidden"
                />
              </label>
              <button
                onClick={() => setShowAddSub(!showAddSub)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Tambah Sub-Tugas
              </button>
            </>
          )}
        </div>
      </div>

      {bulkMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-2.5 rounded-lg text-sm">
          {bulkMsg}
        </div>
      )}

      {/* Peringatan Otomatis */}
      {alerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 mb-2">
            <Clock className="w-4 h-4" />
            Peringatan Tenggat Otomatis ({alerts.length} item)
          </div>
          <div className="flex flex-wrap gap-2">
            {alerts.map((t) => {
              const badge = getDeadlineBadge(t)!;
              return (
                <span
                  key={t.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium ${badge.cls}`}
                >
                  <strong>Tahap {t.code}</strong>: {badge.label} ({t.end_date})
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Form Tambah Sub-Tugas */}
      {showAddSub && canEdit && (
        <form
          onSubmit={handleAddSubtask}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
        >
          <h2 className="text-sm font-bold text-slate-900">
            Tambah Sub-Tugas Baru
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Tahap Induk
              </label>
              <select
                value={subParentId}
                onChange={(e) => setSubParentId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {mainTasks.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Nama Sub-Tugas
              </label>
              <input
                type="text"
                required
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                placeholder="Langkah kerja spesifik"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Output / Bukti
              </label>
              <input
                type="text"
                required
                value={subOutput}
                onChange={(e) => setSubOutput(e.target.value)}
                placeholder="Dokumen / hasil"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                PIC
              </label>
              <input
                type="text"
                required
                value={subPic}
                onChange={(e) => setSubPic(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Tanggal Mulai
              </label>
              <input
                type="date"
                required
                value={subStart}
                onChange={(e) => setSubStart(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Tanggal Selesai
              </label>
              <input
                type="date"
                required
                value={subEnd}
                onChange={(e) => setSubEnd(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddSub(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              Simpan Sub-Tugas
            </button>
          </div>
        </form>
      )}

      {/* Konten Utama */}
      {loading ? (
        <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
          Memuat rencana kerja...
        </div>
      ) : viewMode === "table" ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th className="py-3 px-3">Kode</th>
                  <th className="py-3 px-3">Langkah Kerja</th>
                  <th className="py-3 px-3">Output / Bukti</th>
                  <th className="py-3 px-3">PIC</th>
                  <th className="py-3 px-3">Mulai – Selesai</th>
                  <th className="py-3 px-3">Dependensi</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Bukti</th>
                  {canEdit && <th className="py-3 px-3">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((t) => {
                  const dlBadge = getDeadlineBadge(t);
                  const gateLocked =
                    t.required_gate_code &&
                    gates[t.required_gate_code] !== "TERPENUHI";
                  return (
                    <tr
                      key={t.id}
                      className={`hover:bg-slate-50 ${
                        t.parent_id ? "bg-slate-50/40" : ""
                      }`}
                    >
                      <td className="py-3 px-3 font-mono text-xs font-bold whitespace-nowrap">
                        {t.parent_id ? `↳ ${t.code}` : t.code}
                      </td>
                      <td className="py-3 px-3 min-w-[220px]">
                        <p className="font-medium text-slate-900">{t.title}</p>
                        {t.schedule_warning && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-medium">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {t.schedule_warning}
                          </div>
                        )}
                        {gateLocked && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[11px] font-medium">
                            <Lock className="w-3 h-3 shrink-0" />
                            Menunggu Gerbang {t.required_gate_code}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {t.output_evidence}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                        {t.pic}
                      </td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <div>{t.start_date}</div>
                        <div className="text-slate-500">s.d. {t.end_date}</div>
                        {t.actual_end_date && (
                          <div className="text-emerald-700 font-medium">
                            Aktual: {t.actual_end_date}
                          </div>
                        )}
                        {dlBadge && (
                          <span
                            className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${dlBadge.cls}`}
                          >
                            {dlBadge.label}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-500">
                        {t.dependency_codes || "-"}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            STATUS_CLS[t.status] || "bg-slate-100"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <div className="flex flex-col gap-1">
                          {t.evidence_file_path && (
                            <a
                              href={t.evidence_file_path}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                            >
                              Berkas <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {t.evidence_link && (
                            <a
                              href={t.evidence_link}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                            >
                              Tautan <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {!t.evidence_file_path && !t.evidence_link && (
                            <span className="text-slate-400">Belum ada</span>
                          )}
                        </div>
                      </td>
                      {canEdit && (
                        <td className="py-3 px-3">
                          <button
                            onClick={() => openEdit(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            Ubah
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Tampilan Gantt Bulanan Jul 2026 - Jun 2027 */
        <div className="bg-white rounded-xl border border-slate-200 p-4 overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3 text-left w-72">Tahap / Langkah</th>
                {MONTHS.map((m) => (
                  <th key={m.key} className="py-2.5 px-1 text-center font-semibold">
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tasks.map((t) => {
                const startYm = t.start_date.slice(0, 7);
                const endYm = t.end_date.slice(0, 7);
                return (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-800">
                      <span className="font-mono text-slate-500 mr-1.5">
                        {t.code}
                      </span>
                      {t.title}
                    </td>
                    {MONTHS.map((m) => {
                      const inRange = m.key >= startYm && m.key <= endYm;
                      const barCls =
                        t.status === "SELESAI"
                          ? "bg-emerald-600"
                          : t.status === "BERJALAN"
                            ? "bg-blue-600"
                            : t.status === "TERLAMBAT"
                              ? "bg-rose-600"
                              : "bg-slate-400";
                      return (
                        <td key={m.key} className="p-1 text-center">
                          {inRange && (
                            <div
                              title={`${t.code}: ${t.start_date} s.d. ${t.end_date} (${t.status})`}
                              className={`h-5 rounded ${barCls}`}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Riwayat Perubahan Tanggal */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Log Perubahan Jadwal (Alasan Wajib)
        </h2>
        {dateLogs.length === 0 ? (
          <p className="text-sm text-slate-500">
            Belum ada perubahan tanggal pada rencana kerja.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase border-y border-slate-200">
                <tr>
                  <th className="py-2 px-3">Tahap</th>
                  <th className="py-2 px-3">Jadwal Lama</th>
                  <th className="py-2 px-3">Jadwal Baru</th>
                  <th className="py-2 px-3">Alasan</th>
                  <th className="py-2 px-3">Diubah Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dateLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-3 font-medium">
                      {l.task_code} — {l.task_title}
                    </td>
                    <td className="py-2 px-3 text-slate-500">
                      {l.old_start} s.d. {l.old_end}
                    </td>
                    <td className="py-2 px-3 text-slate-900 font-medium">
                      {l.new_start} s.d. {l.new_end}
                    </td>
                    <td className="py-2 px-3">{l.reason}</td>
                    <td className="py-2 px-3 text-slate-600">{l.changed_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Edit Tugas */}
      {editingTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Ubah Tahap {editingTask.code}: {editingTask.title}
              </h3>
              <button
                onClick={() => setEditingTask(null)}
                className="p-1 text-slate-500 hover:bg-slate-100 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="BELUM">Belum</option>
                  <option value="BERJALAN">Berjalan</option>
                  <option value="SELESAI">Selesai (wajib ada bukti)</option>
                  <option value="TERLAMBAT">Terlambat</option>
                  <option value="TERBLOKIR">Terblokir</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mulai
                  </label>
                  <input
                    type="date"
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Selesai
                  </label>
                  <input
                    type="date"
                    value={editEnd}
                    onChange={(e) => setEditEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {(editStart !== editingTask.start_date ||
                editEnd !== editingTask.end_date) && (
                <div>
                  <label className="block text-xs font-semibold text-amber-800 mb-1">
                    Alasan Perubahan Tanggal (Wajib Diisi)
                  </label>
                  <input
                    type="text"
                    required
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Jelaskan alasan perubahan jadwal..."
                    className="w-full px-3 py-2 text-sm border border-amber-300 rounded-lg bg-amber-50/40"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tanggal Selesai Aktual (Opsional)
                </label>
                <input
                  type="date"
                  value={editActualEnd}
                  onChange={(e) => setEditActualEnd(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tautan Bukti Penyelesaian
                </label>
                <input
                  type="text"
                  value={editLink}
                  onChange={(e) => setEditLink(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unggah Berkas Bukti
                </label>
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? "Mengunggah..." : "Pilih Berkas"}
                  <input
                    type="file"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
                {editFile && (
                  <p className="text-xs text-emerald-700 mt-1 break-all">
                    Terunggah: {editFile}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
