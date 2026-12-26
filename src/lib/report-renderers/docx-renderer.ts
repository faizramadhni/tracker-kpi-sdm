import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { ReportModel, FgdReportThemeDetail } from "../report-model";
import { GeneratedReportCharts } from "../report-charts";

const NAVY_HEX = "1B365D";
const TEXT_HEX = "1A1A1A";
const GRAY_HEX = "555555";
const RULE_HEX = "CCCCCC";

const HORIZONTAL_ONLY_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: RULE_HEX },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE_HEX },
  left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: RULE_HEX },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
};

function makeHeading1(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    keepNext: true,
    spacing: { before: 240, after: 120, line: 276 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: NAVY_HEX } },
    children: [
      new TextRun({ text, bold: true, font: "Arial", size: 28, color: NAVY_HEX }),
    ],
  });
}

function makeHeading2(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    keepNext: true,
    spacing: { before: 180, after: 80, line: 276 },
    children: [
      new TextRun({ text, bold: true, font: "Arial", size: 24, color: NAVY_HEX }),
    ],
  });
}

function makePara(text: string, opts?: { italic?: boolean; muted?: boolean; bold?: boolean }): Paragraph {
  const isMissing = text.trim().toLowerCase() === "belum tersedia";
  return new Paragraph({
    spacing: { after: 120, line: 276 }, // 6pt after, 1.15 line height
    children: [
      new TextRun({
        text,
        font: "Arial",
        size: 22, // 11pt
        bold: opts?.bold,
        italics: opts?.italic || isMissing,
        color: opts?.muted || isMissing ? GRAY_HEX : TEXT_HEX,
      }),
    ],
  });
}

function makeLabeledPara(label: string, value: string): Paragraph {
  const isMissing = !value || value.trim().toLowerCase() === "belum tersedia";
  return new Paragraph({
    spacing: { after: 100, line: 276 },
    children: [
      new TextRun({ text: `${label}: `, font: "Arial", size: 22, bold: true, color: TEXT_HEX }),
      new TextRun({
        text: isMissing ? "belum tersedia" : value,
        font: "Arial",
        size: 22,
        italics: isMissing,
        color: isMissing ? GRAY_HEX : TEXT_HEX,
      }),
    ],
  });
}

