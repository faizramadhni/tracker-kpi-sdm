import { NextRequest, NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  HeadingLevel,
  BorderStyle,
  AlignmentType,
} from "docx";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";
import { queryAll, queryOne, logAudit } from "@/lib/db";

interface ThemeExportRow {
  id: number;
  session_id: number;
  plan_code: string | null;
  group_name: string;
  session_date: string;
  theme_category: string;
  frequency: number;
  sticker_count: number;
  anonymized_quote: string;
  impact_note: string | null;
  root_cause_note: string | null;
  proposed_solution: string | null;
  action_category: string | null;
  is_strong_theme: number;
  csi_dimension: string | null;
  source_type: string | null;
  team_urgency_score: number | null;
  consensus_level: string | null;
  relevance_score: number | null;
}

interface SessionSummaryRow {
  id: number;
  plan_code: string | null;
  group_name: string;
  session_date: string;
  participant_count: number;
  status: string;
  team_observation_notes: string | null;
  team_consensus_level: string | null;
  team_urgency_score: number | null;
}

interface SurveyDimensionRow {
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
}

interface RankedTopic {
  rank: number;
  theme_category: string;
  session_count: number;
  groups_list: string[];
  avg_urgency: number;
  urgency_label: string;
  composite_score: number;
  is_strong_theme: boolean;
  csi_dimensions: string[];
  action_code: string;
  sample_quote: string;
  impacts: string[];
  root_causes: string[];
  solutions: string[];
}

interface LevelNeedItem {
  label: string;
  dominant_issues: string;
  observation_summary: string;
  key_voice: string;
}

interface PolicyDecisionGroup {
  code: string;
  title: string;
  subtitle: string;
  items: Array<{
    topic: string;
    groups: string;
    recommendation: string;
  }>;
}

interface ActionPlanRow {
  program: string;
  golongan: string;
  pic: string;
  timeline: string;
  needs_budget: string;
  target: string;
}

interface ExecutiveReportData {
  generatedDate: string;
  activeEmployees: number;
  respondedCount: number;
  participationPct: number;
  overallSatisfiedPct: number | null;
  csiTargetPct: number;
  dimensionCorrelation: Array<{
    dimension: string;
    satisfied_pct: number | null;
    status_label: string;
    fgd_explanation: string;
  }>;
  sessionsCount: number;
  topics: RankedTopic[];
  levelNeeds: LevelNeedItem[];
  policyGroups: PolicyDecisionGroup[];
  actionPlan: ActionPlanRow[];
}

const GOLONGAN_META: Record<string, { title: string; subtitle: string; short: string }> = {
  A: {
    title: "Golongan A — Kebijakan & Peraturan Yayasan",
    subtitle: "Memerlukan penetapan atau penyesuaian SK / aturan tertulis dari Pengurus Yayasan.",
    short: "Gol. A (Kebijakan Yayasan)",
  },
  B: {
    title: "Golongan B — Perbaikan SOP, Komunikasi & Pelatihan (Quick Win)",
    subtitle: "Dapat dijalankan langsung oleh SDM dan Pimpinan Unit dalam 0–3 bulan tanpa anggaran besar.",
    short: "Gol. B (SOP & Komunikasi)",
  },
  C: {
    title: "Golongan C — Usulan Anggaran & Kesejahteraan Pegawai",
    subtitle: "Memerlukan alokasi anggaran / RAPB tahun depan (tunjangan, insentif, fasilitas kerja).",
    short: "Gol. C (Anggaran / RAPB)",
  },
  D: {
    title: "Golongan D — Eskalasi Lintas Bidang",
    subtitle: "Berada di luar kewenangan Bidang SDM dan perlu koordinasi dengan bidang terkait.",
    short: "Gol. D (Lintas Bidang)",
  },
};

