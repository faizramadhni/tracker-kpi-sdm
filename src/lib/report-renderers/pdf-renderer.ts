import { existsSync, readFileSync } from "node:fs";
import { jsPDF } from "jspdf";
import { ReportModel, FgdReportThemeDetail } from "../report-model";
import { GeneratedReportCharts } from "../report-charts";

const MARGIN = 70.87; // 2,5 cm in pt
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - MARGIN * 2; // 453.54 pt
const HEADER_Y = 38;
const CONTENT_TOP = 68;
const FOOTER_Y = 804;
const CONTENT_BOTTOM = 772;

const NAVY: [number, number, number] = [27, 54, 93];
const TEXT_BLACK: [number, number, number] = [26, 26, 26];
const TEXT_GRAY: [number, number, number] = [85, 85, 85];
const RULE_GRAY: [number, number, number] = [190, 196, 204];
const WATERMARK_GRAY: [number, number, number] = [240, 242, 245];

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
        // fallback below
      }
    }
  }
  return "helvetica";
}

class MinimalPdfBuilder {
  doc: jsPDF;
  fontFamily: string;
  y: number;
  model: ReportModel;

  constructor(model: ReportModel) {
    this.doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    this.fontFamily = registerUnicodeFonts(this.doc);
    this.model = model;
    this.y = CONTENT_TOP;
    this.drawPageWatermark();
  }

  drawPageWatermark() {
    if (!this.model.meta.hasSimulationData) return;
    this.doc.setFont(this.fontFamily, "bold");
    this.doc.setFontSize(34);
    this.doc.setTextColor(...WATERMARK_GRAY);
    this.doc.text("SIMULASI - BUKAN HASIL NYATA", PAGE_W / 2, PAGE_H / 2 + 40, {
      align: "center",
      angle: 35,
    });
    // Restore default body graphics/font state immediately so page breaks never leak 34pt watermark font
    this.doc.setFont(this.fontFamily, "normal");
    this.doc.setFontSize(11);
    this.doc.setTextColor(...TEXT_BLACK);
  }

  newPage() {
    this.doc.addPage();
    this.y = CONTENT_TOP;
    this.drawPageWatermark();
  }

  ensureSpace(heightNeeded: number) {
    if (this.y + heightNeeded > CONTENT_BOTTOM) {
      this.newPage();
    }
  }

  drawThinRule(yPos = this.y, color: [number, number, number] = RULE_GRAY) {
    this.doc.setDrawColor(...color);
    this.doc.setLineWidth(0.5);
    this.doc.line(MARGIN, yPos, PAGE_W - MARGIN, yPos);
  }

  addSectionHeading(text: string) {
    this.ensureSpace(44);
    this.y += 8;
    this.doc.setFont(this.fontFamily, "bold");
    this.doc.setFontSize(14);
    this.doc.setTextColor(...NAVY);
    this.doc.text(text, MARGIN, this.y);
    this.y += 5;
    this.drawThinRule(this.y, NAVY);
    this.y += 14;
  }

  addSubHeading(text: string) {
    this.ensureSpace(44);
    this.y += 4;
    this.doc.setFont(this.fontFamily, "bold");
    this.doc.setFontSize(12);
    this.doc.setTextColor(...NAVY);
    const lines = this.doc.splitTextToSize(text, CONTENT_W) as string[];
    for (const ln of lines) {
      this.ensureSpace(16);
      this.doc.setFont(this.fontFamily, "bold");
      this.doc.setFontSize(12);
      this.doc.setTextColor(...NAVY);
      this.doc.text(ln, MARGIN, this.y);
      this.y += 14;
    }
  }

  addParagraph(text: string, opts?: { italic?: boolean; muted?: boolean; indent?: number }) {
    const indent = opts?.indent ?? 0;
    const isEmptyVal = text.trim().toLowerCase() === "belum tersedia";
    const useItalic = opts?.italic || isEmptyVal;
    const useMuted = opts?.muted || isEmptyVal;
    this.doc.setFont(this.fontFamily, useItalic ? "italic" : "normal");
    this.doc.setFontSize(11);

    const lineHeight = 12.65; // 11pt * 1.15
    const lines = this.doc.splitTextToSize(text, CONTENT_W - indent) as string[];
    for (const line of lines) {
      this.ensureSpace(lineHeight + 2);
      this.doc.setFont(this.fontFamily, useItalic ? "italic" : "normal");
      this.doc.setFontSize(11);
      this.doc.setTextColor(...(useMuted ? TEXT_GRAY : TEXT_BLACK));
      this.doc.text(line, MARGIN + indent, this.y);
      this.y += lineHeight;
    }
    this.y += 6; // paragraph spacing 6pt
  }

