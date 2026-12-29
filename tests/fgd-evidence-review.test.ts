import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  buildReview,
  reviewFilters,
  surveyContext,
  type ReviewInput,
} from "../src/lib/fgd-review";
import {
  buildEvidenceReviewResponse,
  resolveEvidenceReviewAccess,
} from "../src/lib/fgd-evidence-review-server";

const A_DIR = process.env.FGD_FIXTURE_A || "";
const B_DIR = process.env.FGD_FIXTURE_B || "";
const HASH_PATH = process.env.FGD_FIXTURE_HASHES || "";

function readFixture(dir: "A" | "B", id: number, name: string) {
  const rel = `${id}/${name}.json`;
  const buf = readFileSync(join(dir === "A" ? A_DIR : B_DIR, rel));
  if (HASH_PATH) {
    const hashes = JSON.parse(readFileSync(HASH_PATH, "utf8")) as Record<string, string>;
    const actual = createHash("sha256").update(buf).digest("hex");
    assert.equal(actual, hashes[`${dir}/${rel}`], `Hash mismatch for ${dir}/${rel}`);
  }
  return JSON.parse(buf.toString("utf8"));
}

function runAll() {
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  // Pure surveyContext tests (always run even without external fixture dirs)
  check("surveyContext: valid item + dimension + suppression minN=8", () => {
    const c = { foundationSnapshot: true, itemData: "AVAILABLE" as const, minN: 8 };
    const t = {
      scopeLevel: "ITEM_DAN_DIMENSI",
      dimensionName: "Organisasi",
      dimensionN: 445,
      dimensionAvgCsiPct: 80.7,
      matchedItems: [{ qCode: "Q1", avgScore: 3.94, validN: 8 }],
    };
    assert.match(surveyContext(t, "Q1", c), /3,94/);
    assert.match(surveyContext(t, "Q1–Q4", c), /rentang/);
    assert.match(surveyContext(t, "Q1", { ...c, itemData: "ABSENT" }), /belum tersedia/);
    assert.match(surveyContext(t, "Q1", { ...c, itemData: "UNKNOWN" }), /belum dapat dipastikan/);
    assert.doesNotMatch(surveyContext(t, "Q2", c), /3,94/);

    for (const patch of [{ validN: 7 }, { suppressed: true }, { avgScore: 5.1 }]) {
      assert.doesNotMatch(
        surveyContext({ ...t, matchedItems: [{ ...t.matchedItems[0], ...patch }] }, "Q1", c),
        /Q1/
      );
    }
    for (const patch of [{ suppressed: true }, { dimensionN: 7 }, { dimensionAvgCsiPct: 101 }]) {
      assert.doesNotMatch(surveyContext({ ...t, ...patch }, "Q1", c), /80,7|3,94/);
    }
    assert.match(
      surveyContext(t, "Q1", { ...c, foundationSnapshot: false }),
      /belum dapat ditampilkan/
    );
  });

  check("RBAC: 6 roles + unauthenticated + excluded session", () => {
    assert.equal(
      resolveEvidenceReviewAccess({ actor: null, sessionId: 10, snapshotMatchesRun: true }).allowed,
      false
    );
    assert.equal(
      resolveEvidenceReviewAccess({
        actor: { userId: 1, role: "ADMIN", isExcluded: true },
        sessionId: 10,
        snapshotMatchesRun: true,
      }).allowed,
      false
    );
    for (const role of ["PIMPINAN", "KOORDINATOR", "STAF_SDM", "VISITOR"] as const) {
      const r = resolveEvidenceReviewAccess({
        actor: { userId: 2, role, isExcluded: false },
        sessionId: 10,
        snapshotMatchesRun: true,
      });
      assert.equal(r.allowed, false, `Role ${role} must be denied`);
      const resp = buildEvidenceReviewResponse({
        actor: { userId: 2, role, isExcluded: false },
        sessionId: 10,
        input: null,
        snapshotMatchesRun: true,
      });
      assert.equal(resp.ok, false);
      if (!resp.ok) assert.equal(resp.status, 403);
    }
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
      const r = resolveEvidenceReviewAccess({
        actor: { userId: 3, role, isExcluded: false },
        sessionId: 10,
        snapshotMatchesRun: true,
      });
      assert.equal(r.allowed, true);
      const incomplete = buildEvidenceReviewResponse({
        actor: { userId: 3, role, isExcluded: false },
        sessionId: 10,
        input: null,
        snapshotMatchesRun: false,
      });
      assert.equal(incomplete.ok, false);
      if (!incomplete.ok) assert.equal(incomplete.code, "SNAPSHOT_INCOMPLETE");
    }
  });

  check("buildReview: multiline range (line–lineEnd) preserved distinctly from seq", () => {
    const input: ReviewInput = {
      source: {
        sessionId: 1,
        transcriptId: 1,
        transcriptVersion: 1,
        runKey: "unit-line-range",
        segments: [
          { segmentSeq: 1, text: "Baris pertama dan kedua digabung.", line: 49, lineEnd: 51 },
        ],
      },
      s1: {
        sessionId: 1,
        transcriptId: 1,
        transcriptVersion: 1,
        coverage: { totalSourceSegments: 1, processedSegments: 1 },
        segmentOutcomes: [{ segmentSeq: 1, status: "REVIEW_REQUIRED", findings: [] }],
        reconciledThemes: [],
      },
      s2: {
        sessionId: 1,
        transcriptId: 1,
        transcriptVersion: 1,
        sourceLock: { sessionId: 1, transcriptId: 1, transcriptVersion: 1 },
        sourceCoverage: { totalSegments: 1, scannedSegments: 1 },
        verificationsDetailed: [],
        missedSegmentsReviewed: [{ segmentSeq: 1 }],
      },
      context: { foundationSnapshot: false, minN: 5, itemData: "ABSENT" },
    };
    const out = buildReview(
      {
        role: "ADMIN",
        grantedForSession: 1,
        canViewUnredactedQuotes: true,
        sessionAllowed: true,
        snapshotMatchesRun: true,
      },
      input
    );
    assert.ok(out);
    assert.equal(out.rows[0].seq, 1);
    assert.equal(out.rows[0].line, "49–51");
    assert.equal(out.rows[0].category, "EMPTY");
    assert.equal(out.rows[0].flagged, true);
    assert.equal(out.rows[0].logged, true);
  });

  if (process.env.REQUIRE_REVIEW_FIXTURES === "1" || A_DIR || B_DIR || HASH_PATH) {
    assert.ok(A_DIR && B_DIR && HASH_PATH, "Kedua sumber simulasi dan daftar hash wajib diisi bersama.");
  }
  if (A_DIR && B_DIR) {
    let totalRangeMappings = 0;
    let totalSpecificMappings = 0;

    for (const id of [9003, 9004]) {
      check(`Fixture session ${id}: counts, line!=id guard, reverse order, trotoar/context`, () => {
        const s1 = readFixture("A", id, "SYSTEM1_BARU");
        const s2B = readFixture("B", id, "SYSTEM2_KONDISI_B");
        const s2A = readFixture("A", id, "SYSTEM2_BARU");
        const segs = readFixture("A", id, "PETA_SUMBER_BARU");
        const input: ReviewInput = {
          s1,
          s2: s2B,
          context: { foundationSnapshot: true, itemData: "AVAILABLE", minN: 5 },
          source: {
            sessionId: id,
            transcriptId: id,
            transcriptVersion: 1,
            runKey: `test-${id}`,
            segments: segs,
          },
        };
        const resp = buildEvidenceReviewResponse({
          actor: { userId: 9, role: "ADMIN", isExcluded: false },
          sessionId: id,
          input,
          snapshotMatchesRun: true,
        });
        assert.equal(resp.ok, true);
        if (!resp.ok) return;
        const model = resp.data;
        const counts = reviewFilters.map(([, fn]) => model.rows.filter(fn).length);
        assert.deepEqual(
          counts,
          id === 9003 ? [58, 34, 21, 3, 0, 19, 34, 23, 38] : [55, 26, 21, 8, 0, 16, 26, 28, 31]
        );
        const ranges = model.topics.filter((t) => t.context.includes("rentang")).length;
        const specifics = model.topics.filter((t) => /\bQ(?:[1-9]|1\d|2[0-5])\b/.test(t.context)).length;
        totalRangeMappings += ranges;
        totalSpecificMappings += specifics;
        assert.equal(ranges, id === 9003 ? 6 : 8);

        // Historical run without survey must NOT display percentages
        const hist = buildEvidenceReviewResponse({
          actor: { userId: 9, role: "SUPER_ADMIN", isExcluded: false },
          sessionId: id,
          input: { ...input, s2: s2A, context: { ...input.context, foundationSnapshot: false } },
          snapshotMatchesRun: true,
        });
        assert.equal(hist.ok, true);
        if (hist.ok) assert.ok(hist.data.topics.every((t) => !t.context.includes("%")));

        // Mixed ID / wrong quote / forged permission rejected
        const forged = buildReview(
          {
            role: "ADMIN",
            grantedForSession: id + 1,
            canViewUnredactedQuotes: true,
            sessionAllowed: true,
            snapshotMatchesRun: true,
          },
          input
        );
        assert.equal(forged, null);

        if (id === 9004) {
          const trotoar = model.rows.filter((r) => r.text.toLowerCase().includes("trotoar"));
          assert.ok(trotoar.length >= 1, "trotoar segment must be searchable in 9004");
          for (const tr of trotoar) {
            assert.doesNotMatch(tr.labels.join(" "), /kecelakaan/i);
          }
          const exact = (kw:string) => model.rows.filter(r => r.text.toLowerCase().includes(kw)).map(r => r.seq);
          assert.deepEqual(exact("trotoar"), [50]);
          assert.deepEqual(model.rows.slice(48,51).map(r => r.seq), [49,50,51]);
          assert.deepEqual(exact("ruang konsultasi"), [32,33,34]);
          assert.deepEqual(exact("slip gaji"), [42]);
          assert.deepEqual(exact("selesai supervisi"), [24]);
          assert.deepEqual(exact("disupervisi"), [22]);
          assert.deepEqual(exact("waktu supervisi"), []);
          assert.deepEqual(exact("penjelasan gaji"), []);
        }
      });
    }

    check("Condition Q mapping totals: 14 range mappings, 10 specific item mappings", () => {
      assert.equal(totalRangeMappings, 14);
      assert.equal(totalSpecificMappings, 10);
    });
  } else {
    console.log("INFO: FGD_FIXTURE_A/B not set; skipped external fixture checks.");
  }

  console.log(`${A_DIR && B_DIR ? "FIXTURES_PASS" : "CORE_ONLY"} (${passed} test groups)`);
}

runAll();