function sanitizePdfText(str: string): string {
  return String(str || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

function getUrgencyLabel(avg: number, isStrong: boolean): string {
  if (avg >= 4.2 || (isStrong && avg >= 3.5)) return "Sangat Mendesak";
  if (avg >= 3.2 || isStrong) return "Mendesak";
  return "Perlu Perhatian";
}

function buildExecutiveData(
  activeEmployees: number,
  respondedCount: number,
  participationPct: number,
  overallSatisfiedPct: number | null,
  csiTargetPct: number,
  dimensionScores: SurveyDimensionRow[],
  sessions: SessionSummaryRow[],
  rows: ThemeExportRow[]
): ExecutiveReportData {
  const generatedDate = new Date().toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // 1. Kelompokkan tema secara naratif (tanpa menonjolkan angka teknis mentah)
  const topicMap = new Map<
    string,
    {
      theme_category: string;
      sessionIds: Set<number>;
      groups: Set<string>;
      urgencySum: number;
      count: number;
      maxScore: number;
      isStrong: boolean;
      csiDims: Set<string>;
      actionCodes: string[];
      sampleQuote: string;
      impacts: Set<string>;
      rootCauses: Set<string>;
      solutions: Set<string>;
    }
  >();

  for (const r of rows) {
    let entry = topicMap.get(r.theme_category);
    if (!entry) {
      entry = {
        theme_category: r.theme_category,
        sessionIds: new Set(),
        groups: new Set(),
        urgencySum: 0,
        count: 0,
        maxScore: 0,
        isStrong: false,
        csiDims: new Set(),
        actionCodes: [],
        sampleQuote: r.anonymized_quote,
        impacts: new Set(),
        rootCauses: new Set(),
        solutions: new Set(),
      };
      topicMap.set(r.theme_category, entry);
    }
    entry.sessionIds.add(r.session_id);
    entry.groups.add(r.plan_code ? `${r.plan_code} (${r.group_name})` : r.group_name);
    entry.urgencySum += Number(r.team_urgency_score || 3);
    entry.count += 1;
    entry.maxScore = Math.max(entry.maxScore, Number(r.relevance_score || 0));
    if (r.is_strong_theme === 1) entry.isStrong = true;
    if (r.csi_dimension) entry.csiDims.add(r.csi_dimension);
    if (r.action_category) entry.actionCodes.push(r.action_category);
    if (r.impact_note?.trim()) entry.impacts.add(r.impact_note.trim());
    if (r.root_cause_note?.trim()) entry.rootCauses.add(r.root_cause_note.trim());
    if (r.proposed_solution?.trim()) entry.solutions.add(r.proposed_solution.trim());
  }

  const topics: RankedTopic[] = Array.from(topicMap.values())
    .map((e) => {
      const sessionCount = e.sessionIds.size;
      const isStrong = e.isStrong || sessionCount >= 2;
      const avgUrgency = Number((e.urgencySum / Math.max(1, e.count)).toFixed(1));
      const compositeScore = e.maxScore + (sessionCount > 1 ? (sessionCount - 1) * 15 : 0);
      return {
        rank: 0,
        theme_category: e.theme_category,
        session_count: sessionCount,
        groups_list: Array.from(e.groups),
        avg_urgency: avgUrgency,
        urgency_label: getUrgencyLabel(avgUrgency, isStrong),
        composite_score: compositeScore,
        is_strong_theme: isStrong,
        csi_dimensions: Array.from(e.csiDims),
        action_code: e.actionCodes[0] || "B",
        sample_quote: e.sampleQuote,
        impacts: Array.from(e.impacts),
        root_causes: Array.from(e.rootCauses),
        solutions: Array.from(e.solutions),
      };
    })
    .sort((a, b) => b.composite_score - a.composite_score)
    .map((t, i) => ({ ...t, rank: i + 1 }));

  // 2. Peta Korelasi Survei vs FGD per Dimensi
  const allDims = [
    "Organisasi",
    "Pekerjaan",
    "Pengembangan Diri & Karir",
    "Lingkungan Kerja",
    "Benefit & Kompensasi",
    "Komitmen & Nilai Perusahaan",
  ];
  const dimNames =
    dimensionScores.length > 0 ? dimensionScores.map((d) => d.dimension) : allDims;

  const dimensionCorrelation = dimNames.map((dimName) => {
    const scoreRow = dimensionScores.find(
      (d) => d.dimension.toLowerCase() === dimName.toLowerCase()
    );
    const sat = scoreRow?.satisfied_pct ?? null;
    const status_label =
      sat === null
        ? "Belum ada data survei"
        : sat >= csiTargetPct
        ? `${sat.toFixed(1)}% Puas (Sudah Memenuhi Target)`
        : sat >= 60
        ? `${sat.toFixed(1)}% Puas (Perlu Pembenahan)`
        : `${sat.toFixed(1)}% Puas (Prioritas Pembenahan Utama)`;

    const matchedTopics = topics.filter((t) =>
      t.csi_dimensions.some((cd) => cd.toLowerCase() === dimName.toLowerCase())
    );
    const fgd_explanation =
      matchedTopics.length > 0
        ? matchedTopics
            .map((mt) => {
              const sol = mt.solutions[0] ? ` Usulan utama: ${mt.solutions[0]}` : "";
              return `Isu ${mt.theme_category} (${mt.urgency_label.toLowerCase()}) disoroti oleh ${mt.groups_list.join(", ")}.${sol}`;
            })
            .join(" ")
        : "Belum ada temuan khusus yang tercatat dari sesi FGD untuk dimensi ini.";

    return {
      dimension: dimName,
      satisfied_pct: sat,
      status_label,
      fgd_explanation,
    };
  });

  // 3. Peta Kebutuhan per Level Jabatan
  const levelNeeds: LevelNeedItem[] = sessions.map((s) => {
    const sRows = rows.filter((r) => r.session_id === s.id);
    const topIssues = sRows
      .slice(0, 3)
      .map((r) => r.theme_category)
      .join(", ");
    return {
      label: s.plan_code ? `${s.plan_code} — ${s.group_name}` : s.group_name,
      dominant_issues: topIssues || "Belum ada tema tercatat pada sesi ini",
      observation_summary:
        s.team_observation_notes?.trim() ||
        "Diskusi berjalan kondusif; tim mencatat aspirasi sesuai kategori tema di atas.",
      key_voice: sRows[0]?.anonymized_quote || "-",
    };
  });

  // 4. Klasifikasi Keputusan Kebijakan (Golongan A-D)
  const policyGroups: PolicyDecisionGroup[] = ["A", "B", "C", "D"]
    .map((code) => {
      const meta = GOLONGAN_META[code];
      const matched = topics.filter((t) => t.action_code === code);
      return {
        code,
        title: meta.title,
        subtitle: meta.subtitle,
        items: matched.map((m) => ({
          topic: `${m.theme_category} (${m.urgency_label})`,
          groups: m.groups_list.join(", "),
          recommendation:
            m.solutions.length > 0
              ? m.solutions.join(" ")
              : `Perlu peninjauan dan langkah perbaikan pada aspek ${m.theme_category} sesuai kewenangan ${meta.short}.`,
        })),
      };
    })
    .filter((pg) => pg.items.length > 0);

  // 5. Rencana Aksi Tahun Depan
  const actionPlan: ActionPlanRow[] = topics.map((t) => {
    const code = t.action_code;
    const pic =
      code === "A"
        ? "Pengurus Yayasan & Kepala Bidang SDM"
        : code === "B"
        ? "Bidang SDM & Kepala Unit Terkait"
        : code === "C"
        ? "Bidang Keuangan, Sarpras & SDM"
        : "Pengurus Yayasan & Bidang Terkait";
    const timeline =
      code === "B"
        ? "Q1–Q2 (0–3 Bulan)"
        : code === "A"
        ? "Q1–Q3 (Penetapan Kebijakan)"
        : "Q2–Q4 (Siklus Anggaran)";
    const needs_budget = code === "C" ? "Ya (Masuk RAPB)" : code === "B" ? "Tidak / Minimal" : "Perlu Kajian";
    const program =
      t.solutions.length > 0
        ? `Pembenahan ${t.theme_category}: ${t.solutions[0]}`
        : `Program Penataan ${t.theme_category} (${t.groups_list.join(", ")})`;
    const target = `Peningkatan kepuasan pada dimensi ${
      t.csi_dimensions[0] || t.theme_category
    } menuju target ${csiTargetPct}% di Survei Putaran 2.`;

    return {
      program,
      golongan: GOLONGAN_META[code]?.short || `Gol. ${code}`,
      pic,
      timeline,
      needs_budget,
      target,
    };
  });

  return {
    generatedDate,
    activeEmployees,
    respondedCount,
    participationPct,
    overallSatisfiedPct,
    csiTargetPct,
    dimensionCorrelation,
    sessionsCount: sessions.length,
    topics,
    levelNeeds,
    policyGroups,
    actionPlan,
  };
}

function generatePdfBuffer(data: ExecutiveReportData): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setLineHeightFactor(1.35);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 50;

  const lh = (fontSize: number) => fontSize * 1.35;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 50) {
      doc.addPage();
      y = 50;
    }
  };

  const addSection = (title: string, subtitle?: string) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    const titleLines = doc.splitTextToSize(sanitizePdfText(title), maxWidth);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const subLines = subtitle
      ? doc.splitTextToSize(sanitizePdfText(subtitle), maxWidth)
      : [];
    const needed =
      titleLines.length * lh(11) + 8 + (subLines.length > 0 ? subLines.length * lh(8.5) + 6 : 0) + 12;

    ensureSpace(needed);
    y += 8;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(25, 25, 25);
    doc.text(titleLines, margin, y);
    y += titleLines.length * lh(11) + 1;
    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.8);
    doc.line(margin, y, pageWidth - margin, y);
    doc.setLineWidth(0.5);
    y += 12;
    if (subLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(100, 100, 100);
      doc.text(subLines, margin, y);
      y += subLines.length * lh(8.5) + 4;
    }
  };

  // Cover / Header Eksekutif (tinggi dinamis sesuai wrapping)
  const padX = 14;
  const headerInnerW = maxWidth - padX * 2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  const hTitleLines = doc.splitTextToSize(
    "LAPORAN HASIL KEPUASAN PEGAWAI & REKOMENDASI KEBIJAKAN",
    headerInnerW
  );
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const hSubLines = doc.splitTextToSize(
    sanitizePdfText(
      "Dasar Perencanaan Pengembangan Organisasi (OD) & Kesejahteraan Pegawai Tahun Depan"
    ),
    headerInnerW
  );
  doc.setFontSize(8.5);
  const hMetaLines = doc.splitTextToSize(
    sanitizePdfText(`Yayasan Dar el-Iman | Disusun oleh Bidang SDM / HC | ${data.generatedDate}`),
    headerInnerW
  );
  const headerBoxH =
    14 +
    hTitleLines.length * lh(12.5) +
    2 +
    hSubLines.length * lh(9) +
    2 +
    hMetaLines.length * lh(8.5) +
    10;

  doc.setFillColor(25, 25, 25);
  doc.roundedRect(margin, y - 8, maxWidth, headerBoxH, 4, 4, "F");
  let hy = y + 8;
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.text(hTitleLines, margin + padX, hy);
  hy += hTitleLines.length * lh(12.5) + 2;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(hSubLines, margin + padX, hy);
  hy += hSubLines.length * lh(9) + 2;

  doc.setFontSize(8.5);
  doc.setTextColor(210, 210, 210);
  doc.text(hMetaLines, margin + padX, hy);
  y += headerBoxH + 8;

  // Bagian 1: Ringkasan Eksekutif
  addSection(
    "1. RINGKASAN EKSEKUTIF (GAMBARAN BESAR)",
    "Ringkasan capaian kepuasan pegawai saat ini sebagai pijakan kebijakan Pengurus Yayasan."
  );

  const satDisplay =
    data.overallSatisfiedPct !== null
      ? `${data.overallSatisfiedPct.toFixed(1)}% pegawai merasa puas (Target Yayasan: ${data.csiTargetPct}%)`
      : "Data survei keseluruhan sedang diproses";
  const strongTopics = data.topics.filter((t) => t.is_strong_theme);
  const topFocusNames =
    (strongTopics.length > 0 ? strongTopics : data.topics)
      .slice(0, 4)
      .map((t) => t.theme_category)
      .join(", ") || "Belum ada isu tercatat";

  const execBullets = [
    `- Partisipasi Survei Pegawai: ${data.respondedCount} dari ${data.activeEmployees} pegawai aktif (${data.participationPct.toFixed(1)}%).`,
    `- Tingkat Kepuasan Saat Ini: ${satDisplay}.`,
    `- Cakupan Aspirasi Langsung (FGD): ${data.sessionsCount} kelompok jabatan telah berdiskusi dan menyampaikan masukan terstruktur.`,
    `- Fokus Isu Terbesar Lintas Level: ${topFocusNames}.`,
  ];

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const wrappedBullets = execBullets.map((b) =>
    doc.splitTextToSize(sanitizePdfText(b), maxWidth - 20)
  );
  const totalBulletLines = wrappedBullets.reduce((acc, lines) => acc + lines.length, 0);
  const bulletBoxH = totalBulletLines * lh(9) + wrappedBullets.length * 3 + 14;

  ensureSpace(bulletBoxH + 8);
  doc.setFillColor(248, 248, 246);
  doc.setDrawColor(225, 225, 222);
  doc.roundedRect(margin, y - 6, maxWidth, bulletBoxH, 4, 4, "FD");
  doc.setTextColor(30, 30, 30);
  let by = y + 8;
  for (const lines of wrappedBullets) {
    doc.text(lines, margin + 10, by);
    by += lines.length * lh(9) + 3;
  }
  y += bulletBoxH + 6;

  const narrativeSummary =
    data.overallSatisfiedPct !== null && data.overallSatisfiedPct < data.csiTargetPct
      ? `Kesimpulan Umum: Tingkat kepuasan pegawai (${data.overallSatisfiedPct.toFixed(1)}%) masih berada di bawah target Yayasan (${data.csiTargetPct}%). Hasil pendalaman FGD menunjukkan bahwa kesenjangan ini terutama dipicu oleh isu ${topFocusNames}. Pembenahan terarah melalui revisi kebijakan, penyederhanaan SOP, serta dukungan anggaran kesejahteraan tahun depan menjadi kunci untuk meningkatkan kepuasan dan produktivitas pegawai.`
      : `Kesimpulan Umum: Mayoritas aspirasi pegawai dari ${data.sessionsCount} sesi FGD berfokus pada penguatan aspek ${topFocusNames}. Rekomendasi kebijakan di bawah ini disusun agar Yayasan dapat menjaga stabilitas kinerja dan meningkatkan kesejahteraan pegawai di tahun mendatang.`;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const narLines = doc.splitTextToSize(sanitizePdfText(narrativeSummary), maxWidth);
  ensureSpace(narLines.length * lh(9) + 8);
  doc.setTextColor(45, 45, 45);
  doc.text(narLines, margin, y);
  y += narLines.length * lh(9) + 8;

  // Bagian 2: Peta Masalah (Survei + FGD)
  addSection(
    "2. PETA MASALAH: KORELASI HASIL SURVEI & TEMUAN FGD",
    "Menyandingkan capaian angka survei pada setiap dimensi dengan penjelasan penyebab nyata di lapangan."
  );
  for (const dc of data.dimensionCorrelation) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    const headLines = doc.splitTextToSize(
      sanitizePdfText(`${dc.dimension} - ${dc.status_label}`),
      maxWidth
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const bodyLines = doc.splitTextToSize(sanitizePdfText(dc.fgd_explanation), maxWidth);
    const h = headLines.length * lh(9.2) + bodyLines.length * lh(8.5) + 12;

    ensureSpace(h);
    doc.setDrawColor(228, 228, 225);
    doc.line(margin, y - 4, pageWidth - margin, y - 4);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(25, 25, 25);
    doc.text(headLines, margin, y + 7);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(65, 65, 65);
    doc.text(bodyLines, margin, y + 7 + headLines.length * lh(9.2) + 2);
    y += h + 2;
  }

  // Bagian 3: Peta Kebutuhan per Level Jabatan
  if (data.levelNeeds.length > 0) {
    addSection(
      "3. PETA KEBUTUHAN PER LEVEL JABATAN",
      "Setiap kelompok jabatan memiliki tantangan kerja yang berbeda sehingga kebijakan tidak dapat disamaratakan."
    );
    for (const ln of data.levelNeeds) {
      const innerW = maxWidth - 18;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.2);
      const labelLines = doc.splitTextToSize(sanitizePdfText(ln.label), innerW);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const bodyLines = doc.splitTextToSize(
        sanitizePdfText(
          `Isu Utama: ${ln.dominant_issues}\nCatatan Lapangan Tim SDM: ${ln.observation_summary}`
        ),
        innerW
      );
      const h = 10 + labelLines.length * lh(9.2) + 2 + bodyLines.length * lh(8.5) + 8;

      ensureSpace(h + 4);
      doc.setFillColor(249, 249, 247);
      doc.setDrawColor(225, 225, 222);
      doc.roundedRect(margin, y - 6, maxWidth, h, 3, 3, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.2);
      doc.setTextColor(25, 25, 25);
      doc.text(labelLines, margin + 9, y + 7);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(60, 60, 60);
      doc.text(bodyLines, margin + 9, y + 7 + labelLines.length * lh(9.2) + 2);
      y += h + 6;
    }
  }

  // Bagian 4: Suara Pegawai & Akar Masalah
  addSection(
    "4. SUARA PEGAWAI & AKAR MASALAH (TERKURASI & ANONIM)",
    "Kutipan perwakilan peserta (tanpa identitas) beserta dampak dan akar masalah yang perlu dipahami pimpinan."
  );
  for (const t of data.topics) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    const titleLines = doc.splitTextToSize(
      sanitizePdfText(
        `#${t.rank} ${t.theme_category} (${t.urgency_label}) - Muncul di: ${t.groups_list.join(", ")}`
      ),
      maxWidth
    );
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    const quoteLines = doc.splitTextToSize(
      sanitizePdfText(`Suara Pegawai: "${t.sample_quote}"`),
      maxWidth
    );
    const extraParts: string[] = [];
    if (t.root_causes.length > 0) extraParts.push(`Akar Masalah: ${t.root_causes.join("; ")}`);
    if (t.impacts.length > 0) extraParts.push(`Dampak: ${t.impacts.join("; ")}`);
    doc.setFont("helvetica", "normal");
    const extraLines =
      extraParts.length > 0
        ? doc.splitTextToSize(sanitizePdfText(extraParts.join(" | ")), maxWidth)
        : [];
    const h =
      10 +
      titleLines.length * lh(9.2) +
      2 +
      quoteLines.length * lh(8.5) +
      (extraLines.length > 0 ? extraLines.length * lh(8.5) + 4 : 0) +
      6;

    ensureSpace(h);
    doc.setDrawColor(230, 230, 228);
    doc.line(margin, y - 4, pageWidth - margin, y - 4);
    let ty = y + 7;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(25, 25, 25);
    doc.text(titleLines, margin, ty);
    ty += titleLines.length * lh(9.2) + 2;

    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(50, 50, 50);
    doc.text(quoteLines, margin, ty);
    ty += quoteLines.length * lh(8.5) + 2;

    if (extraLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(75, 75, 75);
      doc.text(extraLines, margin, ty);
    }
    y += h + 2;
  }

  // Bagian 5: Klasifikasi Keputusan Kebijakan (Golongan A-D)
  addSection(
    "5. KLASIFIKASI KEPUTUSAN KEBIJAKAN YAYASAN (GOLONGAN A-D)",
    "Pengelompokan rekomendasi agar Pengurus Yayasan mengetahui keputusan mana yang berupa aturan, SOP, atau anggaran."
  );
  for (const pg of data.policyGroups) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    const pgTitleLines = doc.splitTextToSize(sanitizePdfText(pg.title), maxWidth);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.3);
    const pgSubLines = doc.splitTextToSize(sanitizePdfText(pg.subtitle), maxWidth);

    ensureSpace(pgTitleLines.length * lh(9.5) + pgSubLines.length * lh(8.3) + 18);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(25, 25, 25);
    doc.text(pgTitleLines, margin, y);
    y += pgTitleLines.length * lh(9.5) + 2;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.3);
    doc.setTextColor(100, 100, 100);
    doc.text(pgSubLines, margin, y);
    y += pgSubLines.length * lh(8.3) + 4;

    for (const item of pg.items) {
      const txt = sanitizePdfText(`- ${item.topic} [${item.groups}]: ${item.recommendation}`);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.7);
      const lines = doc.splitTextToSize(txt, maxWidth - 10);
      ensureSpace(lines.length * lh(8.7) + 4);
      doc.setTextColor(40, 40, 40);
      doc.text(lines, margin + 8, y);
      y += lines.length * lh(8.7) + 4;
    }
    y += 4;
  }

  // Bagian 6: Rencana Aksi Tahun Depan
  addSection(
    "6. RENCANA AKSI & TARGET PEMBENAHAN TAHUN DEPAN",
    "Ringkasan program tindak lanjut, penanggung jawab, kebutuhan anggaran, dan indikator keberhasilan."
  );
  for (const ap of data.actionPlan) {
    const innerW = maxWidth - 16;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.8);
    const headLines = doc.splitTextToSize(
      sanitizePdfText(`${ap.program} (${ap.golongan})`),
      innerW
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.3);
    const metaLines = doc.splitTextToSize(
      sanitizePdfText(
        `PIC: ${ap.pic} | Jadwal: ${ap.timeline} | Anggaran: ${ap.needs_budget}\nTarget Keberhasilan: ${ap.target}`
      ),
      innerW
    );
    const h = 10 + headLines.length * lh(8.8) + 2 + metaLines.length * lh(8.3) + 8;

    ensureSpace(h + 4);
    doc.setFillColor(248, 248, 246);
    doc.setDrawColor(230, 230, 228);
    doc.roundedRect(margin, y - 6, maxWidth, h, 3, 3, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.8);
    doc.setTextColor(25, 25, 25);
    doc.text(headLines, margin + 8, y + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.3);
    doc.setTextColor(65, 65, 65);
    doc.text(metaLines, margin + 8, y + 6 + headLines.length * lh(8.8) + 2);
    y += h + 6;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text(
      `Laporan Kebijakan HC/OD Yayasan Dar el-Iman (Anonim) - Halaman ${p} dari ${totalPages}`,
      margin,
      pageHeight - 24
    );
  }

  return Buffer.from(doc.output("arraybuffer"));
}

