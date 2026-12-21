import test from "node:test";
import assert from "node:assert/strict";
import { validateSystem2Output } from "../src/lib/fgd-system2-validator";
import {
  MANDATORY_SYSTEM2_STAGES,
  reconcileSystem2Results,
} from "../src/lib/fgd-system2-reconciler";
import { FGD_V2_PHASE1_TABLES_DDL } from "../src/lib/fgd-ai-v2-ddl";

const SEGMENTS = [
  {
    seq: 1,
    text: "Beban administrasi laporan harian menyita waktu persiapan mengajar di kelas.",
  },
  {
    seq: 2,
    text: "Sebaliknya di unit SMP, format laporan baru justru mempercepat rekap mingguan.",
  },
  {
    seq: 3,
    text: "Belum pernah ada pelatihan resmi untuk sistem pelaporan terbaru sejak diluncurkan.",
  },
  {
    seq: 4,
    text: "Akses jalan menuju gedung baru sering tergenang saat hujan dan perlu koordinasi dengan bagian sarana prasarana.",
  },
  {
    seq: 5,
    text: "Indikator tunjangan kinerja belum pernah disosialisasikan secara tertulis kepada pegawai.",
  },
];

test("System 2 (1-8, 10-14, 16): validates TERVERIFIKASI, TERBANTAH, PARSIAL, PERLU_DATA_TAMBAHAN, RCA, cross-aspect, triangulation & non-SDM recs", () => {
  const raw = JSON.stringify([
    {
      hypothesis_id: "H-1",
      system1_finding_id: 1,
      origin_layer: "SYSTEM_1",
      aspect_code: "P",
      theme_label: "Beban Administrasi Laporan",
      hypothesis_text: "Pelaporan harian membebani seluruh unit secara merata.",
      verification_status: "PARSIAL",
      evidence_strength: "KUAT",
      analytical_confidence: "TINGGI",
      supporting_evidence: [
        {
          segment_seq: 1,
          quote_text: "Beban administrasi laporan harian menyita waktu persiapan mengajar di kelas.",
        },
      ],
      contradicting_evidence: [
        {
          segment_seq: 2,
          quote_text: "format laporan baru justru mempercepat rekap mingguan.",
        },
      ],
      contextual_evidence: [
        {
          segment_seq: 3,
          quote_text: "Belum pernah ada pelatihan resmi untuk sistem pelaporan terbaru",
        },
      ],
      verification_reason: "Terbukti membebani di satu konteks, namun terbantah di unit SMP.",
      facts_vs_interpretation: "Fakta: tidak ada pelatihan; Interpretasi: kesenjangan keterampilan memicu beban.",
      rca: {
        symptoms: ["Persiapan mengajar tergesa"],
        causal_factors: [
          { factor: "Belum ada pelatihan sistem pelaporan", evidence_status: "DIDUKUNG_BUKTI" },
        ],
        potential_root_causes: ["Peluncuran sistem tanpa pelatihan dan panduan unit"],
        certainty_status: "TERIDENTIFIKASI",
        is_sdm_authority: true,
      },
      cross_dimensions: [
        {
          from_aspect: "K",
          to_aspect: "P",
          link_type: "POLA_BUKTI",
          explanation: "Ketiadaan pelatihan (K) memperberat pelaksanaan tugas pelaporan (P).",
        },
      ],
      triangulation: {
        status: "MENGUATKAN",
        source_label: "Survei CSI P1",
        period_label: "2026-12-09",
        indicator_definition: "CSI Pekerjaan & Pengembangan",
        comparison_notes: "Sejalan dengan skor aspek Pengembangan yang lebih rendah.",
        limitations: "Data agregat tidak membuktikan kausalitas langsung.",
      },
      recommendations: [
        {
          recommendation_id: "REC-1",
          horizon: "QUICK_WIN",
          action: "Adakan klinik pelatihan sistem pelaporan per unit.",
          goal: "Mengurangi waktu pengisian laporan.",
          responsible_party: "Bidang SDM & IT",
          is_sdm_authority: true,
          priority: "TINGGI",
          urgency: "TINGGI",
          risk_if_ignored: "Kelelahan administratif berlanjut.",
          success_indicator: "100% unit mengikuti klinik pelatihan.",
        },
      ],
    },
    {
      hypothesis_id: "H-2",
      system1_finding_id: 2,
      origin_layer: "SYSTEM_1",
      aspect_code: "P",
      theme_label: "Klaim Terbantah",
      hypothesis_text: "Sistem baru memperlambat seluruh rekap di unit SMP.",
      verification_status: "TERBANTAH",
      evidence_strength: "KUAT",
      analytical_confidence: "TINGGI",
      supporting_evidence: [],
      contradicting_evidence: [
        {
          segment_seq: 2,
          quote_text: "Sebaliknya di unit SMP, format laporan baru justru mempercepat rekap mingguan.",
        },
      ],
      rca: {
        symptoms: [],
        causal_factors: [],
        potential_root_causes: [],
        certainty_status: "BELUM_DAPAT_DIPASTIKAN",
        is_sdm_authority: true,
      },
      triangulation: { status: "TIDAK_KONSISTEN", comparison_notes: "Berbeda dengan dugaan awal." },
      recommendations: [],
    },
    {
      // Anti-confirmation-bias guard: TERVERIFIKASI with only 1 LEMAH quote must downgrade!
      hypothesis_id: "H-3",
      system1_finding_id: 3,
      origin_layer: "SYSTEM_1",
      aspect_code: "B",
      theme_label: "Sosialisasi Indikator Tunjangan",
      hypothesis_text: "Indikator tunjangan belum disosialisasikan.",
      verification_status: "TERVERIFIKASI",
      evidence_strength: "LEMAH",
      analytical_confidence: "RENDAH",
      supporting_evidence: [
        {
          segment_seq: 5,
          quote_text: "Indikator tunjangan kinerja belum pernah disosialisasikan secara tertulis",
        },
      ],
      contradicting_evidence: [],
      rca: {
        symptoms: ["Ketidakjelasan indikator"],
        causal_factors: [],
        potential_root_causes: [],
        certainty_status: "BELUM_DAPAT_DIPASTIKAN",
        is_sdm_authority: true,
      },
      triangulation: { status: "NETRAL" },
      recommendations: [],
    },
    {
      // Newly discovered by System 2 + Non-SDM authority recommendation
      hypothesis_id: "H-NEW-1",
      origin_layer: "SYSTEM_2_NEW",
      aspect_code: "L",
      theme_label: "Akses Jalan Gedung Baru",
      hypothesis_text: "Genangan akses jalan gedung baru memengaruhi kenyamanan kerja.",
      verification_status: "TERVERIFIKASI",
      evidence_strength: "KUAT",
      analytical_confidence: "TINGGI",
      supporting_evidence: [
        {
          segment_seq: 4,
          quote_text: "Akses jalan menuju gedung baru sering tergenang saat hujan",
        },
        {
          segment_seq: 4,
          quote_text: "perlu koordinasi dengan bagian sarana prasarana",
        },
      ],
      contradicting_evidence: [],
      rca: {
        symptoms: ["Genangan di akses gedung baru"],
        causal_factors: [{ factor: "Drainase belum optimal", evidence_status: "HIPOTESIS" }],
        potential_root_causes: ["Perlu kajian teknis sarana prasarana"],
        certainty_status: "TERIDENTIFIKASI",
        is_sdm_authority: false,
        non_sdm_authority_note: "Kewenangan Bagian Sarana Prasarana, bukan langsung SDM.",
      },
      recommendations: [
        {
          recommendation_id: "REC-SARPRAS",
          horizon: "PROSES_KEBIJAKAN",
          action: "Eskalasi perbaikan drainase akses gedung baru ke Bagian Sarana Prasarana.",
          goal: "Akses kerja aman dan nyaman.",
          responsible_party: "Bagian Sarana Prasarana",
          is_sdm_authority: false,
          priority: "SEDANG",
          urgency: "SEDANG",
          risk_if_ignored: "Risiko keselamatan dan ketidaknyamanan harian.",
          success_indicator: "Laporan kajian teknis drainase selesai.",
        },
        {
          // Prohibited automated HR decision -> must be rejected!
          recommendation_id: "REC-BAD",
          horizon: "QUICK_WIN",
          action: "Rekomendasi PHK dan sanksi disiplin bagi staf terkait.",
        },
      ],
    },
  ]);

  const res = validateSystem2Output(raw, SEGMENTS, true);
  assert.equal(res.accepted.length, 4);
  assert.equal(res.rejected.length, 1); // automated HR decision rejected

  assert.equal(res.accepted[0].verificationStatus, "PARSIAL");
  assert.equal(res.accepted[0].triangulation.status, "MENGUATKAN");
  assert.equal(res.accepted[0].humanReviewStatus, "DRAF");
  assert.equal(res.accepted[0].rca.certaintyStatus, "TERIDENTIFIKASI");

  assert.equal(res.accepted[1].verificationStatus, "TERBANTAH");
  assert.equal(res.accepted[1].triangulation.status, "TIDAK_KONSISTEN");
  assert.equal(res.accepted[1].rca.certaintyStatus, "BELUM_DAPAT_DIPASTIKAN");

  // Downgraded from TERVERIFIKASI -> PARSIAL because only 1 weak quote
  assert.equal(res.accepted[2].verificationStatus, "PARSIAL");

  // New theme from System 2 with non-SDM recommendation
  assert.equal(res.accepted[3].originLayer, "SYSTEM_2_NEW");
  assert.equal(res.accepted[3].system1FindingId, null);
  assert.equal(res.accepted[3].verificationStatus, "TERVERIFIKASI");
  assert.equal(res.accepted[3].recommendations.length, 1);
  assert.equal(res.accepted[3].recommendations[0].isSdmAuthority, false);
});

