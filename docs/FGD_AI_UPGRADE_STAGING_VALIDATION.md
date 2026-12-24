# LAPORAN VALIDASI INTEGRASI STAGING, RBAC, DAN HUMAN DECISION GATE
## FGD AI Two-Layer — System 1 & System 2 (Tracker KPI SDM-CUS-002)

**Tanggal:** 2026-12-21  
**Status Feature Flag:** `ai_two_layer_enabled = '0'` (Nonaktif di produksi; tidak ada deployment produksi).

---

## 1. Ringkasan Hasil
- **TypeScript (`tsc --noEmit`):** **PASS** (0 error)
- **Production Build (`next build`):** **PASS** (56/56 halaman & seluruh route API terkompilasi)
- **Unit Test Suite Non-MySQL:** **PASS** (**59 / 59** test lulus, termasuk 5 test baru RBAC 6 role & pemisahan 4 status)
- **MySQL Staging Live (`verify-fgd-v2-mysql.mjs` & transaksi DB aktual):** **NOT TESTED** (mesin lokal Windows tidak memiliki Docker/MySQL aktif)

---

## 2. Daftar File Baru dan File yang Diubah

### File Baru
1. [src/lib/fgd-ai-v2-rbac.ts](../src/lib/fgd-ai-v2-rbac.ts) — Matriks kewenangan 6 role (`SUPER_ADMIN`, `ADMIN`, `KOORDINATOR`, `STAF_SDM`, `PIMPINAN`, `VISITOR`) + `isRatificationAuthority()`.
2. [tests/fgd-rbac-ratification.test.ts](../tests/fgd-rbac-ratification.test.ts) — Pengujian RBAC 6 role, otoritas pengesahan, dan pemisahan 4 status pada DDL.
3. [docs/FGD_AI_UPGRADE_STAGING_VALIDATION.md](../docs/FGD_AI_UPGRADE_STAGING_VALIDATION.md) — Laporan validasi final ini.

### File yang Diubah
1. [src/lib/fgd-ai-v2-ddl.ts](../src/lib/fgd-ai-v2-ddl.ts) & [src/lib/db.ts](../src/lib/db.ts) — Penambahan kolom `ratification_status`, `ratified_by`, `ratified_by_role`, `ratified_at`, `ratification_notes` pada `fgd_analysis_runs`, serta `run_version` dan `reviewer_role` pada `fgd_system2_review_logs`.
2. [src/lib/fgd-ai-v2-types.ts](../src/lib/fgd-ai-v2-types.ts) — Tipe `RatificationStatus`.
3. [src/lib/fgd-analysis-run-store.ts](../src/lib/fgd-analysis-run-store.ts) — Penambahan `ratifyAnalysisRun()`.
4. [src/app/api/fgd/analysis-runs/route.ts](../src/app/api/fgd/analysis-runs/route.ts), [src/app/api/fgd/analysis-runs/[id]/route.ts](../src/app/api/fgd/analysis-runs/[id]/route.ts), [src/app/api/fgd/analysis-runs/[id]/system2/route.ts](../src/app/api/fgd/analysis-runs/[id]/system2/route.ts) — Penegakan RBAC 6 role di backend, cek `fgd_session_access` untuk `KOORDINATOR`/`STAF_SDM`, aksi `ratify`, dan aksi `request_reanalysis`.
5. [src/components/FgdAiTwoLayerPanel.tsx](../src/components/FgdAiTwoLayerPanel.tsx) & [src/components/FgdClient.tsx](../src/components/FgdClient.tsx) — Kontrol UI berbasis `userRole`, pemisahan 4 status (Proses AI, Review, Pengesahan, Versi Aktif), dan tampilan pengesahan untuk `PIMPINAN`.

---

## 3. Arsitektur Integrasi Aktual
- **Autentikasi & RBAC:** Menggunakan `requireApiUser()` ([src/lib/auth.ts](../src/lib/auth.ts)) + `getFgdV2Permissions(user.role)` ([src/lib/fgd-ai-v2-rbac.ts](../src/lib/fgd-ai-v2-rbac.ts)) + `fgd_session_exclusions` + `fgd_session_access`.
- **Pemisahan 4 Status:**
  1. **Proses AI:** `fgd_analysis_runs.status` (`PENDING | RUNNING | PAUSED | COMPLETED | FAILED | CANCELLED`)
  2. **Review Manusia:** `fgd_system2_verifications.human_review_status` (`DRAF | DISETUJUI | DIKOREKSI | DITOLAK`)
  3. **Pengesahan Versi:** `fgd_analysis_runs.ratification_status` (`BELUM_DISAHKAN | DISAHKAN | DITOLAK_PENGESAHAN`)
  4. **Versi Aktif:** `fgd_analysis_runs.is_active` (`0 | 1`) — `set_active` tidak otomatis mengubah `ratification_status`.

---

