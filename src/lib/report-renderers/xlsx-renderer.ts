import ExcelJS from "exceljs";
import {
  BELUM_DITETAPKAN,
  BELUM_TERSEDIA,
  ReportModel,
} from "../report-model";

const NAVY_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1B365D" },
};

const RED_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFEF2F2" },
};

const RED_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF9B2C2C" } },
  bottom: { style: "thin", color: { argb: "FF9B2C2C" } },
  left: { style: "thin", color: { argb: "FF9B2C2C" } },
  right: { style: "thin", color: { argb: "FF9B2C2C" } },
};

function styleHeaderRow(ws: ExcelJS.Worksheet, rowNumber = 1) {
  const row = ws.getRow(rowNumber);
  row.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = NAVY_FILL;
  row.alignment = { vertical: "middle", wrapText: true };
  row.height = 24;
  ws.views = [{ state: "frozen", ySplit: rowNumber }];
  if (ws.columnCount > 0) {
    ws.autoFilter = {
      from: { row: rowNumber, column: 1 },
      to: { row: rowNumber, column: ws.columnCount },
    };
  }
}

function applyUnsetHighlight(ws: ExcelJS.Worksheet) {
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
    row.eachCell((cell) => {
      const valStr = String(cell.value ?? "");
      if (valStr.includes(BELUM_DITETAPKAN) || valStr.includes(BELUM_TERSEDIA)) {
        cell.fill = RED_FILL;
        cell.border = RED_BORDER;
        cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF9B2C2C" } };
      } else {
        cell.font = { name: "Arial", size: 10, color: { argb: "FF222A35" } };
      }
      cell.alignment = {
        ...cell.alignment,
        vertical: "top",
        wrapText: true,
      };
    });
  });
}

