"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientUser } from "./AppShell";
import FgdProtocolTab, { FgdProtocolConfigs } from "./FgdProtocolTab";
import FgdSessionPlanTab, {
  FgdSessionPlan,
  ParticipantSelectionRule,
} from "./FgdSessionPlanTab";
import FgdGroupCandidatesPanel, {
  type LockedParticipant,
} from "./FgdGroupCandidatesPanel";
import FgdTranscriptAnalysisPanel, {
  type AppliedThemeCandidate,
  type FgdTranscriptItem,
  type RankedThemeItem,
} from "./FgdTranscriptAnalysisPanel";
import type { RankingV2Result, RankingV3Result } from "@/lib/fgd-ranking";
import FgdThemeUnifiedEditorModal, {
  type ThemeEditorItem,
} from "./FgdThemeUnifiedEditorModal";
import FgdAiTwoLayerPanel from "./FgdAiTwoLayerPanel";
import FgdD2PanelCard from "./FgdD2PanelCard";
import FgdReviewLoader from "./FgdReviewLoader";
import type {
  EmployeeCandidate,
  GroupRecommendationResult,
  RecommendedParticipant,
} from "@/lib/fgd-selection";
import {
  MessageSquare,
  Lock,
  Plus,
  Upload,
  ExternalLink,
  Info,
  Download,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  Pencil,
  Trash2,
} from "lucide-react";

const DIMENSIONS = [
  "Organisasi",
  "Pekerjaan",
  "Pengembangan Diri & Karir",
  "Lingkungan Kerja",
  "Benefit & Kompensasi",
  "Komitmen & Nilai Perusahaan",
];

const THEME_CATEGORIES = [
  "Kompensasi",
  "Beban Kerja",
  "Atasan",
  "Fasilitas",
  "Pengembangan",
  "Budaya",
  "Lainnya",
];

// Template pertanyaan FGD yang diturunkan langsung dari 6 aspek (25+1 butir) instrumen survei
const SURVEY_BASED_FGD_TEMPLATE = [
  {
    sort_order: 1,
    dimension: "Organisasi",
    target_group_name: "Semua Kelompok",
    core_question:
      "Berdasarkan pengalaman Anda di Yayasan Dar el-Iman, hal apa yang paling membuat Anda merasa bangga atau sebaliknya kurang nyaman bekerja di organisasi ini?",
    probing_notes:
      "Gali butir 1-4: perlakuan organisasi kepada pegawai, rasa bangga menyebut tempat kerja, dan kepuasan menyeluruh.",
    purpose: "Memahami faktor pendorong & penghambat citra serta kepuasan terhadap organisasi",
  },
  {
    sort_order: 2,
    dimension: "Pekerjaan",
    target_group_name: "Semua Kelompok",
    core_question:
      "Apakah jenis tugas, kejelasan ekspektasi kerja, serta sarana/peralatan yang Anda miliki saat ini sudah mendukung kelancaran pekerjaan sehari-hari?",
    probing_notes:
      "Gali butir 5-10: kesesuaian kecakapan dengan tugas, ruang berkreasi, beban kerja, dan ketersediaan alat/sarana kerja.",
    purpose: "Mengidentifikasi kendala operasional, beban tugas, dan kesenjangan sarana kerja",
  },
  {
    sort_order: 3,
    dimension: "Pengembangan Diri & Karir",
    target_group_name: "Semua Kelompok",
    core_question:
      "Bagaimana pandangan Anda mengenai kesempatan berkembang, pelatihan kompetensi, kejelasan jenjang karir/promosi, serta umpan balik berkala dari atasan?",
    probing_notes:
      "Gali butir 11-15: objektivitas promosi, frekuensi pembinaan atasan, dan kebutuhan pelatihan yang paling mendesak.",
    purpose: "Memetakan kebutuhan pelatihan, pola pembinaan atasan, dan keadilan peluang karir",
  },
  {
    sort_order: 4,
    dimension: "Lingkungan Kerja",
    target_group_name: "Semua Kelompok",
    core_question:
      "Bagaimana kualitas kerjasama tim, cara penyelesaian masalah di unit Anda, efektivitas kebijakan/peraturan, serta kenyamanan fasilitas fisik ruang kerja?",
    probing_notes:
      "Gali butir 16-19: dinamika tim, peraturan yang dirasa menghambat/membantu, serta kondisi fisik (penerangan, AC, meja kursi).",
    purpose: "Menemukan isu iklim kerja, kebijakan internal, dan perbaikan fasilitas fisik",
  },
  {
    sort_order: 5,
    dimension: "Benefit & Kompensasi",
    target_group_name: "Semua Kelompok",
    core_question:
      "Apa masukan paling realistis terkait sistem pengupahan, besaran gaji, dan paket benefit (kesehatan, THR, tunjangan/bonus) dibanding tanggung jawab kerja saat ini?",
    probing_notes:
      "Gali butir 20-22: kejelasan skema pengupahan, transparansi komponen gaji, dan prioritas benefit non-tunai.",
    purpose: "Menggali persepsi keadilan kompensasi dan prioritas perbaikan benefit",
  },
  {
    sort_order: 6,
    dimension: "Komitmen & Nilai Perusahaan",
    target_group_name: "Semua Kelompok",
    core_question:
      "Sejauh mana optimisme Anda terhadap masa depan Yayasan serta penerapan tata nilai dan daya juang pegawai di unit kerja Anda?",
    probing_notes:
      "Gali butir 23-25: kesenjangan antara nilai Yayasan dengan praktik harian, serta saran konkret untuk manajemen.",
    purpose: "Mengukur internalisasi nilai Yayasan dan menghimpun usulan perbaikan prioritas",
  },
];

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
        i++;
      } else if (ch === "\n") {
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) rows.push(row);
  }
  return rows;
}

interface FgdGroup {
  id: number;
  code?: string | null;
  name: string;
  level_mapping_desc: string;
  mapped_job_levels?: string | null;
  mapped_levels?: string[];
  matched_employee_count?: number;
  candidates?: EmployeeCandidate[];
  recommendations?: GroupRecommendationResult | null;
  target_participants: number;
  fgd_policy?: string | null;
  alternative_policy?: string | null;
  policy_reason?: string | null;
  merge_with?: string | null;
  session_codes?: string | null;
}

interface JobLevelCount {
  job_level: string;
  cnt: number;
}

interface CoreForSessionEntry {
  session: string;
  sort_order: number;
}

