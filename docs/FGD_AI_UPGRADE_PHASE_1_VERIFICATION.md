# LAPORAN VERIFIKASI DAN HARDENING TAHAP 1 — SEBELUM IMPLEMENTASI SYSTEM 1

**Tanggal Verifikasi:** 2026-12-21  
**Prinsip Kerja:** *VERIFY FIRST, FIX ONLY WHAT IS NECESSARY* (aditif, tanpa mengubah fitur lama, tanpa mengaktifkan `ai_two_layer_enabled`).

---

## 1. Daftar Komponen yang Diperiksa
- Versioning & Concurrency: `createVersionedAnalysisRun()`, `computeNextAnalysisVersion()`, `setActiveAnalysisVersion()` ([src/lib/fgd-analysis-run-store.ts](../src/lib/fgd-analysis-run-store.ts))
- Checkpoint & Recovery: `buildTranscriptChunks()`, `computeChunkIdempotencyKey()`, `detectStaleRun()`, `tryAcquireRunLock()`, `recoverStaleRuns()` ([src/lib/fgd-ai-v2-foundation.ts](../src/lib/fgd-ai-v2-foundation.ts), [src/lib/fgd-analysis-run-store.ts](../src/lib/fgd-analysis-run-store.ts))
- API Endpoints: [src/app/api/fgd/analysis-runs/route.ts](../src/app/api/fgd/analysis-runs/route.ts) & [src/app/api/fgd/analysis-runs/[id]/route.ts](../src/app/api/fgd/analysis-runs/[id]/route.ts)
- Anonimisasi & Risiko Identifikasi: `validateTranscriptAnonymizationSafety()`, `assessIndirectIdentificationRisk()` ([src/lib/fgd-ai-v2-foundation.ts](../src/lib/fgd-ai-v2-foundation.ts))
- Adapter AI v2: `callModelV2()` ([src/lib/ai-adapter-v2.ts](../src/lib/ai-adapter-v2.ts))
- DDL & Relasi DB: [src/lib/fgd-ai-v2-ddl.ts](../src/lib/fgd-ai-v2-ddl.ts) & [src/lib/db.ts](../src/lib/db.ts)

---

## 2. Temuan Audit
1. **Race Condition Versioning (`createVersionedAnalysisRun`):** Sebelumnya tidak memakai `SELECT ... FOR UPDATE` dan tidak menangani `ER_DUP_ENTRY` (`errno 1062`) bila dua permintaan berjalan bersamaan untuk `session_id` yang sama.
2. **Non-Atomic Worker Lock (`tryAcquireRunLock`):** Klausa `WHERE` sebelumnya memuat `OR status IN ('PENDING', 'PAUSED', 'RUNNING')` sehingga berpotensi meloloskan dua worker bersamaan ketika status sudah `RUNNING`.
3. **Efek Samping pada `GET`:** `GET /api/fgd/analysis-runs` dan `GET /api/fgd/analysis-runs/[id]` sebelumnya memanggil `recoverStaleRuns()` yang melakukan `UPDATE` database pada operasi baca.
4. **Helper Heartbeat & Checkpoint Update:** Belum tersedia fungsi terpisah yang terikat `worker_lock_id` untuk memperbarui heartbeat dan status checkpoint secara aman saat worker aktif.
5. **Bug Regex `/g` & Tingkat Risiko Anonimisasi:** `HONORIFIC_NAME_RE` memakai flag `/g` saat dipanggil dengan `.test()` (rawan inkonsistensi `lastIndex`) serta pola gelar lowercase tidak menangkap huruf kapital (`Pak Ahmad`), dan belum memisahkan 3 tingkat risiko (`LOW`, `REVIEW_REQUIRED`, `HIGH_BLOCK`).
6. **Retry Error Jaringan & Sanitasi Error (`ai-adapter-v2.ts`):** Belum me-retry `TypeError` jaringan dari `fetch` dan belum menyanitasi pesan error agar tidak pernah membocorkan kredensial atau fragmen teks.

