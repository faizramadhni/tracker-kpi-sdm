# LAPORAN PENYELESAIAN TAHAP 3 — SYSTEM 2
## Deep Analysis, Evidence Verification, Root Cause Analysis, dan Triangulasi Data FGD

**Status:** Selesai & Terverifikasi (Non-MySQL). Fitur tetap ter-gate oleh `ai_two_layer_enabled = '0'` (nonaktif default).  
**Batasan yang Dijaga:** System 1 tidak diubah/dihapus, CSI/KPI tidak diubah, tidak ada keputusan kepegawaian otomatis, dan tidak ada angka triangulasi fiktif.

---

## 1. Arsitektur System 2
Pipeline System 2 dibangun sebagai lapisan verifikasi dan penalaran mendalam yang terpisah secara modular:
- **Prompt System 2:** [src/lib/fgd-system2-prompts.ts](../src/lib/fgd-system2-prompts.ts)
- **Validator Ketat & Anti-Confirmation-Bias:** [src/lib/fgd-system2-validator.ts](../src/lib/fgd-system2-validator.ts)
- **Konteks Triangulasi CSI/KPI Agregat:** [src/lib/fgd-system2-triangulation.ts](../src/lib/fgd-system2-triangulation.ts)
- **Rekonsiliator 8 Tahapan Wajib:** [src/lib/fgd-system2-reconciler.ts](../src/lib/fgd-system2-reconciler.ts)
- **Worker Pipeline Asinkron:** [src/lib/fgd-system2-pipeline.ts](../src/lib/fgd-system2-pipeline.ts)
- **API Trigger & Human Decision Gate:** [src/app/api/fgd/analysis-runs/[id]/system2/route.ts](../src/app/api/fgd/analysis-runs/[id]/system2/route.ts) & [src/app/api/fgd/analysis-runs/[id]/route.ts](../src/app/api/fgd/analysis-runs/[id]/route.ts)

## 2. Alur Verifikasi Hipotesis
1. System 2 membaca hasil `RECONCILED` dari `fgd_system1_findings` sebagai **hipotesis awal yang harus diuji**, bukan fakta otomatis.
2. Setiap hipotesis diuji terhadap segmen transkrip sumber dan diberi status: `TERVERIFIKASI`, `TERBANTAH`, `PARSIAL`, atau `PERLU_DATA_TAMBAHAN`.
3. Validator `validateSystem2Output()` menerapkan *anti-confirmation-bias guard*: status `TERVERIFIKASI` diturunkan otomatis menjadi `PARSIAL` atau `PERLU_DATA_TAMBAHAN` bila hanya bertumpu pada 1 kutipan lemah atau tanpa kutipan valid, dan `TERBANTAH` diturunkan bila tidak ada kutipan penyangkal yang lolos *exact substring check*.

## 3. Mekanisme Pemeriksaan Ulang Sumber
- `runSystem2Worker()` membaca seluruh segmen dari `fgd_transcript_segments` secara bertahap (`buildTranscriptChunks`, default 40 segmen/batch, overlap 3 segmen) agar konteks sebelum/sesudah kutipan ikut diperiksa.
- Jika ditemukan tema penting yang terlewat System 1, System 2 menyimpannya sebagai `origin_layer = 'SYSTEM_2_NEW'` (`system1_finding_id = NULL`).

## 4. Mekanisme Pencarian Bukti Penyangkal
- Prompt memerintahkan pencarian dua arah: `supporting_evidence` dan `contradicting_evidence` (serta `contextual_evidence`).
- Seluruh kutipan wajib lolos *exact substring verification* terhadap `fgd_transcript_segments` dan disimpan terpisah pada `supporting_evidence_json`, `contradicting_evidence_json`, dan `contextual_evidence_json`.

## 5. Mekanisme Root Cause Analysis (RCA)
- Struktur `System2RcaResult` memisahkan `symptoms`, `causalFactors` (masing-masing ditandai `DIDUKUNG_BUKTI` atau `HIPOTESIS`), `potentialRootCauses` (boleh lebih dari satu alternatif), `certaintyStatus` (`TERIDENTIFIKASI` | `BELUM_DAPAT_DIPASTIKAN`), serta `isSdmAuthority` + `nonSdmAuthorityNote`.

