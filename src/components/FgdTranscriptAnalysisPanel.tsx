"use client";

import { useState } from "react";
import {
  FileText,
  Upload,
  Sparkles,
  ShieldCheck,
  Trash2,
  ArrowDownCircle,
  Award,
  Users,
  Download,
} from "lucide-react";

export interface TranscriptAnalysisData {
  word_count: number;
  segment_count: number;
  top_keywords: Array<{ keyword: string; count: number }>;
  theme_candidates: Array<{
    theme_category: string;
    csi_dimension: string;
    suggested_action_category: "A" | "B" | "C" | "D";
    mention_count: number;
    segment_count: number;
    matched_keywords: string[];
    candidate_quotes: string[];
    candidate_solutions: string[];
    preliminary_score: number;
  }>;
  summary_highlights: string[];
}

export interface FgdTranscriptItem {
  id: number;
  session_id: number;
  plan_code?: string | null;
  group_name: string;
  source_filename: string | null;
  pii_masked_count: number;
  word_count: number;
  segment_count: number;
  analysis_json: string;
  team_observation_notes: string | null;
  team_consensus_level: string;
  team_urgency_score: number;
  uploaded_by: string;
  updated_at: string;
}

export interface RankedThemeItem {
  theme_category: string;
  session_count: number;
  total_sessions?: number;
  presence_label?: string;
  total_cards?: number;
  cards_green?: number;
  cards_yellow?: number;
  cards_blue?: number;
  mention_count?: number;
  mention_note?: string;
  has_all_stickers?: boolean;
  stickers_by_session?: Array<{
    session_id: number;
    plan_code: string;
    stickers: number;
    tradeoff_votes: number;
    cards_total: number;
    has_sticker_data: boolean;
    status_note: string;
  }>;
  ranking_status?: "FINAL" | "SEMENTARA";
  is_priority?: boolean;
  priority_label?: string;
  is_strong_theme?: boolean;
  csi_dimensions: string[];
  action_categories: string[];
  sample_quote: string;
}

export interface AppliedThemeCandidate {
  session_id: string;
  theme_category: string;
  csi_dimension: string;
  frequency: string;
  action_category: string;
  anonymized_quote: string;
  proposed_solution: string;
  team_urgency_score: string;
  consensus_level: string;
  source_type: "TRANSKRIP_OBSERVASI";
}

interface SessionOption {
  id: number;
  plan_code?: string | null;
  group_name: string;
  session_date: string;
}

interface Props {
  activeSessionId: number | "ALL";
  activeSessionLabel?: string;
  sessions: SessionOption[];
  transcripts: FgdTranscriptItem[];
  rankedThemes: RankedThemeItem[];
  canEdit: boolean;
  unlocked: boolean;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
  onApplyCandidate: (candidate: AppliedThemeCandidate) => void;
  onGoToSessions?: () => void;
}

const CONSENSUS_LABELS: Record<string, string> = {
  MAYORITAS: "Mayoritas Peserta Sepakat",
  SEBAGIAN: "Sebagian Peserta",
  TUNGGAL: "Pendapat Individu/Minoritas",
};