interface FgdQuestion {
  id: number;
  code?: string | null;
  dimension: string;
  module_code?: string | null;
  target_group_id?: number | null;
  group_name: string | null;
  core_question: string;
  probing_notes: string | null;
  purpose: string | null;
  applies_to_sessions?: string | null;
  core_for_sessions?: string | null;
  linked_survey_items?: string | null;
  decision_question?: string | null;
  phase?: string | null;
  sort_order: number;
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface FgdSession {
  id: number;
  group_id: number;
  group_name: string;
  plan_code?: string | null;
  session_date: string;
  session_time: string;
  location: string;
  duration_minutes: number;
  facilitator: string;
  notetaker: string;
  participant_count: number;
  participant_notes_internal?: string | null;
  logistics_needs: string | null;
  invitation_status: string;
  recording_or_doc_path: string | null;
  audio_consent_all?: number;
  status: string;
}

interface FgdNote {
  id: number;
  session_id: number;
  core_question: string | null;
  structured_notes: string;
  created_by: string;
}

interface FgdTheme {
  id: number;
  session_id: number;
  group_name: string;
  theme_category: string;
  frequency: number;
  sticker_count?: number;
  anonymized_quote: string;
  impact_note?: string | null;
  root_cause_note?: string | null;
  proposed_solution?: string | null;
  action_category?: string | null;
  is_strong_theme?: number;
  csi_dimension?: string | null;
  source_type?: string | null;
  team_urgency_score?: number | null;
  consensus_level?: string | null;
  relevance_score?: number | null;
  quote_approved?: number;
  linked_survey_items?: string | null;
}

export default function FgdClient({ user }: { user: ClientUser }) {
  const d2DirtyRef = useRef(false);
  const onD2Dirty = useCallback((dirty: boolean) => {
    d2DirtyRef.current = dirty;
  }, []);
  function izinkanKeluarPanelD2() {
    if (!d2DirtyRef.current) return true;
    if (!window.confirm("Ada isian D1/D2 yang belum disimpan. Tinggalkan isian ini?")) return false;
    d2DirtyRef.current = false;
    return true;
  }
  const [tab, setTab] = useState<
    "protocol" | "plans" | "questions" | "groups" | "sessions" | "themes" | "ai_v2"
  >("protocol");
  const [unlocked, setUnlocked] = useState(false);
  const [groups, setGroups] = useState<FgdGroup[]>([]);
  const [sessionPlans, setSessionPlans] = useState<FgdSessionPlan[]>([]);
  const [protocolConfigs, setProtocolConfigs] = useState<
    FgdProtocolConfigs & { participant_selection?: ParticipantSelectionRule }
  >({});
  const [lockedCountByPlan, setLockedCountByPlan] = useState<Record<string, number>>({});
  const [lockedParticipantsByPlan, setLockedParticipantsByPlan] = useState<
    Record<string, LockedParticipant[]>
  >({});
  const [jobLevels, setJobLevels] = useState<JobLevelCount[]>([]);
  const [questions, setQuestions] = useState<FgdQuestion[]>([]);
  const [sessions, setSessions] = useState<FgdSession[]>([]);
  const [notes, setNotes] = useState<FgdNote[]>([]);
  const [themes, setThemes] = useState<FgdTheme[]>([]);
  const [rankedThemes, setRankedThemes] = useState<RankedThemeItem[]>([]);
  const [rankedThemesV2, setRankedThemesV2] = useState<{
    official: RankingV2Result;
    working: RankingV2Result;
  } | null>(null);
  const [rankedThemesV3, setRankedThemesV3] = useState<{
    official: RankingV3Result;
    working: RankingV3Result;
  } | null>(null);
  const [transcripts, setTranscripts] = useState<FgdTranscriptItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [expandedGroupId, setExpandedGroupId] = useState<number | null>(null);
  const [expandedSessionAccId, setExpandedSessionAccId] = useState<number | null>(null);

  // Edit jadwal sesi state
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [editPlanCode, setEditPlanCode] = useState("");
  const [editGroupId, setEditGroupId] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editLoc, setEditLoc] = useState("");
  const [editDur, setEditDur] = useState("120");
  const [editFac, setEditFac] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editCount, setEditCount] = useState("10");
  const [editLog, setEditLog] = useState("");
  const [editInternal, setEditInternal] = useState("");
  const [editStatus, setEditStatus] = useState("Terjadwal");
  const [sessionExclusions, setSessionExclusions] = useState<Record<number, number[]>>({});
  const [adminUsers, setAdminUsers] = useState<Array<{ id: number; name: string; username: string; role: string }>>([]);
  const [editExcludedUserIds, setEditExcludedUserIds] = useState<number[]>([]);

  // Filter Bank Pertanyaan
  const [qSessionFilter, setQSessionFilter] = useState("ALL");
  const [qModuleFilter, setQModuleFilter] = useState("ALL");
  const [qDimFilter, setQDimFilter] = useState("ALL");
  const [qSearch, setQSearch] = useState("");

  // Form states
  const [qDim, setQDim] = useState(DIMENSIONS[0]);
  const [qGroupId, setQGroupId] = useState("");
  const [qCore, setQCore] = useState("");
  const [qProbe, setQProbe] = useState("");
  const [qPurpose, setQPurpose] = useState("");

  const [gName, setGName] = useState("");
  const [gDesc, setGDesc] = useState("");
  const [gTarget, setGTarget] = useState("7");

  const [sGroupId, setSGroupId] = useState("");
  const [sPlanCode, setSPlanCode] = useState("");
  const [sDate, setSDate] = useState("2026-12-15");
  const [sTime, setSTime] = useState("09:00");
  const [sLoc, setSLoc] = useState("Ruang Rapat Yayasan");
  const [sDur, setSDur] = useState("120");
  const [sFac, setSFac] = useState("Kabag Recruitment & Pengembangan");
  const [sNote, setSNote] = useState("Staf SDM");
  const [sCount, setSCount] = useState("10");
  const [sInternal, setSInternal] = useState("");
  const [sLog, setSLog] = useState("Konsumsi, kartu 3 warna, stiker, formulir persetujuan");

  const [noteSessionId, setNoteSessionId] = useState("");
  const [noteText, setNoteText] = useState("");

  const [tSessionId, setTSessionId] = useState("");
  const [tCat, setTCat] = useState(THEME_CATEGORIES[0]);
  const [tFreq, setTFreq] = useState("1");
  const [tStickers, setTStickers] = useState("0");
  const [tActionCat, setTActionCat] = useState("A");
  const [tQuote, setTQuote] = useState("");
  const [tImpact, setTImpact] = useState("");
  const [tRootCause, setTRootCause] = useState("");
  const [tSolution, setTSolution] = useState("");
  const [tCsiDim, setTCsiDim] = useState(DIMENSIONS[0]);
  const [tSourceType, setTSourceType] = useState<"MANUAL" | "TRANSKRIP" | "TRIANGULASI" | "TRANSKRIP_OBSERVASI" | "KODE_A_PRIORI" | "PESERTA">("MANUAL");
  const [tUrgency, setTUrgency] = useState("3");
  const [tConsensus, setTConsensus] = useState("SEBAGIAN");
  const [showManualThemeForm, setShowManualThemeForm] = useState(false);
  const [selectedThemeSession, setSelectedThemeSession] = useState<number | "ALL" | null>(
    null
  );

  // Edit tema state (khusus ADMIN / SUPER_ADMIN)
  const [editingThemeId, setEditingThemeId] = useState<number | null>(null);
  const [unifiedEditingTheme, setUnifiedEditingTheme] = useState<ThemeEditorItem | null>(null);
  const [editTSessionId, setEditTSessionId] = useState("");
  const [editTCat, setEditTCat] = useState(THEME_CATEGORIES[0]);
  const [editTCsiDim, setEditTCsiDim] = useState(DIMENSIONS[0]);
  const [editTActionCat, setEditTActionCat] = useState("A");
  const [editTStickers, setEditTStickers] = useState("0");
  const [editTFreq, setEditTFreq] = useState("1");
  const [editTConsensus, setEditTConsensus] = useState("SEBAGIAN");
  const [editTUrgency, setEditTUrgency] = useState("3");
  const [editTQuote, setEditTQuote] = useState("");
  const [editTImpact, setEditTImpact] = useState("");
  const [editTRootCause, setEditTRootCause] = useState("");
  const [editTSolution, setEditTSolution] = useState("");
  const [editTLinkedItems, setEditTLinkedItems] = useState("");
  const [editTQuoteApproved, setEditTQuoteApproved] = useState(false);

  const canEdit = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

  const forbiddenMatches = useMemo(() => {
    const text = qCore.trim();
    if (!text || !protocolConfigs.forbidden_patterns?.length) return [];
    return protocolConfigs.forbidden_patterns.filter((fp) => {
      try {
        return new RegExp(fp.pattern, "i").test(text);
      } catch {
        return text.toLowerCase().includes(fp.pattern.toLowerCase());
      }
    });
  }, [qCore, protocolConfigs.forbidden_patterns]);

  const coreCountBySession = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const q of questions) {
      const cores = parseJsonArray<CoreForSessionEntry>(q.core_for_sessions);
      for (const c of cores) {
        counts[c.session] = (counts[c.session] || 0) + 1;
      }
    }
    return counts;
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    const term = qSearch.trim().toLowerCase();
    const list = questions.filter((q) => {
      if (qModuleFilter !== "ALL" && (q.module_code || "") !== qModuleFilter) {
        return false;
      }
      if (qDimFilter !== "ALL" && q.dimension !== qDimFilter) {
        return false;
      }
      if (qSessionFilter !== "ALL") {
        const applies = parseJsonArray<string>(q.applies_to_sessions);
        const cores = parseJsonArray<CoreForSessionEntry>(q.core_for_sessions);
        const matchesSession =
          applies.includes(qSessionFilter) ||
          cores.some((c) => c.session === qSessionFilter);
        if (!matchesSession) return false;
      }
      if (term) {
        const hay = `${q.code || ""} ${q.core_question} ${q.probing_notes || ""} ${q.purpose || ""}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    if (qSessionFilter !== "ALL") {
      return [...list].sort((a, b) => {
        const aCores = parseJsonArray<CoreForSessionEntry>(a.core_for_sessions);
        const bCores = parseJsonArray<CoreForSessionEntry>(b.core_for_sessions);
        const aMatch = aCores.find((c) => c.session === qSessionFilter);
        const bMatch = bCores.find((c) => c.session === qSessionFilter);
        if (aMatch && !bMatch) return -1;
        if (!aMatch && bMatch) return 1;
        if (aMatch && bMatch) return aMatch.sort_order - bMatch.sort_order;
        return a.sort_order - b.sort_order;
      });
    }
    return list;
  }, [questions, qSessionFilter, qModuleFilter, qDimFilter, qSearch]);

  const activeThemeMode: number | "ALL" =
    selectedThemeSession ?? (sessions[0]?.id ?? "ALL");

  const activeThemeSessionObj =
    activeThemeMode !== "ALL"
      ? sessions.find((s) => s.id === activeThemeMode) || null
      : null;

  const displayedThemes = useMemo(() => {
    if (activeThemeMode === "ALL") return themes;
    return themes.filter((t) => t.session_id === activeThemeMode);
  }, [themes, activeThemeMode]);

  const displayedRankedThemes = useMemo<RankedThemeItem[]>(() => {
    if (activeThemeMode === "ALL") return rankedThemes;
    return rankedThemes.filter((rt) =>
      displayedThemes.some(
        (dt) => dt.theme_category.toLowerCase() === rt.theme_category.toLowerCase()
      )
    );
  }, [activeThemeMode, rankedThemes, displayedThemes]);

  const [selectionSeed, setSelectionSeed] = useState("sdm-cus-002-fgd");

  async function loadData(seedOverride?: string) {
    setLoading(true);
    const activeSeed = seedOverride ?? selectionSeed;
    const res = await fetch(`/api/fgd?seed=${encodeURIComponent(activeSeed)}`);
    if (res.ok) {
      const d = await res.json();
      setUnlocked(Boolean(d.fgdExecutionUnlocked));
      setGroups(d.groups || []);
      setSessionPlans(d.sessionPlans || []);
      setProtocolConfigs(d.protocolConfigs || {});
      setLockedCountByPlan(d.lockedCountByPlan || {});
      setLockedParticipantsByPlan(d.lockedParticipantsByPlan || {});
      setJobLevels(d.jobLevels || []);
      setQuestions(d.questions || []);
      setSessions(d.sessions || []);
      setNotes(d.notes || []);
      setThemes(d.themes || []);
      setRankedThemes(d.rankedThemes || []);
      setRankedThemesV2(d.rankedThemesV2 || null);
      setRankedThemesV3(d.rankedThemesV3 || null);
      setTranscripts(d.transcripts || []);
      setSessionExclusions(d.sessionExclusions || {});
      setAdminUsers(d.adminUsers || []);
      if (d.groups?.length && !sGroupId) setSGroupId(String(d.groups[0].id));
      if (d.sessions?.length && !noteSessionId) {
        setNoteSessionId(String(d.sessions[0].id));
        setTSessionId(String(d.sessions[0].id));
      }
      if (selectedThemeSession === null) {
        const list = (d.sessions || []) as FgdSession[];
        if (!canEdit) {
          setSelectedThemeSession("ALL");
        } else {
          const activeFirst =
            list.find((s) => s.status !== "Selesai" && s.status !== "Dibatalkan") ||
            list[0];
          setSelectedThemeSession(activeFirst ? activeFirst.id : "ALL");
        }
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  function startEditTheme(t: FgdTheme) {
    setEditingThemeId(t.id);
    setEditTSessionId(String(t.session_id));
    setEditTCat(
      THEME_CATEGORIES.includes(t.theme_category) ? t.theme_category : THEME_CATEGORIES[0]
    );
    setEditTCsiDim(
      t.csi_dimension && DIMENSIONS.includes(t.csi_dimension) ? t.csi_dimension : DIMENSIONS[0]
    );
    setEditTActionCat(t.action_category || "A");
    setEditTStickers(String(t.sticker_count ?? 0));
    setEditTFreq(String(t.frequency ?? 1));
    setEditTConsensus(t.consensus_level || "SEBAGIAN");
    setEditTUrgency(String(t.team_urgency_score ?? 3));
    setEditTQuote(t.anonymized_quote || "");
    setEditTImpact(t.impact_note || "");
    setEditTRootCause(t.root_cause_note || "");
    setEditTSolution(t.proposed_solution || "");
    setEditTLinkedItems(t.linked_survey_items || "");
    setEditTQuoteApproved(t.quote_approved === 1);
  }

  async function handleSaveEditTheme(e: React.FormEvent) {
    e.preventDefault();
    if (!editingThemeId) return;
    setMsg("");
    const res = await fetch("/api/fgd", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "theme_update",
        id: editingThemeId,
        session_id: Number(editTSessionId),
        theme_category: editTCat,
        csi_dimension: editTCsiDim,
        action_category: editTActionCat,
        sticker_count: Number(editTStickers || 0),
        frequency: Number(editTFreq || 1),
        consensus_level: editTConsensus,
        team_urgency_score: Number(editTUrgency || 3),
        anonymized_quote: editTQuote,
        impact_note: editTImpact || null,
        root_cause_note: editTRootCause || null,
        proposed_solution: editTSolution || null,
        linked_survey_items: editTLinkedItems || null,
        quote_approved: editTQuoteApproved,
        reason: window.prompt("Alasan perubahan tema (wajib, min. 3 karakter):") || "Pembaruan analisis tema oleh Admin SDM",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal memperbarui analisis tema.");
      return;
    }
    setEditingThemeId(null);
    setMsg("Analisis tema kualitatif berhasil diperbarui.");
    loadData();
  }

  async function handleDeleteTheme(t: FgdTheme) {
    const reason = window.prompt(
      `Alasan menghapus tema "${t.theme_category}" dari ${t.group_name} (wajib, min. 3 karakter):`
    );
    if (!reason || reason.trim().length < 3) return;
    setMsg("");
    const res = await fetch(
      `/api/fgd?type=theme&id=${t.id}&reason=${encodeURIComponent(reason.trim())}`,
      { method: "DELETE" }
    );
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal menghapus analisis tema.");
      return;
    }
    if (editingThemeId === t.id) setEditingThemeId(null);
    setMsg("Analisis tema kualitatif berhasil dihapus.");
    loadData();
  }

  async function postFgd(payload: Record<string, unknown>, successMsg: string) {
    setMsg("");
    const res = await fetch("/api/fgd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal menyimpan data FGD.");
      return false;
    }
    setMsg(successMsg);
    loadData();
    return true;
  }

  function findGroupIdForPlan(planCode: string): string {
    const plan = sessionPlans.find((p) => p.code === planCode);
    if (!plan) return sGroupId;
    const matched = groups.find(
      (g) =>
        (g.code && plan.job_group_codes.split(",").includes(g.code)) ||
        (g.session_codes || "").split(",").includes(plan.code)
    );
    return matched ? String(matched.id) : sGroupId;
  }

  async function handleLockParticipants(
    planCode: string,
    participants: RecommendedParticipant[]
  ) {
    await postFgd(
      { type: "lock_participants", plan_code: planCode, participants },
      `Daftar ${participants.length} calon peserta untuk ${planCode} berhasil di-ACC dan dikunci.`
    );
  }

  async function handleUnlockParticipants(planCode: string) {
    await postFgd(
      { type: "unlock_participants", plan_code: planCode },
      `Kunci daftar peserta untuk ${planCode} berhasil dibuka.`
    );
  }

  async function handleUpdateParticipantStatus(id: number, attendance_status: string) {
    setMsg("");
    const res = await fetch("/api/fgd", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "participant_status",
        id,
        attendance_status,
      }),
    });
    if (res.ok) {
      setMsg("Status kehadiran peserta diperbarui.");
      loadData();
    } else {
      const d = await res.json();
      setMsg(d.error || "Gagal memperbarui status kehadiran.");
    }
  }

  function startEditSession(s: FgdSession) {
    setEditingSessionId(s.id);
    setEditPlanCode(s.plan_code || "");
    setEditGroupId(String(s.group_id));
    setEditDate(s.session_date);
    setEditTime(s.session_time);
    setEditLoc(s.location);
    setEditDur(String(s.duration_minutes || 120));
    setEditFac(s.facilitator);
    setEditNote(s.notetaker);
    setEditCount(String(s.participant_count));
    setEditLog(s.logistics_needs || "");
    setEditInternal(s.participant_notes_internal || "");
    setEditStatus(s.status || "Terjadwal");
    setEditExcludedUserIds(sessionExclusions[s.id] || []);
  }

  async function handleSaveEditSession(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSessionId) return;
    setMsg("");
    const res = await fetch("/api/fgd", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "session_update",
        id: editingSessionId,
        plan_code: editPlanCode || null,
        group_id: Number(editGroupId),
        session_date: editDate,
        session_time: editTime,
        location: editLoc,
        duration_minutes: Number(editDur || 120),
        facilitator: editFac,
        notetaker: editNote,
        participant_count: Number(editCount || 10),
        logistics_needs: editLog || null,
        participant_notes_internal: editInternal || null,
        status: editStatus,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal memperbarui jadwal sesi.");
      return;
    }
    await fetch("/api/fgd/session-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "set_exclusions",
        session_id: editingSessionId,
        user_ids: editExcludedUserIds,
        reason: "Konflik kepentingan / pengecualian sesi",
      }),
    });
    setEditingSessionId(null);
    setMsg("Jadwal sesi FGD berhasil diperbarui.");
    loadData();
  }

  async function handleDeleteSession(id: number) {
    if (
      !window.confirm(
        `Hapus jadwal Sesi #${id}? Notulen dan tema yang tertaut pada sesi ini juga akan terhapus.`
      )
    ) {
      return;
    }
    setMsg("");
    const res = await fetch(`/api/fgd?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Gagal menghapus jadwal sesi.");
      return;
    }
    if (editingSessionId === id) setEditingSessionId(null);
    setMsg(`Jadwal Sesi #${id} berhasil dihapus.`);
    loadData();
  }

  function handleDownloadQuestionTemplate() {
    const headers = [
      "urutan",
      "dimensi",
      "target_kelompok",
      "pertanyaan_inti",
      "probing",
      "tujuan",
    ];
    const escapeCell = (val: string | number) =>
      `"${String(val).replace(/"/g, '""')}"`;

    const lines = [
      headers.join(","),
      ...SURVEY_BASED_FGD_TEMPLATE.map((r) =>
        [
          r.sort_order,
          r.dimension,
          r.target_group_name,
          r.core_question,
          r.probing_notes,
          r.purpose,
        ]
          .map(escapeCell)
          .join(",")
      ),
    ];

    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-pertanyaan-fgd.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportQuestionsCsv(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsvRows(text.replace(/^\uFEFF/, ""));
    if (parsed.length < 2) {
      setMsg("Berkas CSV kosong atau hanya berisi header.");
      return;
    }

    const rows = parsed.slice(1).map((cols, idx) => ({
      sort_order: Number(cols[0]) || idx + 1,
      dimension: cols[1] || "Organisasi",
      target_group_name: cols[2] || "",
      core_question: cols[3] || "",
      probing_notes: cols[4] || "",
      purpose: cols[5] || "",
    })).filter((r) => r.core_question);

    await postFgd(
      { type: "import_questions", rows },
      `Berhasil mengimpor ${rows.length} pertanyaan FGD dari CSV.`
    );
    e.target.value = "";
  }

  async function handleLoadSurveyTemplate() {
    await postFgd(
      { type: "import_questions", rows: SURVEY_BASED_FGD_TEMPLATE },
      `Berhasil memuat ${SURVEY_BASED_FGD_TEMPLATE.length} pertanyaan FGD standar (berbasis 6 dimensi & 25 butir survei).`
    );
  }

  async function handleToggleGroupLevel(group: FgdGroup, level: string) {
    const current = group.mapped_levels || [];
    const exists = current.some(
      (l) => l.toLowerCase() === level.toLowerCase()
    );
    const next = exists
      ? current.filter((l) => l.toLowerCase() !== level.toLowerCase())
      : [...current, level];

    const res = await fetch("/api/fgd", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "group_mapping",
        id: group.id,
        mapped_job_levels: next.join(", "),
      }),
    });
    if (res.ok) {
      setMsg(`Padanan level jabatan untuk "${group.name}" diperbarui.`);
      loadData();
    } else {
      const err = await res.json();
      setMsg(err.error || "Gagal memperbarui padanan level.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-[#DCE6EE]">
        <h1 className="text-[24px] font-semibold tracking-tight text-[#25313D]">
          Modul FGD (Focus Group Discussion)
        </h1>
        <p className="text-[13px] text-[#64748B] mt-1">
          Bank pertanyaan per dimensi, pengelompokan level jabatan, pengaturan sesi, notulen terstruktur, dan analisis tema kualitatif.
        </p>
      </div>

      {/* Peringatan Kualitatif & Kerahasiaan */}
      <div className="p-3.5 rounded-[10px] bg-[#EFF4F8] border border-[#D2E0EC] text-[12px] text-[#527DA8] flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
        <div>
          <strong className="font-semibold">Temuan Kualitatif:</strong> Seluruh hasil FGD ditandai sebagai{" "}
          <em>&quot;temuan kualitatif&quot;</em>. Aplikasi tidak menarik kesimpulan kausal otomatis.{" "}
          {!canEdit &&
            "Daftar/identitas peserta FGD disembunyikan untuk peran Pimpinan (hanya menampilkan jumlah peserta)."}
        </div>
      </div>

      {!unlocked && (
        <div className="p-3.5 rounded-[10px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535] flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>
            Pembuatan &amp; pelaksanaan sesi FGD <strong className="font-semibold">terkunci</strong> sampai{" "}
            <strong className="font-semibold">Gerbang C</strong> (Protokol Kerahasiaan) dan{" "}
            <strong className="font-semibold">Gerbang D</strong> (Survei Putaran 1 Ditutup) terpenuhi. Anda tetap dapat menyiapkan bank pertanyaan dan kelompok jabatan.
          </span>
        </div>
      )}

      {msg && (
        <div className="p-3 rounded-[10px] bg-[#EEF6F1] border border-[#D0E6D9] text-[12px] text-[#39835D] font-medium">
          {msg}
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-[10px] border border-[#DCE6EE] bg-[#E5EFF6]/70 p-1">
        {[
          { key: "protocol", label: "Instruksi Kerja & Protokol" },
          { key: "plans", label: `Rencana Sesi (${sessionPlans.length})` },
          { key: "questions", label: `Bank Pertanyaan (${questions.length})` },
          { key: "groups", label: `Kelompok Jabatan (${groups.length})` },
          { key: "sessions", label: `Sesi & Notulen (${sessions.length})` },
          { key: "themes", label: `Analisis Tema (${themes.length})` },
          ...(user.role !== "VISITOR"
            ? [
                {
                  key: "ai_v2",
                  label:
                    user.role === "PIMPINAN"
                      ? "Pengesahan AI 2 Lapis"
                      : "Analisis AI 2 Lapis",
                },
              ]
            : []),
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => {
              if (t.key === tab) return;
              if (tab === "themes" && !izinkanKeluarPanelD2()) return;
              setTab(t.key as typeof tab);
            }}
            className={`px-3 py-1.5 text-[12px] font-medium rounded-[6px] transition-colors cursor-pointer ${
              tab === t.key
                ? "bg-[#FFFFFF] text-[#25313D] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                : "text-[#64748B] hover:text-[#25313D]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="ui-card p-6 text-[13px] text-[#64748B]">
          Memuat data FGD...
        </div>
      ) : (
        <>
          {/* TAB 0A: Instruksi Kerja & Protokol */}
          {tab === "protocol" && (
            <div className="space-y-4">
              {isAdmin && (
                <div className="ui-card p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-[#25313D]">
                      Sinkronisasi Panduan &amp; Bank Soal Standar FGD
                    </p>
                    <p className="text-[12px] text-[#64748B]">
                      Memperbarui protokol, 7 rencana sesi, dan 40 pertanyaan standar tanpa mengubah jadwal, peserta ACC, notulen, maupun data pegawai.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      postFgd(
                        { type: "sync_seed" },
                        "Panduan, rencana sesi, dan bank soal standar FGD berhasil diperbarui."
                      )
                    }
                    className="ui-btn-secondary px-3 py-1.5 text-[12px] shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Perbarui Panduan Standar
                  </button>
                </div>
              )}
              <FgdProtocolTab configs={protocolConfigs} />
            </div>
          )}

          {/* TAB 0B: Rencana Sesi (FGD-1 s.d. FGD-7) */}
          {tab === "plans" && (
            <FgdSessionPlanTab
              plans={sessionPlans}
              groups={groups}
              selectionRule={protocolConfigs.participant_selection}
              coreCountBySession={coreCountBySession}
              lockedCountByPlan={lockedCountByPlan}
              lockedParticipantsByPlan={lockedParticipantsByPlan}
              canEdit={canEdit}
              onReshuffle={() => {
                const nextSeed = `sdm-${Date.now()}`;
                setSelectionSeed(nextSeed);
                loadData(nextSeed);
              }}
              onLockParticipants={handleLockParticipants}
              onUnlockParticipants={handleUnlockParticipants}
              onUpdateParticipantStatus={handleUpdateParticipantStatus}
              onScheduleSession={(plan, matchedGroupId) => {
                setSPlanCode(plan.code);
                if (matchedGroupId) setSGroupId(String(matchedGroupId));
                setSDur(String(plan.duration_minutes || 120));
                setSCount(String(plan.target_main || 10));
                setTab("sessions");
              }}
              onSelectSessionQuestions={(sessionCode) => {
                setQSessionFilter(sessionCode);
                setTab("questions");
              }}
            />
          )}

          {/* TAB 1: Bank Pertanyaan */}
          {tab === "questions" && (
            <div className="space-y-4">
              <div className="ui-card p-5 space-y-3">
                <div>
                  <p className="text-[14px] font-semibold text-[#25313D]">
                    Preview &amp; Unduh Panduan Pertanyaan FGD (PDF)
                  </p>
                  <p className="text-[12px] text-[#64748B] mt-0.5">
                    Pilih sesi rencana (FGD-1 s.d. FGD-7) atau semua level untuk membuka PDF panduan pertanyaan siap cetak (tanpa menyertakan skor survei).
                  </p>
                </div>
                {sessionPlans.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {sessionPlans.map((sp) => (
                      <a
                        key={sp.code}
                        href={`/api/fgd/questions-pdf?sessionCode=${encodeURIComponent(sp.code)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ui-btn-secondary px-3 py-1.5 text-[12px] tabular-nums"
                      >
                        <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                        {sp.code}: {sp.label} ({coreCountBySession[sp.code] || 0} ★)
                      </a>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <a
                    href="/api/fgd/questions-pdf?groupId=all"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn-secondary px-3 py-1.5 text-[12px] tabular-nums"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Semua Level ({questions.length})
                  </a>
                  <a
                    href="/api/fgd/questions-pdf?groupId=survey25"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn-primary px-3 py-1.5 text-[12px]"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Referensi 25 Butir Kuesioner (PDF)
                  </a>
                </div>
              </div>

              {canEdit && (
                <div className="ui-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="text-[14px] font-semibold text-[#25313D]">
                      Template &amp; Impor Pertanyaan FGD (Berbasis Form Survei 6 Dimensi)
                    </p>
                    <p className="text-[12px] text-[#64748B] mt-0.5">
                      Unduh template CSV yang sudah dipetakan dari 25 butir survei, sesuaikan bila perlu, lalu impor ke Bank Pertanyaan.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadQuestionTemplate}
                      className="ui-btn-secondary px-3 py-1.5 text-[12px]"
                    >
                      <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Unduh Template CSV
                    </button>
                    <label className="ui-btn-secondary px-3 py-1.5 text-[12px]">
                      <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Impor CSV
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        onChange={handleImportQuestionsCsv}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleLoadSurveyTemplate}
                      className="ui-btn-primary px-3 py-1.5 text-[12px]"
                    >
                      <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Muat Template 6 Dimensi
                    </button>
                  </div>
                </div>
              )}

              {canEdit && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await postFgd(
                      {
                        type: "question",
                        dimension: qDim,
                        target_group_id: qGroupId || null,
                        core_question: qCore,
                        probing_notes: qProbe,
                        purpose: qPurpose,
                      },
                      "Pertanyaan FGD berhasil ditambahkan."
                    );
                    if (ok) {
                      setQCore("");
                      setQProbe("");
                      setQPurpose("");
                    }
                  }}
                  className="ui-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5"
                >
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dimensi Survei Terkait
                    </label>
                    <select
                      value={qDim}
                      onChange={(e) => setQDim(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      {DIMENSIONS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Kelompok Jabatan Sasaran
                    </label>
                    <select
                      value={qGroupId}
                      onChange={(e) => setQGroupId(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      <option value="">Semua Level Jabatan</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Pertanyaan Inti FGD *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Tuliskan pertanyaan inti yang diajukan ke peserta..."
                      value={qCore}
                      onChange={(e) => setQCore(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  {forbiddenMatches.length > 0 && (
                    <div className="sm:col-span-2 p-3 rounded-[10px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          Peringatan Pola Pertanyaan yang Sebaiknya Dihindari:
                        </p>
                        {forbiddenMatches.map((m, idx) => (
                          <p key={idx}>
                            • Pola <code>&quot;{m.pattern}&quot;</code>: {m.reason}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Pertanyaan Pendalaman (Probing)
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Gali contoh nyata & penyebabnya..."
                      value={qProbe}
                      onChange={(e) => setQProbe(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Tujuan Pertanyaan
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Mengetahui akar masalah dimensi terkait"
                      value={qPurpose}
                      onChange={(e) => setQPurpose(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end pt-2 border-t border-[#E6EEF5]">
                    <button
                      type="submit"
                      className="ui-btn-primary px-4 py-1.5 text-[12px]"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> Tambah Pertanyaan
                    </button>
                  </div>
                </form>
              )}

              <div className="ui-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  value={qSessionFilter}
                  onChange={(e) => setQSessionFilter(e.target.value)}
                  className="ui-input px-3 py-2 text-[12px]"
                >
                  <option value="ALL">Semua Sesi (FGD-1 s.d. FGD-7)</option>
                  {sessionPlans.map((sp) => (
                    <option key={sp.code} value={sp.code}>
                      {sp.code} — {sp.label}
                    </option>
                  ))}
                </select>
                <select
                  value={qModuleFilter}
                  onChange={(e) => setQModuleFilter(e.target.value)}
                  className="ui-input px-3 py-2 text-[12px]"
                >
                  <option value="ALL">Semua Modul</option>
                  <option value="BEN">BEN (Benefit &amp; Kompensasi)</option>
                  <option value="PKR">PKR (Pengembangan &amp; Karir)</option>
                  <option value="LNG">LNG (Lingkungan Kerja)</option>
                  <option value="KBJ">KBJ (Pimpinan Unit C/D)</option>
                  <option value="CADANGAN">CADANGAN (Org/Pekerjaan/Komitmen)</option>
                </select>
                <select
                  value={qDimFilter}
                  onChange={(e) => setQDimFilter(e.target.value)}
                  className="ui-input px-3 py-2 text-[12px]"
                >
                  <option value="ALL">Semua Dimensi</option>
                  {DIMENSIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Cari kode (BEN-01) atau teks..."
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                  className="ui-input px-3 py-2 text-[12px]"
                />
              </div>

              {isAdmin && editingThemeId !== null && (
                <form
                  onSubmit={handleSaveEditTheme}
                  className="ui-card p-5 grid grid-cols-1 sm:grid-cols-4 gap-3.5 border-[#191919] bg-[#F3F8FC]"
                >
                  <div className="sm:col-span-4 flex items-center justify-between gap-2 pb-2 border-b border-[#DCE6EE]">
                    <h3 className="text-[14px] font-semibold text-[#25313D]">
                      Edit Analisis Tema #{editingThemeId}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingThemeId(null)}
                      className="text-[12px] text-[#64748B] hover:text-[#25313D]"
                    >
                      Batal
                    </button>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Sesi FGD
                    </label>
                    <select
                      value={editTSessionId}
                      onChange={(e) => setEditTSessionId(e.target.value)}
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
                      Kategori Tema
                    </label>
                    <select
                      value={editTCat}
                      onChange={(e) => setEditTCat(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      {THEME_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dimensi Survei CSI Terkait
                    </label>
                    <select
                      value={editTCsiDim}
                      onChange={(e) => setEditTCsiDim(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      {DIMENSIONS.map((d) => (
                        <option key={d} value={d}>
                          CSI: {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Golongan Tindak Lanjut (A–D)
                    </label>
                    <select
                      value={editTActionCat}
                      onChange={(e) => setEditTActionCat(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      <option value="A">Golongan A: Kebijakan / Peraturan</option>
                      <option value="B">Golongan B: Prosedur / Komunikasi</option>
                      <option value="C">Golongan C: Anggaran</option>
                      <option value="D">Golongan D: Di Luar Kewenangan SDM</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Jumlah Stiker Dukungan (Voting)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editTStickers}
                      onChange={(e) => setEditTStickers(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Frekuensi Sebutan di Diskusi
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editTFreq}
                      onChange={(e) => setEditTFreq(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Tingkat Konsensus Peserta
                    </label>
                    <select
                      value={editTConsensus}
                      onChange={(e) => setEditTConsensus(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      <option value="MAYORITAS">Konsensus: Mayoritas</option>
                      <option value="SEBAGIAN">Konsensus: Sebagian</option>
                      <option value="TUNGGAL">Konsensus: Tunggal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Urgensi Menurut Tim (1–5)
                    </label>
                    <select
                      value={editTUrgency}
                      onChange={(e) => setEditTUrgency(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      <option value="5">Urgensi Tim: 5 (Sangat Mendesak)</option>
                      <option value="4">Urgensi Tim: 4 (Mendesak)</option>
                      <option value="3">Urgensi Tim: 3 (Sedang)</option>
                      <option value="2">Urgensi Tim: 2 (Rendah)</option>
                      <option value="1">Urgensi Tim: 1 (Awal)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Kutipan Anonim Peserta *
                    </label>
                    <input
                      type="text"
                      required
                      value={editTQuote}
                      onChange={(e) => setEditTQuote(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dampak yang Dirasakan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={editTImpact}
                      onChange={(e) => setEditTImpact(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dugaan Penyebab Menurut Peserta (Opsional)
                    </label>
                    <input
                      type="text"
                      value={editTRootCause}
                      onChange={(e) => setEditTRootCause(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Usulan Solusi Peserta (Opsional)
                    </label>
                    <input
                      type="text"
                      value={editTSolution}
                      onChange={(e) => setEditTSolution(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Butir Survei Terkait (Opsional, mis. Q18, Q19)
                    </label>
                    <input
                      type="text"
                      value={editTLinkedItems}
                      onChange={(e) => setEditTLinkedItems(e.target.value)}
                      placeholder="Q1, Q2, ..."
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end pb-1.5">
                    <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#25313D] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editTQuoteApproved}
                        onChange={(e) => setEditTQuoteApproved(e.target.checked)}
                        className="rounded border-[#D4D4D2]"
                      />
                      Kutipan Disetujui untuk Laporan (`quote_approved`)
                    </label>
                  </div>
                  <div className="sm:col-span-4 flex justify-end gap-2 pt-2 border-t border-[#DCE6EE]">
                    <button
                      type="button"
                      onClick={() => setEditingThemeId(null)}
                      className="px-3.5 py-2 rounded-[9px] border border-[#DCE6EE] bg-white text-[12px] text-[#64748B] hover:text-[#25313D]"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="ui-btn-primary px-4 py-2 text-[12px]"
                    >
                      Simpan Perubahan
                    </button>
                  </div>
                </form>
              )}

              <div className="ui-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px] text-left">
                    <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                      <tr>
                        <th className="py-2.5 px-3.5">Kode &amp; Modul</th>
                        <th className="py-2.5 px-3.5">Dimensi &amp; Butir</th>
                        <th className="py-2.5 px-3.5">Pertanyaan Inti &amp; Probing</th>
                        <th className="py-2.5 px-3.5">Tujuan &amp; Kaitan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EEF5]">
                      {filteredQuestions.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="py-4 px-3.5 text-center text-[12px] text-[#64748B]"
                          >
                            Tidak ada pertanyaan FGD yang sesuai filter.
                          </td>
                        </tr>
                      ) : (
                        filteredQuestions.map((q) => {
                          const cores = parseJsonArray<CoreForSessionEntry>(
                            q.core_for_sessions
                          );
                          const coreMatch =
                            qSessionFilter !== "ALL"
                              ? cores.find((c) => c.session === qSessionFilter)
                              : null;
                          return (
                            <tr key={q.id} className="hover:bg-[#F3F8FC] transition-colors">
                              <td className="py-3 px-3.5 text-[12px] whitespace-nowrap align-top">
                                <div className="flex flex-col gap-1">
                                  <span className="font-mono font-semibold text-[#25313D]">
                                    {q.code || `#${q.id}`}
                                  </span>
                                  {q.module_code && (
                                    <span className="inline-flex w-fit px-1.5 py-0.5 rounded bg-[#F3F8FC] border border-[#DCE6EE] text-[10px] font-medium text-[#64748B]">
                                      Modul {q.module_code}
                                    </span>
                                  )}
                                  {coreMatch && (
                                    <span className="inline-flex w-fit px-1.5 py-0.5 rounded bg-[#4089B8] text-white text-[10px] font-medium">
                                      ★ Inti #{coreMatch.sort_order}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3.5 text-[12px] whitespace-nowrap align-top">
                                <p className="font-medium text-[#25313D]">{q.dimension}</p>
                                <p className="text-[11px] text-[#64748B] mt-0.5">
                                  {q.group_name || "Semua Kelompok"}
                                </p>
                                {q.linked_survey_items && (
                                  <p className="text-[11px] font-mono text-[#64748B] mt-0.5">
                                    Butir: {q.linked_survey_items}
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-3.5 min-w-[260px] align-top">
                                <p className="font-medium text-[#25313D]">
                                  {q.core_question}
                                </p>
                                {q.probing_notes && (
                                  <p className="text-[12px] text-[#64748B] mt-1">
                                    Probing: {q.probing_notes}
                                  </p>
                                )}
                                {cores.length > 0 && qSessionFilter === "ALL" && (
                                  <p className="text-[11px] text-[#64748B] mt-1">
                                    ★ Inti di:{" "}
                                    {cores.map((c) => c.session).join(", ")}
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-3.5 text-[12px] text-[#64748B] align-top">
                                <p>{q.purpose || "-"}</p>
                                {q.decision_question && (
                                  <p className="text-[11px] text-[#25313D] mt-1">
                                    Keputusan: {q.decision_question}
                                  </p>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Kelompok Level Jabatan */}
          {tab === "groups" && (
            <div className="space-y-4">
              {isAdmin && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await postFgd(
                      {
                        type: "group",
                        name: gName,
                        level_mapping_desc: gDesc,
                        target_participants: Number(gTarget || 7),
                      },
                      "Kelompok jabatan FGD ditambahkan."
                    );
                    if (ok) {
                      setGName("");
                      setGDesc("");
                    }
                  }}
                  className="ui-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3.5"
                >
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Nama Kelompok FGD *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Guru / Wali Kelas"
                      value={gName}
                      onChange={(e) => setGName(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Pemetaan Level Jabatan *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Level G - Guru"
                      value={gDesc}
                      onChange={(e) => setGDesc(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Target Peserta per Sesi (4–15)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={4}
                        max={15}
                        value={gTarget}
                        onChange={(e) => setGTarget(e.target.value)}
                        className="ui-input w-24 px-3 py-2 text-[13px] tabular-nums"
                      />
                      <button
                        type="submit"
                        className="ui-btn-primary flex-1 px-3 py-2 text-[12px]"
                      >
                        Tambah Kelompok
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {jobLevels.length > 0 && (
                <div className="ui-card p-4 bg-[#FFFFFF]">
                  <p className="text-[12px] font-medium text-[#25313D] mb-2.5">
                    Level Jabatan Terdata di Database Pegawai (klik chip pada kartu di bawah untuk memadankan):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {jobLevels.map((jl) => (
                      <span
                        key={jl.job_level}
                        className="px-2.5 py-1 rounded-[6px] text-[12px] bg-[#F3F8FC] border border-[#DCE6EE] text-[#64748B] tabular-nums"
                      >
                        <strong className="font-medium text-[#25313D]">{jl.job_level}</strong> ({jl.cnt})
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="ui-card p-5 space-y-3"
                  >
                    <div className="flex justify-between items-start gap-2">
                      <h3 className="text-[14px] font-semibold text-[#25313D]">
                        {g.name}
                      </h3>
                      <div className="flex flex-wrap gap-1.5 justify-end shrink-0">
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9] font-medium tabular-nums">
                          Usulan: {g.target_participants} orang
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#F3F8FC] text-[#25313D] border border-[#DCE6EE] font-medium tabular-nums">
                          DB: {g.matched_employee_count || 0} pegawai
                        </span>
                      </div>
                    </div>
                    <p className="text-[12px] text-[#64748B]">
                      Pemetaan: {g.level_mapping_desc}
                    </p>
                    {jobLevels.length > 0 && (
                      <div className="pt-3 border-t border-[#E6EEF5] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-medium text-[#64748B]">
                            Padanan Level Database:
                          </p>
                          {canEdit && (g.candidates?.length || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGroupId(
                                  expandedGroupId === g.id ? null : g.id
                                )
                              }
                              className="text-[11px] font-medium text-[#25313D] hover:underline cursor-pointer"
                            >
                              {expandedGroupId === g.id
                                ? "Tutup Saran & Daftar Pegawai"
                                : `Lihat Saran & Pegawai (${g.candidates?.length})`}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {jobLevels.map((jl) => {
                            const active = (g.mapped_levels || []).some(
                              (m) =>
                                m.toLowerCase() === jl.job_level.toLowerCase()
                            );
                            return (
                              <button
                                key={jl.job_level}
                                type="button"
                                disabled={!isAdmin}
                                onClick={() =>
                                  handleToggleGroupLevel(g, jl.job_level)
                                }
                                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                                  active
                                    ? "bg-[#4089B8] text-white border-[#4089B8]"
                                    : "bg-[#F3F8FC] text-[#64748B] border-[#DCE6EE] hover:bg-[#E5EFF6]/70 hover:text-[#25313D]"
                                } ${isAdmin ? "cursor-pointer" : "cursor-default"}`}
                              >
                                {jl.job_level}
                              </button>
                            );
                          })}
                        </div>
                        {expandedGroupId === g.id &&
                          canEdit &&
                          g.candidates &&
                          g.candidates.length > 0 && (
                            <FgdGroupCandidatesPanel
                              groupName={g.name}
                              candidates={g.candidates}
                              recommendations={g.recommendations}
                              onReshuffle={() => {
                                const nextSeed = `sdm-${Date.now()}`;
                                setSelectionSeed(nextSeed);
                                loadData(nextSeed);
                              }}
                            />
                          )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: Sesi & Notulen */}
          {tab === "sessions" && (
            <div className="space-y-4">
              {canEdit && unlocked && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await postFgd(
                      {
                        type: "session",
                        group_id: Number(sGroupId),
                        plan_code: sPlanCode || null,
                        session_date: sDate,
                        session_time: sTime,
                        location: sLoc,
                        duration_minutes: Number(sDur),
                        facilitator: sFac,
                        notetaker: sNote,
                        participant_count: Number(sCount),
                        participant_notes_internal: sInternal,
                        logistics_needs: sLog,
                      },
                      "Sesi FGD berhasil dijadwalkan."
                    );
                  }}
                  className="ui-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3.5"
                >
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Rencana Sesi
                    </label>
                    <select
                      value={sPlanCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setSPlanCode(code);
                        if (code) {
                          const matchedId = findGroupIdForPlan(code);
                          if (matchedId) setSGroupId(matchedId);
                          const plan = sessionPlans.find((p) => p.code === code);
                          if (plan) {
                            setSDur(String(plan.duration_minutes || 120));
                            setSCount(String(plan.target_main || 10));
                          }
                        }
                      }}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    >
                      <option value="">Pilih Rencana Sesi (FGD-1 s.d. FGD-7)</option>
                      {sessionPlans.map((sp) => (
                        <option key={sp.code} value={sp.code}>
                          {sp.code} — {sp.label}
                          {lockedCountByPlan[sp.code]
                            ? ` [ACC: ${lockedCountByPlan[sp.code]}]`
                            : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Kelompok Level Jabatan
                    </label>
                    <select
                      value={sGroupId}
                      onChange={(e) => setSGroupId(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    >
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Tanggal Pelaksanaan
                    </label>
                    <input
                      type="date"
                      value={sDate}
                      onChange={(e) => setSDate(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Jam Mulai
                    </label>
                    <input
                      type="time"
                      value={sTime}
                      onChange={(e) => setSTime(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Lokasi / Ruangan
                    </label>
                    <input
                      type="text"
                      placeholder="Lokasi"
                      value={sLoc}
                      onChange={(e) => setSLoc(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Fasilitator (Bukan Atasan/Payroll)
                    </label>
                    <input
                      type="text"
                      placeholder="Fasilitator"
                      value={sFac}
                      onChange={(e) => setSFac(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Notulis
                    </label>
                    <input
                      type="text"
                      placeholder="Notulis"
                      value={sNote}
                      onChange={(e) => setSNote(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Target Jumlah Peserta
                    </label>
                    <input
                      type="number"
                      placeholder="Jumlah Peserta (Target 10)"
                      value={sCount}
                      onChange={(e) => setSCount(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Kebutuhan Logistik
                    </label>
                    <input
                      type="text"
                      placeholder="Kebutuhan (konsumsi, ruang, alat)"
                      value={sLog}
                      onChange={(e) => setSLog(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Catatan Peserta Internal SDM (tersembunyi dari Pimpinan)
                    </label>
                    <input
                      type="text"
                      placeholder="Misal: penggantian peserta uzur syar'i, catatan ruang terpisah ikhwan/akhwat..."
                      value={sInternal}
                      onChange={(e) => setSInternal(e.target.value)}
                      className="ui-input w-full px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E6EEF5]">
                    {sPlanCode && (
                      <span
                        className={`text-[12px] font-medium ${
                          lockedCountByPlan[sPlanCode]
                            ? "text-[#39835D]"
                            : "text-[#B98535]"
                        }`}
                      >
                        {lockedCountByPlan[sPlanCode]
                          ? `✓ ${lockedCountByPlan[sPlanCode]} calon peserta ${sPlanCode} sudah di-ACC & dikunci di Rencana Sesi.`
                          : `Info: Calon peserta ${sPlanCode} belum di-ACC/dikunci di tab Rencana Sesi.`}
                      </span>
                    )}
                    <button
                      type="submit"
                      className="ui-btn-primary px-4 py-2 text-[12px] ml-auto"
                    >
                      Jadwalkan Sesi FGD
                    </button>
                  </div>
                </form>
              )}

              {isAdmin && sessions.some((s) => Boolean((s as { is_simulation?: number }).is_simulation)) && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm("Peringatan 1/2: Bersihkan seluruh sesi dan tema FGD berstatus SIMULASI?")) return;
                      const typed = window.prompt("Konfirmasi 2/2: Ketik HAPUS SIMULASI untuk melanjutkan:");
                      if (typed !== "HAPUS SIMULASI") return;
                      const res = await fetch("/api/fgd", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          type: "cleanup_simulation",
                          confirmText: typed,
                          reason: "Pembersihan data simulasi oleh Admin SDM",
                        }),
                      });
                      const d = await res.json();
                      setMsg(res.ok ? "Data simulasi berhasil dibersihkan." : d.error || "Gagal membersihkan data simulasi.");
                      if (res.ok) loadData();
                    }}
                    className="px-3 py-1.5 rounded-[9px] border border-[#EED3D3] bg-[#FEF2F2] text-[#9B2C2C] text-[12px] font-medium hover:bg-[#FDE8E8]"
                  >
                    Bersihkan Data Simulasi
                  </button>
                </div>
              )}

              <div className="space-y-3">
                {sessions.length === 0 ? (
                  <div className="ui-card p-5 text-[12px] text-[#64748B]">
                    Belum ada sesi FGD yang dijadwalkan.
                  </div>
                ) : (
                  sessions.map((s) => {
                    const isEditing = editingSessionId === s.id;
                    const accList = s.plan_code
                      ? lockedParticipantsByPlan[s.plan_code] || []
                      : [];
                    const isAccOpen = expandedSessionAccId === s.id;
                    return (
                      <div key={s.id} className="ui-card p-5 space-y-2.5">
                        {isEditing ? (
                          <form
                            onSubmit={handleSaveEditSession}
                            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                          >
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Rencana Sesi
                              </label>
                              <select
                                value={editPlanCode}
                                onChange={(e) => {
                                  const code = e.target.value;
                                  setEditPlanCode(code);
                                  if (code) {
                                    const matchedId = findGroupIdForPlan(code);
                                    if (matchedId) setEditGroupId(matchedId);
                                  }
                                }}
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              >
                                <option value="">Tanpa Kode Rencana</option>
                                {sessionPlans.map((sp) => (
                                  <option key={sp.code} value={sp.code}>
                                    {sp.code} — {sp.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Kelompok Level Jabatan
                              </label>
                              <select
                                value={editGroupId}
                                onChange={(e) => setEditGroupId(e.target.value)}
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              >
                                {groups.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Status Sesi
                              </label>
                              <select
                                value={editStatus}
                                onChange={(e) => setEditStatus(e.target.value)}
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              >
                                <option value="Terjadwal">Terjadwal</option>
                                <option value="Berlangsung">Berlangsung</option>
                                <option value="Selesai">Selesai</option>
                                <option value="Dibatalkan">Dibatalkan</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Tanggal Pelaksanaan
                              </label>
                              <input
                                type="date"
                                value={editDate}
                                onChange={(e) => setEditDate(e.target.value)}
                                className="ui-input w-full px-3 py-2 text-[12px] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Jam Mulai
                              </label>
                              <input
                                type="time"
                                value={editTime}
                                onChange={(e) => setEditTime(e.target.value)}
                                className="ui-input w-full px-3 py-2 text-[12px] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Durasi (menit)
                              </label>
                              <input
                                type="number"
                                value={editDur}
                                onChange={(e) => setEditDur(e.target.value)}
                                placeholder="Durasi (menit)"
                                className="ui-input w-full px-3 py-2 text-[12px] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Lokasi / Ruangan
                              </label>
                              <input
                                type="text"
                                value={editLoc}
                                onChange={(e) => setEditLoc(e.target.value)}
                                placeholder="Lokasi"
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Fasilitator
                              </label>
                              <input
                                type="text"
                                value={editFac}
                                onChange={(e) => setEditFac(e.target.value)}
                                placeholder="Fasilitator"
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Notulis
                              </label>
                              <input
                                type="text"
                                value={editNote}
                                onChange={(e) => setEditNote(e.target.value)}
                                placeholder="Notulis"
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Target Jumlah Peserta
                              </label>
                              <input
                                type="number"
                                value={editCount}
                                onChange={(e) => setEditCount(e.target.value)}
                                placeholder="Jumlah Peserta"
                                className="ui-input w-full px-3 py-2 text-[12px] tabular-nums"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Kebutuhan Logistik
                              </label>
                              <input
                                type="text"
                                value={editLog}
                                onChange={(e) => setEditLog(e.target.value)}
                                placeholder="Kebutuhan logistik"
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                Catatan Peserta Internal SDM (tersembunyi dari Pimpinan)
                              </label>
                              <input
                                type="text"
                                value={editInternal}
                                onChange={(e) => setEditInternal(e.target.value)}
                                placeholder="Catatan Peserta Internal SDM"
                                className="ui-input w-full px-3 py-2 text-[12px]"
                              />
                            </div>
                            {adminUsers.length > 0 && (
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                                  Daftar Pengecualian Sesi (opsional — kosong berarti semua Admin dapat mengakses)
                                </label>
                                <div className="flex flex-wrap gap-2 p-2 border border-[#E6EEF5] rounded bg-[#F3F8FC]">
                                  {adminUsers.map((au) => {
                                    const checked = editExcludedUserIds.includes(au.id);
                                    return (
                                      <label
                                        key={au.id}
                                        className="inline-flex items-center gap-1.5 text-[11px] text-[#333] cursor-pointer px-2 py-1 rounded bg-white border border-[#E5E5E0]"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) => {
                                            if (e.target.checked) {
                                              setEditExcludedUserIds((prev) =>
                                                prev.includes(au.id) ? prev : [...prev, au.id]
                                              );
                                            } else {
                                              setEditExcludedUserIds((prev) =>
                                                prev.filter((uid) => uid !== au.id)
                                              );
                                            }
                                          }}
                                        />
                                        <span>{au.name} ({au.username})</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            <div className="sm:col-span-3 flex justify-end gap-2 pt-2 border-t border-[#E6EEF5]">
                              <button
                                type="button"
                                onClick={() => setEditingSessionId(null)}
                                className="ui-btn-secondary px-3 py-1.5 text-[12px]"
                              >
                                Batal
                              </button>
                              <button
                                type="submit"
                                className="ui-btn-primary px-3 py-1.5 text-[12px]"
                              >
                                Simpan Perubahan
                              </button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <div className="flex flex-wrap justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  {s.plan_code && (
                                    <span className="px-2 py-0.5 rounded bg-[#4089B8] text-white text-[11px] font-mono">
                                      {s.plan_code}
                                    </span>
                                  )}
                                  <h3 className="text-[14px] font-semibold text-[#25313D]">
                                    Sesi #{s.id}: {s.group_name}
                                  </h3>
                                  {canEdit && s.plan_code && accList.length > 0 && (
                                    <span className="px-2 py-0.5 rounded bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9] text-[10px] font-medium">
                                      ✓ {accList.length} Peserta Di-ACC
                                    </span>
                                  )}
                                  {Boolean((s as { is_simulation?: number }).is_simulation) && (
                                    <span className="px-2 py-0.5 rounded bg-[#FEF2F2] text-[#9B2C2C] border border-[#EED3D3] text-[10px] font-semibold">
                                      SIMULASI
                                    </span>
                                  )}
                                  {Boolean((s as { schedule_transcript_warning?: boolean }).schedule_transcript_warning) && (
                                    <span className="px-2 py-0.5 rounded bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2] text-[10px] font-medium">
                                      ⚠ Terjadwal tapi sudah punya transkrip
                                    </span>
                                  )}
                                </div>
                                <p className="text-[12px] text-[#64748B] mt-0.5 tabular-nums">
                                  {s.session_date} ({s.session_time}, {s.duration_minutes}{" "}
                                  menit) • {s.location}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 self-start">
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#E5EFF6] text-[#25313D] tabular-nums">
                                  {s.status} • {s.participant_count} Peserta
                                </span>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const nextSim = !Boolean((s as { is_simulation?: number }).is_simulation);
                                      await fetch("/api/fgd", {
                                        method: "PATCH",
                                        headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({
                                          type: "session_simulation",
                                          id: s.id,
                                          is_simulation: nextSim,
                                        }),
                                      });
                                      loadData();
                                    }}
                                    className="ui-btn-secondary px-2 py-1 text-[11px]"
                                    title="Toggle status simulasi sesi"
                                  >
                                    {Boolean((s as { is_simulation?: number }).is_simulation) ? "Jadikan Nyata" : "Tandai Simulasi"}
                                  </button>
                                )}
                                {canEdit && unlocked && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => startEditSession(s)}
                                      className="ui-btn-secondary px-2 py-1 text-[11px]"
                                      title="Edit Jadwal"
                                    >
                                      <Pencil className="w-3 h-3" strokeWidth={1.75} />
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteSession(s.id)}
                                      className="ui-btn-secondary px-2 py-1 text-[11px] text-[#B42318] hover:border-[#B42318]"
                                      title="Hapus Jadwal"
                                    >
                                      <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                                      Hapus
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            <p className="text-[12px] text-[#64748B]">
                              Fasilitator: {s.facilitator} • Notulis: {s.notetaker} •
                              Kebutuhan: {s.logistics_needs || "-"}
                            </p>
                            {canEdit && s.participant_notes_internal && (
                              <p className="text-[12px] text-[#B98535] bg-[#FAF4E8] p-2.5 rounded-[9px] border border-[#EDE0C2]">
                                Catatan Peserta Internal SDM:{" "}
                                {s.participant_notes_internal}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              {canEdit && s.plan_code && accList.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSessionAccId(
                                      isAccOpen ? null : s.id
                                    )
                                  }
                                  className="ui-btn-secondary px-2.5 py-1 text-[11px]"
                                >
                                  {isAccOpen
                                    ? "Tutup Peserta ACC"
                                    : `Lihat Peserta ACC (${accList.length})`}
                                </button>
                              )}
                              {s.recording_or_doc_path && (
                                <a
                                  href={s.recording_or_doc_path}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#25313D] hover:underline"
                                >
                                  Rekaman / Dokumen <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {canEdit && unlocked && (
                                <span className="text-[11px] text-[#64748B] bg-[#F3F8FC] px-2.5 py-1 rounded-[6px] border border-[#DCE6EE]">
                                  Unggah rekaman dinonaktifkan — simpan rekaman audio hanya di folder terbatas Bidang SDM dengan kerahasiaan terjaga.
                                </span>
                              )}
                            </div>
                            {isAccOpen && canEdit && accList.length > 0 && (
                              <div className="mt-2 max-h-60 overflow-y-auto border border-[#DCE6EE] rounded-[9px]">
                                <table className="w-full text-[11px] text-left">
                                  <thead className="bg-[#F3F8FC] text-[#64748B] sticky top-0 border-b border-[#DCE6EE]">
                                    <tr>
                                      <th className="py-1.5 px-2">Slot</th>
                                      <th className="py-1.5 px-2">NIP &amp; Nama</th>
                                      <th className="py-1.5 px-2">Unit</th>
                                      <th className="py-1.5 px-2">Kehadiran</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#E6EEF5]">
                                    {accList.map((p) => (
                                      <tr key={p.id}>
                                        <td className="py-1.5 px-2 whitespace-nowrap">
                                          <span
                                            className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                              p.slot_type === "UTAMA"
                                                ? "bg-[#4089B8] text-white"
                                                : "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                                            }`}
                                          >
                                            {p.slot_type === "UTAMA"
                                              ? `Utama #${p.slot_number}`
                                              : `Cadangan #${p.slot_number}`}
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-2">
                                          <span className="font-medium text-[#25313D]">{p.nama}</span>{" "}
                                          <span className="font-mono text-[#64748B]">({p.nip})</span>
                                        </td>
                                        <td className="py-1.5 px-2 text-[#64748B]">{p.unit_name}</td>
                                        <td className="py-1.5 px-2">
                                          <select
                                            value={p.attendance_status}
                                            onChange={(e) =>
                                              handleUpdateParticipantStatus(p.id, e.target.value)
                                            }
                                            className="ui-input px-2 py-0.5 text-[11px] w-auto min-w-[105px]"
                                          >
                                            <option value="TERPILIH">Terpilih</option>
                                            <option value="HADIR">Hadir</option>
                                            <option value="BERHALANGAN">Berhalangan</option>
                                          </select>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {activeThemeMode !== "ALL" && canEdit && unlocked && sessions.length > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await postFgd(
                      {
                        type: "note",
                        session_id: Number(noteSessionId),
                        structured_notes: noteText,
                      },
                      "Notulen terstruktur disimpan."
                    );
                    if (ok) setNoteText("");
                  }}
                  className="ui-card p-5 space-y-3"
                >
                  <h3 className="text-[14px] font-semibold text-[#25313D]">
                    Catat Notulen Terstruktur
                  </h3>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Pilih Sesi FGD
                    </label>
                    <select
                      value={noteSessionId}
                      onChange={(e) => setNoteSessionId(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      {sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          Sesi #{s.id} — {s.group_name} ({s.session_date})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Ringkasan Notulen Diskusi Terstruktur *
                    </label>
                    <textarea
                      required
                      rows={3}
                      placeholder="Tuliskan ringkasan poin diskusi terstruktur tanpa menyebut nama peserta..."
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="ui-btn-primary px-4 py-2 text-[12px]"
                  >
                    Simpan Notulen
                  </button>
                </form>
              )}

              {notes.length > 0 && (
                <div className="ui-card p-5 space-y-2.5">
                  <h3 className="text-[14px] font-semibold text-[#25313D]">
                    Daftar Notulen FGD
                  </h3>
                  {notes.map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-[10px] bg-[#F3F8FC] border border-[#DCE6EE] text-[12px] text-[#25313D]"
                    >
                      <span className="font-semibold">Sesi #{n.session_id}</span>{" "}
                      <span className="text-[#64748B]">({n.created_by}):</span> {n.structured_notes}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Analisis Tema Kualitatif */}
          {tab === "themes" && (
            <div className="space-y-4">
              {/* Pilihan Kotak Per Sesi & Ringkasan Gabungan */}
              <div className="ui-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-semibold text-[#25313D]">
                      Pilih Sesi FGD atau Ringkasan Gabungan
                    </h3>
                    <p className="text-[11px] text-[#64748B]">
                      Klik kotak sesi untuk fokus pada satu sesi saja (sesi selesai tetap bisa dibuka kapan saja), atau pilih Ringkasan Gabungan untuk rekap seluruh sesi.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {sessions.map((s) => {
                    const isSelected = activeThemeMode === s.id;
                    const sThemesCount = themes.filter((t) => t.session_id === s.id).length;
                    const hasTranscript = transcripts.some((tr) => tr.session_id === s.id);
                    const isDone = s.status === "Selesai" || s.status === "Dibatalkan";

                    return (
                      <button
                        key={s.id}
                        type="button"
                        data-testid={`fgd-session-${s.id}`}
                        onClick={() => {
                          if (activeThemeMode === s.id) return;
                          if (!izinkanKeluarPanelD2()) return;
                          setSelectedThemeSession(s.id);
                          setTSessionId(String(s.id));
                        }}
                        className={`text-left p-3 rounded-[10px] border transition-all ${
                          isSelected
                            ? "border-[#191919] bg-[#191919] text-white shadow-sm"
                            : isDone
                            ? "border-[#DCE6EE] bg-[#F3F8FC] text-[#64748B] hover:border-[#191919]"
                            : "border-[#DCE6EE] bg-white text-[#25313D] hover:border-[#191919]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[12px] font-semibold truncate">
                            {s.plan_code ? `${s.plan_code} — ` : ""}Sesi #{s.id}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                              isSelected
                                ? "bg-white/15 text-white"
                                : isDone
                                ? "bg-[#E7E7E5] text-[#555555]"
                                : "bg-[#EAF3EE] text-[#2F6F4E]"
                            }`}
                          >
                            {s.status}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] truncate mt-0.5 ${
                            isSelected ? "text-white/80" : "text-[#64748B]"
                          }`}
                        >
                          {s.group_name} ({s.session_date})
                        </p>
                        <div
                          className={`mt-2 pt-1.5 border-t flex items-center justify-between text-[10px] ${
                            isSelected
                              ? "border-white/15 text-white/90"
                              : "border-[#E6EEF5] text-[#64748B]"
                          }`}
                        >
                          <span>{sThemesCount} tema</span>
                          <span>
                            {hasTranscript ? "Transkrip ✓" : "Belum ada transkrip"}
                          </span>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      if (activeThemeMode === "ALL") return;
                      if (!izinkanKeluarPanelD2()) return;
                      setSelectedThemeSession("ALL");
                    }}
                    className={`text-left p-3 rounded-[10px] border transition-all ${
                      activeThemeMode === "ALL"
                        ? "border-[#B98535] bg-[#FAF4E8] text-[#25313D] ring-1 ring-[#B98535]"
                        : "border-[#EDE0C2] bg-[#FFFCF5] text-[#25313D] hover:border-[#B98535]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[12px] font-semibold text-[#25313D]">
                        Ringkasan Gabungan
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#B98535] text-white">
                        Semua Sesi
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5">
                      Gabungkan &amp; bandingkan temuan lintas sesi
                    </p>
                    <div className="mt-2 pt-1.5 border-t border-[#EDE0C2] flex items-center justify-between text-[10px] text-[#8E6220]">
                      <span>{sessions.length} sesi</span>
                      <span>{themes.length} total tema</span>
                    </div>
                  </button>
                </div>
              </div>

              {activeThemeSessionObj && (
                <FgdD2PanelCard
                  key={activeThemeSessionObj.id}
                  sessionId={activeThemeSessionObj.id}
                  sessionLabel={`${activeThemeSessionObj.plan_code ? `${activeThemeSessionObj.plan_code} — ` : ""}Sesi #${activeThemeSessionObj.id} (${activeThemeSessionObj.group_name})`}
                  defaultParticipants={activeThemeSessionObj.participant_count ?? 0}
                  canEdit={canEdit}
                  onNotify={(text) => setMsg(text)}
                  onDirtyChange={onD2Dirty}
                />
              )}

              <FgdTranscriptAnalysisPanel
                activeSessionId={activeThemeMode}
                activeSessionLabel={
                  activeThemeSessionObj
                    ? `${activeThemeSessionObj.plan_code ? `${activeThemeSessionObj.plan_code} — ` : ""}Sesi #${activeThemeSessionObj.id} (${activeThemeSessionObj.group_name})`
                    : undefined
                }
                sessions={sessions}
                transcripts={transcripts}
                rankedThemes={displayedRankedThemes}
                rankedThemesV2={rankedThemesV2}
                rankedThemesV3={rankedThemesV3}
                canEdit={canEdit}
                unlocked={unlocked}
                onRefresh={() => loadData()}
                onNotify={(text) => setMsg(text)}
                onGoToSessions={() => {
                  if (!izinkanKeluarPanelD2()) return;
                  setTab("sessions");
                }}
                onApplyCandidate={(cand: AppliedThemeCandidate) => {
                  setTSessionId(cand.session_id);
                  setTCat(
                    THEME_CATEGORIES.includes(cand.theme_category)
                      ? cand.theme_category
                      : THEME_CATEGORIES[0]
                  );
                  setTCsiDim(
                    DIMENSIONS.includes(cand.csi_dimension)
                      ? cand.csi_dimension
                      : DIMENSIONS[0]
                  );
                  setTFreq(cand.frequency || "1");
                  setTActionCat(cand.action_category || "A");
                  setTQuote(cand.anonymized_quote || "");
                  setTSolution(cand.proposed_solution || "");
                  setTUrgency(cand.team_urgency_score || "3");
                  setTConsensus(cand.consensus_level || "SEBAGIAN");
                  setTSourceType(cand.source_type);
                  setShowManualThemeForm(true);
                  setMsg(
                    `Kandidat tema "${cand.theme_category}" dimuat ke form pengkodean opsional. Lengkapi jumlah stiker dukungan lalu klik Simpan Kode Tema.`
                  );
                  const el = document.getElementById("fgd-theme-coding-form");
                  el?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
              />

              {activeThemeMode !== "ALL" && canEdit && !loading && activeThemeSessionObj && (
                <FgdReviewLoader canRead={canEdit} executionUnlocked={unlocked} key={activeThemeSessionObj.id} sessionId={activeThemeSessionObj.id} />
              )}

              {activeThemeMode !== "ALL" && canEdit && unlocked && sessions.length > 0 && (
                <div className="ui-card overflow-hidden">
                  <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 bg-[#F3F8FC]">
                    <div>
                      <h3 className="text-[14px] font-semibold text-[#25313D]">
                        Form Pengkodean Tema Manual &amp; Kutipan Anonim{" "}
                        <span className="ml-1 px-2 py-0.5 rounded text-[10px] font-medium bg-[#F3F8FC] border border-[#DCE6EE] text-[#64748B]">
                          Opsional (Pelengkap)
                        </span>
                      </h3>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Tema dari transkrip sudah otomatis masuk ke Peringkat &amp; Matriks Tema. Gunakan form ini hanya jika ingin menambah temuan manual di luar transkrip.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowManualThemeForm((v) => !v)}
                      className="px-3 py-1.5 rounded-[9px] border border-[#DCE6EE] bg-white text-[12px] font-medium text-[#25313D] hover:border-[#191919] transition-colors"
                    >
                      {showManualThemeForm ? "Tutup Form Manual" : "+ Tambah Tema Manual"}
                    </button>
                  </div>
                  {showManualThemeForm && (
                <form
                  id="fgd-theme-coding-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await postFgd(
                      {
                        type: "theme",
                        session_id: Number(tSessionId),
                        theme_category: tCat,
                        csi_dimension: tCsiDim,
                        source_type: tSourceType,
                        team_urgency_score: Number(tUrgency || 3),
                        consensus_level: tConsensus,
                        frequency: Number(tFreq),
                        sticker_count: Number(tStickers || 0),
                        action_category: tActionCat,
                        anonymized_quote: tQuote,
                        impact_note: tImpact || null,
                        root_cause_note: tRootCause || null,
                        proposed_solution: tSolution || null,
                      },
                      "Tema kualitatif & kutipan anonim ditambahkan."
                    );
                    if (ok) {
                      setTQuote("");
                      setTImpact("");
                      setTRootCause("");
                      setTSolution("");
                      setTSourceType("MANUAL");
                    }
                  }}
                  className="p-5 border-t border-[#E6EEF5] grid grid-cols-1 sm:grid-cols-4 gap-3.5"
                >
                  <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6EEF5]">
                    <div>
                      <h3 className="text-[14px] font-semibold text-[#25313D]">
                        Form Pengkodean Tema Final &amp; Kutipan Anonim
                      </h3>
                      <p className="text-[11px] text-[#64748B]">
                        Isi manual atau muat otomatis dari kandidat hasil ekstraksi transkrip di atas.
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#F3F8FC] border border-[#DCE6EE] text-[#25313D]">
                      Sumber: {tSourceType === "TRIANGULASI" ? "Transkrip + Tim" : "Input Manual"}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Sesi FGD
                    </label>
                    <select
                      value={tSessionId}
                      onChange={(e) => setTSessionId(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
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
                      Kategori Tema
                    </label>
                    <select
                      value={tCat}
                      onChange={(e) => setTCat(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      {THEME_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dimensi Survei CSI Terkait
                    </label>
                    <select
                      value={tCsiDim}
                      onChange={(e) => setTCsiDim(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      {DIMENSIONS.map((d) => (
                        <option key={d} value={d}>
                          CSI: {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Golongan Tindak Lanjut (A–D)
                    </label>
                    <select
                      value={tActionCat}
                      onChange={(e) => setTActionCat(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      <option value="A">Golongan A: Kebijakan / Peraturan</option>
                      <option value="B">Golongan B: Prosedur / Komunikasi</option>
                      <option value="C">Golongan C: Anggaran</option>
                      <option value="D">Golongan D: Di Luar Kewenangan SDM</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Jumlah Stiker Dukungan (Voting)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="Contoh: 7"
                      value={tStickers}
                      onChange={(e) => setTStickers(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Frekuensi Sebutan di Diskusi
                    </label>
                    <input
                      type="number"
                      min={1}
                      placeholder="Contoh: 4"
                      value={tFreq}
                      onChange={(e) => setTFreq(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Tingkat Konsensus Peserta
                    </label>
                    <select
                      value={tConsensus}
                      onChange={(e) => setTConsensus(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      <option value="MAYORITAS">Konsensus: Mayoritas</option>
                      <option value="SEBAGIAN">Konsensus: Sebagian</option>
                      <option value="TUNGGAL">Konsensus: Tunggal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Urgensi Menurut Tim (1–5)
                    </label>
                    <select
                      value={tUrgency}
                      onChange={(e) => setTUrgency(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    >
                      <option value="5">Urgensi Tim: 5 (Sangat Mendesak)</option>
                      <option value="4">Urgensi Tim: 4 (Mendesak)</option>
                      <option value="3">Urgensi Tim: 3 (Sedang)</option>
                      <option value="2">Urgensi Tim: 2 (Rendah)</option>
                      <option value="1">Urgensi Tim: 1 (Awal)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Kutipan Anonim Peserta * (tanpa menyebut nama/identitas)
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Tugas administrasi sering menumpuk di akhir semester sehingga jam mengajar terganggu."
                      value={tQuote}
                      onChange={(e) => setTQuote(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dampak yang Dirasakan (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Kelelahan dan keterlambatan pelaporan"
                      value={tImpact}
                      onChange={(e) => setTImpact(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dugaan Penyebab Menurut Peserta (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Belum ada pembagian tugas piket yang merata"
                      value={tRootCause}
                      onChange={(e) => setTRootCause(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Usulan Solusi Peserta (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Sederhanakan format laporan bulanan dan tambah jadwal koordinasi"
                      value={tSolution}
                      onChange={(e) => setTSolution(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div className="sm:col-span-4 flex justify-end pt-2 border-t border-[#E6EEF5]">
                    <button
                      type="submit"
                      className="ui-btn-primary px-4 py-2 text-[12px]"
                    >
                      Simpan Kode Tema
                    </button>
                  </div>
                </form>
                  )}
                </div>
              )}

              {isAdmin && editingThemeId !== null && (
                <form
                  onSubmit={handleSaveEditTheme}
                  className="ui-card p-5 grid grid-cols-1 sm:grid-cols-4 gap-3.5 border-[#191919] bg-[#F3F8FC]"
                >
                  <div className="sm:col-span-4 flex items-center justify-between gap-2 pb-2 border-b border-[#DCE6EE]">
                    <h3 className="text-[14px] font-semibold text-[#25313D]">
                      Edit Analisis Tema #{editingThemeId}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingThemeId(null)}
                      className="text-[12px] text-[#64748B] hover:text-[#25313D]"
                    >
                      Batal
                    </button>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Sesi FGD
                    </label>
                    <select
                      value={editTSessionId}
                      onChange={(e) => setEditTSessionId(e.target.value)}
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
                      Kategori Tema
                    </label>
                    <select
                      value={editTCat}
                      onChange={(e) => setEditTCat(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      {THEME_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dimensi Survei CSI Terkait
                    </label>
                    <select
                      value={editTCsiDim}
                      onChange={(e) => setEditTCsiDim(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      {DIMENSIONS.map((d) => (
                        <option key={d} value={d}>
                          CSI: {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Golongan Tindak Lanjut (A–D)
                    </label>
                    <select
                      value={editTActionCat}
                      onChange={(e) => setEditTActionCat(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      <option value="A">Golongan A: Kebijakan / Peraturan</option>
                      <option value="B">Golongan B: Prosedur / Komunikasi</option>
                      <option value="C">Golongan C: Anggaran</option>
                      <option value="D">Golongan D: Di Luar Kewenangan SDM</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Jumlah Stiker Dukungan (Voting)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editTStickers}
                      onChange={(e) => setEditTStickers(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Frekuensi Sebutan di Diskusi
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editTFreq}
                      onChange={(e) => setEditTFreq(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Tingkat Konsensus Peserta
                    </label>
                    <select
                      value={editTConsensus}
                      onChange={(e) => setEditTConsensus(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      <option value="MAYORITAS">Konsensus: Mayoritas</option>
                      <option value="SEBAGIAN">Konsensus: Sebagian</option>
                      <option value="TUNGGAL">Konsensus: Tunggal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Urgensi Menurut Tim (1–5)
                    </label>
                    <select
                      value={editTUrgency}
                      onChange={(e) => setEditTUrgency(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    >
                      <option value="5">Urgensi Tim: 5 (Sangat Mendesak)</option>
                      <option value="4">Urgensi Tim: 4 (Mendesak)</option>
                      <option value="3">Urgensi Tim: 3 (Sedang)</option>
                      <option value="2">Urgensi Tim: 2 (Rendah)</option>
                      <option value="1">Urgensi Tim: 1 (Awal)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Kutipan Anonim Peserta *
                    </label>
                    <input
                      type="text"
                      required
                      value={editTQuote}
                      onChange={(e) => setEditTQuote(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dampak yang Dirasakan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={editTImpact}
                      onChange={(e) => setEditTImpact(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Dugaan Penyebab Menurut Peserta (Opsional)
                    </label>
                    <input
                      type="text"
                      value={editTRootCause}
                      onChange={(e) => setEditTRootCause(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Usulan Solusi Peserta (Opsional)
                    </label>
                    <input
                      type="text"
                      value={editTSolution}
                      onChange={(e) => setEditTSolution(e.target.value)}
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                      Butir Survei Terkait (Opsional, mis. Q18, Q19)
                    </label>
                    <input
                      type="text"
                      value={editTLinkedItems}
                      onChange={(e) => setEditTLinkedItems(e.target.value)}
                      placeholder="Q1, Q2, ..."
                      className="ui-input px-3 py-2 text-[13px] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end pb-1.5">
                    <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#25313D] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editTQuoteApproved}
                        onChange={(e) => setEditTQuoteApproved(e.target.checked)}
                        className="rounded border-[#D4D4D2]"
                      />
                      Kutipan Disetujui untuk Laporan (`quote_approved`)
                    </label>
                  </div>
                  <div className="sm:col-span-4 flex justify-end gap-2 pt-2 border-t border-[#DCE6EE]">
                    <button
                      type="button"
                      onClick={() => setEditingThemeId(null)}
                      className="px-3.5 py-2 rounded-[9px] border border-[#DCE6EE] bg-white text-[12px] text-[#64748B] hover:text-[#25313D]"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="ui-btn-primary px-4 py-2 text-[12px]"
                    >
                      Simpan Perubahan
                    </button>
                  </div>
                </form>
              )}

              <div className="ui-card overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6EEF5] flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <h3 className="text-[15px] font-semibold text-[#25313D]">
                      {activeThemeMode === "ALL"
                        ? "Matriks Tema & Kutipan Anonim (Gabungan Semua Sesi)"
                        : `Matriks Tema & Kutipan Anonim — ${
                            activeThemeSessionObj?.plan_code
                              ? `${activeThemeSessionObj.plan_code} — `
                              : ""
                          }Sesi #${activeThemeMode}`}
                    </h3>
                    <p className="text-[11px] text-[#64748B] mt-0.5">
                      Satuan pelaporan: jumlah sesi &amp; jumlah stiker dukungan (tanpa persentase peserta).
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC]">
                    Temuan Kualitatif
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px] text-left">
                    <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] font-medium uppercase tracking-wider border-b border-[#DCE6EE]">
                      <tr>
                        <th className="py-2.5 px-3.5">Kelompok FGD</th>
                        <th className="py-2.5 px-3.5">Tema &amp; Status</th>
                        <th className="py-2.5 px-3.5">Stiker &amp; Frekuensi</th>
                        <th className="py-2.5 px-3.5">Kutipan Anonim &amp; Ringkasan</th>
                        {isAdmin && (
                          <th className="py-2.5 px-3.5 text-right">Aksi</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EEF5]">
                      {displayedThemes.length === 0 ? (
                        <tr>
                          <td
                            colSpan={isAdmin ? 5 : 4}
                            className="py-4 px-3.5 text-center text-[12px] text-[#64748B]"
                          >
                            Belum ada pengkodean tema kualitatif pada pilihan ini.
                          </td>
                        </tr>
                      ) : (
                        displayedThemes.map((t) => (
                          <tr key={t.id} className="hover:bg-[#F3F8FC] transition-colors">
                            <td className="py-2.5 px-3.5 text-[12px] font-medium text-[#25313D] align-top">
                              {t.group_name}
                            </td>
                            <td className="py-2.5 px-3.5 text-[12px] align-top">
                              <p className="font-medium text-[#25313D]">{t.theme_category}</p>
                              <div className="flex flex-wrap gap-1 mt-1">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                    t.is_strong_theme === 1
                                      ? "bg-[#4089B8] text-white"
                                      : "bg-[#F3F8FC] text-[#64748B] border border-[#DCE6EE]"
                                  }`}
                                >
                                  {t.is_strong_theme === 1 ? "Tema Kuat" : "Tema Tunggal"}
                                </span>
                                {t.action_category && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2] text-[10px] font-medium">
                                    Gol. {t.action_category}
                                  </span>
                                )}
                                {t.csi_dimension && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC] text-[10px] font-medium">
                                    {t.csi_dimension}
                                  </span>
                                )}
                                {(t.source_type === "TRIANGULASI" || t.source_type === "TRANSKRIP") && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#EAF3EE] text-[#2F6F4E] border border-[#C6E0D1] text-[10px] font-medium">
                                    {t.source_type === "TRIANGULASI" ? "Transkrip+Tim" : "Transkrip"}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3.5 text-[12px] text-[#64748B] tabular-nums whitespace-nowrap align-top">
                              <div>{t.sticker_count ?? 0} stiker • {t.frequency}x</div>
                              {typeof t.relevance_score === "number" && t.relevance_score > 0 && (
                                <div className="text-[11px] font-medium text-[#25313D] mt-0.5">
                                  Skor: {t.relevance_score}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 text-[12px] text-[#64748B] align-top space-y-1">
                              <p className="italic text-[#25313D]">
                                &quot;{t.anonymized_quote}&quot;
                              </p>
                              {t.impact_note && (
                                <p className="text-[11px]">
                                  <strong className="font-medium text-[#25313D]">Dampak:</strong>{" "}
                                  {t.impact_note}
                                </p>
                              )}
                              {t.root_cause_note && (
                                <p className="text-[11px]">
                                  <strong className="font-medium text-[#25313D]">Penyebab:</strong>{" "}
                                  {t.root_cause_note}
                                </p>
                              )}
                              {t.proposed_solution && (
                                <p className="text-[11px]">
                                  <strong className="font-medium text-[#25313D]">Usulan:</strong>{" "}
                                  {t.proposed_solution}
                                </p>
                              )}
                            </td>
                            {isAdmin && (
                              <td className="py-2.5 px-3.5 text-right align-top whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setUnifiedEditingTheme(t as unknown as ThemeEditorItem)}
                                    className="p-1.5 rounded-[6px] border border-[#DCE6EE] bg-white text-[#64748B] hover:text-[#25313D] hover:border-[#191919] transition-colors"
                                    title="Editor terpadu analisis & bukti"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTheme(t)}
                                    className="p-1.5 rounded-[6px] border border-[#DCE6EE] bg-white text-[#64748B] hover:text-red-600 hover:border-red-200 transition-colors"
                                    title="Hapus analisis tema"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
          {/* TAB 6: Analisis AI 2 Lapis (System 1 & System 2, 5 role non-VISITOR) */}
          {tab === "ai_v2" && user.role !== "VISITOR" && (
            <FgdAiTwoLayerPanel
              sessions={sessions}
              userRole={user.role}
              onNotify={(text) => setMsg(text)}
            />
          )}
        </>
      )}
      <FgdThemeUnifiedEditorModal
        theme={unifiedEditingTheme}
        onClose={() => setUnifiedEditingTheme(null)}
        onSaved={() => loadData()}
        onNotify={(m) => setMsg(m)}
      />
    </div>
  );
}
