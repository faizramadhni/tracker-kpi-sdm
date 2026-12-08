"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import {
  MessageSquare,
  Lock,
  Plus,
  Upload,
  ExternalLink,
  Info,
  Download,
  Sparkles,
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
      "Gali butir 23-26: kesenjangan antara nilai Yayasan dengan praktik harian, serta saran konkret untuk manajemen.",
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

interface FgdCandidate {
  nip: string;
  nama: string;
  job_level: string;
  unit_name: string | null;
}

interface FgdGroup {
  id: number;
  name: string;
  level_mapping_desc: string;
  mapped_job_levels?: string | null;
  mapped_levels?: string[];
  matched_employee_count?: number;
  candidates?: FgdCandidate[];
  target_participants: number;
}

interface JobLevelCount {
  job_level: string;
  cnt: number;
}

interface FgdQuestion {
  id: number;
  dimension: string;
  target_group_id?: number | null;
  group_name: string | null;
  core_question: string;
  probing_notes: string | null;
  purpose: string | null;
  sort_order: number;
}

interface FgdSession {
  id: number;
  group_id: number;
  group_name: string;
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
  anonymized_quote: string;
}

export default function FgdClient({ user }: { user: ClientUser }) {
  const [tab, setTab] = useState<"questions" | "groups" | "sessions" | "themes">(
    "questions"
  );
  const [unlocked, setUnlocked] = useState(false);
  const [groups, setGroups] = useState<FgdGroup[]>([]);
  const [jobLevels, setJobLevels] = useState<JobLevelCount[]>([]);
  const [questions, setQuestions] = useState<FgdQuestion[]>([]);
  const [sessions, setSessions] = useState<FgdSession[]>([]);
  const [notes, setNotes] = useState<FgdNote[]>([]);
  const [themes, setThemes] = useState<FgdTheme[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [expandedGroupId, setExpandedGroupId] = useState<number | null>(null);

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
  const [sDate, setSDate] = useState("2026-12-15");
  const [sTime, setSTime] = useState("09:00");
  const [sLoc, setSLoc] = useState("Ruang Rapat Yayasan");
  const [sDur, setSDur] = useState("90");
  const [sFac, setSFac] = useState("Kabag Recruitment & Pengembangan");
  const [sNote, setSNote] = useState("Staf SDM");
  const [sCount, setSCount] = useState("7");
  const [sInternal, setSInternal] = useState("");
  const [sLog, setSLog] = useState("Konsumsi, proyektor, alat tulis");

  const [noteSessionId, setNoteSessionId] = useState("");
  const [noteText, setNoteText] = useState("");

  const [tSessionId, setTSessionId] = useState("");
  const [tCat, setTCat] = useState(THEME_CATEGORIES[0]);
  const [tFreq, setTFreq] = useState("1");
  const [tQuote, setTQuote] = useState("");

  const canEdit = user.role !== "PIMPINAN" && user.role !== "VISITOR";
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/fgd");
    if (res.ok) {
      const d = await res.json();
      setUnlocked(Boolean(d.fgdExecutionUnlocked));
      setGroups(d.groups || []);
      setJobLevels(d.jobLevels || []);
      setQuestions(d.questions || []);
      setSessions(d.sessions || []);
      setNotes(d.notes || []);
      setThemes(d.themes || []);
      if (d.groups?.length && !sGroupId) setSGroupId(String(d.groups[0].id));
      if (d.sessions?.length && !noteSessionId) {
        setNoteSessionId(String(d.sessions[0].id));
        setTSessionId(String(d.sessions[0].id));
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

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

  async function handleSessionUpload(
    sessionId: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const up = await fetch("/api/upload", { method: "POST", body: fd });
    if (up.ok) {
      const upData = await up.json();
      await fetch("/api/fgd", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "session_upload",
          id: sessionId,
          recording_or_doc_path: upData.filePath,
          status: "Selesai",
        }),
      });
      loadData();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-emerald-700" />
          Modul FGD (Focus Group Discussion)
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Bank pertanyaan per dimensi, pengelompokan level jabatan, pengaturan
          sesi, notulen terstruktur, dan analisis tema kualitatif.
        </p>
      </div>

      {/* Peringatan Kualitatif & Kerahasiaan */}
      <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          <strong>Temuan Kualitatif:</strong> Seluruh hasil FGD ditandai sebagai{" "}
          <em>&quot;temuan kualitatif&quot;</em>. Aplikasi tidak menarik
          kesimpulan kausal otomatis.{" "}
          {!canEdit &&
            "Daftar/identitas peserta FGD disembunyikan untuk peran Pimpinan (hanya menampilkan jumlah peserta)."}
        </div>
      </div>

      {!unlocked && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Pembuatan & pelaksanaan sesi FGD <strong>terkunci</strong> sampai{" "}
            <strong>Gerbang C</strong> (Protokol Kerahasiaan) dan{" "}
            <strong>Gerbang D</strong> (Survei Putaran 1 Ditutup) terpenuhi.
            Anda tetap dapat menyiapkan bank pertanyaan dan kelompok jabatan.
          </span>
        </div>
      )}

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {msg}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { key: "questions", label: `Bank Pertanyaan (${questions.length})` },
          { key: "groups", label: `Kelompok Jabatan (${groups.length})` },
          { key: "sessions", label: `Sesi & Notulen (${sessions.length})` },
          { key: "themes", label: `Analisis Tema (${themes.length})` },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as typeof tab)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
              tab === t.key
                ? "bg-emerald-700 text-white"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
          Memuat data FGD...
        </div>
      ) : (
        <>
          {/* TAB 1: Bank Pertanyaan */}
          {tab === "questions" && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Preview & Unduh Panduan Pertanyaan FGD per Level (PDF)
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Klik kelompok level di bawah untuk membuka preview PDF
                    panduan pertanyaan (pertanyaan khusus level + pertanyaan umum)
                    di tab baru yang siap diunduh atau dicetak.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {groups.map((g) => {
                    const count = questions.filter(
                      (q) =>
                        q.target_group_id === g.id ||
                        q.target_group_id === null ||
                        q.target_group_id === undefined
                    ).length;
                    return (
                      <a
                        key={g.id}
                        href={`/api/fgd/questions-pdf?groupId=${g.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {g.name} ({count})
                      </a>
                    );
                  })}
                  <a
                    href="/api/fgd/questions-pdf?groupId=all"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Semua Level ({questions.length})
                  </a>
                  <a
                    href="/api/fgd/questions-pdf?groupId=survey25"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Referensi 25 Butir Kuesioner (PDF)
                  </a>
                </div>
              </div>

              {canEdit && (
                <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Template & Impor Pertanyaan FGD (Berbasis Form Survei 6 Dimensi)
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Unduh template CSV yang sudah dipetakan dari 25 butir survei,
                      sesuaikan bila perlu, lalu impor ke Bank Pertanyaan.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadQuestionTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh Template CSV
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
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
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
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
                  className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  <select
                    value={qDim}
                    onChange={(e) => setQDim(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {DIMENSIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <select
                    value={qGroupId}
                    onChange={(e) => setQGroupId(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Semua Level Jabatan</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Pertanyaan Inti"
                    value={qCore}
                    onChange={(e) => setQCore(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Pertanyaan Pendalaman (Probing)"
                    value={qProbe}
                    onChange={(e) => setQProbe(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Tujuan Pertanyaan"
                    value={qPurpose}
                    onChange={(e) => setQPurpose(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah Pertanyaan
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Dimensi</th>
                      <th className="py-2.5 px-3">Target Level</th>
                      <th className="py-2.5 px-3">Pertanyaan Inti & Probing</th>
                      <th className="py-2.5 px-3">Tujuan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {questions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-4 px-3 text-center text-xs text-slate-500"
                        >
                          Belum ada pertanyaan FGD.
                        </td>
                      </tr>
                    ) : (
                      questions.map((q) => (
                        <tr key={q.id}>
                          <td className="py-2.5 px-3 text-xs font-semibold">
                            {q.dimension}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600">
                            {q.group_name || "Semua Kelompok"}
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-medium text-slate-900">
                              {q.core_question}
                            </p>
                            {q.probing_notes && (
                              <p className="text-xs text-slate-500 mt-0.5">
                                Probing: {q.probing_notes}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600">
                            {q.purpose || "-"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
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
                  className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <input
                    type="text"
                    required
                    placeholder="Nama Kelompok FGD"
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Pemetaan Level Jabatan"
                    value={gDesc}
                    onChange={(e) => setGDesc(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={4}
                      max={15}
                      value={gTarget}
                      onChange={(e) => setGTarget(e.target.value)}
                      className="w-24 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="flex-1 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                    >
                      Tambah Kelompok
                    </button>
                  </div>
                </form>
              )}

              {jobLevels.length > 0 && (
                <div className="bg-slate-50 rounded-xl border border-slate-200 p-4">
                  <p className="text-xs font-semibold text-slate-800 mb-2">
                    Level Jabatan Terdata di Database Pegawai (klik chip pada
                    kartu di bawah untuk memadankan):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {jobLevels.map((jl) => (
                      <span
                        key={jl.job_level}
                        className="px-2.5 py-1 rounded-md text-xs bg-white border border-slate-200 text-slate-700"
                      >
                        <strong>{jl.job_level}</strong> ({jl.cnt})
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5"
                  >
                    <div className="flex justify-between items-start gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {g.name}
                      </h3>
                      <div className="flex flex-wrap gap-1 justify-end shrink-0">
                        <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-100 text-emerald-800 font-semibold">
                          Usulan: {g.target_participants} orang
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-xs bg-blue-50 text-blue-800 border border-blue-200 font-semibold">
                          DB: {g.matched_employee_count || 0} pegawai
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600">
                      Pemetaan: {g.level_mapping_desc}
                    </p>
                    {jobLevels.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-medium text-slate-500">
                            Padanan Level Database:
                          </p>
                          {user.role !== "PIMPINAN" &&
                            user.role !== "VISITOR" &&
                            (g.candidates?.length || 0) > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroupId(
                                    expandedGroupId === g.id ? null : g.id
                                  )
                                }
                                className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                              >
                                {expandedGroupId === g.id
                                  ? "Tutup Daftar Pegawai"
                                  : `Lihat Daftar Pegawai (${g.candidates?.length})`}
                              </button>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-1">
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
                                className={`px-2 py-0.5 rounded text-[11px] font-medium border transition ${
                                  active
                                    ? "bg-emerald-700 text-white border-emerald-700"
                                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                } ${isAdmin ? "cursor-pointer" : "cursor-default"}`}
                              >
                                {jl.job_level}
                              </button>
                            );
                          })}
                        </div>
                        {expandedGroupId === g.id &&
                          g.candidates &&
                          g.candidates.length > 0 && (
                            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                              <table className="w-full text-[11px] text-left">
                                <thead className="text-slate-500 border-b border-slate-200">
                                  <tr>
                                    <th className="py-1 px-1.5">NIP</th>
                                    <th className="py-1 px-1.5">Nama</th>
                                    <th className="py-1 px-1.5">Unit Kerja</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/70">
                                  {g.candidates.map((c) => (
                                    <tr key={c.nip}>
                                      <td className="py-1 px-1.5 font-mono">
                                        {c.nip}
                                      </td>
                                      <td className="py-1 px-1.5 font-medium text-slate-800">
                                        {c.nama}
                                      </td>
                                      <td className="py-1 px-1.5 text-slate-600">
                                        {c.unit_name}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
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
                  className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <select
                    value={sGroupId}
                    onChange={(e) => setSGroupId(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={sDate}
                    onChange={(e) => setSDate(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="time"
                    value={sTime}
                    onChange={(e) => setSTime(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Lokasi"
                    value={sLoc}
                    onChange={(e) => setSLoc(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Fasilitator"
                    value={sFac}
                    onChange={(e) => setSFac(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Notulis"
                    value={sNote}
                    onChange={(e) => setSNote(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="number"
                    placeholder="Jumlah Peserta (6-8)"
                    value={sCount}
                    onChange={(e) => setSCount(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Kebutuhan (konsumsi, ruang, alat)"
                    value={sLog}
                    onChange={(e) => setSLog(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="Catatan Peserta Internal SDM (tersembunyi dari Pimpinan)"
                    value={sInternal}
                    onChange={(e) => setSInternal(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <div className="sm:col-span-3 flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                    >
                      Jadwalkan Sesi FGD
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3">
                {sessions.length === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 text-xs text-slate-500">
                    Belum ada sesi FGD yang dijadwalkan.
                  </div>
                ) : (
                  sessions.map((s) => (
                    <div
                      key={s.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">
                            Sesi #{s.id}: {s.group_name}
                          </h3>
                          <p className="text-xs text-slate-600">
                            {s.session_date} ({s.session_time}, {s.duration_minutes}{" "}
                            menit) • {s.location}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800 self-start">
                          {s.status} • {s.participant_count} Peserta
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Fasilitator: {s.facilitator} • Notulis: {s.notetaker} •
                        Kebutuhan: {s.logistics_needs || "-"}
                      </p>
                      {canEdit && s.participant_notes_internal && (
                        <p className="text-xs text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
                          Catatan Peserta Internal SDM:{" "}
                          {s.participant_notes_internal}
                        </p>
                      )}
                      <div className="flex items-center gap-3 pt-1">
                        {s.recording_or_doc_path && (
                          <a
                            href={s.recording_or_doc_path}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline"
                          >
                            Rekaman / Dokumen <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {canEdit && unlocked && (
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 rounded cursor-pointer">
                            <Upload className="w-3 h-3" /> Unggah Rekaman/Notulen
                            <input
                              type="file"
                              onChange={(e) => handleSessionUpload(s.id, e)}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {canEdit && unlocked && sessions.length > 0 && (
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
                  className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
                >
                  <h3 className="text-sm font-bold text-slate-900">
                    Catat Notulen Terstruktur
                  </h3>
                  <select
                    value={noteSessionId}
                    onChange={(e) => setNoteSessionId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        Sesi #{s.id} — {s.group_name} ({s.session_date})
                      </option>
                    ))}
                  </select>
                  <textarea
                    required
                    rows={3}
                    placeholder="Ringkasan poin diskusi terstruktur..."
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                  >
                    Simpan Notulen
                  </button>
                </form>
              )}

              {notes.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Daftar Notulen FGD
                  </h3>
                  {notes.map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                    >
                      <span className="font-semibold">Sesi #{n.session_id}</span>{" "}
                      ({n.created_by}): {n.structured_notes}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Analisis Tema Kualitatif */}
          {tab === "themes" && (
            <div className="space-y-4">
              {canEdit && unlocked && sessions.length > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await postFgd(
                      {
                        type: "theme",
                        session_id: Number(tSessionId),
                        theme_category: tCat,
                        frequency: Number(tFreq),
                        anonymized_quote: tQuote,
                      },
                      "Tema kualitatif & kutipan anonim ditambahkan."
                    );
                    if (ok) setTQuote("");
                  }}
                  className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <select
                    value={tSessionId}
                    onChange={(e) => setTSessionId(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        Sesi #{s.id} — {s.group_name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={tCat}
                    onChange={(e) => setTCat(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {THEME_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    placeholder="Frekuensi"
                    value={tFreq}
                    onChange={(e) => setTFreq(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Kutipan anonim (tanpa nama/identitas)"
                    value={tQuote}
                    onChange={(e) => setTQuote(e.target.value)}
                    className="sm:col-span-3 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <div className="sm:col-span-3 flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
                    >
                      Simpan Kode Tema
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 flex justify-between items-center">
                  <h3 className="text-sm font-bold text-slate-900">
                    Matriks Tema & Kutipan Anonim
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800">
                    Temuan Kualitatif
                  </span>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Kelompok FGD</th>
                      <th className="py-2.5 px-3">Tema</th>
                      <th className="py-2.5 px-3">Frekuensi</th>
                      <th className="py-2.5 px-3">Kutipan Anonim</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {themes.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-4 px-3 text-center text-xs text-slate-500"
                        >
                          Belum ada pengkodean tema kualitatif.
                        </td>
                      </tr>
                    ) : (
                      themes.map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 px-3 text-xs font-medium">
                            {t.group_name}
                          </td>
                          <td className="py-2.5 px-3 text-xs font-semibold">
                            {t.theme_category}
                          </td>
                          <td className="py-2.5 px-3 text-xs">{t.frequency}</td>
                          <td className="py-2.5 px-3 text-xs italic text-slate-700">
                            &quot;{t.anonymized_quote}&quot;
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
