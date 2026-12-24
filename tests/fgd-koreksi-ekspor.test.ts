import test from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { buildReportModel } from "../src/lib/report-model";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";
import { NATIVE_TAXONOMY } from "../src/lib/fgd-native-taxonomy";
import {
  computeItemAggregatesFromRespondents,
  computeOfficialKpiSummary,
  findSimakQItemColumnIndices,
  parseSimakQItemRow,
} from "../src/lib/kpi-calculation";

function extractPdfAllText(buf: Buffer): string {
  const raw = buf.toString("latin1");
  const chunks: string[] = [raw];
  let pos = 0;
  while (true) {
    const startIdx = buf.indexOf("stream", pos);
    if (startIdx === -1) break;
    let dataStart = startIdx + 6;
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buf[dataStart] === 0x0a) dataStart += 1;
    const endIdx = buf.indexOf("endstream", dataStart);
    if (endIdx === -1) break;
    const slice = buf.subarray(dataStart, endIdx);
    try {
      chunks.push(inflateSync(slice).toString("latin1"));
    } catch {
      chunks.push(slice.toString("latin1"));
    }
    pos = endIdx + 9;
  }
  const combined = chunks.join("\n");
  // Build ToUnicode glyph->char map from beginbfchar blocks
  const glyphMap = new Map<string, string>();
  const bfBlocks = combined.match(/beginbfchar[\s\S]*?endbfchar/g) || [];
  for (const blk of bfBlocks) {
    const pairs = blk.matchAll(/<([0-9a-fA-F]{4})>\s*<([0-9a-fA-F]{4})>/g);
    for (const p of pairs) {
      glyphMap.set(p[1].toLowerCase(), String.fromCharCode(parseInt(p[2], 16)));
    }
  }
  const decodedLines: string[] = [];
  const tjMatches = combined.matchAll(/<([0-9a-fA-F]+)>\s*Tj/g);
  for (const m of tjMatches) {
    const hex = m[1].toLowerCase();
    let line = "";
    for (let i = 0; i + 4 <= hex.length; i += 4) {
      const code = hex.slice(i, i + 4);
      line += glyphMap.get(code) ?? "";
    }
    if (line) decodedLines.push(line);
  }
  return combined + "\n" + decodedLines.join("\n");
}

async function extractDocxAllXmlText(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const parts: string[] = [];
  for (const [name, file] of Object.entries(zip.files)) {
    if (!file.dir && name.endsWith(".xml")) {
      parts.push(await file.async("string"));
    }
  }
  return parts.join("\n");
}

async function extractXlsxAllText(buf: Buffer): Promise<{ allText: string; dataB4: string }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const chunks: string[] = [];
  wb.eachSheet((ws) => {
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        chunks.push(String(cell.value ?? ""));
      });
    });
  });
  const wsData = wb.getWorksheet("Catatan Data");
  const dataB4 = String(wsData?.getCell("B4").value ?? "");
  return { allText: chunks.join("\n"), dataB4 };
}

