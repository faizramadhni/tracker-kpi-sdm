"use client";

import { useEffect, useState } from "react";
import { X, CheckCircle2, FileText } from "lucide-react";

export interface ThemeEditorItem {
  id: number;
  session_id: number;
  theme_category: string;
  frequency: number;
  sticker_count: number;
  anonymized_quote: string;
  quote_approved?: number;
  situasi?: string | null;
  impact_note?: string | null;
  root_cause_note?: string | null;
  proposed_solution?: string | null;
  perbedaan_pendapat?: string | null;
  keyakinan?: string | null;
  keyakinan_alasan?: string | null;
  bukti?: string | null;
  analysis_source?: string | null;
  action_category?: string | null;
  csi_dimension?: string | null;
  linked_survey_items?: string | null;
  theme_status?: string | null;
  mapping_status?: string | null;
  mapped_aspect?: string | null;
  mapped_items?: string | null;
  status_triangulasi?: string | null;
  bukti_triangulasi?: string | null;
}

interface SegmentRow {
  id: number;
  seq: number;
  text: string;
}

interface Props {
  theme: ThemeEditorItem | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onNotify: (msg: string) => void;
}

const ASPECT_OPTIONS = [
  "Organisasi",
  "Pekerjaan",
  "Pengembangan Diri & Karir",
  "Lingkungan Kerja",
  "Benefit & Kompensasi",
  "Komitmen & Nilai",
  "Di Luar Enam Aspek",
];

