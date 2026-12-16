import test from "node:test";
import assert from "node:assert/strict";
import {
  GENERIC_SUPPRESSION_MESSAGE,
  applyDisclosureControl,
  resolveMinCellN,
} from "../src/lib/disclosure";
import { anonymizeTranscriptText } from "../src/lib/fgd-transcript-analyzer";
import { buildReportModel } from "../src/lib/report-model";
import { generateReportCharts } from "../src/lib/report-charts";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";
import ExcelJS from "exceljs";

test("resolveMinCellN forces floor of 5 even when setting < 5", () => {
  const r2 = resolveMinCellN("2");
  assert.equal(r2.minCellN, 5);
  assert.equal(r2.belowFloorWarning, true);

  const r10 = resolveMinCellN("10");
  assert.equal(r10.minCellN, 10);
  assert.equal(r10.belowFloorWarning, false);

  const rNull = resolveMinCellN(null);
  assert.equal(rNull.minCellN, 5);
  assert.equal(rNull.belowFloorWarning, false);
});

test("applyDisclosureControl removes N < 5, applies complementary suppression, and masks 0%/100% under N=10", () => {
  // Unit ber-N 1, 2, 3, 4, 5, 6, 10
  const rows = [
    { unit_id: 1, unit_name: "U1", respondent_count: 1, satisfied_pct: 50 },
    { unit_id: 2, unit_name: "U2", respondent_count: 2, satisfied_pct: 50 },
    { unit_id: 3, unit_name: "U3", respondent_count: 3, satisfied_pct: 50 },
    { unit_id: 4, unit_name: "U4", respondent_count: 4, satisfied_pct: 50 },
    { unit_id: 5, unit_name: "U5", respondent_count: 5, satisfied_pct: 100 }, // N<10 & 100% -> null
    { unit_id: 6, unit_name: "U6", respondent_count: 6, satisfied_pct: 0 }, // N<10 & 0% -> null
    { unit_id: 7, unit_name: "U10", respondent_count: 10, satisfied_pct: 100 }, // N>=10 -> stays 100
  ];

  const res = applyDisclosureControl(rows, { minCellN: 5 });
  assert.deepEqual(
    res.visible.map((r) => r.unit_name),
    ["U5", "U6", "U10"]
  );
  assert.equal(res.visible[0].satisfied_pct, null);
  assert.equal(res.visible[1].satisfied_pct, null);
  assert.equal(res.visible[2].satisfied_pct, 100);
  assert.equal(res.hasSuppressed, true);
  assert.equal(res.genericMessage, GENERIC_SUPPRESSION_MESSAGE);

  // Penekanan pelengkap: tepat 1 sel ditekan + ada total pembanding -> 1 sel terkecil berikutnya ikut ditekan
  const singleSuppressed = [
    { unit_id: 1, unit_name: "Small1", respondent_count: 3, satisfied_pct: 50 },
    { unit_id: 2, unit_name: "NextSmallest", respondent_count: 7, satisfied_pct: 60 },
    { unit_id: 3, unit_name: "Large", respondent_count: 40, satisfied_pct: 75 },
  ];
  const compRes = applyDisclosureControl(singleSuppressed, {
    minCellN: 5,
    hasComparisonTotal: true,
  });
  assert.deepEqual(
    compRes.visible.map((r) => r.unit_name),
    ["Large"]
  );
});

test("anonymizeTranscriptText masks inactive employees, emails, phones, honorifics, and partial names", () => {
  const raw =
    "Ustadz Ahmad Fajar (NIP 19901234, ahmad.nonaktif@dareliman.or.id, 081234567890) berkata bahwa Fajar dan Rina perlu dukungan. Ustadzah Maryam setuju.";
  const employees = [
    { nip: "19901234", nama: "Ahmad Fajar", email: "ahmad.nonaktif@dareliman.or.id" },
    { nip: "19915678", nama: "Rina Sari", email: "rina@dareliman.or.id" },
  ];
  const { anonymizedText, maskedCount } = anonymizeTranscriptText(raw, employees);
  assert.ok(maskedCount >= 5);
  for (const leak of [
    "Ahmad Fajar",
    "Fajar",
    "Rina",
    "Maryam",
    "19901234",
    "ahmad.nonaktif@dareliman.or.id",
    "081234567890",
  ]) {
    assert.equal(anonymizedText.includes(leak), false, `Tidak boleh ada "${leak}"`);
  }
});