test("2A: Rejected quotes (including legacy quote_approved=1) & unapproved quotes never appear in any export", async () => {
  const fx = createEdgeCaseSimulationFixture();
  const baseSess = fx.sessions[0];
  const baseTheme = fx.themes[0];

  const snapshot = {
    ...fx,
    surveyRespondedCount: 320,
    gatesPassedAll: true,
    hasDistinctReviewer: true,
    reviewTrail: {
      approvers: ["Kabid SDM", "Pimpinan Yayasan"],
      lastApprovedAt: "2026-12-15",
      aiFieldsModified: 0,
      aiFieldsRejected: 2,
    },
    surveyMetadata: {
      ...fx.surveyMetadata!,
      source_label: "Ekspor Survei Uji Terisolasi (Data Uji Resmi)",
      total_respondents: 320,
      complete_25_count: 320,
      satisfied_official_count: 160,
      missing_item_count: 0,
      is_simulation: 0,
    },
    surveyAggregates: [
      {
        round: "P1",
        unit_id: null,
        job_level: null,
        dimension: "Keseluruhan",
        respondent_count: 320,
        avg_csi: 78.0,
        satisfied_pct: 50.0,
      },
    ],
    sessions: [
      {
        ...baseSess,
        id: 1,
        plan_code: "FGD-2",
        group_code: "G",
        group_name: "Level G",
        status: "SELESAI",
        participant_count: 8,
        is_simulation: 0,
      },
    ],
    themes: [
      {
        ...baseTheme,
        id: 1,
        session_id: 1,
        theme_category: "T_SETUJU_Q1",
        csi_dimension: "Benefit & Kompensasi",
        linked_survey_items: "Q20, Q21, Q22",
        theme_status: "DISETUJUI",
        mapping_status: "DISETUJUI",
        quote_approved: 1,
        anonymized_quote: "KUTIPAN_SAH_DISETUJUI",
        is_simulation: 0,
      },
      {
        ...baseTheme,
        id: 2,
        session_id: 1,
        theme_category: "T_DRAF_Q0",
        theme_status: "DRAF",
        mapping_status: "USULAN",
        quote_approved: 0,
        anonymized_quote: "KUTIPAN_DRAF_Q0_RAHASIA",
        is_simulation: 0,
      },
      {
        ...baseTheme,
        id: 3,
        session_id: 1,
        theme_category: "T_DITOLAK_LEGACY_Q1",
        theme_status: "DITOLAK",
        mapping_status: "DISETUJUI",
        quote_approved: 1,
        anonymized_quote: "KUTIPAN_DITOLAK_LEGACY_Q1_RAHASIA",
        is_simulation: 0,
      },
      {
        ...baseTheme,
        id: 4,
        session_id: 1,
        theme_category: "T_DITOLAK_Q0",
        theme_status: "DITOLAK",
        mapping_status: "USULAN",
        quote_approved: 0,
        anonymized_quote: "KUTIPAN_DITOLAK_Q0_RAHASIA",
        is_simulation: 0,
      },
      {
        ...baseTheme,
        id: 5,
        session_id: 1,
        theme_category: "T_MAPPING_DITOLAK_Q1",
        theme_status: "DISETUJUI",
        mapping_status: "DITOLAK",
        quote_approved: 1,
        anonymized_quote: "KUTIPAN_MAPPING_DITOLAK_Q1_RAHASIA",
        is_simulation: 0,
      },
    ],
    themeVotes: [
      {
        session_id: 1,
        theme_category: "T_SETUJU_Q1",
        cards_green: 1,
        cards_yellow: 3,
        cards_blue: 1,
        stickers: 9,
        tradeoff_votes: 0,
        sticker_record_status: "RECORDED_VALUE" as const,
      },
    ],
  };

  const workingModel = buildReportModel({
    ...snapshot,
    settings: { ...fx.settings, fgd_data_mode: "SIMULASI", report_status: "Draf" },
  });
  const officialModel = buildReportModel({
    ...snapshot,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
  });

  const forbidden = [
    "KUTIPAN_DRAF_Q0_RAHASIA",
    "KUTIPAN_DITOLAK_LEGACY_Q1_RAHASIA",
    "KUTIPAN_DITOLAK_Q0_RAHASIA",
    "KUTIPAN_MAPPING_DITOLAK_Q1_RAHASIA",
  ];

  for (const [label, model] of [
    ["working", workingModel],
    ["official", officialModel],
  ] as const) {
    const pdfText = extractPdfAllText(await renderPdfReport(model));
    const docxXml = await extractDocxAllXmlText(await renderDocxReport(model));
    const xlsxOut = await extractXlsxAllText(await renderXlsxReport(model));

    assert.ok(pdfText.includes("KUTIPAN_SAH_DISETUJUI"), `${label} PDF missing approved quote`);
    assert.ok(docxXml.includes("KUTIPAN_SAH_DISETUJUI"), `${label} DOCX missing approved quote`);
    if (label === "working") {
      assert.ok(docxXml.includes("[DITOLAK]"), "working DOCX should mark rejected theme as [DITOLAK], not (Draf)");
      assert.ok(
        !workingModel.fgdReport.section1Summary.topFindings.some((tf) => tf.themeName.includes("T_DITOLAK")),
        "Rejected themes must NOT appear in Temuan Utama (topFindings)"
      );
      assert.ok(
        !workingModel.fgdReport.rankingV3?.items.some((it) => it.theme_category.includes("T_DITOLAK")),
        "Rejected themes must NOT affect rankingV3 items or stickers"
      );
      assert.equal(workingModel.fgdReport.rejectedHistory?.length, 3);
    }

    for (const marker of forbidden) {
      assert.ok(!pdfText.includes(marker), `${label} PDF leaked ${marker}`);
      assert.ok(!docxXml.includes(marker), `${label} DOCX leaked ${marker}`);
      assert.ok(!xlsxOut.allText.includes(marker), `${label} XLSX leaked ${marker}`);
    }
  }
});