test("System 2 (7 & 15): rejects hallucinated quotes and forces BELUM_DAPAT_DINILAI when no triangulation data exists", () => {
  const raw = JSON.stringify([
    {
      hypothesis_id: "H-NO-DATA",
      system1_finding_id: 9,
      origin_layer: "SYSTEM_1",
      aspect_code: "O",
      theme_label: "Uji Tanpa Data Triangulasi",
      hypothesis_text: "Hipotesis uji.",
      verification_status: "TERVERIFIKASI",
      evidence_strength: "KUAT",
      supporting_evidence: [
        { segment_seq: 1, quote_text: "Kutipan ini tidak ada di segmen mana pun" },
      ],
      triangulation: { status: "MENGUATKAN" },
    },
  ]);

  const res = validateSystem2Output(raw, SEGMENTS, false);
  assert.equal(res.accepted.length, 1);
  // Zero valid supporting quotes -> downgraded to PERLU_DATA_TAMBAHAN
  assert.equal(res.accepted[0].verificationStatus, "PERLU_DATA_TAMBAHAN");
  // No triangulation data -> forced BELUM_DAPAT_DINILAI
  assert.equal(res.accepted[0].triangulation.status, "BELUM_DAPAT_DINILAI");
});

test("System 2 (17-22): enforces all 8 stages before reconciliation, merges batches, preserves System 1 & review log DDL", () => {
  const validItem = validateSystem2Output(
    JSON.stringify([
      {
        hypothesis_id: "H-1",
        system1_finding_id: 1,
        origin_layer: "SYSTEM_1",
        aspect_code: "P",
        theme_label: "Beban Administrasi",
        hypothesis_text: "Membebani seluruh unit.",
        verification_status: "TERVERIFIKASI",
        evidence_strength: "KUAT",
        supporting_evidence: [
          {
            segment_seq: 1,
            quote_text: "Beban administrasi laporan harian menyita waktu persiapan mengajar di kelas.",
          },
          {
            segment_seq: 3,
            quote_text: "Belum pernah ada pelatihan resmi untuk sistem pelaporan terbaru",
          },
        ],
      },
    ]),
    SEGMENTS,
    false
  ).accepted[0];

  const batch2Contradict = validateSystem2Output(
    JSON.stringify([
      {
        hypothesis_id: "H-1",
        system1_finding_id: 1,
        origin_layer: "SYSTEM_1",
        aspect_code: "P",
        theme_label: "Beban Administrasi",
        hypothesis_text: "Membebani seluruh unit.",
        verification_status: "TERBANTAH",
        evidence_strength: "KUAT",
        contradicting_evidence: [
          {
            segment_seq: 2,
            quote_text: "format laporan baru justru mempercepat rekap mingguan.",
          },
        ],
      },
    ]),
    SEGMENTS,
    false
  ).accepted[0];

  // Missing stages must throw
  assert.throws(
    () =>
      reconcileSystem2Results({
        completedStages: ["SOURCE_COVERAGE", "HYPOTHESIS_VERIFICATION"],
        batchItems: [validItem],
      }),
    /tahapan wajib belum selesai/i
  );

  // Full 8 stages succeeds and downgrades TERVERIFIKASI -> PARSIAL when batch 2 has contradicting evidence
  const reconciled = reconcileSystem2Results({
    completedStages: [...MANDATORY_SYSTEM2_STAGES],
    batchItems: [validItem, batch2Contradict],
  });
  assert.equal(reconciled.items.length, 1);
  assert.equal(reconciled.items[0].verificationStatus, "PARSIAL");
  assert.equal(reconciled.items[0].supportingEvidence.length, 2);
  assert.equal(reconciled.items[0].contradictingEvidence.length, 1);

  // DDL check: review log table exists and no destructive SQL
  const allSql = FGD_V2_PHASE1_TABLES_DDL.join("\n");
  assert.match(allSql, /CREATE TABLE IF NOT EXISTS fgd_system2_review_logs/i);
  assert.equal(/\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM)\b/i.test(allSql), false);
});
