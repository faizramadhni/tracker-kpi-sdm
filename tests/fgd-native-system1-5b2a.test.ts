/**
 * Tahap 5B.2A Open Regression & 4-Metric Evaluation Tests.
 * Preserves legacy tests/fgd-native-system1.test.ts and tests/audit-5b1-runner.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { classifySegmentNative } from "../src/lib/fgd-native-classifier";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";

test("5B.2A Regression (U39, U12, E50): fixes meaning inversions without breaking dual clauses", () => {
  // U39: Minangkabau "Ndak ado masalah jo tunjangan, tapi pembagian karajo alun adil."
  const u39 = classifySegmentNative(
    1,
    "Ndak ado masalah jo tunjangan, tapi pembagian karajo alun adil."
  );
  assert.equal(
    u39.findings.some((f) => f.aspectCode === "B" && f.statementType === "PROBLEM"),
    false,
    "U39 must not mark tunjangan as PROBLEM"
  );
  assert.equal(
    u39.findings.some((f) => f.aspectCode === "P" && f.statementType === "PROBLEM"),
    true,
    "U39 must keep pembagian karajo alun adil as P:PROBLEM"
  );

  // U12: "Uang transport belum mencukupi, sedangkan pembayaran gaji pokok selalu tepat waktu dan memuaskan."
  const u12 = runNativeSystem1({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    segments: [
      {
        seq: 1,
        text: "Uang transport belum mencukupi, sedangkan pembayaran gaji pokok selalu tepat waktu dan memuaskan.",
      },
    ],
  });
  const b02 = u12.reconciledThemes.find((t) => t.canonicalTopicId === "B-02");
  const b01 = u12.reconciledThemes.find((t) => t.canonicalTopicId === "B-01");
  assert.equal(b02?.statementTypes.includes("PROBLEM"), true, "U12 B-02 must include PROBLEM");
  assert.equal(b01?.statementTypes.includes("POSITIVE"), true, "U12 B-01 must include POSITIVE");

  // E50: "Loyalitas tim terjaga meski menghadapi banyak kendala."
  const e50 = classifySegmentNative(1, "Loyalitas tim terjaga meski menghadapi banyak kendala.");
  assert.equal(e50.findings[0]?.aspectCode, "N");
  assert.equal(e50.findings[0]?.statementType, "POSITIVE");
});

test("5B.2A Open Regression (R01-R14): object-direction-clause verification & meaning preservation", () => {
  // R01: Ndak ado masalah jo tunjangan.
  const r01 = classifySegmentNative(1, "Ndak ado masalah jo tunjangan.");
  assert.equal(r01.findings.some((f) => f.statementType === "PROBLEM"), false);

  // R02: Ado masalah jo tunjangan.
  const r02 = classifySegmentNative(2, "Ado masalah jo tunjangan.");
  assert.equal(r02.findings.some((f) => f.aspectCode === "B" && f.statementType === "PROBLEM"), true);

  // R03: Tunjangan alun cair, tapi pembagian karajo lah adil.
  const r03 = classifySegmentNative(3, "Tunjangan alun cair, tapi pembagian karajo lah adil.");
  assert.equal(r03.findings.some((f) => f.aspectCode === "B" && f.statementType === "PROBLEM"), true);
  assert.equal(r03.findings.some((f) => f.aspectCode === "P" && f.statementType === "POSITIVE"), true);

  // R04 & R05: Object-level direction check (identical Aspect:Type sets, opposite objects!)
  const r04 = classifySegmentNative(4, "Gaji pokok tepat waktu, sedangkan uang transport belum cukup.");
  const r05 = classifySegmentNative(5, "Uang transport sudah cukup, sedangkan gaji pokok sering terlambat.");

  assert.equal(
    r04.findings.some((f) => f.canonicalTopicId === "B-01" && f.statementType === "POSITIVE"),
    true,
    "R04 B-01 gaji pokok must be POSITIVE"
  );
  assert.equal(
    r04.findings.some((f) => f.canonicalTopicId === "B-02" && f.statementType === "PROBLEM"),
    true,
    "R04 B-02 uang transport must be PROBLEM"
  );
  assert.equal(
    r05.findings.some((f) => f.canonicalTopicId === "B-02" && f.statementType === "POSITIVE"),
    true,
    "R05 B-02 uang transport must be POSITIVE"
  );
  assert.equal(
    r05.findings.some((f) => f.canonicalTopicId === "B-01" && f.statementType === "PROBLEM"),
    true,
    "R05 B-01 gaji pokok must be PROBLEM"
  );

  // R06: Meski ada kendala, tim tetap berjuang agar program yayasan berhasil.
  const r06 = classifySegmentNative(6, "Meski ada kendala, tim tetap berjuang agar program yayasan berhasil.");
  assert.equal(r06.findings.some((f) => f.statementType === "POSITIVE"), true);
  assert.equal(r06.findings.some((f) => f.statementType === "PROBLEM"), false);

  // R07: Komitmen tim mulai melemah meski dukungan sudah tersedia.
  const r07 = classifySegmentNative(7, "Komitmen tim mulai melemah meski dukungan sudah tersedia.");
  assert.equal(r07.findings.some((f) => f.aspectCode === "N" && f.statementType === "PROBLEM"), true);

  // R08: Saya yakin yayasan ini akan semakin maju beberapa tahun lagi.
  const r08 = classifySegmentNative(8, "Saya yakin yayasan ini akan semakin maju beberapa tahun lagi.");
  assert.equal(r08.findings.some((f) => f.aspectCode === "N"), true);

  // R09: Saya bangga menyebut tempat kerja saya kepada keluarga. (Q3 Org pride, NOT N Q23)
  const r09 = classifySegmentNative(9, "Saya bangga menyebut tempat kerja saya kepada keluarga.");
  assert.equal(r09.findings.some((f) => f.aspectCode === "O"), true);
  assert.equal(r09.findings.some((f) => f.aspectCode === "N"), false);

  // R10: Saat target yayasan terancam gagal, yang terus berusaha hanya segelintir orang.
  const r10 = classifySegmentNative(10, "Saat target yayasan terancam gagal, yang terus berusaha hanya segelintir orang.");
  assert.equal(r10.findings.some((f) => f.aspectCode === "N"), true);
  assert.equal(r10.status, "REVIEW_REQUIRED");

  // R11: Kita mengajarkan kejujuran tetapi laporan sering dibuat seolah semuanya selesai.
  const r11 = classifySegmentNative(11, "Kita mengajarkan kejujuran tetapi laporan sering dibuat seolah semuanya selesai.");
  assert.equal(r11.findings.some((f) => f.aspectCode === "N"), true);

  // R12: Ruang pelatihan PINTAR terlalu panas. (Physical room L, NOT N-02 values)
  const r12 = classifySegmentNative(12, "Ruang pelatihan PINTAR terlalu panas.");
  assert.equal(r12.findings.some((f) => f.aspectCode === "L" && f.statementType === "PROBLEM"), true);
  assert.equal(r12.findings.some((f) => f.aspectCode === "N"), false);

  // R13: Saya belum tahu apakah kebijakan tunjangan yang baru lebih baik.
  const r13 = classifySegmentNative(13, "Saya belum tahu apakah kebijakan tunjangan yang baru lebih baik.");
  assert.equal(r13.findings.some((f) => f.statementType === "UNCERTAIN"), true);
  assert.equal(r13.findings.some((f) => f.statementType === "POSITIVE"), false);

  // R14: Dulu insentif terlambat. Sejak September selalu tepat waktu.
  const r14 = classifySegmentNative(14, "Dulu insentif terlambat. Sejak September selalu tepat waktu.");
  assert.equal(r14.findings.some((f) => f.statementType === "PROBLEM"), true);
  assert.equal(r14.findings.some((f) => f.statementType === "POSITIVE"), true);
});

test("5B.2A Repetition & Full Transcript: 20x identical utterance keeps consolidated topic count and exact quotes", () => {
  const single = splitTranscriptSegments("Pembayaran uang makan sering terlambat.");
  const repeated = splitTranscriptSegments(
    Array.from({ length: 20 }, () => "Pembayaran uang makan sering terlambat.").join(" ")
  );

  const s1Single = runNativeSystem1({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    segments: single,
  });
  const s1Repeat = runNativeSystem1({
    sessionId: 1,
    transcriptId: 2,
    transcriptVersion: 1,
    segments: repeated,
  });

  assert.equal(s1Single.reconciledThemes.length, s1Repeat.reconciledThemes.length);
  assert.equal(s1Repeat.coverage.invalidEvidenceCount, 0);
});