function makeDocxHeaderRow(headers: string[]) {
  return new TableRow({
    tableHeader: true,
    children: headers.map(
      (text) =>
        new TableCell({
          shading: { fill: "191919" },
          children: [
            new Paragraph({
              children: [new TextRun({ text, bold: true, size: 18, color: "FFFFFF" })],
            }),
          ],
        })
    ),
  });
}

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 1, color: "D9D9D6" },
  bottom: { style: BorderStyle.SINGLE, size: 1, color: "D9D9D6" },
  left: { style: BorderStyle.SINGLE, size: 1, color: "D9D9D6" },
  right: { style: BorderStyle.SINGLE, size: 1, color: "D9D9D6" },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "EDEDEA" },
  insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "EDEDEA" },
};

async function generateDocxBuffer(data: ExecutiveReportData): Promise<Buffer> {
  const satDisplay =
    data.overallSatisfiedPct !== null
      ? `${data.overallSatisfiedPct.toFixed(1)}% (Target ${data.csiTargetPct}%)`
      : "Sedang diproses";
  const topFocus = data.topics
    .slice(0, 4)
    .map((t) => t.theme_category)
    .join(", ");

  const correlationTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Dimensi Kepuasan",
        "Capaian Survei",
        "Penjelasan Temuan Lapangan (FGD)",
      ]),
      ...data.dimensionCorrelation.map(
        (dc) =>
          new TableRow({
            children: [dc.dimension, dc.status_label, dc.fgd_explanation].map(
              (val) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: val, size: 17 })] })],
                })
            ),
          })
      ),
    ],
  });

  const levelTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Kelompok / Level Jabatan",
        "Isu Dominan",
        "Catatan Observasi Lapangan Tim SDM",
      ]),
      ...data.levelNeeds.map(
        (ln) =>
          new TableRow({
            children: [ln.label, ln.dominant_issues, ln.observation_summary].map(
              (val) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: val, size: 17 })] })],
                })
            ),
          })
      ),
    ],
  });

  const actionPlanTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Program / Rekomendasi Kebijakan",
        "Klasifikasi",
        "Penanggung Jawab (PIC)",
        "Jadwal & Anggaran",
        "Target Keberhasilan",
      ]),
      ...data.actionPlan.map(
        (ap) =>
          new TableRow({
            children: [
              ap.program,
              ap.golongan,
              ap.pic,
              `${ap.timeline}\nAnggaran: ${ap.needs_budget}`,
              ap.target,
            ].map(
              (val) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: val, size: 16 })] })],
                })
            ),
          })
      ),
    ],
  });

  const voiceParagraphs: Paragraph[] = [];
  for (const t of data.topics) {
    voiceParagraphs.push(
      new Paragraph({
        spacing: { before: 140, after: 40 },
        children: [
          new TextRun({
            text: `#${t.rank} ${t.theme_category} (${t.urgency_label}) — Disoroti oleh: ${t.groups_list.join(", ")}`,
            bold: true,
            size: 19,
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: `Suara Pegawai: "${t.sample_quote}"`,
            italics: true,
            size: 18,
          }),
        ],
      })
    );
    if (t.root_causes.length > 0 || t.impacts.length > 0) {
      voiceParagraphs.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: [
                t.root_causes.length > 0 ? `Akar Masalah: ${t.root_causes.join("; ")}.` : "",
                t.impacts.length > 0 ? `Dampak: ${t.impacts.join("; ")}.` : "",
              ]
                .filter(Boolean)
                .join(" "),
              size: 17,
              color: "555555",
            }),
          ],
        })
      );
    }
  }

  const policyParagraphs: Paragraph[] = [];
  for (const pg of data.policyGroups) {
    policyParagraphs.push(
      new Paragraph({
        spacing: { before: 160, after: 40 },
        children: [new TextRun({ text: pg.title, bold: true, size: 20 })],
      }),
      new Paragraph({
        spacing: { after: 60 },
        children: [new TextRun({ text: pg.subtitle, size: 17, color: "666666" })],
      })
    );
    for (const item of pg.items) {
      policyParagraphs.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({ text: `• ${item.topic} `, bold: true, size: 18 }),
            new TextRun({ text: `[${item.groups}]: `, size: 17, color: "555555" }),
            new TextRun({ text: item.recommendation, size: 18 }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
          },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.LEFT,
            heading: HeadingLevel.HEADING_1,
            children: [
              new TextRun({
                text: "LAPORAN HASIL KEPUASAN PEGAWAI & REKOMENDASI KEBIJAKAN YAYASAN",
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: `Dasar Perencanaan Pengembangan Organisasi (OD) & Kesejahteraan Pegawai Tahun Depan — Yayasan Dar el-Iman (${data.generatedDate})`,
                size: 19,
                color: "555555",
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun({ text: "1. Ringkasan Eksekutif (Gambaran Besar)", bold: true })],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: `• Partisipasi Survei: ${data.respondedCount} dari ${data.activeEmployees} pegawai aktif (${data.participationPct.toFixed(1)}%)\n• Tingkat Kepuasan Pegawai: ${satDisplay}\n• Cakupan Aspirasi FGD: ${data.sessionsCount} sesi kelompok jabatan\n• Fokus Isu Terbesar: ${topFocus || "-"}`,
                size: 18,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 160, after: 80 },
            children: [
              new TextRun({ text: "2. Peta Masalah: Korelasi Hasil Survei & Temuan FGD", bold: true }),
            ],
          }),
          correlationTable,
          ...(data.levelNeeds.length > 0
            ? [
                new Paragraph({
                  heading: HeadingLevel.HEADING_2,
                  spacing: { before: 200, after: 80 },
                  children: [
                    new TextRun({ text: "3. Peta Kebutuhan per Level Jabatan", bold: true }),
                  ],
                }),
                levelTable,
              ]
            : []),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [
              new TextRun({ text: "4. Suara Pegawai & Akar Masalah (Anonim)", bold: true }),
            ],
          }),
          ...voiceParagraphs,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [
              new TextRun({
                text: "5. Klasifikasi Keputusan Kebijakan Yayasan (Golongan A–D)",
                bold: true,
              }),
            ],
          }),
          ...policyParagraphs,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [
              new TextRun({
                text: "6. Rencana Aksi & Target Pembenahan Tahun Depan",
                bold: true,
              }),
            ],
          }),
          actionPlanTable,
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