## 6. Analisis Hubungan Antar-Aspek
- Menggunakan kode resmi `O, P, K, L, B, N, X` dalam `crossDimensions` dan membedakan `EKSPLISIT_FGD`, `POLA_BUKTI`, dan `BELUM_DAPAT_DISIMPULKAN` tanpa klaim kausalitas statistik.

## 7. Mekanisme Triangulasi
- `buildCsiTriangulationContext()` hanya membaca agregat resmi (`survey_aggregate_results` + `computeOfficialKpiSummary()`), tanpa menyentuh data individu.
- Status triangulasi: `MENGUATKAN`, `TIDAK_KONSISTEN`, `NETRAL`, atau `BELUM_DAPAT_DINILAI`.
- Bila data survei/KPI tidak tersedia (`hasData === false`), validator memaksa status `BELUM_DAPAT_DINILAI` dan System 2 tetap menyelesaikan analisis berbasis FGD.

## 8. Mekanisme Rekomendasi
- Setiap item rekomendasi terstruktur dengan `recommendationId`, `horizon` (`QUICK_WIN`, `PROSES_KEBIJAKAN`, `JANGKA_MENENGAH`, `STRATEGIS`), `action`, `goal`, `responsibleParty`, `isSdmAuthority`, `priority`, `urgency`, `riskIfIgnored`, `successIndicator`, dan `additionalDataNeeded`.
- Rekomendasi yang mengarah pada keputusan kepegawaian otomatis (`PHK`, `sanksi disiplin`, `promosi/mutasi individu`) ditolak oleh validator.

## 9. Struktur Database Tambahan
- Perluasan aditif pada `fgd_system2_verifications` (`hypothesis_id`, `system1_finding_id`, `origin_layer`, `idempotency_key`, `contextual_evidence_json`, `source_segment_refs_json`, `verification_reason`, `limitation_notes`, `rca_json`, `cross_dimension_json`, `triangulation_status`, `triangulation_json`, `recommendations_json`, `evidence_recheck_flagged`).
- Tabel baru `fgd_system2_review_logs` untuk mencatat riwayat Human Decision Gate (`reviewer_id`, `reviewer_name`, `previous_status`, `new_status`, `review_notes`, `flagged_recheck`, `created_at`).

## 10. Hubungan dengan System 1
- Hasil `fgd_system1_findings` tidak pernah dihapus atau dimodifikasi oleh System 2; setiap verifikasi menautkan `system1_finding_id` dan `run_id` sehingga perbandingannya dapat ditelusuri utuh.

## 11. Checkpoint dan Recovery
- `runSystem2Worker()` menggunakan `tryAcquireRunLock()`, membuat checkpoint berstatus `stage = 'SYSTEM_2'` pada `fgd_analysis_checkpoints`, memperbarui heartbeat, dan menyimpan hasil verifikasi secara idempoten (`INSERT IGNORE` dengan `uq_fgd_s2_run_key`).
- `reconcileSystem2Results()` menolak penyelesaian jika 8 tahapan wajib (`MANDATORY_SYSTEM2_STAGES`) belum lengkap, dan otomatis menurunkan status `TERVERIFIKASI` menjadi `PARSIAL` bila batch berikutnya menemukan bukti penyangkal.

## 12. Human Decision Gate
- Semua hasil System 2 berstatus awal `DRAF`.
- Endpoint `PATCH /api/fgd/analysis-runs/[id]` mendukung `action: "review_s2"` untuk mengubah status (`DRAF`, `DISETUJUI`, `DIKOREKSI`, `DITOLAK`), menandai `evidence_recheck_flagged`, menyunting RCA/rekomendasi, serta mencatat log di `fgd_system2_review_logs`.

