# LAPORAN PENYELESAIAN TAHAP 2 — SYSTEM 1
## Deteksi Awal, Klasifikasi Temuan, dan Rekonsiliasi Sesi FGD

**Status:** Selesai & Terverifikasi (Non-MySQL). Fitur tetap ter-gate oleh `ai_two_layer_enabled = '0'` (nonaktif default).  
**Batasan yang Dijaga:** System 2 belum dibangun, rumus CSI/KPI & fitur FGD lama tidak diubah, tidak ada pseudonim pembicara atau klaim prevalensi pegawai.

---

## 1. Arsitektur System 1 yang Diimplementasikan
Pipeline System 1 dipisahkan ke dalam modul-modul spesifik yang memanfaatkan fondasi Tahap 1 (`fgd_analysis_runs`, `fgd_analysis_checkpoints`, `fgd_system1_findings`, `ai-adapter-v2.ts`, `fgd-analysis-run-store.ts`):
- **Prompt & Aturan Metodologis:** [src/lib/fgd-system1-prompts.ts](../src/lib/fgd-system1-prompts.ts)
- **Validator Ketat Output & Kutipan:** [src/lib/fgd-system1-validator.ts](../src/lib/fgd-system1-validator.ts)
- **Rekonsiliator Lintas-Chunk:** [src/lib/fgd-system1-reconciler.ts](../src/lib/fgd-system1-reconciler.ts)
- **Worker Pipeline Asinkron:** [src/lib/fgd-system1-pipeline.ts](../src/lib/fgd-system1-pipeline.ts)

## 2. Alur Pemrosesan Transkrip
1. SDM mengunggah 1 transkrip lengkap via `POST /api/fgd/transcript` (tersimpan di `fgd_transcripts` + `fgd_transcript_segments`).
2. Admin memicu run baru via `POST /api/fgd/analysis-runs` (cek RBAC `ADMIN`, `fgd_session_exclusions`, feature flag `ai_two_layer_enabled = '1'`, dan `validateTranscriptAnonymizationSafety()`).
3. Endpoint membuat versi run baru + pre-populate `fgd_analysis_checkpoints`, memicu `runSystem1Worker()` secara asinkron, dan langsung mengembalikan `202 Accepted`.
4. Worker memproses setiap chunk yang belum `COMPLETED`, menyimpan temuan per chunk (`finding_scope = 'CHUNK'`), lalu setelah **100% chunk selesai**, menjalankan rekonsiliasi sesi dan menyimpan hasil akhir berstatus `DRAF` (`finding_scope = 'RECONCILED'`).

## 3. Mekanisme Chunking & Checkpoint
- `buildTranscriptChunks()` memecah segmen secara internal (default 20 segmen/chunk, overlap 2 segmen) dengan `idempotency_key` deterministik.
- `runSystem1Worker()` melewati checkpoint yang sudah `COMPLETED` (aman untuk resume pasca-kegagalan/restart).
- Jika ada chunk gagal, checkpoint ditandai `FAILED` dan run berstatus `FAILED` (tidak pernah `COMPLETED` dengan cakupan parsial).

## 4. Mekanisme Ekstraksi Tema
Setiap temuan memuat: `themeTitle`, `subtheme`, `dimensionCode`, `secondaryDimension`, `isSdmAuthority`, `issueDescription`, `employeeExperience`, `expressedExpectation`, `proposedImprovement`, `preliminaryHypothesis`, `evidenceQuotes`, `contradictingQuotes`, `sourceSegmentRefs`, `evidenceStrength`, `analyticalConfidence`, `uncertaintyNotes`, `discussionDepth`, dan `findingStatus = 'DRAF'`.

## 5. Mekanisme Klasifikasi Enam Aspek (`O, P, K, L, B, N, X`)
- Validator hanya menerima kode `O`, `P`, `K`, `L`, `B`, `N`, dan `X` (menolak kode di luar itu).
- Mendukung `secondaryDimension` (harus berbeda dari aspek utama) dan memisahkan klasifikasi aspek dari kewenangan SDM (`isSdmAuthority`).

