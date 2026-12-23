"use client";

import { useState } from "react";
import { ShieldAlert, Lock } from "lucide-react";

interface AuditRow {
  id: number;
  round: string;
  unit_id: number | null;
  unit_name: string | null;
  job_level: string | null;
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
}

export default function AuditDataClient() {
  const [reason, setReason] = useState("");
  const [round, setRound] = useState("ALL");
  const [jobLevel, setJobLevel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [auditLabel, setAuditLabel] = useState("");
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [reconcileData, setReconcileData] = useState<Record<string, unknown> | null>(null);
  const [reconcileErr, setReconcileErr] = useState("");

  async function handleLoadReconcile() {
    setReconcileErr("");
    try {
      const res = await fetch("/api/audit-data/reconcile-t3");
      const d = await res.json();
      if (!res.ok) {
        setReconcileErr(d.error || "Gagal memuat rekonsiliasi T3.");
      } else {
        setReconcileData(d);
      }
    } catch {
      setReconcileErr("Gagal terhubung ke server.");
    }
  }

  async function handleOpenAudit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (reason.trim().length < 5) {
      setError("Alasan pembukaan audit data wajib diisi (minimal 5 karakter).");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/audit-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: reason.trim(),
          round,
          job_level: jobLevel.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal membuka Audit Data.");
        setRows(null);
      } else {
        setAuditLabel(data.auditLabel);
        setRows(data.rows || []);
      }
    } catch {
      setError("Terjadi kesalahan jaringan saat membuka Audit Data.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="space-y-6 select-none"
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
    >
      <div className="ui-card p-5 border-l-4 border-l-[#9B2C2C]">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#9B2C2C] mt-0.5 shrink-0" />
          <div>
            <h1 className="text-[18px] font-semibold text-[#25313D]">
              Layar Audit Data Internal (Data Penuh Termasuk N &lt; 5)
            </h1>
            <p className="text-[12px] text-[#64748B] mt-1">
              Khusus <strong>SUPER_ADMIN</strong> dan <strong>ADMIN</strong>. Data penuh tidak dikirim ke browser sebelum Anda mengisi alasan yang tercatat di Audit Log. Ekspor dan penyalinan dinonaktifkan.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleOpenAudit} className="ui-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-[12px] font-medium text-[#25313D] mb-1">
              Alasan Pembukaan Audit Data (Wajib, min. 5 karakter)
            </label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Mis. Verifikasi kelengkapan impor data Putaran 1 oleh Kabid SDM"
              className="ui-input px-3 py-2 text-[13px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[12px] font-medium text-[#25313D] mb-1">
                Putaran
              </label>
              <select
                value={round}
                onChange={(e) => setRound(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              >
                <option value="ALL">Semua</option>
                <option value="P1">Putaran 1</option>
                <option value="P2">Putaran 2</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#25313D] mb-1">
                Filter Level
              </label>
              <input
                type="text"
                value={jobLevel}
                onChange={(e) => setJobLevel(e.target.value)}
                placeholder="Opsional"
                className="ui-input px-3 py-2 text-[13px]"
              />
            </div>
          </div>
        </div>

        {error && (
          <p className="text-[12px] text-[#9B2C2C] font-medium">{error}</p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="ui-btn-primary px-4 py-2 text-[12px]"
          >
            <Lock className="w-3.5 h-3.5" />
            {loading ? "Membuka & Mencatat Audit..." : "Buka Audit Data & Catat ke Log"}
          </button>
        </div>
      </form>

      {rows !== null && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-3 bg-[#FEF2F2] border-b border-[#EED3D3] text-[12px] font-semibold text-[#9B2C2C]">
            {auditLabel} ({rows.length} baris)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                <tr>
                  <th className="py-2.5 px-3.5">Putaran</th>
                  <th className="py-2.5 px-3.5">Unit Kerja</th>
                  <th className="py-2.5 px-3.5">Level Jabatan</th>
                  <th className="py-2.5 px-3.5">Dimensi</th>
                  <th className="py-2.5 px-3.5 text-right">N</th>
                  <th className="py-2.5 px-3.5 text-right">Rata-rata CSI</th>
                  <th className="py-2.5 px-3.5 text-right">% Puas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EEF5]">
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className={
                      r.respondent_count < 5 ? "bg-[#FAF4E8]" : "hover:bg-[#F3F8FC]"
                    }
                  >
                    <td className="py-2.5 px-3.5">{r.round}</td>
                    <td className="py-2.5 px-3.5">{r.unit_name || "Yayasan"}</td>
                    <td className="py-2.5 px-3.5">{r.job_level || "-"}</td>
                    <td className="py-2.5 px-3.5">{r.dimension}</td>
                    <td className="py-2.5 px-3.5 text-right tabular-nums font-semibold">
                      {r.respondent_count}
                    </td>
                    <td className="py-2.5 px-3.5 text-right tabular-nums">
                      {r.avg_csi !== null ? `${r.avg_csi}%` : "-"}
                    </td>
                    <td className="py-2.5 px-3.5 text-right tabular-nums">
                      {r.satisfied_pct !== null ? `${r.satisfied_pct}%` : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="ui-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[#25313D]">
              Rekonsiliasi Baca-Saja (T3): Agregat vs Pegawai Terisi
            </h2>
            <p className="text-[12px] text-[#64748B]">
              Membandingkan jumlah responden baris &quot;Keseluruhan&quot; dengan jumlah pegawai aktif berstatus survey_p1_filled = 1 (tanpa nama/email).
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadReconcile}
            className="ui-btn-secondary px-3 py-1.5 text-[12px]"
          >
            Muat Rekonsiliasi T3
          </button>
        </div>
        {reconcileErr && (
          <p className="text-[12px] text-[#9B2C2C]">{reconcileErr}</p>
        )}
        {reconcileData && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px] bg-[#F3F8FC] p-3.5 rounded border border-[#E5E5E0]">
            <div>
              <span className="text-[#64748B] block">Agregat &quot;Keseluruhan&quot;</span>
              <strong className="text-[15px] text-[#25313D] tabular-nums">
                {String(reconcileData.aggregateOverallN ?? "belum tersedia")}
              </strong>
            </div>
            <div>
              <span className="text-[#64748B] block">Pegawai survey_p1_filled = 1</span>
              <strong className="text-[15px] text-[#25313D] tabular-nums">
                {String(reconcileData.employeesP1FilledCount ?? "belum tersedia")}
              </strong>
            </div>
            <div>
              <span className="text-[#64748B] block">Selisih</span>
              <strong className="text-[15px] text-[#25313D] tabular-nums">
                {String(reconcileData.difference ?? 0)}
              </strong>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
