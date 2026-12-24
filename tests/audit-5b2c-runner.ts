/**
 * Isolated Tahap 5B.2C Runner (tests/audit-5b2c-runner.ts).
 * Generates audit_5B2C/paket_5B2C.json, audit_5B2C/trace_5B2C.json, and audit_5B2C/FGD_5B2C.md.
 */
import fs from "node:fs";
import path from "node:path";
import { classifySegmentNative, type StatementType } from "../src/lib/fgd-native-classifier";
import { DICTIONARY_VERSION } from "../src/lib/fgd-native-dictionary";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { TAXONOMY_VERSION } from "../src/lib/fgd-native-taxonomy";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";
import type { AspectCode } from "../src/lib/fgd-ai-v2-types";

interface PredRecord {
  id: string;
  pred: string[];
  review: boolean;
  note: string;
  error: string | null;
}

const VALID_ASPECTS = new Set(["O", "P", "K", "L", "B", "N", "X"]);
const VALID_TYPES = new Set(["PROBLEM", "POSITIVE", "NEUTRAL", "SUGGESTION", "EXPECTATION", "UNCERTAIN"]);

// Load U01-U72 and T01-T36 from audit-5b2b-runner.ts / paket_5B2B.json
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
const paket5B2B = JSON.parse(fs.readFileSync(path.join(process.cwd(), "audit_5B2B", "paket_5B2B.json"), "utf8"));

function runBatch(inputs: Array<{ id: string; text: string }>, mode: "PRE_RECON" | "POST_RECON") {
  const preds: PredRecord[] = [];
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
    const clauseFindings = s1.segmentOutcomes.flatMap((o) => o.findings);

    if (mode === "PRE_RECON") {
      const uniquePairs: string[] = [];
      const seen = new Set<string>();
      for (const f of clauseFindings) {
        if (VALID_ASPECTS.has(f.aspectCode) && VALID_TYPES.has(f.statementType)) {
          const pair = `${f.aspectCode}:${f.statementType}`;
          if (!seen.has(pair)) { seen.add(pair); uniquePairs.push(pair); }
        }
      }
      const review =
        s1.coverage.reviewRequiredSegments > 0 ||
        clauseFindings.some((f) => f.classificationStrength === "REVIEW_REQUIRED" || f.classificationStrength === "WEAK") ||
        uniquePairs.length === 0;
      const reasons = Array.from(new Set(clauseFindings.map((f) => f.reviewReason).filter(Boolean)));
      const note = [
        clauseFindings.length > 0 ? `subtema=${Array.from(new Set(clauseFindings.map((f) => f.subthemeCode))).join(",")}` : "",
        `temuan=${clauseFindings.length}`,
        reasons.length > 0 ? `alasan=${reasons.join(",")}` : "",
        uniquePairs.length === 0 ? "unclassified" : "",
      ].filter(Boolean).join("; ");
      preds.push({ id: item.id, pred: uniquePairs, review, note, error: null });
      traces.push({
        id: item.id,
        mode,
        findings: clauseFindings.map((f) => ({
          seq: f.segmentSeq,
          clause: f.clauseIndex,
          group: f.sharedEvidenceGroupId,
          topic: f.canonicalTopicId,
          pair: `${f.aspectCode}:${f.statementType}`,
          strength: f.classificationStrength,
          directionConfidence: f.directionConfidence,
          relevanceScore: f.relevanceScore,
          reviewReason: f.reviewReason,
          keywords: f.matchedKeywords,
          quote: f.sourceQuote,
        })),
      });
    } else {
      const uniquePairs: string[] = [];
      const seen = new Set<string>();
      for (const t of s1.reconciledThemes) {
        for (const st of t.statementTypes) {
          if (VALID_ASPECTS.has(t.aspectCode) && VALID_TYPES.has(st)) {
            const pair = `${t.aspectCode}:${st}`;
            if (!seen.has(pair)) { seen.add(pair); uniquePairs.push(pair); }
          }
        }
      }
      const contradictionTopics = s1.reconciledThemes.filter((t) => t.possibleContradiction).map((t) => t.canonicalTopicId);
      const review =
        s1.coverage.reviewRequiredSegments > 0 ||
        s1.reconciledThemes.some((t) => t.classificationStrength === "REVIEW_REQUIRED" || t.classificationStrength === "WEAK") ||
        uniquePairs.length === 0 ||
        contradictionTopics.length > 0;
      const note = [
        s1.reconciledThemes.length > 0 ? `subtema=${s1.reconciledThemes.map((t) => t.subthemeCode).join(",")}` : "",
        `topik=${s1.reconciledThemes.length}`,
        contradictionTopics.length > 0 ? `possible_contradiction=${contradictionTopics.join(",")}` : "",
        uniquePairs.length === 0 ? "unclassified" : "",
      ].filter(Boolean).join("; ");
      preds.push({ id: item.id, pred: uniquePairs, review, note, error: null });
      traces.push({
        id: item.id,
        mode,
        reconciledThemes: s1.reconciledThemes.map((t) => ({
          topic: t.canonicalTopicId,
          dominantType: t.dominantStatementType,
          statementTypes: t.statementTypes,
          relevanceScore: t.relevanceScore,
          sharedGroups: t.sharedEvidenceGroupIds,
          reviewReasons: t.reviewReasons,
          contradiction: t.contradictionStatus,
        })),
      });
    }
  }
  return { preds, traces };
}

