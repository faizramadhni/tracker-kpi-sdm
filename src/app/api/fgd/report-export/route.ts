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
  word_count: number | null;
}

interface SurveyDimensionRow {
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
}

interface RankedSummary {
  rank: number;
  theme_category: string;
  session_count: number;
  groups_affected: string;
  total_frequency: number;
  total_stickers: number;
  avg_urgency: number;
  composite_score: number;
  is_strong_theme: boolean;
  csi_dimensions: string;
  csi_dim_list: string[];
  action_categories: string;
  action_codes: string[];
  sample_quote: string;
  impacts: string[];
  root_causes: string[];
  solutions: string[];
}

interface ActionRoadmapItem {
  theme_category: string;
  golongan_code: string;
  golongan_label: string;
  csi_dimension: string;
  groups_affected: string;
  priority_label: string;
  horizon: string;
  recommendation: string;
  success_metric: string;
}

interface ReportContextData {
  activeEmployees: number;
  respondedCount: number;
  participationPct: number;
  overallSatisfiedPct: number | null;
  overallAvgCsi: number | null;
  csiTargetPct: number;
  dimensionScores: SurveyDimensionRow[];
  sessions: SessionSummaryRow[];
  rows: ThemeExportRow[];
  ranked: RankedSummary[];
  roadmap: ActionRoadmapItem[];
}

const GOLONGAN_LABELS: Record<string, string> = {
  A: "Gol. A — Kebijakan & Peraturan Yayasan",
  B: "Gol. B — Pengembangan Organisasi, SOP & Komunikasi",
  C: "Gol. C — Kesejahteraan Pegawai, Sarana & Anggaran",
  D: "Gol. D — Eskalasi Lintas Bidang / Di Luar Kewenangan SDM",
};

const GOLONGAN_SHORT: Record<string, string> = {
  A: "Gol. A (Kebijakan/Peraturan)",
  B: "Gol. B (OD/SOP/Komunikasi)",
  C: "Gol. C (Kesejahteraan/Anggaran)",
  D: "Gol. D (Luar Kewenangan SDM)",
};

const CONSENSUS_LABELS: Record<string, string> = {
  MAYORITAS: "Mayoritas Sepakat",
  SEBAGIAN: "Sebagian Peserta",
  TUNGGAL: "Pendapat Tunggal",
};

