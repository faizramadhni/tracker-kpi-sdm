"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
  FolderCheck,
  Plus,
  Upload,
  Download,
  ExternalLink,
  AlertTriangle,
  Users,
  Lock,
} from "lucide-react";

interface DocRow {
  id: number;
  title: string;
  category: string;
  status: "DIMINTA" | "DITERIMA" | "DIVERIFIKASI" | "DITOLAK";
  pic: string;
  due_date: string | null;
  received_date: string | null;
  blocking_stage_code: string | null;
  notes: string | null;
  file_path: string | null;
  version: string;
  owner_name: string;
  approved_by: string | null;
}

interface EmployeeRow {
  id: number;
  nip: string;
  nama: string;
  email: string | null;
  unit_name: string | null;
  job_level: string;
  employment_status: string;
  tenure_years: number;
}

interface UnitRow {
  id: number;
  name: string;
}

const DOC_STATUS_CLS: Record<string, string> = {
  DIMINTA: "bg-slate-100 text-slate-700",
  DITERIMA: "bg-blue-100 text-blue-800",
  DIVERIFIKASI: "bg-emerald-100 text-emerald-800",
  DITOLAK: "bg-rose-100 text-rose-800",
};

export default function DokumenClient({ user }: { user: ClientUser }) {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [activeTab, setActiveTab] = useState<"docs" | "employees">("docs");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  const [showAddDoc, setShowAddDoc] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docCat, setDocCat] = useState("Data Survei");
  const [docPic, setDocPic] = useState("Staf SDM");
  const [docDue, setDocDue] = useState("2026-11-30");
  const [docBlock, setDocBlock] = useState("");
  const [docNotes, setDocNotes] = useState("");

  // Form pegawai internal SDM
  const [empNip, setEmpNip] = useState("");
  const [empNama, setEmpNama] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empUnitId, setEmpUnitId] = useState("");
  const [empLevel, setEmpLevel] = useState("Pendidik / Asatidz-Ustadzah");
  const [empTenure, setEmpTenure] = useState("1");

  const isSdm = user.role !== "PIMPINAN" && user.role !== "VISITOR";
  const canVerify =
    user.role === "SUPER_ADMIN" ||
    user.role === "ADMIN" ||
    user.role === "KOORDINATOR";

  async function loadData() {
    setLoading(true);
    const dRes = await fetch("/api/documents");
    if (dRes.ok) {
      const d = await dRes.json();
      setDocs(d.documents || []);
    }
    if (isSdm) {
      const eRes = await fetch("/api/employees");
      if (eRes.ok) {
        const e = await eRes.json();
        setEmployees(e.employees || []);
        setUnits(e.units || []);
        if (e.units?.length && !empUnitId) {
          setEmpUnitId(String(e.units[0].id));
        }
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleAddDoc(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: docTitle,
        category: docCat,
        pic: docPic,
        due_date: docDue || null,
        blocking_stage_code: docBlock || null,
        notes: docNotes || null,
      }),
    });
    if (res.ok) {
      setShowAddDoc(false);
      setDocTitle("");
      setDocNotes("");
      loadData();
    }
  }

  async function handleStatusChange(doc: DocRow, newStatus: string) {
    setMsg("");
    const res = await fetch("/api/documents", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: doc.id, status: newStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal memperbarui status.");
      return;
    }
    loadData();
  }

  async function handleDocUpload(
    docId: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const upRes = await fetch("/api/upload", { method: "POST", body: fd });
    if (upRes.ok) {
      const upData = await upRes.json();
      await fetch("/api/documents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: docId,
          file_path: upData.filePath,
          status: "DITERIMA",
        }),
      });
      loadData();
    }
  }

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nip: empNip,
        nama: empNama,
        email: empEmail,
        unit_id: empUnitId ? Number(empUnitId) : null,
        job_level: empLevel,
        tenure_years: Number(empTenure || 0),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal menyimpan pegawai.");
      return;
    }
    setEmpNip("");
    setEmpNama("");
    setEmpEmail("");
    setMsg("Data pegawai berhasil disimpan ke kerangka sampel internal SDM.");
    loadData();
  }

  async function handleImportEmployees(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg("");
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/employees", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal mengimpor data pegawai.");
    } else {
      setMsg(
        `Berhasil mengimpor ${data.imported} data pegawai ke kerangka sampel SDM${data.skipped ? ` (${data.skipped} baris dilewati)` : ""}. Jumlah pegawai aktif per unit telah disinkronkan.`
      );
      loadData();
    }
    e.target.value = "";
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const overdueDocs = docs.filter(
    (d) =>
      d.due_date &&
      d.due_date < todayStr &&
      !["DITERIMA", "DIVERIFIKASI"].includes(d.status)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FolderCheck className="w-5 h-5 text-emerald-700" />
            Pengumpulan Data & Dokumen
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Checklist dokumen prasyarat, verifikasi, penanda hambatan tahap,
            dan kerangka sampel internal Bidang SDM.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
            <button
              onClick={() => setActiveTab("docs")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                activeTab === "docs"
                  ? "bg-emerald-700 text-white"
                  : "text-slate-600"
              }`}
            >
              Checklist Dokumen ({docs.length})
            </button>
            {isSdm && (
              <button
                onClick={() => setActiveTab("employees")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer flex items-center gap-1 ${
                  activeTab === "employees"
                    ? "bg-emerald-700 text-white"
                    : "text-slate-600"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Kerangka Sampel SDM
              </button>
            )}
          </div>

          {isSdm && activeTab === "docs" && (
            <button
              onClick={() => setShowAddDoc(!showAddDoc)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tambah Item
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {msg}
        </div>
      )}

      {!isSdm && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          Data kerangka sampel individu (Nama, NIP, Email) bersifat rahasia
          internal Bidang SDM dan tidak ditampilkan untuk peran Pimpinan.
        </div>
      )}

      {activeTab === "docs" && (
        <>
          {overdueDocs.length > 0 && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              <div className="font-bold flex items-center gap-1.5 mb-1">
                <AlertTriangle className="w-4 h-4" />
                Pengingat Jadwal Pengumpulan ({overdueDocs.length} dokumen lewat
                tenggat)
              </div>
              <div className="flex flex-wrap gap-2">
                {overdueDocs.map((d) => (
                  <span
                    key={d.id}
                    className="px-2 py-0.5 rounded bg-white border border-rose-200"
                  >
                    {d.title} (Tenggat: {d.due_date})
                  </span>
                ))}
              </div>
            </div>
          )}

          {showAddDoc && isSdm && (
            <form
              onSubmit={handleAddDoc}
              className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              <input
                type="text"
                required
                placeholder="Nama dokumen / data"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Kategori"
                value={docCat}
                onChange={(e) => setDocCat(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                placeholder="PIC"
                value={docPic}
                onChange={(e) => setDocPic(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                value={docDue}
                onChange={(e) => setDocDue(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Menghambat Tahap (misal: 18)"
                value={docBlock}
                onChange={(e) => setDocBlock(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Catatan"
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDoc(false)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                >
                  Simpan Dokumen
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {loading ? (
              <div className="p-6 text-sm text-slate-500">Memuat dokumen...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-3">Dokumen / Data</th>
                      <th className="py-3 px-3">PIC</th>
                      <th className="py-3 px-3">Tenggat / Terima</th>
                      <th className="py-3 px-3">Hambatan</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Berkas</th>
                      {isSdm && <th className="py-3 px-3">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {docs.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="py-3 px-3 min-w-[230px]">
                          <p className="font-medium text-slate-900">{d.title}</p>
                          <p className="text-xs text-slate-500">
                            {d.category} • {d.version}
                            {d.notes ? ` • ${d.notes}` : ""}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                          {d.pic}
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          <div>Tenggat: {d.due_date || "-"}</div>
                          <div className="text-emerald-700">
                            Terima: {d.received_date || "-"}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          {d.blocking_stage_code ? (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                              Menghambat Tahap {d.blocking_stage_code}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              DOC_STATUS_CLS[d.status]
                            }`}
                          >
                            {d.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs">
                          {d.file_path ? (
                            <a
                              href={d.file_path}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                            >
                              Lihat <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-slate-400">Belum ada</span>
                          )}
                        </td>
                        {isSdm && (
                          <td className="py-3 px-3 text-xs">
                            <div className="flex items-center gap-1.5">
                              <select
                                value={d.status}
                                onChange={(e) =>
                                  handleStatusChange(d, e.target.value)
                                }
                                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                              >
                                <option value="DIMINTA">Diminta</option>
                                <option value="DITERIMA">Diterima</option>
                                <option
                                  value="DIVERIFIKASI"
                                  disabled={!canVerify}
                                >
                                  Diverifikasi
                                </option>
                                <option value="DITOLAK">Ditolak</option>
                              </select>
                              <label className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer" title="Unggah Berkas">
                                <Upload className="w-3.5 h-3.5 text-slate-700" />
                                <input
                                  type="file"
                                  onChange={(e) => handleDocUpload(d.id, e)}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === "employees" && isSdm && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Impor Massal Data Pegawai (Excel / CSV)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Unggah daftar pegawai aktif (NIP/NIY, Nama, Email, Unit Kerja,
                  Level Jabatan, Status, Masa Kerja). Sistem otomatis
                  menyelaraskan unit kerja dan menghitung ulang jumlah pegawai
                  aktif per unit. Data ini <strong>terkunci khusus Bidang SDM</strong>.
                </p>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                Terdata: {employees.length} pegawai
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer">
                <Upload className="w-4 h-4" />
                Impor Excel / CSV Pegawai
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleImportEmployees}
                  className="hidden"
                />
              </label>
              <a
                href="/api/employees/template?format=xlsx"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
              >
                <Download className="w-4 h-4" />
                Unduh Template Excel (.xlsx)
              </a>
              <a
                href="/api/employees/template?format=csv"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
              >
                <Download className="w-4 h-4" />
                Unduh Template CSV (.csv)
              </a>
            </div>
          </div>

          <form
            onSubmit={handleAddEmployee}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Tambah / Perbarui Data Pegawai (Khusus Internal Bidang SDM)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="NIP / NIY"
                value={empNip}
                onChange={(e) => setEmpNip(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                placeholder="Nama Lengkap"
                value={empNama}
                onChange={(e) => setEmpNama(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="email"
                placeholder="Email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={empUnitId}
                onChange={(e) => setEmpUnitId(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Level Jabatan"
                value={empLevel}
                onChange={(e) => setEmpLevel(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.5"
                placeholder="Masa Kerja (Tahun)"
                value={empTenure}
                onChange={(e) => setEmpTenure(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
              >
                Simpan Data Pegawai
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">NIP</th>
                    <th className="py-2.5 px-3">Nama</th>
                    <th className="py-2.5 px-3">Email</th>
                    <th className="py-2.5 px-3">Unit</th>
                    <th className="py-2.5 px-3">Level Jabatan</th>
                    <th className="py-2.5 px-3">Masa Kerja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-4 px-3 text-center text-slate-500 text-xs"
                      >
                        Belum ada data pegawai yang diinput ke kerangka sampel.
                      </td>
                    </tr>
                  ) : (
                    employees.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2.5 px-3 font-mono text-xs">{e.nip}</td>
                        <td className="py-2.5 px-3 font-medium">{e.nama}</td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {e.email || "-"}
                        </td>
                        <td className="py-2.5 px-3 text-xs">
                          {e.unit_name || "-"}
                        </td>
                        <td className="py-2.5 px-3 text-xs">{e.job_level}</td>
                        <td className="py-2.5 px-3 text-xs">
                          {e.tenure_years} th
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
