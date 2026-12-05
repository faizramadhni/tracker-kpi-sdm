"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import { Wallet, Upload, ExternalLink, Save } from "lucide-react";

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
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Wallet className="w-5 h-5 text-emerald-700" />
          Anggaran Program KPI (Jul 2026 – Jun 2027)
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Nominal rencana dan realisasi dibiarkan kosong hingga diisi secara
          resmi oleh Admin (Kepala Bidang SDM).
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {msg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Memuat anggaran...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th className="py-3 px-3">Pos Anggaran</th>
                  <th className="py-3 px-3">Rencana (Rp)</th>
                  <th className="py-3 px-3">Realisasi (Rp)</th>
                  <th className="py-3 px-3">Selisih</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Bukti</th>
                  {isAdmin && <th className="py-3 px-3">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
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
                    <tr key={item.id}>
                      <td className="py-3 px-3 min-w-[200px]">
                        <p className="font-semibold text-slate-900">
                          {item.category}
                        </p>
                        <p className="text-xs text-slate-500">
                          {item.description}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs">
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
                            className="w-32 px-2 py-1 border border-slate-300 rounded"
                          />
                        ) : (
                          formatRp(item.planned_amount)
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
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
                            className="w-32 px-2 py-1 border border-slate-300 rounded"
                          />
                        ) : (
                          formatRp(item.actual_amount)
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs font-medium">
                        {formatRp(diff)}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {isAdmin ? (
                          <select
                            value={ed.status}
                            onChange={(e) =>
                              setEdits({
                                ...edits,
                                [item.id]: { ...ed, status: e.target.value },
                              })
                            }
                            className="px-2 py-1 border border-slate-300 rounded bg-white"
                          >
                            <option value="Belum Diisi">Belum Diisi</option>
                            <option value="Diajukan">Diajukan</option>
                            <option value="Disetujui">Disetujui</option>
                            <option value="Terealisasi">Terealisasi</option>
                          </select>
                        ) : (
                          item.status
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <div className="flex items-center gap-2">
                          {ed.evidence && (
                            <a
                              href={ed.evidence}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                            >
                              Berkas <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {isAdmin && (
                            <label className="p-1.5 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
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
                        <td className="py-3 px-3">
                          <button
                            onClick={() => handleSaveRow(item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-emerald-700 text-white rounded cursor-pointer"
                          >
                            <Save className="w-3 h-3" /> Simpan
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