test("2B: Approval evidence blocks Final if empty, preserves SIMULASI Data!B4, and resolves FGD-2/Level G alias", async () => {
  const fx = createEdgeCaseSimulationFixture();
  const baseSess = fx.sessions[0];
  const baseTheme = fx.themes[0];

  const base = {
    ...fx,
    surveyRespondedCount: 320,
    gatesPassedAll: true,
    hasDistinctReviewer: true,
    plannedGroupNames: ["Level G Guru", "Level H Staf Pendukung"],
    surveyMetadata: {
      ...fx.surveyMetadata!,
      total_respondents: 320,
      complete_25_count: 320,
      satisfied_official_count: 160,
      missing_item_count: 0,
      is_simulation: 0,
    },
    surveyAggregates: [
      {
        round: "P1",
        unit_id: null,
        job_level: null,
        dimension: "Keseluruhan",
        respondent_count: 320,
        avg_csi: 78.0,
        satisfied_pct: 50.0,
      },
    ],
    sessions: [
      {
        ...baseSess,
        id: 1,
        plan_code: "FGD-2",
        group_code: "G",
        group_name: "Level G",
        status: "SELESAI",
        participant_count: 8,
        is_simulation: 0,
      },
    ],
    themes: [
      {
        ...baseTheme,
        id: 1,
        session_id: 1,
        theme_category: "Tema Sah",
        theme_status: "DISETUJUI",
        mapping_status: "DISETUJUI",
        quote_approved: 1,
        anonymized_quote: "Kutipan sah.",
        is_simulation: 0,
      },
    ],
  };

  // Without stored approval decision (null, empty, no date, or stale version), Final must be blocked!
  const unapprovedNull = buildReportModel({
    ...base,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    reviewTrail: null,
  });
  assert.equal(unapprovedNull.meta.status, "Draf");

  const unapprovedFinal = buildReportModel({
    ...base,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    reviewTrail: { approvers: [], lastApprovedAt: null, aiFieldsModified: 0, aiFieldsRejected: 0 },
  });
  assert.equal(unapprovedFinal.meta.status, "Draf");

  const unapprovedNoDate = buildReportModel({
    ...base,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    reviewTrail: { approvers: ["Kabid SDM"], lastApprovedAt: null, aiFieldsModified: 0, aiFieldsRejected: 0 },
  });
  assert.equal(unapprovedNoDate.meta.status, "Draf");

  const staleVersionFinal = buildReportModel({
    ...base,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    reviewTrail: {
      approvers: ["Kabid SDM", "Pimpinan Yayasan"],
      lastApprovedAt: "2026-12-15",
      aiFieldsModified: 0,
      aiFieldsRejected: 0,
      isStaleVersion: true,
    },
  });
  assert.equal(staleVersionFinal.meta.status, "Draf");

  const testBranchWithoutReviewTrail = buildReportModel({
    ...base,
    isTestBranch: true,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
  });
  assert.equal(testBranchWithoutReviewTrail.meta.status, "Draf");

  const testBranchWithSimulation = buildReportModel({
    ...base,
    isTestBranch: true,
    settings: { ...fx.settings, fgd_data_mode: "SIMULASI", report_status: "Final" },
    sessions: base.sessions.map((s) => ({ ...s, is_simulation: 1 })),
    reviewTrail: {
      approvers: ["Kabid SDM", "Pimpinan Yayasan"],
      lastApprovedAt: "2026-12-15",
      aiFieldsModified: 0,
      aiFieldsRejected: 0,
    },
  });
  assert.equal(testBranchWithSimulation.meta.status, "Draf");

  // With stored approval decision, Final succeeds and exposes approvers + date + Level G represented!
  const approvedFinal = buildReportModel({
    ...base,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    reviewTrail: {
      approvers: ["Kabid SDM", "Pimpinan Yayasan"],
      lastApprovedAt: "2026-12-15",
      aiFieldsModified: 0,
      aiFieldsRejected: 0,
    },
  });
  assert.equal(approvedFinal.meta.status, "Final");
  assert.equal(approvedFinal.fgdReport.section8LimitationsAppendices.reviewTrail.approvers, "Kabid SDM, Pimpinan Yayasan");
  assert.equal(approvedFinal.fgdReport.section8LimitationsAppendices.reviewTrail.lastApprovedAt, "2026-12-15");
  assert.ok(!approvedFinal.section3.unrepresentedLevels.includes("Level G Guru"), "Level G Guru falsely marked unrepresented");
  assert.ok(approvedFinal.section3.unrepresentedLevels.includes("Level H Staf Pendukung"), "Level H Staf Pendukung should remain unrepresented");

  // Simulation mode -> Data!B4 must say SIMULASI
  const simWorking = buildReportModel({
    ...base,
    settings: { ...fx.settings, fgd_data_mode: "SIMULASI", report_status: "Draf" },
  });
  const xlsxOut = await extractXlsxAllText(await renderXlsxReport(simWorking));
  assert.equal(xlsxOut.dataB4, "SIMULASI");
});

