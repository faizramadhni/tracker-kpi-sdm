"use client";

import { previewD2PanelSession } from "@/lib/fgd-d2-panel";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  History,
  ShieldCheck,
  Save,
  RotateCcw,
} from "lucide-react";

const ASPECT_OPTIONS = [
  { code: "O", label: "O — Organisasi" },
  { code: "P", label: "P — Pekerjaan" },
  { code: "K", label: "K — Pengembangan Diri & Karir" },
  { code: "L", label: "L — Lingkungan Kerja" },
  { code: "B", label: "B — Benefit & Kompensasi" },
  { code: "N", label: "N — Komitmen & Nilai" },
  { code: "X", label: "X — Di luar 6 aspek" },
] as const;

interface D1CardRow {
  cardNo: number;
  color: "HIJAU" | "KUNING" | "BIRU";
  text: string;
  themeId: string;
}

interface D2ThemeRow {
  id: string;
  name: string;
  aspect: string;
  stickers: string;
  record: "RECORDED_VALUE" | "RECORDED_ZERO" | "NOT_RECORDED" | "UNKNOWN";
  manualCritical: boolean;
}

interface DeepDiveNoteForm {
  themeId: string;
  situasi: string;
  dampak: string;
  dugaanPenyebab: string;
  usulan: string;
  kategoriTindakLanjut: "A" | "B" | "C" | "D" | "";
  pendapatBerbeda: string;
}

interface D2VersionData {
  id: number;
  sessionId: number;
  panelVersion: number;
  simulation: boolean;
  participants: number;
  authoritativeParticipants?: number;
  countsCheckedTwice: boolean;
  d1Cards: Array<{
    cardNo: number;
    color: "HIJAU" | "KUNING" | "BIRU";
    text: string;
    themeId?: string | null;
  }>;
  panelThemes: Array<{
    id: string;
    name?: string | null;
    aspect?: string | null;
    stickers?: number | null;
    record?: string | null;
    manualCritical?: boolean | null;
  }>;
  runoffs: Array<Record<string, number>>;
  finalVotes: Record<string, number> | null;
  notes: {
    deepDiveNotes?: Record<string, DeepDiveNoteForm>;
    situasi?: string;
    dampak?: string;
    dugaanPenyebab?: string;
    usulan?: string;
    kategoriTindakLanjut?: string;
    keberatan?: string;
    alasanPilihanAkhir?: string;
    konfirmasiRumusanPeserta?: boolean;
    catatanFasilitator?: string;
    catatanKeluarRuang?: string;
  };
  orderStatus: string;
  canConfirmOrder: boolean;
  top3: string[];
  finalStatus: string;
  finalLeaders: string[];
  stickers: Record<string, number | null>;
  criticalIds: string[];
  issues: Array<{ stage: string; code: string; message: string }>;
  reviewStatus: string;
  ratificationStatus: string;
  isActiveVersion: boolean;
  revisionReason: string | null;
  createdByName: string | null;
  confirmedByName: string | null;
  ratifiedByName: string | null;
  createdAt: string;
}

interface Props {
  sessionId: number;
  sessionLabel?: string;
  defaultParticipants?: number;
  canEdit: boolean;
  onNotify?: (msg: string) => void;
  onDirtyChange?: (unsaved: boolean) => void;
}

function emptyDeepDive(themeId: string): DeepDiveNoteForm {
  return {
    themeId,
    situasi: "",
    dampak: "",
    dugaanPenyebab: "",
    usulan: "",
    kategoriTindakLanjut: "",
    pendapatBerbeda: "",
  };
}

function nextStableThemeId(existing: D2ThemeRow[], usedBefore: string[]): string {
  const used = new Set(existing.map((t) => t.id.trim().toUpperCase()));
  for (const id of usedBefore) used.add(id.trim().toUpperCase());
  let num = 1;
  while (used.has(`T${String(num).padStart(2, "0")}`)) {
    num++;
  }
  return `T${String(num).padStart(2, "0")}`;
}