function makeMinimalTable(
  headers: string[],
  rows: string[][],
  rightAlignCols: number[] = []
): Paragraph | Table {
  if (rows.length === 0) return makePara("belum tersedia", { italic: true, muted: true });

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map(
      (h, idx) =>
        new TableCell({
          borders: {
            top: { style: BorderStyle.SINGLE, size: 6, color: TEXT_HEX },
            bottom: { style: BorderStyle.SINGLE, size: 6, color: TEXT_HEX },
            left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
            right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
          },
          children: [
            new Paragraph({
              alignment: rightAlignCols.includes(idx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
              spacing: { before: 40, after: 40 },
              children: [
                new TextRun({ text: h, font: "Arial", size: 20, bold: true, color: TEXT_HEX }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (r) =>
      new TableRow({
        cantSplit: true,
        children: r.map((cell, idx) => {
          const isMissing = String(cell || "").trim().toLowerCase() === "belum tersedia";
          return new TableCell({
            children: [
              new Paragraph({
                alignment: rightAlignCols.includes(idx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                spacing: { before: 40, after: 40 },
                children: [
                  new TextRun({
                    text: String(cell ?? ""),
                    font: "Arial",
                    size: 20,
                    italics: isMissing,
                    color: isMissing ? GRAY_HEX : TEXT_HEX,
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
    borders: HORIZONTAL_ONLY_BORDERS,
    rows: [headerRow, ...dataRows],
  });
}

function isFilledDocx(val: string | null | undefined): boolean {
  if (!val) return false;
  const low = val.trim().toLowerCase();
  return (
    low !== "" &&
    low !== "belum tersedia" &&
    low !== "belum ditetapkan" &&
    low !== "tidak ada catatan perbedaan pendapat"
  );
}

function renderThemeBlocks(t: FgdReportThemeDetail, idx: number): Paragraph[] {
  const suffix = t.isRejected ? " [DITOLAK]" : t.isDraftUnapproved ? " (Draf)" : "";
  const metaParts = [t.presenceLabel];
  if (t.totalCards > 0) metaParts.push(`Kartu: ${t.totalCards}`);
  if (isFilledDocx(t.keyakinan)) metaParts.push(`Keyakinan: ${t.keyakinan}`);

  const out: Paragraph[] = [
    new Paragraph({
      keepNext: true,
      spacing: { before: 120, after: 60, line: 276 },
      children: [
        new TextRun({
          text: `${idx + 1}. ${t.themeName}${suffix}`,
          font: "Arial",
          size: 22,
          bold: true,
          color: NAVY_HEX,
        }),
      ],
    }),
    makePara(metaParts.join(" | "), { muted: true }),
  ];
  if (t.suggestedNearestAspect) {
    out.push(makeLabeledPara("Saran aspek terdekat", t.suggestedNearestAspect));
  }
  if (isFilledDocx(t.situasi)) out.push(makeLabeledPara("Situasi", t.situasi));
  if (isFilledDocx(t.dampak)) out.push(makeLabeledPara("Dampak", t.dampak));
  if (isFilledDocx(t.akarMasalah)) out.push(makeLabeledPara("Akar masalah", t.akarMasalah));
  if (isFilledDocx(t.perbedaanPendapat)) out.push(makeLabeledPara("Perbedaan pendapat", t.perbedaanPendapat));
  if (t.quotes.length > 0) {
    t.quotes.forEach((q, qi) => out.push(makePara(`Kutipan ${qi + 1}: "${q}"`, { italic: true })));
  }
  return out;
}

export async function renderDocxReport(
  model: ReportModel,
  _charts?: GeneratedReportCharts
): Promise<Buffer> {
  const f = model.fgdReport;
  const statusLabel = model.meta.hasSimulationData
    ? `SIMULASI | ${model.meta.status}`
    : model.meta.isTestBranch
    ? `UJI SINTETIS | ${model.meta.status}`
    : model.meta.approvalNote
    ? `${model.meta.status} (${model.meta.approvalNote})`
    : model.meta.status;

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      spacing: { after: 80, line: 276 },
      children: [
        new TextRun({ text: f.title, font: "Arial", size: 28, bold: true, color: NAVY_HEX }),
      ],
    }),
    makePara(
      `KPI: ${model.meta.kpiCode} | Siklus: ${model.meta.cycle} | Tanggal Snapshot: ${model.meta.snapshotDate} | Status: ${statusLabel}`,
      { muted: true }
    ),

    makeHeading1("1. Ringkasan"),
    makeLabeledPara(
      "Cakupan FGD",
      `${f.section1Summary.sessionCoverageText} (${f.section1Summary.totalParticipants} peserta)`
    ),
    makeHeading2("Temuan Utama"),
    ...(f.section1Summary.topFindings.length === 0
      ? [makePara("belum tersedia", { italic: true, muted: true })]
      : f.section1Summary.topFindings.map((tf, idx) =>
          makePara(
            `${idx + 1}. ${tf.themeName}${tf.isDraftUnapproved ? " [draf, belum disetujui]" : ""} (${tf.presenceLabel}; keyakinan: ${tf.confidence}) — ${tf.summaryText}`
          )
        )),
    makeHeading2("Keputusan yang Diminta"),
    ...(f.section1Summary.decisionsRequested.length === 0
      ? [makePara("belum ada keputusan diajukan", { italic: true, muted: true })]
      : [
          makeMinimalTable(
            ["Keputusan", "Opsi & Risiko", "Batas Waktu"],
            f.section1Summary.decisionsRequested.map((d) => [
              `${d.isi}${d.isDraftUnapproved ? " [draf, belum disetujui]" : ""}`,
              d.opsiDanRisiko,
              d.batasWaktu,
            ])
          ),
        ]),

    makeHeading1("2. Dasar dan Metode"),
    makeLabeledPara("Rujukan angka resmi survei", f.section2BasisMethod.surveyRefSetting),
    makeLabeledPara(
      "Sumber & Tanggal Snapshot",
      `${f.section2BasisMethod.surveySource} (${f.section2BasisMethod.snapshotDate}); N = ${f.section2BasisMethod.nDisplay}`
    ),
    makeLabeledPara(
      "Rumus & Definisi Puas",
      `${f.section2BasisMethod.csiFormula}; ${f.section2BasisMethod.satisfiedDef}`
    ),
    makeHeading2("Capaian Survei Putaran 1 per Aspek"),
    makeMinimalTable(
      ["Aspek", "N", "% Puas (>= 4,0)", "Rata-rata Skor"],
      f.section2BasisMethod.aspectRows.map((ar) => [
        ar.aspek,
        ar.nDisplay,
        ar.satisfiedPctDisplay,
        ar.avgScoreDisplay,
      ]),
      [1, 2, 3]
    ),
    makeLabeledPara("Metode FGD", f.section2BasisMethod.fgdMethodDesc),
    makeHeading2("Sumber Data per Sesi"),
    makeMinimalTable(
      ["Kode Sesi", "Kelompok Level", "Peserta", "Sumber Data"],
      f.section2BasisMethod.sessionDataSources.map((s) => [
        s.code,
        s.level,
        String(s.participantCount),
        s.sourcesLabel,
      ]),
      [2]
    ),

    makeHeading1("3. Hasil FGD per Aspek"),
    ...f.section3ByAspect.aspects.flatMap((asp) => [
      makeHeading2(
        `${asp.aspectName} (N=${asp.surveyNDisplay}, % Puas=${asp.surveySatisfiedPctDisplay}, Skor=${asp.surveyAvgScoreDisplay})`
      ),
      ...(asp.themes.length === 0
        ? [makePara("Belum ada tema terpetakan pada aspek ini.", { italic: true, muted: true })]
        : asp.themes.flatMap((t, idx) => renderThemeBlocks(t, idx))),
    ]),
    makeHeading2("Kelompok Bahasan Lainnya"),
    ...(f.section3ByAspect.otherTopics.length === 0
      ? [makePara("Tidak ada tema di luar enam aspek utama.", { muted: true })]
      : f.section3ByAspect.otherTopics.flatMap((t, idx) => renderThemeBlocks(t, idx))),

    ...(f.rejectedHistory && f.rejectedHistory.length > 0
      ? [
          makeHeading2("Riwayat Tema Ditolak (Tidak Masuk Prioritas Aktif)"),
          ...f.rejectedHistory.map((rh) =>
            makePara(`- ${rh.themeName} [${rh.status}] — Aspek: ${rh.aspek} (kutipan disaring)`, { muted: true })
          ),
        ]
      : []),

    ...(f.rankingV3
      ? [
          makeHeading2(`Ringkasan Gabungan V3 (${f.rankingV3.mode})`),
          makePara(f.rankingV3.methodology_note, { muted: true }),
          makeMinimalTable(
            ["Tema", "Kekuatan (H)", "Masalah (K)", "Usulan (B)", "Stiker", "Sesi", "Level"],
            f.rankingV3.items.map((x) => [
              x.theme_category,
              String(x.card_groups.strengths_green),
              String(x.card_groups.problems_yellow),
              String(x.card_groups.improvements_blue),
              x.has_all_stickers
                ? x.total_stickers === 0
                  ? "0 (tercatat)"
                  : String(x.total_stickers)
                : x.stickers_detail.some(
                    (s) => s.sticker_record_status === "RECORDED_VALUE" || s.sticker_record_status === "RECORDED_ZERO"
                  )
                ? `sebagian (${x.total_stickers})`
                : "belum diisi",
              String(x.session_count),
              x.job_levels.join(", ") || "-",
            ]),
            [1, 2, 3, 4, 5]
          ),
        ]
      : []),

    makeHeading1("4. Perbandingan Antar Kelompok"),
    makeMinimalTable(
      ["Tema", ...f.section4CrossGroupMatrix.sessionCodes],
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
    ),

    makeHeading1("5. Hubungan dengan Survei"),
    makeMinimalTable(
      ["Status", "Tema", "Aspek", "Bukti Pembanding"],
      [
        ...f.section5SurveyRelation.aligned.map((x) => ["Sejalan (DIDUKUNG_DATA)", x.themeName, x.aspek, x.bukti]),
        ...f.section5SurveyRelation.notAligned.map((x) => ["Tidak sejalan (BELUM_DIDUKUNG)", x.themeName, x.aspek, x.bukti]),
        ...f.section5SurveyRelation.untestable.map((x) => ["Belum dapat diuji (BELUM_DAPAT_DIUJI)", x.themeName, x.aspek, x.bukti]),
      ]
    ),

    makeHeading1("6. Proses dan Observasi Tim SDM"),
    ...(f.section6SdmObservations.available
      ? [
          makeMinimalTable(
            ["Kode Sesi", "Konsensus Tim", "Status Catatan"],
            f.section6SdmObservations.rows.map((r) => [r.sessionCode, r.consensusLevel, r.noteStatus])
          ),
        ]
      : [makePara("tidak tersedia", { italic: true, muted: true })]),

    makeHeading1("7. Saran Tindak Lanjut"),
    makeMinimalTable(
      ["Aspek", "Saran Tindak Lanjut", "Gol.", "Tipe", "Bidang Terlibat"],
      f.section7FollowUp.recommendations.map((r) => [
        r.aspek,
        `${r.isi}${r.isDraftUnapproved ? " [draf, belum disetujui]" : ""}`,
        r.golongan,
        r.tipe,
        r.bidangTerlibat,
      ])
    ),
    makeLabeledPara("Serah Terima", f.section7FollowUp.handoverNote),

    makeHeading1("8. Keterbatasan dan Lampiran"),
    makeHeading2("Keterbatasan"),
    ...f.section8LimitationsAppendices.limitations.map((l, idx) => makePara(`${idx + 1}. ${l}`)),
    makeHeading2("Lampiran A: Pemetaan Tema ke Butir Survei"),
    makeMinimalTable(
      ["Tema", "Aspek", "Butir Survei", "Status Pemetaan"],
      f.section8LimitationsAppendices.themeToItemMapping.map((m) => [
        m.themeName,
        m.aspek,
        m.linkedItems,
        m.mappingStatus,
      ])
    ),
    makeHeading2("Lampiran B: Jejak Tinjauan"),
    makeLabeledPara("Penyetuju", f.section8LimitationsAppendices.reviewTrail.approvers),
    makeLabeledPara("Tanggal Persetujuan Terakhir", f.section8LimitationsAppendices.reviewTrail.lastApprovedAt),
    makeLabeledPara(
      "Ringkasan Draf AI",
      `${f.section8LimitationsAppendices.reviewTrail.aiFieldsModified} diubah, ${f.section8LimitationsAppendices.reviewTrail.aiFieldsRejected} ditolak`
    ),
    makeHeading1("Panel D2 & Voting Peserta"),
    ...((f.d2Sessions ?? []).length === 0
      ? [makePara("Prioritas peserta belum tercatat")]
      : (f.d2Sessions ?? []).flatMap((d2) => {
          const nameOf = (tid: string) =>
            d2.themeNames?.[tid] ? `${d2.themeNames[tid]} (${tid})` : tid;
          const badge = d2.simulation
            ? d2.ratificationStatus === "RATIFIED"
              ? "SIMULASI"
              : "SIMULASI • DRAF"
            : d2.ratificationStatus === "RATIFIED"
            ? "DISAHKAN"
            : "DRAF";
          const recordedVals = Object.values(d2.stickers).filter((v): v is number => typeof v === "number");
          const recordedSum = recordedVals.reduce((a, b) => a + b, 0);
          const unrecordedCount = Object.values(d2.stickers).filter((v) => v === null || v === undefined).length;
          const stickerTotalText =
            unrecordedCount > 0
              ? `${recordedSum}/${d2.expectedTotalStickers} tercatat (${Math.max(0, d2.expectedTotalStickers - recordedSum)} belum tercatat; ${unrecordedCount} tema kosong)`
              : `${d2.actualTotalStickers ?? recordedSum}/${d2.expectedTotalStickers}`;
          const blocks: Array<Paragraph | Table> = [
            makeHeading2(`${d2.sessionLabel || `Sesi #${d2.sessionId ?? "-"}`} — v${d2.panelVersion ?? 1} [${badge}]`),
            makeLabeledPara("Status Urutan Stiker", `${d2.orderStatus} (Peserta: ${d2.participants}, Total: ${stickerTotalText})`),
            makeMinimalTable(
              ["Tema (ID)", "Stiker", "Jalur Kritis"],
              Object.entries(d2.stickers).map(([tid, val]) => [
                nameOf(tid),
                val === null || val === undefined ? "—" : String(val),
                d2.criticalIds.includes(tid) ? "Ya" : "Tidak",
              ])
            ),
          ];
          if (d2.runoffTrace && d2.runoffTrace.length > 0) {
            blocks.push(
              makeLabeledPara(
                "Putaran Pemilihan Ulang",
                d2.runoffTrace
                  .map((rt) => `Putaran ${rt.roundIndex + 1}: ` + Object.entries(rt.votes).map(([k, v]) => `${nameOf(k)}=${v}`).join(", "))
                  .join(" | ")
              )
            );
          }
          if (d2.top3.length > 0) {
            blocks.push(
              makeLabeledPara(
                "Urutan Pendalaman (17/10/8 menit)",
                d2.top3.map((tid, i) => `${i + 1}. ${nameOf(tid)}`).join(" → ")
              )
            );
          }
          if (d2.finalVotes) {
            blocks.push(
              makeLabeledPara(
                "Rekap Pilihan Akhir",
                `${Object.entries(d2.finalVotes).map(([k, v]) => `${nameOf(k)}: ${v}`).join(" | ")} (Status: ${d2.finalStatus})`
              )
            );
          }
          if (d2.finalLeaders.length > 0) {
            blocks.push(
              makeLabeledPara(
                d2.finalStatus === "SERI" ? "Pemenang Seri Pilihan Akhir" : "Pemenang Pilihan Akhir",
                d2.finalLeaders.map((tid) => nameOf(tid)).join(" & ")
              )
            );
          }
          if (d2.alasanPilihanAkhir && d2.finalStatus !== "BELUM_ADA") {
            blocks.push(makeLabeledPara("Alasan Pilihan Akhir", d2.alasanPilihanAkhir));
          }
          if (d2.keberatan) {
            blocks.push(makeLabeledPara("Keberatan / Pendapat Berbeda", d2.keberatan));
          }
          return blocks;
        })),
  ];

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 }, // 2.5 cm
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: `${f.title}   |   ${statusLabel}`, font: "Arial", size: 17, color: GRAY_HEX }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${model.meta.version} | ${model.meta.generatedDate} | ${model.meta.shortHash8}   —   Halaman `,
                    font: "Arial",
                    size: 17,
                    color: GRAY_HEX,
                  }),
                  new TextRun({ children: [PageNumber.CURRENT], font: "Arial", size: 17, color: GRAY_HEX }),
                  new TextRun({ text: " dari ", font: "Arial", size: 17, color: GRAY_HEX }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: "Arial", size: 17, color: GRAY_HEX }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const buf = await Packer.toBuffer(doc);
  return Buffer.from(buf);
}
