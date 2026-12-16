# MEMORY.md — Tracker KPI SDM-CUS-002 (Yayasan Dar el-Iman)

Dokumen memori teknis untuk mempercepat orientasi pengembang/AI saat memodifikasi atau meninjau kode tanpa membaca ulang seluruh repositori.

---

## 1. Identitas Proyek, Stack & Lingkungan
- **Repositori**: `https://github.com/faizramadhni/tracker-kpi-sdm`
- **Live URL**: `https://kpisdm.dareliman.or.id/` (Deploy via EasyPanel dari branch `main`, `Dockerfile` berbasis `node:24-slim` + `fonts-dejavu-core`)
- **Stack**: Next.js 15 (App Router, TypeScript), Tailwind CSS 4, MySQL (`mysql2/promise`), `jspdf`, `docx`, `exceljs` (+ `xlsx` legacy untuk `simak-import` & `employees`).
- **Mesin Dev Lokal (Windows)**: Node v26.14.0; **Docker dan MySQL lokal tidak terpasang** di mesin ini. Untuk uji `tsc` & `node --test`, kompilasi ke folder scratch via `tsconfig.test.json`.
- **Data Putaran 1**: Survei Putaran 1 = data nyata (`445` responden dari `513` pegawai aktif, CSI ≥ 80 = `54,2%`); Data FGD = masih data dummy/simulasi uji sistem.

---

## 2. Aturan Privasi, Integritas Angka & Tata Kelola (Wajib Ditegakkan)
1. **Tanpa Skor Individu di DB**: `employees` hanya menyimpan roster & flag biner `survey_p1_filled`/`survey_p2_filled`.
2. **Penekanan Terpusat (`src/lib/disclosure.ts`)**:
   - Semua endpoint agregat (`dashboard`, `results`, `reports`, `report-export`, `monitoring` non-SDM) wajib memakai `applyDisclosureControl()` dan `resolveMinCellN()` (`min_cell_n = max(5, system_settings.min_respondent_threshold)`).
   - Sel dengan `N < min_cell_n` **dihapus dari data di server** (bukan disembunyikan secara visual; tanpa kata `suppressed` di respons API).
   - **Penekanan pelengkap**: jika total pembanding tampil dan tepat 1 sel ditekan, 1 sel terkecil berikutnya ikut ditekan.
   - **Sel ekstrem**: untuk `N < 10` dengan `0%` atau `100%` puas, `satisfied_pct` diset `null` (tidak ditampilkan).
   - **Pesan generik**: `"Sebagian kelompok tidak ditampilkan karena jumlah responden kurang dari 5."` (tanpa menyebut nama/jumlah kelompok).
3. **Larangan Angka Bawaan (Hardcoded Fallbacks)**:
   - Jangan pernah mengembalikan angka cadangan (`79.0`, `66.4`, `518`, `7`, `80`). Jika sumber kosong, kembalikan `null` / `"belum tersedia"` / `"belum ditetapkan"`.
   - `simak-import` wajib membaca `system_settings.kpi_csi_threshold` (mengembalikan HTTP `400` bila belum ditetapkan).
4. **Kutipan & Penyamaran Transkrip FGD**:
   - Semua jalur publik/ekspor/`PIMPINAN`/`VISITOR`/`reports` hanya menampilkan kutipan dengan `quote_approved = 1` (maks 2 kalimat di `ReportModel`), tanpa penanda pembicara/peran.
   - `anonymizeTranscriptText()` (`src/lib/fgd-transcript-analyzer.ts`) menyamarkan seluruh `employees` (aktif & nonaktif), email, telepon, NIP, panggilan bergelar (`Ustadz/Ustadzah/Pak/Bu + nama`), token nama `>= 4` huruf, dan `extra_mask_words` per sesi. Kata `<= 3` huruf (mis. `"Nur"`, `"Edi"`) tidak disamarkan tanpa gelar/daftar ekstra.
   - `POST /api/fgd/transcript` menyimpan versi baru (`version`, `is_current = 1`) tanpa menimpa versi lama.
5. **Kontrol Akses, Gerbang & Retensi**:
   - **Layar Audit Data** (`/audit-data`, `POST /api/audit-data`): khusus `SUPER_ADMIN` & `ADMIN`, wajib isi alasan (≥ 5 karakter) sebelum data penuh dikirim, tercatat `AUDIT_VIEW` di `audit_logs`, tanpa tombol ekspor/salin (`onCopy` diblokir).
   - **Akses Transkrip per Sesi** (`/api/fgd/session-access`, `GET /api/fgd/transcript`): `KOORDINATOR` & `STAF_SDM` hanya boleh membuka transkrip sesi yang ditugaskan (`fgd_session_access`) dan tidak masuk `fgd_session_exclusions`; setiap pembukaan teks mentah dicatat ke `audit_logs`.
   - **Peninjau & Status Tema**: `users.is_reviewer` hanya dapat diubah `SUPER_ADMIN`. Status tema: `Draf` → `Dianalisis` → `Ditinjau` → `Final`. Edit tema `Ditinjau` mengembalikan ke `Dianalisis`; tema `Final` terkunci untuk semua peran (termasuk `SUPER_ADMIN`). Hapus tema = soft delete (`deleted_at`, `deleted_by`) dengan alasan wajib.
   - **Gerbang Ekspor**: `report-export` hanya mengeluarkan status `Final` bila Gerbang `A–D` terpenuhi, ada Peninjau (`is_reviewer = 1`) berbeda dari pengubah terakhir, tidak ada data simulasi, dan tidak ada selisih `N` antar sumber (`T3`).
   - **Retensi**: `fgd_transcripts.retention_until` dihitung dari `system_settings.transcript_retention_days` (default `30` hari) via `/api/fgd/transcript/retention`; tanpa penghapusan otomatis.