function sanitizePdfText(str: string): string {
  return String(str || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

function buildRankedSummaries(rows: ThemeExportRow[]): RankedSummary[] {
  const map = new Map<
    string,
    {
      theme_category: string;
      sessionIds: Set<number>;
      groups: Set<string>;
      total_frequency: number;
      total_stickers: number;
      max_relevance_score: number;
      avg_urgency_sum: number;
      count: number;
      is_strong_theme: boolean;
      csi_dimensions: Set<string>;
      action_categories: Set<string>;
      sample_quote: string;
      impacts: Set<string>;
      root_causes: Set<string>;
      solutions: Set<string>;
    }
  >();

  for (const r of rows) {
    let entry = map.get(r.theme_category);
    if (!entry) {
      entry = {
        theme_category: r.theme_category,
        sessionIds: new Set(),
        groups: new Set(),
        total_frequency: 0,
        total_stickers: 0,
        max_relevance_score: 0,
        avg_urgency_sum: 0,
        count: 0,
        is_strong_theme: false,
        csi_dimensions: new Set(),
        action_categories: new Set(),
        sample_quote: r.anonymized_quote,
        impacts: new Set(),
        root_causes: new Set(),
        solutions: new Set(),
      };
      map.set(r.theme_category, entry);
    }
    entry.sessionIds.add(r.session_id);
    entry.groups.add(r.plan_code ? `${r.plan_code} (${r.group_name})` : r.group_name);
    entry.total_frequency += Number(r.frequency || 0);
    entry.total_stickers += Number(r.sticker_count || 0);
    entry.max_relevance_score = Math.max(
      entry.max_relevance_score,
      Number(r.relevance_score || 0)
    );
    entry.avg_urgency_sum += Number(r.team_urgency_score || 3);
    entry.count += 1;
    if (r.is_strong_theme === 1) entry.is_strong_theme = true;
    if (r.csi_dimension) entry.csi_dimensions.add(r.csi_dimension);
    if (r.action_category) entry.action_categories.add(r.action_category);
    if (r.impact_note?.trim()) entry.impacts.add(r.impact_note.trim());
    if (r.root_cause_note?.trim()) entry.root_causes.add(r.root_cause_note.trim());
    if (r.proposed_solution?.trim()) entry.solutions.add(r.proposed_solution.trim());
  }

  return Array.from(map.values())
    .map((e) => {
      const sessionCount = e.sessionIds.size;
      const compositeScore =
        e.max_relevance_score + (sessionCount > 1 ? (sessionCount - 1) * 15 : 0);
      const csiList = Array.from(e.csi_dimensions);
      const actionCodes = Array.from(e.action_categories);
      return {
        rank: 0,
        theme_category: e.theme_category,
        session_count: sessionCount,
        groups_affected: Array.from(e.groups).join(", "),
        total_frequency: e.total_frequency,
        total_stickers: e.total_stickers,
        avg_urgency: Number((e.avg_urgency_sum / Math.max(1, e.count)).toFixed(1)),
        composite_score: compositeScore,
        is_strong_theme: e.is_strong_theme || sessionCount >= 2,
        csi_dimensions: csiList.join(", ") || "-",
        csi_dim_list: csiList,
        action_categories:
          actionCodes.map((c) => GOLONGAN_SHORT[c] || `Gol. ${c}`).join(", ") || "-",
        action_codes: actionCodes,
        sample_quote: e.sample_quote,
        impacts: Array.from(e.impacts),
        root_causes: Array.from(e.root_causes),
        solutions: Array.from(e.solutions),
      };
    })
    .sort((a, b) => b.composite_score - a.composite_score)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function buildActionRoadmap(ranked: RankedSummary[]): ActionRoadmapItem[] {
  const items: ActionRoadmapItem[] = [];
  for (const r of ranked) {
    const code = r.action_codes[0] || "B";
    const priorityLabel =
      r.is_strong_theme || r.avg_urgency >= 4 || r.composite_score >= 60
        ? "PRIORITAS TINGGI"
        : r.composite_score >= 35
        ? "PRIORITAS SEDANG"
        : "MONITORING";
    const horizon =
      code === "B"
        ? "Quick Win (0-3 Bulan)"
        : code === "A"
        ? "Jangka Menengah (3-6 Bulan)"
        : code === "C"
        ? "Siklus Anggaran (3-12 Bulan)"
        : "Eskalasi Pengurus (3-6 Bulan)";
    const recommendation =
      r.solutions.length > 0
        ? r.solutions.join(" | ")
        : `Susun kajian kebijakan/intervensi ${r.theme_category} bersama pimpinan unit terkait.`;
    const successMetric = `Kenaikan proporsi CSI >= 80 pada dimensi ${
      r.csi_dimensions !== "-" ? r.csi_dimensions : r.theme_category
    } di Survei Putaran 2 (Target >= 80%).`;

    items.push({
      theme_category: r.theme_category,
      golongan_code: code,
      golongan_label: GOLONGAN_LABELS[code] || `Golongan ${code}`,
      csi_dimension: r.csi_dimensions,
      groups_affected: r.groups_affected,
      priority_label: priorityLabel,
      horizon,
      recommendation,
      success_metric: successMetric,
    });
  }
  return items;
}

function generatePdfBuffer(ctx: ReportContextData): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const maxWidth = pageWidth - margin * 2;
  let y = 44;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 46) {
      doc.addPage();
      y = 44;
    }
  };

  const addSectionTitle = (title: string) => {
    ensureSpace(34);
    y += 6;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.5);
    doc.setTextColor(25, 25, 25);
    doc.text(sanitizePdfText(title), margin, y);
    y += 6;
    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.8);
    doc.line(margin, y, pageWidth - margin, y);
    doc.setLineWidth(0.5);
    y += 14;
  };

  // Header Dokumen Eksekutif HC & OD
  doc.setFillColor(25, 25, 25);
  doc.rect(margin, y - 10, maxWidth, 56, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("LAPORAN KEPUASAN PEGAWAI & REKOMENDASI KEBIJAKAN HC / OD", margin + 12, y + 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(
      `Yayasan Dar el-Iman | Integrasi Survei Kuantitatif, Transkrip FGD & Observasi SDM | ${new Date().toLocaleDateString("id-ID")}`
    ),
    margin + 12,
    y + 28
  );
  y += 62;

  // 1. Ringkasan Eksekutif
  addSectionTitle("1. RINGKASAN EKSEKUTIF & KONTEKS KEBIJAKAN (HC / OD)");
  const strongCount = ctx.ranked.filter((r) => r.is_strong_theme).length;
  const satText =
    ctx.overallSatisfiedPct !== null
      ? `${ctx.overallSatisfiedPct.toFixed(1)}% (Target ${ctx.csiTargetPct}%, Gap ${(ctx.csiTargetPct - ctx.overallSatisfiedPct).toFixed(1)}%)`
      : "Belum tersedia / Terkunci";
  const avgCsiText = ctx.overallAvgCsi !== null ? `${ctx.overallAvgCsi.toFixed(1)} / 100` : "-";

  const execSummaryLines = [
    `Laporan ini disusun oleh Human Capital & Organizational Development (HC/OD) sebagai dasar pengambilan keputusan strategis dalam pengembangan organisasi dan kesejahteraan pegawai Yayasan Dar el-Iman.`,
    `- Partisipasi Survei Putaran 1: ${ctx.respondedCount} dari ${ctx.activeEmployees} pegawai aktif (${ctx.participationPct.toFixed(1)}%).`,
    `- Proporsi Pegawai Puas (CSI >= 80): ${satText} | Rata-rata CSI Keseluruhan: ${avgCsiText}.`,
    `- Cakupan Triangulasi FGD: ${ctx.sessions.length} sesi terdokumentasi, ${ctx.rows.length} temuan tema, dengan ${strongCount} Tema Kuat lintas level jabatan.`,
    `- Prinsip Kerahasiaan: Seluruh temuan kualitatif dan kutipan telah dianonimkan tanpa identitas individu.`,
  ];

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(45, 45, 45);
  for (const para of execSummaryLines) {
    const lines = doc.splitTextToSize(sanitizePdfText(para), maxWidth);
    ensureSpace(lines.length * 12 + 4);
    doc.text(lines, margin, y);
    y += lines.length * 12 + 3;
  }

  // 2. Hasil Survei Kuantitatif per Dimensi CSI
  if (ctx.dimensionScores.length > 0) {
    addSectionTitle("2. BASELINE KUANTITATIF: SKOR CSI PER DIMENSI SURVEI");
    for (const d of ctx.dimensionScores) {
      const sat = d.satisfied_pct !== null ? `${d.satisfied_pct.toFixed(1)}%` : "-";
      const avg = d.avg_csi !== null ? `${d.avg_csi.toFixed(1)}` : "-";
      const status =
        d.satisfied_pct === null
          ? "N/A"
          : d.satisfied_pct >= ctx.csiTargetPct
          ? "Memenuhi Target"
          : d.satisfied_pct >= 60
          ? "Perlu Intervensi OD"
          : "Prioritas Kritis (<60%)";
      const line = sanitizePdfText(
        `${d.dimension} | n=${d.respondent_count} | Avg CSI: ${avg} | Puas (CSI>=80): ${sat} | Status: ${status}`
      );
      const wrapped = doc.splitTextToSize(line, maxWidth - 12);
      ensureSpace(wrapped.length * 12 + 8);
      doc.setFillColor(248, 248, 246);
      doc.rect(margin, y - 9, maxWidth, wrapped.length * 12 + 6, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.setTextColor(35, 35, 35);
      doc.text(wrapped, margin + 6, y + 2);
      y += wrapped.length * 12 + 8;
    }
  }

  // 3. Profil Sesi & Observasi Lapangan SDM
  if (ctx.sessions.length > 0) {
    addSectionTitle("3. PROFIL PELAKSANAAN FGD & OBSERVASI TIM SDM");
    for (const s of ctx.sessions) {
      const header = sanitizePdfText(
        `${s.plan_code ? `${s.plan_code} - ` : ""}Sesi #${s.id} (${s.group_name}) | ${s.session_date} | ${s.participant_count} peserta | Status: ${s.status}`
      );
      const obs = s.team_observation_notes
        ? `Observasi Tim (${CONSENSUS_LABELS[s.team_consensus_level || ""] || s.team_consensus_level || "-"}, Urgensi ${s.team_urgency_score ?? "-"}/5): ${s.team_observation_notes}`
        : "Observasi Tim: Belum ada catatan observasi lapangan tambahan.";
      const obsLines = doc.splitTextToSize(sanitizePdfText(obs), maxWidth - 14);
      const h = 18 + obsLines.length * 11 + 8;
      ensureSpace(h);
      doc.setDrawColor(225, 225, 222);
      doc.roundedRect(margin, y - 8, maxWidth, h, 3, 3, "S");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(25, 25, 25);
      doc.text(header, margin + 7, y + 4);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(70, 70, 70);
      doc.text(obsLines, margin + 7, y + 16);
      y += h + 6;
    }
  }

  // 4. Peringkat Tema Paling Relevan & Korelasi CSI
  addSectionTitle("4. PERINGKAT TEMA STRATEGIS & KORELASI DIMENSI CSI");
  if (ctx.ranked.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text("Belum ada data analisis tema yang tersimpan.", margin, y);
    y += 16;
  } else {
    for (const item of ctx.ranked) {
      const titleLine = sanitizePdfText(
        `#${item.rank} ${item.theme_category} - Skor Relevansi ${item.composite_score} [${
          item.is_strong_theme ? "TEMA KUAT" : "Tema Tunggal"
        }]`
      );
      const metaLine = sanitizePdfText(
        `Dimensi CSI: ${item.csi_dimensions} | ${item.action_categories} | Kelompok Terdampak: ${item.groups_affected}`
      );
      const statsLine = sanitizePdfText(
        `Metrik: ${item.session_count} sesi | ${item.total_stickers} stiker | ${item.total_frequency}x sebutan | Urgensi ${item.avg_urgency}/5`
      );
      const quoteLines = doc.splitTextToSize(
        sanitizePdfText(`Suara Pegawai (Anonim): "${item.sample_quote}"`),
        maxWidth - 16
      );
      const metaLines = doc.splitTextToSize(metaLine, maxWidth - 16);
      const extraLines: string[] = [];
      if (item.root_causes.length > 0) {
        extraLines.push(`Akar Masalah: ${item.root_causes.join("; ")}`);
      }
      if (item.impacts.length > 0) {
        extraLines.push(`Dampak Organisasi: ${item.impacts.join("; ")}`);
      }
      const extraWrapped =
        extraLines.length > 0
          ? doc.splitTextToSize(sanitizePdfText(extraLines.join(" | ")), maxWidth - 16)
          : [];

      const blockHeight =
        22 +
        metaLines.length * 11 +
        13 +
        quoteLines.length * 11 +
        extraWrapped.length * 11 +
        12;

      ensureSpace(blockHeight);
      doc.setFillColor(248, 248, 246);
      doc.setDrawColor(220, 220, 218);
      doc.roundedRect(margin, y - 6, maxWidth, blockHeight - 4, 4, 4, "FD");

      let cy = y + 8;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.8);
      doc.setTextColor(25, 25, 25);
      doc.text(titleLine, margin + 8, cy);
      cy += 13;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.3);
      doc.setTextColor(80, 80, 80);
      doc.text(metaLines, margin + 8, cy);
      cy += metaLines.length * 11;

      doc.text(statsLine, margin + 8, cy);
      cy += 12;

      doc.setFont("helvetica", "italic");
      doc.setTextColor(40, 40, 40);
      doc.text(quoteLines, margin + 8, cy);
      cy += quoteLines.length * 11;

      if (extraWrapped.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(65, 65, 65);
        doc.text(extraWrapped, margin + 8, cy + 2);
      }

      y += blockHeight + 4;
    }
  }

  // 5. Rekomendasi Kebijakan OD & Kesejahteraan + Roadmap
  addSectionTitle("5. REKOMENDASI KEBIJAKAN HC/OD, KESEJAHTERAAN & ROADMAP IMPLEMENTASI");
  for (const rm of ctx.roadmap) {
    const head = sanitizePdfText(
      `[${rm.priority_label}] ${rm.theme_category} -> ${rm.golongan_label}`
    );
    const bodyText = sanitizePdfText(
      `Horizon: ${rm.horizon} | Sasaran: ${rm.groups_affected}\nRekomendasi Kebijakan / Solusi: ${rm.recommendation}\nIndikator Keberhasilan: ${rm.success_metric}`
    );
    const bodyLines = doc.splitTextToSize(bodyText, maxWidth - 14);
    const h = 18 + bodyLines.length * 11 + 8;
    ensureSpace(h);
    doc.setDrawColor(220, 220, 218);
    doc.line(margin, y - 4, pageWidth - margin, y - 4);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(25, 25, 25);
    doc.text(head, margin, y + 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(55, 55, 55);
    doc.text(bodyLines, margin, y + 20);
    y += h + 4;
  }

  // Footer nomor halaman
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text(
      `Dokumen Internal HC/OD Yayasan Dar el-Iman (Anonim) - Halaman ${p} dari ${totalPages}`,
      margin,
      pageHeight - 20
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
              children: [new TextRun({ text, bold: true, size: 17, color: "FFFFFF" })],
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

async function generateDocxBuffer(ctx: ReportContextData): Promise<Buffer> {
  const strongCount = ctx.ranked.filter((r) => r.is_strong_theme).length;
  const satText =
    ctx.overallSatisfiedPct !== null
      ? `${ctx.overallSatisfiedPct.toFixed(1)}% (Target ${ctx.csiTargetPct}%, Gap ${(ctx.csiTargetPct - ctx.overallSatisfiedPct).toFixed(1)}%)`
      : "Belum tersedia";

  const csiTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Dimensi Survei CSI",
        "Responden (n)",
        "Rata-rata CSI",
        "Proporsi Puas (CSI >= 80)",
        "Status & Implikasi OD",
      ]),
      ...ctx.dimensionScores.map((d) => {
        const status =
          d.satisfied_pct === null
            ? "N/A"
            : d.satisfied_pct >= ctx.csiTargetPct
            ? "Memenuhi Target"
            : d.satisfied_pct >= 60
            ? "Perlu Intervensi OD"
            : "Prioritas Kritis (<60%)";
        return new TableRow({
          children: [
            d.dimension,
            String(d.respondent_count),
            d.avg_csi !== null ? d.avg_csi.toFixed(1) : "-",
            d.satisfied_pct !== null ? `${d.satisfied_pct.toFixed(1)}%` : "-",
            status,
          ].map(
            (val) =>
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: val, size: 17 })] })],
              })
          ),
        });
      }),
    ],
  });

  const sessionTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Sesi & Kelompok Jabatan",
        "Tanggal & Peserta",
        "Konsensus & Urgensi",
        "Observasi Lapangan Tim SDM",
      ]),
      ...ctx.sessions.map(
        (s) =>
          new TableRow({
            children: [
              `${s.plan_code ? `${s.plan_code} — ` : ""}Sesi #${s.id} (${s.group_name})`,
              `${s.session_date} (${s.participant_count} org, ${s.status})`,
              `${CONSENSUS_LABELS[s.team_consensus_level || ""] || s.team_consensus_level || "-"} | Urgensi ${s.team_urgency_score ?? "-"}/5`,
              s.team_observation_notes || "Belum ada catatan observasi tambahan.",
            ].map(
              (val) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: val, size: 17 })] })],
                })
            ),
          })
      ),
    ],
  });

  const rankedTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Peringkat & Tema",
        "Korelasi CSI & Golongan",
        "Metrik Triangulasi",
        "Suara Pegawai (Anonim) & Akar Masalah",
      ]),
      ...ctx.ranked.map(
        (r) =>
          new TableRow({
            children: [
              new TableCell({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `#${r.rank} ${r.theme_category}`,
                        bold: true,
                        size: 18,
                      }),
                    ],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: r.is_strong_theme ? "Tema Kuat Lintas Level" : "Tema Tunggal",
                        size: 15,
                        color: "2F6F4E",
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: `CSI: ${r.csi_dimensions}`, size: 17 })],
                  }),
                  new Paragraph({
                    children: [new TextRun({ text: r.action_categories, size: 16, color: "555555" })],
                  }),
                  new Paragraph({
                    children: [new TextRun({ text: `Unit/Level: ${r.groups_affected}`, size: 15, color: "777777" })],
                  }),
                ],
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: `Skor ${r.composite_score}`, bold: true, size: 18 })],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `${r.session_count} sesi | ${r.total_stickers} stiker | ${r.total_frequency}x | Urgensi ${r.avg_urgency}/5`,
                        size: 16,
                        color: "555555",
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: `"${r.sample_quote}"`, italics: true, size: 16 })],
                  }),
                  ...(r.root_causes.length > 0
                    ? [
                        new Paragraph({
                          children: [
                            new TextRun({ text: "Akar Masalah: ", bold: true, size: 15 }),
                            new TextRun({ text: r.root_causes.join("; "), size: 15 }),
                          ],
                        }),
                      ]
                    : []),
                ],
              }),
            ],
          })
      ),
    ],
  });

  const roadmapTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      makeDocxHeaderRow([
        "Prioritas & Tema",
        "Pilar Kebijakan (Gol. A–D)",
        "Rekomendasi Intervensi HC / OD & Kesejahteraan",
        "Horizon & Target Keberhasilan",
      ]),
      ...ctx.roadmap.map(
        (rm) =>
          new TableRow({
            children: [
              `${rm.priority_label}\n${rm.theme_category}`,
              `${rm.golongan_label}\n(Sasaran: ${rm.groups_affected})`,
              rm.recommendation,
              `${rm.horizon}\nTarget: ${rm.success_metric}`,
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

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.LEFT,
            heading: HeadingLevel.HEADING_1,
            children: [
              new TextRun({
                text: "LAPORAN KEPUASAN PEGAWAI & REKOMENDASI KEBIJAKAN HC / OD",
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: `Yayasan Dar el-Iman — Tracker KPI SDM-CUS-002 | Integrasi Survei Kuantitatif, Transkrip FGD & Observasi Bidang SDM (${new Date().toLocaleDateString("id-ID")})`,
                size: 19,
                color: "555555",
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 80 },
            children: [new TextRun({ text: "1. Ringkasan Eksekutif & Konteks Kebijakan", bold: true })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: `Laporan ini disusun dari sudut pandang Human Capital & Organizational Development (HC/OD) sebagai landasan penetapan kebijakan pengembangan organisasi dan kesejahteraan pegawai. Seluruh data kualitatif telah dianonimkan tanpa menyebut identitas individu.`,
                size: 19,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: `• Partisipasi Survei: ${ctx.respondedCount} / ${ctx.activeEmployees} pegawai aktif (${ctx.participationPct.toFixed(1)}%) | Proporsi Puas (CSI >= 80): ${satText} | Rata-rata CSI: ${ctx.overallAvgCsi !== null ? ctx.overallAvgCsi.toFixed(1) : "-"}\n• Cakupan FGD: ${ctx.sessions.length} sesi terdokumentasi | ${ctx.rows.length} temuan tema | ${strongCount} Tema Kuat lintas level jabatan.`,
                size: 18,
              }),
            ],
          }),
          ...(ctx.dimensionScores.length > 0
            ? [
                new Paragraph({
                  heading: HeadingLevel.HEADING_2,
                  spacing: { before: 160, after: 80 },
                  children: [
                    new TextRun({ text: "2. Baseline Kuantitatif: Skor CSI per Dimensi Survei", bold: true }),
                  ],
                }),
                csiTable,
              ]
            : []),
          ...(ctx.sessions.length > 0
            ? [
                new Paragraph({
                  heading: HeadingLevel.HEADING_2,
                  spacing: { before: 200, after: 80 },
                  children: [
                    new TextRun({ text: "3. Profil Sesi FGD & Observasi Lapangan Tim SDM", bold: true }),
                  ],
                }),
                sessionTable,
              ]
            : []),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [
              new TextRun({
                text: "4. Peringkat Tema Strategis (Triangulasi 2 Sumber) & Korelasi CSI",
                bold: true,
              }),
            ],
          }),
          rankedTable,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [
              new TextRun({
                text: "5. Rekomendasi Kebijakan HC/OD, Kesejahteraan & Roadmap Implementasi",
                bold: true,
              }),
            ],
          }),
          roadmapTable,
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

