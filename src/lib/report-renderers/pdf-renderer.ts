import { existsSync, readFileSync } from "node:fs";
import { jsPDF } from "jspdf";
import {
  BELUM_DIGALI,
  BELUM_DITETAPKAN,
  BELUM_TERSEDIA,
  ReportModel,
  formatNumberId,
  formatPctId,
} from "../report-model";
import { GeneratedReportCharts } from "../report-charts";

const MARGIN = 56.69; // 2 cm in pt
const HEADER_Y = 34;
const CONTENT_TOP = 64;
const FOOTER_Y = 812; // A4 height 841.89 - 30
const CONTENT_BOTTOM = 780;

const NAVY: [number, number, number] = [27, 54, 93];
const SLATE_DARK: [number, number, number] = [34, 42, 53];
const SLATE_MUTED: [number, number, number] = [82, 92, 106];
const ZEBRA_BG: [number, number, number] = [245, 247, 250];
const BORDER_GRAY: [number, number, number] = [208, 214, 222];
const RED_TEXT: [number, number, number] = [155, 44, 44];
const RED_BG: [number, number, number] = [254, 242, 242];
const GREEN_TEXT: [number, number, number] = [25, 102, 62];
const AMBER_TEXT: [number, number, number] = [138, 90, 18];

interface TableCol {
  header: string;
  width: number;
  align?: "left" | "right" | "center";
}

function registerUnicodeFonts(doc: jsPDF): string {
  const candidates = [
    {
      regular: "C:\\Windows\\Fonts\\arial.ttf",
      bold: "C:\\Windows\\Fonts\\arialbd.ttf",
      italic: "C:\\Windows\\Fonts\\ariali.ttf",
      family: "ArialUnicode",
    },
    {
      regular: "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
      bold: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
      italic: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
      family: "DejaVuSansUnicode",
    },
  ];
  for (const c of candidates) {
    if (existsSync(c.regular) && existsSync(c.bold) && existsSync(c.italic)) {
      try {
        doc.addFileToVFS("unicode-regular.ttf", readFileSync(c.regular).toString("base64"));
        doc.addFont("unicode-regular.ttf", c.family, "normal");
        doc.addFileToVFS("unicode-bold.ttf", readFileSync(c.bold).toString("base64"));
        doc.addFont("unicode-bold.ttf", c.family, "bold");
        doc.addFileToVFS("unicode-italic.ttf", readFileSync(c.italic).toString("base64"));
        doc.addFont("unicode-italic.ttf", c.family, "italic");
        return c.family;
      } catch {
        continue;
      }
    }
  }
  return "helvetica";
}