## 4. Konfigurasi Staging (Tanpa Secret)
- `NODE_ENV=production` atau `staging`
- `ai_two_layer_enabled='0'` (aktifkan ke `'1'` hanya di lingkungan staging terisolasi saat uji LLM)
- `AI_API_KEY` (dari env server, tidak disimpan di repo/DB)
- `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` (MySQL 8+)

---

## 5. Hasil Uji MySQL

| Item Pengujian MySQL | Status | Keterangan |
| :--- | :--- | :--- |
| Migrasi 5 tabel baru (`fgd_analysis_runs`, `fgd_analysis_checkpoints`, `fgd_system1_findings`, `fgd_system2_verifications`, `fgd_system2_review_logs`) | **NOT TESTED** | Tidak ada MySQL/Docker lokal. Jalankan `node scripts/verify-fgd-v2-mysql.mjs` di staging. |
| Foreign key, unique constraint, index, transaksi gagal | **NOT TESTED** | Menunggu lingkungan MySQL staging aktif (struktur DDL terverifikasi via unit test statis: **PASS**). |
| Checkpoint, worker lock, heartbeat, recovery di InnoDB nyata | **NOT TESTED** | Logika SQL & simulasi unit test: **PASS**; eksekusi MySQL live: **NOT TESTED**. |

---

## 6. Hasil Uji End-to-End & Kualitas Analisis
- Simulasi penuh `anonymizeTranscriptText` → `validateTranscriptAnonymizationSafety` → `buildTranscriptChunks` → `System 1` → `System 2` (membantah hipotesis keliru, kutipan *exact substring*, triangulasi `BELUM_DAPAT_DINILAI` saat tanpa data survei): **PASS** (`tests/fgd-phase4-integration.test.ts`).
- Eksekusi E2E via HTTP + MySQL + Provider LLM nyata: **NOT TESTED** (memerlukan staging bermysql & `AI_API_KEY` aktif).

---

## 7. Hasil Uji RBAC Enam Role

