"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import { AlertTriangle, Plus } from "lucide-react";

interface RiskRow {
  id: number;
  logged_date: string;
  description: string;
  related_stage_code: string | null;
  impact: string;
  risk_level: "RENDAH" | "SEDANG" | "TINGGI" | "KRITIS";
  mitigation: string;
  pic: string;
  status: "TERBUKA" | "MITIGASI" | "SELESAI";
  due_date: string | null;
}

const LEVEL_CLS: Record<string, string> = {
  RENDAH: "bg-slate-100 text-slate-700",
  SEDANG: "bg-amber-100 text-amber-800",
  TINGGI: "bg-orange-100 text-orange-800",
  KRITIS: "bg-rose-100 text-rose-800",
};

export default function KendalaClient({ user }: { user: ClientUser }) {
  const [risks, setRisks] = useState<RiskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  const [desc, setDesc] = useState("");
  const [stage, setStage] = useState("17");
  const [impact, setImpact] = useState("");
  const [level, setLevel] = useState("SEDANG");
  const [mitigation, setMitigation] = useState("");
  const [pic, setPic] = useState("Staf SDM");
  const [dueDate, setDueDate] = useState("2026-12-15");

  const canEdit = user.role !== "PIMPINAN" && user.role !== "VISITOR";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/risks");
    if (res.ok) {
      const d = await res.json();
      setRisks(d.risks || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/risks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: desc,
        related_stage_code: stage,
        impact,
        risk_level: level,
        mitigation,
        pic,
        due_date: dueDate,
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      setDesc("");
      setImpact("");
      setMitigation("");
      loadData();
    }
  }

  async function handleStatusChange(id: number, status: string) {
    await fetch("/api/risks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-emerald-700" />
            Kendala & Risiko
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Daftar risiko awal program KPI SDM-CUS-002 serta log kendala
            operasional dan mitigasinya.
          </p>
        </div>

        {canEdit && (
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" /> Catat Kendala / Risiko
          </button>
        )}
      </div>

      {showAdd && canEdit && (
        <form
          onSubmit={handleAdd}
          className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          <input
            type="text"
            required
            placeholder="Deskripsi kendala / risiko"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            placeholder="Tahap terkait (kode 12-21)"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            required
            placeholder="Dampak"
            value={impact}
            onChange={(e) => setImpact(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="RENDAH">Tingkat: RENDAH</option>
            <option value="SEDANG">Tingkat: SEDANG</option>
            <option value="TINGGI">Tingkat: TINGGI</option>
            <option value="KRITIS">Tingkat: KRITIS</option>
          </select>
          <input
            type="text"
            required
            placeholder="Rencana mitigasi"
            value={mitigation}
            onChange={(e) => setMitigation(e.target.value)}
            className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            required
            placeholder="PIC"
            value={pic}
            onChange={(e) => setPic(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Memuat daftar risiko...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th className="py-3 px-3">Tanggal & Tahap</th>
                  <th className="py-3 px-3">Deskripsi & Dampak</th>
                  <th className="py-3 px-3">Tingkat</th>
                  <th className="py-3 px-3">Mitigasi</th>
                  <th className="py-3 px-3">PIC & Tenggat</th>
                  <th className="py-3 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {risks.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      <div>{r.logged_date}</div>
                      <div className="text-slate-500">
                        Tahap {r.related_stage_code || "-"}
                      </div>
                    </td>
                    <td className="py-3 px-3 min-w-[220px]">
                      <p className="font-semibold text-slate-900">
                        {r.description}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Dampak: {r.impact}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          LEVEL_CLS[r.risk_level]
                        }`}
                      >
                        {r.risk_level}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-700 min-w-[180px]">
                      {r.mitigation}
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      <div className="font-medium">{r.pic}</div>
                      <div className="text-slate-500">{r.due_date || "-"}</div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {canEdit ? (
                        <select
                          value={r.status}
                          onChange={(e) =>
                            handleStatusChange(r.id, e.target.value)
                          }
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="TERBUKA">Terbuka</option>
                          <option value="MITIGASI">Mitigasi</option>
                          <option value="SELESAI">Selesai</option>
                        </select>
                      ) : (
                        <span className="font-semibold">{r.status}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