export default function FgdThemeUnifiedEditorModal({
  theme,
  onClose,
  onSaved,
  onNotify,
}: Props) {
  const [situasi, setSituasi] = useState("");
  const [impact, setImpact] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [solution, setSolution] = useState("");
  const [perbedaan, setPerbedaan] = useState("");
  const [keyakinan, setKeyakinan] = useState("SEDANG");
  const [keyakinanAlasan, setKeyakinanAlasan] = useState("");
  const [segRefs, setSegRefs] = useState<number[]>([]);
  const [cardRefsInput, setCardRefsInput] = useState("");
  const [quote, setQuote] = useState("");
  const [quoteApproved, setQuoteApproved] = useState(false);
  const [actionCat, setActionCat] = useState("");
  const [mappedAspect, setMappedAspect] = useState("");
  const [mappedItems, setMappedItems] = useState("");
  const [mappingStatus, setMappingStatus] = useState("USULAN");
  const [triStatus, setTriStatus] = useState("");
  const [triBukti, setTriBukti] = useState("");
  const [themeStatus, setThemeStatus] = useState("DRAF");
  const [segments, setSegments] = useState<SegmentRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    if (!theme) return;
    setSituasi(theme.situasi || "");
    setImpact(theme.impact_note || "");
    setRootCause(theme.root_cause_note || "");
    setSolution(theme.proposed_solution || "");
    setPerbedaan(theme.perbedaan_pendapat || "");
    setKeyakinan(theme.keyakinan || "SEDANG");
    setKeyakinanAlasan(theme.keyakinan_alasan || "");
    setQuote(theme.anonymized_quote || "");
    setQuoteApproved(Number(theme.quote_approved || 0) === 1);
    setActionCat(theme.action_category || "");
    setMappedAspect(theme.mapped_aspect || theme.csi_dimension || "");
    setMappedItems(theme.mapped_items || theme.linked_survey_items || "");
    setMappingStatus(theme.mapping_status || "USULAN");
    setTriStatus(theme.status_triangulasi || "");
    setTriBukti(theme.bukti_triangulasi || "");
    setThemeStatus(theme.theme_status === "DISETUJUI" ? "DISETUJUI" : "DRAF");
    setErrMsg("");

    try {
      const parsed = theme.bukti ? JSON.parse(theme.bukti) : null;
      setSegRefs(Array.isArray(parsed?.segments) ? parsed.segments : []);
      setCardRefsInput(
        Array.isArray(parsed?.cards) ? parsed.cards.join(", ") : ""
      );
    } catch {
      setSegRefs([]);
      setCardRefsInput("");
    }

    fetch(`/api/fgd/segments?session_id=${theme.session_id}`)
      .then((r) => (r.ok ? r.json() : { segments: [] }))
      .then((d) => setSegments(d.segments || []))
      .catch(() => setSegments([]));
  }, [theme]);

  if (!theme) return null;

  function toggleSeg(seq: number) {
    setSegRefs((prev) =>
      prev.includes(seq) ? prev.filter((x) => x !== seq) : [...prev, seq].sort((a, b) => a - b)
    );
  }

  async function handleSave(approveNow: boolean) {
    if (!theme) return;
    setSaving(true);
    setErrMsg("");
    const cards = cardRefsInput
      .split(/[\s,;]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    const targetStatus = approveNow ? "DISETUJUI" : themeStatus;

    try {
      const res = await fetch("/api/fgd", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "theme_update",
          id: theme.id,
          session_id: theme.session_id,
          theme_category: theme.theme_category,
          frequency: theme.frequency,
          sticker_count: theme.sticker_count,
          anonymized_quote: quote,
          quote_approved: quoteApproved,
          situasi,
          impact_note: impact,
          root_cause_note: rootCause,
          proposed_solution: solution,
          perbedaan_pendapat: perbedaan,
          keyakinan,
          keyakinan_alasan: keyakinanAlasan,
          bukti: { segments: segRefs, cards },
          action_category: actionCat || null,
          csi_dimension: mappedAspect || null,
          linked_survey_items: mappedItems || null,
          theme_status: targetStatus,
          status_only: approveNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || "Gagal menyimpan analisis tema.");
        setSaving(false);
        return;
      }

      // Simpan pemetaan & triangulasi manusia
      await fetch("/api/fgd", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "mapping_confirm",
          id: theme.id,
          mapping_status: mappingStatus,
          mapped_aspect: mappedAspect || null,
          mapped_items: mappedItems || null,
          action_category: actionCat || null,
        }),
      });
      await fetch("/api/fgd", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "triangulation_update",
          id: theme.id,
          status_triangulasi: triStatus || null,
          bukti_triangulasi: triBukti || null,
        }),
      });

      onNotify(`Analisis tema "${theme.theme_category}" disimpan (${targetStatus}).`);
      await onSaved();
      onClose();
    } catch {
      setErrMsg("Terjadi kesalahan jaringan saat menyimpan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-[#E5E5E0] w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EEEEEC] flex items-center justify-between bg-[#FAFAF9]">
          <div>
            <h3 className="text-[15px] font-semibold text-[#191919]">
              Editor Analisis Tema: {theme.theme_category}
            </h3>
            <p className="text-[11px] text-[#737373]">
              Sumber: {theme.analysis_source || "MANUAL"} • Status: {themeStatus} • Pemetaan: {mappingStatus}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-[#EEEEEC] text-[#555]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#EEEEEC]">
          {/* Form Editor Kiri */}
          <div className="lg:col-span-7 p-5 space-y-3 text-[12px]">
            {errMsg && (
              <div className="p-2.5 rounded bg-[#FDF2F2] border border-[#F2C6C6] text-[#9E2A2B] text-[12px]">
                {errMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[#555] mb-1">Situasi *</label>
                <textarea
                  rows={2}
                  value={situasi}
                  onChange={(e) => setSituasi(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Gambaran situasi yang muncul di sesi..."
                />
              </div>
              <div>
                <label className="block font-medium text-[#555] mb-1">Dampak *</label>
                <textarea
                  rows={2}
                  value={impact}
                  onChange={(e) => setImpact(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Dampak terhadap kinerja/pegawai..."
                />
              </div>
              <div>
                <label className="block font-medium text-[#555] mb-1">Akar Masalah *</label>
                <textarea
                  rows={2}
                  value={rootCause}
                  onChange={(e) => setRootCause(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Akar masalah yang teridentifikasi..."
                />
              </div>
              <div>
                <label className="block font-medium text-[#555] mb-1">Usulan Solusi *</label>
                <textarea
                  rows={2}
                  value={solution}
                  onChange={(e) => setSolution(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Usulan tindak lanjut..."
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#555] mb-1">Perbedaan Pendapat (jika ada)</label>
              <input
                type="text"
                value={perbedaan}
                onChange={(e) => setPerbedaan(e.target.value)}
                className="ui-input w-full px-2.5 py-1.5"
                placeholder="Catatan perbedaan pandangan antar peserta..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#555] mb-1">Keyakinan</label>
                <select
                  value={keyakinan}
                  onChange={(e) => setKeyakinan(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                >
                  <option value="TINGGI">TINGGI</option>
                  <option value="SEDANG">SEDANG</option>
                  <option value="RENDAH">RENDAH</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#555] mb-1">Alasan Keyakinan</label>
                <input
                  type="text"
                  value={keyakinanAlasan}
                  onChange={(e) => setKeyakinanAlasan(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Misal: didukung 4 segmen konsisten tanpa bantahan..."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded bg-[#FAFAF9] border border-[#EEEEEC]">
              <div>
                <label className="block font-medium text-[#555] mb-1">
                  Bukti Segmen Terpilih ({segRefs.length})
                </label>
                <div className="text-[11px] text-[#191919]">
                  {segRefs.length > 0 ? segRefs.map((s) => `#${s}`).join(", ") : "Belum dipilih (klik di panel kanan)"}
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#555] mb-1">
                  Nomor Kartu Bukti (pisahkan koma)
                </label>
                <input
                  type="text"
                  value={cardRefsInput}
                  onChange={(e) => setCardRefsInput(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Contoh: 1, 4, 7"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#555] mb-1">Aspek Survei</label>
                <select
                  value={mappedAspect}
                  onChange={(e) => setMappedAspect(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                >
                  <option value="">-- Pilih Aspek --</option>
                  {ASPECT_OPTIONS.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#555] mb-1">Butir Survei (mis. Q5-Q10)</label>
                <input
                  type="text"
                  value={mappedItems}
                  onChange={(e) => setMappedItems(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-[#555] mb-1">Status Pemetaan</label>
                <select
                  value={mappingStatus}
                  onChange={(e) => setMappingStatus(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                >
                  <option value="USULAN">USULAN</option>
                  <option value="DIKONFIRMASI">DIKONFIRMASI</option>
                  <option value="DITOLAK">DITOLAK</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#555] mb-1">Triangulasi (Manusia)</label>
                <select
                  value={triStatus}
                  onChange={(e) => setTriStatus(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                >
                  <option value="">Belum dinilai</option>
                  <option value="DIDUKUNG_DATA">DIDUKUNG_DATA</option>
                  <option value="BELUM_DIDUKUNG">BELUM_DIDUKUNG</option>
                  <option value="BELUM_DAPAT_DIUJI">BELUM_DAPAT_DIUJI</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#555] mb-1">Bukti Triangulasi</label>
                <input
                  type="text"
                  value={triBukti}
                  onChange={(e) => setTriBukti(e.target.value)}
                  className="ui-input w-full px-2.5 py-1.5"
                  placeholder="Rujukan angka survei pembanding..."
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#555] mb-1">Kutipan Anonim (maks 2 kalimat)</label>
              <textarea
                rows={2}
                value={quote}
                onChange={(e) => setQuote(e.target.value)}
                className="ui-input w-full px-2.5 py-1.5"
              />
              <label className="inline-flex items-center gap-2 mt-1 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={quoteApproved}
                  onChange={(e) => setQuoteApproved(e.target.checked)}
                />
                <span>Setujui kutipan ini untuk dapat tampil di laporan ekspor (quote_approved)</span>
              </label>
            </div>
          </div>

          {/* Panel Bukti Kanan */}
          <div className="lg:col-span-5 p-4 bg-[#FAFAF9] space-y-2">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#191919]">
              <FileText className="w-4 h-4 text-[#527DA8]" />
              <span>Panel Bukti: Segmen Transkrip Tersamarkan</span>
            </div>
            <p className="text-[11px] text-[#737373]">
              Klik segmen untuk melampirkan sebagai bukti. Persetujuan (DISETUJUI) mensyaratkan minimal 1 bukti segmen atau kartu.
            </p>
            <div className="space-y-1.5 max-h-[56vh] overflow-y-auto pr-1">
              {segments.length === 0 ? (
                <div className="text-[11px] text-[#737373] italic p-3 bg-white rounded border border-[#E5E5E0]">
                  Belum ada segmen transkrip tersimpan untuk sesi ini.
                </div>
              ) : (
                segments.map((seg) => {
                  const selected = segRefs.includes(seg.seq);
                  return (
                    <button
                      type="button"
                      key={seg.id}
                      onClick={() => toggleSeg(seg.seq)}
                      className={`w-full text-left p-2.5 rounded border text-[11px] transition ${
                        selected
                          ? "bg-[#EFF4F8] border-[#527DA8] text-[#191919]"
                          : "bg-white border-[#E5E5E0] text-[#4A4A4A] hover:border-[#BBB]"
                      }`}
                    >
                      <span className="font-semibold text-[#527DA8] mr-1.5">
                        [Segmen #{seg.seq}]
                      </span>
                      <span>{seg.text}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#EEEEEC] bg-[#FAFAF9] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="ui-btn-secondary px-3 py-1.5 text-[12px]"
          >
            Tutup
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(false)}
              className="ui-btn-secondary px-3.5 py-1.5 text-[12px]"
            >
              {saving ? "Menyimpan..." : "Simpan sebagai DRAF"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(true)}
              className="ui-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Setujui (DISETUJUI)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
