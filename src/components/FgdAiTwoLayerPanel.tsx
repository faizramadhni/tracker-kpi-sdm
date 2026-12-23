"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  GitBranch,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  System1EvidenceQuote,
  System2CrossDimensionLink,
  System2RcaResult,
  System2RecommendationItem,
  System2TriangulationResult,
} from "@/lib/fgd-ai-v2-types";
import type { UserRole } from "@/lib/db";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";

interface SessionOption {
  id: number;
  plan_code?: string | null;
  group_name: string;
  session_date: string;
}

interface AnalysisRunRow {
  id: number;
  run_uuid: string;
  session_id: number;
  transcript_id: number;
  version_number: number;
  is_active: number;
  is_draft: number;
  ratification_status?: "BELUM_DISAHKAN" | "DISAHKAN" | "DITOLAK_PENGESAHAN";
  ratified_by_role?: string | null;
  ratified_at?: string | null;
  ratification_notes?: string | null;
  method_version: string;
  provider: string;
  model: string;
  status: "PENDING" | "RUNNING" | "PAUSED" | "COMPLETED" | "FAILED" | "CANCELLED";
  current_stage: "INIT" | "SYSTEM_1" | "SYSTEM_2" | "DONE";
  progress_current: number;
  progress_total: number;
  error_message: string | null;
  started_by_name: string;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  is_stale?: boolean;
}

interface CheckpointRow {
  id: number;
  stage: string;
  chunk_index: number;
  segment_start: number;
  segment_end: number;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
  attempt_count: number;
  error_message: string | null;
}

interface System1FindingRow {
  id: number;
  aspect_code: string;
  secondary_aspect_code: string | null;
  theme_label: string;
  subtheme_label: string | null;
  is_sdm_authority: number;
  issue_indication: string;
  employee_experience: string | null;
  expressed_expectation: string | null;
  proposed_improvement: string | null;
  preliminary_hypothesis: string;
  contradiction_flag: number;
  evidence_json: string;
  contradicting_evidence_json: string | null;
  evidence_strength: string;
  analytical_confidence: string;
  uncertainty_notes: string | null;
  finding_status: string;
  discussion_depth_score: number;
  is_ai_priority: number;
  ai_priority_rank: number | null;
  ai_priority_rationale: string | null;
}

interface System2VerificationRow {
  id: number;
  hypothesis_id: string | null;
  system1_finding_id: number | null;
  origin_layer: "SYSTEM_1" | "SYSTEM_2_NEW";
  aspect_code: string;
  theme_label: string;
  hypothesis_text: string;
  verification_status:
    | "TERVERIFIKASI"
    | "TERBANTAH"
    | "PARSIAL"
    | "PERLU_DATA_TAMBAHAN";
  evidence_strength: "KUAT" | "SEDANG" | "LEMAH";
  analytical_confidence: "TINGGI" | "SEDANG" | "RENDAH";
  supporting_evidence_json: string;
  contradicting_evidence_json: string | null;
  contextual_evidence_json: string | null;
  source_segment_refs_json: string | null;
  verification_reason: string | null;
  limitation_notes: string | null;
  facts_vs_interpretation: string | null;
  root_cause_analysis: string | null;
  rca_json: string | null;
  cross_dimension_json: string | null;
  triangulation_status:
    | "MENGUATKAN"
    | "TIDAK_KONSISTEN"
    | "NETRAL"
    | "BELUM_DAPAT_DINILAI";
  triangulation_notes: string | null;
  triangulation_json: string | null;
  recommended_action: string | null;
  recommendations_json: string | null;
  human_review_status: "DRAF" | "DISETUJUI" | "DIKOREKSI" | "DITOLAK";
  human_review_notes: string | null;
  evidence_recheck_flagged: number;
  reviewed_by: number | null;
  reviewed_at: string | null;
}

interface ReviewLogRow {
  id: number;
  verification_id: number;
  run_version?: number;
  reviewer_name: string;
  reviewer_role?: string;
  previous_status: string;
  new_status: string;
  review_notes: string | null;
  flagged_recheck: number;
  created_at: string;
}

interface ParticipantVoteRow {
  theme_category: string;
  cards_green: number;
  cards_yellow: number;
  cards_blue: number;
  stickers: number;
  tradeoff_votes: number;
}