  addLabeledField(label: string, value: string, indent = 0) {
    const isMissing = !value || value.trim().toLowerCase() === "belum tersedia";
    const displayVal = isMissing ? "belum tersedia" : value;
    this.doc.setFont(this.fontFamily, "bold");
    this.doc.setFontSize(11);
    const labelStr = `${label}: `;
    const labelW = this.doc.getTextWidth(labelStr);
    const lineHeight = 12.65;

    const firstLineMaxW = Math.max(80, CONTENT_W - indent - labelW);
    const wrapped = this.doc.splitTextToSize(displayVal, CONTENT_W - indent) as string[];
    this.ensureSpace(lineHeight * Math.min(2, wrapped.length) + 6);

    this.doc.setTextColor(...TEXT_BLACK);
    this.doc.text(labelStr, MARGIN + indent, this.y);

    this.doc.setFont(this.fontFamily, isMissing ? "italic" : "normal");
    this.doc.setTextColor(...(isMissing ? TEXT_GRAY : TEXT_BLACK));

    const firstLines = this.doc.splitTextToSize(displayVal, firstLineMaxW) as string[];
    if (firstLines.length > 0) {
      this.doc.text(firstLines[0], MARGIN + indent + labelW, this.y);
      this.y += lineHeight;
      const remaining = displayVal.slice(firstLines[0].length).trim();
      if (remaining) {
        const restLines = this.doc.splitTextToSize(remaining, CONTENT_W - indent) as string[];
        for (const rl of restLines) {
          this.ensureSpace(lineHeight + 2);
          this.doc.setFont(this.fontFamily, isMissing ? "italic" : "normal");
          this.doc.setFontSize(11);
          this.doc.setTextColor(...(isMissing ? TEXT_GRAY : TEXT_BLACK));
          this.doc.text(rl, MARGIN + indent, this.y);
          this.y += lineHeight;
        }
      }
    } else {
      this.y += lineHeight;
    }
    this.y += 4;
  }

  addTable(cols: TableCol[], rows: string[][]) {
    if (rows.length === 0) {
      this.addParagraph("belum tersedia", { italic: true, muted: true });
      return;
    }
    const fontSize = 9.5;
    const lineHeight = 11;
    const padX = 4;
    const padY = 5;

    const drawHeader = () => {
      this.doc.setFont(this.fontFamily, "bold");
      this.doc.setFontSize(fontSize);
      const headerWrapped = cols.map((c) =>
        this.doc.splitTextToSize(c.header, Math.max(20, c.width - padX * 2)) as string[]
      );
      const maxH = Math.max(...headerWrapped.map((w) => w.length), 1);
      const headerHeight = maxH * lineHeight + padY * 2;
      this.ensureSpace(headerHeight + 24);

      this.drawThinRule(this.y, TEXT_BLACK);
      this.doc.setTextColor(...TEXT_BLACK);
      let x = MARGIN;
      cols.forEach((c, idx) => {
        const lines = headerWrapped[idx];
        lines.forEach((ln, li) => {
          const tx =
            c.align === "right"
              ? x + c.width - padX
              : c.align === "center"
              ? x + c.width / 2
              : x + padX;
          this.doc.text(ln, tx, this.y + padY + lineHeight * (li + 0.8), {
            align: c.align || "left",
          });
        });
        x += c.width;
      });
      this.y += headerHeight;
      this.drawThinRule(this.y, TEXT_BLACK);
    };

    drawHeader();

    for (const row of rows) {
      this.doc.setFont(this.fontFamily, "normal");
      this.doc.setFontSize(fontSize);
      const cellWrapped = cols.map((c, idx) =>
        this.doc.splitTextToSize(String(row[idx] ?? ""), Math.max(20, c.width - padX * 2)) as string[]
      );
      const maxLines = Math.max(...cellWrapped.map((w) => w.length), 1);
      const rowHeight = maxLines * lineHeight + padY * 2;

      if (this.y + rowHeight > CONTENT_BOTTOM) {
        this.newPage();
        drawHeader();
      }

      let x = MARGIN;
      cols.forEach((c, idx) => {
        const rawVal = String(row[idx] ?? "");
        const isEmpty = rawVal.trim().toLowerCase() === "belum tersedia";
        this.doc.setFont(this.fontFamily, isEmpty ? "italic" : "normal");
        this.doc.setTextColor(...(isEmpty ? TEXT_GRAY : TEXT_BLACK));
        const lines = cellWrapped[idx];
        lines.forEach((ln, li) => {
          const tx =
            c.align === "right"
              ? x + c.width - padX
              : c.align === "center"
              ? x + c.width / 2
              : x + padX;
          this.doc.text(ln, tx, this.y + padY + lineHeight * (li + 0.8), {
            align: c.align || "left",
          });
        });
        x += c.width;
      });
      this.y += rowHeight;
      this.drawThinRule(this.y, RULE_GRAY);
    }
    this.y += 10;
  }

