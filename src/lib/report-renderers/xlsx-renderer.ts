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
  const d2List = f.d2Sessions ?? [];
  if (d2List.length === 0) {
    wsMeta.addRow({ kunci: "Panel D2 & Voting", nilai: "Prioritas peserta belum tercatat" });
  }
  styleMinimalHeader(wsMeta);

  // Sheet 5: Panel D2 & Voting (ditambahkan saat data D2 tersedia agar kompatibel mundur dengan ekspor lama)
  if (d2List.length > 0) {
    const wsD2 = wb.addWorksheet("Panel D2 & Voting");
    wsD2.columns = [
      { header: "Sesi", key: "sesi", width: 20 },
      { header: "Versi", key: "versi", width: 10 },
      { header: "Status Data", key: "status_data", width: 16 },
      { header: "Status Urutan", key: "order_status", width: 16 },
      { header: "Tema ID", key: "tema_id", width: 10 },
      { header: "Nama Tema", key: "tema_nama", width: 28 },
      { header: "Stiker", key: "stiker", width: 10 },
      { header: "Jalur Kritis", key: "kritis", width: 12 },
      { header: "Top 3 Urutan", key: "top3", width: 32 },
      { header: "Putaran Ulang", key: "runoffs", width: 34 },
      { header: "Status Pilihan Akhir", key: "final_status", width: 18 },
      { header: "Suara Pilihan Akhir", key: "final_votes", width: 30 },
      { header: "Pemenang Akhir", key: "final_leaders", width: 28 },
      { header: "Alasan Pilihan Akhir", key: "alasan", width: 34 },
    ];
    for (const d2 of d2List) {
      const nameOf = (tid: string) =>
        d2.themeNames?.[tid] ? `${d2.themeNames[tid]} (${tid})` : tid;
      const badge = d2.simulation
        ? d2.ratificationStatus === "RATIFIED"
          ? "SIMULASI"
          : "SIMULASI • DRAF"
        : d2.ratificationStatus === "RATIFIED"
        ? "DISAHKAN"
        : "DRAF";
      const runoffsText = (d2.runoffTrace ?? [])
        .map((rt) => `P${rt.roundIndex + 1}: ${Object.entries(rt.votes).map(([k, v]) => `${nameOf(k)}=${v}`).join(", ")}`)
        .join(" | ");
      const fvText = d2.finalVotes
        ? Object.entries(d2.finalVotes).map(([k, v]) => `${nameOf(k)}=${v}`).join(", ")
        : "";
      const top3Text = d2.top3.map((tid, i) => `${i + 1}.${nameOf(tid)}`).join(" -> ");
      const leadersText = d2.finalLeaders.map((tid) => nameOf(tid)).join(" & ");
      const recordedVals = Object.values(d2.stickers).filter((v): v is number => typeof v === "number");
      const recordedSum = recordedVals.reduce((a, b) => a + b, 0);
      const unrecordedCount = Object.values(d2.stickers).filter((v) => v === null || v === undefined).length;
      const rekapText =
        unrecordedCount > 0
          ? `${recordedSum}/${d2.expectedTotalStickers} tercatat (${Math.max(0, d2.expectedTotalStickers - recordedSum)} belum tercatat; ${unrecordedCount} tema kosong)`
          : `${d2.actualTotalStickers ?? recordedSum}/${d2.expectedTotalStickers}`;
      const entries = Object.entries(d2.stickers);
      if (entries.length === 0) {
        wsD2.addRow({
          sesi: d2.sessionLabel || `Sesi #${d2.sessionId ?? "-"}`,
          versi: `v${d2.panelVersion ?? 1}`,
          status_data: badge,
          order_status: `${d2.orderStatus} (${rekapText})`,
          tema_id: "-",
          tema_nama: "Prioritas peserta belum tercatat",
          stiker: null,
          kritis: "-",
          top3: top3Text,
          runoffs: runoffsText,
          final_status: d2.finalStatus,
          final_votes: fvText,
          final_leaders: leadersText,
          alasan: d2.finalStatus !== "BELUM_ADA" ? d2.alasanPilihanAkhir || "" : "",
        });
      } else {
        for (const [tid, val] of entries) {
          wsD2.addRow({
            sesi: d2.sessionLabel || `Sesi #${d2.sessionId ?? "-"}`,
            versi: `v${d2.panelVersion ?? 1}`,
            status_data: badge,
            order_status: `${d2.orderStatus} (${rekapText})`,
            tema_id: tid,
            tema_nama: d2.themeNames?.[tid] || tid,
            stiker: val === null || val === undefined ? null : val,
            kritis: d2.criticalIds.includes(tid) ? "Ya" : "Tidak",
            top3: top3Text,
            runoffs: runoffsText,
            final_status: d2.finalStatus,
            final_votes: fvText,
            final_leaders: leadersText,
            alasan: d2.finalStatus !== "BELUM_ADA" ? d2.alasanPilihanAkhir || "" : "",
          });
        }
      }
    }
    styleMinimalHeader(wsD2);
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
