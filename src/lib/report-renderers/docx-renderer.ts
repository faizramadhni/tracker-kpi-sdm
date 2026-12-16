import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import {
  BELUM_DIGALI,
  BELUM_DITETAPKAN,
  BELUM_TERSEDIA,
  ReportModel,
  formatNumberId,
  formatPctId,
} from "../report-model";
import { GeneratedReportCharts } from "../report-charts";

const NAVY_HEX = "1B365D";
const SLATE_HEX = "222A35";
const MUTED_HEX = "525C6A";
const ZEBRA_HEX = "F5F7FA";
const BORDER_HEX = "D0D6DE";
const RED_HEX = "9B2C2C";
const RED_BG_HEX = "FEF2F2";

const DEFAULT_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
};

function makeHeading1(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    keepNext: true,
    spacing: { before: 240, after: 100 },
    children: [
      new TextRun({
        text,
        bold: true,
        font: "Arial",
        size: 28, // 14 pt
        color: NAVY_HEX,
      }),
    ],
  });
}

function makeHeading2(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    keepNext: true,
    spacing: { before: 160, after: 80 },
    children: [
      new TextRun({
        text,
        bold: true,
        font: "Arial",
        size: 24, // 12 pt
        color: NAVY_HEX,
      }),
    ],
  });
}

function makeBody(text: string, opts?: { badge?: string; color?: string; italic?: boolean }): Paragraph {
  const runs: TextRun[] = [];
  if (opts?.badge) {
    runs.push(
      new TextRun({
        text: `[${opts.badge.toUpperCase()}] `,
        bold: true,
        font: "Arial",
        size: 21, // 10.5 pt
        color: NAVY_HEX,
      })
    );
  }
  runs.push(
    new TextRun({
      text,
      font: "Arial",
      size: 21, // 10.5 pt
      color: opts?.color || SLATE_HEX,
      italics: opts?.italic,
    })
  );
  return new Paragraph({
    spacing: { after: 80 },
    children: runs,
  });
}

