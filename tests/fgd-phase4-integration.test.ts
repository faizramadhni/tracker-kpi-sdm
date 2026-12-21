import test from "node:test";
import assert from "node:assert/strict";
import { anonymizeTranscriptText } from "../src/lib/fgd-transcript-analyzer";
import {
  buildTranscriptChunks,
  validateTranscriptAnonymizationSafety,
} from "../src/lib/fgd-ai-v2-foundation";
import { validateSystem1Output } from "../src/lib/fgd-system1-validator";
import { reconcileSystem1Chunks } from "../src/lib/fgd-system1-reconciler";
import { validateSystem2Output } from "../src/lib/fgd-system2-validator";
import {
  MANDATORY_SYSTEM2_STAGES,
  reconcileSystem2Results,
} from "../src/lib/fgd-system2-reconciler";

test("Phase 4 E2E Quality & Privacy: anonymizes transcript, runs S1->S2, refutes wrong S1 hypothesis, and enforces exact quotes", () => {
  const rawTranscript = [
    "Budi Santoso (budi@dareliman.or.id) mengeluhkan bahwa sistem presensi baru sering lambat saat jam masuk pagi.",
    "Namun pada sesi siang, beberapa rekan menyampaikan bahwa pembaruan aplikasi pekan lalu sudah membuat proses presensi jauh lebih cepat dan stabil.",
    "Selain itu, jadwal pelatihan teknis untuk operator unit belum pernah diumumkan sejak awal semester.",
  ].join("\n");

  const { anonymizedText, maskedCount } = anonymizeTranscriptText(rawTranscript, [
    { nip: "199001012020011001", nama: "Budi Santoso", email: "budi@dareliman.or.id" },
  ]);
  assert.equal(maskedCount >= 2, true);
  assert.equal(anonymizedText.includes("budi@dareliman.or.id"), false);
  assert.equal(anonymizedText.includes("Budi Santoso"), false);

  const safety = validateTranscriptAnonymizationSafety(anonymizedText);
  assert.equal(safety.safeToSend, true);
  assert.equal(safety.hasTimestampMarkers, false);

  const segments = anonymizedText.split("\n").map((text, idx) => ({ seq: idx + 1, text }));
  const chunks = buildTranscriptChunks(segments, { chunkSize: 10, overlap: 2 });
  assert.equal(chunks.length, 1);

  // S1 produces an intentionally over-broad/wrong hypothesis that S2 must refute
  const s1Valid = validateSystem1Output(
    JSON.stringify([
      {
        theme_title: "Kinerja Aplikasi Presensi",
        dimension_code: "P",
        issue_description: "Aplikasi presensi dianggap selalu lambat sepanjang waktu.",
        employee_experience: "Sering lambat saat jam masuk pagi.",
        expressed_expectation: "Aplikasi lebih stabil.",
        preliminary_hypothesis: "Aplikasi presensi baru selalu lambat di semua kondisi.",
        evidence_quotes: [
          { segment_seq: 1, quote_text: "sistem presensi baru sering lambat saat jam masuk pagi." },
        ],
        contradicting_quotes: [
          {
            segment_seq: 2,
            quote_text: "pembaruan aplikasi pekan lalu sudah membuat proses presensi jauh lebih cepat dan stabil.",
          },
        ],
        evidence_strength: "SEDANG",
        analytical_confidence: "SEDANG",
        discussion_depth: "SEDANG",
      },
    ]),
    segments
  );
  assert.equal(s1Valid.accepted.length, 1);

  const s1Reconciled = reconcileSystem1Chunks({
    runId: 1,
    sessionId: 1,
    totalChunks: 1,
    completedChunkIndices: [0],
    chunkFindings: [{ chunkIndex: 0, finding: s1Valid.accepted[0] }],
  });
  assert.equal(s1Reconciled.length, 1);
  assert.equal(s1Reconciled[0].findingStatus, "DRAF");

  // S2 refutes the over-broad S1 hypothesis using exact contradicting quote and no triangulation data
  const s2Valid = validateSystem2Output(
    JSON.stringify([
      {
        hypothesis_id: "H-1",
        system1_finding_id: 1,
        origin_layer: "SYSTEM_1",
        aspect_code: "P",
        theme_label: "Kinerja Aplikasi Presensi",
        hypothesis_text: "Aplikasi presensi baru selalu lambat di semua kondisi.",
        verification_status: "TERBANTAH",
        evidence_strength: "KUAT",
        analytical_confidence: "TINGGI",
        supporting_evidence: [],
        contradicting_evidence: [
          {
            segment_seq: 2,
            quote_text: "pembaruan aplikasi pekan lalu sudah membuat proses presensi jauh lebih cepat dan stabil.",
          },
        ],
        contextual_evidence: [
          {
            segment_seq: 1,
            quote_text: "sistem presensi baru sering lambat saat jam masuk pagi.",
          },
        ],
        verification_reason: "Pembaruan aplikasi pekan lalu sudah mengatasi kelambatan awal.",
        triangulation: { status: "MENGUATKAN" }, // should be forced to BELUM_DAPAT_DINILAI since hasTriangulationData=false
      },
    ]),
    segments,
    false
  );

  const s2Final = reconcileSystem2Results({
    completedStages: [...MANDATORY_SYSTEM2_STAGES],
    batchItems: s2Valid.accepted,
  });

  assert.equal(s2Final.counts.refuted, 1);
  assert.equal(s2Final.items[0].verificationStatus, "TERBANTAH");
  assert.equal(s2Final.items[0].triangulation.status, "BELUM_DAPAT_DINILAI");
  assert.equal(s2Final.items[0].humanReviewStatus, "DRAF");
});
