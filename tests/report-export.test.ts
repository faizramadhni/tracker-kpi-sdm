import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import {
  BELUM_DIGALI,
  BELUM_DITETAPKAN,
  BELUM_TERSEDIA,
  WATERMARK_SIMULASI,
  buildReportModel,
} from "../src/lib/report-model";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { generateReportCharts } from "../src/lib/report-charts";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";

function extractDocxXmlText(docxBuf: Buffer): string {
  // Minimal ZIP central directory / local file header scan for word/document.xml
  const idx = docxBuf.indexOf(Buffer.from("word/document.xml"));
  assert.ok(idx !== -1, "word/document.xml harus ada di dalam DOCX");
  // Find local file header signature PK\x03\x04 before idx
  let lh = idx;
  while (lh >= 0) {
    if (
      docxBuf[lh] === 0x50 &&
      docxBuf[lh + 1] === 0x4b &&
      docxBuf[lh + 2] === 0x03 &&
      docxBuf[lh + 3] === 0x04
    ) {
      break;
    }
    lh--;
  }
  const compMethod = docxBuf.readUInt16LE(lh + 8);
  const compSize = docxBuf.readUInt32LE(lh + 18);
  const fnLen = docxBuf.readUInt16LE(lh + 26);
  const extraLen = docxBuf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + fnLen + extraLen;
  const compressed = docxBuf.subarray(dataStart, dataStart + compSize);
  const xml =
    compMethod === 8
      ? inflateRawSync(compressed).toString("utf8")
      : compressed.toString("utf8");
  return xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

test("Acceptance suite: ReportModel + PDF + DOCX + XLSX consistency & rules", async () => {
  const fixture = createEdgeCaseSimulationFixture();
  const model = buildReportModel(fixture);
  const charts = generateReportCharts(model);

  // 1. Skenario data 10 Des 2026 (445 responden; 320 25 butir; 241 puas = 54,2%; 137 tepat 80,0; 125 tanpa data butir)
  assert.equal(model.section4.officialSatisfiedPct, 54.2);
  assert.equal(model.section4.officialN, 445);
  assert.equal(model.section3.totalRespondentsN, 445);
  assert.equal(model.section3.complete25N, 320);
  assert.equal(model.section3.missingItemCount, 125);
  assert.equal(model.section4.exactThresholdCount, 137);
  assert.equal(model.section4.lowerBoundPct, 47.0); // 241 / 513 = 46.978 -> 47.0%

  // 2. Watermark & blokir Final saat ada data simulasi
  assert.equal(model.meta.hasSimulationData, true);
  assert.equal(model.meta.watermarkText, WATERMARK_SIMULASI);
  assert.equal(model.meta.status, "Draf");
  assert.ok(model.meta.statusBlockedReason?.includes("Final diblokir"));

  // 3. Field kosong tampil BELUM TERSEDIA / BELUM DITETAPKAN / BELUM DIGALI
  assert.equal(model.parameters.minResponseRateDisplay, BELUM_DITETAPKAN);
  assert.equal(model.parameters.round2Date, BELUM_DITETAPKAN);
  assert.equal(model.parameters.definitionApproval, BELUM_DITETAPKAN);
  assert.equal(model.section1.isIndicative, true);
  const theme2 = model.section5.cards.find((c) => c.themeName === "Beban Kerja Administratif");
  assert.equal(theme2?.rootCause, BELUM_DIGALI);
  assert.equal(model.section8.cards[0].pic, BELUM_DITETAPKAN);

  // 4. Sel di bawah N minimum (< 5) disembunyikan
  assert.equal(
    model.section4.byUnit.some((u) => u.name.includes("Unit Kecil Uji")),
    false
  );
  assert.equal(
    model.section4.byLevel.some((l) => l.name.includes("Level A-B")),
    false
  );
  assert.equal(model.section3.hasSuppressedGroups, true);
  assert.ok(model.section4.suppressedNote.includes("kurang dari 5"));

  // 5. Tidak ada frasa kausal pada tema selain DIDUKUNG_DATA
  const nonSupportedTheme = model.section5.cards.find(
    (c) => c.triangulationStatus !== "DIDUKUNG_DATA"
  );
  assert.ok(nonSupportedTheme);
  assert.equal(/\bdipicu oleh\b/i.test(nonSupportedTheme.impact), false);

  // 6. Kutipan maksimal 2 kalimat & hanya quote_approved = true
  const theme1 = model.section5.cards[0];
  assert.equal(theme1.hasApprovedQuote, true);
  assert.equal(theme1.approvedQuote.includes("Kalimat ketiga"), false);
  const theme3 = model.section5.cards[2];
  assert.equal(theme3.hasApprovedQuote, false);
  assert.equal(theme3.approvedQuote.includes("Kutipan tidak disetujui"), false);

  // 7. Render ke PDF, DOCX, XLSX dan simpan contoh keluaran ke scratch
  const outDir = join(
    "C:\\Users\\HRD\\.gemini\\antigravity\\brain\\ffd90e84-ec4c-4e79-b69d-96208cd49e94\\scratch",
    "report-samples"
  );
  mkdirSync(outDir, { recursive: true });

  const pdfBuf = renderPdfReport(model, charts);
  const docxBuf = await renderDocxReport(model, charts);
  const xlsxBuf = await renderXlsxReport(model);

  writeFileSync(join(outDir, "Laporan_Simulasi_Uji_Tepi.pdf"), pdfBuf);
  writeFileSync(join(outDir, "Laporan_Simulasi_Uji_Tepi.docx"), docxBuf);
  writeFileSync(join(outDir, "Laporan_Simulasi_Uji_Tepi.xlsx"), xlsxBuf);

  assert.ok(pdfBuf.subarray(0, 5).toString("ascii") === "%PDF-");
  assert.ok(docxBuf.length > 10000);
  assert.ok(xlsxBuf.length > 5000);

  // 8. Verifikasi DOCX text: tanpa PII, tanpa sel <5, angka kunci sama
  const docxText = extractDocxXmlText(docxBuf);
  for (const forbidden of [
    "Ustadz Ahmad",
    "ahmad@dareliman.or.id",
    "19900101",
    "Pembicara 1:",
    "Moderator:",
    "Unit Kecil Uji",
    "Level A-B (Pimpinan Yayasan)",
  ]) {
    assert.equal(
      docxText.includes(forbidden),
      false,
      `DOCX tidak boleh mengandung "${forbidden}"`
    );
  }
  assert.ok(docxText.includes("54,2%"));
  assert.ok(docxText.includes("47,0%"));
  assert.ok(docxText.includes(WATERMARK_SIMULASI));

  // 9. Verifikasi XLSX sheets, rumus, dan konsistensi angka
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
  const expectedSheets = [
    "Ringkasan",
    "Survei",
    "Tema FGD",
    "Triangulasi dan Prioritas",
    "Rencana Aksi",
    "Parameter dan Definisi",
    "Catatan Data",
  ];
  assert.deepEqual(
    wb.worksheets.map((ws) => ws.name),
    expectedSheets
  );

  const wsRingkasan = wb.getWorksheet("Ringkasan")!;
  const b4Val = wsRingkasan.getCell("B4").value as { formula?: string; result?: number };
  assert.equal(b4Val.formula, "Survei!C2");
  assert.equal(Number(((b4Val.result ?? 0) * 100).toFixed(1)), 54.2);

  const wsSurvei = wb.getWorksheet("Survei")!;
  const surveiText = wsSurvei
    .getSheetValues()
    .flat()
    .map((v) => String(v ?? ""))
    .join(" ");
  assert.equal(surveiText.includes("Unit Kecil Uji"), false);
  assert.equal(surveiText.includes("Level A-B (Pimpinan Yayasan)"), false);
});