function makeStyledTable(
  headers: string[],
  rows: string[][],
  rightAlignCols: number[] = []
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map(
      (h, idx) =>
        new TableCell({
          shading: { fill: NAVY_HEX, type: ShadingType.CLEAR },
          children: [
            new Paragraph({
              alignment: rightAlignCols.includes(idx)
                ? AlignmentType.RIGHT
                : AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  font: "Arial",
                  size: 19,
                  color: "FFFFFF",
                }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (r, rIdx) =>
      new TableRow({
        cantSplit: true,
        children: r.map((val, cIdx) => {
          const isUnset =
            val.includes(BELUM_DITETAPKAN) || val.includes(BELUM_TERSEDIA);
          return new TableCell({
            shading: isUnset
              ? { fill: RED_BG_HEX, type: ShadingType.CLEAR }
              : rIdx % 2 === 1
              ? { fill: ZEBRA_HEX, type: ShadingType.CLEAR }
              : undefined,
            borders: isUnset
              ? {
                  top: { style: BorderStyle.SINGLE, size: 8, color: RED_HEX },
                  bottom: { style: BorderStyle.SINGLE, size: 8, color: RED_HEX },
                  left: { style: BorderStyle.SINGLE, size: 8, color: RED_HEX },
                  right: { style: BorderStyle.SINGLE, size: 8, color: RED_HEX },
                }
              : undefined,
            children: [
              new Paragraph({
                alignment: rightAlignCols.includes(cIdx)
                  ? AlignmentType.RIGHT
                  : AlignmentType.LEFT,
                children: [
                  new TextRun({
                    text: val,
                    bold: isUnset,
                    font: "Arial",
                    size: 18,
                    color: isUnset ? RED_HEX : SLATE_HEX,
                  }),
                ],
              }),
            ],
          });
        }),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: DEFAULT_BORDERS,
    rows: [headerRow, ...dataRows],
  });
}

export async function renderDocxReport(
  model: ReportModel,
  charts: GeneratedReportCharts
): Promise<Buffer> {
  const children: Array<Paragraph | Table | TableOfContents> = [];

  // ==================== SAMPUL ====================
  if (model.meta.watermarkText) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: `*** ${model.meta.watermarkText} ***`,
            bold: true,
            font: "Arial",
            size: 24,
            color: RED_HEX,
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { before: 200, after: 80 },
      children: [
        new TextRun({
          text: `YAYASAN DAR EL-IMAN  |  KPI ${model.meta.kpiCode}`,
          bold: true,
          font: "Arial",
          size: 22,
          color: NAVY_HEX,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: model.meta.title.toUpperCase(),
          bold: true,
          font: "Arial",
          size: 36,
          color: NAVY_HEX,
        }),
      ],
    }),
    makeBody(`Siklus Tahun Anggaran: ${model.meta.cycle}`, { color: MUTED_HEX }),
    makeStyledTable(
      ["Atribut Dokumen", "Keterangan"],
      [
        ["Kode KPI", model.meta.kpiCode],
        ["Nomor Versi", model.meta.version],
        ["Tanggal Snapshot", model.meta.snapshotDate],
        ["Tanggal Ekspor", model.meta.generatedDate],
        ["Status Dokumen", model.meta.status],
        ["Penyusun", model.meta.author],
        ["Peninjau", model.meta.reviewer],
        [
          "Status Data",
          model.meta.hasSimulationData ? "SURVEI NYATA + FGD SIMULASI" : "SURVEI NYATA + FGD NYATA",
        ],
        [
          "Kelengkapan Kolom Wajib",
          `${model.meta.missingRequiredCount} dari ${model.meta.totalRequiredCount} kolom wajib belum terisi`,
        ],
        [
          "Sumber N Resmi",
          `${model.section4.officialN ?? BELUM_TERSEDIA} (${model.meta.nSourceLabel})`,
        ],
      ]
    )
  );

  if (model.meta.nMismatchWarning) {
    children.push(makeBody(model.meta.nMismatchWarning, { badge: "PERINGATAN", color: "8A5A12" }));
  }
  if (model.meta.statusBlockedReason) {
    children.push(makeBody(model.meta.statusBlockedReason, { badge: "PERINGATAN", color: RED_HEX }));
  }

  // ==================== DAFTAR ISI OTOMATIS ====================
  children.push(
    new Paragraph({ children: [new PageBreak()] }),
    makeHeading1("DAFTAR ISI"),
    new TableOfContents("Daftar Isi", {
      hyperlink: true,
      headingStyleRange: "1-2",
    }),
    new Paragraph({ children: [new PageBreak()] })
  );

  // ==================== 1. RINGKASAN EKSEKUTIF ====================
  children.push(
    makeHeading1(`1. RINGKASAN EKSEKUTIF [${model.meta.sectionBadges[1]}]`),
    ...(model.section1.isIndicative
      ? [
          makeBody(
            `Status Capaian: INDIKATIF — Response rate valid belum memenuhi ambang minimum (${model.parameters.minResponseRateDisplay}).`,
            { badge: "INDIKATIF", color: "8A5A12" }
          ),
        ]
      : []),
    makeStyledTable(
      ["Metrik Utama", "Nilai & N", "Keterangan", "Sumber & Rumus"],
      model.section1.cards.map((c) => [
        c.label,
        c.valueDisplay,
        c.subtext,
        `${c.trace.sourceTable} (${c.trace.snapshotDate}) | ${c.trace.formula}`,
      ]),
      [1]
    ),
    makeHeading2("Tiga Temuan Utama"),
    ...model.section1.keyFindings.map((kf) => makeBody(kf.text, { badge: kf.badge })),
    makeHeading2("Keputusan yang Diminta"),
    ...(model.section1.decisionsRequested.length === 0
      ? [makeBody("BELUM ADA KEPUTUSAN DIAJUKAN", { color: "8A5A12" })]
      : [
          makeStyledTable(
            ["Keputusan", "Opsi", "Biaya", "Risiko", "Rekomendasi", "Batas Waktu"],
            model.section1.decisionsRequested.map((d) => [
              d.decision,
              d.options,
              d.cost,
              d.risk,
              d.recommendation,
              d.deadline,
            ]),
            [2]
          ),
        ])
  );

  // ==================== 2. TUJUAN DAN RUANG LINGKUP ====================
  children.push(
    makeHeading1(`2. TUJUAN DAN RUANG LINGKUP [${model.meta.sectionBadges[2]}]`),
    makeHeading2("Pertanyaan yang Dijawab Laporan Ini"),
    ...model.section2.answeredQuestions.map((q) => makeBody(`• ${q}`, { badge: "Fakta" })),
    makeHeading2("Hal yang Tidak Dijawab Laporan Ini"),
    ...model.section2.unansweredQuestions.map((q) => makeBody(`• ${q}`, { color: MUTED_HEX }))
  );

  // ==================== 3. METODOLOGI DAN KUALITAS DATA ====================
  children.push(
    makeHeading1(`3. METODOLOGI DAN KUALITAS DATA [${model.meta.sectionBadges[3]}]`),
    makeStyledTable(
      ["Komponen Metodologi & Kualitas Data", "Nilai / Keterangan"],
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
      ]
    )
  );

  // ==================== 4. HASIL SURVEI ====================
  children.push(
    makeHeading1(`4. HASIL SURVEI [${model.meta.sectionBadges[4]}]`),
    makeStyledTable(
      ["Indikator Utama Survei", "Capaian", "Keterangan"],
      [
        ["% Puas Resmi (CSI >= 80%)", formatPctId(model.section4.officialSatisfiedPct, model.section4.officialN), `Snapshot ${model.meta.snapshotDate}`],
        ["Batas Bawah (Terhadap Pegawai Aktif)", formatPctId(model.section4.lowerBoundPct, model.section4.lowerBoundN), "Non-responden dihitung belum puas"],
      ],
      [1]
    )
  );

  if (charts.dimensionBarChartPng) {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 120 },
        children: [
          new ImageRun({
            type: "png",
            data: charts.dimensionBarChartPng,
            transformation: { width: 520, height: 220 },
            altText: {
              name: "Grafik Dimensi CSI",
              title: "Grafik Persentase Puas per Dimensi",
              description: charts.dimensionBarAltText,
            },
          }),
        ],
      })
    );
  }

  children.push(
    makeHeading2("Tabel Capaian per Dimensi"),
    makeStyledTable(
      ["Dimensi", "N", "% Puas (>= 4,0)", "Rata-rata Skor (1-5)", "Selisih ke 80 (poin)"],
      model.section4.dimensions.map((d) => [
        d.dimension,
        String(d.n),
        d.suppressed ? "Disembunyikan (N<5)" : formatPctId(d.satisfiedPct),
        d.suppressed ? "-" : formatNumberId(d.avgScoreScale5, 2),
        d.suppressed || d.gapToTargetPts === null
          ? "-"
          : `${d.gapToTargetPts > 0 ? "+" : ""}${formatNumberId(d.gapToTargetPts, 1)}`,
      ]),
      [1, 2, 3, 4]
    )
  );

  if (charts.histogramChartPng) {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 120 },
        children: [
          new ImageRun({
            type: "png",
            data: charts.histogramChartPng,
            transformation: { width: 520, height: 200 },
            altText: {
              name: "Histogram Sebaran CSI",
              title: "Histogram Sebaran CSI Responden",
              description: charts.histogramAltText,
            },
          }),
        ],
      })
    );
  }

  children.push(makeBody(model.section4.suppressedNote, { badge: "Fakta", color: MUTED_HEX }));

  if (model.section4.byLevel.length > 0) {
    children.push(
      makeHeading2("Capaian per Level Jabatan"),
      makeStyledTable(
        ["Level Jabatan", "N", "% Puas", "Rata-rata CSI"],
        model.section4.byLevel.map((g) => [
          g.name,
          String(g.n),
          formatPctId(g.satisfiedPct),
          formatPctId(g.avgCsiPct),
        ]),
        [1, 2, 3]
      )
    );
  }

  if (model.section4.byUnit.length > 0) {
    children.push(
      makeHeading2("Capaian per Unit Kerja"),
      makeStyledTable(
        ["Unit Kerja", "N", "% Puas", "Rata-rata CSI"],
        model.section4.byUnit.map((g) => [
          g.name,
          String(g.n),
          formatPctId(g.satisfiedPct),
          formatPctId(g.avgCsiPct),
        ]),
        [1, 2, 3]
      )
    );
  }

  // ==================== 5. TEMUAN FGD PER TEMA ====================
  children.push(makeHeading1(`5. TEMUAN FGD PER TEMA [${model.meta.sectionBadges[5]}]`));
  if (model.section5.cards.length === 0) {
    children.push(makeBody(BELUM_TERSEDIA));
  } else {
    for (const c of model.section5.cards) {
      children.push(
        makeHeading2(`${c.id}. ${c.themeName}`),
        makeStyledTable(
          ["Aspek Tema", "Rincian"],
          [
            ["Dimensi & Butir Survei", `${c.dimension} (${c.linkedSurveyItems})`],
            ["Frekuensi Sesi & Status", `Muncul di ${c.sessionsAppeared} dari ${c.totalSessions} sesi | ${c.triangulationStatus}`],
            ["[Fakta] Situasi", c.situation],
            ["Dampak", c.impact],
            ["Akar Masalah", c.rootCause],
            ["[Rekomendasi] Usulan", c.proposal],
            ["Kutipan Disetujui", `"${c.approvedQuote}"`],
          ]
        )
      );
    }
  }

  // ==================== 6. TRIANGULASI ====================
  children.push(
    makeHeading1(`6. TRIANGULASI: PENYANDINGAN HASIL SURVEI DAN TEMUAN FGD [${model.meta.sectionBadges[6]}]`),
    makeStyledTable(
      ["Tema FGD", "Dimensi", "Capaian Survei", "Status Triangulasi", "Catatan Penyandingan"],
      model.section6.rows.map((r) => [
        r.themeName,
        r.dimension,
        r.dimensionSatisfiedPct !== null ? formatPctId(r.dimensionSatisfiedPct, r.dimensionN) : BELUM_TERSEDIA,
        r.status,
        r.notes,
      ]),
      [2]
    )
  );

  // ==================== 7. PRIORITAS ====================
  children.push(
    makeHeading1(`7. PRIORITAS INTERVENSI (MATRIKS 5 KRITERIA) [${model.meta.sectionBadges[7]}]`),
    makeBody(
      `Bobot kriteria: Dampak (${model.section7.weights.impact * 100}%), Urgensi (${model.section7.weights.urgency * 100}%), Biaya (${model.section7.weights.cost * 100}%), Risiko (${model.section7.weights.risk * 100}%), Kelayakan (${model.section7.weights.feasibility * 100}%). Maksimal 5 item berlabel "Prioritas".`,
      { badge: "Fakta" }
    ),
    makeStyledTable(
      ["#", "Topik / Masalah", "Dampak", "Urgensi", "Biaya", "Risiko", "Layak", "Total", "Label"],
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
      [0, 2, 3, 4, 5, 6, 7]
    )
  );

  // ==================== 8. KARTU INTERVENSI ====================
  children.push(makeHeading1(`8. KARTU INTERVENSI [${model.meta.sectionBadges[8]}]`));
  if (model.section8.cards.length === 0) {
    children.push(makeBody(BELUM_TERSEDIA));
  } else {
    for (const ic of model.section8.cards) {
      children.push(
        makeHeading2(`${ic.code}: ${ic.problemStatement}`),
        makeStyledTable(
          ["Atribut Intervensi", "Rincian"],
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
          ]
        )
      );
    }
  }

  // ==================== 9. RENCANA AKSI DUA JALUR ====================
  children.push(
    makeHeading1(`9. RENCANA AKSI DUA JALUR [${model.meta.sectionBadges[9]}]`),
    makeHeading2("Jalur 1: Sebelum Putaran 2"),
    makeStyledTable(
      ["Program", "Gol.", "PIC", "Mulai", "Selesai", "Kuartal Fiskal", "Terukur P2?", "Indikator"],
      model.section9.track1PreP2.length > 0
        ? model.section9.track1PreP2.map((a) => [
            a.program,
            a.golongan,
            a.pic,
            a.startDate,
            a.endDate,
            a.fiscalQuarter,
            a.measurableInRound2,
            a.indicator,
          ])
        : [[BELUM_TERSEDIA, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN, BELUM_DITETAPKAN]]
    ),
    makeHeading2("Jalur 2: RAPB / Renstra (Baseline Tahun Berikutnya)"),
    makeStyledTable(
      ["Program", "Gol.", "PIC", "Kuartal Fiskal", "Anggaran", "Keterangan Baseline"],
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
      [4]
    )
  );

  // ==================== 10. RISIKO, KETERBATASAN, KESIMPULAN, LAMPIRAN ====================
  children.push(
    makeHeading1(`10. RISIKO, KETERBATASAN, KESIMPULAN, DAN LAMPIRAN [${model.meta.sectionBadges[10]}]`),
    makeHeading2("Risiko & Keterbatasan Otomatis"),
    ...[...model.section10.limitations, ...model.section10.risks].map((l) =>
      makeBody(`• ${l}`, { badge: "Fakta" })
    ),
    makeHeading2("Kesimpulan"),
    ...model.section10.conclusions.map((c) => makeBody(c.text, { badge: c.badge })),
    makeHeading2("Lampiran A: Pemetaan Tema ke Butir Survei"),
    makeStyledTable(
      ["Tema FGD", "Dimensi CSI", "Butir Survei Terkait"],
      model.section10.appendices.themeToItemMapping.map((m) => [
        m.themeName,
        m.dimension,
        m.linkedItems,
      ])
    ),
    makeHeading2("Lampiran B: Daftar Sesi FGD (Kode Sesi)"),
    makeStyledTable(
      ["Kode Sesi", "Tanggal", "Status Sesi", "Transkrip", "Status Data"],
      model.section10.appendices.sessionList.map((s) => [
        s.code,
        s.date,
        s.status,
        s.hasTranscript ? "Tersedia" : BELUM_TERSEDIA,
        s.dataLabel,
      ])
    ),
    makeHeading2("Lampiran C: Glosarium & Riwayat Versi"),
    makeStyledTable(
      ["Istilah / Versi", "Definisi / Catatan"],
      [
        ...model.section10.appendices.glossary.map((g) => [g.term, g.definition]),
        ...model.section10.appendices.versionHistory.map((v) => [
          `${v.version} (${v.date} - ${v.status})`,
          v.note,
        ]),
      ]
    )
  );

  const doc = new Document({
    features: { updateFields: true },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 }, // 2 cm
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `Yayasan Dar el-Iman - KPI SDM-CUS-002${
                      model.meta.watermarkText ? `  |  ${model.meta.watermarkText}` : ""
                    }`,
                    font: "Arial",
                    size: 16,
                    color: model.meta.watermarkText ? RED_HEX : MUTED_HEX,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                children: [
                  new TextRun({
                    text: `${model.meta.version} | Snapshot ${model.meta.snapshotDate} | ${model.meta.status} | Hash: ${model.meta.shortHash8}   —   Halaman `,
                    font: "Arial",
                    size: 16,
                    color: MUTED_HEX,
                  }),
                  new TextRun({ children: [PageNumber.CURRENT], font: "Arial", size: 16, color: MUTED_HEX }),
                  new TextRun({ text: " dari ", font: "Arial", size: 16, color: MUTED_HEX }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: "Arial", size: 16, color: MUTED_HEX }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
