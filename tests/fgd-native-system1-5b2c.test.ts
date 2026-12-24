/**
 * Tahap 5B.2C Open Regression Tests (8 contrast pairs = 16 cases + grouping/repetition).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { classifySegmentNative } from "../src/lib/fgd-native-classifier";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";

test("5B.2C Contrast Pairs (1-4): negation/change, object/state, expectation/complaint, org/career", () => {
  // 1. Negasi dan perubahan
  const p1a = classifySegmentNative(1, "Peran kami masih saling bertabrakan.");
  const p1b = classifySegmentNative(2, "Sejak alur baru diterapkan, peran kami tidak saling bertabrakan lagi.");
  assert.equal(p1a.findings.some((f) => f.aspectCode === "P" && f.statementType === "PROBLEM"), true);
  assert.equal(p1b.findings.some((f) => f.aspectCode === "P" && f.statementType === "POSITIVE"), true);

  // 2. Objek dan keadaan
  const p2a = classifySegmentNative(3, "Semangat tim tetap tinggi di tengah kesulitan.");
  const p2b = classifySegmentNative(4, "Semangat tim terus menurun sejak menemui kesulitan.");
  assert.equal(p2a.findings.some((f) => f.statementType === "POSITIVE"), true);
  assert.equal(p2a.findings.some((f) => f.statementType === "PROBLEM"), false);
  assert.equal(p2b.findings.some((f) => f.statementType === "PROBLEM"), true);

  // 3. Harapan dan keluhan
  const p3a = classifySegmentNative(5, "Semoga informasi tunjangan tersedia bulan depan.");
  const p3b = classifySegmentNative(6, "Informasi tunjangan sampai hari ini belum tersedia padahal sudah dijanjikan.");
  assert.equal(p3a.findings.some((f) => f.aspectCode === "B" && f.statementType === "EXPECTATION"), true);
  assert.equal(p3b.findings.some((f) => f.aspectCode === "B" && f.statementType === "PROBLEM"), true);

  // 4. Organisasi (N Q23) dan karier pribadi (K-03)
  const p4a = classifySegmentNative(7, "Saya percaya lembaga ini akan tumbuh untuk waktu yang panjang.");
  const p4b = classifySegmentNative(8, "Saya percaya tahun depan saya akan mendapat promosi.");
  assert.equal(p4a.findings.some((f) => f.aspectCode === "O" || f.aspectCode === "N"), true);
  assert.equal(p4b.findings.some((f) => f.canonicalTopicId === "K-03"), true);
  assert.equal(p4b.findings.some((f) => f.aspectCode === "N"), false);
});

test("5B.2C Contrast Pairs (5-8): values/event title, Minangkabau tu vs TU, mixed B-01/B-02, temporal/contradiction", () => {
  // 5. Penerapan nilai vs judul acara
  const p5a = classifySegmentNative(9, "Nilai jujur yang diajarkan mulai terlihat dalam pengelolaan kas.");
  const p5b = classifySegmentNative(10, "Acara pengenalan budaya kerja diundur karena ruangan penuh.");
  assert.equal(p5a.findings.some((f) => f.aspectCode === "N" && f.statementType === "POSITIVE"), true);
  assert.equal(p5b.findings.some((f) => f.aspectCode === "N"), false);

  // 6. Kata tunjuk Minangkabau "tu" vs singkatan "TU"
  const p6a = classifySegmentNative(11, "Aturan tu baru dibagikan sesudah mulai berlaku.");
  const p6b = classifySegmentNative(12, "Staf TU kesulitan akibat pekerjaan administrasi berulang.");
  assert.equal(p6a.findings.some((f) => f.canonicalTopicId === "O-01"), true);
  assert.equal(p6a.findings.some((f) => f.canonicalTopicId === "P-04"), false);
  assert.equal(p6b.findings.some((f) => f.canonicalTopicId === "P-04" && f.statementType === "PROBLEM"), true);

  // 7. Masalah dan pujian campuran (tunjangan B-02 vs gaji B-01)
  const p7a = classifySegmentNative(13, "Tunjangan sudah memadai, gaji sering terlambat.");
  const p7b = classifySegmentNative(14, "Tunjangan belum memadai, gaji selalu tepat waktu.");
  assert.equal(p7a.findings.some((f) => f.canonicalTopicId === "B-02" && f.statementType === "POSITIVE"), true);
  assert.equal(p7a.findings.some((f) => f.canonicalTopicId === "B-01" && f.statementType === "PROBLEM"), true);
  assert.equal(p7b.findings.some((f) => f.canonicalTopicId === "B-02" && f.statementType === "PROBLEM"), true);
  assert.equal(p7b.findings.some((f) => f.canonicalTopicId === "B-01" && f.statementType === "POSITIVE"), true);

  // 8. Perubahan waktu vs kontradiksi
  const p8a = classifySegmentNative(15, "Dahulu pembagian tugas berat sebelah, sekarang lebih adil.");
  const p8b = classifySegmentNative(16, "Pembagian tugas adil. Pembagian tugas tidak adil.");
  assert.equal(p8a.findings.some((f) => f.statementType === "PROBLEM"), true);
  assert.equal(p8a.findings.some((f) => f.statementType === "POSITIVE"), true);
  const s1p8b = runNativeSystem1({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    segments: splitTranscriptSegments("Pembagian tugas adil. Pembagian tugas tidak adil."),
  });
  assert.equal(s1p8b.reconciledThemes.some((t) => t.possibleContradiction), true);
});

test("5B.2C Shared evidence group & distinct salary components: keeps B-01 and B-02 separate without inflating 20x", () => {
  const segs = [
    { seq: 1, text: "Gaji pokok sering terlambat dan tunjangan hafalan belum dibayarkan." },
  ];
  const s1 = runNativeSystem1({ sessionId: 1, transcriptId: 1, transcriptVersion: 1, segments: segs });
  const b01 = s1.reconciledThemes.find((t) => t.canonicalTopicId === "B-01");
  const b02 = s1.reconciledThemes.find((t) => t.canonicalTopicId === "B-02");
  assert.ok(b01 && b02);
  assert.deepEqual(b01.sharedEvidenceGroupIds, ["NS1-S1-C0"]);
  assert.deepEqual(b02.sharedEvidenceGroupIds, ["NS1-S1-C0"]);
});
