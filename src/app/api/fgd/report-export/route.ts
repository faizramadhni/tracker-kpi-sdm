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
} from "docx";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";
import { queryAll, logAudit } from "@/lib/db";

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

interface RankedSummary {
  rank: number;
  theme_category: string;
  session_count: number;
  total_frequency: number;
  total_stickers: number;
  avg_urgency: number;
  composite_score: number;
  is_strong_theme: boolean;
  csi_dimensions: string;
  action_categories: string;
  sample_quote: string;
}

const GOLONGAN_LABELS: Record<string, string> = {
  A: "Gol. A (Kebijakan/Peraturan)",
  B: "Gol. B (Prosedur/Komunikasi)",
  C: "Gol. C (Anggaran)",
  D: "Gol. D (Di Luar Kewenangan SDM)",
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
      total_frequency: number;
      total_stickers: number;
      max_relevance_score: number;
      avg_urgency_sum: number;
      count: number;
      is_strong_theme: boolean;
      csi_dimensions: Set<string>;
      action_categories: Set<string>;
      sample_quote: string;
    }
  >();

  for (const r of rows) {
    let entry = map.get(r.theme_category);
    if (!entry) {
      entry = {
        theme_category: r.theme_category,
        sessionIds: new Set(),
        total_frequency: 0,
        total_stickers: 0,
        max_relevance_score: 0,
        avg_urgency_sum: 0,
        count: 0,
        is_strong_theme: false,
        csi_dimensions: new Set(),
        action_categories: new Set(),
        sample_quote: r.anonymized_quote,
      };
      map.set(r.theme_category, entry);
    }
    entry.sessionIds.add(r.session_id);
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
  }

  return Array.from(map.values())
    .map((e) => {
      const sessionCount = e.sessionIds.size;
      const compositeScore =
        e.max_relevance_score + (sessionCount > 1 ? (sessionCount - 1) * 15 : 0);
      return {
        rank: 0,
        theme_category: e.theme_category,
        session_count: sessionCount,
        total_frequency: e.total_frequency,
        total_stickers: e.total_stickers,
        avg_urgency: Number((e.avg_urgency_sum / Math.max(1, e.count)).toFixed(1)),
        composite_score: compositeScore,
        is_strong_theme: e.is_strong_theme || sessionCount >= 2,
        csi_dimensions: Array.from(e.csi_dimensions).join(", ") || "-",
        action_categories:
          Array.from(e.action_categories)
            .map((c) => GOLONGAN_LABELS[c] || `Gol. ${c}`)
            .join(", ") || "-",
        sample_quote: e.sample_quote,
      };
    })
    .sort((a, b) => b.composite_score - a.composite_score)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function generatePdfBuffer(
  rows: ThemeExportRow[],
  ranked: RankedSummary[],
  totalSessionsCount: number
): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const maxWidth = pageWidth - margin * 2;
  let y = 44;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 44) {
      doc.addPage();
      y = 44;
    }
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("LAPORAN HASIL ANALISIS TEMA FGD (GABUNGAN LINTAS SESI)", margin, y);
  y += 18;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(90, 90, 90);
  doc.text(
    sanitizePdfText(
      `Yayasan Dar el-Iman - Tracker KPI SDM-CUS-002 | Dicetak: ${new Date().toLocaleDateString("id-ID")}`
    ),
    margin,
    y
  );
  y += 14;
  const strongCount = ranked.filter((r) => r.is_strong_theme).length;
  doc.text(
    sanitizePdfText(
      `Ringkasan: ${totalSessionsCount} sesi terdokumentasi | ${rows.length} temuan tema | ${strongCount} Tema Kuat lintas level`
    ),
    margin,
    y
  );
  y += 12;
  doc.text(
    "Catatan Kerahasiaan: Seluruh temuan bersifat kualitatif & anonim (tanpa identitas peserta).",
    margin,
    y
  );
  y += 14;

  doc.setDrawColor(210, 210, 210);
  doc.line(margin, y, pageWidth - margin, y);
  y += 18;

  // Bagian 1: Peringkat Tema Paling Relevan
  doc.setTextColor(25, 25, 25);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.text("1. Peringkat Tema Paling Relevan (Triangulasi 2 Sumber)", margin, y);
  y += 16;

  if (ranked.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("Belum ada data analisis tema yang tersimpan.", margin, y);
    y += 18;
  } else {
    for (const item of ranked) {
      const titleLine = sanitizePdfText(
        `#${item.rank} ${item.theme_category} - Skor Relevansi ${item.composite_score} [${
          item.is_strong_theme ? "TEMA KUAT" : "Tema Tunggal"
        }]`
      );
      const metaLine = sanitizePdfText(
        `CSI: ${item.csi_dimensions} | ${item.action_categories} | ${item.session_count} sesi | ${item.total_stickers} stiker | ${item.total_frequency}x sebutan | Urgensi ${item.avg_urgency}/5`
      );
      const quoteLines = doc.splitTextToSize(
        sanitizePdfText(`Kutipan representatif: "${item.sample_quote}"`),
        maxWidth - 16
      );
      const metaLines = doc.splitTextToSize(metaLine, maxWidth - 16);
      const blockHeight = 20 + metaLines.length * 12 + quoteLines.length * 12 + 12;

      ensureSpace(blockHeight);
      doc.setFillColor(248, 248, 246);
      doc.setDrawColor(225, 225, 222);
      doc.roundedRect(margin, y, maxWidth, blockHeight - 6, 4, 4, "FD");

      let cy = y + 15;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(25, 25, 25);
      doc.text(titleLine, margin + 8, cy);
      cy += 13;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(85, 85, 85);
      doc.text(metaLines, margin + 8, cy);
      cy += metaLines.length * 12;

      doc.setFont("helvetica", "italic");
      doc.setTextColor(50, 50, 50);
      doc.text(quoteLines, margin + 8, cy);

      y += blockHeight + 4;
    }
  }

  // Bagian 2: Rincian Temuan per Sesi
  ensureSpace(40);
  y += 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(25, 25, 25);
  doc.text("2. Rincian Temuan, Dampak, Penyebab & Usulan Solusi per Sesi", margin, y);
  y += 16;

  for (const r of rows) {
    const header = sanitizePdfText(
      `${r.plan_code ? `${r.plan_code} - ` : ""}Sesi #${r.session_id} (${r.group_name}) | ${
        r.theme_category
      } | Skor ${r.relevance_score ?? 0}`
    );
    const sub = sanitizePdfText(
      `CSI: ${r.csi_dimension || "-"} | ${
        r.action_category ? GOLONGAN_LABELS[r.action_category] || `Gol. ${r.action_category}` : "-"
      } | ${r.sticker_count ?? 0} stiker | ${r.frequency}x | Sumber: ${r.source_type || "MANUAL"}`
    );
    const details: string[] = [`"${r.anonymized_quote}"`];
    if (r.impact_note) details.push(`Dampak: ${r.impact_note}`);
    if (r.root_cause_note) details.push(`Penyebab: ${r.root_cause_note}`);
    if (r.proposed_solution) details.push(`Usulan Solusi: ${r.proposed_solution}`);

    const detailLines = doc.splitTextToSize(sanitizePdfText(details.join("\n")), maxWidth - 12);
    const subLines = doc.splitTextToSize(sub, maxWidth - 12);
    const h = 18 + subLines.length * 11 + detailLines.length * 12 + 10;

    ensureSpace(h);
    doc.setDrawColor(230, 230, 228);
    doc.line(margin, y, pageWidth - margin, y);
    y += 12;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(25, 25, 25);
    doc.text(header, margin, y);
    y += 12;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 100, 100);
    doc.text(subLines, margin, y);
    y += subLines.length * 11 + 2;

    doc.setTextColor(40, 40, 40);
    doc.text(detailLines, margin, y);
    y += detailLines.length * 12 + 6;
  }

  return Buffer.from(doc.output("arraybuffer"));
}