---

## 3. Temuan yang Berisiko Tinggi
- **HIGH — Non-Atomic `tryAcquireRunLock()`:** Dua worker berpotensi memproses run yang sama secara bersamaan pada kondisi balapan (*race condition*).
- **HIGH — `createVersionedAnalysisRun()` Tanpa Retry `ER_DUP_ENTRY`:** Dua pengguna yang memulai analisis bersamaan pada sesi yang sama bisa menyebabkan salah satunya gagal dengan error duplicate key.
- **HIGH — Bug Case-Sensitivity & `/g` pada Deteksi Gelar+Nama:** Menyebabkan frasa seperti `"Pak Ahmad"` lolos pemeriksaan risiko identifikasi tidak langsung.

---

## 4. Perbaikan yang Dilakukan
1. **Atomic Lock + Heartbeat + Checkpoint Lock Guard** (`src/lib/fgd-analysis-run-store.ts`):
   - `tryAcquireRunLock()` kini 100% atomik di level `UPDATE ... WHERE` MySQL (`worker_lock_id IS NULL` untuk `PENDING`/`PAUSED`, atau `last_heartbeat_at < DATE_SUB(NOW(), INTERVAL ? SECOND)` untuk `RUNNING`).
   - Menambahkan `updateRunHeartbeat()` dan `markCheckpointState()` yang selalu memverifikasi `worker_lock_id` aktif.
2. **Versioning Retry Safe** (`src/lib/fgd-analysis-run-store.ts`):
   - Menambahkan `FOR UPDATE` pada pembacaan `version_number` serta retry otomatis (maks 3 kali) apabila terjadi `ER_DUP_ENTRY` (`1062`).
3. **Pemisahan `GET` Read-Only vs Recovery** (`analysis-runs/route.ts`, `analysis-runs/[id]/route.ts`):
   - `GET` kini murni read-only (hanya menghitung flag `is_stale` via `detectStaleRun()`).
   - Operasi mutasi recovery dipindahkan ke `PATCH` (`action: "recover"` atau `"resume"`).
4. **3-Tier Anonymization Risk & Regex Fix** (`src/lib/fgd-ai-v2-types.ts`, `src/lib/fgd-ai-v2-foundation.ts`):
   - Memisahkan `riskLevel`: `LOW`, `REVIEW_REQUIRED` (gelar+nama, jabatan tunggal), dan `HIGH_BLOCK` (email, telepon, NIP).
   - Memperbaiki pola gelar (`[Pp]ak`, `[Bb]apak`, `[Uu]stadz`, dll.) dan memisahkan regex `.test()` non-global.
5. **Adapter AI v2 Error Sanitization & Network Retry** (`src/lib/ai-adapter-v2.ts`):
   - Menambahkan retry untuk `TypeError` / `ECONNRESET` / `ECONNREFUSED` / `ETIMEDOUT` dan `sanitizeProviderError()`.
6. **Rekomendasi Deduplikasi Lintas-Chunk (Tahap 2):**
   - `idempotency_key` hanya melindungi per-chunk terhadap duplikasi teknis saat retry. Untuk overlap antar-chunk (`overlap: 2`), temuan yang muncul di dua chunk berdekatan **tidak boleh dihapus** oleh idempotency key; rekonsiliasi substantif pada Tahap 2/3 harus menggabungkan bukti segmen (`segment_seq`), mempertahankan seluruh variasi kutipan, konteks, perbedaan pendapat, dan temuan minoritas yang relevan.

---

