# Checklist Migrasi Database — Tracker KPI SDM-CUS-002

Jalankan skrip migrasi secara manual pada database produksi setelah peninjauan.

## 1. Wajib (Additive)
- `scripts/migrations/pr3_unified_up.sql` (skrip rollback: `scripts/migrations/pr3_unified_rollback.sql`) — menambah tabel `fgd_theme_votes`, `fgd_transcript_segments`, `fgd_recommendations`, serta kolom pemetaan, triangulasi, analisis, dan indeks pada `fgd_qualitative_themes`.

## 2. Disarankan (Opsional)
- **Trigger Append-Only pada `audit_logs`** (`BEFORE UPDATE` dan `BEFORE DELETE` di `scripts/migrations/`): bersifat **disarankan (opsional)**. Jika lingkungan hosting/MySQL tidak memberikan hak istimewa `TRIGGER` atau `SUPER`, aplikasi tetap berjalan normal dan `audit_logs` tetap hanya menerima `INSERT` dari kode aplikasi.
