import test from "node:test";
import assert from "node:assert/strict";
import { validateSystem1Output } from "../src/lib/fgd-system1-validator";
import { reconcileSystem1Chunks } from "../src/lib/fgd-system1-reconciler";
import { buildTranscriptChunks } from "../src/lib/fgd-ai-v2-foundation";
import { runAiDraftPipeline } from "../src/lib/ai-draft";

const SAMPLE_SEGMENTS = [
  {
    seq: 1,
    text: "Beban administrasi laporan harian sangat menyita waktu mengajar kami di kelas sehingga persiapan materi sering tergesa.",
  },
  {
    seq: 2,
    text: "Namun sebagian rekan merasa format laporan yang baru justru membantu memantau target mingguan dengan lebih rapi.",
  },
  {
    seq: 3,
    text: "Kami berharap ada penyederhanaan formulir laporan dan pelatihan penggunaan sistem agar tidak perlu lembur.",
  },
  {
    seq: 4,
    text: "Terkait tunjangan kinerja, mekanisme penilaiannya dirasa kurang transparan karena indikatornya belum disosialisasikan.",
  },
  {
    seq: 5,
    text: "Meskipun begitu, kami tetap berkomitmen menjaga nilai PINTAR dan visi dakwah yayasan dalam mendidik siswa.",
  },
  {
    seq: 6,
    text: "Untuk parkir kendaraan di gedung baru masih sering kehujanan karena belum ada kanopi.",
  },
];

test("System 1 (1-5): detects themes, O/P/K/L/B/N/X + dual aspects, exact substring quotes, and rejects hallucinated quotes & prohibited claims", () => {
  const raw = JSON.stringify([
    {
      theme_title: "Beban Administrasi Laporan",
      subtheme: "Duplikasi input laporan harian",
      dimension_code: "P",
      secondary_dimension: "K",
      is_sdm_authority: true,
      issue_description: "Pengisian laporan harian menyita waktu persiapan mengajar.",
      employee_experience: "Persiapan materi sering tergesa karena menyusun laporan.",
      expressed_expectation: "Penyederhanaan formulir dan pelatihan sistem.",
      proposed_improvement: "Sederhanakan form laporan harian.",
      preliminary_hypothesis: "Kompleksitas administrasi berpotensi menurunkan kepuasan pada aspek pekerjaan.",
      evidence_quotes: [
        {
          segment_seq: 1,
          quote_text: "Beban administrasi laporan harian sangat menyita waktu mengajar kami di kelas",
        },
      ],
      contradicting_quotes: [
        {
          segment_seq: 2,
          quote_text: "format laporan yang baru justru membantu memantau target mingguan dengan lebih rapi",
        },
      ],
      evidence_strength: "KUAT",
      analytical_confidence: "TINGGI",
      uncertainty_notes: "Perlu verifikasi apakah terjadi di semua unit atau unit tertentu.",
      discussion_depth: "TINGGI",
    },
    {
      theme_title: "Kutipan Fiktif",
      dimension_code: "O",
      issue_description: "Contoh temuan dengan kutipan karangan.",
      evidence_quotes: [
        { segment_seq: 1, quote_text: "Kalimat ini sama sekali tidak ada di transkrip" },
      ],
    },
    {
      theme_title: "Aspek Tidak Valid",
      dimension_code: "Z",
      issue_description: "Kode aspek di luar O/P/K/L/B/N/X.",
      evidence_quotes: [
        { segment_seq: 4, quote_text: "mekanisme penilaiannya dirasa kurang transparan" },
      ],
    },
    {
      theme_title: "Klaim Prevalensi Terlarang",
      dimension_code: "B",
      issue_description: "Sebanyak 15 pegawai mengeluh tentang tunjangan.",
      evidence_quotes: [
        { segment_seq: 4, quote_text: "mekanisme penilaiannya dirasa kurang transparan" },
      ],
    },
    {
      theme_title: "Fasilitas Parkir Gedung Baru",
      dimension_code: "L",
      issue_description: "Area parkir belum memiliki kanopi.",
      evidence_quotes: [
        { segment_seq: 6, quote_text: "parkir kendaraan di gedung baru masih sering kehujanan" },
      ],
      evidence_strength: "SEDANG",
      analytical_confidence: "TINGGI",
      discussion_depth: "RENDAH",
    },
  ]);

  const res = validateSystem1Output(raw, SAMPLE_SEGMENTS);
  assert.equal(res.accepted.length, 2);
  assert.equal(res.rejected.length, 3);

  const first = res.accepted[0];
  assert.equal(first.dimensionCode, "P");
  assert.equal(first.secondaryDimension, "K");
  assert.equal(first.findingStatus, "DRAF");
  assert.equal(first.evidenceQuotes.length, 1);
  assert.equal(first.contradictingQuotes.length, 1);
  assert.deepEqual(first.sourceSegmentRefs, [1, 2]);
});