export async function renderXlsxReport(model: ReportModel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = model.meta.author;
  wb.created = new Date();

  // Buat seluruh sheet dalam urutan yang tepat
  const wsRingkasan = wb.addWorksheet("Ringkasan");
  const wsSurvei = wb.addWorksheet("Survei");
  const wsTema = wb.addWorksheet("Tema FGD");
  const wsTri = wb.addWorksheet("Triangulasi dan Prioritas");
  const wsAksi = wb.addWorksheet("Rencana Aksi");
  const wsParam = wb.addWorksheet("Parameter dan Definisi");
  const wsNotes = wb.addWorksheet("Catatan Data");

  // ==================== 6. PARAMETER DAN DEFINISI ====================
  wsParam.columns = [
    { header: "Parameter", key: "param", width: 34 },
    { header: "Nilai", key: "val", width: 42 },
    { header: "Keterangan", key: "note", width: 48 },
  ];
  wsParam.addRow({
    param: "Target KPI Kepuasan (%)",
    val: model.parameters.satisfactionThresholdPct / 100,
    note: "Target KPI SDM-CUS-002 (>= 80%)",
  });
  wsParam.getCell("B2").numFmt = "0.0%";

  wsParam.addRow({
    param: "Minimum Response Rate (%)",
    val:
      model.parameters.minResponseRatePct !== null
        ? model.parameters.minResponseRatePct / 100
        : BELUM_DITETAPKAN,
    note: "Batas validitas hasil; jika belum ditetapkan/terpenuhi berlabel INDIKATIF",
  });
  if (model.parameters.minResponseRatePct !== null) {
    wsParam.getCell("B3").numFmt = "0.0%";
  }

  wsParam.addRow({
    param: "N Minimum per Sel",
    val: model.parameters.minNPerCell,
    note: "Sel unit/level di bawah ambang disembunyikan",
  });
  wsParam.addRow({
    param: "Definisi Pegawai Puas",
    val: model.parameters.satisfactionDefinition,
    note: "Tanpa pembulatan",
  });
  wsParam.addRow({
    param: "Tahun Anggaran",
    val: model.parameters.fiscalYearDefinition,
    note: "Siklus Jul 2026–Jun 2027",
  });
  wsParam.addRow({
    param: "Tanggal Survei Putaran 2",
    val: model.parameters.round2Date,
    note: "Penentu kolom Terukur di Putaran 2",
  });
  wsParam.addRow({
    param: "Peninjau",
    val: model.parameters.reviewer,
    note: "Tetap",
  });
  wsParam.addRow({
    param: "Persetujuan Definisi",
    val: model.parameters.definitionApproval,
    note: "Nama & tanggal persetujuan",
  });
  wsParam.addRow({
    param: "Persetujuan Pemetaan Tema",
    val: model.parameters.themeMappingApproval,
    note: "Nama & tanggal persetujuan",
  });
  styleHeaderRow(wsParam);
  applyUnsetHighlight(wsParam);

  // ==================== 2. SURVEI ====================
  wsSurvei.columns = [
    { header: "Kategori / Dimensi / Unit", key: "name", width: 34 },
    { header: "N", key: "n", width: 12 },
    { header: "% Puas", key: "sat", width: 14 },
    { header: "Rata-rata Skor (1-5)", key: "avg5", width: 18 },
    { header: "Selisih ke Target (poin)", key: "gap", width: 22 },
    { header: "Tipe", key: "type", width: 18 },
  ];

  // Row 2: % Puas Resmi
  wsSurvei.addRow({
    name: "% Puas Resmi (CSI >= 80%)",
    n: model.section4.officialN ?? 0,
    sat:
      model.section4.officialSatisfiedPct !== null
        ? model.section4.officialSatisfiedPct / 100
        : BELUM_TERSEDIA,
    avg5: "-",
    gap:
      model.section4.officialSatisfiedPct !== null
        ? {
            formula: `ROUND((C2-'Parameter dan Definisi'!B2)*100,1)`,
            result: Number(
              (
                model.section4.officialSatisfiedPct -
                model.parameters.satisfactionThresholdPct
              ).toFixed(1)
            ),
          }
        : BELUM_TERSEDIA,
    type: "Ringkasan Resmi",
  });
  if (model.section4.officialSatisfiedPct !== null) {
    wsSurvei.getCell("C2").numFmt = "0.0%";
    wsSurvei.getCell("E2").numFmt = "0.0";
  }

  // Row 3: Batas Bawah
  wsSurvei.addRow({
    name: "Batas Bawah (Terhadap Pegawai Aktif)",
    n: model.section4.lowerBoundN ?? 0,
    sat:
      model.section4.lowerBoundPct !== null
        ? model.section4.lowerBoundPct / 100
        : BELUM_TERSEDIA,
    avg5: "-",
    gap:
      model.section4.lowerBoundPct !== null
        ? {
            formula: `ROUND((C3-'Parameter dan Definisi'!B2)*100,1)`,
            result: Number(
              (
                model.section4.lowerBoundPct -
                model.parameters.satisfactionThresholdPct
              ).toFixed(1)
            ),
          }
        : BELUM_TERSEDIA,
    type: "Batas Bawah",
  });
  if (model.section4.lowerBoundPct !== null) {
    wsSurvei.getCell("C3").numFmt = "0.0%";
    wsSurvei.getCell("E3").numFmt = "0.0";
  }

  for (const d of model.section4.dimensions) {
    const r = wsSurvei.addRow({
      name: d.dimension,
      n: d.n,
      sat: d.suppressed
        ? "Disembunyikan (N<5)"
        : d.satisfiedPct !== null
        ? d.satisfiedPct / 100
        : BELUM_TERSEDIA,
      avg5: d.suppressed ? "-" : d.avgScoreScale5 ?? BELUM_TERSEDIA,
      gap:
        !d.suppressed && d.satisfiedPct !== null
          ? {
              formula: `ROUND((C${wsSurvei.rowCount + 1}-'Parameter dan Definisi'!B2)*100,1)`,
              result: d.gapToTargetPts ?? 0,
            }
          : "-",
      type: "Dimensi",
    });
    if (!d.suppressed && d.satisfiedPct !== null) {
      r.getCell(3).numFmt = "0.0%";
      r.getCell(4).numFmt = "0.00";
      r.getCell(5).numFmt = "0.0";
    }
  }

  for (const g of model.section4.byLevel) {
    const r = wsSurvei.addRow({
      name: g.name,
      n: g.n,
      sat: g.satisfiedPct !== null ? g.satisfiedPct / 100 : BELUM_TERSEDIA,
      avg5: g.avgCsiPct !== null ? Number(((g.avgCsiPct / 100) * 5).toFixed(2)) : "-",
      gap:
        g.satisfiedPct !== null
          ? {
              formula: `ROUND((C${wsSurvei.rowCount + 1}-'Parameter dan Definisi'!B2)*100,1)`,
              result: Number((g.satisfiedPct - model.parameters.satisfactionThresholdPct).toFixed(1)),
            }
          : "-",
      type: "Level Jabatan",
    });
    if (g.satisfiedPct !== null) {
      r.getCell(3).numFmt = "0.0%";
      r.getCell(5).numFmt = "0.0";
    }
  }

  for (const g of model.section4.byUnit) {
    const r = wsSurvei.addRow({
      name: g.name,
      n: g.n,
      sat: g.satisfiedPct !== null ? g.satisfiedPct / 100 : BELUM_TERSEDIA,
      avg5: g.avgCsiPct !== null ? Number(((g.avgCsiPct / 100) * 5).toFixed(2)) : "-",
      gap:
        g.satisfiedPct !== null
          ? {
              formula: `ROUND((C${wsSurvei.rowCount + 1}-'Parameter dan Definisi'!B2)*100,1)`,
              result: Number((g.satisfiedPct - model.parameters.satisfactionThresholdPct).toFixed(1)),
            }
          : "-",
      type: "Unit Kerja",
    });
    if (g.satisfiedPct !== null) {
      r.getCell(3).numFmt = "0.0%";
      r.getCell(5).numFmt = "0.0";
    }
  }
  styleHeaderRow(wsSurvei);
  applyUnsetHighlight(wsSurvei);

  // ==================== 1. RINGKASAN (memakai rumus merujuk ke Survei) ====================
  wsRingkasan.columns = [
    { header: "Metrik / Informasi Utama", key: "metric", width: 38 },
    { header: "Nilai", key: "value", width: 24 },
    { header: "N", key: "n", width: 12 },
    { header: "Status / Catatan", key: "note", width: 48 },
  ];
  wsRingkasan.addRow({
    metric: "Kode KPI & Siklus",
    value: `${model.meta.kpiCode} (${model.meta.cycle})`,
    n: "-",
    note: `Versi ${model.meta.version} | Status: ${model.meta.status}`,
  });
  wsRingkasan.addRow({
    metric: "Status Watermark / Simulasi",
    value: model.meta.watermarkText || "NYATA",
    n: "-",
    note: `${model.meta.missingRequiredCount} dari ${model.meta.totalRequiredCount} kolom wajib belum terisi`,
  });
  wsRingkasan.addRow({
    metric: "% Puas Resmi (CSI >= 80%)",
    value:
      model.section4.officialSatisfiedPct !== null
        ? { formula: "Survei!C2", result: model.section4.officialSatisfiedPct / 100 }
        : BELUM_TERSEDIA,
    n: { formula: "Survei!B2", result: model.section4.officialN ?? 0 },
    note: model.section1.isIndicative ? "INDIKATIF" : "SURVEI NYATA",
  });
  if (model.section4.officialSatisfiedPct !== null) {
    wsRingkasan.getCell("B4").numFmt = "0.0%";
  }
  wsRingkasan.addRow({
    metric: "Batas Bawah (Terhadap Pegawai Aktif)",
    value:
      model.section4.lowerBoundPct !== null
        ? { formula: "Survei!C3", result: model.section4.lowerBoundPct / 100 }
        : BELUM_TERSEDIA,
    n: { formula: "Survei!B3", result: model.section4.lowerBoundN ?? 0 },
    note: "Non-responden dihitung belum puas",
  });
  if (model.section4.lowerBoundPct !== null) {
    wsRingkasan.getCell("B5").numFmt = "0.0%";
  }
  wsRingkasan.addRow({
    metric: "Jarak ke Target 80% (poin)",
    value:
      model.section4.officialSatisfiedPct !== null
        ? {
            formula: "Survei!E2",
            result: Number(
              (
                model.section4.officialSatisfiedPct -
                model.parameters.satisfactionThresholdPct
              ).toFixed(1)
            ),
          }
        : BELUM_TERSEDIA,
    n: { formula: "Survei!B2", result: model.section4.officialN ?? 0 },
    note: "Selisih terhadap target KPI",
  });
  if (model.section4.officialSatisfiedPct !== null) {
    wsRingkasan.getCell("B6").numFmt = "0.0";
  }
  styleHeaderRow(wsRingkasan);
  applyUnsetHighlight(wsRingkasan);

  // ==================== 3. TEMA FGD ====================
  wsTema.columns = [
    { header: "No", key: "id", width: 8 },
    { header: "Nama Tema", key: "name", width: 24 },
    { header: "Dimensi & Butir", key: "dim", width: 26 },
    { header: "Sesi Muncul", key: "sess", width: 16 },
    { header: "Status Triangulasi", key: "tri", width: 20 },
    { header: "Situasi", key: "sit", width: 32 },
    { header: "Dampak", key: "imp", width: 28 },
    { header: "Akar Masalah", key: "root", width: 28 },
    { header: "Usulan", key: "prop", width: 28 },
    { header: "Kutipan Disetujui", key: "quote", width: 34 },
  ];
  for (const c of model.section5.cards) {
    wsTema.addRow({
      id: c.id,
      name: c.themeName,
      dim: `${c.dimension} (${c.linkedSurveyItems})`,
      sess: `${c.sessionsAppeared} / ${c.totalSessions}`,
      tri: c.triangulationStatus,
      sit: c.situation,
      imp: c.impact,
      root: c.rootCause,
      prop: c.proposal,
      quote: c.approvedQuote,
    });
  }
  styleHeaderRow(wsTema);
  applyUnsetHighlight(wsTema);

  // ==================== 4. TRIANGULASI DAN PRIORITAS ====================
  wsTri.columns = [
    { header: "Peringkat", key: "rank", width: 10 },
    { header: "Topik / Masalah", key: "topic", width: 32 },
    { header: "Dampak (25%)", key: "imp", width: 13 },
    { header: "Urgensi (25%)", key: "urg", width: 13 },
    { header: "Biaya (15%)", key: "cost", width: 12 },
    { header: "Risiko (15%)", key: "risk", width: 12 },
    { header: "Kelayakan (20%)", key: "feas", width: 15 },
    { header: "Total Tertimbang", key: "total", width: 16 },
    { header: "Label", key: "label", width: 14 },
  ];
  model.section7.rows.forEach((r, idx) => {
    const rowNum = idx + 2;
    const added = wsTri.addRow({
      rank: r.rank,
      topic: r.topic,
      imp: r.impact,
      urg: r.urgency,
      cost: r.cost,
      risk: r.risk,
      feas: r.feasibility,
      total: {
        formula: `ROUND(C${rowNum}*0.25+D${rowNum}*0.25+E${rowNum}*0.15+F${rowNum}*0.15+G${rowNum}*0.2,2)`,
        result: r.weightedTotal,
      },
      label: r.label,
    });
    added.getCell(8).numFmt = "0.00";
  });
  styleHeaderRow(wsTri);
  applyUnsetHighlight(wsTri);

  // ==================== 5. RENCANA AKSI ====================
  wsAksi.columns = [
    { header: "Jalur", key: "track", width: 22 },
    { header: "Program", key: "program", width: 34 },
    { header: "Golongan", key: "gol", width: 16 },
    { header: "PIC", key: "pic", width: 24 },
    { header: "Mulai", key: "start", width: 18 },
    { header: "Selesai", key: "end", width: 18 },
    { header: "Kuartal Fiskal", key: "q", width: 24 },
    { header: "Terukur di Putaran 2?", key: "m2", width: 22 },
    { header: "Anggaran", key: "budget", width: 18 },
    { header: "Indikator", key: "ind", width: 30 },
  ];
  for (const a of [...model.section9.track1PreP2, ...model.section9.track2RapbRenstra]) {
    wsAksi.addRow({
      track: a.track === "PRA_P2" ? "Sebelum Putaran 2" : "RAPB / Renstra",
      program: a.program,
      gol: a.golongan,
      pic: a.pic,
      start: a.startDate,
      end: a.endDate,
      q: a.fiscalQuarter,
      m2: a.measurableInRound2,
      budget: a.budgetDisplay,
      ind: a.indicator,
    });
  }
  styleHeaderRow(wsAksi);
  applyUnsetHighlight(wsAksi);

  // ==================== 7. CATATAN DATA ====================
  wsNotes.columns = [
    { header: "Aspek", key: "aspect", width: 32 },
    { header: "Detail / Sumber / Asumsi", key: "detail", width: 68 },
  ];
  const dataNotes: Array<[string, string]> = [
    ["Sumber Data Survei", "survey_aggregate_results, survey_import_metadata, employees"],
    ["Tanggal Snapshot", model.meta.snapshotDate],
    ["Hash Model (8 karakter)", model.meta.shortHash8],
    ["Populasi Pegawai Aktif", String(model.section3.populationN ?? BELUM_TERSEDIA)],
    ["Total Responden Survei", String(model.section3.totalRespondentsN)],
    ["Responden 25 Butir Lengkap", String(model.section3.complete25N ?? BELUM_TERSEDIA)],
    ["Data Hilang (Tanpa Data Butir)", String(model.section3.missingItemCount ?? BELUM_TERSEDIA)],
    ["Tepat di Ambang 80,0", String(model.section4.exactThresholdCount ?? BELUM_TERSEDIA)],
    ["Status Data FGD", model.meta.hasSimulationData ? "FGD SIMULASI (Watermark aktif)" : "FGD NYATA"],
    ["Asumsi & Keterbatasan", model.section10.limitations.join(" | ") || "Tidak ada catatan tambahan"],
  ];
  for (const [aspect, detail] of dataNotes) {
    wsNotes.addRow({ aspect, detail });
  }
  styleHeaderRow(wsNotes);
  applyUnsetHighlight(wsNotes);

  // Reorder sheets to match exact spec order:
  // Ringkasan, Survei, Tema FGD, Triangulasi dan Prioritas, Rencana Aksi, Parameter dan Definisi, Catatan Data
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