| Role | Lihat Run | Jalankan S1/S2 & Kontrol | Review & Pengesahan (`review_s2` / `ratify`) | Minta Analisis Ulang | Status Uji Unit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SUPER_ADMIN` | Semua sesi | Ya | Ya | Ya | **PASS** |
| `ADMIN` | Semua sesi | Ya | Ya | Ya | **PASS** |
| `KOORDINATOR` | Sesi ditugaskan (`fgd_session_access`) | Tidak (`403`) | Tidak (`403`) | Tidak (`403`) | **PASS** |
| `STAF_SDM` | Sesi ditugaskan (`fgd_session_access`) | Tidak (`403`) | Tidak (`403`) | Tidak (`403`) | **PASS** |
| `PIMPINAN` | Ya (tanpa transkrip mentah) | Tidak (`403`) | Ya | Ya (`request_reanalysis`) | **PASS** |
| `VISITOR` | Tidak (`403`) | Tidak (`403`) | Tidak (`403`) | Tidak (`403`) | **PASS** |

*Catatan Konflik Sistem Lama:* `/api/settings` ([src/app/api/settings/route.ts](../src/app/api/settings/route.ts)) pada sistem lama menggunakan `requireApiUser(["ADMIN"])` sehingga mengizinkan `ADMIN` maupun `SUPER_ADMIN`. Sesuai aturan, perilaku `/api/settings` lama tidak diubah sepihak dan dicatat untuk keputusan pengelola.

---

## 8. Hasil Uji Human Decision Gate & Pengesahan
- Hanya `SUPER_ADMIN`, `ADMIN`, dan `PIMPINAN` yang dapat menjalankan `review_s2` dan `ratify`: **PASS**.
- Setiap tindakan review mencatat `verification_id`, `run_id`, `run_version`, `reviewer_id`, `reviewer_name`, `reviewer_role`, `previous_status`, `new_status`, `review_notes`, `flagged_recheck`, dan `created_at` ke `fgd_system2_review_logs`: **PASS** (terverifikasi pada kode & DDL).
- `set_active` terpisah dari `ratification_status`, dan versi baru selalu dimulai dengan `ratification_status = 'BELUM_DISAHKAN'`: **PASS**.

---

## 9. Hasil Uji Recovery dan Concurrency
- Simulasi crash & resume checkpoint (melewati chunk `COMPLETED`, mengulang `RUNNING` -> `PENDING`): **PASS**.
- Atomic worker lock SQL (`tryAcquireRunLock`) & retry `ER_DUP_ENTRY` pada `createVersionedAnalysisRun()`: **PASS** (logika & kode); transaksi InnoDB paralel nyata: **NOT TESTED**.

---

## 10. Hasil Uji Privasi & Regresi
- Anonimisasi PII (`HIGH_BLOCK` memblokir email/telepon/NIP; `REVIEW_REQUIRED` untuk gelar+nama/jabatan tunggal), larangan isi transkrip di `audit_logs`, sanitasi error adapter AI v2: **PASS**.
- Regresi seluruh modul lama (KPI, disclosure `N >= 5`, report export PDF/DOCX/XLSX, jadwal dinamis, legacy AI draft v1, security baseline): **PASS** (**59 / 59** unit test lulus).

---

## 11. Daftar Bug & Perbaikannya
- Pada validasi awal tahap ini ditemukan bahwa endpoint `/api/fgd/analysis-runs*` sebelumnya hanya mengizinkan `ADMIN`/`SUPER_ADMIN` (belum membuka hak pengesahan untuk `PIMPINAN` maupun baca terbatas untuk `KOORDINATOR`/`STAF_SDM`) dan belum memisahkan `ratification_status` dari `is_active`. Keduanya telah diperbaiki melalui [fgd-ai-v2-rbac.ts](../src/lib/fgd-ai-v2-rbac.ts) dan kolom `ratification_status` di `fgd_analysis_runs`.

---

## 12. Daftar Risiko yang Tersisa
1. **Uji MySQL Staging Nyata (`NOT TESTED`):** Wajib dijalankan di server staging menggunakan `node scripts/verify-fgd-v2-mysql.mjs` sebelum aktivasi pilot.
2. **Pengujian HTTP Live per Role dengan Cookie Nyata:** Unit test memverifikasi matriks RBAC & handler guard; pengujian HTTP live dengan 6 akun uji di staging tetap direkomendasikan.

---

## 13. Bukti Pengujian
- `node .\node_modules\typescript\bin\tsc --noEmit` → `exit code 0`
- `node .\node_modules\next\dist\bin\next build` → `exit code 0` (56/56 halaman)
- `node --test` (16 berkas suite non-MySQL) → **59 / 59 PASS** (`exit code 0`)

---

## 14. Rekomendasi Kelayakan Pilot
**LAYAK PILOT STAGING (BELUM LAYAK AKTIVASI PRODUKSI LANGSUNG).**  
Seluruh kode, RBAC 6 role, pemisahan 4 status, Human Decision Gate, dan regresi modul lama telah **PASS** pada tingkat kode, build, dan unit test. Sebelum diaktifkan di produksi (`ai_two_layer_enabled = '1'`), wajib menyelesaikan checklist uji MySQL staging (`verify-fgd-v2-mysql.mjs`) dan 1 siklus penuh transkrip uji di lingkungan staging.

---

## 15. Hasil Pemeriksaan Ketersediaan Staging MySQL Lokal (2026-12-21)

- **Pemeriksaan CLI (`Get-Command docker, mysql, mysqld`):** Tidak ditemukan (`docker`, `mysql`, dan `mysqld` tidak terpasang di mesin Windows lokal).
- **Pemeriksaan Environment (`Test-Path .env`, `Test-Path .env.local`):** `False` / `False` (tidak ada konfigurasi koneksi database staging).
- **Status Bagian B–G (Uji MySQL Live, Uji 6 Role via HTTP Live, Uji 4 Status di DB, Uji Konflik Pengesahan di InnoDB, Uji E2E Staging, Uji Ketahanan DB Live):** **NOT TESTED** — diblokir oleh ketiadaan server MySQL staging di lingkungan lokal.

### Prasyarat untuk Menjalankan Validasi MySQL Staging
Sediakan koneksi MySQL staging terpisah dari produksi (melalui `.env.staging` atau variabel environment shell), lalu jalankan:
```powershell
$env:DATABASE_URL = "mysql://<user>:<password>@<staging-host>:3306/<staging-db>"
node .\scripts\verify-fgd-v2-mysql.mjs
```

---

## 16. Pemisahan Status Validasi: Database Layer vs HTTP API Layer (2026-12-21)

| Lapisan Pengujian | Item Uji | Status | Catatan |
| :--- | :--- | :--- | :--- |
| **Static & Unit (Lokal)** | `tsc --noEmit`, `next build`, 59/59 unit test (termasuk RBAC 6 role & E2E simulasi) | **PASS** | Terverifikasi setelah seluruh perubahan. |
| **Database Layer (Staging MySQL)** | Pre-flight `SELECT 1`, migrasi 5 tabel baru, FK/Unique/Index, rollback InnoDB (`scripts/verify-fgd-v2-mysql.mjs`) | **NOT TESTED** | Belum ada env staging MySQL dari administrator server. `verify-fgd-v2-mysql.mjs` sudah diperkeras agar menolak koneksi asumsi/contoh. |
| **HTTP API Layer (Staging)** | Uji 6 akun role nyata via HTTP, transaksi konflik pengesahan v1 vs v2, recovery worker, dan E2E LLM nyata | **NOT TESTED** | Menunggu server staging & database staging aktif. Panduan tersedia di [STAGING_DEPLOYMENT_REQUIREMENTS.md](STAGING_DEPLOYMENT_REQUIREMENTS.md). |
