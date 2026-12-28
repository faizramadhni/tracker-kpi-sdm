import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseTranscriptAnalysisJsonSafe } from "../src/lib/fgd-transcript-shape-guard";

describe("fgd-transcript-shape-guard", () => {
  it("A: returns null (no throw) for legacy empty analysis_json='{}'", () => {
    const res = parseTranscriptAnalysisJsonSafe("{}");
    assert.equal(res, null);
  });

  it("B: parses valid TranscriptAnalysisData shape cleanly", () => {
    const valid = JSON.stringify({
      word_count: 120,
      top_keywords: [{ keyword: "gaji", count: 3 }],
      theme_candidates: [
        {
          theme_category: "Benefit & Kompensasi",
          candidate_quotes: ["Gaji perlu ditinjau."],
          candidate_solutions: ["Evaluasi slip gaji."],
        },
      ],
    });
    const res = parseTranscriptAnalysisJsonSafe(valid);
    assert.ok(res !== null);
    assert.equal(res.top_keywords.length, 1);
    assert.equal(res.theme_candidates.length, 1);
    assert.equal(res.theme_candidates[0].candidate_quotes[0], "Gaji perlu ditinjau.");
  });

  it("C: returns null when no transcript analysis_json exists", () => {
    assert.equal(parseTranscriptAnalysisJsonSafe(null), null);
    assert.equal(parseTranscriptAnalysisJsonSafe(undefined), null);
    assert.equal(parseTranscriptAnalysisJsonSafe(""), null);
  });

  it("D: rejects partial shape missing required arrays and normalizes missing quote arrays", () => {
    assert.equal(parseTranscriptAnalysisJsonSafe(JSON.stringify({ top_keywords: [] })), null);
    assert.equal(parseTranscriptAnalysisJsonSafe(JSON.stringify({ theme_candidates: [] })), null);
    assert.equal(parseTranscriptAnalysisJsonSafe("not-json"), null);

    const partialCandidate = parseTranscriptAnalysisJsonSafe(
      JSON.stringify({
        top_keywords: [],
        theme_candidates: [{ theme_category: "Organisasi" }],
      })
    );
    assert.ok(partialCandidate !== null);
    assert.deepEqual(partialCandidate.theme_candidates[0].candidate_quotes, []);
    assert.deepEqual(partialCandidate.theme_candidates[0].candidate_solutions, []);
  });
});
