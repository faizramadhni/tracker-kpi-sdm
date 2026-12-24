/**
 * Isolated Tahap C Verification Runner (tests/audit-5c-runner.ts).
 * Generates:
 *   - audit_5C/paket_5C.json (uAwal, uBaru fixed from paket_5B; uPra/tPra from S1; uPasca/tPasca from S2 with preservedClaimTypes)
 *   - audit_5C/trace_5C.json
 *   - audit_5C/working_report.{pdf,docx,xlsx} & official_report.{pdf,docx,xlsx}
 */
import fs from "node:fs";
import path from "node:path";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { runNativeSystem2 } from "../src/lib/fgd-native-system2";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";
import { createEdgeCaseSimulationFixture } from "../src/lib/report-fixtures";
import { buildReportModel } from "../src/lib/report-model";
import { renderPdfReport } from "../src/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "../src/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "../src/lib/report-renderers/xlsx-renderer";

interface PredRecord {
  id: string;
  pred: string[];
  review: boolean;
  note: string;
  error: string | null;
}

const runner5b2b = fs.readFileSync(path.join(process.cwd(), "tests", "audit-5b2b-runner.ts"), "utf8");
const extractInputs = (varName: string) => {
  const m = runner5b2b.match(new RegExp(`const ${varName}[^=]*=\\s*(\\[[\\s\\S]*?\\n\\]);`));
  if (!m) throw new Error(`Cannot extract ${varName}`);
  const items: Array<{ id: string; text: string }> = [];
  for (const row of m[1].matchAll(/\{\s*id:\s*"([^"]+)",\s*text:\s*"([^"]+)"\s*\}/g)) {
    items.push({ id: row[1], text: row[2] });
  }
  return items;
};

const U72_INPUTS = extractInputs("U72_INPUTS");
const T36_INPUTS = extractInputs("T36_INPUTS");
const paket5B = JSON.parse(fs.readFileSync(path.join(process.cwd(), "audit_5B", "paket_5B.json"), "utf8"));

function runBatch5C(inputs: Array<{ id: string; text: string }>) {
  const s1Preds: PredRecord[] = [];
  const s2Preds: PredRecord[] = [];
  const traces: unknown[] = [];

  for (const item of inputs) {
    const segs = splitTranscriptSegments(item.text);
    const effectiveSegs = segs.length > 0 ? segs : [{ seq: 1, text: item.text.trim() }];
    const s1 = runNativeSystem1({
      sessionId: 999,
      transcriptId: 999,
      transcriptVersion: 1,
      segments: effectiveSegs,
    });
    const s2 = runNativeSystem2({
      sessionId: 999,
      transcriptId: 999,
      transcriptVersion: 1,
      anonymizedSegments: effectiveSegs,
      nativeSystem1Result: s1,
      unclassifiedSegments: effectiveSegs.filter((seg) =>
        s1.segmentOutcomes.some((o) => o.segmentSeq === seg.seq && o.status === "UNCLASSIFIED")
      ),
      fgdCards: [],
      stickerVotes: [],
      csiAggregates: null,
      crossSessionFindings: null,
    });

    const s1Pairs = Array.from(
      new Set(s1.reconciledThemes.flatMap((t) => t.statementTypes.map((st) => `${t.aspectCode}:${st}`)))
    );
    const s1Review =
      s1.coverage.reviewRequiredSegments > 0 ||
      s1.reconciledThemes.some((t) => t.classificationStrength === "REVIEW_REQUIRED" || t.classificationStrength === "WEAK" || t.possibleContradiction) ||
      s1Pairs.length === 0;
    s1Preds.push({
      id: item.id,
      pred: s1Pairs,
      review: s1Review,
      note: `S1 topik=${s1.reconciledThemes.length}`,
      error: null,
    });

    // S2 preserves ALL non-refuted claims via preservedClaimTypes!
    const s2Pairs = Array.from(
      new Set(
        s2.verificationsDetailed.flatMap((v) =>
          v.preservedClaimTypes.map((ct) => `${v.aspectCode}:${ct}`)
        )
      )
    );
    const s2Review =
      s2Pairs.length === 0 || s2.verificationsDetailed.some((v) => v.needsHumanReview);
    s2Preds.push({
      id: item.id,
      pred: s2Pairs,
      review: s2Review,
      note: `S2 verif=${s2.verificationsDetailed.length}; status=${s2.verificationsDetailed.map((v) => v.verificationStatus).join(",") || "NONE"}`,
      error: null,
    });

    traces.push({
      id: item.id,
      s1Topics: s1.reconciledThemes.map((t) => `${t.canonicalTopicId}:${t.statementTypes.join("+")}`),
      s2Verifications: s2.verificationsDetailed.map((v) => ({
        id: v.verificationId,
        origin: v.originLayer,
        topic: v.canonicalTopicId,
        s2Dir: v.s2Direction,
        preservedClaims: v.preservedClaimTypes,
        droppedClaims: v.droppedClaimsWithReason,
        status: v.verificationStatus,
        triangulation: v.triangulation.verdict,
        review: v.needsHumanReview,
        reasons: v.reviewReasons,
      })),
    });
  }
  return { s1Preds, s2Preds, traces };
}