interface Props {
  sessions: SessionOption[];
  userRole: UserRole;
  onNotify: (msg: string) => void;
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatRunStatusBadge(status: AnalysisRunRow["status"]): string {
  if (status === "PENDING") return "QUEUED (PENDING)";
  return status;
}

export default function FgdAiTwoLayerPanel({ sessions, userRole, onNotify }: Props) {
  const perms = getFgdV2Permissions(userRole);
  const [selectedSessionId, setSelectedSessionId] = useState<number>(
    sessions[0]?.id ?? 0
  );
  const [enabled, setEnabled] = useState<boolean>(false);
  const [runs, setRuns] = useState<AnalysisRunRow[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [selectedRun, setSelectedRun] = useState<AnalysisRunRow | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointRow[]>([]);
  const [s1Findings, setS1Findings] = useState<System1FindingRow[]>([]);
  const [s2Verifications, setS2Verifications] = useState<System2VerificationRow[]>([]);
  const [reviewLogs, setReviewLogs] = useState<ReviewLogRow[]>([]);
  const [participantVotes, setParticipantVotes] = useState<ParticipantVoteRow[]>([]);
  const [subView, setSubView] = useState<"s1" | "s2" | "report">("s1");
  const [reviewFilter, setReviewFilter] = useState<
    "ALL" | "DRAF" | "DISETUJUI" | "DIKOREKSI" | "DITOLAK"
  >("ALL");
  const [busy, setBusy] = useState(false);

  // Local state for Human Decision Gate editor per verification id
  const [editingVerifId, setEditingVerifId] = useState<number | null>(null);
  const [editNotes, setEditNotes] = useState("");
  const [editRcaText, setEditRcaText] = useState("");
  const [editRecText, setEditRecText] = useState("");
  const [editRecheckFlag, setEditRecheckFlag] = useState(false);

  const loadRuns = useCallback(async (sessionId: number) => {
    if (!sessionId) return;
    const res = await fetch(`/api/fgd/analysis-runs?session_id=${sessionId}`);
    if (!res.ok) return;
    const data = await res.json();
    setEnabled(Boolean(data.enabled));
    const list: AnalysisRunRow[] = data.runs || [];
    setRuns(list);
    if (list.length > 0) {
      setSelectedRunId((prev) =>
        prev && list.some((r) => r.id === prev) ? prev : list[0].id
      );
    } else {
      setSelectedRunId(null);
      setSelectedRun(null);
      setCheckpoints([]);
      setS1Findings([]);
      setS2Verifications([]);
      setReviewLogs([]);
    }
  }, []);

  const loadRunDetail = useCallback(async (runId: number) => {
    const res = await fetch(`/api/fgd/analysis-runs/${runId}`);
    if (!res.ok) return;
    const data = await res.json();
    setSelectedRun(data.run || null);
    setCheckpoints(data.checkpoints || []);
    setS1Findings(data.reconciledFindings || []);
    setS2Verifications(data.system2Verifications || []);
    setReviewLogs(data.reviewLogs || []);
    setParticipantVotes(data.participantVotes || []);
  }, []);

  useEffect(() => {
    if (selectedSessionId) {
      loadRuns(selectedSessionId);
    }
  }, [selectedSessionId, loadRuns]);

  useEffect(() => {
    if (selectedRunId) {
      loadRunDetail(selectedRunId);
    }
  }, [selectedRunId, loadRunDetail]);

  // Poll every 3s while active run is PENDING or RUNNING
  useEffect(() => {
    if (!selectedRunId || !selectedRun) return;
    if (selectedRun.status !== "PENDING" && selectedRun.status !== "RUNNING") return;
    const timer = setInterval(() => {
      loadRunDetail(selectedRunId);
      loadRuns(selectedSessionId);
    }, 3000);
    return () => clearInterval(timer);
  }, [selectedRunId, selectedRun, selectedSessionId, loadRunDetail, loadRuns]);

  async function handleStartSystem1() {
    if (!selectedSessionId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/fgd/analysis-runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: selectedSessionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Gagal memulai analisis System 1.");
      } else {
        onNotify(`Analisis System 1 v${data.versionNumber} dijadwalkan (${data.totalChunks} chunk).`);
        await loadRuns(selectedSessionId);
        setSelectedRunId(data.runId);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleStartSystem2(runId: number) {
    setBusy(true);
    try {
      const res = await fetch(`/api/fgd/analysis-runs/${runId}/system2`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Gagal memulai analisis System 2.");
      } else {
        onNotify("Analisis mendalam System 2 dimulai secara asinkron.");
        await loadRunDetail(runId);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAction(
    runId: number,
    action: "pause" | "cancel" | "resume" | "recover" | "set_active"
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/fgd/analysis-runs/${runId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || `Gagal menjalankan aksi ${action}.`);
      } else {
        onNotify(`Aksi '${action}' berhasil dijalankan.`);
        await loadRunDetail(runId);
        await loadRuns(selectedSessionId);
      }
    } finally {
      setBusy(false);
    }
  }

  function startReviewEdit(v: System2VerificationRow) {
    setEditingVerifId(v.id);
    setEditNotes(v.human_review_notes || "");
    setEditRcaText(v.root_cause_analysis || "");
    setEditRecText(v.recommended_action || "");
    setEditRecheckFlag(v.evidence_recheck_flagged === 1);
  }

  async function submitHumanDecision(
    v: System2VerificationRow,
    targetStatus: "DISETUJUI" | "DIKOREKSI" | "DITOLAK" | "DRAF"
  ) {
    if (!selectedRunId) return;
    const confirmed = window.confirm(
      `Konfirmasi keputusan Human Decision Gate: ubah status temuan "${v.theme_label}" menjadi ${targetStatus}? Tindakan ini akan dicatat di audit log dan riwayat review.`
    );
    if (!confirmed) return;

    setBusy(true);
    try {
      const res = await fetch(`/api/fgd/analysis-runs/${selectedRunId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review_s2",
          verification_id: v.id,
          human_review_status: targetStatus,
          human_review_notes: editNotes || v.human_review_notes || null,
          evidence_recheck_flagged:
            editingVerifId === v.id ? editRecheckFlag : v.evidence_recheck_flagged === 1,
          ...(targetStatus === "DIKOREKSI" && editingVerifId === v.id
            ? {
                root_cause_analysis: editRcaText,
                recommended_action: editRecText,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Gagal menyimpan keputusan review.");
      } else {
        onNotify(`Keputusan '${targetStatus}' tersimpan untuk "${v.theme_label}".`);
        setEditingVerifId(null);
        await loadRunDetail(selectedRunId);
      }
    } finally {
      setBusy(false);
    }
  }

  const reviewCounts = useMemo(() => {
    return {
      DRAF: s2Verifications.filter((v) => v.human_review_status === "DRAF").length,
      DISETUJUI: s2Verifications.filter((v) => v.human_review_status === "DISETUJUI").length,
      DIKOREKSI: s2Verifications.filter((v) => v.human_review_status === "DIKOREKSI").length,
      DITOLAK: s2Verifications.filter((v) => v.human_review_status === "DITOLAK").length,
    };
  }, [s2Verifications]);

  const filteredS2 = useMemo(() => {
    if (reviewFilter === "ALL") return s2Verifications;
    return s2Verifications.filter((v) => v.human_review_status === reviewFilter);
  }, [s2Verifications, reviewFilter]);

  async function handleRatifyRun(
    run: AnalysisRunRow,
    ratificationStatus: "DISAHKAN" | "DITOLAK_PENGESAHAN"
  ) {
    const notes = window.prompt(
      `Masukkan catatan pengesahan untuk versi v${run.version_number} (${ratificationStatus}):`,
      run.ratification_notes || ""
    );
    if (notes === null) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/fgd/analysis-runs/${run.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ratify",
          ratification_status: ratificationStatus,
          ratification_notes: notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Gagal memproses pengesahan.");
      } else {
        onNotify(`Versi v${run.version_number} ditandai sebagai ${ratificationStatus}.`);
        await loadRunDetail(run.id);
        await loadRuns(selectedSessionId);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestReanalysis(runId: number) {
    if (perms.canRunSystem1 && enabled) {
      await handleStartSystem1();
      return;
    }
    const reason = window.prompt("Masukkan alasan permintaan analisis ulang:");
    if (!reason) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/fgd/analysis-runs/${runId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_reanalysis", reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Gagal mencatat permintaan analisis ulang.");
      } else {
        onNotify("Permintaan analisis ulang berhasil dicatat untuk ditindaklanjuti SDM.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (!perms.canViewRuns) {
    return (
      <div className="ui-card p-6 text-[13px] text-[#64748B]">
        Akses analisis AI dua lapisan tidak tersedia untuk peran {userRole}.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Feature Flag Notice */}
      <div className="ui-card p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#25313D]" strokeWidth={1.75} />
              <h2 className="text-[16px] font-semibold text-[#25313D]">
                Analisis AI Dua Lapisan (System 1 &amp; System 2)
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                  enabled
                    ? "bg-[#EEF6F1] text-[#39835D] border-[#D0E6D9]"
                    : "bg-[#FAF4E8] text-[#B98535] border-[#EDE0C2]"
                }`}
              >
                {enabled ? "AKTIF" : "NONAKTIF (ai_two_layer_enabled = 0)"}
              </span>
            </div>
            <p className="text-[12px] text-[#64748B] mt-1">
              Seluruh hasil AI berstatus <strong className="font-medium text-[#25313D]">DRAF</strong> hingga disetujui manusia melalui Human Decision Gate. Hasil System 1 tidak ditimpa oleh System 2.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(Number(e.target.value))}
              className="ui-input text-[12px] py-1.5 px-2.5"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.plan_code ? `${s.plan_code} — ` : ""}Sesi #{s.id} ({s.group_name})
                </option>
              ))}
            </select>

            {perms.canRunSystem1 && (
              <button
                type="button"
                disabled={busy || !enabled || !selectedSessionId}
                onClick={handleStartSystem1}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-[12px] font-medium bg-[#191919] text-white hover:bg-[#4089B8] disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Jalankan System 1 (Versi Baru)
              </button>
            )}
          </div>
        </div>

        {/* 1. Daftar Versi Run Analisis */}
        <div className="border-t border-[#E6EEF5] pt-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[13px] font-semibold text-[#25313D]">
              Riwayat Versi Analisis ({runs.length})
            </h3>
            <button
              type="button"
              onClick={() => loadRuns(selectedSessionId)}
              className="inline-flex items-center gap-1 text-[11px] text-[#64748B] hover:text-[#25313D] cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> Muat ulang
            </button>
          </div>

          {runs.length === 0 ? (
            <p className="text-[12px] text-[#64748B] py-3">
              Belum ada versi analisis dua lapisan untuk sesi ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE6EE] text-[#64748B]">
                    <th className="py-2 px-2.5 font-medium">Versi</th>
                    <th className="py-2 px-2.5 font-medium">Proses AI</th>
                    <th className="py-2 px-2.5 font-medium">Pengesahan</th>
                    <th className="py-2 px-2.5 font-medium">Tahap</th>
                    <th className="py-2 px-2.5 font-medium">Progres Chunk</th>
                    <th className="py-2 px-2.5 font-medium">Model</th>
                    <th className="py-2 px-2.5 font-medium">Waktu</th>
                    <th className="py-2 px-2.5 font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EEF5]">
                  {runs.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedRunId(r.id)}
                      className={`cursor-pointer transition-colors ${
                        selectedRunId === r.id ? "bg-[#F3F8FC]" : "hover:bg-[#F3F8FC]/60"
                      }`}
                    >
                      <td className="py-2.5 px-2.5 font-medium text-[#25313D] whitespace-nowrap">
                        v{r.version_number}
                        {r.is_active === 1 && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#EEF6F1] text-[#39835D] text-[10px]">
                            AKTIF
                          </span>
                        )}
                        {r.is_draft === 1 && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-[#E5EFF6]/70 text-[#64748B] text-[10px]">
                            DRAF
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E5EFF6]/70 text-[#25313D]">
                          {formatRunStatusBadge(r.status)}
                        </span>
                        {r.is_stale && (
                          <span className="ml-1 text-[10px] text-[#C45353]">(Stale)</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            r.ratification_status === "DISAHKAN"
                              ? "bg-[#EEF6F1] text-[#39835D]"
                              : r.ratification_status === "DITOLAK_PENGESAHAN"
                              ? "bg-[#FDF2F2] text-[#C45353]"
                              : "bg-[#FAF4E8] text-[#B98535]"
                          }`}
                        >
                          {r.ratification_status || "BELUM_DISAHKAN"}
                        </span>
                        {r.ratified_by_role && (
                          <div className="text-[10px] text-[#64748B] mt-0.5">
                            oleh {r.ratified_by_role}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#64748B]">{r.current_stage}</td>
                      <td className="py-2.5 px-2.5 tabular-nums">
                        {r.progress_current} / {r.progress_total}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#64748B]">
                        {r.provider}/{r.model}
                      </td>
                      <td className="py-2.5 px-2.5 text-[11px] text-[#64748B] tabular-nums">
                        <div>Mulai: {r.started_at || "-"}</div>
                        <div>Selesai: {r.finished_at || "-"}</div>
                      </td>
                      <td
                        className="py-2.5 px-2.5 whitespace-nowrap space-x-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {perms.canControlRun && r.status === "RUNNING" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRunAction(r.id, "pause")}
                            className="px-2 py-1 rounded border border-[#DCE6EE] text-[11px] hover:bg-white cursor-pointer"
                            title="Jeda"
                          >
                            <Pause className="w-3 h-3 inline" />
                          </button>
                        )}
                        {perms.canControlRun && (r.status === "PAUSED" || r.status === "FAILED" || r.is_stale) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRunAction(r.id, "resume")}
                            className="px-2 py-1 rounded border border-[#DCE6EE] text-[11px] hover:bg-white cursor-pointer"
                            title="Lanjutkan dari checkpoint"
                          >
                            <RotateCcw className="w-3 h-3 inline" />
                          </button>
                        )}
                        {perms.canControlRun && ["PENDING", "RUNNING", "PAUSED"].includes(r.status) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRunAction(r.id, "cancel")}
                            className="px-2 py-1 rounded border border-[#DCE6EE] text-[11px] text-[#C45353] hover:bg-white cursor-pointer"
                            title="Batalkan"
                          >
                            <XCircle className="w-3 h-3 inline" />
                          </button>
                        )}
                        {r.status === "COMPLETED" && (
                          <>
                            {perms.canRunSystem2 && (
                              <button
                                type="button"
                                disabled={busy || !enabled}
                                onClick={() => handleStartSystem2(r.id)}
                                className="px-2 py-1 rounded bg-[#4089B8] text-white text-[11px] hover:bg-[#3477A3] disabled:opacity-40 cursor-pointer"
                              >
                                <Play className="w-3 h-3 inline mr-1" />
                                System 2
                              </button>
                            )}
                            {perms.canSetActiveVersion && r.is_active !== 1 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRunAction(r.id, "set_active")}
                                className="px-2 py-1 rounded border border-[#DCE6EE] text-[11px] hover:bg-white cursor-pointer"
                              >
                                Jadikan Aktif
                              </button>
                            )}
                            {perms.canReviewAndRatify && r.ratification_status !== "DISAHKAN" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRatifyRun(r, "DISAHKAN")}
                                className="px-2 py-1 rounded bg-[#39835D] text-white text-[11px] cursor-pointer"
                              >
                                Sahkan
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedRun?.error_message && (
            <div className="mt-3 p-3 rounded-[10px] bg-[#FDF2F2] border border-[#F2D0D0] text-[12px] text-[#C45353] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{selectedRun.error_message}</span>
            </div>
          )}
        </div>
      </div>

      {/* Detail Run Terpilih */}
      {selectedRun && (
        <div className="space-y-4">
          {/* Progres Checkpoint S1 & S2 */}
          <div className="ui-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="text-[13px] font-semibold text-[#25313D]">
                Detail Versi v{selectedRun.version_number} — Tahap {selectedRun.current_stage}
              </div>
              <div className="inline-flex gap-1 rounded-[9px] bg-[#E5EFF6]/70 p-1">
                {[
                  { key: "s1", label: `Temuan System 1 (${s1Findings.length})` },
                  { key: "s2", label: `Verifikasi System 2 (${s2Verifications.length})` },
                  { key: "report", label: "Laporan Status Review" },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSubView(t.key as typeof subView)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      subView === t.key
                        ? "bg-white text-[#25313D] shadow-xs"
                        : "text-[#64748B] hover:text-[#25313D]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {checkpoints.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {checkpoints.map((ck) => (
                  <span
                    key={ck.id}
                    className={`px-2 py-0.5 rounded text-[11px] border ${
                      ck.status === "COMPLETED"
                        ? "bg-[#EEF6F1] text-[#39835D] border-[#D0E6D9]"
                        : ck.status === "FAILED"
                        ? "bg-[#FDF2F2] text-[#C45353] border-[#F2D0D0]"
                        : "bg-[#F3F8FC] text-[#64748B] border-[#DCE6EE]"
                    }`}
                  >
                    {ck.stage} #{ck.chunk_index + 1} (Seg {ck.segment_start}–{ck.segment_end}):{" "}
                    {ck.status}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 2. Detail System 1 */}
          {subView === "s1" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-3">
                {s1Findings.length === 0 ? (
                  <div className="ui-card p-5 text-[13px] text-[#64748B]">
                    Belum ada temuan System 1 yang direkonsiliasi pada versi ini.
                  </div>
                ) : (
                  s1Findings.map((f) => {
                    const quotes = safeJson<System1EvidenceQuote[]>(f.evidence_json, []);
                    const contra = safeJson<System1EvidenceQuote[]>(
                      f.contradicting_evidence_json,
                      []
                    );
                    return (
                      <div key={f.id} className="ui-card p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded bg-[#191919] text-white text-[11px] font-mono">
                              Aspek {f.aspect_code}
                              {f.secondary_aspect_code ? ` + ${f.secondary_aspect_code}` : ""}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-[#E5EFF6]/70 text-[#25313D] text-[11px]">
                              {f.is_sdm_authority === 1 ? "Kewenangan SDM" : "Non-SDM"}
                            </span>
                            {f.is_ai_priority === 1 && (
                              <span className="px-2 py-0.5 rounded bg-[#FAF4E8] border border-[#EDE0C2] text-[#B98535] text-[11px] font-medium">
                                Prioritas AI #{f.ai_priority_rank}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[#64748B]">
                            Bukti: {f.evidence_strength} | Keyakinan: {f.analytical_confidence} |{" "}
                            {f.finding_status}
                          </span>
                        </div>

                        <div>
                          <h4 className="text-[14px] font-semibold text-[#25313D]">
                            {f.theme_label}
                          </h4>
                          {f.subtheme_label && (
                            <p className="text-[12px] text-[#64748B]">
                              Subtema: {f.subtheme_label}
                            </p>
                          )}
                        </div>

                        <p className="text-[12px] text-[#25313D]">{f.issue_indication}</p>

                        {f.employee_experience && (
                          <p className="text-[12px] text-[#64748B]">
                            <strong className="text-[#25313D]">Pengalaman:</strong>{" "}
                            {f.employee_experience}
                          </p>
                        )}
                        {f.expressed_expectation && (
                          <p className="text-[12px] text-[#64748B]">
                            <strong className="text-[#25313D]">Harapan:</strong>{" "}
                            {f.expressed_expectation}
                          </p>
                        )}
                        <p className="text-[12px] text-[#64748B]">
                          <strong className="text-[#25313D]">Hipotesis Awal:</strong>{" "}
                          {f.preliminary_hypothesis}
                        </p>

                        {quotes.length > 0 && (
                          <div className="space-y-1 pt-1">
                            <p className="text-[11px] font-semibold text-[#25313D]">
                              Kutipan Pendukung (Terverifikasi):
                            </p>
                            {quotes.map((q, idx) => (
                              <div
                                key={idx}
                                className="text-[12px] bg-[#F3F8FC] border border-[#DCE6EE] rounded px-2.5 py-1.5"
                              >
                                <span className="font-mono text-[10px] text-[#64748B] mr-1.5">
                                  [Segmen #{q.segmentSeq}]
                                </span>
                                &ldquo;{q.quoteText}&rdquo;
                              </div>
                            ))}
                          </div>
                        )}

                        {contra.length > 0 && (
                          <div className="space-y-1 pt-1">
                            <p className="text-[11px] font-semibold text-[#B98535]">
                              Perbedaan Pendapat / Bukti Penyangkal Awal:
                            </p>
                            {contra.map((q, idx) => (
                              <div
                                key={idx}
                                className="text-[12px] bg-[#FAF4E8] border border-[#EDE0C2] rounded px-2.5 py-1.5"
                              >
                                <span className="font-mono text-[10px] text-[#B98535] mr-1.5">
                                  [Segmen #{q.segmentSeq}]
                                </span>
                                &ldquo;{q.quoteText}&rdquo;
                              </div>
                            ))}
                          </div>
                        )}

                        {f.ai_priority_rationale && (
                          <p className="text-[11px] text-[#B98535]">
                            {f.ai_priority_rationale}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Voting Stiker Peserta (Terpisah dari Prioritas AI) */}
              <div className="ui-card p-4 h-fit space-y-3">
                <h3 className="text-[13px] font-semibold text-[#25313D]">
                  Voting Stiker Peserta FGD (Terpisah dari AI)
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Prioritas analitis AI di atas tidak menggantikan dan tidak dicampur dengan hasil voting stiker peserta FGD di bawah ini.
                </p>
                {participantVotes.length === 0 ? (
                  <p className="text-[12px] text-[#64748B]">
                    Belum ada data voting stiker peserta untuk sesi ini.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E6EEF5]">
                    {participantVotes.map((pv, idx) => (
                      <div key={idx} className="py-2 text-[12px]">
                        <div className="font-medium text-[#25313D]">{pv.theme_category}</div>
                        <div className="text-[11px] text-[#64748B] tabular-nums">
                          Stiker: {pv.stickers} | Trade-off: {pv.tradeoff_votes} | Kartu (H/K/B):{" "}
                          {pv.cards_green}/{pv.cards_yellow}/{pv.cards_blue}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. Detail System 2 + Human Decision Gate */}
          {subView === "s2" && (
            <div className="space-y-4">
              {s2Verifications.length === 0 ? (
                <div className="ui-card p-5 text-[13px] text-[#64748B]">
                  Belum ada hasil verifikasi System 2 pada versi ini. Klik tombol{" "}
                  <strong>System 2</strong> pada versi yang sudah selesai System 1.
                </div>
              ) : (
                s2Verifications.map((v) => {
                  const sup = safeJson<System1EvidenceQuote[]>(v.supporting_evidence_json, []);
                  const con = safeJson<System1EvidenceQuote[]>(
                    v.contradicting_evidence_json,
                    []
                  );
                  const ctx = safeJson<System1EvidenceQuote[]>(v.contextual_evidence_json, []);
                  const rca = safeJson<System2RcaResult | null>(v.rca_json, null);
                  const cross = safeJson<System2CrossDimensionLink[]>(v.cross_dimension_json, []);
                  const tri = safeJson<System2TriangulationResult | null>(
                    v.triangulation_json,
                    null
                  );
                  const recs = safeJson<System2RecommendationItem[]>(v.recommendations_json, []);

                  return (
                    <div key={v.id} className="ui-card p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#191919] text-white text-[11px] font-mono">
                            Aspek {v.aspect_code}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#E5EFF6]/70 text-[#25313D] text-[11px] font-semibold">
                            {v.verification_status}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#F3F8FC] border border-[#DCE6EE] text-[#64748B] text-[11px]">
                            Asal: {v.origin_layer}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#EEF6F1] border border-[#D0E6D9] text-[#39835D] text-[11px] font-medium">
                            Review: {v.human_review_status}
                          </span>
                          {v.evidence_recheck_flagged === 1 && (
                            <span className="px-2 py-0.5 rounded bg-[#FDF2F2] border border-[#F2D0D0] text-[#C45353] text-[11px]">
                              Perlu Cek Ulang Bukti
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#64748B]">
                          Bukti: {v.evidence_strength} | Keyakinan: {v.analytical_confidence} |
                          Triangulasi: {v.triangulation_status}
                        </span>
                      </div>

                      <div>
                        <h4 className="text-[15px] font-semibold text-[#25313D]">
                          {v.theme_label}
                        </h4>
                        <p className="text-[12px] text-[#64748B] mt-0.5">
                          <strong className="text-[#25313D]">Hipotesis Diuji:</strong>{" "}
                          {v.hypothesis_text}
                        </p>
                        {v.verification_reason && (
                          <p className="text-[12px] text-[#25313D] mt-1">
                            {v.verification_reason}
                          </p>
                        )}
                        {v.limitation_notes && (
                          <p className="text-[11px] text-[#B98535] mt-1">
                            Keterbatasan: {v.limitation_notes}
                          </p>
                        )}
                      </div>

                      {/* Bukti Pendukung, Penyangkal, Kontekstual */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
                        <div className="p-2.5 rounded bg-[#F3F8FC] border border-[#DCE6EE]">
                          <p className="font-semibold text-[#25313D] mb-1">
                            Bukti Pendukung ({sup.length})
                          </p>
                          {sup.map((q, i) => (
                            <p key={i} className="text-[11px] text-[#64748B] mb-1">
                              [Seg #{q.segmentSeq}] &ldquo;{q.quoteText}&rdquo;
                            </p>
                          ))}
                        </div>
                        <div className="p-2.5 rounded bg-[#FAF4E8] border border-[#EDE0C2]">
                          <p className="font-semibold text-[#B98535] mb-1">
                            Bukti Penyangkal ({con.length})
                          </p>
                          {con.length === 0 ? (
                            <p className="text-[11px] text-[#64748B]">Tidak ditemukan.</p>
                          ) : (
                            con.map((q, i) => (
                              <p key={i} className="text-[11px] text-[#64748B] mb-1">
                                [Seg #{q.segmentSeq}] &ldquo;{q.quoteText}&rdquo;
                              </p>
                            ))
                          )}
                        </div>
                        <div className="p-2.5 rounded bg-[#F3F8FC] border border-[#DCE6EE]">
                          <p className="font-semibold text-[#25313D] mb-1">
                            Bukti Kontekstual ({ctx.length})
                          </p>
                          {ctx.length === 0 ? (
                            <p className="text-[11px] text-[#64748B]">-</p>
                          ) : (
                            ctx.map((q, i) => (
                              <p key={i} className="text-[11px] text-[#64748B] mb-1">
                                [Seg #{q.segmentSeq}] &ldquo;{q.quoteText}&rdquo;
                              </p>
                            ))
                          )}
                        </div>
                      </div>

                      {/* RCA, Cross-Dimension, Triangulation */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
                        <div className="p-2.5 rounded border border-[#DCE6EE]">
                          <p className="font-semibold text-[#25313D] mb-1">
                            Root Cause Analysis ({rca?.certaintyStatus || "-"})
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {v.root_cause_analysis || "-"}
                          </p>
                          {rca && !rca.isSdmAuthority && (
                            <p className="text-[11px] text-[#B98535] mt-1">
                              Non-SDM: {rca.nonSdmAuthorityNote || "Di luar kewenangan SDM"}
                            </p>
                          )}
                        </div>
                        <div className="p-2.5 rounded border border-[#DCE6EE]">
                          <p className="font-semibold text-[#25313D] mb-1">
                            Hubungan Antar-Aspek ({cross.length})
                          </p>
                          {cross.length === 0 ? (
                            <p className="text-[11px] text-[#64748B]">-</p>
                          ) : (
                            cross.map((c, i) => (
                              <p key={i} className="text-[11px] text-[#64748B] mb-1">
                                {c.fromAspect} → {c.toAspect} ({c.linkType}): {c.explanation}
                              </p>
                            ))
                          )}
                        </div>
                        <div className="p-2.5 rounded border border-[#DCE6EE]">
                          <p className="font-semibold text-[#25313D] mb-1">
                            Triangulasi ({v.triangulation_status})
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {tri?.comparisonNotes || v.triangulation_notes || "-"}
                          </p>
                        </div>
                      </div>

                      {/* Rekomendasi */}
                      {recs.length > 0 && (
                        <div className="text-[12px] space-y-1">
                          <p className="font-semibold text-[#25313D]">
                            Rekomendasi ({recs.length}):
                          </p>
                          {recs.map((rec, i) => (
                            <div
                              key={i}
                              className="p-2 rounded bg-[#F3F8FC] border border-[#DCE6EE] text-[11px]"
                            >
                              <span className="font-semibold">[{rec.horizon}]</span> {rec.action} —{" "}
                              <span className="text-[#64748B]">
                                Penanggung jawab: {rec.responsibleParty} (
                                {rec.isSdmAuthority ? "SDM" : "Non-SDM"})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Human Decision Gate Controls */}
                      {perms.canReviewAndRatify && (
                        <div className="border-t border-[#E6EEF5] pt-3 space-y-2">
                          {editingVerifId === v.id && (
                            <div className="p-3 rounded bg-[#F3F8FC] border border-[#DCE6EE] space-y-2 text-[12px]">
                              <div>
                                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                  Koreksi RCA (opsional)
                                </label>
                                <textarea
                                  value={editRcaText}
                                  onChange={(e) => setEditRcaText(e.target.value)}
                                  className="ui-input w-full text-[12px]"
                                  rows={2}
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                  Koreksi Rekomendasi (opsional)
                                </label>
                                <textarea
                                  value={editRecText}
                                  onChange={(e) => setEditRecText(e.target.value)}
                                  className="ui-input w-full text-[12px]"
                                  rows={2}
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                  Catatan Reviewer
                                </label>
                                <input
                                  type="text"
                                  value={editNotes}
                                  onChange={(e) => setEditNotes(e.target.value)}
                                  className="ui-input w-full text-[12px]"
                                  placeholder="Tuliskan catatan pemeriksaan atau alasan keputusan..."
                                />
                              </div>
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#25313D]">
                                <input
                                  type="checkbox"
                                  checked={editRecheckFlag}
                                  onChange={(e) => setEditRecheckFlag(e.target.checked)}
                                />
                                Tandai bukti perlu diperiksa kembali
                              </label>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            {editingVerifId !== v.id ? (
                              <button
                                type="button"
                                onClick={() => startReviewEdit(v)}
                                className="px-2.5 py-1 rounded border border-[#DCE6EE] text-[11px] hover:bg-[#F3F8FC] cursor-pointer"
                              >
                                Koreksi / Tambah Catatan
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => submitHumanDecision(v, "DIKOREKSI")}
                                className="px-2.5 py-1 rounded bg-[#4089B8] text-white text-[11px] cursor-pointer"
                              >
                                Simpan Koreksi (DIKOREKSI)
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => submitHumanDecision(v, "DISETUJUI")}
                              className="px-2.5 py-1 rounded bg-[#39835D] text-white text-[11px] cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3 inline mr-1" />
                              Setujui
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => submitHumanDecision(v, "DITOLAK")}
                              className="px-2.5 py-1 rounded bg-[#C45353] text-white text-[11px] cursor-pointer"
                            >
                              Tolak
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRequestReanalysis(selectedRun.id)}
                              className="px-2.5 py-1 rounded border border-[#DCE6EE] text-[11px] hover:bg-[#F3F8FC] disabled:opacity-40 cursor-pointer"
                            >
                              Minta Analisis Ulang
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Riwayat Audit Trail Review */}
              {reviewLogs.length > 0 && (
                <div className="ui-card p-4 space-y-2">
                  <h3 className="text-[13px] font-semibold text-[#25313D]">
                    Riwayat Keputusan Human Decision Gate ({reviewLogs.length})
                  </h3>
                  <div className="divide-y divide-[#E6EEF5] text-[12px]">
                    {reviewLogs.map((log) => (
                      <div key={log.id} className="py-2 flex flex-wrap justify-between gap-2">
                        <div>
                          <span className="font-medium text-[#25313D]">
                            {log.reviewer_name}
                          </span>{" "}
                          {log.reviewer_role && (
                            <span className="px-1.5 py-0.5 rounded bg-[#E5EFF6]/70 text-[10px] mr-1">
                              {log.reviewer_role}
                            </span>
                          )}
                          mengubah status{" "}
                          <span className="font-mono text-[11px]">
                            {log.previous_status} → {log.new_status}
                          </span>
                          {log.run_version && (
                            <span className="text-[11px] text-[#64748B]"> (v{log.run_version})</span>
                          )}
                          {log.review_notes && (
                            <span className="text-[#64748B]"> — &ldquo;{log.review_notes}&rdquo;</span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#64748B] tabular-nums">
                          {log.created_at}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. Laporan Status Review */}
          {subView === "report" && (
            <div className="ui-card p-5 space-y-4">
              <div className="p-3 rounded-[10px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Temuan berstatus <strong>DRAF</strong> (belum direview) dan{" "}
                  <strong>DITOLAK</strong> tidak boleh disajikan sebagai kesimpulan resmi yayasan pada laporan final.
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { key: "DRAF", label: "Belum Direview (DRAF)", count: reviewCounts.DRAF },
                  { key: "DISETUJUI", label: "Disetujui Reviewer", count: reviewCounts.DISETUJUI },
                  { key: "DIKOREKSI", label: "Dikoreksi Reviewer", count: reviewCounts.DIKOREKSI },
                  { key: "DITOLAK", label: "Ditolak", count: reviewCounts.DITOLAK },
                ].map((card) => (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() =>
                      setReviewFilter((prev) =>
                        prev === card.key ? "ALL" : (card.key as typeof reviewFilter)
                      )
                    }
                    className={`p-3 rounded-[10px] border text-left cursor-pointer ${
                      reviewFilter === card.key
                        ? "border-[#191919] bg-[#F3F8FC]"
                        : "border-[#DCE6EE] bg-white"
                    }`}
                  >
                    <p className="text-[11px] text-[#64748B]">{card.label}</p>
                    <p className="text-[22px] font-semibold text-[#25313D] mt-1 tabular-nums">
                      {card.count}
                    </p>
                  </button>
                ))}
              </div>

              <div className="divide-y divide-[#E6EEF5]">
                {filteredS2.map((v) => (
                  <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-[12px]">
                    <div>
                      <span className="font-medium text-[#25313D]">{v.theme_label}</span>
                      <span className="ml-2 text-[11px] text-[#64748B]">
                        ({v.verification_status} | Aspek {v.aspect_code})
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#E5EFF6]/70 text-[11px] font-medium">
                      {v.human_review_status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
