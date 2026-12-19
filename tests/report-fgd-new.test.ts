import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildReportModel } from "../src/lib/report-model";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";

test("Butir 5: Final report excludes USULAN/DRAF and routes out-of-6-aspect themes to Kelompok Bahasan Lainnya", () => {
  const fx = createEdgeCaseSimulationFixture();
  // Add one theme outside 6 aspects & one USULAN theme, set non-simulation + Final
  const model = buildReportModel({
    ...fx,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    surveyMetadata: fx.surveyMetadata ? { ...fx.surveyMetadata, is_simulation: 0 } : null,
    sessions: fx.sessions.map((s) => ({ ...s, is_simulation: 0 })),
    themes: [
      {
        id: 901,
        session_id: fx.sessions[0].id,
        plan_code: "FGD-1",
        group_name: "Level A & B",
        theme_category: "Usulan Belum Dikonfirmasi",
        csi_dimension: "Pekerjaan",
        linked_survey_items: "Q5",
        anonymized_quote: "Kutipan aman",
        quote_approved: 1,
        impact_note: "Dampak",
        root_cause_note: "Akar",
        proposed_solution: "Usulan",
        action_category: "B",
        team_urgency_score: 3,
        consensus_level: "SEBAGIAN",
        relevance_score: 0,
        is_simulation: 0,
        theme_status: "DISETUJUI",
        mapping_status: "USULAN",
        situasi: "Situasi",
      },
      {
        id: 902,
        session_id: fx.sessions[0].id,
        plan_code: "FGD-1",
        group_name: "Level A & B",
        theme_category: "Kesejahteraan Keluarga Khusus",
        csi_dimension: "Di Luar Enam Aspek",
        linked_survey_items: null,
        anonymized_quote: "Kutipan disetujui.",
        quote_approved: 1,
        impact_note: "Dampak nyata",
        root_cause_note: "Akar nyata",
        proposed_solution: "Usulan nyata",
        action_category: "D",
        team_urgency_score: 3,
        consensus_level: "SEBAGIAN",
        relevance_score: 0,
        is_simulation: 0,
        theme_status: "DISETUJUI",
        mapping_status: "DIKONFIRMASI",
        mapped_aspect: "Di Luar Enam Aspek",
        situasi: "Situasi nyata",
        keyakinan: "TINGGI",
      },
    ],
    gatesPassedAll: true,
    hasDistinctReviewer: true,
  });

  assert.equal(model.meta.status, "Final");
  assert.equal(
    model.fgdReport.section8LimitationsAppendices.themeToItemMapping.some(
      (m) => m.themeName === "Usulan Belum Dikonfirmasi"
    ),
    false
  );
  assert.equal(model.fgdReport.section3ByAspect.otherTopics.length, 1);
  assert.equal(
    model.fgdReport.section3ByAspect.otherTopics[0].themeName,
    "Kesejahteraan Keluarga Khusus"
  );
  assert.ok(model.fgdReport.section3ByAspect.otherTopics[0].suggestedNearestAspect);
});

test("Butir 5: Generate 3 sample report files (PDF, DOCX, XLSX) from edge-case simulation fixture", async () => {
  const fx = createEdgeCaseSimulationFixture();
  const model = buildReportModel(fx);
  assert.equal(model.fgdReport.title, "Laporan Hasil FGD Kepuasan Kerja - Pendalaman Survei Putaran 1");
  assert.equal(model.meta.hasSimulationData, true);

  const pdfBuf = renderPdfReport(model);
  const docxBuf = await renderDocxReport(model);
  const xlsxBuf = await renderXlsxReport(model);

  assert.ok(pdfBuf.length > 5000);
  assert.ok(docxBuf.length > 5000);
  assert.ok(xlsxBuf.length > 3000);

  const outDir = join(tmpdir(), "tracker-kpi-fgd-samples");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/Laporan_Hasil_FGD_Putaran_1.pdf`, pdfBuf);
  writeFileSync(`${outDir}/Laporan_Hasil_FGD_Putaran_1.docx`, docxBuf);
  writeFileSync(`${outDir}/Laporan_Hasil_FGD_Putaran_1.xlsx`, xlsxBuf);
});
