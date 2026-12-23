"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import { Upload, ExternalLink, Save } from "lucide-react";

interface BudgetRow {
  id: number;
  category: string;
  description: string;
  planned_amount: number | null;
  actual_amount: number | null;
  status: string;
  evidence_path: string | null;
}

function formatRp(val: number | null) {
  if (val === null || val === undefined) return "Belum diisi";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val);
}

export default function AnggaranClient({ user }: { user: ClientUser }) {
  const [items, setItems] = useState<BudgetRow[]>([]);
  const [edits, setEdits] = useState<
    Record<
      number,
      { planned: string; actual: string; status: string; evidence: string }
    >
  >({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/budget");
    if (res.ok) {
      const d = await res.json();
      const rows = (d.items || []) as BudgetRow[];
      setItems(rows);
      const eMap: Record<
        number,
        { planned: string; actual: string; status: string; evidence: string }
      > = {};
      for (const r of rows) {
        eMap[r.id] = {
          planned: r.planned_amount !== null ? String(r.planned_amount) : "",
          actual: r.actual_amount !== null ? String(r.actual_amount) : "",
          status: r.status,
          evidence: r.evidence_path || "",
        };
      }
      setEdits(eMap);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleSaveRow(id: number) {
    if (!isAdmin) return;
    setMsg("");
    const ed = edits[id];
    const res = await fetch("/api/budget", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        planned_amount: ed.planned,
        actual_amount: ed.actual,
        status: ed.status,
        evidence_path: ed.evidence,
      }),
    });
    if (res.ok) {
      setMsg("Pos anggaran berhasil diperbarui.");
      loadData();
    }
  }

  async function handleUpload(
    id: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    if (res.ok) {
      const d = await res.json();
      setEdits((prev) => ({
        ...prev,
        [id]: { ...prev[id], evidence: d.filePath },
      }));
    }
  }

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-[#DCE6EE]">
        <h1 className="text-[24px] font-semibold tracking-tight text-[#25313D]">
          Anggaran Program KPI (Jul 2026 – Jun 2027)
        </h1>
        <p className="text-[13px] text-[#64748B] mt-1">
          Nominal rencana dan realisasi dibiarkan kosong hingga diisi secara resmi oleh Admin (Kepala Bidang SDM).
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-[10px] bg-[#EEF6F1] border border-[#D0E6D9] text-[12px] text-[#39835D] font-medium">
          {msg}
        </div>
      )}

      <div className="ui-card overflow-hidden">
        {loading ? (
          <div className="p-6 text-[13px] text-[#64748B]">Memuat anggaran...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                <tr>
                  <th className="py-2.5 px-3.5">Pos Anggaran</th>
                  <th className="py-2.5 px-3.5">Rencana (Rp)</th>
                  <th className="py-2.5 px-3.5">Realisasi (Rp)</th>
                  <th className="py-2.5 px-3.5">Selisih</th>
                  <th className="py-2.5 px-3.5">Status</th>
                  <th className="py-2.5 px-3.5">Bukti</th>
                  {isAdmin && <th className="py-2.5 px-3.5">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EEF5]">
                {items.map((item) => {
                  const ed = edits[item.id] || {
                    planned: "",
                    actual: "",
                    status: item.status,
                    evidence: "",
                  };
                  const diff =
                    item.planned_amount !== null && item.actual_amount !== null
                      ? item.planned_amount - item.actual_amount
                      : null;
                  return (
                    <tr key={item.id} className="hover:bg-[#F3F8FC] transition-colors">
                      <td className="py-3 px-3.5 min-w-[200px]">
                        <p className="font-medium text-[#25313D]">
                          {item.category}
                        </p>
                        <p className="text-[12px] text-[#64748B] mt-0.5">
                          {item.description}
                        </p>
                      </td>
                      <td className="py-3 px-3.5 text-[12px] tabular-nums">
                        {isAdmin ? (
                          <input
                            type="number"
                            placeholder="Kosong"
                            value={ed.planned}
                            onChange={(e) =>
                              setEdits({
                                ...edits,
                                [item.id]: { ...ed, planned: e.target.value },
                              })
                            }
                            className="ui-input w-32 px-2.5 py-1 text-[12px] tabular-nums"
                          />
                        ) : (
                          formatRp(item.planned_amount)
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-[12px] tabular-nums">
                        {isAdmin ? (
                          <input
                            type="number"
                            placeholder="Kosong"
                            value={ed.actual}
                            onChange={(e) =>
                              setEdits({
                                ...edits,
                                [item.id]: { ...ed, actual: e.target.value },
                              })
                            }
                            className="ui-input w-32 px-2.5 py-1 text-[12px] tabular-nums"
                          />
                        ) : (
                          formatRp(item.actual_amount)
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-[12px] font-medium text-[#25313D] tabular-nums whitespace-nowrap">
                        {formatRp(diff)}
                      </td>
                      <td className="py-3 px-3.5 text-[12px]">
                        {isAdmin ? (
                          <select
                            value={ed.status}
                            onChange={(e) =>
                              setEdits({
                                ...edits,
                                [item.id]: { ...ed, status: e.target.value },
                              })
                            }
                            className="ui-input px-2.5 py-1 text-[12px] w-auto min-w-[125px]"
                          >
                            <option value="Belum Diisi">Belum Diisi</option>
                            <option value="Diajukan">Diajukan</option>
                            <option value="Disetujui">Disetujui</option>
                            <option value="Terealisasi">Terealisasi</option>
                          </select>
                        ) : (
                          <span className="text-[#25313D]">{item.status}</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-[12px]">
                        <div className="flex items-center gap-2">
                          {ed.evidence && (
                            <a
                              href={ed.evidence}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#25313D] font-medium hover:underline"
                            >
                              Berkas <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {isAdmin && (
                            <label className="ui-btn-secondary p-1.5" title="Unggah Bukti">
                              <Upload className="w-3.5 h-3.5 text-[#25313D]" strokeWidth={1.75} />
                              <input
                                type="file"
                                onChange={(e) => handleUpload(item.id, e)}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-3.5">
                          <button
                            onClick={() => handleSaveRow(item.id)}
                            className="ui-btn-primary px-2.5 py-1 text-[12px]"
                          >
                            <Save className="w-3 h-3" strokeWidth={1.75} /> Simpan
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