function safeText(str: string, useUnicode: boolean): string {
  const s = String(str ?? "");
  if (useUnicode) return s;
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

export function renderPdfReport(
  model: ReportModel,
  charts: GeneratedReportCharts
): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const fontFamily = registerUnicodeFonts(doc);
  const useUnicode = fontFamily !== "helvetica";
  doc.setFont(fontFamily, "normal");
  doc.setLineHeightFactor(1.32);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const maxWidth = pageWidth - MARGIN * 2;
  const lh = (size: number) => size * 1.32;

  let y = CONTENT_TOP;
  const sectionPageMap = new Map<number, number>();

  const nextPage = () => {
    doc.addPage();
    y = CONTENT_TOP;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > CONTENT_BOTTOM) {
      nextPage();
      return true;
    }
    return false;
  };

  const drawSectionHeader = (num: number, title: string, minBodySpace = 75) => {
    const badge = model.meta.sectionBadges[num] || "DRAF";
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(14);
    const titleText = safeText(`${num}. ${title}`, useUnicode);
    const titleLines = doc.splitTextToSize(titleText, maxWidth - 110);
    const headerH = titleLines.length * lh(14) + 18;

    // Anti-judul yatim: pastikan judul + minimal konten pertama muat di halaman yang sama
    ensureSpace(headerH + minBodySpace);
    if (!sectionPageMap.has(num)) {
      sectionPageMap.set(num, doc.getNumberOfPages());
    }

    doc.setFont(fontFamily, "bold");
    doc.setFontSize(14);
    doc.setTextColor(...NAVY);
    doc.text(titleLines, MARGIN, y);

    // Badge status data di kanan judul
    doc.setFontSize(8.5);
    const badgeW = doc.getTextWidth(badge) + 12;
    doc.setFillColor(238, 242, 248);
    doc.setDrawColor(...NAVY);
    doc.roundedRect(pageWidth - MARGIN - badgeW, y - 10, badgeW, 15, 2, 2, "FD");
    doc.setTextColor(...NAVY);
    doc.text(badge, pageWidth - MARGIN - badgeW + 6, y);

    y += titleLines.length * lh(14) + 3;
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(1);
    doc.line(MARGIN, y, pageWidth - MARGIN, y);
    doc.setLineWidth(0.5);
    y += 14;
  };

  const drawSubHeading = (text: string, minBody = 45) => {
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(12);
    const lines = doc.splitTextToSize(safeText(text, useUnicode), maxWidth);
    const h = lines.length * lh(12) + 8;
    ensureSpace(h + minBody);
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(12);
    doc.setTextColor(...NAVY);
    doc.text(lines, MARGIN, y);
    y += h;
  };

  const drawBodyParagraph = (
    text: string,
    opts?: { badge?: string; indent?: number; color?: [number, number, number] }
  ) => {
    const indent = opts?.indent ?? 0;
    const prefix = opts?.badge ? `[${opts.badge.toUpperCase()}] ` : "";
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(10.5);
    const lines = doc.splitTextToSize(
      safeText(`${prefix}${text}`, useUnicode),
      maxWidth - indent
    );
    const h = lines.length * lh(10.5) + 5;
    ensureSpace(h);
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(...(opts?.color || SLATE_DARK));
    doc.text(lines, MARGIN + indent, y);
    y += h;
  };

  const drawTable = (cols: TableCol[], rows: string[][], fontSize = 9.5) => {
    const padX = 5;
    const padY = 5;

    const drawHeaderRow = () => {
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(fontSize);
      const headerWrapped = cols.map((c) =>
        doc.splitTextToSize(safeText(c.header, useUnicode), c.width - padX * 2)
      );
      const maxLines = Math.max(1, ...headerWrapped.map((l) => l.length));
      const rowH = maxLines * lh(fontSize) + padY * 2;
      ensureSpace(rowH + 22);

      let cx = MARGIN;
      for (let i = 0; i < cols.length; i++) {
        doc.setFillColor(...NAVY);
        doc.setDrawColor(...NAVY);
        doc.rect(cx, y, cols[i].width, rowH, "FD");
        doc.setTextColor(255, 255, 255);
        const lines = headerWrapped[i];
        lines.forEach((line: string, li: number) => {
          const tx =
            cols[i].align === "right"
              ? cx + cols[i].width - padX
              : cx + padX;
          doc.text(line, tx, y + padY + (li + 0.85) * lh(fontSize), {
            align: cols[i].align === "right" ? "right" : "left",
          });
        });
        cx += cols[i].width;
      }
      y += rowH;
    };

    drawHeaderRow();

    rows.forEach((row, rIdx) => {
      doc.setFont(fontFamily, "normal");
      doc.setFontSize(fontSize);
      const wrapped = cols.map((c, ci) =>
        doc.splitTextToSize(safeText(row[ci] ?? "", useUnicode), c.width - padX * 2)
      );
      const maxLines = Math.max(1, ...wrapped.map((l) => l.length));
      const rowH = maxLines * lh(fontSize) + padY * 2;

      // Baris tidak terpotong antar-halaman + header berulang
      if (y + rowH > CONTENT_BOTTOM) {
        nextPage();
        drawHeaderRow();
      }

      let cx = MARGIN;
      for (let ci = 0; ci < cols.length; ci++) {
        const val = row[ci] ?? "";
        const isUnset =
          val.includes(BELUM_DITETAPKAN) || val.includes(BELUM_TERSEDIA);
        if (isUnset) {
          doc.setFillColor(...RED_BG);
          doc.setDrawColor(...RED_TEXT);
        } else {
          doc.setFillColor(...(rIdx % 2 === 1 ? ZEBRA_BG : ([255, 255, 255] as [number, number, number])));
          doc.setDrawColor(...BORDER_GRAY);
        }
        doc.rect(cx, y, cols[ci].width, rowH, "FD");
        doc.setFont(fontFamily, isUnset ? "bold" : "normal");
        doc.setFontSize(fontSize);
        doc.setTextColor(...(isUnset ? RED_TEXT : SLATE_DARK));

        const lines = wrapped[ci];
        lines.forEach((line: string, li: number) => {
          const tx =
            cols[ci].align === "right"
              ? cx + cols[ci].width - padX
              : cx + padX;
          doc.text(line, tx, y + padY + (li + 0.85) * lh(fontSize), {
            align: cols[ci].align === "right" ? "right" : "left",
          });
        });
        cx += cols[ci].width;
      }
      y += rowH;
    });
    y += 10;
  };

  // ==================== HALAMAN 1: SAMPUL ====================
  doc.setFillColor(...NAVY);
  doc.roundedRect(MARGIN, 80, maxWidth, 165, 4, 4, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont(fontFamily, "bold");
  doc.setFontSize(11);
  doc.text(
    safeText(`YAYASAN DAR EL-IMAN  |  KPI ${model.meta.kpiCode}`, useUnicode),
    MARGIN + 20,
    112
  );
  doc.setFontSize(20);
  const coverTitle = doc.splitTextToSize(safeText(model.meta.title.toUpperCase(), useUnicode), maxWidth - 40);
  doc.text(coverTitle, MARGIN + 20, 145);
  doc.setFont(fontFamily, "normal");
  doc.setFontSize(11);
  doc.text(
    safeText(`Siklus Tahun Anggaran: ${model.meta.cycle}`, useUnicode),
    MARGIN + 20,
    218
  );

  // Metadata Box on Cover
  let cy = 275;
  const metaRows: Array<[string, string]> = [
    ["Kode KPI", model.meta.kpiCode],
    ["Nomor Versi", model.meta.version],
    ["Tanggal Snapshot Data", model.meta.snapshotDate],
    ["Tanggal Ekspor", model.meta.generatedDate],
    ["Status Dokumen", model.meta.status],
    ["Penyusun", model.meta.author],
    ["Peninjau", model.meta.reviewer],
    [
      "Status Data Laporan",
      model.meta.hasSimulationData
        ? "SURVEI NYATA + FGD SIMULASI (Dokumen berwatermark SIMULASI)"
        : "SURVEI NYATA + FGD NYATA",
    ],
    [
      "Kelengkapan Kolom Wajib",
      `${model.meta.missingRequiredCount} dari ${model.meta.totalRequiredCount} kolom wajib belum terisi`,
    ],
    [
      "Sumber N Resmi",
      `${model.section4.officialN ?? BELUM_TERSEDIA} (${model.meta.nSourceLabel})`,
    ],
  ];
  y = cy;
  drawTable(
    [
      { header: "Atribut Dokumen", width: 180 },
      { header: "Keterangan", width: maxWidth - 180 },
    ],
    metaRows,
    10
  );

  if (model.meta.nMismatchWarning) {
    drawBodyParagraph(model.meta.nMismatchWarning, {
      badge: "PERINGATAN",
      color: AMBER_TEXT,
    });
  }
  if (model.meta.statusBlockedReason) {
    drawBodyParagraph(model.meta.statusBlockedReason, {
      badge: "PERINGATAN",
      color: RED_TEXT,
    });
  }

  // ==================== HALAMAN 2: DAFTAR ISI (2-PASS) ====================
  nextPage();
  const tocPageNumber = doc.getNumberOfPages();
  doc.setFont(fontFamily, "bold");
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  doc.text("DAFTAR ISI", MARGIN, y);
  y += 24;

  // ==================== BAGIAN 1: RINGKASAN EKSEKUTIF (MAKS 1 HALAMAN) ====================
  nextPage();
  drawSectionHeader(1, "RINGKASAN EKSEKUTIF", 220);

  if (model.section1.isIndicative) {
    drawBodyParagraph(
      `Status Capaian: INDIKATIF — Response rate valid belum memenuhi ambang minimum (${model.parameters.minResponseRateDisplay}).`,
      { badge: "INDIKATIF", color: AMBER_TEXT }
    );
  }

  // 4 Metric Cards (2x2 grid)
  const cardW = (maxWidth - 12) / 2;
  const cardH = 74;
  model.section1.cards.forEach((card, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = MARGIN + col * (cardW + 12);
    const rY = y + row * (cardH + 10);

    doc.setFillColor(...ZEBRA_BG);
    doc.setDrawColor(...BORDER_GRAY);
    doc.roundedRect(cx, rY, cardW, cardH, 3, 3, "FD");
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(safeText(card.label, useUnicode), cx + 10, rY + 15);

    doc.setFontSize(14);
    doc.setTextColor(...NAVY);
    doc.text(safeText(card.valueDisplay, useUnicode), cx + 10, rY + 35);

    doc.setFont(fontFamily, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_DARK);
    const subLines = doc.splitTextToSize(safeText(card.subtext, useUnicode), cardW - 20);
    doc.text(subLines.slice(0, 2), cx + 10, rY + 50);
  });
  y += cardH * 2 + 24;

  drawSubHeading("Tiga Temuan Utama", 60);
  for (const kf of model.section1.keyFindings) {
    drawBodyParagraph(kf.text, { badge: kf.badge, indent: 6 });
  }

  drawSubHeading("Keputusan yang Diminta", 50);
  if (model.section1.decisionsRequested.length === 0) {
    drawBodyParagraph("BELUM ADA KEPUTUSAN DIAJUKAN", { color: AMBER_TEXT });
  } else {
    drawTable(
      [
        { header: "Keputusan", width: 90 },
        { header: "Opsi", width: 85 },
        { header: "Biaya", width: 70, align: "right" },
        { header: "Risiko", width: 80 },
        { header: "Rekomendasi", width: 95 },
        { header: "Batas Waktu", width: maxWidth - 420 },
      ],
      model.section1.decisionsRequested.map((d) => [
        d.decision,
        d.options,
        d.cost,
        d.risk,
        d.recommendation,
        d.deadline,
      ]),
      8.5
    );
  }

  // ==================== BAGIAN 2: TUJUAN DAN RUANG LINGKUP ====================
  nextPage();
  drawSectionHeader(2, "TUJUAN DAN RUANG LINGKUP", 120);
  drawSubHeading("Pertanyaan yang Dijawab Laporan Ini");
  for (const q of model.section2.answeredQuestions) {
    drawBodyParagraph(`• ${q}`, { badge: "Fakta", indent: 8 });
  }
  drawSubHeading("Hal yang Tidak Dijawab Laporan Ini");
  for (const q of model.section2.unansweredQuestions) {
    drawBodyParagraph(`• ${q}`, { indent: 8, color: SLATE_MUTED });
  }

  // ==================== BAGIAN 3: METODOLOGI DAN KUALITAS DATA ====================
  drawSectionHeader(3, "METODOLOGI DAN KUALITAS DATA", 140);
  drawTable(
    [
      { header: "Komponen Metodologi & Kualitas Data", width: 190 },
      { header: "Nilai / Keterangan", width: maxWidth - 190 },
    ],
    [
      ["Definisi Pegawai Puas", model.section3.definitionFormula],
      ["Instrumen Survei", model.section3.instrumentDesc],
      ["Populasi Pegawai Aktif", model.section3.populationN !== null ? formatNumberId(model.section3.populationN, 0) : BELUM_TERSEDIA],
      ["Tanggal Snapshot", model.section3.snapshotDate],
      ["Total Responden Survei", formatNumberId(model.section3.totalRespondentsN, 0)],
      ["Responden 25 Butir Lengkap", model.section3.complete25N !== null ? formatNumberId(model.section3.complete25N, 0) : BELUM_TERSEDIA],
      ["Response Rate Valid", formatPctId(model.section3.validResponseRatePct, model.section3.complete25N ?? model.section3.totalRespondentsN)],
      ["Data Hilang (Tanpa Data Butir)", model.section3.missingItemCount !== null ? formatNumberId(model.section3.missingItemCount, 0) : BELUM_TERSEDIA],
      ["Duplikat Terdeteksi", model.section3.duplicateCount !== null ? formatNumberId(model.section3.duplicateCount, 0) : BELUM_TERSEDIA],
      ["Cakupan FGD", model.section3.fgdCoverageText],
      ["Level Terwakili FGD", model.section3.representedLevels.join(", ") || BELUM_TERSEDIA],
      ["Level Belum Terwakili FGD", model.section3.unrepresentedLevels.join(", ") || "Semua terwakili"],
      ["Sesi Tanpa Transkrip", String(model.section3.sessionsWithoutTranscriptCount)],
      ["Penekanan Sel Kecil", model.section3.hasSuppressedGroups ? "Aktif (kelompok N < 5 tidak ditampilkan)" : "Tidak ada"],
    ],
    9.5
  );

  // ==================== BAGIAN 4: HASIL SURVEI ====================
  drawSectionHeader(4, "HASIL SURVEI", 160);
  drawTable(
    [
      { header: "Indikator Utama Survei", width: 220 },
      { header: "Capaian", width: 130, align: "right" },
      { header: "Keterangan", width: maxWidth - 350 },
    ],
    [
      [
        "% Puas Resmi (CSI >= 80%)",
        formatPctId(model.section4.officialSatisfiedPct, model.section4.officialN),
        `Sumber: survey_aggregate_results (${model.meta.snapshotDate})`,
      ],
      [
        "Batas Bawah (Terhadap Pegawai Aktif)",
        formatPctId(model.section4.lowerBoundPct, model.section4.lowerBoundN),
        "Asumsi terburuk: non-responden dihitung belum puas",
      ],
    ],
    9.5
  );

  if (charts.dimensionBarChartPng) {
    const imgH = 175;
    ensureSpace(imgH + 16);
    doc.addImage(charts.dimensionBarChartPng, "PNG", MARGIN, y, maxWidth, imgH);
    y += imgH + 10;
  }

  drawSubHeading("Tabel Capaian per Dimensi");
  drawTable(
    [
      { header: "Dimensi", width: 170 },
      { header: "N", width: 45, align: "right" },
      { header: "% Puas (>= 4,0)", width: 85, align: "right" },
      { header: "Rata-rata Skor (1-5)", width: 95, align: "right" },
      { header: "Selisih ke 80 (poin)", width: maxWidth - 395, align: "right" },
    ],
    model.section4.dimensions.map((d) => [
      d.dimension,
      String(d.n),
      d.suppressed ? "Disembunyikan (N<5)" : formatPctId(d.satisfiedPct),
      d.suppressed ? "-" : formatNumberId(d.avgScoreScale5, 2),
      d.suppressed || d.gapToTargetPts === null
        ? "-"
        : `${d.gapToTargetPts > 0 ? "+" : ""}${formatNumberId(d.gapToTargetPts, 1)}`,
    ]),
    9
  );

  if (charts.histogramChartPng) {
    const histH = 165;
    ensureSpace(histH + 16);
    doc.addImage(charts.histogramChartPng, "PNG", MARGIN, y, maxWidth, histH);
    y += histH + 10;
  }

  drawBodyParagraph(model.section4.suppressedNote, { badge: "Fakta", color: SLATE_MUTED });

  if (model.section4.byLevel.length > 0) {
    drawSubHeading("Capaian per Level Jabatan");
    drawTable(
      [
        { header: "Level Jabatan", width: 230 },
        { header: "N", width: 60, align: "right" },
        { header: "% Puas", width: 95, align: "right" },
        { header: "Rata-rata CSI", width: maxWidth - 385, align: "right" },
      ],
      model.section4.byLevel.map((g) => [
        g.name,
        String(g.n),
        formatPctId(g.satisfiedPct),
        formatPctId(g.avgCsiPct),
      ]),
      9
    );
  }

  if (model.section4.byUnit.length > 0) {
    drawSubHeading("Capaian per Unit Kerja");
    drawTable(
      [
        { header: "Unit Kerja", width: 230 },
        { header: "N", width: 60, align: "right" },
        { header: "% Puas", width: 95, align: "right" },
        { header: "Rata-rata CSI", width: maxWidth - 385, align: "right" },
      ],
      model.section4.byUnit.map((g) => [
        g.name,
        String(g.n),
        formatPctId(g.satisfiedPct),
        formatPctId(g.avgCsiPct),
      ]),
      9
    );
  }

  // ==================== BAGIAN 5: TEMUAN FGD PER TEMA ====================
  drawSectionHeader(5, "TEMUAN FGD PER TEMA", 140);
  if (model.section5.cards.length === 0) {
    drawBodyParagraph(BELUM_TERSEDIA);
  }
  for (const card of model.section5.cards) {
    const innerW = maxWidth - 16;
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(10.5);
    const cardTitleLines = doc.splitTextToSize(
      safeText(`${card.id}. ${card.themeName}`, useUnicode),
      innerW
    );
    const titleH = cardTitleLines.length * lh(10.5);

    doc.setFont(fontFamily, "normal");
    doc.setFontSize(9.2);
    const rawLines: string[] = doc.splitTextToSize(
      safeText(
        `Dimensi: ${card.dimension} | Butir Survei: ${card.linkedSurveyItems} | Muncul di ${card.sessionsAppeared} dari ${card.totalSessions} sesi | Status: ${card.triangulationStatus}\n` +
          `[Fakta] Situasi: ${card.situation}\n` +
          `Dampak: ${card.impact}\n` +
          `Akar Masalah: ${card.rootCause}\n` +
          `[Rekomendasi] Usulan: ${card.proposal}\n` +
          `Kutipan Disetujui: "${card.approvedQuote}"`,
        useUnicode
      ),
      innerW
    );
    // Batas maksimal kartu 1/2 halaman (~320pt) agar tidak pernah meluber keluar kotak
    const maxBodyLines = Math.max(4, Math.floor((310 - titleH - 22) / lh(9.2)));
    const lines =
      rawLines.length > maxBodyLines
        ? [
            ...rawLines.slice(0, maxBodyLines - 1),
            "... [ringkasan dipotong agar kartu <= 1/2 halaman; teks lengkap tersedia di XLSX]",
          ]
        : rawLines;

    const boxH = 14 + titleH + 4 + lines.length * lh(9.2) + 8;
    ensureSpace(boxH + 8);

    doc.setFillColor(...ZEBRA_BG);
    doc.setDrawColor(...BORDER_GRAY);
    doc.roundedRect(MARGIN, y, maxWidth, boxH, 3, 3, "FD");
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...NAVY);
    doc.text(cardTitleLines, MARGIN + 8, y + 14);
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(9.2);
    doc.setTextColor(...SLATE_DARK);
    doc.text(lines, MARGIN + 8, y + 14 + titleH + 4);
    y += boxH + 8;
  }

  // ==================== BAGIAN 6: TRIANGULASI ====================
  drawSectionHeader(6, "TRIANGULASI: PENYANDINGAN HASIL SURVEI DAN TEMUAN FGD", 100);
  drawTable(
    [
      { header: "Tema FGD", width: 95 },
      { header: "Dimensi", width: 90 },
      { header: "Capaian Survei", width: 85, align: "right" },
      { header: "Status Triangulasi", width: 95 },
      { header: "Catatan Penyandingan", width: maxWidth - 365 },
    ],
    model.section6.rows.map((r) => [
      r.themeName,
      r.dimension,
      r.dimensionSatisfiedPct !== null
        ? formatPctId(r.dimensionSatisfiedPct, r.dimensionN)
        : BELUM_TERSEDIA,
      r.status,
      r.notes,
    ]),
    8.5
  );

  // ==================== BAGIAN 7: PRIORITAS ====================
  drawSectionHeader(7, "PRIORITAS INTERVENSI (MATRIKS 5 KRITERIA)", 100);
  drawBodyParagraph(
    `Bobot kriteria: Dampak (${model.section7.weights.impact * 100}%), Urgensi (${
      model.section7.weights.urgency * 100
    }%), Biaya (${model.section7.weights.cost * 100}%), Risiko (${
      model.section7.weights.risk * 100
    }%), Kelayakan (${model.section7.weights.feasibility * 100}%). Maksimal 5 item berlabel "Prioritas".`,
    { badge: "Fakta" }
  );
  drawTable(
    [
      { header: "#", width: 22, align: "right" },
      { header: "Topik / Masalah", width: 151 },
      { header: "Dampak", width: 46, align: "right" },
      { header: "Urgensi", width: 46, align: "right" },
      { header: "Biaya", width: 40, align: "right" },
      { header: "Risiko", width: 40, align: "right" },
      { header: "Layak", width: 40, align: "right" },
      { header: "Total", width: 40, align: "right" },
      { header: "Label", width: maxWidth - 425 },
    ],
    model.section7.rows.map((r) => [
      String(r.rank),
      r.topic,
      String(r.impact),
      String(r.urgency),
      String(r.cost),
      String(r.risk),
      String(r.feasibility),
      formatNumberId(r.weightedTotal, 2),
      r.label,
    ]),
    8.5
  );

  // ==================== BAGIAN 8: KARTU INTERVENSI ====================
  drawSectionHeader(8, "KARTU INTERVENSI", 120);
  if (model.section8.cards.length === 0) {
    drawBodyParagraph(BELUM_TERSEDIA);
  }
  for (const ic of model.section8.cards) {
    drawSubHeading(`${ic.code}: ${ic.problemStatement}`, 90);
    drawTable(
      [
        { header: "Atribut Intervensi", width: 145 },
        { header: "Rincian", width: maxWidth - 145 },
      ],
      [
        ["Bukti Pendukung", ic.evidence],
        ["Akar Masalah", ic.rootCause === BELUM_DIGALI ? BELUM_DIGALI : ic.rootCause],
        ["Intervensi", ic.intervention],
        ["Golongan (A–D)", ic.golongan],
        ["PIC (Satu Jabatan)", ic.pic],
        ["Tanggal Mulai", ic.startDate],
        ["Tanggal Selesai", ic.endDate],
        ["Dependensi", ic.dependencies],
        ["Estimasi Anggaran", ic.estimatedBudgetDisplay],
        ["Output", ic.output],
        ["Indikator Hasil", ic.outcomeIndicator],
        ["Metode Evaluasi", ic.evalMethod],
        ["Rujukan Renstra", ic.renstraRef],
      ],
      8.5
    );
  }

  // ==================== BAGIAN 9: RENCANA AKSI DUA JALUR ====================
  drawSectionHeader(9, "RENCANA AKSI DUA JALUR", 120);
  drawSubHeading("Jalur 1: Sebelum Putaran 2");
  drawTable(
    [
      { header: "Program", width: 92 },
      { header: "Gol.", width: 46 },
      { header: "PIC", width: 58 },
      { header: "Mulai - Selesai", width: 64 },
      { header: "Kuartal Fiskal", width: 64 },
      { header: "Terukur P2?", width: 70 },
      { header: "Indikator", width: maxWidth - 394 },
    ],
    model.section9.track1PreP2.length > 0
      ? model.section9.track1PreP2.map((a) => [
          a.program,
          a.golongan,
          a.pic,
          `${a.startDate} s.d. ${a.endDate}`,
          a.fiscalQuarter,
          a.measurableInRound2,
          a.indicator,
        ])
      : [[BELUM_TERSEDIA, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN]],
    8
  );

  drawSubHeading("Jalur 2: RAPB / Renstra (Baseline Tahun Berikutnya)");
  drawTable(
    [
      { header: "Program", width: 120 },
      { header: "Gol.", width: 55 },
      { header: "PIC", width: 75 },
      { header: "Kuartal Fiskal", width: 85 },
      { header: "Anggaran", width: 70, align: "right" },
      { header: "Keterangan Baseline", width: maxWidth - 405 },
    ],
    model.section9.track2RapbRenstra.length > 0
      ? model.section9.track2RapbRenstra.map((a) => [
          a.program,
          a.golongan,
          a.pic,
          a.fiscalQuarter,
          a.budgetDisplay,
          a.indicator,
        ])
      : [[BELUM_TERSEDIA, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN]],
    8
  );

  // ==================== BAGIAN 10: RISIKO, KETERBATASAN, KESIMPULAN, LAMPIRAN ====================
  drawSectionHeader(10, "RISIKO, KETERBATASAN, KESIMPULAN, DAN LAMPIRAN", 120);
  drawSubHeading("Risiko & Keterbatasan Otomatis");
  for (const lim of [...model.section10.limitations, ...model.section10.risks]) {
    drawBodyParagraph(`• ${lim}`, { badge: "Fakta", indent: 6 });
  }
  drawSubHeading("Kesimpulan");
  for (const c of model.section10.conclusions) {
    drawBodyParagraph(c.text, { badge: c.badge, indent: 6 });
  }
  drawSubHeading("Lampiran A: Pemetaan Tema ke Butir Survei");
  drawTable(
    [
      { header: "Tema FGD", width: 150 },
      { header: "Dimensi CSI", width: 150 },
      { header: "Butir Survei Terkait", width: maxWidth - 300 },
    ],
    model.section10.appendices.themeToItemMapping.map((m) => [
      m.themeName,
      m.dimension,
      m.linkedItems,
    ]),
    8.5
  );
  drawSubHeading("Lampiran B: Daftar Sesi FGD (Kode Sesi)");
  drawTable(
    [
      { header: "Kode Sesi", width: 100 },
      { header: "Tanggal", width: 120 },
      { header: "Status Sesi", width: 90 },
      { header: "Transkrip", width: 80 },
      { header: "Status Data", width: maxWidth - 390 },
    ],
    model.section10.appendices.sessionList.map((s) => [
      s.code,
      s.date,
      s.status,
      s.hasTranscript ? "Tersedia" : BELUM_TERSEDIA,
      s.dataLabel,
    ]),
    8.5
  );
  drawSubHeading("Lampiran C: Glosarium & Riwayat Versi");
  drawTable(
    [
      { header: "Istilah / Versi", width: 150 },
      { header: "Definisi / Catatan", width: maxWidth - 150 },
    ],
    [
      ...model.section10.appendices.glossary.map((g) => [g.term, g.definition]),
      ...model.section10.appendices.versionHistory.map((v) => [
        `${v.version} (${v.date} - ${v.status})`,
        v.note,
      ]),
    ],
    8.5
  );

  // ==================== PASS 2: ISI DAFTAR ISI DENGAN NOMOR HALAMAN AKTUAL ====================
  doc.setPage(tocPageNumber);
  let tocY = CONTENT_TOP + 28;
  for (const item of model.toc) {
    const pNum = sectionPageMap.get(item.sectionNumber) ?? 0;
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(...SLATE_DARK);
    const leftText = safeText(`${item.sectionNumber}. ${item.title}`, useUnicode);
    const rightText = `Halaman ${pNum}`;
    doc.text(leftText, MARGIN, tocY);
    doc.text(rightText, pageWidth - MARGIN, tocY, { align: "right" });
    doc.setDrawColor(...BORDER_GRAY);
    doc.line(MARGIN, tocY + 4, pageWidth - MARGIN, tocY + 4);
    tocY += 22;
  }

  // ==================== HEADER, FOOTER, WATERMARK DI SEMUA HALAMAN ====================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (model.meta.watermarkText) {
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(11);
      doc.setTextColor(155, 44, 44);
      doc.text(
        `[${model.meta.watermarkText}]`,
        pageWidth / 2,
        HEADER_Y - 12,
        { align: "center" }
      );
    }
    if (p > 1) {
      doc.setFont(fontFamily, "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...SLATE_MUTED);
      doc.text("Yayasan Dar el-Iman - KPI SDM-CUS-002", MARGIN, HEADER_Y);
      doc.text(
        safeText(`Status: ${model.meta.status}`, useUnicode),
        pageWidth - MARGIN,
        HEADER_Y,
        { align: "right" }
      );
      doc.setDrawColor(...BORDER_GRAY);
      doc.line(MARGIN, HEADER_Y + 6, pageWidth - MARGIN, HEADER_Y + 6);
    }
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_MUTED);
    doc.line(MARGIN, FOOTER_Y - 12, pageWidth - MARGIN, FOOTER_Y - 12);
    doc.text(
      safeText(
        `${model.meta.version} | Snapshot ${model.meta.snapshotDate} | ${model.meta.status} | Hash: ${model.meta.shortHash8}`,
        useUnicode
      ),
      MARGIN,
      FOOTER_Y
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - MARGIN, FOOTER_Y, {
      align: "right",
    });
  }

  return Buffer.from(doc.output("arraybuffer"));
}