test("System 1 (6-8 & 12-16): reconciles across chunks, preserves contradictions & distinct themes, enforces 100% coverage, and picks top 3 AI priorities", () => {
  const f1Chunk0 = validateSystem1Output(
    JSON.stringify([
      {
        theme_title: "Beban Administrasi Laporan",
        dimension_code: "P",
        secondary_dimension: "K",
        issue_description: "Laporan harian menyita waktu mengajar.",
        employee_experience: "Persiapan materi tergesa.",
        expressed_expectation: "Penyederhanaan form.",
        preliminary_hypothesis: "Beban administratif memengaruhi kepuasan kerja.",
        evidence_quotes: [
          {
            segment_seq: 1,
            quote_text: "Beban administrasi laporan harian sangat menyita waktu mengajar kami di kelas",
          },
        ],
        contradicting_quotes: [
          {
            segment_seq: 2,
            quote_text: "format laporan yang baru justru membantu memantau target mingguan dengan lebih rapi",
          },
        ],
        evidence_strength: "KUAT",
        analytical_confidence: "TINGGI",
        discussion_depth: "TINGGI",
      },
    ]),
    SAMPLE_SEGMENTS
  ).accepted[0];

  const f1Chunk1 = validateSystem1Output(
    JSON.stringify([
      {
        theme_title: "Beban Administrasi Laporan",
        dimension_code: "P",
        issue_description: "Butuh pelatihan sistem laporan.",
        employee_experience: "Sering lembur karena sistem belum dipahami.",
        expressed_expectation: "Pelatihan penggunaan sistem.",
        proposed_improvement: "Adakan pelatihan sistem laporan.",
        preliminary_hypothesis: "Kurangnya pelatihan memperberat beban laporan.",
        evidence_quotes: [
          {
            segment_seq: 3,
            quote_text: "penyederhanaan formulir laporan dan pelatihan penggunaan sistem",
          },
        ],
        evidence_strength: "SEDANG",
        analytical_confidence: "SEDANG",
        discussion_depth: "SEDANG",
      },
      {
        // Distinct theme in same dimension P should NOT be merged just because both mention "Beban"
        theme_title: "Beban Jadwal Piket Tambahan",
        dimension_code: "P",
        issue_description: "Jadwal piket dirasa padat.",
        evidence_quotes: [
          {
            segment_seq: 3,
            quote_text: "agar tidak perlu lembur",
          },
        ],
        evidence_strength: "LEMAH",
        analytical_confidence: "RENDAH",
        discussion_depth: "RENDAH",
      },
    ]),
    SAMPLE_SEGMENTS
  ).accepted;

  const bTheme = validateSystem1Output(
    JSON.stringify([
      {
        theme_title: "Transparansi Tunjangan Kinerja",
        dimension_code: "B",
        issue_description: "Indikator tunjangan kinerja belum disosialisasikan.",
        employee_experience: "Penilaian dirasa kurang transparan.",
        expressed_expectation: "Sosialisasi indikator penilaian.",
        preliminary_hypothesis: "Keterbukaan indikator tunjangan berpengaruh pada persepsi keadilan.",
        evidence_quotes: [
          {
            segment_seq: 4,
            quote_text: "mekanisme penilaiannya dirasa kurang transparan karena indikatornya belum disosialisasikan",
          },
        ],
        evidence_strength: "KUAT",
        analytical_confidence: "TINGGI",
        discussion_depth: "TINGGI",
      },
    ]),
    SAMPLE_SEGMENTS
  ).accepted[0];

  const nTheme = validateSystem1Output(
    JSON.stringify([
      {
        theme_title: "Komitmen Nilai PINTAR dan Visi Dakwah",
        dimension_code: "N",
        issue_description: "Komitmen terhadap visi misi tetap terjaga.",
        employee_experience: "Menjaga nilai PINTAR dalam mendidik.",
        expressed_expectation: "Penguatan pembinaan nilai.",
        preliminary_hypothesis: "Keselarasan nilai menjadi penopang komitmen.",
        evidence_quotes: [
          {
            segment_seq: 5,
            quote_text: "berkomitmen menjaga nilai PINTAR dan visi dakwah yayasan",
          },
        ],
        evidence_strength: "SEDANG",
        analytical_confidence: "TINGGI",
        discussion_depth: "SEDANG",
      },
    ]),
    SAMPLE_SEGMENTS
  ).accepted[0];

  // Incomplete coverage MUST throw
  assert.throws(
    () =>
      reconcileSystem1Chunks({
        runId: 10,
        sessionId: 1,
        totalChunks: 3,
        completedChunkIndices: [0, 1],
        chunkFindings: [{ chunkIndex: 0, finding: f1Chunk0 }],
      }),
    /cakupan chunk belum lengkap/i
  );

  // Full coverage succeeds and reconciles properly
  const reconciled = reconcileSystem1Chunks({
    runId: 10,
    sessionId: 1,
    totalChunks: 2,
    completedChunkIndices: [0, 1],
    chunkFindings: [
      { chunkIndex: 0, finding: f1Chunk0 },
      { chunkIndex: 1, finding: f1Chunk1[0] },
      { chunkIndex: 1, finding: f1Chunk1[1] },
      { chunkIndex: 1, finding: bTheme },
      { chunkIndex: 1, finding: nTheme },
    ],
  });

  // 5 raw findings -> 4 reconciled themes (2 merged, distinct P theme preserved)
  assert.equal(reconciled.length, 4);
  const adminTheme = reconciled.find((r) => r.themeTitle === "Beban Administrasi Laporan");
  assert.ok(adminTheme);
  assert.deepEqual(adminTheme.sourceSegmentRefs, [1, 2, 3]);
  assert.equal(adminTheme.evidenceQuotes.length, 2);
  assert.equal(adminTheme.contradictingQuotes.length, 1);
  assert.equal(adminTheme.findingStatus, "DRAF");

  // Top 3 AI priorities selected, all other themes preserved
  const priorities = reconciled.filter((r) => r.isAiPriority);
  assert.equal(priorities.length, 3);
  assert.deepEqual(
    priorities.map((p) => p.aiPriorityRank).sort((a, b) => (a ?? 0) - (b ?? 0)),
    [1, 2, 3]
  );
  assert.match(priorities[0].aiPriorityRationale ?? "", /terpisah dari voting stiker/i);
});

