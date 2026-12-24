import ExcelJS from "exceljs";
import { ReportModel } from "../report-model";

function styleMinimalHeader(ws: ExcelJS.Worksheet) {
  const row = ws.getRow(1);
  row.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF1A1A1A" } };
  row.alignment = { vertical: "middle", wrapText: true };
  row.height = 22;
  row.eachCell((cell) => {
    cell.border = {
      top: { style: "thin", color: { argb: "FF1A1A1A" } },
      bottom: { style: "thin", color: { argb: "FF1A1A1A" } },
    };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  if (ws.columnCount > 0) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: ws.columnCount },
    };
  }
}

export async function renderXlsxReport(model: ReportModel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = model.meta.author;
  wb.created = new Date();
  const f = model.fgdReport;

  // Sheet 1: Tema FGD (lampiran pemetaan & detail tema)
  const wsTema = wb.addWorksheet("Tema FGD");
  wsTema.columns = [
    { header: "Tema", key: "tema", width: 28 },
    { header: "Aspek", key: "aspek", width: 24 },
    { header: "Butir Survei", key: "butir", width: 16 },
    { header: "Status Pemetaan", key: "status_pemetaan", width: 18 },
    { header: "Cakupan Sesi", key: "cakupan", width: 24 },
    { header: "Total Kartu", key: "kartu", width: 14 },
    { header: "Keyakinan", key: "keyakinan", width: 14 },
  ];
  const allThemeDetails = [
    ...f.section3ByAspect.aspects.flatMap((a) =>
      a.themes.map((t) => ({ aspek: a.aspectName, ...t }))
    ),
    ...f.section3ByAspect.otherTopics.map((t) => ({
      aspek: "Kelompok Bahasan Lainnya",
      ...t,
    })),
  ];
  for (const m of f.section8LimitationsAppendices.themeToItemMapping) {
    const det = allThemeDetails.find(
      (d) => d.themeName.toLowerCase() === m.themeName.toLowerCase()
    );
    wsTema.addRow({
      tema: m.themeName,
      aspek: m.aspek,
      butir: m.linkedItems,
      status_pemetaan: m.mappingStatus,
      cakupan: det?.presenceLabel || "belum tersedia",
      kartu: det?.totalCards ?? 0,
      keyakinan: det?.keyakinan || "belum tersedia",
    });
  }
  if (f.rankingV3) {
    wsTema.addRow({});
    wsTema.addRow({
      tema: `Ringkasan Gabungan V3 (${f.rankingV3.mode})`,
      aspek: f.rankingV3.methodology_note,
    });
    for (const x of f.rankingV3.items) {
      wsTema.addRow({
        tema: x.theme_category,
        aspek: x.csi_dimensions.join(", ") || "-",
        butir: `Hijau=${x.card_groups.strengths_green}, Kuning=${x.card_groups.problems_yellow}, Biru=${x.card_groups.improvements_blue}`,
        status_pemetaan: x.has_all_stickers
          ? x.total_stickers === 0
            ? "Stiker=0 (tercatat)"
            : `Stiker=${x.total_stickers}`
          : x.stickers_detail.some(
              (s) => s.sticker_record_status === "RECORDED_VALUE" || s.sticker_record_status === "RECORDED_ZERO"
            )
          ? `Stiker=sebagian (${x.total_stickers})`
          : "Stiker=belum diisi",
        cakupan: `Sesi=${x.session_count} | Level=${x.job_levels.join(",") || "-"}`,
        kartu: x.total_cards,
        keyakinan: x.has_critical_signal ? "KRITIS" : "NORMAL",
      });
    }
  }
  styleMinimalHeader(wsTema);

  // Sheet 2: Matriks Tema x Sesi
  const wsMatrix = wb.addWorksheet("Matriks Tema x Sesi");
  wsMatrix.columns = [
    { header: "Tema", key: "tema", width: 28 },
    ...f.section4CrossGroupMatrix.sessionCodes.map((code) => ({
      header: code,
      key: code,
      width: 22,
    })),
  ];
  for (const r of f.section4CrossGroupMatrix.rows) {
    const rowObj: Record<string, string> = { tema: r.themeName };
    for (const c of r.cells) {
      rowObj[c.sessionCode] = c.present ? `Ya (${c.stickerDisplay})` : "-";
    }
    wsMatrix.addRow(rowObj);
  }
  styleMinimalHeader(wsMatrix);

  // Sheet 3: Daftar Sesi
  const wsSesi = wb.addWorksheet("Daftar Sesi");
  wsSesi.columns = [
    { header: "Kode Sesi", key: "kode", width: 16 },
    { header: "Kelompok Level", key: "level", width: 32 },
    { header: "Jumlah Peserta", key: "peserta", width: 16 },
    { header: "Sumber Data", key: "sumber", width: 32 },
  ];
  for (const s of f.section8LimitationsAppendices.sessionList) {
    wsSesi.addRow({
      kode: s.code,
      level: s.level,
      peserta: s.participantCount,
      sumber: s.sourcesLabel,
    });
  }
  styleMinimalHeader(wsSesi);

  // Sheet 4: Catatan Data
  const wsMeta = wb.addWorksheet("Catatan Data");
  wsMeta.columns = [
    { header: "Kunci", key: "kunci", width: 32 },
    { header: "Nilai", key: "nilai", width: 64 },
  ];
  wsMeta.addRows([
    { kunci: "Judul Laporan", nilai: f.title },
    { kunci: "Status Dokumen", nilai: model.meta.status },
    {
      kunci: "Status Data",
      nilai: model.meta.dataOriginLabel || (model.meta.hasSimulationData ? "SIMULASI" : "NYATA"),
    },
    { kunci: "Tanggal Snapshot Survei", nilai: f.section2BasisMethod.snapshotDate },
    { kunci: "N Responden Survei", nilai: f.section2BasisMethod.nDisplay },
    { kunci: "Rujukan Angka Resmi Survei", nilai: f.section2BasisMethod.surveyRefSetting },
    { kunci: "Hash Integritas", nilai: model.meta.shortHash8 },
    { kunci: "Penyetuju", nilai: f.section8LimitationsAppendices.reviewTrail.approvers },
    { kunci: "Catatan Pemeriksa", nilai: f.section8LimitationsAppendices.reviewTrail.singleAdminNote || "-" },
  ]);
  styleMinimalHeader(wsMeta);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
