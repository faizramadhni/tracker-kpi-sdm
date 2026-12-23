"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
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
  DIMINTA: "bg-[#E5EFF6]/70 text-[#64748B] border border-[#DCE6EE]",
  DITERIMA: "bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC]",
  DIVERIFIKASI: "bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]",
  DITOLAK: "bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]",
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
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#DCE6EE]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#25313D]">
            Pengumpulan Data &amp; Dokumen
          </h1>
          <p className="text-[13px] text-[#64748B] mt-1">
            Checklist dokumen prasyarat, verifikasi, penanda hambatan tahap, dan kerangka sampel internal Bidang SDM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[9px] border border-[#DCE6EE] bg-[#E5EFF6]/70 p-0.5">
            <button
              onClick={() => setActiveTab("docs")}
              className={`px-3 py-1 text-[12px] font-medium rounded-full transition-colors cursor-pointer ${
                activeTab === "docs"
                  ? "bg-[#FFFFFF] text-[#25313D] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                  : "text-[#64748B] hover:text-[#25313D]"
              }`}
            >
              Checklist Dokumen ({docs.length})
            </button>
            {isSdm && (
              <button
                onClick={() => setActiveTab("employees")}
                className={`px-3 py-1 text-[12px] font-medium rounded-full transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === "employees"
                    ? "bg-[#FFFFFF] text-[#25313D] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                    : "text-[#64748B] hover:text-[#25313D]"
                }`}
              >
                <Users className="w-3.5 h-3.5" strokeWidth={1.75} />
                Kerangka Sampel SDM
              </button>
            )}
          </div>

          {isSdm && activeTab === "docs" && (
            <button
              onClick={() => setShowAddDoc(!showAddDoc)}
              className="ui-btn-primary px-3 py-1.5 text-[12px]"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              Tambah Item
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-[10px] bg-[#EEF6F1] border border-[#D0E6D9] text-[12px] text-[#39835D] font-medium">
          {msg}
        </div>
      )}

      {!isSdm && (
        <div className="p-3.5 rounded-[10px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535] flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          Data kerangka sampel individu (Nama, NIP, Email) bersifat rahasia internal Bidang SDM dan tidak ditampilkan untuk peran Pimpinan.
        </div>
      )}

      {activeTab === "docs" && (
        <>
          {overdueDocs.length > 0 && (
            <div className="p-4 rounded-[12px] bg-[#FBF0F0] border border-[#EED3D3] text-[12px] text-[#C45353]">
              <div className="font-semibold flex items-center gap-1.5 mb-2">
                <AlertTriangle className="w-4 h-4" strokeWidth={1.75} />
                Pengingat Jadwal Pengumpulan ({overdueDocs.length} dokumen lewat tenggat)
              </div>
              <div className="flex flex-wrap gap-2">
                {overdueDocs.map((d) => (
                  <span
                    key={d.id}
                    className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#EED3D3] tabular-nums"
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
              className="ui-card p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5"
            >
              <input
                type="text"
                required
                placeholder="Nama dokumen / data"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                placeholder="Kategori"
                value={docCat}
                onChange={(e) => setDocCat(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                required
                placeholder="PIC"
                value={docPic}
                onChange={(e) => setDocPic(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="date"
                value={docDue}
                onChange={(e) => setDocDue(e.target.value)}
                className="ui-input px-3 py-2 text-[13px] tabular-nums"
              />
              <input
                type="text"
                placeholder="Menghambat Tahap (misal: 18)"
                value={docBlock}
                onChange={(e) => setDocBlock(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                placeholder="Catatan"
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-2 border-t border-[#E6EEF5]">
                <button
                  type="button"
                  onClick={() => setShowAddDoc(false)}
                  className="ui-btn-secondary px-3 py-1.5 text-[12px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="ui-btn-primary px-4 py-1.5 text-[12px]"
                >
                  Simpan Dokumen
                </button>
              </div>
            </form>
          )}

          <div className="ui-card overflow-hidden">
            {loading ? (
              <div className="p-6 text-[13px] text-[#64748B]">Memuat dokumen...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px] text-left">
                  <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                    <tr>
                      <th className="py-2.5 px-3.5">Dokumen / Data</th>
                      <th className="py-2.5 px-3.5">PIC</th>
                      <th className="py-2.5 px-3.5">Tenggat / Terima</th>
                      <th className="py-2.5 px-3.5">Hambatan</th>
                      <th className="py-2.5 px-3.5">Status</th>
                      <th className="py-2.5 px-3.5">Berkas</th>
                      {isSdm && <th className="py-2.5 px-3.5">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EEF5]">
                    {docs.map((d) => (
                      <tr key={d.id} className="hover:bg-[#F3F8FC] transition-colors">
                        <td className="py-3 px-3.5 min-w-[230px]">
                          <p className="font-medium text-[#25313D]">{d.title}</p>
                          <p className="text-[12px] text-[#64748B] mt-0.5">
                            {d.category} • {d.version}
                            {d.notes ? ` • ${d.notes}` : ""}
                          </p>
                        </td>
                        <td className="py-3 px-3.5 text-[12px] text-[#25313D] whitespace-nowrap">
                          {d.pic}
                        </td>
                        <td className="py-3 px-3.5 text-[12px] whitespace-nowrap tabular-nums">
                          <div className="text-[#64748B]">Tenggat: {d.due_date || "-"}</div>
                          <div className="text-[#39835D] font-medium">
                            Terima: {d.received_date || "-"}
                          </div>
                        </td>
                        <td className="py-3 px-3.5 text-[12px] whitespace-nowrap">
                          {d.blocking_stage_code ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#FAF4E8] border border-[#EDE0C2] text-[#B98535] font-medium text-[11px]">
                              Menghambat Tahap {d.blocking_stage_code}
                            </span>
                          ) : (
                            <span className="text-[#94A3B8]">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                              DOC_STATUS_CLS[d.status]
                            }`}
                          >
                            {d.status}
                          </span>
                        </td>
                        <td className="py-3 px-3.5 text-[12px]">
                          {d.file_path ? (
                            <a
                              href={d.file_path}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#25313D] font-medium hover:underline"
                            >
                              Lihat <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-[#94A3B8]">Belum ada</span>
                          )}
                        </td>
                        {isSdm && (
                          <td className="py-3 px-3.5 text-[12px]">
                            <div className="flex items-center gap-1.5">
                              <select
                                value={d.status}
                                onChange={(e) =>
                                  handleStatusChange(d, e.target.value)
                                }
                                className="ui-input px-2.5 py-1 text-[12px] w-auto min-w-[125px]"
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
                              <label className="ui-btn-secondary p-1.5" title="Unggah Berkas">
                                <Upload className="w-3.5 h-3.5 text-[#25313D]" strokeWidth={1.75} />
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
          <div className="ui-card p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#25313D]">
                  Impor Massal Data Pegawai (Excel / CSV)
                </h2>
                <p className="text-[12px] text-[#64748B] mt-1 leading-relaxed">
                  Unggah daftar pegawai aktif (NIP/NIY, Nama, Email, Unit Kerja, Level Jabatan, Status, Masa Kerja). Sistem otomatis menyelaraskan unit kerja dan menghitung ulang jumlah pegawai aktif per unit. Data ini <strong className="font-medium text-[#25313D]">terkunci khusus Bidang SDM</strong>.
                </p>
              </div>
              <span className="text-[12px] font-medium px-2.5 py-1 rounded-[6px] bg-[#F3F8FC] text-[#25313D] border border-[#DCE6EE] shrink-0 tabular-nums">
                Terdata: {employees.length} pegawai
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="ui-btn-primary px-3.5 py-2 text-[12px]">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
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
                className="ui-btn-secondary px-3.5 py-2 text-[12px]"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                Unduh Template Excel (.xlsx)
              </a>
              <a
                href="/api/employees/template?format=csv"
                className="ui-btn-secondary px-3.5 py-2 text-[12px]"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                Unduh Template CSV (.csv)
              </a>
            </div>
          </div>

          <form
            onSubmit={handleAddEmployee}
            className="ui-card p-5 space-y-3.5"
          >
            <h2 className="text-[14px] font-semibold text-[#25313D]">
              Tambah / Perbarui Data Pegawai (Khusus Internal Bidang SDM)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="NIP / NIY"
                value={empNip}
                onChange={(e) => setEmpNip(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                required
                placeholder="Nama Lengkap"
                value={empNama}
                onChange={(e) => setEmpNama(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="email"
                placeholder="Email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <select
                value={empUnitId}
                onChange={(e) => setEmpUnitId(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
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
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="number"
                step="0.5"
                placeholder="Masa Kerja (Tahun)"
                value={empTenure}
                onChange={(e) => setEmpTenure(e.target.value)}
                className="ui-input px-3 py-2 text-[13px] tabular-nums"
              />
            </div>
            <div className="flex justify-end pt-2 border-t border-[#E6EEF5]">
              <button
                type="submit"
                className="ui-btn-primary px-4 py-2 text-[12px]"
              >
                Simpan Data Pegawai
              </button>
            </div>
          </form>

          <div className="ui-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] text-left">
                <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                  <tr>
                    <th className="py-2.5 px-3.5">NIP</th>
                    <th className="py-2.5 px-3.5">Nama</th>
                    <th className="py-2.5 px-3.5">Email</th>
                    <th className="py-2.5 px-3.5">Unit</th>
                    <th className="py-2.5 px-3.5">Level Jabatan</th>
                    <th className="py-2.5 px-3.5">Masa Kerja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EEF5]">
                  {employees.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-4 px-3.5 text-center text-[#64748B] text-[12px]"
                      >
                        Belum ada data pegawai yang diinput ke kerangka sampel.
                      </td>
                    </tr>
                  ) : (
                    employees.map((e) => (
                      <tr key={e.id} className="hover:bg-[#F3F8FC] transition-colors">
                        <td className="py-2.5 px-3.5 font-mono text-[12px] text-[#64748B]">{e.nip}</td>
                        <td className="py-2.5 px-3.5 font-medium text-[#25313D]">{e.nama}</td>
                        <td className="py-2.5 px-3.5 text-[12px] text-[#64748B]">
                          {e.email || "-"}
                        </td>
                        <td className="py-2.5 px-3.5 text-[12px] text-[#25313D]">
                          {e.unit_name || "-"}
                        </td>
                        <td className="py-2.5 px-3.5 text-[12px] text-[#64748B]">{e.job_level}</td>
                        <td className="py-2.5 px-3.5 text-[12px] text-[#64748B] tabular-nums">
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