---

## 3. Peta File Kunci
- **Database & Skema**: [src/lib/db.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/db.ts) (auto-migrate additive di `createSchema`), skrip manual di `scripts/migrations/` (`pr2_governance_up.sql`, `pr2_governance_rollback.sql`, `pr2_audit_append_only_up.sql`, `pr2_audit_append_only_rollback.sql`), dan [scripts/set_min_respondent_threshold.sql](file:///c:/Faiz/Project%20Antigravity/scripts/set_min_respondent_threshold.sql).
- **Logika Inti**:
  - [src/lib/disclosure.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/disclosure.ts) — `applyDisclosureControl()`, `resolveMinCellN()`.
  - [src/lib/report-model.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/report-model.ts) — Single source of truth `buildReportModel()`, sanitasi PII, non-kausal, cek selisih `N` (`T3`), gerbang `Final`.
  - [src/lib/report-charts.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/report-charts.ts) — Generator PNG grafik tanpa CDN.
  - `src/lib/report-renderers/{pdf,docx,xlsx}-renderer.ts` — 3 renderer dari `ReportModel`.
  - [src/lib/fgd-transcript-analyzer.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-transcript-analyzer.ts) — Parser `.docx/.srt/.vtt/.txt`, `anonymizeTranscriptText()`, `calculateThemeRelevanceScore()` *(catatan: masih memakai `freq * 2`, target PR3)*.
  - [src/lib/retention.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/retention.ts) — `calculateRetentionUntil()`.
- **API Utama**: `src/app/api/{dashboard,results,reports,monitoring,simak-import,settings,users,audit-data,audit-data/reconcile-t3}/route.ts` dan `src/app/api/fgd/{route,transcript/route,transcript/retention/route,session-access/route,report-export/route}.ts`.
  - *Catatan T6*: Rekomendasi peserta berbasis strata kepuasan (`buildStratifiedGroupRecommendations` di `fgd/route.ts`) saat ini **dinonaktifkan** (`recommendations = null`), kode dipertahankan.
- **UI Utama**: `src/components/{AppShell,DashboardClient,GerbangClient,HasilClient,MonitoringClient,PelaporanClient,AuditDataClient,FgdClient,FgdTranscriptAnalysisPanel}.tsx`.
- **Kebersihan Repo & Hook**: `.gitignore`, `.dockerignore`, `scripts/check-staged-exports.mjs`, `.githooks/pre-commit`, `package.json` (`"prepare": "git config core.hooksPath .githooks"`), `docs/ci/privacy-check.yml`, `docker-compose.test.yml`.

---

## 4. Status Branch, PR & Tes Saat Ini
- **`main`**: terakhir di `df5c897` (live di EasyPanel).
- **PR #3 (`pr1-privasi-integritas`, commit `5009ccf`)**: Privasi `N >= 5`, penghapusan angka bawaan, layar Audit Data, penyamaran transkrip, kebersihan repo. Status: `OPEN` (menunggu merge).
- **PR #4 (`pr2-tata-kelola`, base `pr1-privasi-integritas`, commit `29a63b5`)**: Gerbang tinjauan `is_reviewer`, status tema, akses transkrip per sesi, soft delete & versi transkrip, simulasi per sesi, retensi, berkas tes MySQL & hook. Status: `OPEN`.
  - *Belum dikerjakan di PR2*: UI panel penugasan/pengecualian sesi di `FgdClient.tsx` (API sudah siap di `/api/fgd/session-access`), dan eksekusi `tests/mysql-integration.test.ts` (karena tidak ada Docker/MySQL di mesin lokal).
- **Cara Menjalankan Tes & Build**:
  ```powershell
  npx tsc --noEmit
  npx tsc -p tsconfig.test.json
  $env:NODE_PATH = "C:\Faiz\Project Antigravity\node_modules"
  node --test "C:\Users\HRD\.gemini\antigravity\brain\ffd90e84-ec4c-4e79-b69d-96208cd49e94\scratch\test-dist\tests\pr1-disclosure.test.js" "C:\Users\HRD\.gemini\antigravity\brain\ffd90e84-ec4c-4e79-b69d-96208cd49e94\scratch\test-dist\tests\report-export.test.js" "C:\Users\HRD\.gemini\antigravity\brain\ffd90e84-ec4c-4e79-b69d-96208cd49e94\scratch\test-dist\tests\http-integration.test.js" "C:\Users\HRD\.gemini\antigravity\brain\ffd90e84-ec4c-4e79-b69d-96208cd49e94\scratch\test-dist\tests\pr2-governance.test.js"
  npm run build
  ```

---

## 5. Peta Jalan Berikutnya (PR3 – PR6, Belum Dimulai)
- **Arah Baru Laporan**: Menggantikan dokumen 10 bagian "Laporan Kebijakan HC/OD" menjadi **"Laporan Hasil FGD Kepuasan Kerja - Pendalaman Survei Putaran 1"**. Dinonaktifkan dari ekspor (kode tidak dihapus): matriks prioritas 5 kriteria, kartu intervensi, rencana aksi dua jalur, tabel per unit, grafik batang, sampul penuh, dan daftar isi lengkap.
- **PR3**: Peringkat tema tanpa frekuensi sebutan (`calculateThemeRelevanceScore` & `fgd/route.ts`), label triangulasi, dan konfirmasi manusia sebelum pemetaan tema masuk laporan.
- **PR4**: Struktur dan tata letak ekspor laporan FGD baru.
- **PR5**: Status kelengkapan field analisis dan editor peninjau.
- **PR6**: Generator draf AI dan kontrol pengiriman.