## 6. Mekanisme Validasi Kutipan
- `verifyQuoteAgainstSegments()` di `fgd-system1-validator.ts` wajib menemukan `quote_text` sebagai **exact substring** dalam `chunkSegments` (minimal 8 karakter).
- Kutipan yang tidak ditemukan persis di segmen sumber ditolak; temuan tanpa satu pun kutipan valid ditolak.
- Klaim terlarang (menghitung jumlah pegawai, mayoritas/minoritas pegawai, atau durasi menit tanpa timestamp) ditolak oleh validator.

## 7. Mekanisme Deteksi Kontradiksi
- Prompt meminta ekstraksi pandangan berbeda/bertentangan ke array `contradicting_quotes`.
- Validator memverifikasi kutipan penyangkal dengan aturan *exact substring* yang sama dan menyimpannya pada kolom `contradicting_evidence_json` + `contradiction_flag = 1`.

## 8. Mekanisme Rekonsiliasi Antar-Chunk
- `reconcileSystem1Chunks()` menolak berjalan apabila `completedChunkIndices.size < totalChunks`.
- Menggabungkan temuan hanya jika `dimensionCode` sama dan judul identik atau memiliki Jaccard token similarity `>= 0.55` (tema berbeda dalam aspek yang sama tidak digabung paksa).
- Menggabungkan dan mendeduplikasi seluruh `evidenceQuotes`, `contradictingQuotes`, `sourceSegmentRefs`, serta variasi pengalaman/harapan/usulan.

## 9. Mekanisme Penentuan Tiga Prioritas AI
- Dihitung dari `prominenceScore` multi-faktor (`discussionDepthScore` + bobot `evidenceStrength` + bonus lintas-aspek + bonus nuansa kontradiksi), **bukan** frekuensi kata/penyebutan semata.
- Maksimal 3 temuan ditandai `isAiPriority = true` (`aiPriorityRank = 1..3`) dengan `aiPriorityRationale`.
- Seluruh temuan lain tetap disimpan utuh; endpoint `GET /api/fgd/analysis-runs/[id]` mengembalikan `reconciledFindings` terpisah dari `participantVotes` (`fgd_theme_votes`).

## 10. Struktur Data yang Disimpan
- `fgd_system1_findings` diperluas secara aditif via `ensureColumn` di `db.ts` dan `fgd-ai-v2-ddl.ts` dengan kolom: `secondary_aspect_code`, `employee_experience`, `expressed_expectation`, `proposed_improvement`, `contradicting_evidence_json`, `evidence_strength`, `analytical_confidence`, `uncertainty_notes`, `finding_status`, `finding_scope` (`CHUNK` | `RECONCILED`), `discussion_depth_score`, `is_ai_priority`, `ai_priority_rank`, `ai_priority_rationale`.

## 11. Daftar File Baru
1. [src/lib/fgd-system1-prompts.ts](../src/lib/fgd-system1-prompts.ts)
2. [src/lib/fgd-system1-validator.ts](../src/lib/fgd-system1-validator.ts)
3. [src/lib/fgd-system1-reconciler.ts](../src/lib/fgd-system1-reconciler.ts)
4. [src/lib/fgd-system1-pipeline.ts](../src/lib/fgd-system1-pipeline.ts)
5. [tests/fgd-system1.test.ts](../tests/fgd-system1.test.ts)
6. [docs/FGD_AI_UPGRADE_PHASE_2_SYSTEM_1.md](../docs/FGD_AI_UPGRADE_PHASE_2_SYSTEM_1.md)