export default function FgdTranscriptAnalysisPanel({
  activeSessionId,
  activeSessionLabel,
  sessions,
  transcripts,
  rankedThemes,
  canEdit,
  unlocked,
  onRefresh,
  onNotify,
  onApplyCandidate,
  onGoToSessions,
}: Props) {
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    sessions[0] ? String(sessions[0].id) : ""
  );
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [teamConsensus, setTeamConsensus] = useState("SEBAGIAN");
  const [teamUrgency, setTeamUrgency] = useState("3");
  const [teamNotes, setTeamNotes] = useState("");
  const [extraMaskWords, setExtraMaskWords] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [activeTranscriptId, setActiveTranscriptId] = useState<number | null>(
    transcripts[0]?.id ?? null
  );
  const [selectedQuoteIdxByCat, setSelectedQuoteIdxByCat] = useState<Record<string, number>>({});

  const isAllSummaryMode = activeSessionId === "ALL";
  const effectiveSessionId = !isAllSummaryMode
    ? String(activeSessionId)
    : selectedSessionId || (sessions[0] ? String(sessions[0].id) : "");

  const visibleTranscripts = !isAllSummaryMode
    ? transcripts.filter((t) => t.session_id === activeSessionId)
    : transcripts;

  const activeTranscript =
    visibleTranscripts.find((t) => t.id === activeTranscriptId) ||
    visibleTranscripts[0] ||
    null;

  let parsedAnalysis: TranscriptAnalysisData | null = null;
  if (activeTranscript?.analysis_json) {
    try {
      parsedAnalysis = JSON.parse(activeTranscript.analysis_json) as TranscriptAnalysisData;
    } catch {
      parsedAnalysis = null;
    }
  }

  async function handleUploadTranscript(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveSessionId) {
      onNotify("Pilih sesi FGD terlebih dahulu.", true);
      return;
    }
    if (!file && rawText.trim().length < 20) {
      onNotify("Unggah file transkrip atau tempel teks minimal 20 karakter.", true);
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("session_id", effectiveSessionId);
      fd.append("team_consensus_level", teamConsensus);
      fd.append("team_urgency_score", teamUrgency);
      fd.append("team_observation_notes", teamNotes);
      if (extraMaskWords.trim()) {
        fd.append("extra_mask_words", extraMaskWords.trim());
      }
      if (file) {
        fd.append("file", file);
      }
      if (rawText.trim()) {
        fd.append("raw_text", rawText.trim());
      }

      const res = await fetch("/api/fgd/transcript", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Gagal memproses transkrip.", true);
        return;
      }

      const bd = json.maskBreakdown || {};
      const bdText = `email:${bd.email || 0}, telp:${bd.phone || 0}, gelar+nama:${bd.honorificName || 0}, NIP:${bd.nip || 0}, nama:${bd.fullName || 0}, sebagian:${bd.partialName || 0}, tambahan:${bd.extraWords || 0}`;
      onNotify(
        `Transkrip dianalisis (${json.analysis?.word_count || 0} kata, ${
          json.piiMaskedCount || 0
        } identitas disamarkan [${bdText}]). ${
          json.autoSavedThemesCount || 0
        } tema otomatis masuk ke Peringkat & Matriks Tema.`
      );
      setFile(null);
      setRawText("");
      setTeamNotes("");
      setExtraMaskWords("");
      if (json.transcriptId) {
        setActiveTranscriptId(Number(json.transcriptId));
      }
      await onRefresh();
    } catch {
      onNotify("Terjadi kesalahan jaringan saat menganalisis transkrip.", true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteTranscript(id: number) {
    if (!confirm("Hapus hasil analisis transkrip sesi ini?")) return;
    try {
      const res = await fetch(`/api/fgd/transcript?id=${id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Gagal menghapus transkrip.", true);
        return;
      }
      onNotify("Transkrip FGD dihapus.");
      await onRefresh();
    } catch {
      onNotify("Gagal menghapus transkrip.", true);
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Peringkat Tema Paling Relevan (Triangulasi Lintas Sesi) - Aman untuk semua peran */}
      {rankedThemes.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEEEEC] flex flex-wrap justify-between items-center gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#B98535]" />
              <div>
                <h3 className="text-[14px] font-semibold text-[#191919]">
                  {isAllSummaryMode
                    ? "Ringkasan Gabungan Tema Paling Relevan (Semua Sesi)"
                    : `Peringkat Tema Sesi — ${activeSessionLabel || `Sesi #${activeSessionId}`}`}
                </h3>
                <p className="text-[11px] text-[#737373]">
                  {isAllSummaryMode
                    ? "Menggabungkan seluruh sesi FGD berdasarkan frekuensi transkrip, stiker dukungan, urgensi tim, konsensus, dan sebaran lintas sesi."
                    : "Hasil analisis tema untuk sesi yang sedang dipilih. Klik kotak 'Ringkasan Gabungan' di atas untuk melihat rekap seluruh sesi."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAllSummaryMode && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href="/api/fgd/report-export?format=pdf"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E7E7E5] bg-white text-[11px] font-medium text-[#191919] hover:border-[#191919] transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export PDF
                  </a>
                  <a
                    href="/api/fgd/report-export?format=docx"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E7E7E5] bg-white text-[11px] font-medium text-[#191919] hover:border-[#191919] transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export Word
                  </a>
                  <a
                    href="/api/fgd/report-export?format=xlsx"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E7E7E5] bg-white text-[11px] font-medium text-[#191919] hover:border-[#191919] transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export Excel
                  </a>
                </div>
              )}
              <span className="px-2.5 py-0.5 rounded-[5px] text-[11px] font-medium bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]">
                Prioritas Laporan FGD
              </span>
            </div>
          </div>
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {rankedThemes.slice(0, 6).map((rt, idx) => (
              <div
                key={rt.theme_category}
                className="p-3.5 rounded-[8px] border border-[#E7E7E5] bg-[#FAFAF9] flex flex-col justify-between gap-2"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#191919]">
                      #{idx + 1} {rt.theme_category}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#F7F7F5] text-[#191919] border border-[#E5E5E0] text-[10px] font-semibold">
                      {rt.priority_label || (rt.is_priority ? "Prioritas" : "Saran")}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#527DA8] font-medium">
                    {rt.presence_label || `muncul di ${rt.session_count} sesi`} • {rt.total_cards ?? 0} kartu
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {rt.csi_dimensions.map((d) => (
                      <span
                        key={d}
                        className="px-1.5 py-0.5 rounded bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC] text-[10px] font-medium"
                      >
                        Aspek: {d}
                      </span>
                    ))}
                    {rt.action_categories.map((ac) => (
                      <span
                        key={ac}
                        className="px-1.5 py-0.5 rounded bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2] text-[10px] font-medium"
                      >
                        Gol. {ac}
                      </span>
                    ))}
                  </div>
                  {rt.sample_quote && (
                    <p className="text-[11px] text-[#737373] italic leading-relaxed">
                      &quot;{rt.sample_quote}&quot;
                    </p>
                  )}
                  {rt.stickers_by_session && rt.stickers_by_session.length > 0 && (
                    <div className="text-[10px] text-[#555] space-y-0.5 pt-1">
                      {rt.stickers_by_session.map((ss) => (
                        <div key={ss.session_id} className="flex justify-between">
                          <span>{ss.plan_code}</span>
                          <span>{ss.status_note}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="pt-2 border-t border-[#EEEEEC] flex items-center justify-between text-[10px] text-[#737373] tabular-nums">
                  <span>{rt.mention_count ?? 0} sebutan ({rt.mention_note || "tidak memengaruhi peringkat"})</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Form Impor Transkrip & Analisa Tim (Khusus Internal SDM) */}
      {canEdit && !unlocked && (
        <div className="ui-card p-4 bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#191919]">
          <strong>Impor Transkrip &amp; Analisa Tim terkunci:</strong> Pastikan Gerbang Keputusan <strong>C</strong> dan <strong>D</strong> berstatus <em>TERPENUHI</em> di menu Gerbang.
        </div>
      )}

      {canEdit && unlocked && sessions.length === 0 && (
        <div className="ui-card p-5 flex flex-wrap items-center justify-between gap-3 bg-[#FAFAF9]">
          <div>
            <h3 className="text-[14px] font-semibold text-[#191919]">
              Impor Transkrip Audio &amp; Analisa Tim FGD (2 Sumber)
            </h3>
            <p className="text-[12px] text-[#737373] mt-0.5">
              Belum ada jadwal sesi FGD. Buat minimal 1 jadwal sesi terlebih dahulu di tab <strong>Sesi &amp; Notulen</strong> agar transkrip bisa ditautkan ke sesi.
            </p>
          </div>
          {onGoToSessions && (
            <button
              type="button"
              onClick={onGoToSessions}
              className="ui-btn-primary px-3.5 py-2 text-[12px]"
            >
              Ke Tab Sesi &amp; Notulen
            </button>
          )}
        </div>
      )}

      {!isAllSummaryMode && canEdit && unlocked && sessions.length > 0 && (
        <form onSubmit={handleUploadTranscript} className="ui-card p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#EEEEEC]">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#191919]" />
              <div>
                <h3 className="text-[14px] font-semibold text-[#191919]">
                  Impor Transkrip Audio &amp; Analisa Tim FGD (2 Sumber)
                </h3>
                <p className="text-[11px] text-[#737373]">
                  Unggah file transkrip teks (.txt, .docx, .srt, .vtt) atau tempel teks, lalu lengkapi observasi tim di ruangan.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-[#EAF3EE] text-[#2F6F4E] border border-[#C6E0D1] text-[11px] font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              Auto-Samarkan Nama &amp; NIP
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Sumber 1: Transkrip */}
            <div className="p-3.5 rounded-[8px] bg-[#F7F7F5] border border-[#E7E7E5] space-y-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#191919]">
                <FileText className="w-3.5 h-3.5" />
                Sumber 1: Transkrip Diskusi Sesi
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#737373] mb-1">
                  Pilih Sesi FGD
                </label>
                <select
                  value={effectiveSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px] bg-white"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.plan_code ? `${s.plan_code} — ` : ""}Sesi #{s.id} ({s.group_name})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#737373] mb-1">
                  Unggah File Transkrip (.txt, .docx, .srt, .vtt — maks 5 MB)
                </label>
                <label className="flex items-center gap-2 px-3 py-2 rounded-[7px] border border-dashed border-[#D0D0CC] bg-white cursor-pointer hover:border-[#191919] transition-colors text-[12px] text-[#191919]">
                  <Upload className="w-4 h-4 text-[#737373]" />
                  <span className="truncate">
                    {file ? file.name : "Pilih file transkrip dari komputer..."}
                  </span>
                  <input
                    type="file"
                    accept=".txt,.md,.csv,.srt,.vtt,.docx"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#737373] mb-1">
                  Atau Tempel Teks Transkrip Langsung
                </label>
                <textarea
                  rows={4}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Tempel hasil transkripsi audio di sini jika tidak mengunggah file..."
                  className="ui-input px-3 py-2 text-[12px] bg-white"
                />
              </div>
            </div>

            {/* Sumber 2: Analisa Tim FGD */}
            <div className="p-3.5 rounded-[8px] bg-[#F7F7F5] border border-[#E7E7E5] space-y-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#191919]">
                <Users className="w-3.5 h-3.5" />
                Sumber 2: Analisa &amp; Observasi Tim FGD
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#737373] mb-1">
                    Tingkat Konsensus Peserta
                  </label>
                  <select
                    value={teamConsensus}
                    onChange={(e) => setTeamConsensus(e.target.value)}
                    className="ui-input px-3 py-2 text-[12px] bg-white"
                  >
                    <option value="MAYORITAS">Mayoritas Sepakat</option>
                    <option value="SEBAGIAN">Sebagian Peserta</option>
                    <option value="TUNGGAL">Pendapat Individu</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#737373] mb-1">
                    Urgensi Menurut Tim (1–5)
                  </label>
                  <select
                    value={teamUrgency}
                    onChange={(e) => setTeamUrgency(e.target.value)}
                    className="ui-input px-3 py-2 text-[12px] bg-white"
                  >
                    <option value="5">5 — Sangat Mendesak</option>
                    <option value="4">4 — Mendesak</option>
                    <option value="3">3 — Sedang</option>
                    <option value="2">2 — Rendah</option>
                    <option value="1">1 — Informasi Awal</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#737373] mb-1">
                  Catatan Observasi Lapangan Tim (Moderator / Notulis)
                </label>
                <textarea
                  rows={5}
                  value={teamNotes}
                  onChange={(e) => setTeamNotes(e.target.value)}
                  placeholder="Contoh: Peserta tampak paling emosional saat membahas beban administrasi wali kelas; mayoritas mengangguk setuju saat isu jadwal piket dibahas..."
                  className="ui-input px-3 py-2 text-[12px] bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#737373] mb-1">
                  Daftar Kata/Panggilan Tambahan untuk Disamarkan (Opsional, pisahkan koma)
                </label>
                <input
                  type="text"
                  value={extraMaskWords}
                  onChange={(e) => setExtraMaskWords(e.target.value)}
                  placeholder="Mis. Bang Adi, Mbak Nur, Gedung A"
                  className="ui-input px-3 py-2 text-[12px] bg-white"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="ui-btn-primary px-4 py-2 text-[12px] inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {submitting ? "Menganalisis Transkrip..." : "Analisis & Simpan Transkrip"}
            </button>
          </div>
        </form>
      )}

      {/* 3. Hasil Ekstraksi Transkrip & Kandidat Tema (Khusus Internal SDM pada mode per sesi) */}
      {!isAllSummaryMode && canEdit && visibleTranscripts.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EEEEEC] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-[#191919]">
                Hasil Ekstraksi Transkrip &amp; Observasi Tim (Internal SDM)
              </h3>
              <p className="text-[11px] text-[#737373]">
                Klik &quot;Gunakan ke Form Tema&quot; untuk memindahkan kandidat tema, kutipan anonim, dan usulan solusi ke pengkodean tema final.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activeTranscript?.id || ""}
                onChange={(e) => setActiveTranscriptId(Number(e.target.value))}
                className="ui-input px-2.5 py-1.5 text-[12px] w-auto"
              >
                {visibleTranscripts.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.plan_code ? `${tr.plan_code} — ` : ""}Sesi #{tr.session_id} ({tr.group_name})
                  </option>
                ))}
              </select>
              {activeTranscript && unlocked && (
                <button
                  type="button"
                  onClick={() => handleDeleteTranscript(activeTranscript.id)}
                  className="p-1.5 rounded-[6px] border border-[#E7E7E5] text-[#737373] hover:text-red-600 hover:border-red-200 transition-colors"
                  title="Hapus transkrip ini"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {activeTranscript && parsedAnalysis && (
            <div className="p-5 space-y-4">
              {/* Ringkasan Statistik & Catatan Tim */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]">
                <div className="p-2.5 rounded-[7px] bg-[#F7F7F5] border border-[#E7E7E5]">
                  <p className="text-[10px] text-[#737373]">Sumber File</p>
                  <p className="font-medium text-[#191919] truncate">
                    {activeTranscript.source_filename || "Teks"}
                  </p>
                </div>
                <div className="p-2.5 rounded-[7px] bg-[#F7F7F5] border border-[#E7E7E5]">
                  <p className="text-[10px] text-[#737373]">Volume Transkrip</p>
                  <p className="font-medium text-[#191919] tabular-nums">
                    {activeTranscript.word_count} kata • {activeTranscript.segment_count} segmen
                  </p>
                </div>
                <div className="p-2.5 rounded-[7px] bg-[#EAF3EE] border border-[#C6E0D1]">
                  <p className="text-[10px] text-[#2F6F4E]">Identitas Disamarkan</p>
                  <p className="font-semibold text-[#2F6F4E] tabular-nums">
                    {activeTranscript.pii_masked_count} nama/NIP
                  </p>
                </div>
                <div className="p-2.5 rounded-[7px] bg-[#FAF4E8] border border-[#EDE0C2]">
                  <p className="text-[10px] text-[#B98535]">Analisa Tim</p>
                  <p className="font-medium text-[#191919]">
                    Urgensi {activeTranscript.team_urgency_score}/5 •{" "}
                    {CONSENSUS_LABELS[activeTranscript.team_consensus_level] ||
                      activeTranscript.team_consensus_level}
                  </p>
                </div>
              </div>

              {activeTranscript.team_observation_notes && (
                <div className="p-3 rounded-[7px] bg-[#F7F7F5] border border-[#E7E7E5] text-[12px]">
                  <span className="font-semibold text-[#191919]">Observasi Tim: </span>
                  <span className="text-[#4A4A4A]">
                    {activeTranscript.team_observation_notes}
                  </span>
                </div>
              )}

              {parsedAnalysis.top_keywords.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[#737373] mr-1">
                    Kata Kunci Teratas:
                  </span>
                  {parsedAnalysis.top_keywords.map((kw) => (
                    <span
                      key={kw.keyword}
                      className="px-2 py-0.5 rounded-full bg-[#F7F7F5] border border-[#E7E7E5] text-[11px] text-[#191919] tabular-nums"
                    >
                      {kw.keyword} ({kw.count})
                    </span>
                  ))}
                </div>
              )}

              {/* Kandidat Tema */}
              <div className="space-y-2.5">
                <h4 className="text-[12px] font-semibold text-[#191919]">
                  Kandidat Tema Terdeteksi ({parsedAnalysis.theme_candidates.length})
                </h4>
                {parsedAnalysis.theme_candidates.length === 0 ? (
                  <p className="text-[12px] text-[#737373]">
                    Tidak ada kata kunci tema standar yang cocok pada transkrip ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {parsedAnalysis.theme_candidates.map((cand) => {
                      const qIdx = selectedQuoteIdxByCat[cand.theme_category] || 0;
                      const activeQuote = cand.candidate_quotes[qIdx] || cand.candidate_quotes[0] || "";
                      const activeSolution = cand.candidate_solutions[0] || "";

                      return (
                        <div
                          key={cand.theme_category}
                          className="p-3.5 rounded-[8px] border border-[#E7E7E5] bg-white space-y-2 flex flex-col justify-between"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13px] font-semibold text-[#191919]">
                                {cand.theme_category}
                              </span>
                              <span className="text-[11px] font-medium text-[#527DA8] bg-[#EFF4F8] border border-[#D2E0EC] px-2 py-0.5 rounded tabular-nums">
                                {cand.mention_count} sebutan (info sekunder)
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1 text-[10px]">
                              <span className="px-1.5 py-0.5 rounded bg-[#F7F7F5] border border-[#E7E7E5] text-[#737373]">
                                CSI: {cand.csi_dimension}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#FAF4E8] border border-[#EDE0C2] text-[#B98535]">
                                Saran Gol. {cand.suggested_action_category}
                              </span>
                              {cand.matched_keywords.slice(0, 4).map((mk) => (
                                <span
                                  key={mk}
                                  className="px-1.5 py-0.5 rounded bg-[#F7F7F5] text-[#191919]"
                                >
                                  #{mk}
                                </span>
                              ))}
                            </div>
                            {activeQuote && (
                              <div className="text-[11px] text-[#4A4A4A] bg-[#F7F7F5] p-2 rounded border border-[#EEEEEC]">
                                <p className="italic">&quot;{activeQuote}&quot;</p>
                                {cand.candidate_quotes.length > 1 && (
                                  <div className="flex gap-1 mt-1.5">
                                    {cand.candidate_quotes.map((_, idx) => (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() =>
                                          setSelectedQuoteIdxByCat((prev) => ({
                                            ...prev,
                                            [cand.theme_category]: idx,
                                          }))
                                        }
                                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                                          qIdx === idx
                                            ? "bg-[#191919] text-white"
                                            : "bg-white border border-[#E7E7E5] text-[#737373]"
                                        }`}
                                      >
                                        Kutipan {idx + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                            {activeSolution && (
                              <p className="text-[11px] text-[#2F6F4E]">
                                <strong>Usulan terdeteksi:</strong> {activeSolution}
                              </p>
                            )}
                          </div>
                          {unlocked && (
                            <div className="pt-2 border-t border-[#EEEEEC] flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  onApplyCandidate({
                                    session_id: String(activeTranscript.session_id),
                                    theme_category: cand.theme_category,
                                    csi_dimension: cand.csi_dimension,
                                    frequency: String(cand.mention_count),
                                    action_category: cand.suggested_action_category,
                                    anonymized_quote: activeQuote,
                                    proposed_solution: activeSolution,
                                    team_urgency_score: String(
                                      activeTranscript.team_urgency_score || 3
                                    ),
                                    consensus_level:
                                      activeTranscript.team_consensus_level || "SEBAGIAN",
                                    source_type: "TRANSKRIP_OBSERVASI",
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-[#191919] text-white text-[11px] font-medium hover:bg-[#333333] transition-colors"
                              >
                                <ArrowDownCircle className="w-3.5 h-3.5" />
                                Gunakan ke Form Tema
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