test("System 1 (9-11): handles long multi-chunk transcripts and preserves chunk checkpoints", () => {
  const longSegments = Array.from({ length: 65 }, (_, idx) => ({
    seq: idx + 1,
    text: `Segmen panjang nomor ${idx + 1} mengenai proses kerja dan komunikasi internal unit.`,
  }));
  const chunks = buildTranscriptChunks(longSegments, { chunkSize: 20, overlap: 2 });
  assert.equal(chunks.length, 4);
  assert.equal(chunks[0].segmentEnd, 20);
  assert.equal(chunks[1].segmentStart, 19); // 2-segment overlap
  assert.equal(chunks[3].segmentEnd, 65);
});

test("System 1 (17): legacy AI draft pipeline remains 100% compatible", async () => {
  const legacyRes = await runAiDraftPipeline({
    aiDraftEnabled: true,
    provider: "openai-compatible",
    model: "gpt-4o-mini",
    apiKey: "test-key",
    segments: [{ seq: 1, text: "Koordinasi jadwal kerja perlu diperjelas antar bagian." }],
    userPrompt: "test",
    caller: async () =>
      JSON.stringify([
        {
          label_tema: "Koordinasi Jadwal",
          aspek_diusulkan: "Organisasi",
          butir_diusulkan: "Q2",
          situasi: "Jadwal belum sinkron.",
          dampak: "Keterlambatan tugas.",
          akar_masalah: "Belum ada SOP.",
          perbedaan_pendapat: "",
          kutipan_kandidat: "Koordinasi jadwal kerja perlu diperjelas antar bagian.",
          keyakinan: "SEDANG",
          keyakinan_alasan: "Disebut di segmen 1.",
          bukti: { segments: [1], cards: [] },
        },
      ]),
  });
  assert.equal(legacyRes.accepted.length, 1);
  assert.equal(legacyRes.rejected.length, 0);
});