  finalizeHeadersFooters() {
    const totalPages = this.doc.getNumberOfPages();
    const m = this.model;
    const statusLabel = m.meta.hasSimulationData
      ? `SIMULASI | ${m.meta.status}`
      : m.meta.isTestBranch
      ? `UJI SINTETIS | ${m.meta.status}`
      : m.meta.approvalNote
      ? `${m.meta.status} (${m.meta.approvalNote})`
      : m.meta.status;

    for (let p = 1; p <= totalPages; p++) {
      this.doc.setPage(p);

      // Header: title left, status right
      this.doc.setFont(this.fontFamily, "normal");
      this.doc.setFontSize(8.5);
      this.doc.setTextColor(...TEXT_GRAY);
      this.doc.text(m.fgdReport.title, MARGIN, HEADER_Y);
      this.doc.text(statusLabel, PAGE_W - MARGIN, HEADER_Y, { align: "right" });
      this.drawThinRule(HEADER_Y + 6, RULE_GRAY);

      // Footer: version & date left; Halaman X dari Y right
      this.drawThinRule(FOOTER_Y - 12, RULE_GRAY);
      this.doc.setFont(this.fontFamily, "normal");
      this.doc.setFontSize(8.5);
      this.doc.setTextColor(...TEXT_GRAY);
      this.doc.text(
        `${m.meta.version} | ${m.meta.generatedDate}`,
        MARGIN,
        FOOTER_Y
      );
      this.doc.text(`Halaman ${p} dari ${totalPages}`, PAGE_W - MARGIN, FOOTER_Y, {
        align: "right",
      });
    }
  }
}

function isFilled(val: string | null | undefined): boolean {
  if (!val) return false;
  const low = val.trim().toLowerCase();
  return (
    low !== "" &&
    low !== "belum tersedia" &&
    low !== "belum ditetapkan" &&
    low !== "tidak ada catatan perbedaan pendapat"
  );
}

function renderThemeDetail(b: MinimalPdfBuilder, t: FgdReportThemeDetail, index: number) {
  const markerSuffix = t.isRejected ? " [DITOLAK]" : t.isDraftUnapproved ? " (Draf)" : "";

  b.ensureSpace(70);
  b.doc.setFont(b.fontFamily, "bold");
  b.doc.setFontSize(11);
  b.doc.setTextColor(...NAVY);
  const titleLines = b.doc.splitTextToSize(`${index + 1}. ${t.themeName}${markerSuffix}`, CONTENT_W) as string[];
  for (const tl of titleLines) {
    b.ensureSpace(16);
    b.doc.text(tl, MARGIN, b.y);
    b.y += 13;
  }
  b.y += 2;

  const metaParts = [t.presenceLabel];
  if (t.totalCards > 0) metaParts.push(`Kartu: ${t.totalCards}`);
  if (isFilled(t.keyakinan)) metaParts.push(`Keyakinan: ${t.keyakinan}`);
  b.addParagraph(metaParts.join(" | "), { muted: true });

  if (t.suggestedNearestAspect) {
    b.addLabeledField("Saran aspek terdekat", t.suggestedNearestAspect);
  }
  if (isFilled(t.situasi)) b.addLabeledField("Situasi", t.situasi);
  if (isFilled(t.dampak)) b.addLabeledField("Dampak", t.dampak);
  if (isFilled(t.akarMasalah)) b.addLabeledField("Akar masalah", t.akarMasalah);
  if (isFilled(t.perbedaanPendapat)) b.addLabeledField("Perbedaan pendapat", t.perbedaanPendapat);
  if (t.quotes.length > 0) {
    t.quotes.forEach((q, qi) => {
      b.addParagraph(`Kutipan ${qi + 1}: "${q}"`, { italic: true, indent: 10 });
    });
  }
  b.y += 4;
}

