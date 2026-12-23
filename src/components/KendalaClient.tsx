"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import { Plus } from "lucide-react";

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
  RENDAH: "bg-[#E5EFF6]/70 text-[#64748B] border border-[#DCE6EE]",
  SEDANG: "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]",
  TINGGI: "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]",
  KRITIS: "bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]",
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
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#DCE6EE]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#25313D]">
            Kendala &amp; Risiko
          </h1>
          <p className="text-[13px] text-[#64748B] mt-1">
            Daftar risiko awal program KPI SDM-CUS-002 serta log kendala operasional dan mitigasinya.
          </p>
        </div>

        {canEdit && (
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="ui-btn-primary px-3.5 py-2 text-[12px] self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> Catat Kendala / Risiko
          </button>
        )}
      </div>

      {showAdd && canEdit && (
        <form
          onSubmit={handleAdd}
          className="ui-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5"
        >
          <input
            type="text"
            required
            placeholder="Deskripsi kendala / risiko"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
          />
          <input
            type="text"
            placeholder="Tahap terkait (kode 12-21)"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
          />
          <input
            type="text"
            required
            placeholder="Dampak"
            value={impact}
            onChange={(e) => setImpact(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
          />
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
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
            className="sm:col-span-2 ui-input px-3 py-2 text-[13px]"
          />
          <input
            type="text"
            required
            placeholder="PIC"
            value={pic}
            onChange={(e) => setPic(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="ui-input px-3 py-2 text-[13px] tabular-nums"
          />
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-[#E6EEF5]">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="ui-btn-secondary px-3 py-1.5 text-[12px]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="ui-btn-primary px-4 py-1.5 text-[12px]"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      <div className="ui-card overflow-hidden">
        {loading ? (
          <div className="p-6 text-[13px] text-[#64748B]">Memuat daftar risiko...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                <tr>
                  <th className="py-2.5 px-3.5">Tanggal &amp; Tahap</th>
                  <th className="py-2.5 px-3.5">Deskripsi &amp; Dampak</th>
                  <th className="py-2.5 px-3.5">Tingkat</th>
                  <th className="py-2.5 px-3.5">Mitigasi</th>
                  <th className="py-2.5 px-3.5">PIC &amp; Tenggat</th>
                  <th className="py-2.5 px-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EEF5]">
                {risks.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F3F8FC] transition-colors">
                    <td className="py-3 px-3.5 text-[12px] whitespace-nowrap tabular-nums">
                      <div className="text-[#25313D]">{r.logged_date}</div>
                      <div className="text-[#64748B]">
                        Tahap {r.related_stage_code || "-"}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 min-w-[220px]">
                      <p className="font-medium text-[#25313D]">
                        {r.description}
                      </p>
                      <p className="text-[12px] text-[#64748B] mt-0.5">
                        Dampak: {r.impact}
                      </p>
                    </td>
                    <td className="py-3 px-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                          LEVEL_CLS[r.risk_level]
                        }`}
                      >
                        {r.risk_level}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 text-[12px] text-[#64748B] min-w-[180px] leading-relaxed">
                      {r.mitigation}
                    </td>
                    <td className="py-3 px-3.5 text-[12px] whitespace-nowrap">
                      <div className="font-medium text-[#25313D]">{r.pic}</div>
                      <div className="text-[#64748B] tabular-nums">{r.due_date || "-"}</div>
                    </td>
                    <td className="py-3 px-3.5 text-[12px] whitespace-nowrap">
                      {canEdit ? (
                        <select
                          value={r.status}
                          onChange={(e) =>
                            handleStatusChange(r.id, e.target.value)
                          }
                          className="ui-input px-2.5 py-1 text-[12px] w-auto min-w-[110px]"
                        >
                          <option value="TERBUKA">Terbuka</option>
                          <option value="MITIGASI">Mitigasi</option>
                          <option value="SELESAI">Selesai</option>
                        </select>
                      ) : (
                        <span className="font-medium text-[#25313D]">{r.status}</span>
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
