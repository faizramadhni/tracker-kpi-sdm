import test from "node:test";
import assert from "node:assert/strict";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";
import { hasThemeEvidence, parseThemeEvidence } from "../src/lib/fgd-governance";

test("Butir 4: splitTranscriptSegments produces numbered 1-based masked segments", () => {
  const segs = splitTranscriptSegments(
    "[Peserta] mengeluhkan beban administrasi yang menumpuk di akhir semester.\n\n[Peserta] mengusulkan penyederhanaan format laporan mingguan agar lebih fokus mengajar."
  );
  assert.equal(segs.length, 2);
  assert.equal(segs[0].seq, 1);
  assert.equal(segs[1].seq, 2);
  assert.ok(segs[0].text.includes("beban administrasi"));
});

test("Butir 4: parseThemeEvidence and hasThemeEvidence enforce >= 1 evidence requirement", () => {
  assert.equal(hasThemeEvidence(null), false);
  assert.equal(hasThemeEvidence({ segments: [], cards: [] }), false);
  assert.equal(hasThemeEvidence(JSON.stringify({ segments: [2], cards: [] })), true);
  assert.equal(hasThemeEvidence({ segments: [], cards: [5] }), true);
  const parsed = parseThemeEvidence('{"segments":[1,3,3],"cards":[2]}');
  assert.deepEqual(parsed.segments, [1, 3]);
  assert.deepEqual(parsed.cards, [2]);
});
