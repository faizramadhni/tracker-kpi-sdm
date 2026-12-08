"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
  BarChart3,
  AlertTriangle,
  Upload,
  Download,
  Send,
  Calendar,
  Plus,
} from "lucide-react";

interface UnitMon {
  id: number;
  name: string;
  active_employees: number;
  invited_count: number;
  responded_count: number;
  recorded_at: string | null;
}

interface NudgeRow {
  id: number;
  unit_name: string | null;
  action_date: string;
  action_taken: string;
  pic: string;
}

export default function MonitoringClient({ user }: { user: ClientUser }) {
  const [units, setUnits] = useState<UnitMon[]>([]);
  const [nudgeLogs, setNudgeLogs] = useState<NudgeRow[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  // Form input manual
  const [unitId, setUnitId] = useState("");
  const [invitedCount, setInvitedCount] = useState("");
  const [respondedCount, setRespondedCount] = useState("");

  // Form aksi dorongan
  const [nudgeUnitId, setNudgeUnitId] = useState("");
  const [nudgeDate, setNudgeDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [nudgeAction, setNudgeAction] = useState("");
  const [nudgePic, setNudgePic] = useState(user.name);

  const canEdit = user.role !== "PIMPINAN" && user.role !== "VISITOR";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/monitoring");
    if (res.ok) {
      const data = await res.json();
      setUnits(data.units || []);
      setNudgeLogs(data.nudgeLogs || []);
      setSettings(data.settings || {});
      if (data.units?.length && !unitId) {
        setUnitId(String(data.units[0].id));
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/monitoring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        unit_id: Number(unitId),
        invited_count: Number(invitedCount),
        responded_count: Number(respondedCount),
      }),
    });
    if (res.ok) {
      setMsg("Data monitoring unit berhasil diperbarui.");
      setInvitedCount("");
      setRespondedCount("");
      loadData();
    }
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const rows: Array<{
      unit_name: string;
      invited_count: number;
      responded_count: number;
    }> = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(",").map((c) => c.trim());
      if (cols.length < 3) continue;
      if (i === 0 && isNaN(Number(cols[1]))) continue; // skip header
      rows.push({
        unit_name: cols[0],
        invited_count: Number(cols[1]),
        responded_count: Number(cols[2]),
      });
    }
    if (rows.length === 0) {
      setMsg("Format CSV tidak valid. Gunakan kolom: unit,undangan,respons");
      return;
    }
    const res = await fetch("/api/monitoring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
    });
    const data = await res.json();
    if (res.ok) {
      setMsg(`Berhasil mengimpor ${data.inserted} unit dari CSV.`);
      loadData();
    } else {
      setMsg(data.error || "Gagal mengimpor CSV.");
    }
  }

  async function handleSimakUpload(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg("");
    const formData = new FormData();
    formData.append("file", file);
    formData.append("round", "P1");

    const res = await fetch("/api/simak-import", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (res.ok) {
      setMsg(
        `Berhasil mengimpor data SIMAK (${file.name}): ${data.totalRespondents} responden dari ${data.totalUnits} unit kerja (rata-rata CSI ${data.avgCsiOverall}%). Nama & email responden tidak disimpan.`
      );
      loadData();
    } else {
      setMsg(data.error || "Gagal mengimpor berkas SIMAK.");
    }
    e.target.value = "";
  }

  async function handleAddNudge(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/monitoring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "nudge",
        unit_id: nudgeUnitId ? Number(nudgeUnitId) : null,
        action_date: nudgeDate,
        action_taken: nudgeAction,
        pic: nudgePic,
      }),
    });
    if (res.ok) {
      setNudgeAction("");
      setMsg("Log aksi dorongan berhasil dicatat.");
      loadData();
    }
  }

  const totalInvited = units.reduce((acc, u) => acc + u.invited_count, 0);
  const totalResponded = units.reduce((acc, u) => acc + u.responded_count, 0);
  const totalRate =
    totalInvited > 0
      ? Number(((totalResponded / totalInvited) * 100).toFixed(1))
      : 0;

  const targetRateStr = settings.target_response_rate || "";
  const targetRate = targetRateStr ? Number(targetRateStr) : null;
  const belowTarget = targetRate !== null && totalRate < targetRate;

  const priorityUnits = [...units].sort((a, b) => {
    const rA = a.invited_count > 0 ? a.responded_count / a.invited_count : 0;
    const rB = b.invited_count > 0 ? b.responded_count / b.invited_count : 0;
    return rA - rB;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-emerald-700" />
            Monitoring Survei (Agregat per Unit)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Pantau tingkat partisipasi per unit kerja, unit prioritas, dan log
            aksi dorongan tanpa data pribadi responden.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs bg-white border border-slate-200 px-3 py-2 rounded-lg">
          <Calendar className="w-4 h-4 text-emerald-700" />
          <span>
            Penutupan Survei:{" "}
            <strong>{settings.survey_close_date || "2026-12-09"}</strong>
          </span>
        </div>
      </div>

      {/* Ringkasan & Peringatan Target */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Total Partisipasi Agregat</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {totalResponded} / {totalInvited}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Response rate total: <strong>{totalRate}%</strong>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Target Response Rate</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {targetRate !== null ? `${targetRate}%` : "Belum Ditetapkan"}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Diatur oleh Admin pada menu Gerbang & Pengaturan
          </p>
        </div>

        <div
          className={`rounded-xl border p-4 ${
            belowTarget
              ? "bg-rose-50 border-rose-200"
              : "bg-white border-slate-200"
          }`}
        >
          <p className="text-xs text-slate-500">Status Peringatan Target</p>
          {belowTarget ? (
            <div className="mt-1 flex items-start gap-2 text-rose-800">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="text-xs font-semibold">
                Di bawah target ({totalRate}% &lt; {targetRate}%). Segera
                lakukan aksi dorongan pada unit prioritas!
              </div>
            </div>
          ) : (
            <p className="text-sm font-medium text-slate-700 mt-2">
              {targetRate === null
                ? "Menunggu penetapan target Admin"
                : "Mencapai target response rate"}
            </p>
          )}
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {msg}
        </div>
      )}

      {/* Grafik Batang Response Rate per Unit */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-4">
          Grafik Response Rate per Unit Kerja
        </h2>
        {loading ? (
          <p className="text-sm text-slate-500">Memuat data unit...</p>
        ) : (
          <div className="space-y-3">
            {units.map((u) => {
              const rate =
                u.invited_count > 0
                  ? Math.round((u.responded_count / u.invited_count) * 100)
                  : 0;
              return (
                <div key={u.id} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-800">{u.name}</span>
                    <span className="text-slate-600">
                      {u.responded_count}/{u.invited_count} ({rate}%)
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        rate === 0
                          ? "bg-rose-400"
                          : rate < 50
                            ? "bg-amber-500"
                            : "bg-emerald-600"
                      }`}
                      style={{ width: `${Math.min(100, rate)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Input Manual & CSV (Khusus SDM) */}
      {canEdit && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleManualSubmit}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Update Manual Agregat per Unit
            </h2>
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                required
                placeholder="Jumlah undangan"
                value={invitedCount}
                onChange={(e) => setInvitedCount(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                required
                placeholder="Jumlah respons"
                value={respondedCount}
                onChange={(e) => setRespondedCount(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
            >
              Simpan Data Unit
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Impor Excel / CSV Agregat atau Export SIMAK
            </h2>
            <p className="text-xs text-slate-600">
              Pilih <strong>Impor Excel / CSV SIMAK</strong> untuk langsung
              mengunggah hasil ekspor survei SIMAK format <code>.xlsx</code>,{" "}
              <code>.xls</code>, atau <code>.csv</code> (nama &amp; email
              otomatis dibuang), atau unggah CSV sederhana:{" "}
              <code>unit,jumlah_undangan,jumlah_respons</code>
            </p>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer">
                <Upload className="w-4 h-4" />
                Impor Excel / CSV Export SIMAK
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleSimakUpload}
                  className="hidden"
                />
              </label>
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer">
                <Upload className="w-4 h-4" />
                Impor CSV Unit Sederhana
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-2">
              <p className="text-xs font-semibold text-slate-800">
                Export Daftar Pegawai Belum Mengisi (Khusus Internal SDM)
              </p>
              <p className="text-[11px] text-slate-500">
                Mengunduh daftar nama &amp; NIP pegawai aktif per unit yang
                belum mengisi berdasarkan impor SIMAK terakhir (tanpa skor/jawaban
                survei).
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href="/api/employees/non-respondents?round=P1&format=xlsx"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg"
                >
                  <Download className="w-4 h-4" />
                  Export Belum Mengisi (.xlsx)
                </a>
                <a
                  href="/api/employees/non-respondents?round=P1&format=csv"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
                >
                  <Download className="w-4 h-4" />
                  Export Belum Mengisi (.csv)
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unit Prioritas & Log Aksi Dorongan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Daftar Unit Prioritas (Cakupan Terendah)
          </h2>
          <div className="space-y-2">
            {priorityUnits.map((u) => {
              const rate =
                u.invited_count > 0
                  ? Math.round((u.responded_count / u.invited_count) * 100)
                  : 0;
              return (
                <div
                  key={u.id}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{u.name}</p>
                    <p className="text-slate-500">
                      {u.responded_count} dari {u.invited_count} pegawai
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${
                      u.responded_count === 0
                        ? "bg-rose-100 text-rose-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {u.responded_count === 0 ? "0 Responden" : `${rate}%`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Log Aksi Dorongan (Nudge)
          </h2>

          {canEdit && (
            <form onSubmit={handleAddNudge} className="space-y-2 pb-3 border-b border-slate-100">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={nudgeUnitId}
                  onChange={(e) => setNudgeUnitId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Semua Unit</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={nudgeDate}
                  onChange={(e) => setNudgeDate(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Tindakan dorongan (misal: Broadcast WA melalui Kepala Unit)"
                value={nudgeAction}
                onChange={(e) => setNudgeAction(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="PIC"
                  value={nudgePic}
                  onChange={(e) => setNudgePic(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                >
                  <Send className="w-3 h-3" /> Catat
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {nudgeLogs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada aksi dorongan yang dicatat.
              </p>
            ) : (
              nudgeLogs.map((n) => (
                <div
                  key={n.id}
                  className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                >
                  <div className="flex justify-between font-semibold text-slate-800">
                    <span>{n.unit_name || "Semua Unit"}</span>
                    <span className="text-slate-500">{n.action_date}</span>
                  </div>
                  <p className="text-slate-700 mt-1">{n.action_taken}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    PIC: {n.pic}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