export function renderPdfReport(
  model: ReportModel,
  _charts?: GeneratedReportCharts
): Buffer {
  const b = new MinimalPdfBuilder(model);
  const f = model.fgdReport;

  // Compact Document Header Block (no full cover page, no separate TOC)
  b.doc.setFont(b.fontFamily, "bold");
  b.doc.setFontSize(14);
  b.doc.setTextColor(...NAVY);
  const titleLines = b.doc.splitTextToSize(f.title, CONTENT_W) as string[];
  for (const tl of titleLines) {
    b.doc.text(tl, MARGIN, b.y);
    b.y += 18;
  }
  b.addParagraph(
    `KPI: ${model.meta.kpiCode} | Siklus: ${model.meta.cycle} | Tanggal Snapshot: ${model.meta.snapshotDate} | Status: ${model.meta.status}${
      model.meta.hasSimulationData ? " (SIMULASI)" : ""
    }${model.meta.approvalNote ? ` (${model.meta.approvalNote})` : ""}`,
    { muted: true }
  );
  b.drawThinRule(b.y, NAVY);
  b.y += 12;

  // 1. Ringkasan
  b.addSectionHeading("1. Ringkasan");
  b.addLabeledField("Cakupan FGD", `${f.section1Summary.sessionCoverageText} (${f.section1Summary.totalParticipants} peserta)`);
  b.addSubHeading("Temuan Utama");
  if (f.section1Summary.topFindings.length === 0) {
    b.addParagraph("belum tersedia", { italic: true, muted: true });
  } else {
    f.section1Summary.topFindings.forEach((tf, idx) => {
      const flag = tf.isDraftUnapproved ? " (Draf)" : "";
      const summaryPart = isFilled(tf.summaryText) ? ` — ${tf.summaryText}` : "";
      b.addParagraph(
        `${idx + 1}. ${tf.themeName}${flag} (${tf.presenceLabel})${summaryPart}`
      );
    });
  }
  b.addSubHeading("Keputusan yang Diminta");
  if (f.section1Summary.decisionsRequested.length === 0) {
    b.addParagraph("belum ada keputusan diajukan", { italic: true, muted: true });
  } else {
    b.addTable(
      [
        { header: "Keputusan", width: 200 },
        { header: "Opsi & Risiko", width: 173.54 },
        { header: "Batas Waktu", width: 80 },
      ],
      f.section1Summary.decisionsRequested.map((d) => [
        `${d.isi}${d.isDraftUnapproved ? " [draf, belum disetujui]" : ""}`,
        d.opsiDanRisiko,
        d.batasWaktu,
      ])
    );
  }

  // 2. Dasar dan Metode
  b.addSectionHeading("2. Dasar dan Metode");
  b.addLabeledField("Rujukan angka resmi survei", f.section2BasisMethod.surveyRefSetting);
  b.addLabeledField("Sumber & Tanggal Snapshot", `${f.section2BasisMethod.surveySource} (${f.section2BasisMethod.snapshotDate}); N = ${f.section2BasisMethod.nDisplay}`);
  b.addLabeledField("Rumus & Definisi Puas", `${f.section2BasisMethod.csiFormula}; ${f.section2BasisMethod.satisfiedDef}`);
  b.addSubHeading("Capaian Survei Putaran 1 per Aspek (6 Aspek)");
  b.addTable(
    [
      { header: "Aspek", width: 213.54 },
      { header: "N", width: 60, align: "right" },
      { header: "% Puas (>= 4,0)", width: 95, align: "right" },
      { header: "Rata-rata Skor", width: 85, align: "right" },
    ],
    f.section2BasisMethod.aspectRows.map((ar) => [
      ar.aspek,
      ar.nDisplay,
      ar.satisfiedPctDisplay,
      ar.avgScoreDisplay,
    ])
  );
  b.addLabeledField("Metode FGD", f.section2BasisMethod.fgdMethodDesc);
  b.addSubHeading("Sumber Data per Sesi");
  b.addTable(
    [
      { header: "Kode Sesi", width: 75 },
      { header: "Kelompok Level", width: 168.54 },
      { header: "Peserta", width: 60, align: "right" },
      { header: "Sumber Data", width: 150 },
    ],
    f.section2BasisMethod.sessionDataSources.map((s) => [
      s.code,
      s.level,
      String(s.participantCount),
      s.sourcesLabel,
    ])
  );

  // 3. Hasil FGD per Aspek
  b.addSectionHeading("3. Hasil FGD per Aspek");
  for (const asp of f.section3ByAspect.aspects) {
    b.addSubHeading(
      `${asp.aspectName} (N=${asp.surveyNDisplay}, % Puas=${asp.surveySatisfiedPctDisplay}, Skor=${asp.surveyAvgScoreDisplay})`
    );
    if (asp.themes.length === 0) {
      b.addParagraph("Belum ada tema terpetakan pada aspek ini.", { italic: true, muted: true });
    } else {
      asp.themes.forEach((t, idx) => renderThemeDetail(b, t, idx));
    }
  }
  if (f.section3ByAspect.otherTopics.length > 0) {
    b.addSubHeading("Kelompok Bahasan Lainnya");
    f.section3ByAspect.otherTopics.forEach((t, idx) => renderThemeDetail(b, t, idx));
  }
  if (f.rejectedHistory && f.rejectedHistory.length > 0) {
    b.addSubHeading("Riwayat Tema Ditolak (Tidak Masuk Prioritas Aktif)");
    for (const rh of f.rejectedHistory) {
      b.addParagraph(`- ${rh.themeName} [${rh.status}] — Aspek: ${rh.aspek} (kutipan disaring)`, { muted: true });
    }
  }

  if (f.rankingV3) {
    b.addSubHeading(`Ringkasan Gabungan V3 (${f.rankingV3.mode})`);
    b.addParagraph(f.rankingV3.methodology_note, { muted: true });
    b.addParagraph(
      `Kekuatan (Hijau): ${f.rankingV3.strengths.slice(0, 5).map((x) => `${x.theme_category} (${x.card_groups.strengths_green}H)`).join(", ") || "belum tersedia"}`
    );
    b.addParagraph(
      `Masalah (Kuning): ${f.rankingV3.problems.slice(0, 5).map((x) => `${x.theme_category} (${x.card_groups.problems_yellow}K)`).join(", ") || "belum tersedia"}`
    );
    b.addParagraph(
      `Usulan (Biru): ${f.rankingV3.proposals.slice(0, 5).map((x) => `${x.theme_category} (${x.card_groups.improvements_blue}B)`).join(", ") || "belum tersedia"}`
    );
    b.addParagraph(
      `Prioritas Stiker: ${f.rankingV3.sticker_priorities.slice(0, 5).map((x) => `${x.theme_category} (${x.total_stickers} stiker)`).join(", ") || "belum tersedia"}`
    );
  }

  // 4. Perbandingan Antar Kelompok
  b.addSectionHeading("4. Perbandingan Antar Kelompok");
  if (f.section4CrossGroupMatrix.sessionCodes.length === 0 || f.section4CrossGroupMatrix.rows.length === 0) {
    b.addParagraph("belum tersedia", { italic: true, muted: true });
  } else {
    const themeColW = 143.54;
    const sessColW = (CONTENT_W - themeColW) / f.section4CrossGroupMatrix.sessionCodes.length;
    b.addTable(
      [
        { header: "Tema", width: themeColW },
        ...f.section4CrossGroupMatrix.sessionCodes.map((c) => ({
          header: c,
          width: sessColW,
          align: "center" as const,
        })),
      ],
      f.section4CrossGroupMatrix.rows.map((r) => [
        r.themeName,
        ...r.cells.map((c) => {
          if (!c.present) return "-";
          if (c.stickerDisplay && !c.stickerDisplay.includes("belum diisi")) {
            return `Ya (${c.stickerDisplay})`;
          }
          return "Ya";
        }),
      ])
    );
  }

  // 5. Hubungan dengan Survei
  b.addSectionHeading("5. Hubungan dengan Survei");
  const triRows: string[][] = [
    ...f.section5SurveyRelation.aligned.map((x) => ["Sejalan (DIDUKUNG_DATA)", x.themeName, x.aspek, x.bukti]),
    ...f.section5SurveyRelation.notAligned.map((x) => ["Tidak sejalan (BELUM_DIDUKUNG)", x.themeName, x.aspek, x.bukti]),
    ...f.section5SurveyRelation.untestable.map((x) => ["Belum dapat diuji (BELUM_DAPAT_DIUJI)", x.themeName, x.aspek, x.bukti]),
  ];
  if (triRows.length === 0) {
    b.addParagraph("Penilaian kesesuaian dengan hasil survei belum diisi.", { italic: true, muted: true });
  } else {
    b.addTable(
      [
        { header: "Status", width: 120 },
        { header: "Tema", width: 110 },
        { header: "Aspek", width: 95 },
        { header: "Bukti Pembanding", width: 128.54 },
      ],
      triRows
    );
  }

  // 6. Proses dan Observasi Tim SDM
  b.addSectionHeading("6. Proses dan Observasi Tim SDM");
  if (!f.section6SdmObservations.available) {
    b.addParagraph("tidak tersedia", { italic: true, muted: true });
  } else {
    b.addTable(
      [
        { header: "Kode Sesi", width: 100 },
        { header: "Konsensus Tim", width: 170 },
        { header: "Status Catatan", width: 183.54 },
      ],
      f.section6SdmObservations.rows.map((r) => [r.sessionCode, r.consensusLevel, r.noteStatus])
    );
  }

  // 7. Saran Tindak Lanjut
  b.addSectionHeading("7. Saran Tindak Lanjut");
  if (f.section7FollowUp.recommendations.length === 0) {
    b.addParagraph("belum tersedia", { italic: true, muted: true });
  } else {
    b.addTable(
      [
        { header: "Aspek", width: 85 },
        { header: "Saran Tindak Lanjut", width: 183.54 },
        { header: "Gol.", width: 35, align: "center" },
        { header: "Tipe", width: 70 },
        { header: "Bidang Terlibat", width: 80 },
      ],
      f.section7FollowUp.recommendations.map((r) => [
        r.aspek,
        `${r.isi}${r.isDraftUnapproved ? " [draf, belum disetujui]" : ""}`,
        r.golongan,
        r.tipe,
        r.bidangTerlibat,
      ])
    );
  }
  if (f.section7FollowUp.additionalDataNeeded.length > 0) {
    b.addSubHeading("Data Tambahan yang Diperlukan");
    f.section7FollowUp.additionalDataNeeded.forEach((d, idx) => b.addParagraph(`${idx + 1}. ${d}`));
  }
  b.addLabeledField("Serah Terima", f.section7FollowUp.handoverNote);

  // 8. Keterbatasan dan Lampiran
  b.addSectionHeading("8. Keterbatasan dan Lampiran");
  b.addSubHeading("Keterbatasan");
  f.section8LimitationsAppendices.limitations.forEach((l, idx) => b.addParagraph(`${idx + 1}. ${l}`));

  b.addSubHeading("Lampiran A: Pemetaan Tema ke Butir Survei");
  b.addTable(
    [
      { header: "Tema", width: 135 },
      { header: "Aspek", width: 130 },
      { header: "Butir Survei", width: 98.54 },
      { header: "Status Pemetaan", width: 90 },
    ],
    f.section8LimitationsAppendices.themeToItemMapping.map((m) => [
      m.themeName,
      m.aspek,
      m.linkedItems,
      m.mappingStatus,
    ])
  );

  b.addSubHeading("Lampiran B: Jejak Tinjauan");
  b.addLabeledField("Penyetuju", f.section8LimitationsAppendices.reviewTrail.approvers);
  b.addLabeledField("Tanggal Persetujuan Terakhir", f.section8LimitationsAppendices.reviewTrail.lastApprovedAt);
  b.addLabeledField(
    "Ringkasan Draf AI",
    `${f.section8LimitationsAppendices.reviewTrail.aiFieldsModified} diubah, ${f.section8LimitationsAppendices.reviewTrail.aiFieldsRejected} ditolak`
  );
  if (f.section8LimitationsAppendices.reviewTrail.singleAdminNote) {
    b.addLabeledField("Catatan Pemeriksa", f.section8LimitationsAppendices.reviewTrail.singleAdminNote);
  }

  // 8b. Panel D2 & Voting Peserta (terpisah dari peringkat analitis AI)
  b.addSectionHeading("Panel D2 & Voting Peserta");
  const d2List = f.d2Sessions ?? [];
  if (d2List.length === 0) {
    b.addParagraph("Prioritas peserta belum tercatat");
  } else {
    for (const d2 of d2List) {
      const nameOf = (tid: string) => d2.themeNames?.[tid] ? `${d2.themeNames[tid]} (${tid})` : tid;
      const badge = d2.simulation
        ? d2.ratificationStatus === "RATIFIED"
          ? "SIMULASI"
          : "SIMULASI • DRAF"
        : d2.ratificationStatus === "RATIFIED"
        ? "DISAHKAN"
        : "DRAF";
      b.addSubHeading(
        `${d2.sessionLabel || `Sesi #${d2.sessionId ?? "-"}`} — v${d2.panelVersion ?? 1} [${badge}]`
      );
      b.addLabeledField("Status Urutan Stiker", `${d2.orderStatus} (Peserta: ${d2.participants}, Cek 2x: ${d2.countsCheckedTwice ? "Ya" : "Tidak"})`);
      const recordedVals = Object.values(d2.stickers).filter((v): v is number => typeof v === "number");
      const recordedSum = recordedVals.reduce((a, b) => a + b, 0);
      const unrecordedCount = Object.values(d2.stickers).filter((v) => v === null || v === undefined).length;
      const stickerSummary =
        unrecordedCount > 0
          ? `${recordedSum}/${d2.expectedTotalStickers} tercatat (${Math.max(0, d2.expectedTotalStickers - recordedSum)} belum tercatat; ${unrecordedCount} tema kosong)`
          : `${d2.actualTotalStickers ?? recordedSum}/${d2.expectedTotalStickers}`;
      b.addLabeledField("Rekap Stiker", stickerSummary);
      const stickerRows = Object.entries(d2.stickers).map(([tid, val]) => [
        nameOf(tid),
        val === null || val === undefined ? "—" : String(val),
        d2.criticalIds.includes(tid) ? "Ya" : "Tidak",
      ]);
      if (stickerRows.length > 0) {
        b.addTable(
          [
            { header: "Tema (ID)", width: 253.54 },
            { header: "Stiker", width: 100, align: "center" },
            { header: "Jalur Kritis", width: 100, align: "center" },
          ],
          stickerRows
        );
      }
      if (d2.runoffTrace && d2.runoffTrace.length > 0) {
        const runoffText = d2.runoffTrace
          .map((rt) => `Putaran ${rt.roundIndex + 1}: ` + Object.entries(rt.votes).map(([k, v]) => `${nameOf(k)}=${v}`).join(", "))
          .join(" | ");
        b.addLabeledField("Putaran Pemilihan Ulang", runoffText);
      }
      if (d2.top3.length > 0) {
        b.addLabeledField(
          "Urutan Pendalaman (17/10/8 menit)",
          d2.top3.map((tid, i) => `${i + 1}. ${nameOf(tid)}`).join(" → ")
        );
      }
      if (d2.finalVotes) {
        const fvText = Object.entries(d2.finalVotes).map(([k, v]) => `${nameOf(k)}: ${v}`).join(" | ");
        b.addLabeledField("Rekap Pilihan Akhir", `${fvText} (Status: ${d2.finalStatus})`);
      } else {
        b.addLabeledField("Rekap Pilihan Akhir", `Status: ${d2.finalStatus}`);
      }
      if (d2.finalLeaders.length > 0) {
        b.addLabeledField(
          d2.finalStatus === "SERI" ? "Pemenang Seri Pilihan Akhir" : "Pemenang Pilihan Akhir",
          d2.finalLeaders.map((tid) => nameOf(tid)).join(" & ")
        );
      }
      if (d2.alasanPilihanAkhir && d2.finalStatus !== "BELUM_ADA") {
        b.addLabeledField("Alasan Pilihan Akhir", d2.alasanPilihanAkhir);
      }
      if (d2.keberatan) {
        b.addLabeledField("Keberatan / Pendapat Berbeda", d2.keberatan);
      }
    }
  }

  b.finalizeHeadersFooters();
  return Buffer.from(b.doc.output("arraybuffer"));
}