function generateXlsxBuffer(ctx: ReportContextData): Buffer {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Ringkasan Eksekutif & Skor CSI
  const execRows = [
    { Metrik: "Organisasi", Nilai: "Yayasan Dar el-Iman (Tracker KPI SDM-CUS-002)" },
    { Metrik: "Tanggal Laporan", Nilai: new Date().toLocaleDateString("id-ID") },
    { Metrik: "Partisipasi Survei", Nilai: `${ctx.respondedCount} / ${ctx.activeEmployees} (${ctx.participationPct.toFixed(1)}%)` },
    { Metrik: "Proporsi Puas (CSI >= 80)", Nilai: ctx.overallSatisfiedPct !== null ? `${ctx.overallSatisfiedPct.toFixed(1)}%` : "-" },
    { Metrik: "Target Kepuasan", Nilai: `${ctx.csiTargetPct}%` },
    { Metrik: "Rata-rata CSI Keseluruhan", Nilai: ctx.overallAvgCsi !== null ? ctx.overallAvgCsi.toFixed(1) : "-" },
    { Metrik: "Jumlah Sesi FGD Terdokumentasi", Nilai: ctx.sessions.length },
    { Metrik: "Total Temuan Tema FGD", Nilai: ctx.rows.length },
    { Metrik: "Jumlah Tema Kuat Lintas Level", Nilai: ctx.ranked.filter((r) => r.is_strong_theme).length },
  ];
  const wsExec = XLSX.utils.json_to_sheet(execRows);
  if (ctx.dimensionScores.length > 0) {
    XLSX.utils.sheet_add_json(
      wsExec,
      ctx.dimensionScores.map((d) => ({
        "Dimensi Survei": d.dimension,
        "Responden (n)": d.respondent_count,
        "Rata-rata CSI": d.avg_csi !== null ? Number(d.avg_csi.toFixed(1)) : null,
        "Proporsi Puas (%)": d.satisfied_pct !== null ? Number(d.satisfied_pct.toFixed(1)) : null,
        Status:
          d.satisfied_pct === null
            ? "N/A"
            : d.satisfied_pct >= ctx.csiTargetPct
            ? "Memenuhi Target"
            : d.satisfied_pct >= 60
            ? "Perlu Intervensi OD"
            : "Prioritas Kritis (<60%)",
      })),
      { origin: "A12" }
    );
  }
  XLSX.utils.book_append_sheet(wb, wsExec, "1. Ringkasan & CSI");

  // Sheet 2: Peringkat Tema & Korelasi CSI
  const wsRanked = XLSX.utils.json_to_sheet(
    ctx.ranked.map((r) => ({
      Peringkat: r.rank,
      "Kategori Tema": r.theme_category,
      Status: r.is_strong_theme ? "Tema Kuat" : "Tema Tunggal",
      "Skor Relevansi": r.composite_score,
      "Dimensi CSI Terkait": r.csi_dimensions,
      "Golongan Kebijakan": r.action_categories,
      "Kelompok Jabatan Terdampak": r.groups_affected,
      "Jumlah Sesi": r.session_count,
      "Total Stiker": r.total_stickers,
      "Total Frekuensi": r.total_frequency,
      "Urgensi Tim (1-5)": r.avg_urgency,
      "Suara Pegawai (Anonim)": r.sample_quote,
      "Akar Masalah": r.root_causes.join("; "),
      "Dampak Organisasi": r.impacts.join("; "),
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsRanked, "2. Peringkat Tema");

  // Sheet 3: Observasi Sesi FGD
  const wsSessions = XLSX.utils.json_to_sheet(
    ctx.sessions.map((s) => ({
      "Kode Rencana": s.plan_code || "-",
      "ID Sesi": s.id,
      "Kelompok Jabatan": s.group_name,
      Tanggal: s.session_date,
      "Jumlah Peserta": s.participant_count,
      Status: s.status,
      "Konsensus Peserta":
        CONSENSUS_LABELS[s.team_consensus_level || ""] || s.team_consensus_level || "-",
      "Urgensi Tim (1-5)": s.team_urgency_score ?? "-",
      "Volume Transkrip (Kata)": s.word_count ?? 0,
      "Catatan Observasi Lapangan Tim SDM": s.team_observation_notes || "",
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsSessions, "3. Observasi Sesi");

  // Sheet 4: Rekomendasi Kebijakan & Roadmap
  const wsRoadmap = XLSX.utils.json_to_sheet(
    ctx.roadmap.map((rm) => ({
      Prioritas: rm.priority_label,
      "Tema Strategis": rm.theme_category,
      "Pilar Kebijakan": rm.golongan_label,
      "Dimensi CSI Sasaran": rm.csi_dimension,
      "Level Jabatan Terdampak": rm.groups_affected,
      "Horizon Implementasi": rm.horizon,
      "Rekomendasi Kebijakan / Solusi": rm.recommendation,
      "Indikator Keberhasilan": rm.success_metric,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsRoadmap, "4. Roadmap Kebijakan");

  // Sheet 5: Rincian Temuan per Sesi
  const wsDetails = XLSX.utils.json_to_sheet(
    ctx.rows.map((r) => ({
      "Kode Rencana": r.plan_code || "-",
      "ID Sesi": r.session_id,
      "Kelompok Jabatan": r.group_name,
      Tanggal: r.session_date,
      "Kategori Tema": r.theme_category,
      "Status Tema": r.is_strong_theme === 1 ? "Tema Kuat" : "Tema Tunggal",
      "Dimensi CSI": r.csi_dimension || "-",
      "Golongan Tindak Lanjut": r.action_category
        ? GOLONGAN_SHORT[r.action_category] || `Gol. ${r.action_category}`
        : "-",
      "Sumber Data": r.source_type || "MANUAL",
      "Skor Relevansi": r.relevance_score ?? 0,
      Stiker: r.sticker_count ?? 0,
      Frekuensi: r.frequency,
      "Kutipan Anonim": r.anonymized_quote,
      Dampak: r.impact_note || "",
      "Dugaan Penyebab": r.root_cause_note || "",
      "Usulan Solusi": r.proposed_solution || "",
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsDetails, "5. Rincian per Sesi");

  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const format = (searchParams.get("format") || "pdf").toLowerCase();

    // 1. Settings & Data Survei Kuantitatif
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

    // Ambil agregat nasional (unit_id IS NULL AND job_level IS NULL) untuk Putaran 1 (P1)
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
    const overallAvgCsi =
      overallRow?.avg_csi ??
      (dimensionScores.length > 0
        ? dimensionScores.reduce((a, b) => a + Number(b.avg_csi || 0), 0) /
          dimensionScores.length
        : null);

    // 2. Data Sesi & Observasi Lapangan Tim SDM (tanpa teks transkrip mentah)
    const sessions = await queryAll<SessionSummaryRow>(
      `SELECT s.id, s.plan_code, g.name as group_name, s.session_date,
              s.participant_count, s.status,
              tr.team_observation_notes, tr.team_consensus_level,
              tr.team_urgency_score, tr.word_count
       FROM fgd_sessions s
       JOIN fgd_job_groups g ON s.group_id = g.id
       LEFT JOIN fgd_transcripts tr ON tr.session_id = s.id
       ORDER BY s.id ASC`
    );

    // 3. Data Tema Kualitatif & Triangulasi
    const rows = await queryAll<ThemeExportRow>(
      `SELECT t.*, s.plan_code, s.session_date, g.name as group_name
       FROM fgd_qualitative_themes t
       JOIN fgd_sessions s ON t.session_id = s.id
       JOIN fgd_job_groups g ON s.group_id = g.id
       ORDER BY COALESCE(t.relevance_score, 0) DESC, t.id DESC`
    );

    const ranked = buildRankedSummaries(rows);
    const roadmap = buildActionRoadmap(ranked);

    const ctx: ReportContextData = {
      activeEmployees,
      respondedCount,
      participationPct,
      overallSatisfiedPct,
      overallAvgCsi,
      csiTargetPct,
      dimensionScores,
      sessions,
      rows,
      ranked,
      roadmap,
    };

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "EXPORT",
      entityType: "FGD_REPORT",
      summary: `Mengekspor Laporan Eksekutif HC/OD Gabungan FGD & Survei (format: ${format.toUpperCase()})`,
    });

    if (format === "docx") {
      const buf = await generateDocxBuffer(ctx);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition":
            'attachment; filename="Laporan_HC_OD_Kepuasan_Pegawai_FGD.docx"',
        },
      });
    }

    if (format === "xlsx") {
      const buf = generateXlsxBuffer(ctx);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="Laporan_HC_OD_Kepuasan_Pegawai_FGD.xlsx"',
        },
      });
    }

    const pdfBuf = generatePdfBuffer(ctx);
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="Laporan_HC_OD_Kepuasan_Pegawai_FGD.pdf"',
      },
    });
  } catch (err) {
    console.error("FGD report export error:", err);
    return NextResponse.json(
      { error: "Gagal mengekspor laporan eksekutif HC/OD." },
      { status: 500 }
    );
  }
}
