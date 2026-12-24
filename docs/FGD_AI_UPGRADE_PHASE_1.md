# FGD AI Upgrade — Tahap 1: Fondasi Arsitektur, Versioning, dan Perlindungan Sistem

**Status:** Tahap 1 (Fondasi Teknis — Fitur default NONAKTIF: `ai_two_layer_enabled = '0'`)  
**Prinsip Utama:** *EXTEND, VERSION, PRESERVE* — tidak mengubah, menimpa, atau menghapus modul, API, maupun data historis FGD yang sudah berjalan.

---

## 1. Kondisi Awal Sistem (Terverifikasi dari Codebase)

- **Framework & Runtime:** Next.js `15.3.2` (App Router), React `19.1.0`, TypeScript `5.8.3`, dijalankan via `npm start` pada kontainer Docker `node:24-slim` ([Dockerfile](../Dockerfile)).
- **Database:** MySQL via `mysql2/promise` (`connectionLimit: 10`) dengan inisialisasi & migrasi idempoten di [src/lib/db.ts](../src/lib/db.ts).
- **Modul FGD yang Berjalan:**
  - Upload & anonimisasi transkrip: [src/app/api/fgd/transcript/route.ts](../src/app/api/fgd/transcript/route.ts) + [src/lib/fgd-transcript-analyzer.ts](../src/lib/fgd-transcript-analyzer.ts) (`anonymizeTranscriptText`, `splitTranscriptSegments`, `analyzeFgdTranscript`).
  - Integrasi AI v1 (sinkron): [src/lib/ai-draft.ts](../src/lib/ai-draft.ts) + [src/app/api/fgd/ai-draft/route.ts](../src/app/api/fgd/ai-draft/route.ts).
  - Tata kelola & Human Review: [src/lib/fgd-governance.ts](../src/lib/fgd-governance.ts), [src/app/api/fgd/route.ts](../src/app/api/fgd/route.ts), [src/components/FgdThemeUnifiedEditorModal.tsx](../src/components/FgdThemeUnifiedEditorModal.tsx).
  - Retensi & Keamanan: [src/lib/retention.ts](../src/lib/retention.ts), [src/app/api/fgd/transcript/retention/route.ts](../src/app/api/fgd/transcript/retention/route.ts), `fgd_session_exclusions`, `audit_logs`.

## 2. Modul yang Dipertahankan (Tidak Diubah Perilakunya)

1. `src/lib/ai-draft.ts` & `src/app/api/fgd/ai-draft/route.ts` (v1 tetap utuh untuk kompatibilitas mundur).
2. `src/app/api/fgd/transcript/route.ts` & `src/lib/fgd-transcript-analyzer.ts` (upload transkrip, anonimisasi PII, segmentasi, dan keyword analyzer tetap utuh).
3. `src/app/api/fgd/route.ts`, `src/lib/fgd-ranking.ts`, `src/lib/fgd-governance.ts`, `src/lib/report-model.ts` (tidak ada perubahan rumus CSI, ranking stiker, atau ekspor laporan).
4. Seluruh tabel lama (`fgd_sessions`, `fgd_transcripts`, `fgd_transcript_segments`, `fgd_qualitative_themes`, `fgd_theme_votes`, `fgd_recommendations`) dipertahankan tanpa operasi `DELETE`/`DROP`/`TRUNCATE`/`ALTER DROP`.

## 3. Modul & File Baru yang Ditambahkan (Tahap 1)

| File Baru | Peran |
| :--- | :--- |
| `src/lib/fgd-ai-v2-types.ts` | Definisi tipe & enum resmi (`O/P/K/L/B/N/X`, status run `PENDING\|RUNNING\|PAUSED\|COMPLETED\|FAILED\|CANCELLED`, status verifikasi S2 `TERVERIFIKASI\|TERBANTAH\|PARSIAL\|PERLU_DATA_TAMBAHAN`, tipe checkpoint & recovery). |
| `src/lib/fgd-ai-v2-foundation.ts` | Fungsi murni: *chunking* internal ber-overlap (`buildTranscriptChunks`), kunci idempotency per chunk (`computeChunkIdempotencyKey`), perhitungan versi run berikutnya (`computeNextAnalysisVersion`), deteksi stale run (`detectStaleRun`), lock worker (`canAcquireRunLock`), dan validasi keamanan anonimisasi & risiko identifikasi tidak langsung. |
| `src/lib/ai-adapter-v2.ts` | Adapter LLM v2 terpisah dari `ai-draft.ts` dengan `AbortSignal.timeout`, retry/backoff eksponensial (429/5xx), parameter `max_tokens`, dan ekstraksi `usage` token. |
| `src/lib/fgd-analysis-run-store.ts` | Store MySQL aditif untuk CRUD `fgd_analysis_runs`, `fgd_analysis_checkpoints`, riwayat versi, status aktif/draft, serta pemulihan stale run setelah restart server. |
| `src/app/api/fgd/analysis-runs/route.ts` | Endpoint `GET` (riwayat versi & status) dan `POST` (buat run baru berstatus `PENDING` + checkpoint awal, terproteksi feature flag `ai_two_layer_enabled`, RBAC `ADMIN`, dan `fgd_session_exclusions`). |
| `src/app/api/fgd/analysis-runs/[id]/route.ts` | Endpoint `GET` (detail run, progres, checkpoint, temuan S1/S2) dan `PATCH` (pause/cancel/resume/set active version dengan proteksi data historis). |
| `tests/fgd-phase1-foundation.test.ts` | Unit test untuk versioning, pencegahan penghapusan data historis, checkpoint & idempotency, stale-run recovery, validasi relasi DDL, dan adapter v2. |