## 13. Daftar File Baru
1. [src/lib/fgd-system2-prompts.ts](../src/lib/fgd-system2-prompts.ts)
2. [src/lib/fgd-system2-validator.ts](../src/lib/fgd-system2-validator.ts)
3. [src/lib/fgd-system2-triangulation.ts](../src/lib/fgd-system2-triangulation.ts)
4. [src/lib/fgd-system2-reconciler.ts](../src/lib/fgd-system2-reconciler.ts)
5. [src/lib/fgd-system2-pipeline.ts](../src/lib/fgd-system2-pipeline.ts)
6. [src/app/api/fgd/analysis-runs/[id]/system2/route.ts](../src/app/api/fgd/analysis-runs/[id]/system2/route.ts)
7. [tests/fgd-system2.test.ts](../tests/fgd-system2.test.ts)
8. [docs/FGD_AI_UPGRADE_PHASE_3_SYSTEM_2.md](../docs/FGD_AI_UPGRADE_PHASE_3_SYSTEM_2.md)

## 14. Daftar File Lama yang Berubah
1. [src/lib/fgd-ai-v2-ddl.ts](../src/lib/fgd-ai-v2-ddl.ts) — Penambahan kolom System 2 & tabel `fgd_system2_review_logs`.
2. [src/lib/db.ts](../src/lib/db.ts) — `ensureColumn` aditif untuk kolom baru `fgd_system2_verifications`.
3. [src/lib/fgd-ai-v2-types.ts](../src/lib/fgd-ai-v2-types.ts) — Tipe `System2VerificationItem`, `System2RcaResult`, `System2TriangulationResult`, `System2RecommendationItem`, dll.
4. [src/app/api/fgd/analysis-runs/[id]/route.ts](../src/app/api/fgd/analysis-runs/[id]/route.ts) — Pengembalian `system2Verifications` & `reviewLogs` pada `GET`, serta aksi `review_s2` pada `PATCH`.
5. [tests/fgd-phase1-foundation.test.ts](../tests/fgd-phase1-foundation.test.ts) — Penyesuaian jumlah tabel DDL dari `4` menjadi `5`.

## 15. Hasil Pengujian
- `tsc --noEmit`: **Lulus (0 error)**.
- `next build`: **Lulus (`exit code 0`, 56/56 halaman)**.
- Unit test non-MySQL: **53 / 53 lulus** (termasuk seluruh 22 skenario uji System 2 pada `tests/fgd-system2.test.ts`).
- Uji MySQL live: **BELUM DIVERIFIKASI** di mesin lokal (tidak ada MySQL/Docker lokal).

## 16. Risiko Tersisa
1. Pengujian eksekusi worker `runSystem2Worker()` end-to-end terhadap MySQL nyata & provider LLM eksternal masih menunggu lingkungan staging/produksi.
2. Antarmuka UI khusus untuk meninjau hasil System 1 vs System 2 & Human Decision Gate (`review_s2`) disiapkan untuk tahap integrasi UI akhir.

## 17. Contoh Hasil Analisis Menggunakan Transkrip Uji Anonim
Pada fixture uji teranonimkan (`tests/fgd-system2.test.ts`):
- **H-1 (`Beban Administrasi Laporan`):** Status `PARSIAL` (terbukti pada segmen `#1`, terbantah untuk konteks unit SMP pada segmen `#2`, konteks pelatihan di segmen `#3`), RCA `TERIDENTIFIKASI` (`Peluncuran sistem tanpa pelatihan dan panduan unit`), Hubungan `K -> P` (`POLA_BUKTI`), Triangulasi `MENGUATKAN`, Rekomendasi `QUICK_WIN` oleh `Bidang SDM & IT`, Status Review: `DRAF`.
- **H-2 (`Klaim Terbantah`):** Status `TERBANTAH` berdasarkan kutipan penyangkal segmen `#2`, Triangulasi `TIDAK_KONSISTEN`.
- **H-NEW-1 (`Akses Jalan Gedung Baru`, `SYSTEM_2_NEW`):** Status `TERVERIFIKASI` (2 kutipan segmen `#4`), `isSdmAuthority: false` (eskalasi ke `Bagian Sarana Prasarana`).

## 18. Rekomendasi Kesiapan Tahap Integrasi Akhir
**SIAP UNTUK TAHAP INTEGRASI AKHIR (UI & Uji Staging).** Seluruh backend dua lapisan (Fondasi Tahap 1, System 1 Tahap 2, System 2 Tahap 3, dan Human Decision Gate API) telah lengkap, teruji pada level unit/build, dan aman di-deploy dengan `ai_two_layer_enabled = '0'`.