## 12. Daftar File Lama yang Berubah
1. [src/lib/fgd-ai-v2-ddl.ts](../src/lib/fgd-ai-v2-ddl.ts) — Penambahan kolom System 1 pada `CREATE TABLE IF NOT EXISTS fgd_system1_findings`.
2. [src/lib/db.ts](../src/lib/db.ts) — `ensureColumn` aditif untuk kolom baru `fgd_system1_findings`.
3. [src/lib/fgd-ai-v2-types.ts](../src/lib/fgd-ai-v2-types.ts) — Penambahan tipe `System1CandidateFinding`, `ReconciledSystem1Finding`, `System1EvidenceQuote`.
4. [src/app/api/fgd/analysis-runs/route.ts](../src/app/api/fgd/analysis-runs/route.ts) — Trigger asinkron `runSystem1Worker()` pada `POST` (`202 Accepted`).
5. [src/app/api/fgd/analysis-runs/[id]/route.ts](../src/app/api/fgd/analysis-runs/[id]/route.ts) — Pengembalian `reconciledFindings` + `participantVotes` terpisah pada `GET`, serta trigger resume worker pada `PATCH`.

## 13. Hasil Unit Test
- **50 / 50 unit test non-MySQL lulus** (`exit code 0`), mencakup seluruh 17 skenario uji System 1 pada `tests/fgd-system1.test.ts`, 9 test Tahap 1 pada `tests/fgd-phase1-foundation.test.ts`, dan 37 test regresi modul eksisting.

## 14. Hasil TypeScript Check
- `tsc --noEmit`: **Lulus (0 error)**.

## 15. Hasil Build
- `next build` (`Next.js 15.5.29`): **Lulus (`exit code 0`, 56/56 halaman)**.

## 16. Status Integrasi MySQL
- **BELUM DIVERIFIKASI** di mesin Windows lokal (tidak ada MySQL/Docker lokal). Verifikasi skema di staging dapat dijalankan dengan `node scripts/verify-fgd-v2-mysql.mjs`.

## 17. Risiko yang Masih Tersisa
1. Kualitas keluaran JSON dari LLM nyata di produksi (saat `ai_two_layer_enabled` diaktifkan nanti) bergantung pada model yang dipilih dan ukuran chunk; disarankan uji coba awal pada 1 sesi simulasi.
2. Pengujian eksekusi worker `runSystem1Worker()` end-to-end terhadap MySQL nyata masih menunggu lingkungan staging/produksi bermysql.

## 18. Contoh Hasil Analisis dari Transkrip Uji Teranonimkan
Pada fixture uji teranonimkan (`tests/fgd-system1.test.ts`):
- **Temuan #1 (`Prioritas AI #1`):** `Beban Administrasi Laporan` | Aspek: `P` (Sekunder: `K`) | Kekuatan Bukti: `KUAT` | Keyakinan: `TINGGI` | Segmen: `[1, 2, 3]` | Bukti Pendukung: 2 kutipan (*exact substring*) | Bukti Bertentangan: 1 kutipan (`"format laporan yang baru justru membantu memantau target mingguan dengan lebih rapi"`) | Status: `DRAF`.
- **Temuan #2 (`Prioritas AI #2`):** `Transparansi Tunjangan Kinerja` | Aspek: `B` | Kekuatan Bukti: `KUAT` | Keyakinan: `TINGGI` | Segmen: `[4]` | Status: `DRAF`.
- **Temuan #3 (`Prioritas AI #3`):** `Komitmen Nilai PINTAR dan Visi Dakwah` | Aspek: `N` | Kekuatan Bukti: `SEDANG` | Keyakinan: `TINGGI` | Segmen: `[5]` | Status: `DRAF`.
- **Temuan #4 (Tersimpan, non-prioritas):** `Beban Jadwal Piket Tambahan` | Aspek: `P` | Tidak tergabung paksa dengan `Beban Administrasi Laporan` | Status: `DRAF`.

## 19. Rekomendasi Kesiapan untuk Tahap 3 (System 2)
**SIAP UNTUK TAHAP 3.** Seluruh temuan System 1 tersimpan terstruktur dengan status `DRAF`, kutipan *exact substring*, referensi segmen, bukti bertentangan, hipotesis awal, dan catatan ketidakpastian sehingga System 2 dapat langsung menguji setiap hipotesis terhadap transkrip penuh dan data CSI/KPI.
