"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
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
  BELUM: "bg-[#F0F0EE] text-[#737373] border border-[#E7E7E5]",
  BERJALAN: "bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC]",
  SELESAI: "bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]",
  TERLAMBAT: "bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]",
  TERBLOKIR: "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]",
};

function getDeadlineBadge(task: TaskRow): { label: string; cls: string } | null {
  if (task.status === "SELESAI") return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(task.end_date + "T00:00:00");
  const diffDays = Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return { label: `Lewat ${Math.abs(diffDays)} hari`, cls: "bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]" };
  }
  if (diffDays <= 1) {
    return { label: "Peringatan H-1", cls: "bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]" };
  }
  if (diffDays <= 7) {
    return { label: `Peringatan H-${diffDays}`, cls: "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]" };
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
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#E7E7E5]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#191919]">
            Rencana Kerja &amp; Timeline (Jul 2026 – Jun 2027)
          </h1>
          <p className="text-[13px] text-[#737373] mt-1">
            Pengelolaan 10 tahap kerja (kode 12–21), sub-tugas, bukti penyelesaian, dan Gantt bulanan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[7px] border border-[#E7E7E5] bg-[#F0F0EE] p-0.5">
            <button
              onClick={() => setViewMode("table")}
              className={`px-3 py-1 text-[12px] font-medium rounded-[5px] transition-colors cursor-pointer ${
                viewMode === "table"
                  ? "bg-[#FFFFFF] text-[#191919] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                  : "text-[#737373] hover:text-[#191919]"
              }`}
            >
              Tampilan Tabel
            </button>
            <button
              onClick={() => setViewMode("gantt")}
              className={`px-3 py-1 text-[12px] font-medium rounded-[5px] transition-colors cursor-pointer ${
                viewMode === "gantt"
                  ? "bg-[#FFFFFF] text-[#191919] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                  : "text-[#737373] hover:text-[#191919]"
              }`}
            >
              Gantt Bulanan
            </button>
          </div>

          <a
            href="/api/workplan/export"
            className="ui-btn-secondary px-3 py-1.5 text-[12px]"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            Export Excel (.xlsx)
          </a>

          {canEdit && (
            <>
              <label className="ui-btn-secondary px-3 py-1.5 text-[12px]">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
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
                className="ui-btn-primary px-3 py-1.5 text-[12px]"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                Tambah Sub-Tugas
              </button>
            </>
          )}
        </div>
      </div>

      {bulkMsg && (
        <div className="bg-[#EEF6F1] border border-[#D0E6D9] text-[#39835D] px-4 py-2.5 rounded-[8px] text-[13px] font-medium">
          {bulkMsg}
        </div>
      )}

      {/* Peringatan Otomatis */}
      {alerts.length > 0 && (
        <div className="bg-[#FAF4E8] border border-[#EDE0C2] rounded-[10px] p-4">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#B98535] mb-2.5">
            <Clock className="w-4 h-4" strokeWidth={1.75} />
            Peringatan Tenggat Otomatis ({alerts.length} item)
          </div>
          <div className="flex flex-wrap gap-2">
            {alerts.map((t) => {
              const badge = getDeadlineBadge(t)!;
              return (
                <span
                  key={t.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] text-[11px] font-medium tabular-nums ${badge.cls}`}
                >
                  <strong className="font-semibold">Tahap {t.code}</strong>: {badge.label} ({t.end_date})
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
          className="ui-card p-5 space-y-4"
        >
          <h2 className="text-[14px] font-semibold text-[#191919]">
            Tambah Sub-Tugas Baru
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#737373] mb-1">
                Tahap Induk
              </label>
              <select
                value={subParentId}
                onChange={(e) => setSubParentId(Number(e.target.value))}
                className="ui-input px-3 py-2 text-[13px]"
              >
                {mainTasks.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#737373] mb-1">
                Nama Sub-Tugas
              </label>
              <input
                type="text"
                required
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                placeholder="Langkah kerja spesifik"
                className="ui-input px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#737373] mb-1">
                Output / Bukti
              </label>
              <input
                type="text"
                required
                value={subOutput}
                onChange={(e) => setSubOutput(e.target.value)}
                placeholder="Dokumen / hasil"
                className="ui-input px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#737373] mb-1">
                PIC
              </label>
              <input
                type="text"
                required
                value={subPic}
                onChange={(e) => setSubPic(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#737373] mb-1">
                Tanggal Mulai
              </label>
              <input
                type="date"
                required
                value={subStart}
                onChange={(e) => setSubStart(e.target.value)}
                className="ui-input px-3 py-2 text-[13px] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#737373] mb-1">
                Tanggal Selesai
              </label>
              <input
                type="date"
                required
                value={subEnd}
                onChange={(e) => setSubEnd(e.target.value)}
                className="ui-input px-3 py-2 text-[13px] tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#EEEEEC]">
            <button
              type="button"
              onClick={() => setShowAddSub(false)}
              className="ui-btn-secondary px-3 py-1.5 text-[12px]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="ui-btn-primary px-4 py-1.5 text-[12px]"
            >
              Simpan Sub-Tugas
            </button>
          </div>
        </form>
      )}

      {/* Konten Utama */}
      {loading ? (
        <div className="ui-card p-6 text-[13px] text-[#737373]">
          Memuat rencana kerja...
        </div>
      ) : viewMode === "table" ? (
        <div className="ui-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-b border-[#E7E7E5]">
                <tr>
                  <th className="py-2.5 px-3.5">Kode</th>
                  <th className="py-2.5 px-3.5">Langkah Kerja</th>
                  <th className="py-2.5 px-3.5">Output / Bukti</th>
                  <th className="py-2.5 px-3.5">PIC</th>
                  <th className="py-2.5 px-3.5">Mulai – Selesai</th>
                  <th className="py-2.5 px-3.5">Dependensi</th>
                  <th className="py-2.5 px-3.5">Status</th>
                  <th className="py-2.5 px-3.5">Bukti</th>
                  {canEdit && <th className="py-2.5 px-3.5">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEC]">
                {tasks.map((t) => {
                  const dlBadge = getDeadlineBadge(t);
                  const gateLocked =
                    t.required_gate_code &&
                    gates[t.required_gate_code] !== "TERPENUHI";
                  return (
                    <tr
                      key={t.id}
                      className={`hover:bg-[#F7F7F5] transition-colors ${
                        t.parent_id ? "bg-[#F7F7F5]/50" : ""
                      }`}
                    >
                      <td className="py-3 px-3.5 font-mono text-[12px] font-medium text-[#191919] whitespace-nowrap">
                        {t.parent_id ? `↳ ${t.code}` : t.code}
                      </td>
                      <td className="py-3 px-3.5 min-w-[220px]">
                        <p className="font-medium text-[#191919]">{t.title}</p>
                        {t.schedule_warning && (
                          <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[#FAF4E8] border border-[#EDE0C2] text-[#B98535] text-[11px] font-medium">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {t.schedule_warning}
                          </div>
                        )}
                        {gateLocked && (
                          <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[#F0F0EE] border border-[#E7E7E5] text-[#737373] text-[11px] font-medium">
                            <Lock className="w-3 h-3 shrink-0" />
                            Menunggu Gerbang {t.required_gate_code}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-[12px] text-[#737373]">
                        {t.output_evidence}
                      </td>
                      <td className="py-3 px-3.5 text-[12px] text-[#191919] whitespace-nowrap">
                        {t.pic}
                      </td>
                      <td className="py-3 px-3.5 text-[12px] whitespace-nowrap tabular-nums">
                        <div className="text-[#191919]">{t.start_date}</div>
                        <div className="text-[#737373]">s.d. {t.end_date}</div>
                        {t.actual_end_date && (
                          <div className="text-[#39835D] font-medium mt-0.5">
                            Aktual: {t.actual_end_date}
                          </div>
                        )}
                        {dlBadge && (
                          <span
                            className={`inline-block mt-1 px-1.5 py-0.5 rounded-[4px] text-[10px] font-medium ${dlBadge.cls}`}
                          >
                            {dlBadge.label}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-[12px] text-[#737373]">
                        {t.dependency_codes || "-"}
                      </td>
                      <td className="py-3 px-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium whitespace-nowrap ${
                            STATUS_CLS[t.status] || "bg-[#F0F0EE] text-[#737373]"
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-[12px]">
                        <div className="flex flex-col gap-1">
                          {t.evidence_file_path && (
                            <a
                              href={t.evidence_file_path}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#191919] font-medium hover:underline"
                            >
                              Berkas <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {t.evidence_link && (
                            <a
                              href={t.evidence_link}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#527DA8] font-medium hover:underline"
                            >
                              Tautan <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {!t.evidence_file_path && !t.evidence_link && (
                            <span className="text-[#A3A3A3]">Belum ada</span>
                          )}
                        </div>
                      </td>
                      {canEdit && (
                        <td className="py-3 px-3.5">
                          <button
                            onClick={() => openEdit(t)}
                            className="ui-btn-secondary px-2.5 py-1 text-[12px]"
                          >
                            <Edit3 className="w-3 h-3" strokeWidth={1.75} />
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
        <div className="ui-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#F7F7F5] border-b border-[#E7E7E5] text-[#737373] text-[11px] font-medium uppercase tracking-wider">
                  <th className="py-2.5 px-3.5 text-left w-72">Tahap / Langkah</th>
                  {MONTHS.map((m) => (
                    <th key={m.key} className="py-2.5 px-1 text-center">
                      {m.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEC]">
                {tasks.map((t) => {
                  const startYm = t.start_date.slice(0, 7);
                  const endYm = t.end_date.slice(0, 7);
                  return (
                    <tr key={t.id} className="hover:bg-[#F7F7F5] transition-colors">
                      <td className="py-2.5 px-3.5 font-medium text-[#191919]">
                        <span className="font-mono text-[#737373] mr-1.5">
                          {t.code}
                        </span>
                        {t.title}
                      </td>
                      {MONTHS.map((m) => {
                        const inRange = m.key >= startYm && m.key <= endYm;
                        const barCls =
                          t.status === "SELESAI"
                            ? "bg-[#39835D]"
                            : t.status === "BERJALAN"
                              ? "bg-[#292929]"
                              : t.status === "TERLAMBAT"
                                ? "bg-[#C45353]"
                                : "bg-[#A3A3A3]";
                        return (
                          <td key={m.key} className="p-1.5 text-center">
                            {inRange && (
                              <div
                                title={`${t.code}: ${t.start_date} s.d. ${t.end_date} (${t.status})`}
                                className={`h-4 rounded-[4px] ${barCls}`}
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
        </div>
      )}

      {/* Riwayat Perubahan Tanggal */}
      <div className="ui-card p-5">
        <h2 className="text-[16px] font-semibold text-[#191919] pb-3 mb-3 border-b border-[#EEEEEC]">
          Log Perubahan Jadwal (Alasan Wajib)
        </h2>
        {dateLogs.length === 0 ? (
          <p className="text-[13px] text-[#737373]">
            Belum ada perubahan tanggal pada rencana kerja.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] text-left">
              <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-y border-[#E7E7E5]">
                <tr>
                  <th className="py-2 px-3">Tahap</th>
                  <th className="py-2 px-3">Jadwal Lama</th>
                  <th className="py-2 px-3">Jadwal Baru</th>
                  <th className="py-2 px-3">Alasan</th>
                  <th className="py-2 px-3">Diubah Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEC]">
                {dateLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#F7F7F5]">
                    <td className="py-2.5 px-3 font-medium text-[#191919]">
                      {l.task_code} — {l.task_title}
                    </td>
                    <td className="py-2.5 px-3 text-[#737373] tabular-nums">
                      {l.old_start} s.d. {l.old_end}
                    </td>
                    <td className="py-2.5 px-3 text-[#191919] font-medium tabular-nums">
                      {l.new_start} s.d. {l.new_end}
                    </td>
                    <td className="py-2.5 px-3 text-[#737373]">{l.reason}</td>
                    <td className="py-2.5 px-3 text-[#737373]">{l.changed_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Edit Tugas */}
      {editingTask && (
        <div className="fixed inset-0 z-50 bg-[#191919]/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] border border-[#E7E7E5] rounded-[10px] max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-[#EEEEEC]">
              <h3 className="text-[15px] font-semibold text-[#191919]">
                Ubah Tahap {editingTask.code}: {editingTask.title}
              </h3>
              <button
                onClick={() => setEditingTask(null)}
                className="p-1 text-[#737373] hover:text-[#191919] hover:bg-[#F0F0EE] rounded-[6px] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 rounded-[7px] bg-[#FBF0F0] border border-[#EED3D3] text-[12px] text-[#C45353]">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
                  Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px]"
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
                  <label className="block text-[12px] font-medium text-[#191919] mb-1">
                    Mulai
                  </label>
                  <input
                    type="date"
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                    className="ui-input px-3 py-2 text-[13px] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#191919] mb-1">
                    Selesai
                  </label>
                  <input
                    type="date"
                    value={editEnd}
                    onChange={(e) => setEditEnd(e.target.value)}
                    className="ui-input px-3 py-2 text-[13px] tabular-nums"
                  />
                </div>
              </div>

              {(editStart !== editingTask.start_date ||
                editEnd !== editingTask.end_date) && (
                <div>
                  <label className="block text-[12px] font-medium text-[#B98535] mb-1">
                    Alasan Perubahan Tanggal (Wajib Diisi)
                  </label>
                  <input
                    type="text"
                    required
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Jelaskan alasan perubahan jadwal..."
                    className="ui-input px-3 py-2 text-[13px] bg-[#FAF4E8]/50 border-[#EDE0C2]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
                  Tanggal Selesai Aktual (Opsional)
                </label>
                <input
                  type="date"
                  value={editActualEnd}
                  onChange={(e) => setEditActualEnd(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
                  Tautan Bukti Penyelesaian
                </label>
                <input
                  type="text"
                  value={editLink}
                  onChange={(e) => setEditLink(e.target.value)}
                  placeholder="https://..."
                  className="ui-input px-3 py-2 text-[13px]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
                  Unggah Berkas Bukti
                </label>
                <label className="ui-btn-secondary px-3 py-1.5 text-[12px]">
                  <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                  {uploading ? "Mengunggah..." : "Pilih Berkas"}
                  <input
                    type="file"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
                {editFile && (
                  <p className="text-[12px] text-[#39835D] mt-1.5 break-all">
                    Terunggah: {editFile}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#EEEEEC]">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="ui-btn-secondary px-4 py-1.5 text-[12px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="ui-btn-primary px-4 py-1.5 text-[12px]"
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