async function generateDocxBuffer(
  rows: ThemeExportRow[],
  ranked: RankedSummary[],
  totalSessionsCount: number
): Promise<Buffer> {
  const strongCount = ranked.filter((r) => r.is_strong_theme).length;

  const rankedTableRows = [
    new TableRow({
      tableHeader: true,
      children: [
        "Peringkat & Tema",
        "CSI & Golongan",
        "Sebaran & Skor",
        "Kutipan Anonim Representatif",
      ].map(
        (text) =>
          new TableCell({
            shading: { fill: "F3F3F1" },
            children: [
              new Paragraph({
                children: [new TextRun({ text, bold: true, size: 18 })],
              }),
            ],
          })
      ),
    }),
    ...ranked.map(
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
                      size: 19,
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: r.is_strong_theme ? "Tema Kuat Lintas Sesi" : "Tema Tunggal",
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
                  children: [new TextRun({ text: r.csi_dimensions, size: 18 })],
                }),
                new Paragraph({
                  children: [
                    new TextRun({ text: r.action_categories, size: 16, color: "666666" }),
                  ],
                }),
              ],
            }),
            new TableCell({
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Skor ${r.composite_score}`,
                      bold: true,
                      size: 18,
                    }),
                  ],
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
                  children: [
                    new TextRun({
                      text: `"${r.sample_quote}"`,
                      italics: true,
                      size: 17,
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
    ),
  ];

  const detailParagraphs: Paragraph[] = [];
  for (const r of rows) {
    detailParagraphs.push(
      new Paragraph({
        spacing: { before: 160, after: 40 },
        children: [
          new TextRun({
            text: `${r.plan_code ? `${r.plan_code} — ` : ""}Sesi #${r.session_id} (${
              r.group_name
            }) • ${r.theme_category} (Skor ${r.relevance_score ?? 0})`,
            bold: true,
            size: 20,
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: `CSI: ${r.csi_dimension || "-"} | ${
              r.action_category
                ? GOLONGAN_LABELS[r.action_category] || `Gol. ${r.action_category}`
                : "-"
            } | ${r.sticker_count ?? 0} stiker • ${r.frequency}x • Sumber: ${
              r.source_type || "MANUAL"
            }`,
            size: 17,
            color: "666666",
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: `"${r.anonymized_quote}"`,
            italics: true,
            size: 19,
          }),
        ],
      })
    );
    if (r.impact_note) {
      detailParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({ text: "Dampak: ", bold: true, size: 18 }),
            new TextRun({ text: r.impact_note, size: 18 }),
          ],
        })
      );
    }
    if (r.root_cause_note) {
      detailParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({ text: "Penyebab: ", bold: true, size: 18 }),
            new TextRun({ text: r.root_cause_note, size: 18 }),
          ],
        })
      );
    }
    if (r.proposed_solution) {
      detailParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({ text: "Usulan Solusi: ", bold: true, size: 18 }),
            new TextRun({ text: r.proposed_solution, size: 18 }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [
              new TextRun({
                text: "Laporan Hasil Analisis Tema FGD (Gabungan Lintas Sesi)",
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: `Yayasan Dar el-Iman — Tracker KPI SDM-CUS-002 | ${totalSessionsCount} sesi terdokumentasi • ${rows.length} temuan tema • ${strongCount} Tema Kuat. Seluruh data bersifat anonim tanpa identitas peserta.`,
                size: 19,
                color: "555555",
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 80 },
            children: [
              new TextRun({
                text: "1. Peringkat Tema Paling Relevan (Triangulasi 2 Sumber)",
                bold: true,
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
              bottom: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
              left: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
              right: { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "EEEEEE" },
              insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "EEEEEE" },
            },
            rows: rankedTableRows,
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 80 },
            children: [
              new TextRun({
                text: "2. Rincian Temuan & Usulan Solusi per Sesi",
                bold: true,
              }),
            ],
          }),
          ...detailParagraphs,
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

function generateXlsxBuffer(rows: ThemeExportRow[], ranked: RankedSummary[]): Buffer {
  const wb = XLSX.utils.book_new();

  const summarySheetData = ranked.map((r) => ({
    Peringkat: r.rank,
    "Kategori Tema": r.theme_category,
    Status: r.is_strong_theme ? "Tema Kuat" : "Tema Tunggal",
    "Skor Relevansi": r.composite_score,
    "Jumlah Sesi": r.session_count,
    "Total Stiker": r.total_stickers,
    "Total Frekuensi Sebutan": r.total_frequency,
    "Rata-rata Urgensi (1-5)": r.avg_urgency,
    "Dimensi CSI": r.csi_dimensions,
    "Golongan Tindak Lanjut": r.action_categories,
    "Kutipan Anonim Representatif": r.sample_quote,
  }));
  const wsSummary = XLSX.utils.json_to_sheet(summarySheetData);
  XLSX.utils.book_append_sheet(wb, wsSummary, "Peringkat Gabungan");

  const detailSheetData = rows.map((r) => ({
    "Kode Rencana": r.plan_code || "-",
    "ID Sesi": r.session_id,
    "Kelompok Jabatan": r.group_name,
    "Tanggal Sesi": r.session_date,
    "Kategori Tema": r.theme_category,
    "Status Tema": r.is_strong_theme === 1 ? "Tema Kuat" : "Tema Tunggal",
    "Dimensi CSI": r.csi_dimension || "-",
    "Golongan Tindak Lanjut": r.action_category
      ? GOLONGAN_LABELS[r.action_category] || `Gol. ${r.action_category}`
      : "-",
    "Sumber Data": r.source_type || "MANUAL",
    "Skor Relevansi": r.relevance_score ?? 0,
    "Stiker Dukungan": r.sticker_count ?? 0,
    "Frekuensi Sebutan": r.frequency,
    "Konsensus Peserta": r.consensus_level || "-",
    "Urgensi Tim (1-5)": r.team_urgency_score ?? 3,
    "Kutipan Anonim": r.anonymized_quote,
    Dampak: r.impact_note || "",
    "Dugaan Penyebab": r.root_cause_note || "",
    "Usulan Solusi": r.proposed_solution || "",
  }));
  const wsDetails = XLSX.utils.json_to_sheet(detailSheetData);
  XLSX.utils.book_append_sheet(wb, wsDetails, "Rincian per Sesi");

  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const format = (searchParams.get("format") || "pdf").toLowerCase();

    const rows = await queryAll<ThemeExportRow>(
      `
        SELECT t.*, s.plan_code, s.session_date, g.name as group_name
        FROM fgd_qualitative_themes t
        JOIN fgd_sessions s ON t.session_id = s.id
        JOIN fgd_job_groups g ON s.group_id = g.id
        ORDER BY COALESCE(t.relevance_score, 0) DESC, t.id DESC
      `
    );

    const sessionsCountRows = await queryAll<{ id: number }>(
      "SELECT DISTINCT session_id as id FROM fgd_qualitative_themes"
    );
    const totalSessionsCount = sessionsCountRows.length;
    const ranked = buildRankedSummaries(rows);

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "EXPORT",
      entityType: "FGD_REPORT",
      summary: `Mengekspor Laporan Gabungan Analisis Tema FGD (format: ${format.toUpperCase()})`,
    });

    if (format === "docx") {
      const buf = await generateDocxBuffer(rows, ranked, totalSessionsCount);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition":
            'attachment; filename="Laporan_Analisis_Tema_FGD_Gabungan.docx"',
        },
      });
    }

    if (format === "xlsx") {
      const buf = generateXlsxBuffer(rows, ranked);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="Laporan_Analisis_Tema_FGD_Gabungan.xlsx"',
        },
      });
    }

    const pdfBuf = generatePdfBuffer(rows, ranked, totalSessionsCount);
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="Laporan_Analisis_Tema_FGD_Gabungan.pdf"',
      },
    });
  } catch (err) {
    console.error("FGD report export error:", err);
    return NextResponse.json(
      { error: "Gagal mengekspor laporan gabungan FGD." },
      { status: 500 }
    );
  }
}