test("2C: Benefit & Kompensasi uses Q20-Q22 (and Tunjangan Q21), not Q18-Q20", () => {
  const fx = createEdgeCaseSimulationFixture();
  const benefitTheme = fx.themes.find((t) => t.csi_dimension === "Benefit & Kompensasi");
  assert.ok(benefitTheme);
  assert.ok(!String(benefitTheme.linked_survey_items).includes("Q18"), "Fixture still maps Benefit to Q18");
  assert.ok(!String(benefitTheme.linked_survey_items).includes("Q19"), "Fixture still maps Benefit to Q19");
  assert.ok(String(benefitTheme.linked_survey_items).includes("Q20"));

  const b02 = NATIVE_TAXONOMY.find((t) => t.canonicalTopicId === "B-02");
  assert.equal(b02?.surveyItems, "Q21");
  const b01 = NATIVE_TAXONOMY.find((t) => t.canonicalTopicId === "B-01");
  assert.equal(b01?.surveyItems, "Q20, Q22");
});

test("3: Dual survey scopes (445 CSI vs 320 Q1-Q25 complete) without equating denominators", () => {
  const headers = Array.from({ length: 25 }, (_, i) => `[Q${i + 1}] Butir ${i + 1}`);
  const indices = findSimakQItemColumnIndices(headers);

  const rows: Array<{ unit: string; csiPct: number; qItemMap: Record<string, number | null>; aspects: Record<string, number> }> = [];
  for (let i = 0; i < 160; i++) {
    const parsed = parseSimakQItemRow(Array(25).fill("4"), indices);
    rows.push({ unit: "Unit A", csiPct: 80, qItemMap: parsed.qItemMap, aspects: {} });
  }
  for (let i = 0; i < 160; i++) {
    const parsed = parseSimakQItemRow(Array(25).fill("3"), indices);
    rows.push({ unit: "Unit A", csiPct: 60, qItemMap: parsed.qItemMap, aspects: {} });
  }
  for (let i = 0; i < 75; i++) {
    const parsed = parseSimakQItemRow(Array(25).fill("-"), indices);
    rows.push({ unit: "Unit A", csiPct: 80, qItemMap: parsed.qItemMap, aspects: {} });
  }
  for (let i = 0; i < 50; i++) {
    const parsed = parseSimakQItemRow(Array(25).fill(""), indices);
    rows.push({ unit: "Unit A", csiPct: 60, qItemMap: parsed.qItemMap, aspects: {} });
  }

  const csiValidCount = rows.length; // 445
  const csiSatCount = rows.filter((r) => r.csiPct >= 80).length; // 160 + 75 = 235
  assert.equal(csiValidCount, 445);
  assert.equal(csiSatCount, 235);
  assert.equal(Number(((csiSatCount / csiValidCount) * 100).toFixed(2)), 52.81);

  const completeRows = rows.filter((r) => Object.values(r.qItemMap).every((v) => v !== null));
  assert.equal(completeRows.length, 320);
  const completeSum100Count = completeRows.filter(
    (r) => Object.values(r.qItemMap).reduce<number>((a, b) => a + (b ?? 0), 0) >= 100
  ).length;
  assert.equal(completeSum100Count, 160);
  assert.equal(Number(((completeSum100Count / completeRows.length) * 100).toFixed(2)), 50.0);

  const itemAggs = computeItemAggregatesFromRespondents(rows);
  assert.equal(itemAggs.every((it) => it.validN === 320), true);

  // Control: clear Q12 on 10 rows -> validN(Q12) = 310, validN(Q1) = 320
  const controlRows = rows.map((r, idx) =>
    idx < 10 ? { ...r, qItemMap: { ...r.qItemMap, Q12: null } } : r
  );
  const controlAggs = computeItemAggregatesFromRespondents(controlRows);
  assert.equal(controlAggs.find((x) => x.qCode === "Q12")?.validN, 310);
  assert.equal(controlAggs.find((x) => x.qCode === "Q1")?.validN, 320);

  // Condition 1: 445 CSI vs 320 complete Q1-Q25 allowed with clear explanation
  const summary = computeOfficialKpiSummary({
    overallRow: { respondent_count: 445, avg_csi: 71.91, satisfied_pct: 52.81 },
    metadata: {
      total_respondents: 445,
      complete_25_count: 320,
      satisfied_official_count: 235,
    },
    unitRows: [],
    activeEmployeesCount: 513,
  });
  assert.equal(summary.totalRespondents, 445);
  assert.equal(summary.satisfiedCount, 235);

  // Condition 2: Mismatch on identical population/metric (445 vs 440) blocks Final
  const fx = createEdgeCaseSimulationFixture();
  const mismatchModel = buildReportModel({
    ...fx,
    surveyRespondedCount: 440,
    gatesPassedAll: true,
    hasDistinctReviewer: true,
    reviewTrail: { approvers: ["Kabid SDM"], lastApprovedAt: "2026-12-15", aiFieldsModified: 0, aiFieldsRejected: 0 },
    surveyMetadata: { ...fx.surveyMetadata!, total_respondents: 445, is_simulation: 0 },
    sessions: fx.sessions.map((s) => ({ ...s, is_simulation: 0 })),
    themes: fx.themes.map((t) => ({ ...t, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_simulation: 0 })),
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
  });
  assert.equal(mismatchModel.meta.status, "Draf");
  assert.ok(mismatchModel.meta.nMismatchWarning?.includes("N=445"));
  assert.ok(mismatchModel.meta.statusBlockedReason?.includes("445 vs 440"));
});
