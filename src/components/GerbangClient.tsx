"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import CsiOptionGuide from "./CsiOptionGuide";
import {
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
          min_response_rate_pct: settings.min_response_rate_pct || "",
          survey_p2_date: settings.survey_p2_date || "",
          definition_approval: settings.definition_approval || "",
          theme_mapping_approval: settings.theme_mapping_approval || "",
          report_version: settings.report_version || "v1.0",
          report_status: settings.report_status || "Draf",
          fgd_data_mode: settings.fgd_data_mode || "SIMULASI",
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
      <div className="ui-card p-6 text-[13px] text-[#737373]">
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
      <div className="pb-5 border-b border-[#E7E7E5]">
        <h1 className="text-[24px] font-semibold tracking-tight text-[#191919]">
          Gerbang Keputusan (Decision Gates A–D)
        </h1>
        <p className="text-[13px] text-[#737373] mt-1">
          Pengendali prasyarat sebelum analisis hasil, FGD, intervensi, dan laporan akhir dapat dibuka. Persetujuan gerbang hanya dapat dilakukan oleh Admin (Kepala Bidang SDM).
        </p>
      </div>

      {savingMsg && (
        <div className="p-3 rounded-[8px] bg-[#EEF6F1] border border-[#D0E6D9] text-[13px] text-[#39835D] flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>{savingMsg}</span>
        </div>
      )}

      {/* Matriks Penguncian Modul */}
      <div className="ui-card p-5">
        <h2 className="text-[16px] font-semibold text-[#191919] pb-3 mb-4 border-b border-[#EEEEEC]">
          Status Penguncian Modul Terkait
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {moduleLocks.map((m, idx) => (
            <div
              key={idx}
              className={`p-4 rounded-[8px] border ${
                m.unlocked
                  ? "bg-[#FFFFFF] border-[#D0E6D9]"
                  : "bg-[#F7F7F5] border-[#E7E7E5]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[#191919]">
                  {m.name}
                </span>
                {m.unlocked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9] shrink-0">
                    <Unlock className="w-3 h-3" strokeWidth={1.75} /> Terbuka
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2] shrink-0">
                    <Lock className="w-3 h-3" strokeWidth={1.75} /> Terkunci
                  </span>
                )}
              </div>
              <p className="text-[12px] text-[#737373] mt-1.5">
                Prasyarat: <span className="font-medium text-[#191919]">{m.req}</span>
              </p>
              {!m.unlocked && (
                <p className="text-[12px] text-[#B98535] mt-1 font-medium">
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
              className="ui-card p-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-[#292929] text-white">
                      Gerbang {g.code}
                    </span>
                    <h3 className="text-[15px] font-semibold text-[#191919]">
                      {g.title}
                    </h3>
                  </div>
                  <p className="text-[13px] text-[#737373] mt-1.5 leading-relaxed">
                    {g.description}
                  </p>
                  {g.approved_by && (
                    <p className="text-[12px] text-[#39835D] mt-2">
                      Disetujui oleh <strong className="font-medium">{g.approved_by}</strong> pada{" "}
                      <span className="tabular-nums">
                        {new Date(g.approved_at || "").toLocaleString("id-ID")}
                      </span>
                    </p>
                  )}
                </div>

                <span
                  className={`px-2.5 py-0.5 rounded-[5px] text-[11px] font-medium shrink-0 self-start ${
                    ok
                      ? "bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]"
                      : "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                  }`}
                >
                  {ok ? "TERPENUHI" : "BELUM TERPENUHI"}
                </span>
              </div>

              <div className="mt-4 pt-4 border-t border-[#EEEEEC] grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[12px] font-medium text-[#737373] mb-1">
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
                    className="ui-input px-3 py-1.5 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#737373] mb-1">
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
                    className="ui-input px-3 py-1.5 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
                  />
                </div>
              </div>

              {isAdmin && (
                <div className="mt-3.5 flex justify-end">
                  <button
                    onClick={() => handleToggleGate(g)}
                    className={`px-4 py-1.5 text-[12px] ${
                      ok ? "ui-btn-secondary" : "ui-btn-primary"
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
        className="ui-card p-5 space-y-4"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-[#EEEEEC]">
          <Settings className="w-4 h-4 text-[#292929]" strokeWidth={1.75} />
          <h2 className="text-[16px] font-semibold text-[#191919]">
            Pengaturan Definisi KPI &amp; Ambang Kerahasiaan
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Definisi Resmi &quot;Puas&quot; (Menunggu Kabid SDM &amp; Ketua Yayasan)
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
              className="ui-input px-3 py-2 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            >
              <option value="">-- Belum Ditetapkan --</option>
              <option value="PROPORTION">
                Proporsi pegawai dengan CSI ≥ ambang tertentu
              </option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Ambang CSI Minimum Puas (misal: 80)
            </label>
            <input
              type="number"
              disabled={!isAdmin}
              value={settings.kpi_csi_threshold || ""}
              onChange={(e) =>
                setSettings({ ...settings, kpi_csi_threshold: e.target.value })
              }
              placeholder="Kosongkan jika belum ditetapkan"
              className="ui-input px-3 py-2 text-[13px] tabular-nums disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Ambang Pelaporan Minimum Responden per Unit (n)
            </label>
            <input
              type="number"
              min={5}
              disabled={!isAdmin}
              value={settings.min_respondent_threshold || "5"}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  min_respondent_threshold: e.target.value,
                })
              }
              className="ui-input px-3 py-2 text-[13px] tabular-nums disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
            {settings.min_respondent_threshold !== undefined &&
              settings.min_respondent_threshold !== "" &&
              Number(settings.min_respondent_threshold) < 5 && (
                <p className="text-[11px] text-[#B94A48] mt-1 font-medium">
                  Peringatan: Pengaturan di bawah 5 ({settings.min_respondent_threshold}) tidak berlaku. Sistem memaksa batas bawah minimum n = 5.
                </p>
              )}
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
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
              className="ui-input px-3 py-2 text-[13px] tabular-nums disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Minimum Response Rate Valid Laporan (%)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              disabled={!isAdmin}
              value={settings.min_response_rate_pct || ""}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  min_response_rate_pct: e.target.value,
                })
              }
              placeholder="Usulan: 70 (kosong = BELUM DITETAPKAN)"
              className="ui-input px-3 py-2 text-[13px] tabular-nums disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Tanggal Target Survei Putaran 2
            </label>
            <input
              type="date"
              disabled={!isAdmin}
              value={settings.survey_p2_date || ""}
              onChange={(e) =>
                setSettings({ ...settings, survey_p2_date: e.target.value })
              }
              className="ui-input px-3 py-2 text-[13px] tabular-nums disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Persetujuan Definisi (Nama, Tanggal)
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={settings.definition_approval || ""}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  definition_approval: e.target.value,
                })
              }
              placeholder="Mis. Kepala Bidang SDM, 15 Des 2026"
              className="ui-input px-3 py-2 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Persetujuan Pemetaan Tema FGD (Nama, Tanggal)
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={settings.theme_mapping_approval || ""}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  theme_mapping_approval: e.target.value,
                })
              }
              placeholder="Mis. Kepala Bidang SDM, 15 Des 2026"
              className="ui-input px-3 py-2 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Versi &amp; Status Laporan Kebijakan HC/OD
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                disabled={!isAdmin}
                value={settings.report_version || "v1.0"}
                onChange={(e) =>
                  setSettings({ ...settings, report_version: e.target.value })
                }
                placeholder="v1.0"
                className="ui-input px-3 py-2 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
              />
              <select
                disabled={!isAdmin}
                value={settings.report_status || "Draf"}
                onChange={(e) =>
                  setSettings({ ...settings, report_status: e.target.value })
                }
                className="ui-input px-3 py-2 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
              >
                <option value="Draf">Draf</option>
                <option value="Ditinjau">Ditinjau</option>
                <option value="Final">Final (diblokir jika ada simulasi)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#191919] mb-1">
              Mode Data FGD
            </label>
            <select
              disabled={!isAdmin}
              value={settings.fgd_data_mode || "SIMULASI"}
              onChange={(e) =>
                setSettings({ ...settings, fgd_data_mode: e.target.value })
              }
              className="ui-input px-3 py-2 text-[13px] disabled:bg-[#F7F7F5] disabled:text-[#737373]"
            >
              <option value="SIMULASI">SIMULASI (Watermark aktif)</option>
              <option value="REAL">NYATA (Mengikuti flag per sesi)</option>
            </select>
          </div>
        </div>

        {isAdmin && (
          <div className="flex justify-end pt-2 border-t border-[#EEEEEC]">
            <button
              type="submit"
              className="ui-btn-primary px-4 py-2 text-[12px]"
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
              Simpan Pengaturan
            </button>
          </div>
        )}
      </form>
      <CsiOptionGuide defaultOpen />
    </div>
  );
}
