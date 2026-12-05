"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
  ShieldAlert,
  Lock,
  Unlock,
  CheckCircle2,
  Settings,
  Save,
} from "lucide-react";

interface GateRow {
  id: number;
  code: string;
  title: string;
  description: string;
  status: "BELUM" | "TERPENUHI";
  approved_by: string | null;
  approved_at: string | null;
  evidence_url: string | null;
  notes: string | null;
}

interface SettingRow {
  key: string;
  value: string;
  description: string;
}

export default function GerbangClient({ user }: { user: ClientUser }) {
  const [gates, setGates] = useState<GateRow[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingMsg, setSavingMsg] = useState("");
  const [gateEdits, setGateEdits] = useState<
    Record<string, { notes: string; evidence_url: string }>
  >({});

  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/gates");
    if (res.ok) {
      const data = await res.json();
      setGates(data.gates || []);
      const sMap: Record<string, string> = {};
      for (const s of (data.settings || []) as SettingRow[]) {
        sMap[s.key] = s.value;
      }
      setSettings(sMap);
      const edits: Record<string, { notes: string; evidence_url: string }> = {};
      for (const g of (data.gates || []) as GateRow[]) {
        edits[g.code] = {
          notes: g.notes || "",
          evidence_url: g.evidence_url || "",
        };
      }
      setGateEdits(edits);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleToggleGate(gate: GateRow) {
    if (!isAdmin) return;
    setSavingMsg("");
    const nextStatus = gate.status === "TERPENUHI" ? "BELUM" : "TERPENUHI";
    const edit = gateEdits[gate.code] || { notes: "", evidence_url: "" };

    const res = await fetch("/api/gates", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: gate.code,
        status: nextStatus,
        notes: edit.notes,
        evidence_url: edit.evidence_url,
      }),
    });

    if (res.ok) {
      setSavingMsg(
        `Status Gerbang ${gate.code} berhasil diperbarui menjadi ${nextStatus}.`
      );
      loadData();
    } else {
      const err = await res.json();
      setSavingMsg(err.error || "Gagal memperbarui gerbang.");
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingMsg("");
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        updates: {
          kpi_satisfied_definition: settings.kpi_satisfied_definition || "",
          kpi_csi_threshold: settings.kpi_csi_threshold || "",
          min_respondent_threshold: settings.min_respondent_threshold || "5",
          target_response_rate: settings.target_response_rate || "",
          survey_close_date: settings.survey_close_date || "",
        },
      }),
    });
    if (res.ok) {
      setSavingMsg("Pengaturan KPI dan ambang kerahasiaan berhasil disimpan.");
      loadData();
    } else {
      const err = await res.json();
      setSavingMsg(err.error || "Gagal menyimpan pengaturan.");
    }
  }

  if (loading) {
    return (
      <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
        Memuat status Gerbang Keputusan...
      </div>
    );
  }

  const gateMap: Record<string, boolean> = {};
  for (const g of gates) gateMap[g.code] = g.status === "TERPENUHI";

  const moduleLocks = [
    {
      name: "Modul 6: Hasil & Tindak Lanjut Evaluasi",
      req: "Gerbang A, B, dan D",
      unlocked: gateMap["A"] && gateMap["B"] && gateMap["D"],
      lockedMsg: !gateMap["A"]
        ? 'Terkunci: "Definisi belum dikunci" (Gerbang A)'
        : "Terkunci: Menunggu Gerbang B & D terpenuhi",
    },
    {
      name: "Modul 7: Pelaksanaan FGD (Tahap 19)",
      req: "Gerbang C dan D",
      unlocked: gateMap["C"] && gateMap["D"],
      lockedMsg: "Terkunci: Menunggu Protokol Kerahasiaan (C) & Penutupan Survei (D)",
    },
    {
      name: "Intervensi & Quick Wins (Tahap 19)",
      req: "Gerbang C dan D",
      unlocked: gateMap["C"] && gateMap["D"],
      lockedMsg: "Terkunci: Menunggu Gerbang C & D terpenuhi",
    },
    {
      name: "Modul 10: Pelaporan (Bagian Findings & Analysis)",
      req: "Gerbang A, B, dan D",
      unlocked: gateMap["A"] && gateMap["B"] && gateMap["D"],
      lockedMsg: "Bagian Findings/Analysis dikosongkan sampai Gerbang A, B, D selesai",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-emerald-700" />
          Gerbang Keputusan (Decision Gates A–D)
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Pengendali prasyarat sebelum analisis hasil, FGD, intervensi, dan
          laporan akhir dapat dibuka. Persetujuan gerbang hanya dapat dilakukan
          oleh Admin (Kepala Bidang SDM).
        </p>
      </div>

      {savingMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savingMsg}</span>
        </div>
      )}

      {/* Matriks Penguncian Modul */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Status Penguncian Modul Terkait
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {moduleLocks.map((m, idx) => (
            <div
              key={idx}
              className={`p-3.5 rounded-lg border ${
                m.unlocked
                  ? "bg-emerald-50/60 border-emerald-200"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  {m.name}
                </span>
                {m.unlocked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                    <Unlock className="w-3 h-3" /> Terbuka
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                    <Lock className="w-3 h-3" /> Terkunci
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Prasyarat: <span className="font-medium">{m.req}</span>
              </p>
              {!m.unlocked && (
                <p className="text-xs text-amber-800 mt-1 font-medium">
                  {m.lockedMsg}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Daftar Gerbang A-D */}
      <div className="grid grid-cols-1 gap-4">
        {gates.map((g) => {
          const ok = g.status === "TERPENUHI";
          const edit = gateEdits[g.code] || { notes: "", evidence_url: "" };
          return (
            <div
              key={g.code}
              className={`bg-white rounded-xl border p-5 ${
                ok ? "border-emerald-300" : "border-slate-200"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-900 text-white">
                      Gerbang {g.code}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">
                      {g.title}
                    </h3>
                  </div>
                  <p className="text-sm text-slate-600 mt-1">{g.description}</p>
                  {g.approved_by && (
                    <p className="text-xs text-emerald-700 mt-1.5">
                      Disetujui oleh <strong>{g.approved_by}</strong> pada{" "}
                      {new Date(g.approved_at || "").toLocaleString("id-ID")}
                    </p>
                  )}
                </div>

                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 self-start ${
                    ok
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {ok ? "TERPENUHI" : "BELUM TERPENUHI"}
                </span>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Tautan Bukti / Dokumen Persetujuan
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={edit.evidence_url}
                    onChange={(e) =>
                      setGateEdits({
                        ...gateEdits,
                        [g.code]: { ...edit, evidence_url: e.target.value },
                      })
                    }
                    placeholder="https://... atau nomor surat keputusan"
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Catatan Verifikasi
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={edit.notes}
                    onChange={(e) =>
                      setGateEdits({
                        ...gateEdits,
                        [g.code]: { ...edit, notes: e.target.value },
                      })
                    }
                    placeholder="Catatan persetujuan / prasyarat"
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>

              {isAdmin && (
                <div className="mt-3 flex justify-end">
                  <button
                    onClick={() => handleToggleGate(g)}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      ok
                        ? "bg-slate-100 hover:bg-slate-200 text-slate-700"
                        : "bg-emerald-700 hover:bg-emerald-800 text-white"
                    }`}
                  >
                    {ok
                      ? "Batalkan Status Terpenuhi"
                      : `Setujui & Buka Gerbang ${g.code}`}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pengaturan Definisi KPI & Ambang Kerahasiaan */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Settings className="w-5 h-5 text-emerald-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Pengaturan Definisi KPI & Ambang Kerahasiaan
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Definisi Resmi &quot;Puas&quot; (Menunggu Kabid SDM & Ketua Yayasan)
            </label>
            <select
              disabled={!isAdmin}
              value={settings.kpi_satisfied_definition || ""}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  kpi_satisfied_definition: e.target.value,
                })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
            >
              <option value="">-- Belum Ditetapkan --</option>
              <option value="PROPORTION">
                Opsi (a): Proporsi pegawai dengan CSI ≥ ambang tertentu
              </option>
              <option value="AVERAGE_CSI">
                Opsi (b): Rata-rata CSI keseluruhan
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Ambang CSI untuk Opsi (a) (misal: 80)
            </label>
            <input
              type="number"
              disabled={!isAdmin}
              value={settings.kpi_csi_threshold || ""}
              onChange={(e) =>
                setSettings({ ...settings, kpi_csi_threshold: e.target.value })
              }
              placeholder="Kosongkan jika belum ditetapkan"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Ambang Pelaporan Minimum Responden per Unit (n)
            </label>
            <input
              type="number"
              min={1}
              disabled={!isAdmin}
              value={settings.min_respondent_threshold || "5"}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  min_respondent_threshold: e.target.value,
                })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Target Response Rate Survei (%)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              disabled={!isAdmin}
              value={settings.target_response_rate || ""}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  target_response_rate: e.target.value,
                })
              }
              placeholder="Kosong sampai ditetapkan Admin"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
        </div>

        {isAdmin && (
          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Simpan Pengaturan
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
