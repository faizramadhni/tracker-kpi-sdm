"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
  AlertTriangle,
  Upload,
  Download,
  Send,
  Calendar,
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
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#DCE6EE]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#25313D]">
            Monitoring Survei (Agregat per Unit)
          </h1>
          <p className="text-[13px] text-[#64748B] mt-1">
            Pantau tingkat partisipasi per unit kerja, unit prioritas, dan log aksi dorongan tanpa data pribadi responden.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 text-[12px] bg-[#FFFFFF] border border-[#DCE6EE] px-3 py-1.5 rounded-[9px] text-[#64748B] shrink-0">
          <Calendar className="w-3.5 h-3.5 text-[#64748B]" strokeWidth={1.75} />
          <span>
            Penutupan Survei:{" "}
            <strong className="font-medium text-[#25313D] tabular-nums">
              {settings.survey_close_date || "Belum ditetapkan"}
            </strong>
          </span>
        </div>
      </div>

      {/* Ringkasan & Peringatan Target */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="ui-card p-5">
          <p className="text-[12px] font-medium text-[#64748B]">
            Total Partisipasi Agregat
          </p>
          <p className="text-[26px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-none">
            {totalResponded} / {totalInvited}
          </p>
          <p className="text-[12px] text-[#64748B] mt-2 tabular-nums">
            Response rate total: <strong className="font-medium text-[#25313D]">{totalRate}%</strong>
          </p>
        </div>

        <div className="ui-card p-5">
          <p className="text-[12px] font-medium text-[#64748B]">
            Target Response Rate
          </p>
          <p className="text-[26px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-none">
            {targetRate !== null ? `${targetRate}%` : "Belum Ditetapkan"}
          </p>
          <p className="text-[12px] text-[#64748B] mt-2">
            Diatur oleh Admin pada menu Gerbang &amp; Pengaturan
          </p>
        </div>

        <div
          className={`rounded-[12px] border p-5 ${
            belowTarget
              ? "bg-[#FBF0F0] border-[#EED3D3]"
              : "bg-[#FFFFFF] border-[#DCE6EE]"
          }`}
        >
          <p className="text-[12px] font-medium text-[#64748B]">
            Status Peringatan Target
          </p>
          {belowTarget ? (
            <div className="mt-2 flex items-start gap-2 text-[#C45353]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
              <div className="text-[12px] font-medium leading-relaxed tabular-nums">
                Di bawah target ({totalRate}% &lt; {targetRate}%). Segera lakukan aksi dorongan pada unit prioritas.
              </div>
            </div>
          ) : (
            <p className="text-[14px] font-medium text-[#25313D] mt-2">
              {targetRate === null
                ? "Menunggu penetapan target Admin"
                : "Mencapai target response rate"}
            </p>
          )}
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-[10px] bg-[#EEF6F1] border border-[#D0E6D9] text-[12px] text-[#39835D] font-medium">
          {msg}
        </div>
      )}

      {/* Grafik Batang Response Rate per Unit */}
      <div className="ui-card p-5">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E6EEF5]">
          <h2 className="text-[16px] font-semibold text-[#25313D]">
            Grafik Response Rate per Unit Kerja
          </h2>
          <div className="hidden sm:flex items-center gap-4 text-[11px] text-[#64748B]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#4089B8]" /> ≥ 50%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#B98535]" /> &lt; 50%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#C45353]" /> 0%
            </span>
          </div>
        </div>
        {loading ? (
          <p className="text-[13px] text-[#64748B]">Memuat data unit...</p>
        ) : (
          <div className="space-y-3.5">
            {units.map((u) => {
              const rate =
                u.invited_count > 0
                  ? Math.round((u.responded_count / u.invited_count) * 100)
                  : 0;
              return (
                <div key={u.id} className="space-y-1.5">
                  <div className="flex justify-between text-[12px]">
                    <span className="font-medium text-[#25313D]">{u.name}</span>
                    <span className="text-[#64748B] tabular-nums">
                      {u.responded_count}/{u.invited_count}{" "}
                      <span className="font-medium text-[#25313D]">({rate}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#E5EFF6]/70 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        rate === 0
                          ? "bg-[#C45353]"
                          : rate < 50
                            ? "bg-[#B98535]"
                            : "bg-[#4089B8]"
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
            className="ui-card p-5 space-y-3.5"
          >
            <h2 className="text-[14px] font-semibold text-[#25313D]">
              Update Manual Agregat per Unit
            </h2>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Unit Kerja
              </label>
              <select
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                  Jumlah Undangan
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  placeholder="0"
                  value={invitedCount}
                  onChange={(e) => setInvitedCount(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                  Jumlah Respons
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  placeholder="0"
                  value={respondedCount}
                  onChange={(e) => setRespondedCount(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px] tabular-nums"
                />
              </div>
            </div>
            <button
              type="submit"
              className="ui-btn-primary px-4 py-2 text-[12px]"
            >
              Simpan Data Unit
            </button>
          </form>

          <div className="ui-card p-5 space-y-3.5">
            <h2 className="text-[14px] font-semibold text-[#25313D]">
              Impor Excel / CSV Agregat atau Export SIMAK
            </h2>
            <p className="text-[12px] text-[#64748B] leading-relaxed">
              Pilih <strong className="font-medium text-[#25313D]">Impor Excel / CSV SIMAK</strong> untuk langsung
              mengunggah hasil ekspor survei SIMAK format <code className="px-1 py-0.5 rounded bg-[#F3F8FC] text-[#25313D]">.xlsx</code>,{" "}
              <code className="px-1 py-0.5 rounded bg-[#F3F8FC] text-[#25313D]">.xls</code>, atau{" "}
              <code className="px-1 py-0.5 rounded bg-[#F3F8FC] text-[#25313D]">.csv</code> (nama &amp; email
              otomatis dibuang), atau unggah CSV sederhana:{" "}
              <code className="px-1 py-0.5 rounded bg-[#F3F8FC] text-[#25313D]">unit,jumlah_undangan,jumlah_respons</code>
            </p>
            <div className="flex flex-wrap gap-2">
              <label className="ui-btn-primary px-3.5 py-2 text-[12px]">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                Impor Excel / CSV Export SIMAK
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleSimakUpload}
                  className="hidden"
                />
              </label>
              <label className="ui-btn-secondary px-3.5 py-2 text-[12px]">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                Impor CSV Unit Sederhana
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="pt-3.5 border-t border-[#E6EEF5] space-y-2">
              <p className="text-[12px] font-medium text-[#25313D]">
                Export Daftar Pegawai Belum Mengisi (Khusus Internal SDM)
              </p>
              <p className="text-[11px] text-[#64748B] leading-relaxed">
                Mengunduh daftar nama &amp; NIP pegawai aktif per unit yang belum mengisi berdasarkan impor SIMAK terakhir (tanpa skor/jawaban survei).
              </p>
              <div className="flex flex-wrap gap-2 pt-0.5">
                <a
                  href="/api/employees/non-respondents?round=P1&format=xlsx"
                  className="ui-btn-secondary px-3 py-1.5 text-[12px]"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Export Belum Mengisi (.xlsx)
                </a>
                <a
                  href="/api/employees/non-respondents?round=P1&format=csv"
                  className="ui-btn-secondary px-3 py-1.5 text-[12px]"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Export Belum Mengisi (.csv)
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unit Prioritas & Log Aksi Dorongan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ui-card p-5">
          <h2 className="text-[16px] font-semibold text-[#25313D] pb-3 mb-3 border-b border-[#E6EEF5]">
            Daftar Unit Prioritas (Cakupan Terendah)
          </h2>
          <div className="divide-y divide-[#E6EEF5]">
            {priorityUnits.map((u) => {
              const rate =
                u.invited_count > 0
                  ? Math.round((u.responded_count / u.invited_count) * 100)
                  : 0;
              return (
                <div
                  key={u.id}
                  className="flex items-center justify-between py-2.5 first:pt-1 last:pb-1 text-[12px]"
                >
                  <div>
                    <p className="font-medium text-[#25313D]">{u.name}</p>
                    <p className="text-[#64748B] tabular-nums">
                      {u.responded_count} dari {u.invited_count} pegawai
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums ${
                      u.responded_count === 0
                        ? "bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]"
                        : "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                    }`}
                  >
                    {u.responded_count === 0 ? "0 Responden" : `${rate}%`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="ui-card p-5 space-y-4">
          <h2 className="text-[16px] font-semibold text-[#25313D] pb-3 border-b border-[#E6EEF5]">
            Log Aksi Dorongan (Nudge)
          </h2>

          {canEdit && (
            <form onSubmit={handleAddNudge} className="space-y-2.5 pb-4 border-b border-[#E6EEF5]">
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={nudgeUnitId}
                  onChange={(e) => setNudgeUnitId(e.target.value)}
                  className="ui-input px-2.5 py-1.5 text-[12px]"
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
                  className="ui-input px-2.5 py-1.5 text-[12px] tabular-nums"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Tindakan dorongan (misal: Broadcast WA melalui Kepala Unit)"
                value={nudgeAction}
                onChange={(e) => setNudgeAction(e.target.value)}
                className="ui-input px-2.5 py-1.5 text-[12px]"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="PIC"
                  value={nudgePic}
                  onChange={(e) => setNudgePic(e.target.value)}
                  className="ui-input flex-1 px-2.5 py-1.5 text-[12px]"
                />
                <button
                  type="submit"
                  className="ui-btn-primary px-3.5 py-1.5 text-[12px]"
                >
                  <Send className="w-3.5 h-3.5" strokeWidth={1.75} /> Catat
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {nudgeLogs.length === 0 ? (
              <p className="text-[12px] text-[#64748B]">
                Belum ada aksi dorongan yang dicatat.
              </p>
            ) : (
              nudgeLogs.map((n) => (
                <div
                  key={n.id}
                  className="p-3 rounded-[10px] bg-[#F3F8FC] border border-[#DCE6EE] text-[12px]"
                >
                  <div className="flex justify-between font-medium text-[#25313D]">
                    <span>{n.unit_name || "Semua Unit"}</span>
                    <span className="text-[#64748B] tabular-nums">{n.action_date}</span>
                  </div>
                  <p className="text-[#25313D] mt-1">{n.action_taken}</p>
                  <p className="text-[11px] text-[#64748B] mt-1">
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