export default function FgdD2PanelCard({
  sessionId,
  sessionLabel,
  defaultParticipants = 0,
  canEdit,
  onNotify,
  onDirtyChange,
}: Props) {
  const reqTokenRef = useRef(0);
  const retiredIds = useRef<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loadedSession, setLoadedSession] = useState<number | null>(null);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const [active, setActive] = useState<D2VersionData | null>(null);
  const [official, setOfficial] = useState<D2VersionData | null>(null);
  const [versions, setVersions] = useState<D2VersionData[]>([]);
  const [authoritativeParticipants, setAuthoritativeParticipants] = useState<number>(defaultParticipants);
  const [emptyMessage, setEmptyMessage] = useState<string | null>("Prioritas peserta belum tercatat");
  const [serverPerms, setServerPerms] = useState({
    canEdit: false,
    canConfirmOrder: false,
    canRequestRevision: false,
    canRatify: false,
    canViewUnredactedQuotes: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Form states (always reset cleanly on session change)
  const [participants, setParticipants] = useState(defaultParticipants);
  const [countsCheckedTwice, setCountsCheckedTwice] = useState(false);
  const [d1Cards, setD1Cards] = useState<D1CardRow[]>([]);
  const [panelThemes, setPanelThemes] = useState<D2ThemeRow[]>([]);
  const [runoffRounds, setRunoffRounds] = useState<Array<Record<string, string>>>([]);
  const [finalVotesForm, setFinalVotesForm] = useState<Record<string, string>>({});
  const [deepDiveNotes, setDeepDiveNotes] = useState<Record<string, DeepDiveNoteForm>>({});
  const [revisionReason, setRevisionReason] = useState("");
  const [requestRevisionText, setRequestRevisionText] = useState("");
  const [sessionNotes, setSessionNotes] = useState({
    alasanPilihanAkhir: "",
    konfirmasiRumusanPeserta: false,
    catatanFasilitator: "",
    catatanKeluarRuang: "",
    keberatan: "",
  });

  const resetAllFormState = useCallback((fallbackParticipants: number) => {
    setParticipants(fallbackParticipants > 0 ? fallbackParticipants : 0);
    setCountsCheckedTwice(false);
    setD1Cards([]);
    setPanelThemes([]);
    setRunoffRounds([]);
    setFinalVotesForm({});
    setDeepDiveNotes({});
    setRevisionReason("");
    setRequestRevisionText("");
    setSessionNotes({
      alasanPilihanAkhir: "",
      konfirmasiRumusanPeserta: false,
      catatanFasilitator: "",
      catatanKeluarRuang: "",
      keberatan: "",
    });
    setDirty(false);
  }, []);

  const populateForm = useCallback((ver: D2VersionData) => {
    setParticipants(ver.participants);
    setCountsCheckedTwice(ver.countsCheckedTwice);
    setD1Cards(
      (ver.d1Cards || []).map((c, idx) => ({
        cardNo: c.cardNo || idx + 1,
        color: c.color || "KUNING",
        text: c.text || "",
        themeId: c.themeId || "",
      }))
    );
    setPanelThemes(
      (ver.panelThemes || []).map((t) => ({
        id: t.id,
        name: t.name || "",
        aspect: t.aspect || "P",
        stickers: t.stickers === null || t.stickers === undefined ? "" : String(t.stickers),
        record: (t.record as D2ThemeRow["record"]) || "NOT_RECORDED",
        manualCritical: Boolean(t.manualCritical),
      }))
    );
    setRunoffRounds(
      (ver.runoffs || []).map((round) => {
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(round)) mapped[k] = String(v);
        return mapped;
      })
    );
    const fv: Record<string, string> = {};
    if (ver.finalVotes) {
      for (const [k, v] of Object.entries(ver.finalVotes)) fv[k] = String(v);
    }
    setFinalVotesForm(fv);

    const n = ver.notes || {};
    const dd: Record<string, DeepDiveNoteForm> = {};
    if (n.deepDiveNotes) {
      for (const [tid, val] of Object.entries(n.deepDiveNotes)) {
        dd[tid] = {
          themeId: tid,
          situasi: String(val.situasi || ""),
          dampak: String(val.dampak || ""),
          dugaanPenyebab: String(val.dugaanPenyebab || ""),
          usulan: String(val.usulan || ""),
          kategoriTindakLanjut: (val.kategoriTindakLanjut as DeepDiveNoteForm["kategoriTindakLanjut"]) || "",
          pendapatBerbeda: String(val.pendapatBerbeda || ""),
        };
      }
    }
    setDeepDiveNotes(dd);
    setSessionNotes({
      alasanPilihanAkhir: String(n.alasanPilihanAkhir || ""),
      konfirmasiRumusanPeserta: Boolean(n.konfirmasiRumusanPeserta),
      catatanFasilitator: String(n.catatanFasilitator || ""),
      catatanKeluarRuang: String(n.catatanKeluarRuang || ""),
      keberatan: String(n.keberatan || ""),
    });
    setDirty(false);
  }, []);

  const loadPanel = useCallback(async () => {
    if (!sessionId) return;
    const myToken = ++reqTokenRef.current;
    setLoadedSession(null);
    setServerPerms({
      canEdit: false, canConfirmOrder: false, canRequestRevision: false,
      canRatify: false, canViewUnredactedQuotes: false,
    });
    // Immediately clear stale state from previous session before fetching.
    setActive(null);
    setOfficial(null);
    setVersions([]);
    setShowEditor(false);
    setShowHistory(false);
    setError(null);
    resetAllFormState(defaultParticipants);
    setLoading(true);
    try {
      const res = await fetch(`/api/fgd/d2-panel?session_id=${sessionId}`);
      const data = await res.json();
      if (myToken !== reqTokenRef.current) return; // Ignore stale response
      if (!res.ok) {
        setError(data.error || "Gagal memuat panel D2.");
        return;
      }
      setAuthoritativeParticipants(Number(data.authoritativeParticipants ?? defaultParticipants ?? 0));
      if (data.permissions) {
        setServerPerms({
          canEdit: Boolean(data.permissions.canEdit),
          canConfirmOrder: Boolean(data.permissions.canConfirmOrder),
          canRequestRevision: Boolean(data.permissions.canRequestRevision),
          canRatify: Boolean(data.permissions.canRatify),
          canViewUnredactedQuotes: Boolean(data.permissions.canViewUnredactedQuotes),
        });
      }
      if (Number(data.sessionId) !== sessionId || !data.permissions) {
        setError("Sesi atau izin panel tidak sesuai.");
        return;
      }
      setLoadedSession(sessionId);
      setActive(data.active || null);
      setOfficial(data.official || null);
      retiredIds.current = [];
      setVersions(data.versions || []);
      setEmptyMessage(data.emptyMessage || null);
      if (data.active) {
        populateForm(data.active);
      } else {
        resetAllFormState(Number(data.authoritativeParticipants ?? defaultParticipants ?? 0));
      }
    } catch {
      if (myToken !== reqTokenRef.current) return;
      setError("Tidak dapat terhubung ke server untuk memuat panel D2.");
    } finally {
      if (myToken === reqTokenRef.current) setLoading(false);
    }
  }, [sessionId, defaultParticipants, populateForm, resetAllFormState]);

  useEffect(() => {
    loadPanel();
  }, [loadPanel]);

  const invalidateVotes = (resetRounds: boolean) => {
    const hasDecision = Object.values(finalVotesForm).some((s) => s.trim() !== "") ||
      sessionNotes.konfirmasiRumusanPeserta || Boolean(sessionNotes.alasanPilihanAkhir.trim());
    if ((hasDecision || (resetRounds && runoffRounds.length > 0)) &&
        !window.confirm(resetRounds
          ? "Perubahan ini akan mengosongkan putaran ulang, pilihan akhir, alasan dan konfirmasi di draf. Lanjutkan?"
          : "Perubahan ini akan mengosongkan pilihan akhir, alasan dan konfirmasi di draf. Lanjutkan?")) return false;
    if (resetRounds) {
      setCountsCheckedTwice(false);
      setRunoffRounds([]);
    }
    setFinalVotesForm({});
    setSessionNotes((prev) => ({ ...prev, alasanPilihanAkhir: "", konfirmasiRumusanPeserta: false }));
    setDirty(true);
    return true;
  };

  const getThemeName = (tid: string) =>
    panelThemes.find((t) => t.id === tid)?.name ||
    active?.panelThemes?.find((t) => t.id === tid)?.name ||
    tid;

  const handleSaveDraft = async () => {
    if (loading) {
      setError("Tunggu data sesi selesai dimuat sebelum menyimpan.");
      return;
    }
    setError(null);

    const serializedRunoffs: Array<Record<string, number>> = [];
    for (const round of runoffRounds) {
      const obj: Record<string, number> = {};
      for (const [tid, raw] of Object.entries(round)) {
        if (raw.trim() === "") continue;
        const num = Number(raw);
        if (!Number.isInteger(num) || num < 0) {
          setError(`Suara putaran ulang untuk ${getThemeName(tid)} harus bilangan bulat >= 0.`);
          return;
        }
        obj[tid] = num;
      }
      if (Object.keys(obj).length > 0) serializedRunoffs.push(obj);
    }

    const finalKeys = Object.keys(finalVotesForm).filter((k) => finalVotesForm[k].trim() !== "");
    let serializedFinalVotes: Record<string, number> | null = null;
    if (finalKeys.length > 0) {
      serializedFinalVotes = {};
      for (const tid of finalKeys) {
        const num = Number(finalVotesForm[tid]);
        if (!Number.isInteger(num) || num < 0) {
          setError(`Suara pilihan akhir untuk ${getThemeName(tid)} harus bilangan bulat >= 0.`);
          return;
        }
        serializedFinalVotes[tid] = num;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/fgd/d2-panel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          expectedPanelVersion: active ? active.panelVersion : 0,
          participants: Number(participants),
          countsCheckedTwice,
          d1Cards: d1Cards.map((c) => ({
            cardNo: c.cardNo,
            color: c.color,
            text: c.text,
            themeId: c.themeId || null,
          })),
          panelThemes: draftPanel,
          runoffs: serializedRunoffs,
          finalVotes: serializedFinalVotes,
          notes: {
            deepDiveNotes,
            alasanPilihanAkhir: sessionNotes.alasanPilihanAkhir,
            konfirmasiRumusanPeserta: sessionNotes.konfirmasiRumusanPeserta,
            catatanFasilitator: sessionNotes.catatanFasilitator,
            catatanKeluarRuang: sessionNotes.catatanKeluarRuang,
            keberatan: sessionNotes.keberatan,
          },
          revisionReason: revisionReason.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal menyimpan draf panel D2.");
        return;
      }
      setRevisionReason("");
      setDirty(false);
      setShowEditor(false);
      await loadPanel();
      onNotify?.(`Draf panel D2 v${data.active?.panelVersion} tersimpan (order=${data.active?.orderStatus}).`);
    } catch {
      setError("Gagal menghubungi server saat menyimpan draf panel D2.");
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (action: "CONFIRM_ORDER" | "RATIFY" | "REQUEST_REVISION") => {
    if (!active) return;
    if (dirty && !window.confirm("Terdapat isian draf yang belum disimpan. Tindakan ini akan memuat ulang data server dan menghapus perubahan lokal. Lanjutkan?")) {
      return;
    }
    if (action === "REQUEST_REVISION" && !requestRevisionText.trim()) {
      setError("Isi alasan permintaan revisi terlebih dahulu.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/fgd/d2-panel", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          panelVersion: active.panelVersion,
          action,
          revisionReason: action === "REQUEST_REVISION" ? requestRevisionText.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Gagal menjalankan aksi ${action}.`);
        return;
      }
      setRequestRevisionText("");
      await loadPanel();
      onNotify?.(`Aksi ${action} berhasil pada panel D2 v${active.panelVersion}.`);
    } catch {
      setError("Gagal menghubungi server.");
    } finally {
      setSaving(false);
    }
  };

  const draftPanel = panelThemes.map((t) => ({
    ...t, id: t.id.trim(), name: t.name.trim(),
    stickers: t.record === "RECORDED_ZERO" ? 0
      : t.record === "RECORDED_VALUE" && t.stickers.trim() !== "" ? Number(t.stickers) : null,
  }));
  const draftRounds = runoffRounds.map((r) => Object.fromEntries(
    Object.entries(r).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)])
  ));
  const preview = previewD2PanelSession({
    participants, countsCheckedTwice, panel: draftPanel, runoffs: draftRounds,
  });
  const correctCount = participants > 0 && participants === authoritativeParticipants;
  const deepDiveIds = correctCount && preview.result.orderStatus === "SIAP" ? preview.result.top3 : [];

  return (
    <div data-testid={`d2-panel-${sessionId}`}
      data-ready={loadedSession === sessionId && !loading ? "yes" : "no"}
      className="bg-white border border-[#E5E2D9] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-[#1E293B]">
            Panel D1/D2 &amp; Voting Peserta {sessionLabel ? `— ${sessionLabel}` : ""}
          </h4>
          <p className="text-[11px] text-[#64748B]">
            Tanpa identitas pemilih dan tanpa input JSON. Maks. 8 tema panel (total stiker = 3×N). Data sesi sah: {authoritativeParticipants || "—"} peserta.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {official && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#DCFCE7] text-[#166534]">
              Resmi: v{official.panelVersion}
            </span>
          )}
          {active && (
            <>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F1F5F9] text-[#334155]">
                Kerja: v{active.panelVersion}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FEF3C7] text-[#92400E]">
                {active.simulation ? "SIMULASI" : active.reviewStatus}
              </span>
            </>
          )}
          {versions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-[#CBD5E1] text-[#334155] hover:bg-[#F8FAFC]"
            >
              <History className="w-3.5 h-3.5" /> Riwayat ({versions.length})
            </button>
          )}
          {canEdit && serverPerms.canEdit && loadedSession === sessionId && (
            <button
              type="button"
              disabled={loading}
              onClick={() => setShowEditor((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-[#1E293B] text-white hover:bg-[#334155] disabled:opacity-50"
            >
              {showEditor ? "Tutup Form D1/D2" : active ? "Edit / Versi Baru D2" : "Input Panel D1/D2"}
            </button>
          )}
        </div>
      </div>

      {dirty && showEditor && (
        <div className="p-2 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#92400E]">
          Perubahan belum disimpan. Pastikan memeriksa ulang &quot;cek dua kali&quot; setelah mengubah jumlah peserta, tema, atau stiker.
        </div>
      )}

      {error && (
        <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-[#64748B]">Memuat data panel D2...</p>
      ) : !active && !showEditor ? (
        <div className="p-3 rounded-lg bg-[#F8FAFC] border border-dashed border-[#CBD5E1] text-xs text-[#475569]">
          {emptyMessage || "Prioritas peserta belum tercatat"}
        </div>
      ) : active && !showEditor ? (
        <div className="space-y-3">
          {official && official.panelVersion !== active.panelVersion && (
            <div className="p-2 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] text-[#166534]">
              Laporan resmi tetap menggunakan <strong>v{official.panelVersion}</strong> (DISAHKAN) sampai versi kerja <strong>v{active.panelVersion}</strong> disahkan.
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[10px] text-[#64748B]">Status Urutan Stiker</div>
              <div className="font-semibold text-[#0F172A]">{active.orderStatus}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[10px] text-[#64748B]">Peserta / Cek 2×</div>
              <div className="font-semibold text-[#0F172A]">
                {active.participants} orang • {active.countsCheckedTwice ? "Sudah dicek" : "Belum"}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[10px] text-[#64748B]">Status Pilihan Akhir</div>
              <div className="font-semibold text-[#0F172A]">{active.finalStatus}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[10px] text-[#64748B]">Pengesahan</div>
              <div className="font-semibold text-[#0F172A]">{active.ratificationStatus}</div>
            </div>
          </div>

          {active.d1Cards.length > 0 && (
            <div className="text-xs text-[#475569]">
              Kartu D1 tersimpan: <strong>{active.d1Cards.length} kartu anonim</strong>
            </div>
          )}

          {active.top3.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46]">
              <strong>Urutan Pendalaman (17/10/8 menit):</strong>{" "}
              {active.top3.map((tid, idx) => `${idx + 1}. ${getThemeName(tid)} (${tid})`).join(" → ")}
            </div>
          )}

          {active.finalLeaders.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E3A8A]">
              <strong>
                {active.finalStatus === "SERI" ? "Pemenang Seri Pilihan Akhir:" : "Pemenang Pilihan Akhir:"}
              </strong>{" "}
              {active.finalLeaders
                .map((tid) => `${getThemeName(tid)} (${active.finalVotes?.[tid] ?? "?"} suara)`)
                .join(" & ")}
            </div>
          )}

          {active.issues.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-1">
              <div className="font-semibold">Catatan Validasi Server:</div>
              {active.issues.map((iss, i) => (
                <div key={i}>• [{iss.stage}] {iss.message}</div>
              ))}
            </div>
          )}

          {(serverPerms.canConfirmOrder || serverPerms.canRatify || serverPerms.canRequestRevision) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {serverPerms.canConfirmOrder && (
                <button
                  type="button"
                  disabled={saving || !active.canConfirmOrder || active.reviewStatus === "ORDER_CONFIRMED" || active.ratificationStatus === "RATIFIED"}
                  onClick={() => handleAction("CONFIRM_ORDER")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-[#059669] text-white disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Konfirmasi Urutan
                </button>
              )}
              {serverPerms.canRatify && (
                <button
                  type="button"
                  disabled={
                    saving ||
                    active.simulation ||
                    active.reviewStatus !== "ORDER_CONFIRMED" ||
                    active.ratificationStatus === "REVISION_REQUIRED" ||
                    active.ratificationStatus === "RATIFIED" ||
                    (active.finalStatus !== "TUNGGAL" && active.finalStatus !== "SERI")
                  }
                  onClick={() => handleAction("RATIFY")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-[#1D4ED8] text-white disabled:opacity-40"
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Sahkan Hasil D2
                </button>
              )}
              {serverPerms.canRequestRevision && (
                <div className="flex items-center gap-1 ml-auto">
                  <input
                    value={requestRevisionText}
                    onChange={(e) => setRequestRevisionText(e.target.value)}
                    placeholder="Alasan minta revisi"
                    className="px-2 py-1 text-xs border border-[#CBD5E1] rounded"
                  />
                  <button
                    type="button"
                    disabled={saving || active.ratificationStatus === "RATIFIED"}
                    onClick={() => handleAction("REQUEST_REVISION")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#D97706] text-[#92400E] hover:bg-[#FFFBEB]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Minta Revisi
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      {showEditor && (
        <div className="space-y-4 pt-2 border-t border-[#E5E2D9]">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[#475569] font-medium">Peserta Hadir (N)</span>
              <input
                type="number"
                min={1}
                value={participants}
                onChange={(e) => {
                  if (!invalidateVotes(true)) return;
                  setParticipants(Number(e.target.value));
                }}
                className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={countsCheckedTwice}
                onChange={(e) => {
                  if (!e.target.checked && !invalidateVotes(true)) return;
                  setCountsCheckedTwice(e.target.checked);
                  setDirty(true);
                }}
              />
              <span>Rekap stiker sudah dicek dua kali</span>
            </label>
            <label className="space-y-1">
              <span className="text-[#475569] font-medium">Alasan Revisi / Versi</span>
              <input
                type="text"
                value={revisionReason}
                onChange={(e) => {
                  setRevisionReason(e.target.value);
                  setDirty(true);
                }}
                placeholder="Mis. input awal / koreksi putaran"
                className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg"
              />
            </label>
          </div>

          {/* Editor D1: Kartu Anonim */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#334155]">
                Kartu D1 Anonim ({d1Cards.length} kartu)
              </span>
              <button
                type="button"
                onClick={() => {
                  setD1Cards((prev) => [
                    ...prev,
                    { cardNo: prev.reduce((n, c) => Math.max(n, c.cardNo), 0) + 1, color: "KUNING", text: "", themeId: "" },
                  ]);
                  setDirty(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[#CBD5E1] hover:bg-[#F8FAFC]"
              >
                <Plus className="w-3 h-3" /> Tambah Kartu D1
              </button>
            </div>
            {d1Cards.map((c, idx) => (
              <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-1.5 items-center text-xs">
                <input
                  type="number"
                  min={1}
                  value={c.cardNo}
                  onChange={(e) => {
                    const next = [...d1Cards];
                    next[idx] = { ...c, cardNo: Number(e.target.value) };
                    setD1Cards(next);
                    setDirty(true);
                  }}
                  className="md:col-span-1 px-2 py-1 border border-[#CBD5E1] rounded"
                />
                <select
                  value={c.color}
                  onChange={(e) => {
                    const next = [...d1Cards];
                    next[idx] = { ...c, color: e.target.value as D1CardRow["color"] };
                    setD1Cards(next);
                    setDirty(true);
                  }}
                  className="md:col-span-2 px-2 py-1 border border-[#CBD5E1] rounded"
                >
                  <option value="HIJAU">HIJAU (Kekuatan)</option>
                  <option value="KUNING">KUNING (Masalah)</option>
                  <option value="BIRU">BIRU (Usulan)</option>
                </select>
                <input
                  value={c.text}
                  onChange={(e) => {
                    const next = [...d1Cards];
                    next[idx] = { ...c, text: e.target.value };
                    setD1Cards(next);
                    setDirty(true);
                  }}
                  placeholder="Isi kartu anonim"
                  className="md:col-span-6 px-2 py-1 border border-[#CBD5E1] rounded"
                />
                <select
                  value={c.themeId}
                  onChange={(e) => {
                    const next = [...d1Cards];
                    next[idx] = { ...c, themeId: e.target.value };
                    setD1Cards(next);
                    setDirty(true);
                  }}
                  className="md:col-span-2 px-2 py-1 border border-[#CBD5E1] rounded"
                >
                  <option value="">(Belum ditautkan)</option>
                  {panelThemes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} — {t.name || "Tanpa nama"}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setD1Cards((prev) => prev.filter((_, i) => i !== idx));
                    setDirty(true);
                  }}
                  className="md:col-span-1 p-1 text-[#DC2626] hover:bg-[#FEF2F2] rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Editor D2: Panel Tema & Stiker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#334155]">
                Tema Panel D2 ({panelThemes.length}/8 maks)
              </span>
              <button
                type="button"
                disabled={panelThemes.length >= 8}
                onClick={() => {
                  if (!invalidateVotes(true)) return;
                  setPanelThemes((prev) => [
                    ...prev,
                    {
                      id: nextStableThemeId(prev, [...retiredIds.current, ...versions.flatMap((v) => v.panelThemes.map((x) => x.id))]),
                      name: "",
                      aspect: "P",
                      stickers: "",
                      record: "NOT_RECORDED",
                      manualCritical: false,
                    },
                  ]);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:opacity-40"
              >
                <Plus className="w-3 h-3" /> Tambah Tema
              </button>
            </div>
            {panelThemes.map((t, idx) => (
              <div key={t.id} className="grid grid-cols-1 md:grid-cols-12 gap-1.5 items-center text-xs">
                <input
                  value={t.id}
                  readOnly
                  className="md:col-span-1 px-2 py-1 border border-[#E2E8F0] bg-[#F8FAFC] rounded font-mono text-[#475569]"
                />
                <input
                  value={t.name}
                  onChange={(e) => {
                    if (!invalidateVotes(true)) return;
                    const next = [...panelThemes];
                    next[idx] = { ...t, name: e.target.value };
                    setPanelThemes(next);
                    setDirty(true);
                  }}
                  placeholder="Nama tema"
                  className="md:col-span-3 px-2 py-1 border border-[#CBD5E1] rounded"
                />
                <select
                  value={t.aspect}
                  onChange={(e) => {
                    if (!invalidateVotes(true)) return;
                    const next = [...panelThemes];
                    next[idx] = { ...t, aspect: e.target.value };
                    setPanelThemes(next);
                    setDirty(true);
                  }}
                  className="md:col-span-2 px-2 py-1 border border-[#CBD5E1] rounded"
                >
                  {ASPECT_OPTIONS.map((a) => (
                    <option key={a.code} value={a.code}>{a.label}</option>
                  ))}
                </select>
                <select
                  value={t.record}
                  onChange={(e) => {
                    if (!invalidateVotes(true)) return;
                    const next = [...panelThemes];
                    next[idx] = { ...t, record: e.target.value as D2ThemeRow["record"] };
                    setPanelThemes(next);
                  }}
                  className="md:col-span-2 px-2 py-1 border border-[#CBD5E1] rounded"
                >
                  <option value="RECORDED_VALUE">RECORDED_VALUE</option>
                  <option value="RECORDED_ZERO">RECORDED_ZERO</option>
                  <option value="NOT_RECORDED">NOT_RECORDED</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
                <input
                  type="number"
                  min={0}
                  value={t.record === "RECORDED_ZERO" ? "0" : t.stickers}
                  disabled={t.record !== "RECORDED_VALUE"}
                  onChange={(e) => {
                    if (!invalidateVotes(true)) return;
                    const next = [...panelThemes];
                    next[idx] = { ...t, stickers: e.target.value };
                    setPanelThemes(next);
                  }}
                  placeholder="Stiker"
                  className="md:col-span-1 px-2 py-1 border border-[#CBD5E1] rounded disabled:bg-[#F1F5F9]"
                />
                <label className="md:col-span-2 flex items-center gap-1 text-[11px]">
                  <input
                    type="checkbox"
                    checked={t.manualCritical}
                    onChange={(e) => {
                      const next = [...panelThemes];
                      next[idx] = { ...t, manualCritical: e.target.checked };
                      setPanelThemes(next);
                      setDirty(true);
                    }}
                  />
                  <span>Kritis</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm("Hapus tema ini beserta catatan pendalamannya? Kartu terkait perlu ditautkan kembali.")) return;
                    if (!invalidateVotes(true)) return;
                    retiredIds.current.push(t.id);
                    setD1Cards((prev) => prev.map((c) => c.themeId === t.id ? { ...c, themeId: "" } : c));
                    setDeepDiveNotes((prev) => {
                      const copy = { ...prev };
                      delete copy[t.id];
                      return copy;
                    });
                    setPanelThemes((prev) => prev.filter((_, i) => i !== idx));
                  }}
                  className="md:col-span-1 p-1 text-[#DC2626] hover:bg-[#FEF2F2] rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Putaran Pemilihan Ulang (TANPA JSON) */}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#334155]">Putaran Pemilihan Ulang (hanya untuk tema yang seri)</span>
              <button
                type="button"
                disabled={!correctCount || !preview.nextTiedIds.length}
                onClick={() => {
                  setRunoffRounds((prev) => [...prev, {}]);
                  setDirty(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[#CBD5E1] hover:bg-[#F8FAFC]"
              >
                <Plus className="w-3 h-3" /> Tambah Putaran
              </button>
            </div>
            {runoffRounds.map((round, rIdx) => (
              <div key={rIdx} className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#334155]">Putaran #{rIdx + 1}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!invalidateVotes(false)) return;
                      setRunoffRounds((prev) => prev.slice(0, rIdx));
                      setDirty(true);
                    }}
                    className="text-[#DC2626] text-[11px]"
                  >
                    Hapus putaran ini dan sesudahnya
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {panelThemes.filter((t) => preview.result.runoffTrace[rIdx]?.tiedIds.includes(t.id)).map((t) => (
                    <label key={t.id} className="space-y-0.5">
                      <span className="text-[10px] text-[#475569]">{t.name || t.id} ({t.id})</span>
                      <input
                        type="number"
                        min={0}
                        value={round[t.id] ?? ""}
                        onChange={(e) => {
                          if (!invalidateVotes(false)) return;
                          const next = runoffRounds.slice(0, rIdx + 1);
                          const updated = { ...round };
                          if (e.target.value === "") delete updated[t.id];
                          else updated[t.id] = e.target.value;
                          next[rIdx] = updated;
                          setRunoffRounds(next);
                          setDirty(true);
                        }}
                        placeholder="kosong"
                        className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {deepDiveIds.length === 0 && (
            <p className="text-xs text-amber-800" role="status">
              {!correctCount ? "Cocokkan jumlah peserta dengan sesi."
                : preview.nextTiedIds.length ? "Tambahkan putaran untuk " + preview.nextTiedIds.map(getThemeName).join(", ")
                : preview.result.issues[0]?.message || "Selesaikan dan periksa rekap stiker sebelum pendalaman."}
            </p>
          )}
          {/* Pilihan Akhir (TANPA JSON) */}
          <div className="space-y-2 text-xs">
            <span className="font-semibold text-[#334155]">Pilihan Akhir setelah Pendalaman (3 tema teratas)</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {deepDiveIds.map((tid) => (
                <label key={tid} className="space-y-0.5">
                  <span className="text-[10px] text-[#475569]">{getThemeName(tid)} ({tid})</span>
                  <input
                    type="number"
                    min={0}
                    value={finalVotesForm[tid] ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setFinalVotesForm((prev) => ({ ...prev, [tid]: value }));
                      setSessionNotes((prev) => ({ ...prev, konfirmasiRumusanPeserta: false }));
                      setDirty(true);
                    }}
                    placeholder="Jumlah suara"
                    className="w-full px-2 py-1 border border-[#CBD5E1] rounded"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* 3 Catatan Pendalaman Terpisah (17 / 10 / 8 menit) */}
          <div className="space-y-2 text-xs">
            <span className="font-semibold text-[#334155]">Catatan Pendalaman Tiga Tema (17 / 10 / 8 menit)</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {deepDiveIds.map((tid, idx) => {
                const dur = idx === 0 ? "17" : idx === 1 ? "10" : "8";
                const entry = deepDiveNotes[tid] ?? emptyDeepDive(tid);
                const updateEntry = (patch: Partial<DeepDiveNoteForm>) => {
                  setDeepDiveNotes((prev) => ({ ...prev, [tid]: { ...entry, ...patch } }));
                  setSessionNotes((prev) => ({ ...prev, konfirmasiRumusanPeserta: false }));
                  setDirty(true);
                };
                return (
                  <div key={tid} className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
                    <div className="font-semibold text-[#0F172A]">
                      {idx + 1}. {getThemeName(tid)} ({tid}) • {dur} menit
                    </div>
                    <input value={entry.situasi} onChange={(e) => updateEntry({ situasi: e.target.value })} placeholder="Situasi" className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white" />
                    <input value={entry.dampak} onChange={(e) => updateEntry({ dampak: e.target.value })} placeholder="Dampak" className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white" />
                    <input value={entry.dugaanPenyebab} onChange={(e) => updateEntry({ dugaanPenyebab: e.target.value })} placeholder="Dugaan akar masalah" className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white" />
                    <input value={entry.usulan} onChange={(e) => updateEntry({ usulan: e.target.value })} placeholder="Usulan perbaikan" className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white" />
                    <select value={entry.kategoriTindakLanjut} onChange={(e) => updateEntry({ kategoriTindakLanjut: e.target.value as DeepDiveNoteForm["kategoriTindakLanjut"] })} className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white">
                      <option value="">Kategori A–D</option>
                      <option value="A">A — Kebijakan / SK</option>
                      <option value="B">B — Proses / SDM</option>
                      <option value="C">C — Anggaran / Kompensasi</option>
                      <option value="D">D — Sarana / Teknis</option>
                    </select>
                    <input value={entry.pendapatBerbeda} onChange={(e) => updateEntry({ pendapatBerbeda: e.target.value })} placeholder="Pendapat berbeda" className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-white" />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Catatan Penutup & Fasilitator */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            <input
              value={sessionNotes.alasanPilihanAkhir}
              onChange={(e) => {
                setSessionNotes({ ...sessionNotes, alasanPilihanAkhir: e.target.value });
                setDirty(true);
              }}
              placeholder="Alasan pilihan akhir"
              className="px-2 py-1.5 border border-[#CBD5E1] rounded"
            />
            <input
              value={sessionNotes.catatanFasilitator}
              onChange={(e) => {
                setSessionNotes({ ...sessionNotes, catatanFasilitator: e.target.value });
                setDirty(true);
              }}
              placeholder="Catatan pemeriksaan fasilitator"
              className="px-2 py-1.5 border border-[#CBD5E1] rounded"
            />
            <input
              value={sessionNotes.keberatan}
              onChange={(e) => {
                setSessionNotes({ ...sessionNotes, keberatan: e.target.value });
                setDirty(true);
              }}
              placeholder="Keberatan / catatan umum"
              className="px-2 py-1.5 border border-[#CBD5E1] rounded"
            />
            <input
              value={sessionNotes.catatanKeluarRuang}
              onChange={(e) => {
                setSessionNotes({ ...sessionNotes, catatanKeluarRuang: e.target.value });
                setDirty(true);
              }}
              placeholder="Catatan peserta keluar ruang (bila ada)"
              className="px-2 py-1.5 border border-[#CBD5E1] rounded"
            />
            <label className="md:col-span-2 flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={sessionNotes.konfirmasiRumusanPeserta}
                onChange={(e) => {
                  setSessionNotes({ ...sessionNotes, konfirmasiRumusanPeserta: e.target.checked });
                  setDirty(true);
                }}
              />
              <span>Rumusan akhir telah dikonfirmasi bersama peserta</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (active) populateForm(active);
                else resetAllFormState(authoritativeParticipants);
                retiredIds.current = [];
                setRevisionReason("");
                setError(null);
                setShowEditor(false);
                setDirty(false);
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#CBD5E1]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-[#1E293B] text-white disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? "Menyimpan..." : "Simpan Draf Versi Baru"}
            </button>
          </div>
        </div>
      )}

      {showHistory && versions.length > 0 && (
        <div className="pt-2 border-t border-[#E5E2D9] space-y-1 text-xs">
          <div className="font-semibold text-[#334155]">Riwayat Versi Panel D2</div>
          {versions.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-[#F8FAFC]">
              <span>
                <strong>v{v.panelVersion}</strong> ({v.isActiveVersion ? "Kerja Aktif" : "Arsip"}) • Order: {v.orderStatus} • Final: {v.finalStatus} • Review: {v.reviewStatus} • Pengesahan: {v.ratificationStatus}
              </span>
              <span className="text-[10px] text-[#64748B]">{v.createdByName || "—"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