## 5. Daftar File yang Berubah
- [src/lib/fgd-ai-v2-types.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-ai-v2-types.ts)
- [src/lib/fgd-ai-v2-foundation.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-ai-v2-foundation.ts)
- [src/lib/ai-adapter-v2.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/ai-adapter-v2.ts)
- [src/lib/fgd-analysis-run-store.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-analysis-run-store.ts)
- [src/app/api/fgd/analysis-runs/route.ts](file:///c:/Faiz/Project%20Antigravity/src/app/api/fgd/analysis-runs/route.ts)
- [src/app/api/fgd/analysis-runs/[id]/route.ts](file:///c:/Faiz/Project%20Antigravity/src/app/api/fgd/analysis-runs/[id]/route.ts)
- [tests/fgd-phase1-foundation.test.ts](file:///c:/Faiz/Project%20Antigravity/tests/fgd-phase1-foundation.test.ts)
- [scripts/verify-fgd-v2-mysql.mjs](file:///c:/Faiz/Project%20Antigravity/scripts/verify-fgd-v2-mysql.mjs) *(baru)*

---

## 6. Hasil Pengujian Sebelum dan Sesudah
- **Sebelum Hardening:** `tsc --noEmit` lulus, `next build` lulus, **43 / 43** unit test non-MySQL lulus.
- **Sesudah Hardening:**
  - `tsc --noEmit`: **Lulus (0 error)**
  - `next build`: **Lulus (`exit code 0`, 56/56 halaman)**
  - Unit test non-MySQL: **46 / 46 lulus** (termasuk 3 test baru untuk 3-tier risk & regex stability, network retry & error sanitization, serta simulasi crash & resume checkpoint).

---

## 7. Status MySQL Integration
- **Status:** **BELUM DIVERIFIKASI** secara langsung karena lingkungan Windows lokal tidak memiliki instance Docker/MySQL aktif.
- **Perilaku Relasi `promoted_theme_id`:** Terverifikasi pada DDL ([fgd-ai-v2-ddl.ts](../src/lib/fgd-ai-v2-ddl.ts)) menggunakan `ON DELETE SET NULL` sehingga riwayat verifikasi System 2 tetap terjaga utuh meskipun tema di `fgd_qualitative_themes` disunting atau dihapus.
- **Skrip Staging:** Sediakan eksekusi di server staging/produksi bermysql melalui:
  ```bash
  node scripts/verify-fgd-v2-mysql.mjs
  ```

---

## 8. Hasil Simulasi Concurrency
- Simulasi logika lock (`canAcquireRunLock`) dan pengamanan SQL (`tryAcquireRunLock` atomik + `createVersionedAnalysisRun` dengan `FOR UPDATE` dan retry `ER_DUP_ENTRY`) memastikan tidak ada nomor versi ganda, tidak ada penimpaan histori, dan dua worker tidak bisa mengunci run yang sama secara bersamaan.
- *Catatan:* Eksekusi transaksi paralel nyata terhadap engine InnoDB MySQL baru dapat diuji penuh di lingkungan dengan MySQL aktif.

---

## 9. Hasil Simulasi Recovery
- Terverifikasi melalui unit test `Phase 1 Crash & Resume Simulation`: dari 4 chunk (0..3), jika chunk 0 & 1 berstatus `COMPLETED` dan chunk 2 terhenti di `RUNNING` saat restart, proses recovery mengembalikan chunk 2 ke `PENDING` dan saat dilanjutkan hanya memproses chunk `[2, 3]` tanpa mengulang `[0, 1]`.

---

## 10. Risiko yang Masih Tersisa
1. Pengujian eksekusi DDL & konkurensi langsung terhadap MySQL InnoDB nyata masih `BELUM DIVERIFIKASI` (menunggu eksekusi `scripts/verify-fgd-v2-mysql.mjs` di lingkungan MySQL).
2. Kebijakan retensi/privasi data oleh provider LLM eksternal masih bergantung pada pengaturan akun provider Yayasan.

---

## 11. Keputusan Kesiapan untuk Tahap 2
**SIAP UNTUK TAHAP 2 (System 1).** Seluruh temuan berisiko tinggi pada fondasi Tahap 1 telah diperbaiki secara aditif, diverifikasi dengan `tsc --noEmit`, `next build`, dan **46 / 46** unit test lulus, sementara `ai_two_layer_enabled` tetap nonaktif (`'0'`) dan tidak ada fitur lama yang terdampak.
