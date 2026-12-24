# MEMORY.md — Tracker KPI SDM-CUS-002 (Yayasan Dar el-Iman)

Dokumen memori teknis untuk mempercepat orientasi pengembang/AI terhadap kondisi terkini repositori.

---

## 1. Identitas Proyek, Stack & Lingkungan
- **Repositori:** `https://github.com/faizramadhni/tracker-kpi-sdm` (branch `main`, commit live terakhir di produksi: `43e22c6`)
- **Live URL:** `https://kpisdm.dareliman.or.id/` (Deploy via EasyPanel app `faiz`, `Dockerfile` berbasis `node:24-slim` + `fonts-dejavu-core`)
- **Stack:** Next.js `15.5.29` (App Router, TypeScript `5.8.3`), React `19.1.0`, Tailwind CSS 4, MySQL (`mysql2/promise`), `jspdf`, `docx`, `exceljs`, `xlsx`, `lucide-react`.
- **Mesin Dev Lokal (Windows):** Node `v26.14.0`; **Docker dan MySQL lokal tidak terpasang**. Uji `tsc`, `next build`, dan `node --test` (via `tsconfig.test.json`).
- **Data Putaran 1 Live:** `445 / 513` pegawai (`86,7%`), Pegawai Puas (`CSI >= 80`): `241 / 445` (`54,2%`), Batas bawah terhadap pegawai aktif: `241 / 513` (`47,0%`), Rata-rata CSI: `77,47%`, Target KPI: `80%`, Gerbang A–D terpenuhi. Data FGD masih simulasi uji sistem.

---

## 2. Perubahan yang Sudah Selesai & Live (`2dd155b` s.d. `43e22c6`)
1. **Penyatuan Perhitungan KPI (`src/lib/kpi-calculation.ts`):** `computeOfficialKpiSummary()` dan `computeSurveyAggregatesFromRespondents()` dipakai seragam oleh `/api/dashboard`, `/api/reports`, `/api/simak-import`, dan `src/lib/report-model.ts`. Termasuk tampilan **Batas bawah** dan indikator sensitivitas **Jawaban Seragam** (`simak_p1_quality_json`).
2. **Penggabungan Sel Kecil (`N < 5`):** Level `A–C` ber-`N < 5` digabung menjadi `Level A–C`, unit ber-`N < 5` digabung menjadi `Gabungan Unit (N < 5)` (bila total gabungan `>= 5`) di `/api/results`, `/api/reports`, dan `ReportModel`.
3. **Modul FGD:** Rekomendasi peserta **Saran Dipanggil** (`buildStratifiedGroupRecommendations()`) aktif di `/api/fgd`; tabel **Rencana Sesi** (`FgdSessionPlanTab.tsx`) diurutkan bottom-up **Level H → G → F → E → D → C → A & B**.
4. **Peringatan Jadwal Dinamis (`src/lib/schedule-sync.ts`, `43e22c6`):** `computeTaskScheduleWarning()` dan `applyDynamicScheduleWarnings()` menghitung sinkronisasi jadwal Rencana Kerja (`Tahap 17, 18, 20`) terhadap `system_settings` (`survey_close_date`, `survey_p2_date`) secara dinamis pada `/api/dashboard` dan `/api/workplan`, menggantikan teks statis lama di `db.ts`.

---

## 3. Status Pengembangan Terkini: FGD AI Two-Layer Upgrade — Tahap 1 (Lokal, Belum Di-Push)
Fondasi arsitektur untuk analisis transkrip FGD dua lapisan (**System 1 & System 2**) telah selesai diimplementasikan secara aditif (feature flag `ai_two_layer_enabled = '0'`):
- **Dokumentasi & ERD:** [docs/FGD_AI_UPGRADE_PHASE_1.md](file:///c:/Faiz/Project%20Antigravity/docs/FGD_AI_UPGRADE_PHASE_1.md)
- **Skema Database Aditif ([src/lib/fgd-ai-v2-ddl.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-ai-v2-ddl.ts), [src/lib/db.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/db.ts)):**
  - `fgd_analysis_runs` (versioning `version_number` per sesi, `is_active`, `is_draft`, status `PENDING|RUNNING|PAUSED|COMPLETED|FAILED|CANCELLED`, lock worker & heartbeat).
  - `fgd_analysis_checkpoints` (pelacakan per chunk + `idempotency_key` unik).
  - `fgd_system1_findings` (temuan & hipotesis awal S1, kode aspek `O/P/K/L/B/N/X`, tanpa `speaker_pseudonym`/`is_minority_voice`/`emotion`).
  - `fgd_system2_verifications` (verifikasi S2 `TERVERIFIKASI|TERBANTAH|PARSIAL|PERLU_DATA_TAMBAHAN`, bukti pendukung/penyangkal, RCA, status human review, dan `promoted_theme_id` opsional ke `fgd_qualitative_themes`).
- **Modul Fondasi & Adapter v2:** [fgd-ai-v2-types.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-ai-v2-types.ts), [fgd-ai-v2-foundation.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-ai-v2-foundation.ts), [ai-adapter-v2.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/ai-adapter-v2.ts) (timeout + retry/backoff + token usage), [fgd-analysis-run-store.ts](file:///c:/Faiz/Project%20Antigravity/src/lib/fgd-analysis-run-store.ts) (versioning, lock, stale-run recovery).
- **API Aditif:** `GET/POST /api/fgd/analysis-runs` (`202 Accepted`) dan `GET/PATCH /api/fgd/analysis-runs/[id]`.
- **Verifikasi Terakhir:** `tsc --noEmit` bersih, `next build` sukses (56/56 halaman), **43 / 43 unit test non-MySQL lulus** (termasuk 6 test di `tests/fgd-phase1-foundation.test.ts`).

---

## 4. Peta File Kunci
- **Database & Skema:** `src/lib/db.ts`, `src/lib/fgd-ai-v2-ddl.ts`, `src/lib/fgd-analysis-run-store.ts`
- **Logika Inti KPI & Privasi:** `src/lib/kpi-calculation.ts`, `src/lib/disclosure.ts`, `src/lib/schedule-sync.ts`, `src/lib/retention.ts`
- **Logika Inti FGD & AI:** `src/lib/fgd-transcript-analyzer.ts`, `src/lib/fgd-governance.ts`, `src/lib/fgd-ranking.ts`, `src/lib/ai-draft.ts` (v1), `src/lib/ai-adapter-v2.ts` (v2), `src/lib/fgd-ai-v2-foundation.ts`
- **Pelaporan:** `src/lib/report-model.ts`, `src/lib/report-charts.ts`, `src/lib/report-renderers/{pdf,docx,xlsx}-renderer.ts`

---

## 5. Backlog Berikutnya
- Commit & push Tahap 1 ke `main` + verifikasi DDL pada MySQL produksi (dengan `ai_two_layer_enabled = '0'`).
- **Tahap 2:** Implementasi pipeline worker **System 1** (deteksi awal per chunk, validasi evidence ketat, checkpointing).
- **Tahap 3:** Implementasi pipeline worker **System 2** (verifikasi ulang transkrip penuh + triangulasi CSI/KPI + RCA + Top 3 menonjol).
- **Tahap 4:** UI Human Decision Gate & integrasi promosi ke `fgd_qualitative_themes`.
- Operasional tertunda: impor ulang berkas SIMAK Putaran 1 di produksi (untuk indikator Jawaban Seragam) & setup `.github/workflows/ci.yml` + Webhook EasyPanel.