## 4. File Lama yang Diintegrasikan Secara Minimal & Aditif

1. `src/lib/db.ts`: Menambahkan 4 tabel aditif (`fgd_analysis_runs`, `fgd_analysis_checkpoints`, `fgd_system1_findings`, `fgd_system2_verifications`), indeks terkait, dan seed setting `ai_two_layer_enabled = '0'`.
2. `src/app/api/settings/route.ts`: Menambahkan `"ai_two_layer_enabled"` ke daftar `allowedKeys` (default tetap `'0'`).

## 5. ERD & Data Dictionary (Tabel Tambahan)

```mermaid
erDiagram
    fgd_sessions ||--o{ fgd_analysis_runs : "has_runs"
    fgd_transcripts ||--o{ fgd_analysis_runs : "analyzed_by"
    fgd_analysis_runs ||--o{ fgd_analysis_checkpoints : "tracks_chunks"
    fgd_analysis_runs ||--o{ fgd_system1_findings : "produces_s1"
    fgd_analysis_runs ||--o{ fgd_system2_verifications : "produces_s2"
    fgd_qualitative_themes ||--o{ fgd_system2_verifications : "promoted_to (optional)"
```

### Data Dictionary Ringkas
1. **`fgd_analysis_runs`**:
   - `id` (`INT PK AUTO_INCREMENT`), `run_uuid` (`VARCHAR(64) UNIQUE NOT NULL`)
   - `session_id` (`INT NOT NULL FK -> fgd_sessions.id ON DELETE CASCADE`)
   - `transcript_id` (`INT NOT NULL FK -> fgd_transcripts.id ON DELETE CASCADE`)
   - `version_number` (`INT NOT NULL`), `is_active` (`TINYINT NOT NULL DEFAULT 0`), `is_draft` (`TINYINT NOT NULL DEFAULT 1`)
   - `method_version` (`VARCHAR(50) NOT NULL DEFAULT 'v2.0-two-layer'`)
   - `provider` (`VARCHAR(50) NOT NULL`), `model` (`VARCHAR(100) NOT NULL`)
   - `status` (`VARCHAR(20) NOT NULL DEFAULT 'PENDING'` — `PENDING|RUNNING|PAUSED|COMPLETED|FAILED|CANCELLED`)
   - `current_stage` (`VARCHAR(30) NOT NULL DEFAULT 'INIT'` — `INIT|SYSTEM_1|SYSTEM_2|DONE`)
   - `progress_current` (`INT NOT NULL DEFAULT 0`), `progress_total` (`INT NOT NULL DEFAULT 0`)
   - `worker_lock_id` (`VARCHAR(64) NULL`), `locked_at` (`DATETIME NULL`), `last_heartbeat_at` (`DATETIME NULL`)
   - `token_usage_json` (`MEDIUMTEXT NULL`), `error_message` (`TEXT NULL`)
   - `started_by` (`INT NOT NULL`), `started_by_name` (`VARCHAR(255) NOT NULL`)
   - `started_at` (`DATETIME NULL`), `finished_at` (`DATETIME NULL`), `created_at` (`DATETIME`), `updated_at` (`DATETIME`)
   - Indeks unik `(session_id, version_number)` mencegah duplikasi nomor versi.

2. **`fgd_analysis_checkpoints`**:
   - `id` (`INT PK AUTO_INCREMENT`), `run_id` (`INT NOT NULL FK -> fgd_analysis_runs.id ON DELETE CASCADE`)
   - `stage` (`VARCHAR(30) NOT NULL`), `chunk_index` (`INT NOT NULL`)
   - `segment_start` (`INT NOT NULL`), `segment_end` (`INT NOT NULL`)
   - `idempotency_key` (`VARCHAR(128) NOT NULL`)
   - `status` (`VARCHAR(20) NOT NULL DEFAULT 'PENDING'` — `PENDING|RUNNING|COMPLETED|FAILED`)
   - `attempt_count` (`INT NOT NULL DEFAULT 0`), `error_message` (`TEXT NULL`), `completed_at` (`DATETIME NULL`)
   - Indeks unik `(run_id, idempotency_key)` mencegah duplikasi checkpoint.

