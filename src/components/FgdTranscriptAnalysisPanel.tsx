"use client";

import { useState } from "react";
import { parseTranscriptAnalysisJsonSafe } from "@/lib/fgd-transcript-shape-guard";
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
import type { RankingV2Result, RankingV3Result } from "@/lib/fgd-ranking";
import type { NativeSystem1Result } from "@/lib/fgd-native-system1";
import type { NativeSystem2RunResult } from "@/lib/fgd-native-system2";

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
  rankedThemesV2?: { official: RankingV2Result; working: RankingV2Result } | null;
  rankedThemesV3?: { official: RankingV3Result; working: RankingV3Result } | null;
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
  rankedThemesV2,
  rankedThemesV3,
  canEdit,
  unlocked,
  onRefresh,
  onNotify,
  onApplyCandidate,
  onGoToSessions,
}: Props) {
  const [summaryMode, setSummaryMode] = useState<"WORKING" | "OFFICIAL">("WORKING");
  const [nativeResult, setNativeResult] = useState<NativeSystem1Result | null>(null);
  const [nativeS2Result, setNativeS2Result] = useState<NativeSystem2RunResult | null>(null);
  const [nativeReviewOnly, setNativeReviewOnly] = useState(false);
  const [nativeBusy, setNativeBusy] = useState(false);
  const [nativeLatestRunId, setNativeLatestRunId] = useState<number | null>(null);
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

  const parsedAnalysis = parseTranscriptAnalysisJsonSafe(
    activeTranscript?.analysis_json
  ) as TranscriptAnalysisData | null;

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

  async function handleRunNativeSystem1(replaceUnindexedRunId?: number) {
    if (!selectedSessionId) return;
    if (replaceUnindexedRunId !== undefined) {
      const ok = window.confirm(
        `Buat draf analisis baru yang berindeks dari versi acuan #${replaceUnindexedRunId}? Versi lama tidak diubah, tidak diaktifkan, dan tidak disahkan.`
      );
      if (!ok) return;
    }
    setNativeBusy(true);
    try {
      const payload: { session_id: number; replaceUnindexedRunId?: number } = {
        session_id: Number(selectedSessionId),
      };
      if (replaceUnindexedRunId !== undefined) {
        payload.replaceUnindexedRunId = replaceUnindexedRunId;
      }
      const res = await fetch("/api/fgd/native-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Gagal menjalankan Native System 1.", true);
      } else {
        setNativeResult(json.result as NativeSystem1Result);
        setNativeS2Result((json.s2Result as NativeSystem2RunResult) || null);
        if (Array.isArray(json.history)) {
          const hist = json.history as Array<{ id: number; version_number: number; is_active?: number }>;
          setNativeLatestRunId(hist[0]?.id ?? null);
        } else if (json.persistedRun?.runId) {
          setNativeLatestRunId(Number(json.persistedRun.runId));
        }
        onNotify(
          `Native S1 + S2 (Tanpa API) selesai: ${json.result.coverage.totalReconciledThemes} tema S1, ${json.s2Result?.verificationsDetailed?.length ?? 0} verifikasi S2.`
        );
      }
    } finally {
      setNativeBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Peringkat Tema Paling Relevan (Triangulasi Lintas Sesi) - Aman untuk semua peran */}
      {rankedThemes.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6EEF5] flex flex-wrap justify-between items-center gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#B98535]" />
              <div>
                <h3 className="text-[14px] font-semibold text-[#25313D]">
                  {isAllSummaryMode
                    ? "Ringkasan Gabungan Tema Paling Relevan (Semua Sesi)"
                    : `Peringkat Tema Sesi — ${activeSessionLabel || `Sesi #${activeSessionId}`}`}
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  {isAllSummaryMode
                    ? "Urutan ditentukan oleh: (1) jumlah sesi unik, (2) total kartu H+K+B saat jumlah sesi sama, (3) urutan alfabet. Frekuensi penyebutan, urgensi tim, konsensus, dan jumlah stiker ditampilkan terpisah (tidak menentukan peringkat)."
                    : "Hasil analisis tema untuk sesi yang sedang dipilih. Klik kotak 'Ringkasan Gabungan' di atas untuk melihat rekap seluruh sesi."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAllSummaryMode && rankedThemesV2 && (
                <div className="inline-flex rounded-[6px] bg-[#E5EFF6]/70 p-0.5 border border-[#DCE6EE]">
                  <button
                    type="button"
                    onClick={() => setSummaryMode("WORKING")}
                    className={`px-2 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      summaryMode === "WORKING"
                        ? "bg-white text-[#25313D]"
                        : "text-[#64748B]"
                    }`}
                  >
                    Mode Analisis Kerja ({rankedThemesV2.working.items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSummaryMode("OFFICIAL")}
                    className={`px-2 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      summaryMode === "OFFICIAL"
                        ? "bg-white text-[#25313D]"
                        : "text-[#64748B]"
                    }`}
                  >
                    Mode Hasil Resmi ({rankedThemesV2.official.items.length})
                  </button>
                </div>
              )}
              {isAllSummaryMode && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href="/api/fgd/report-export?format=pdf"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#DCE6EE] bg-white text-[11px] font-medium text-[#25313D] hover:border-[#191919] transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export PDF
                  </a>
                  <a
                    href="/api/fgd/report-export?format=docx"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#DCE6EE] bg-white text-[11px] font-medium text-[#25313D] hover:border-[#191919] transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export Word
                  </a>
                  <a
                    href="/api/fgd/report-export?format=xlsx"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#DCE6EE] bg-white text-[11px] font-medium text-[#25313D] hover:border-[#191919] transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    Export Excel
                  </a>
                </div>
              )}
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]">
                Prioritas Laporan FGD
              </span>
            </div>
          </div>
          {isAllSummaryMode && rankedThemesV2 && (
            <div className="px-5 py-2.5 bg-[#F3F8FC] border-b border-[#E6EEF5] text-[11px] text-[#64748B] flex flex-wrap items-center justify-between gap-2">
              <span>
                {summaryMode === "OFFICIAL"
                  ? "Mode Hasil Resmi: hanya menampilkan tema DISETUJUI (bukan DRAF/USULAN/DITOLAK) dan sesi selesai, konsisten dengan laporan PDF/Word/Excel."
                  : "Mode Analisis Kerja: menampilkan seluruh tema aktif (termasuk DRAF dalam pemeriksaan, tidak termasuk versi superseded)."}
              </span>
              <span className="font-medium text-[#25313D] tabular-nums">
                Sesi memenuhi syarat:{" "}
                {summaryMode === "OFFICIAL"
                  ? rankedThemesV2.official.eligible_sessions_count
                  : rankedThemesV2.working.eligible_sessions_count}{" "}
                | Belum memenuhi syarat:{" "}
                {summaryMode === "OFFICIAL"
                  ? rankedThemesV2.official.ineligible_sessions_count
                  : rankedThemesV2.working.ineligible_sessions_count}
              </span>
            </div>
          )}
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(isAllSummaryMode && rankedThemesV2
              ? (summaryMode === "OFFICIAL"
                  ? rankedThemesV2.official.items
                  : rankedThemesV2.working.items)
              : rankedThemes
            ).slice(0, 6).map((rt, idx) => {
              const ext = rt as Partial<RankingV2Result["items"][number]>;
              async function handleRunNativeSystem1(replaceUnindexedRunId?: number) {
    if (!selectedSessionId) return;
    if (replaceUnindexedRunId !== undefined) {
      const ok = window.confirm(
        `Buat draf analisis baru yang berindeks dari versi acuan #${replaceUnindexedRunId}? Versi lama tidak diubah, tidak diaktifkan, dan tidak disahkan.`
      );
      if (!ok) return;
    }
    setNativeBusy(true);
    try {
      const payload: { session_id: number; replaceUnindexedRunId?: number } = {
        session_id: Number(selectedSessionId),
      };
      if (replaceUnindexedRunId !== undefined) {
        payload.replaceUnindexedRunId = replaceUnindexedRunId;
      }
      const res = await fetch("/api/fgd/native-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Gagal menjalankan Native System 1.", true);
      } else {
        setNativeResult(json.result as NativeSystem1Result);
        setNativeS2Result((json.s2Result as NativeSystem2RunResult) || null);
        if (Array.isArray(json.history)) {
          const hist = json.history as Array<{ id: number; version_number: number; is_active?: number }>;
          setNativeLatestRunId(hist[0]?.id ?? null);
        } else if (json.persistedRun?.runId) {
          setNativeLatestRunId(Number(json.persistedRun.runId));
        }
        onNotify(
          `Native S1 + S2 (Tanpa API) selesai: ${json.result.coverage.totalReconciledThemes} tema S1, ${json.s2Result?.verificationsDetailed?.length ?? 0} verifikasi S2.`
        );
      }
    } finally {
      setNativeBusy(false);
    }
  }

  return (
                <div
                  key={rt.theme_category}
                  className="p-3.5 rounded-[10px] border border-[#DCE6EE] bg-[#F3F8FC] flex flex-col justify-between gap-2"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[#25313D]">
                        #{idx + 1} {rt.theme_category}
                      </span>
                      {rt.is_priority && (
                        <span className="px-2 py-0.5 rounded bg-[#EAF3EE] text-[#2F6F4E] border border-[#C6E0D1] text-[10px] font-semibold">
                          Prioritas
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#527DA8] font-medium">
                      {rt.presence_label || `muncul di ${rt.session_count} sesi`}
                      {(rt.total_cards ?? 0) > 0 ? ` • ${rt.total_cards} kartu total` : ""}
                    </div>
                    {ext.card_groups && (
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]">
                          Kekuatan (Hijau): {ext.card_groups.strengths_green}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]">
                          Masalah (Kuning): {ext.card_groups.problems_yellow}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC]">
                          Usulan (Biru): {ext.card_groups.improvements_blue}
                        </span>
                      </div>
                    )}
                    <div className="text-[10px] text-[#64748B]">
                      Frekuensi sebutan: {rt.mention_count ?? 0}x (bobot ranking: 0)
                      {ext.stickers_detail && ext.stickers_detail.length > 0 && (
                        <span>
                          {" "}
                          | Stiker:{" "}
                          {ext.stickers_detail
                            .map((s) => `${s.plan_code}: ${s.status_note}`)
                            .join(", ")}
                        </span>
                      )}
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
                    </div>
                    {rt.sample_quote && (
                      <p className="text-[11px] text-[#64748B] italic leading-relaxed">
                        &quot;{rt.sample_quote}&quot;
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {isAllSummaryMode && rankedThemesV3 && (() => {
            const v3 = summaryMode === "OFFICIAL" ? rankedThemesV3.official : rankedThemesV3.working;
            return (
              <div className="px-4 pb-4 pt-2 border-t border-[#E6EEF5] bg-[#F3F8FC] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#25313D]">
                    Ringkasan Gabungan V3 (Terpisah per Makna Kartu &amp; Stiker)
                  </span>
                  <span className="text-[10px] text-[#64748B]">
                    {v3.methodology_note}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 rounded border border-[#CBE4D4] bg-[#F2FBF5]">
                    <div className="font-semibold text-[#1F6E43]">Kekuatan (Hijau): {v3.strengths.length}</div>
                    <div className="text-[#525252] mt-0.5">
                      {v3.strengths.slice(0, 3).map((x) => `${x.theme_category} (${x.card_groups.strengths_green}H)`).join(", ") || "Belum ada"}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-[#EDE0C2] bg-[#FAF4E8]">
                    <div className="font-semibold text-[#946200]">Masalah (Kuning): {v3.problems.length}</div>
                    <div className="text-[#525252] mt-0.5">
                      {v3.problems.slice(0, 3).map((x) => `${x.theme_category} (${x.card_groups.problems_yellow}K)`).join(", ") || "Belum ada"}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-[#C7DCFA] bg-[#F2F7FF]">
                    <div className="font-semibold text-[#1D57B0]">Usulan (Biru) &amp; Stiker: {v3.proposals.length} / {v3.sticker_priorities.length}</div>
                    <div className="text-[#525252] mt-0.5">
                      Sinyal kritis: {v3.critical_signals.length} tema
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 2. Form Impor Transkrip & Analisa Tim (Khusus Internal SDM) */}
      {canEdit && !unlocked && (
        <div className="ui-card p-4 bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#25313D]">
          <strong>Impor Transkrip &amp; Analisa Tim terkunci:</strong> Pastikan Gerbang Keputusan <strong>C</strong> dan <strong>D</strong> berstatus <em>TERPENUHI</em> di menu Gerbang.
        </div>
      )}

      {canEdit && unlocked && sessions.length === 0 && (
        <div className="ui-card p-5 flex flex-wrap items-center justify-between gap-3 bg-[#F3F8FC]">
          <div>
            <h3 className="text-[14px] font-semibold text-[#25313D]">
              Impor Transkrip Audio &amp; Analisa Tim FGD (2 Sumber)
            </h3>
            <p className="text-[12px] text-[#64748B] mt-0.5">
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
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#E6EEF5]">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#25313D]" />
              <div>
                <h3 className="text-[14px] font-semibold text-[#25313D]">
                  Impor Transkrip Audio &amp; Analisa Tim FGD (2 Sumber)
                </h3>
                <p className="text-[11px] text-[#64748B]">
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
            <div className="p-3.5 rounded-[10px] bg-[#F3F8FC] border border-[#DCE6EE] space-y-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#25313D]">
                <FileText className="w-3.5 h-3.5" />
                Sumber 1: Transkrip Diskusi Sesi
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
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
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Unggah File Transkrip (.txt, .docx, .srt, .vtt — maks 5 MB)
                </label>
                <label className="flex items-center gap-2 px-3 py-2 rounded-[9px] border border-dashed border-[#D0D0CC] bg-white cursor-pointer hover:border-[#191919] transition-colors text-[12px] text-[#25313D]">
                  <Upload className="w-4 h-4 text-[#64748B]" />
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
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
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
            <div className="p-3.5 rounded-[10px] bg-[#F3F8FC] border border-[#DCE6EE] space-y-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#25313D]">
                <Users className="w-3.5 h-3.5" />
                Sumber 2: Analisa &amp; Observasi Tim FGD
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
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
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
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
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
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
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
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

      {canEdit && (
        <div className="pt-3 border-t border-[#E6EEF5] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-[13px] font-semibold text-[#25313D]">
                Analisis Website — Native System 1 (Tanpa API AI Eksternal)
              </h4>
              <p className="text-[11px] text-[#64748B]">
                Berjalan mandiri di server tanpa AI_API_KEY (normalisasi bahasa Indonesia/informal/Minangkabau, negasi per klausa, taksonomi O/P/K/L/B/N/X). Seluruh hasil berstatus DRAF.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={nativeBusy || !selectedSessionId}
                onClick={() => handleRunNativeSystem1()}
                className="px-3 py-1.5 rounded-[9px] bg-[#191919] text-white text-[12px] font-medium hover:bg-[#4089B8] disabled:opacity-40 cursor-pointer"
              >
                {nativeBusy ? "Memproses..." : "Jalankan Native S1 + S2 (Tanpa API)"}
              </button>
              {nativeLatestRunId && (
                <button
                  type="button"
                  disabled={nativeBusy || !selectedSessionId}
                  onClick={() => handleRunNativeSystem1(nativeLatestRunId)}
                  className="px-3 py-1.5 rounded-[9px] bg-white border border-[#DCE6EE] text-[#25313D] text-[12px] font-medium hover:border-[#191919] disabled:opacity-40 cursor-pointer"
                >
                  Buat Draf Berindeks Baru (#{nativeLatestRunId})
                </button>
              )}
            </div>
          </div>

          {nativeResult && (
            <div className="space-y-3 p-3.5 rounded-[10px] bg-[#F3F8FC] border border-[#DCE6EE]">
              <div className="flex flex-wrap gap-2 text-[11px] text-[#25313D] tabular-nums">
                <span className="px-2 py-0.5 rounded bg-white border border-[#DCE6EE]">
                  Segmen: {nativeResult.coverage.processedSegments}/{nativeResult.coverage.totalSourceSegments}
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#DCE6EE]">
                  Terklasifikasi: {nativeResult.coverage.segmentsWithFindings}
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#DCE6EE]">
                  Belum terklasifikasi: {nativeResult.coverage.unclassifiedSegments}
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#DCE6EE]">
                  Perlu Review: {nativeResult.coverage.reviewRequiredSegments}
                </span>
                <span className="px-2 py-0.5 rounded bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]">
                  Bukti Valid: {nativeResult.coverage.validEvidenceCount}
                </span>
              </div>

              <div className="space-y-2">
                {nativeResult.reconciledThemes.map((t) => (
                  <div
                    key={t.findingId}
                    className="p-3 rounded-[9px] bg-white border border-[#DCE6EE] space-y-1.5 text-[12px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-[#191919] text-white text-[10px] font-mono">
                          {t.aspectCode} / {t.subthemeCode}
                        </span>
                        <span className="font-semibold text-[#25313D]">{t.themeName}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#E5EFF6]/70 text-[10px]">
                          {t.statementTypes.join(", ")}
                        </span>
                        {t.possibleContradiction && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2] text-[10px]">
                            POSSIBLE_CONTRADICTION
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-[#64748B]">
                        Kecocokan: {t.classificationStrength} | {t.findingStatus}
                      </span>
                    </div>
                    {t.allEvidenceQuotes.slice(0, 3).map((q, idx) => (
                      <div key={idx} className="text-[11px] text-[#64748B]">
                        <span className="font-mono text-[10px]">[Seg #{q.segmentSeq} - {q.statementType}]</span>{" "}
                        &ldquo;{q.sourceQuote}&rdquo;
                      </div>
                    ))}
                    {t.uncertaintyNotes && (
                      <p className="text-[10px] text-[#B98535]">{t.uncertaintyNotes}</p>
                    )}
                  </div>
                ))}
              </div>

              {nativeS2Result && (
                <div className="pt-3 border-t border-[#DCE6EE] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#25313D]">
                      Verifikasi Native System 2 ({nativeS2Result.engineVersion}) — Cakupan{" "}
                      {nativeS2Result.sourceCoverage.scannedSegments}/{nativeS2Result.sourceCoverage.totalSegments} segmen
                    </span>
                    <button
                      type="button"
                      onClick={() => setNativeReviewOnly((prev) => !prev)}
                      className="px-2 py-0.5 rounded border border-[#DCE6EE] bg-white text-[11px] text-[#25313D]"
                    >
                      {nativeReviewOnly ? "Tampilkan Semua" : "Filter Prioritas Review"}
                    </button>
                  </div>
                  {nativeS2Result.verificationsDetailed
                    .filter((v) => !nativeReviewOnly || v.needsHumanReview)
                    .map((v) => (
                      <div
                        key={v.verificationId}
                        className="p-3 rounded-[9px] bg-white border border-[#DCE6EE] space-y-1 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-[#191919] text-white text-[10px] font-mono">
                              {v.canonicalTopicId}
                            </span>
                            <span className="font-semibold text-[#25313D]">{v.themeName}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#E5EFF6]/70 text-[10px]">
                              S1: {v.s1DominantType || "BARU_S2"} → S2: {v.s2Direction}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#EEF4FA] text-[#1D57B0] text-[10px]">
                              {v.verificationStatus}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#FAF4E8] text-[#946200] text-[10px]">
                              Triangulasi: {v.triangulation.verdict}
                            </span>
                          </div>
                          <span className="text-[10px] text-[#64748B]">
                            Kewenangan: {v.authority} | {v.humanReviewStatus}
                          </span>
                        </div>
                        {v.reviewReasons.length > 0 && (
                          <p className="text-[10px] text-[#B98535]">
                            Alasan review: {v.reviewReasons.join("; ")}
                          </p>
                        )}
                        <p className="text-[10px] text-[#525252]">
                          Bukti pendukung: {v.supportingEvidence.length} | Penyangkal: {v.contradictingEvidence.length} | {v.triangulation.notes}
                        </p>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Hasil Ekstraksi Transkrip & Kandidat Tema (Khusus Internal SDM pada mode per sesi) */}
      {!isAllSummaryMode && canEdit && visibleTranscripts.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6EEF5] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-[#25313D]">
                Hasil Ekstraksi Transkrip &amp; Observasi Tim (Internal SDM)
              </h3>
              <p className="text-[11px] text-[#64748B]">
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
                  className="p-1.5 rounded-[6px] border border-[#DCE6EE] text-[#64748B] hover:text-red-600 hover:border-red-200 transition-colors"
                  title="Hapus transkrip ini"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {activeTranscript && !parsedAnalysis && (
            <div className="p-4 text-[12px] text-[#92400E] bg-[#FFFBEB] border-t border-[#FDE68A]">
              Data analisis transkrip belum lengkap atau perlu ditinjau (hasil kata kunci dan kandidat tema tidak tersedia). Sesi lain tetap dapat dipilih.
            </div>
          )}

          {activeTranscript && parsedAnalysis && (
            <div className="p-5 space-y-4">
              {/* Ringkasan Statistik & Catatan Tim */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]">
                <div className="p-2.5 rounded-[9px] bg-[#F3F8FC] border border-[#DCE6EE]">
                  <p className="text-[10px] text-[#64748B]">Sumber File</p>
                  <p className="font-medium text-[#25313D] truncate">
                    {activeTranscript.source_filename || "Teks"}
                  </p>
                </div>
                <div className="p-2.5 rounded-[9px] bg-[#F3F8FC] border border-[#DCE6EE]">
                  <p className="text-[10px] text-[#64748B]">Volume Transkrip</p>
                  <p className="font-medium text-[#25313D] tabular-nums">
                    {activeTranscript.word_count} kata • {activeTranscript.segment_count} segmen
                  </p>
                </div>
                <div className="p-2.5 rounded-[9px] bg-[#EAF3EE] border border-[#C6E0D1]">
                  <p className="text-[10px] text-[#2F6F4E]">Identitas Disamarkan</p>
                  <p className="font-semibold text-[#2F6F4E] tabular-nums">
                    {activeTranscript.pii_masked_count} nama/NIP
                  </p>
                </div>
                <div className="p-2.5 rounded-[9px] bg-[#FAF4E8] border border-[#EDE0C2]">
                  <p className="text-[10px] text-[#B98535]">Analisa Tim</p>
                  <p className="font-medium text-[#25313D]">
                    Urgensi {activeTranscript.team_urgency_score}/5 •{" "}
                    {CONSENSUS_LABELS[activeTranscript.team_consensus_level] ||
                      activeTranscript.team_consensus_level}
                  </p>
                </div>
              </div>

              {activeTranscript.team_observation_notes && (
                <div className="p-3 rounded-[9px] bg-[#F3F8FC] border border-[#DCE6EE] text-[12px]">
                  <span className="font-semibold text-[#25313D]">Observasi Tim: </span>
                  <span className="text-[#4A4A4A]">
                    {activeTranscript.team_observation_notes}
                  </span>
                </div>
              )}

              {parsedAnalysis.top_keywords.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[#64748B] mr-1">
                    Kata Kunci Teratas:
                  </span>
                  {parsedAnalysis.top_keywords.map((kw) => (
                    <span
                      key={kw.keyword}
                      className="px-2 py-0.5 rounded-full bg-[#F3F8FC] border border-[#DCE6EE] text-[11px] text-[#25313D] tabular-nums"
                    >
                      {kw.keyword} ({kw.count})
                    </span>
                  ))}
                </div>
              )}

              {/* Kandidat Tema */}
              <div className="space-y-2.5">
                <h4 className="text-[12px] font-semibold text-[#25313D]">
                  Kandidat Tema Terdeteksi ({parsedAnalysis.theme_candidates.length})
                </h4>
                {parsedAnalysis.theme_candidates.length === 0 ? (
                  <p className="text-[12px] text-[#64748B]">
                    Tidak ada kata kunci tema standar yang cocok pada transkrip ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {parsedAnalysis.theme_candidates.map((cand) => {
                      const qIdx = selectedQuoteIdxByCat[cand.theme_category] || 0;
                      const activeQuote = cand.candidate_quotes[qIdx] || cand.candidate_quotes[0] || "";
                      const activeSolution = cand.candidate_solutions[0] || "";

                      async function handleRunNativeSystem1(replaceUnindexedRunId?: number) {
    if (!selectedSessionId) return;
    if (replaceUnindexedRunId !== undefined) {
      const ok = window.confirm(
        `Buat draf analisis baru yang berindeks dari versi acuan #${replaceUnindexedRunId}? Versi lama tidak diubah, tidak diaktifkan, dan tidak disahkan.`
      );
      if (!ok) return;
    }
    setNativeBusy(true);
    try {
      const payload: { session_id: number; replaceUnindexedRunId?: number } = {
        session_id: Number(selectedSessionId),
      };
      if (replaceUnindexedRunId !== undefined) {
        payload.replaceUnindexedRunId = replaceUnindexedRunId;
      }
      const res = await fetch("/api/fgd/native-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Gagal menjalankan Native System 1.", true);
      } else {
        setNativeResult(json.result as NativeSystem1Result);
        setNativeS2Result((json.s2Result as NativeSystem2RunResult) || null);
        if (Array.isArray(json.history)) {
          const hist = json.history as Array<{ id: number; version_number: number; is_active?: number }>;
          setNativeLatestRunId(hist[0]?.id ?? null);
        } else if (json.persistedRun?.runId) {
          setNativeLatestRunId(Number(json.persistedRun.runId));
        }
        onNotify(
          `Native S1 + S2 (Tanpa API) selesai: ${json.result.coverage.totalReconciledThemes} tema S1, ${json.s2Result?.verificationsDetailed?.length ?? 0} verifikasi S2.`
        );
      }
    } finally {
      setNativeBusy(false);
    }
  }

  return (
                        <div
                          key={cand.theme_category}
                          className="p-3.5 rounded-[10px] border border-[#DCE6EE] bg-white space-y-2 flex flex-col justify-between"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13px] font-semibold text-[#25313D]">
                                {cand.theme_category}
                              </span>
                              <span className="text-[11px] font-medium text-[#527DA8] bg-[#EFF4F8] border border-[#D2E0EC] px-2 py-0.5 rounded tabular-nums">
                                {cand.mention_count} sebutan (info sekunder)
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1 text-[10px]">
                              <span className="px-1.5 py-0.5 rounded bg-[#F3F8FC] border border-[#DCE6EE] text-[#64748B]">
                                CSI: {cand.csi_dimension}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#FAF4E8] border border-[#EDE0C2] text-[#B98535]">
                                Saran Gol. {cand.suggested_action_category}
                              </span>
                              {cand.matched_keywords.slice(0, 4).map((mk) => (
                                <span
                                  key={mk}
                                  className="px-1.5 py-0.5 rounded bg-[#F3F8FC] text-[#25313D]"
                                >
                                  #{mk}
                                </span>
                              ))}
                            </div>
                            {activeQuote && (
                              <div className="text-[11px] text-[#4A4A4A] bg-[#F3F8FC] p-2 rounded border border-[#E6EEF5]">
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
                                            : "bg-white border border-[#DCE6EE] text-[#64748B]"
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
                            <div className="pt-2 border-t border-[#E6EEF5] flex justify-end">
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
