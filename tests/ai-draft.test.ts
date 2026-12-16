import test from "node:test";
import assert from "node:assert/strict";
import { runAiDraftPipeline, validateAiDraftOutput } from "../src/lib/ai-draft";

const SAMPLE_SEGMENTS = [
  { seq: 1, text: "[Peserta] mengeluhkan beban administrasi harian menyita waktu persiapan mengajar." },
  { seq: 2, text: "[Peserta] mengusulkan format laporan disederhanakan menjadi mingguan." },
];

test("Butir 6: AI validator rejects non-substring quote and claims without evidence", () => {
  const nonSubstring = JSON.stringify([
    {
      label_tema: "Beban Kerja",
      aspek_diusulkan: "Pekerjaan",
      butir_diusulkan: "Q5-Q10",
      situasi: "Beban tinggi",
      dampak: "Lelah",
      akar_masalah: "Administrasi ganda",
      perbedaan_pendapat: "",
      kutipan_kandidat: "Kutipan ini dikarang sendiri oleh AI.",
      keyakinan: "SEDANG",
      keyakinan_alasan: "1 segmen",
      bukti: { segments: [1], cards: [] },
    },
  ]);
  const res1 = validateAiDraftOutput(nonSubstring, SAMPLE_SEGMENTS);
  assert.equal(res1.accepted.length, 0);
  assert.equal(res1.rejected.length, 1);
  assert.ok(res1.rejected[0].reason.includes("substring persis"));

  const noEvidence = JSON.stringify([
    {
      label_tema: "Beban Kerja",
      aspek_diusulkan: "Pekerjaan",
      butir_diusulkan: "Q5-Q10",
      situasi: "Beban tinggi",
      dampak: "Lelah",
      akar_masalah: "Administrasi ganda",
      perbedaan_pendapat: "",
      kutipan_kandidat: "beban administrasi harian menyita waktu persiapan mengajar.",
      keyakinan: "SEDANG",
      keyakinan_alasan: "tanpa bukti",
      bukti: { segments: [999], cards: [] },
    },
  ]);
  const res2 = validateAiDraftOutput(noEvidence, SAMPLE_SEGMENTS);
  assert.equal(res2.accepted.length, 0);
  assert.equal(res2.rejected.length, 1);
  assert.ok(res2.rejected[0].reason.includes("bukti"));
});

test("Butir 6: runAiDraftPipeline never calls model when ai_draft_enabled is false, and accepts valid output when enabled", async () => {
  let called = false;
  await assert.rejects(
    () =>
      runAiDraftPipeline({
        aiDraftEnabled: false,
        provider: "openai-compatible",
        model: "gpt-4o-mini",
        apiKey: "dummy-key",
        segments: SAMPLE_SEGMENTS,
        userPrompt: "test",
        caller: async () => {
          called = true;
          return "[]";
        },
      }),
    /belum diaktifkan/
  );
  assert.equal(called, false);

  const validOut = await runAiDraftPipeline({
    aiDraftEnabled: true,
    provider: "anthropic",
    model: "claude-3-5-sonnet-latest",
    apiKey: "dummy-key",
    segments: SAMPLE_SEGMENTS,
    userPrompt: "test",
    caller: async () =>
      JSON.stringify([
        {
          label_tema: "Beban Kerja",
          aspek_diusulkan: "Pekerjaan",
          butir_diusulkan: "Q5-Q10",
          situasi: "Beban administrasi tinggi.",
          dampak: "Waktu persiapan mengajar berkurang.",
          akar_masalah: "Pelaporan harian berulang.",
          perbedaan_pendapat: "",
          kutipan_kandidat: "beban administrasi harian menyita waktu persiapan mengajar.",
          keyakinan: "TINGGI",
          keyakinan_alasan: "Didukung segmen #1 dan #2.",
          bukti: { segments: [1, 2], cards: [] },
        },
      ]),
  });
  assert.equal(validOut.accepted.length, 1);
  assert.equal(validOut.rejected.length, 0);
});