3. **`fgd_system1_findings`**:
   - `id` (`INT PK AUTO_INCREMENT`), `run_id` (`INT NOT NULL FK -> fgd_analysis_runs.id ON DELETE CASCADE`)
   - `session_id` (`INT NOT NULL`), `chunk_index` (`INT NOT NULL`), `idempotency_key` (`VARCHAR(128) NOT NULL`)
   - `aspect_code` (`VARCHAR(5) NOT NULL` — `O|P|K|L|B|N|X`), `theme_label` (`VARCHAR(255) NOT NULL`), `subtheme_label` (`VARCHAR(255) NULL`)
   - `is_sdm_authority` (`TINYINT NOT NULL DEFAULT 1`), `issue_indication` (`TEXT NOT NULL`), `preliminary_hypothesis` (`TEXT NOT NULL`)
   - `contradiction_flag` (`TINYINT NOT NULL DEFAULT 0`), `ambiguity_notes` (`TEXT NULL`)
   - `evidence_json` (`MEDIUMTEXT NOT NULL`), `raw_json` (`MEDIUMTEXT NULL`), `created_at` (`DATETIME`)
   - Indeks unik `(run_id, idempotency_key)` mencegah duplikasi temuan saat retry/recovery.
   - *Catatan Metodologis:* Tidak menyimpan `speaker_pseudonym`, `is_minority_voice`, `sentiment`, maupun `emotion`.

4. **`fgd_system2_verifications`**:
   - `id` (`INT PK AUTO_INCREMENT`), `run_id` (`INT NOT NULL FK -> fgd_analysis_runs.id ON DELETE CASCADE`)
   - `session_id` (`INT NOT NULL`), `aspect_code` (`VARCHAR(5) NOT NULL` — `O|P|K|L|B|N|X`)
   - `theme_label` (`VARCHAR(255) NOT NULL`), `hypothesis_text` (`TEXT NOT NULL`)
   - `verification_status` (`VARCHAR(30) NOT NULL` — `TERVERIFIKASI|TERBANTAH|PARSIAL|PERLU_DATA_TAMBAHAN`)
   - `evidence_strength` (`VARCHAR(20) NOT NULL` — `KUAT|SEDANG|LEMAH`), `analytical_confidence` (`VARCHAR(20) NOT NULL` — `TINGGI|SEDANG|RENDAH`)
   - `supporting_evidence_json` (`MEDIUMTEXT NOT NULL`), `contradicting_evidence_json` (`MEDIUMTEXT NULL`)
   - `facts_vs_interpretation` (`MEDIUMTEXT NULL`), `root_cause_analysis` (`MEDIUMTEXT NULL`)
   - `triangulation_notes` (`MEDIUMTEXT NULL`), `recommended_action` (`MEDIUMTEXT NULL`)
   - `prominence_score` (`INT NOT NULL DEFAULT 0`), `is_top_priority` (`TINYINT NOT NULL DEFAULT 0`)
   - `human_review_status` (`VARCHAR(20) NOT NULL DEFAULT 'DRAF'` — `DRAF|DISETUJUI|DIKOREKSI|DITOLAK`)
   - `human_review_notes` (`TEXT NULL`), `reviewed_by` (`INT NULL`), `reviewed_at` (`DATETIME NULL`)
   - `promoted_theme_id` (`INT NULL FK -> fgd_qualitative_themes.id ON DELETE SET NULL`), `created_at` (`DATETIME`)

## 6. Risiko Perubahan & Mitigasi

- **Konflik migrasi DDL pada database produksi:** Semua tabel baru menggunakan `CREATE TABLE IF NOT EXISTS` tanpa menyentuh tabel lama.
- **Kebijakan privasi provider eksternal:** Belum diverifikasi dari sisi kontrak akun provider; dijaga melalui feature flag `ai_two_layer_enabled = '0'` dan audit log bebas isi transkrip.
- **Restart container saat job aktif:** Dimigitasikan melalui `worker_lock_id`, `last_heartbeat_at`, dan deteksi stale run (`detectStaleRun`).

## 7. Rencana Pengujian Tahap 1

1. `tsc --noEmit` dan `npm run build` sebelum & sesudah perubahan.
2. Seluruh unit test eksisting (regresi 37 test non-MySQL).
3. Unit test baru (`tests/fgd-phase1-foundation.test.ts`): versioning, pencegahan penghapusan historis, chunking & idempotency, stale-run recovery, adapter timeout/retry, validasi DDL non-destruktif.
4. Uji integrasi MySQL ditandai sebagai `BELUM DIVERIFIKASI` di mesin lokal (tidak ada MySQL lokal) beserta instruksi verifikasi di lingkungan MySQL.