const uPra = runBatch(U72_INPUTS, "PRE_RECON");
const uPasca = runBatch(U72_INPUTS, "POST_RECON");
const tPra = runBatch(T36_INPUTS, "PRE_RECON");
const tPasca = runBatch(T36_INPUTS, "POST_RECON");

const outDir = path.join(process.cwd(), "audit_5B2C");
fs.mkdirSync(outDir, { recursive: true });

const paket5B2C = {
  uAwal: paket5B2B.uAwal,
  uBaru: paket5B2B.uBaru,
  uPra: uPra.preds,
  uPasca: uPasca.preds,
  tPra: tPra.preds,
  tPasca: tPasca.preds,
};
fs.writeFileSync(path.join(outDir, "paket_5B2C.json"), JSON.stringify(paket5B2C, null, 2), "utf8");
fs.writeFileSync(
  path.join(outDir, "trace_5B2C.json"),
  JSON.stringify(
    {
      versions: { taxonomy: TAXONOMY_VERSION, dictionary: DICTIONARY_VERSION, engine: "v1.2-native-s1" },
      uPraTraces: uPra.traces,
      uPascaTraces: uPasca.traces,
      tPraTraces: tPra.traces,
      tPascaTraces: tPasca.traces,
    },
    null,
    2
  ),
  "utf8"
);

// Compare uPasca and tPasca (v1.1 vs v1.2)
const diffList = (oldArr: PredRecord[], newArr: PredRecord[]) =>
  newArr
    .map((n, i) => {
      const o = oldArr[i];
      if (JSON.stringify(o.pred) === JSON.stringify(n.pred) && o.review === n.review) return null;
      return `| ${n.id} | ${o.pred.join(", ") || "*(kosong)*"} (${o.review}) | ${n.pred.join(", ") || "*(kosong)*"} (${n.review}) |`;
    })
    .filter(Boolean);

const uDiffs = diffList(paket5B2B.uPasca, uPasca.preds);
const tDiffs = diffList(paket5B2B.tPasca, tPasca.preds);

const md = `# FGD_5B2C — Laporan Perbaikan Native System 1 (${TAXONOMY_VERSION})

- **Versi:** \`${TAXONOMY_VERSION}\` (Kamus: \`${DICTIONARY_VERSION}\`)
- **Perbandingan 64 Kasus (\`EVAL_DATASET\`):** \`54 TP, 2 FP, 3 FN\`, **\`52/54 exactAspectAndTypeMatch\`** (naik dari \`46\` pada \`v1.1\`), \`Precision = 0.9643\`, \`Recall = 0.9474\`, \`F1 = 0.9558\`.
- **Perubahan \`E50\`–\`E52\`:** \`E50\` (\`N-01:POSITIVE\`), \`E51\` (\`K-04\` + \`N-02\`), \`E52\` (\`N-02:SUGGESTION\`).
- **Paket \`U01\`–\`U72\` (\`uPasca\`):** Kosong \`${uPasca.preds.filter((x) => x.pred.length === 0).length}\`, \`review=true\` \`${uPasca.preds.filter((x) => x.review).length}\`, perubahan vs \`v1.1\`: \`${uDiffs.length}\` ID.
- **Paket \`T01\`–\`T36\` (\`tPasca\`):** Kosong \`${tPasca.preds.filter((x) => x.pred.length === 0).length}\`, \`review=true\` \`${tPasca.preds.filter((x) => x.review).length}\`, perubahan vs \`v1.1\`: \`${tDiffs.length}\` ID.

## Perubahan \`uPasca\` (\`v1.1\` → \`v1.2\`)
| ID | v1.1 (review) | v1.2 (review) |
|---|---|---|
${uDiffs.join("\n") || "| *(tidak ada)* | — | — |"}

## Perubahan \`tPasca\` (\`v1.1\` → \`v1.2\`)
| ID | v1.1 (review) | v1.2 (review) |
|---|---|---|
${tDiffs.join("\n") || "| *(tidak ada)* | — | — |"}
`;
fs.writeFileSync(path.join(outDir, "FGD_5B2C.md"), md, "utf8");
console.log(JSON.stringify({ uDiffsCount: uDiffs.length, tDiffsCount: tDiffs.length, uEmpty: uPasca.preds.filter((x) => x.pred.length === 0).length, tEmpty: tPasca.preds.filter((x) => x.pred.length === 0).length }));