async function main() {
  const uRes = runBatch5C(U72_INPUTS);
  const tRes = runBatch5C(T36_INPUTS);

  const outDir = path.join(process.cwd(), "audit_5C");
  fs.mkdirSync(outDir, { recursive: true });

  const paket5C = {
    uAwal: paket5B.uAwal,
    uBaru: paket5B.uBaru,
    uPra: uRes.s1Preds,
    uPasca: uRes.s2Preds,
    tPra: tRes.s1Preds,
    tPasca: tRes.s2Preds,
  };
  fs.writeFileSync(path.join(outDir, "paket_5C.json"), JSON.stringify(paket5C, null, 2), "utf8");
  fs.writeFileSync(
    path.join(outDir, "trace_5C.json"),
    JSON.stringify({ uTraces: uRes.traces, tTraces: tRes.traces }, null, 2),
    "utf8"
  );

  // 6 controlled exports: WORKING_ANALYSIS + OFFICIAL_RESULTS (PDF, DOCX, XLSX)
  const fx = createEdgeCaseSimulationFixture();
  const baseSess = fx.sessions[0];
  const baseTheme = fx.themes[0];

  const workingModel = buildReportModel({
    ...fx,
    settings: { ...fx.settings, fgd_data_mode: "SIMULASI", report_status: "Draf" },
    surveyMetadata: { ...fx.surveyMetadata!, total_respondents: 320, complete_25_count: 320, satisfied_official_count: 160, missing_item_count: 0, is_simulation: 0 },
    surveyAggregates: [{ round: "P1", unit_id: null, job_level: null, dimension: "Keseluruhan", respondent_count: 320, avg_csi: 78.0, satisfied_pct: 50.0 }],
  });

  const officialModel = buildReportModel({
    ...fx,
    surveyRespondedCount: 320,
    settings: { ...fx.settings, fgd_data_mode: "REAL", report_status: "Final" },
    gatesPassedAll: true,
    hasDistinctReviewer: true,
    surveyMetadata: { ...fx.surveyMetadata!, total_respondents: 320, complete_25_count: 320, satisfied_official_count: 160, missing_item_count: 0, is_simulation: 0 },
    surveyAggregates: [{ round: "P1", unit_id: null, job_level: null, dimension: "Keseluruhan", respondent_count: 320, avg_csi: 78.0, satisfied_pct: 50.0 }],
    sessions: [{ ...baseSess, id: 1, plan_code: "FGD-2", group_name: "Level G", status: "SELESAI", participant_count: 8, is_simulation: 0 }],
    themes: [
      { ...baseTheme, id: 1, session_id: 1, theme_category: "Tema Resmi", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", quote_approved: 1, anonymized_quote: "Kutipan resmi aman.", is_simulation: 0 },
    ],
    themeVotes: [
      { session_id: 1, theme_category: "Tema Resmi", cards_green: 2, cards_yellow: 4, cards_blue: 1, stickers: 3, sticker_record_status: "RECORDED_VALUE" },
    ],
  });

  fs.writeFileSync(path.join(outDir, "working_report.pdf"), await renderPdfReport(workingModel));
  fs.writeFileSync(path.join(outDir, "working_report.docx"), await renderDocxReport(workingModel));
  fs.writeFileSync(path.join(outDir, "working_report.xlsx"), await renderXlsxReport(workingModel));
  fs.writeFileSync(path.join(outDir, "official_report.pdf"), await renderPdfReport(officialModel));
  fs.writeFileSync(path.join(outDir, "official_report.docx"), await renderDocxReport(officialModel));
  fs.writeFileSync(path.join(outDir, "official_report.xlsx"), await renderXlsxReport(officialModel));

  const uDiffsVsB = uRes.s2Preds.filter((x, i) => JSON.stringify(x.pred) !== JSON.stringify(paket5B.uPasca[i].pred)).map((x) => x.id);
  const tDiffsVsB = tRes.s2Preds.filter((x, i) => JSON.stringify(x.pred) !== JSON.stringify(paket5B.tPasca[i].pred)).map((x) => x.id);
  console.log(JSON.stringify({ uDiffsVsBCount: uDiffsVsB.length, tDiffsVsBCount: tDiffsVsB.length, uDiffsVsB, tDiffsVsB }));
}

main();
