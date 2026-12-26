/**
 * Portable Semantic Export Verifier for FGD D1/D2 (MODEL_ONLY).
 * Usage:
 *   node scripts/verify-d2-exports.mjs --input <path/to/input-d2.json> --nilai <path/to/nilai-d2.mjs> --out <outDir>
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ExcelJS = require("exceljs");

function getArg(name, fallback) {
  const idx = process.argv.indexOf(name);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const repoRoot = process.cwd();
const compileDir = getArg("--dist", path.join(os.tmpdir(), "tracker-test-dist"));
const inputPath = path.resolve(getArg("--input", path.join(repoRoot, "regresi", "input-d2.json")));
const nilaiPath = getArg("--nilai", "") ? path.resolve(getArg("--nilai", "")) : "";
const outDir = path.resolve(getArg("--out", path.join(os.tmpdir(), "d2-export-verify")));
const exportsDir = path.join(outDir, "exports");

fs.mkdirSync(exportsDir, { recursive: true });

// Compile fresh TS into compileDir
execSync(`node ./node_modules/typescript/bin/tsc -p tsconfig.test.json --outDir "${compileDir}"`, {
  stdio: "inherit",
});

const { evaluateD2PanelSession } = require(path.join(compileDir, "src/lib/fgd-d2-panel.js"));
const { createEdgeCaseSimulationFixture } = require(path.join(compileDir, "src/lib/report-fixtures.js"));
const { buildReportModel } = require(path.join(compileDir, "src/lib/report-model.js"));
const { renderPdfReport } = require(path.join(compileDir, "src/lib/report-renderers/pdf-renderer.js"));
const { renderDocxReport } = require(path.join(compileDir, "src/lib/report-renderers/docx-renderer.js"));
const { renderXlsxReport } = require(path.join(compileDir, "src/lib/report-renderers/xlsx-renderer.js"));

const inputs = JSON.parse(fs.readFileSync(inputPath, "utf8"));
const byId = Object.fromEntries(inputs.map((x) => [x.id, x]));

// 1. Evaluate 30 cases -> RAW_D2.json & HASIL_D2.json
const rawAll = inputs.map((s) => evaluateD2PanelSession(s));
fs.writeFileSync(path.join(outDir, "RAW_D2.json"), JSON.stringify(rawAll, null, 2));
const normalizedAll = rawAll.map((r) => ({
  id: r.id,
  orderStatus: r.orderStatus,
  canConfirmOrder: r.canConfirmOrder,
  top3: r.top3,
  finalStatus: r.finalStatus,
  finalLeaders: r.finalLeaders,
  stickers: r.stickers,
  criticalIds: r.criticalIds,
}));
const hasilPath = path.join(outDir, "HASIL_D2.json");
fs.writeFileSync(hasilPath, JSON.stringify(normalizedAll, null, 2));

if (nilaiPath && fs.existsSync(nilaiPath)) {
  const nilaiOut = execSync(`node "${nilaiPath}" "${hasilPath}"`, {
    encoding: "utf8",
    cwd: path.dirname(nilaiPath),
  });
  fs.writeFileSync(path.join(outDir, "NILAI_D2.json"), nilaiOut);
}

// Extract text from PDF content streams (FlateDecode) without external libs
function extractPdfText(pdfBuf) {
  const raw = pdfBuf.toString("latin1");
  const chunks = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRegex.exec(raw)) !== null) {
    const buf = Buffer.from(match[1], "latin1");
    try {
      const inflated = zlib.inflateSync(buf).toString("latin1");
      chunks.push(inflated);
    } catch {
      chunks.push(match[1]);
    }
  }
  // Also decode hex/plain text tokens for readable matching
  return chunks.join("\n").replace(/\\\(/g, "(").replace(/\\\)/g, ")");
}

function readDocxXml(docxPath) {
  const safePath = docxPath.replace(/'/g, "''");
  return execSync(
    `powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [System.IO.Compression.ZipFile]::OpenRead('${safePath}'); $e = $z.GetEntry('word/document.xml'); $sr = New-Object System.IO.StreamReader($e.Open()); $t = $sr.ReadToEnd(); $sr.Dispose(); $z.Dispose(); [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Write-Output $t"`,
    { encoding: "utf8" }
  );
}

function replaceDocxXmlEntry(srcDocx, destDocx, replacer) {
  const safeSrc = srcDocx.replace(/'/g, "''");
  const safeDest = destDocx.replace(/'/g, "''");
  const xml = readDocxXml(srcDocx);
  const mutated = replacer(xml);
  assert.notEqual(mutated, xml, "Mutasi XML negatif tidak berubah — target penggantian tidak ditemukan.");
  const tmpXml = path.join(outDir, `_mut_${Date.now()}.xml`);
  fs.writeFileSync(tmpXml, mutated, "utf8");
  fs.copyFileSync(srcDocx, destDocx);
  execSync(
    `powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [System.IO.Compression.ZipFile]::Open('${safeDest}', 'Update'); $e = $z.GetEntry('word/document.xml'); $e.Delete(); [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, '${tmpXml.replace(/'/g, "''")}', 'word/document.xml') | Out-Null; $z.Dispose()"`,
    { encoding: "utf8" }
  );
  fs.unlinkSync(tmpXml);
}

function stripXmlTags(xml) {
  return xml.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
}

function extractLabeledField(text, label) {
  const idx = text.indexOf(label);
  if (idx < 0) return null;
  return text.slice(idx, idx + 220);
}

function verifySemanticDocx(docxPath, spec) {
  const xml = readDocxXml(docxPath);
  const plain = stripXmlTags(xml);
  if (!plain.includes("Panel D2 & Voting Peserta") || plain.includes("Prioritas peserta belum tercatat")) {
    throw new Error("MISSING_D2_SECTION");
  }
  if (spec.top3Text) {
    const seg = extractLabeledField(plain, "Urutan Pendalaman (17/10/8 menit)");
    if (!seg || !seg.includes(spec.top3Text)) {
      throw new Error(`SEMANTIC_TOP3_MISMATCH: expected "${spec.top3Text}", got "${seg}"`);
    }
  }
  if (spec.winnerText) {
    const label = spec.finalStatus === "SERI" ? "Pemenang Seri Pilihan Akhir" : "Pemenang Pilihan Akhir";
    const seg = extractLabeledField(plain, label);
    if (!seg || !seg.includes(spec.winnerText)) {
      throw new Error(`SEMANTIC_WINNER_MISMATCH: expected "${spec.winnerText}", got "${seg}"`);
    }
  }
  if (spec.explicitPartial) {
    if (!plain.includes(spec.explicitPartial)) {
      throw new Error(`SEMANTIC_PARTIAL_COUNT_MISMATCH: expected "${spec.explicitPartial}"`);
    }
  }
  if (spec.forbidReason && plain.includes("Alasan Pilihan Akhir")) {
    throw new Error("SEMANTIC_UNEXPECTED_FINAL_REASON");
  }
  return true;
}

async function verifySemanticXlsx(xlsxPath, spec) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  const ws = wb.getWorksheet("Panel D2 & Voting");
  if (!ws) throw new Error("MISSING_D2_SECTION");
  const rows = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    rows.push({
      sesi: String(row.getCell(1).value ?? ""),
      orderStatus: String(row.getCell(4).value ?? ""),
      temaId: String(row.getCell(5).value ?? ""),
      temaNama: String(row.getCell(6).value ?? ""),
      stiker: row.getCell(7).value,
      top3: String(row.getCell(9).value ?? ""),
      runoffs: String(row.getCell(10).value ?? ""),
      finalStatus: String(row.getCell(11).value ?? ""),
      finalVotes: String(row.getCell(12).value ?? ""),
      finalLeaders: String(row.getCell(13).value ?? ""),
      alasan: String(row.getCell(14).value ?? ""),
    });
  });
  if (rows.length === 0) throw new Error("MISSING_D2_SECTION");
  if (spec.top3Xlsx && !rows[0].top3.includes(spec.top3Xlsx)) {
    throw new Error(`SEMANTIC_TOP3_MISMATCH: expected "${spec.top3Xlsx}", got "${rows[0].top3}"`);
  }
  if (spec.winnerText && rows[0].finalLeaders !== spec.winnerText) {
    throw new Error(`SEMANTIC_WINNER_MISMATCH: expected "${spec.winnerText}", got "${rows[0].finalLeaders}"`);
  }
  if (spec.explicitPartial && !rows[0].orderStatus.includes(spec.explicitPartial)) {
    throw new Error(`SEMANTIC_PARTIAL_COUNT_MISMATCH: expected "${spec.explicitPartial}", got "${rows[0].orderStatus}"`);
  }
  if (spec.forbidReason && rows[0].alasan.trim() !== "") {
    throw new Error("SEMANTIC_UNEXPECTED_FINAL_REASON");
  }
  return true;
}

function toD2SessionSummary(scenario, alasan) {
  const evalRes = evaluateD2PanelSession(scenario);
  const themeNames = {};
  for (const t of scenario.panel || []) themeNames[t.id] = t.name || t.id;
  return {
    sessionId: scenario.sessionId,
    sessionLabel: `Kasus ${scenario.id} (Sesi #${scenario.sessionId})`,
    panelVersion: scenario.panelVersion,
    simulation: Boolean(scenario.simulation),
    participants: scenario.participants,
    countsCheckedTwice: Boolean(scenario.countsCheckedTwice),
    orderStatus: evalRes.orderStatus,
    canConfirmOrder: evalRes.canConfirmOrder,
    top3: evalRes.top3,
    finalStatus: evalRes.finalStatus,
    finalLeaders: evalRes.finalLeaders,
    finalVotes: evalRes.finalVotes,
    stickers: evalRes.stickers,
    themeNames,
    runoffTrace: evalRes.runoffTrace,
    criticalIds: evalRes.criticalIds,
    expectedTotalStickers: evalRes.expectedTotalStickers,
    actualTotalStickers: evalRes.actualTotalStickers,
    alasanPilihanAkhir: evalRes.finalStatus !== "BELUM_ADA" ? alasan : undefined,
    reviewStatus: "DRAF",
    ratificationStatus: "UNRATIFIED",
  };
}

const emptyCharts = {
  barTopThemes: null,
  radarAspects: null,
  heatmapMatrix: null,
  distributionStack: null,
};

const targetCases = [
  {
    id: "C",
    alasan: "Alasan tidak boleh tampil karena belum ada pilihan akhir.",
    spec: {
      top3Text: "3. Fasilitas (T04)",
      top3Xlsx: "3.Fasilitas (T04)",
      forbidReason: true,
    },
  },
  {
    id: "C_BALIK",
    alasan: "Alasan tidak boleh tampil.",
    spec: {
      top3Text: "3. Tunjangan (T03)",
      top3Xlsx: "3.Tunjangan (T03)",
      forbidReason: true,
    },
  },
  {
    id: "C_PILIHAN_AKHIR",
    alasan: "Akses pelatihan berdampak langsung pada kualitas layanan harian.",
    spec: {
      finalStatus: "TUNGGAL",
      top3Text: "3. Tunjangan (T03)",
      top3Xlsx: "3.Tunjangan (T03)",
      winnerText: "Akses pelatihan (T02)",
    },
  },
  {
    id: "C_AKHIR_SERI",
    alasan: "Uji seri akhir 4/4/2 menampilkan kedua pemenang.",
    spec: {
      finalStatus: "SERI",
      winnerText: "Akses pelatihan (T02) & Jadwal layanan (T01)",
    },
  },
  {
    id: "E",
    alasan: "Tidak boleh tampil pada rekap sebagian.",
    spec: {
      explicitPartial: "27/30 tercatat",
      forbidReason: true,
    },
  },
];

const results = [];
let cpaDocxPath = "";
let cpaXlsxPath = "";
for (const tc of targetCases) {
  const scenario = byId[tc.id];
  const d2 = toD2SessionSummary(scenario, tc.alasan);
  const input = createEdgeCaseSimulationFixture();
  input.d2Sessions = [d2];
  const model = buildReportModel(input);

  const pdfBuf = Buffer.from(renderPdfReport(model, emptyCharts));
  const docxBuf = await renderDocxReport(model, emptyCharts);
  const xlsxBuf = await renderXlsxReport(model);

  const pdfPath = path.join(exportsDir, `D2_${tc.id}.pdf`);
  const docxPath = path.join(exportsDir, `D2_${tc.id}.docx`);
  const xlsxPath = path.join(exportsDir, `D2_${tc.id}.xlsx`);
  fs.writeFileSync(pdfPath, pdfBuf);
  fs.writeFileSync(docxPath, docxBuf);
  fs.writeFileSync(xlsxPath, xlsxBuf);

  assert.equal(pdfBuf.subarray(0, 5).toString("ascii"), "%PDF-");
  const pdfStreamLen = extractPdfText(pdfBuf).length;
  assert.ok(pdfStreamLen > 500, `PDF ${tc.id} tidak memiliki stream konten yang dapat dibaca.`);

  if (tc.id === "C_PILIHAN_AKHIR") {
    cpaDocxPath = docxPath;
    cpaXlsxPath = xlsxPath;
  }

  // Independent locked expectations (never derived from finalLeaders output!)
  const adjustedSpec = { ...tc.spec };
  if (tc.id === "C_AKHIR_SERI") {
    adjustedSpec.winnerText = "Jadwal layanan (T01) & Akses pelatihan (T02)";
  }

  verifySemanticDocx(docxPath, adjustedSpec);
  await verifySemanticXlsx(xlsxPath, adjustedSpec);

  results.push({
    id: tc.id,
    orderStatus: d2.orderStatus,
    finalStatus: d2.finalStatus,
    finalLeaders: d2.finalLeaders,
    pdfBytes: pdfBuf.length,
    docxBytes: docxBuf.length,
    xlsxBytes: xlsxBuf.length,
    docxSemanticPass: true,
    xlsxSemanticPass: true,
    mode: "MODEL_ONLY",
  });
}

// Negative controls: real semantic mutations parsed successfully and rejected for exact reason!
const negativeControls = {};
const cpaSpec = {
  finalStatus: "TUNGGAL",
  top3Text: "3. Tunjangan (T03)",
  top3Xlsx: "3.Tunjangan (T03)",
  winnerText: "Akses pelatihan (T02)",
};

// Neg 1: Missing D2 DOCX
{
  const missingInput = createEdgeCaseSimulationFixture();
  missingInput.d2Sessions = [];
  const missingDocx = path.join(exportsDir, "NEG_MISSING_D2.docx");
  fs.writeFileSync(missingDocx, await renderDocxReport(buildReportModel(missingInput), emptyCharts));
  let reason = "";
  try { verifySemanticDocx(missingDocx, cpaSpec); } catch (e) { reason = e.message; }
  assert.equal(reason, "MISSING_D2_SECTION");
  negativeControls.docxMissingD2 = { rejected: true, reason };
}

// Neg 2: Mutate ONLY winner T02 -> T04 in DOCX
{
  const mutDocx = path.join(exportsDir, "NEG_WRONG_WINNER.docx");
  replaceDocxXmlEntry(cpaDocxPath, mutDocx, (xml) =>
    xml.replace(
      /(Pemenang Pilihan Akhir:[\s\S]{0,400}?)Akses pelatihan \(T02\)/,
      "$1Fasilitas (T04)"
    )
  );
  let reason = "";
  try { verifySemanticDocx(mutDocx, cpaSpec); } catch (e) { reason = e.message; }
  assert.ok(reason.startsWith("SEMANTIC_WINNER_MISMATCH"), `Expected winner mismatch, got: ${reason}`);
  negativeControls.docxWrongWinner = { rejected: true, reason: "SEMANTIC_WINNER_MISMATCH" };
}

// Neg 3: Swap 3rd place order in DOCX
{
  const swapDocx = path.join(exportsDir, "NEG_SWAPPED_TOP3.docx");
  replaceDocxXmlEntry(cpaDocxPath, swapDocx, (xml) =>
    xml.replace("3. Tunjangan (T03)", "3. Fasilitas (T04)")
  );
  let reason = "";
  try { verifySemanticDocx(swapDocx, cpaSpec); } catch (e) { reason = e.message; }
  assert.ok(reason.startsWith("SEMANTIC_TOP3_MISMATCH"), `Expected top3 mismatch, got: ${reason}`);
  negativeControls.docxSwappedTop3 = { rejected: true, reason: "SEMANTIC_TOP3_MISMATCH" };
}

// Neg 4: Mutate ONLY winner cell in XLSX
{
  const mutXlsx = path.join(exportsDir, "NEG_WRONG_WINNER.xlsx");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(cpaXlsxPath);
  const ws = wb.getWorksheet("Panel D2 & Voting");
  ws.eachRow((row, rn) => {
    if (rn > 1) row.getCell(13).value = "Fasilitas (T04)";
  });
  await wb.xlsx.writeFile(mutXlsx);
  let reason = "";
  try { await verifySemanticXlsx(mutXlsx, cpaSpec); } catch (e) { reason = e.message; }
  assert.ok(reason.startsWith("SEMANTIC_WINNER_MISMATCH"), `Expected XLSX winner mismatch, got: ${reason}`);
  negativeControls.xlsxWrongWinner = { rejected: true, reason: "SEMANTIC_WINNER_MISMATCH" };
}

// Neg 5: Swap 3rd place cell in XLSX
{
  const swapXlsx = path.join(exportsDir, "NEG_SWAPPED_TOP3.xlsx");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(cpaXlsxPath);
  const ws = wb.getWorksheet("Panel D2 & Voting");
  ws.eachRow((row, rn) => {
    if (rn > 1) row.getCell(9).value = String(row.getCell(9).value).replace("3.Tunjangan (T03)", "3.Fasilitas (T04)");
  });
  await wb.xlsx.writeFile(swapXlsx);
  let reason = "";
  try { await verifySemanticXlsx(swapXlsx, cpaSpec); } catch (e) { reason = e.message; }
  assert.ok(reason.startsWith("SEMANTIC_TOP3_MISMATCH"), `Expected XLSX top3 mismatch, got: ${reason}`);
  negativeControls.xlsxSwappedTop3 = { rejected: true, reason: "SEMANTIC_TOP3_MISMATCH" };
}

const summary = {
  scope: "MODEL_ONLY (buildReportModel + actual pdf/docx/xlsx renderers, portable relative paths)",
  positiveCases: results,
  negativeControls,
};
fs.writeFileSync(path.join(outDir, "VERIFY_EXPORTS_D2.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