function generateXlsxBuffer(data: ExecutiveReportData): Buffer {
  const wb = XLSX.utils.book_new();

  const wsExec = XLSX.utils.json_to_sheet([
    { Aspek: "Organisasi", Keterangan: "Yayasan Dar el-Iman" },
    { Aspek: "Tanggal Laporan", Keterangan: data.generatedDate },
    {
      Aspek: "Partisipasi Survei",
      Keterangan: `${data.respondedCount} / ${data.activeEmployees} pegawai (${data.participationPct.toFixed(1)}%)`,
    },
    {
      Aspek: "Tingkat Kepuasan (CSI >= 80)",
      Keterangan:
        data.overallSatisfiedPct !== null
          ? `${data.overallSatisfiedPct.toFixed(1)}% (Target ${data.csiTargetPct}%)`
          : "-",
    },
    { Aspek: "Jumlah Sesi FGD Terlaksana", Keterangan: `${data.sessionsCount} sesi` },
    {
      Aspek: "Fokus Isu Terbesar",
      Keterangan: data.topics
        .slice(0, 4)
        .map((t) => t.theme_category)
        .join(", "),
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsExec, "1. Ringkasan Eksekutif");

  const wsCorr = XLSX.utils.json_to_sheet(
    data.dimensionCorrelation.map((dc) => ({
      "Dimensi Kepuasan": dc.dimension,
      "Capaian Survei": dc.status_label,
      "Penjelasan Temuan FGD": dc.fgd_explanation,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsCorr, "2. Peta Masalah CSI-FGD");

  const wsLevels = XLSX.utils.json_to_sheet(
    data.levelNeeds.map((ln) => ({
      "Level / Kelompok Jabatan": ln.label,
      "Isu Dominan": ln.dominant_issues,
      "Catatan Observasi Tim SDM": ln.observation_summary,
      "Contoh Suara Pegawai (Anonim)": ln.key_voice,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsLevels, "3. Kebutuhan per Level");

  const wsPlan = XLSX.utils.json_to_sheet(
    data.actionPlan.map((ap) => ({
      "Program / Rekomendasi Kebijakan": ap.program,
      "Klasifikasi (Gol. A-D)": ap.golongan,
      "Penanggung Jawab (PIC)": ap.pic,
      "Target Waktu": ap.timeline,
      "Butuh Anggaran": ap.needs_budget,
      "Target Keberhasilan": ap.target,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsPlan, "4. Rencana Aksi Tahun Depan");

  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const format = (searchParams.get("format") || "pdf").toLowerCase();

    const settingsRows = await queryAll<{ key: string; value: string }>(
      "SELECT `key`, value FROM system_settings"
    );
    const settings: Record<string, string> = {};
    for (const s of settingsRows) settings[s.key] = s.value;
    const csiTargetPct = Number(settings.satisfaction_target_pct || 80);

    const empTotals = await queryOne<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
    );
    const activeEmployees = Number(empTotals?.cnt || settings.active_employees_total || 513);

    const filledTotals = await queryOne<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif' AND survey_p1_filled = 1"
    );
    const respondedCount = Number(filledTotals?.cnt || 0);
    const participationPct =
      activeEmployees > 0 ? (respondedCount / activeEmployees) * 100 : 0;

    const surveyRows = await queryAll<SurveyDimensionRow>(
      `SELECT dimension, respondent_count, avg_csi, satisfied_pct
       FROM survey_aggregate_results
       WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
       ORDER BY id ASC`
    );

    const overallRow = surveyRows.find((r) =>
      ["keseluruhan", "overall", "total"].includes(r.dimension.toLowerCase())
    );
    const dimensionScores = surveyRows.filter(
      (r) => !["keseluruhan", "overall", "total"].includes(r.dimension.toLowerCase())
    );

    const overallSatisfiedPct =
      overallRow?.satisfied_pct ??
      (dimensionScores.length > 0
        ? dimensionScores.reduce((a, b) => a + Number(b.satisfied_pct || 0), 0) /
          dimensionScores.length
        : null);

    const sessions = await queryAll<SessionSummaryRow>(
      `SELECT s.id, s.plan_code, g.name as group_name, s.session_date,
              s.participant_count, s.status,
              tr.team_observation_notes, tr.team_consensus_level,
              tr.team_urgency_score
       FROM fgd_sessions s
       JOIN fgd_job_groups g ON s.group_id = g.id
       LEFT JOIN fgd_transcripts tr ON tr.session_id = s.id
       ORDER BY s.id ASC`
    );

    const rows = await queryAll<ThemeExportRow>(
      `SELECT t.*, s.plan_code, s.session_date, g.name as group_name
       FROM fgd_qualitative_themes t
       JOIN fgd_sessions s ON t.session_id = s.id
       JOIN fgd_job_groups g ON s.group_id = g.id
       ORDER BY COALESCE(t.relevance_score, 0) DESC, t.id DESC`
    );

    const reportData = buildExecutiveData(
      activeEmployees,
      respondedCount,
      participationPct,
      overallSatisfiedPct,
      csiTargetPct,
      dimensionScores,
      sessions,
      rows
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "EXPORT",
      entityType: "FGD_REPORT",
      summary: `Mengekspor Laporan Kebijakan HC/OD Ramah Pimpinan (format: ${format.toUpperCase()})`,
    });

    if (format === "docx") {
      const buf = await generateDocxBuffer(reportData);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition":
            'attachment; filename="Laporan_Kebijakan_HC_OD_Yayasan.docx"',
        },
      });
    }

    if (format === "xlsx") {
      const buf = generateXlsxBuffer(reportData);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="Laporan_Kebijakan_HC_OD_Yayasan.xlsx"',
        },
      });
    }

    const pdfBuf = generatePdfBuffer(reportData);
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="Laporan_Kebijakan_HC_OD_Yayasan.pdf"',
      },
    });
  } catch (err) {
    console.error("FGD executive report export error:", err);
    return NextResponse.json(
      { error: "Gagal mengekspor laporan kebijakan HC/OD." },
      { status: 500 }
    );
  }
}