test("PR1 Acceptance: 23-unit reference (18 visible, 5 suppressed: 2,2,3,4,4) + unit x level + XLSX/PDF leak check", async () => {
  const units23 = [
    ...Array.from({ length: 18 }, (_, i) => ({
      round: "P1",
      unit_id: i + 1,
      unit_name: `Unit Besar ${i + 1}`,
      job_level: null,
      dimension: "Ringkasan CSI Unit",
      respondent_count: 10 + i,
      avg_csi: 78.0,
      satisfied_pct: 55.0,
    })),
    { round: "P1", unit_id: 19, unit_name: "Unit Kecil A", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 2, avg_csi: 80.0, satisfied_pct: 50.0 },
    { round: "P1", unit_id: 20, unit_name: "Unit Kecil B", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 2, avg_csi: 80.0, satisfied_pct: 50.0 },
    { round: "P1", unit_id: 21, unit_name: "Unit Kecil C", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 3, avg_csi: 80.0, satisfied_pct: 50.0 },
    { round: "P1", unit_id: 22, unit_name: "Unit Kecil D", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 4, avg_csi: 80.0, satisfied_pct: 50.0 },
    { round: "P1", unit_id: 23, unit_name: "Unit Kecil E", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 4, avg_csi: 80.0, satisfied_pct: 50.0 },
    // Kombinasi unit x level dengan N = 3 -> harus ditekan
    { round: "P1", unit_id: 1, unit_name: "Unit Besar 1", job_level: "Level A-B", dimension: "Ringkasan", respondent_count: 3, avg_csi: 90.0, satisfied_pct: 100.0 },
  ];

  const model = buildReportModel({
    generatedAtIso: "2026-12-16T08:00:00+07:00",
    settings: {
      min_respondent_threshold: "2",
      satisfaction_target_pct: "80",
    },
    activeEmployeesCount: 513,
    surveyRespondedCount: 445,
    surveyMetadata: null,
    surveyAggregates: [
      { round: "P1", unit_id: null, job_level: null, dimension: "Keseluruhan", respondent_count: 445, avg_csi: 78.4, satisfied_pct: 54.2 },
      ...units23,
    ],
    plannedSessionsTotal: 7,
    plannedGroupNames: [],
    sessions: [],
    themes: [],
    priorityIssues: [],
  });

  assert.equal(model.parameters.minNPerCell, 5);
  assert.equal(model.section4.byUnit.length, 18);
  assert.equal(model.section4.byLevel.some((l) => l.name.includes("Unit Besar 1 - Level A-B")), false);
  assert.equal(model.section4.suppressedNote, GENERIC_SUPPRESSION_MESSAGE);

  const charts = generateReportCharts(model);
  const pdfBuf = renderPdfReport(model, charts);
  const docxBuf = await renderDocxReport(model, charts);
  const xlsxBuf = await renderXlsxReport(model);

  const pdfLatin = pdfBuf.toString("latin1");
  for (const hiddenName of ["Unit Kecil A", "Unit Kecil B", "Unit Kecil C", "Unit Kecil D", "Unit Kecil E"]) {
    assert.equal(pdfLatin.includes(hiddenName), false, `PDF tidak boleh memuat "${hiddenName}"`);
  }
  assert.ok(docxBuf.length > 5000);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
  for (const ws of wb.worksheets) {
    assert.equal(ws.state, "visible");
    const flatText = ws.getSheetValues().flat().map((v) => String(v ?? "")).join(" ");
    for (const hiddenName of ["Unit Kecil A", "Unit Kecil B", "Unit Kecil C", "Unit Kecil D", "Unit Kecil E"]) {
      assert.equal(flatText.includes(hiddenName), false, `XLSX sheet ${ws.name} tidak boleh memuat "${hiddenName}"`);
    }
  }
});
