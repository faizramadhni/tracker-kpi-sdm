# Kebutuhan Deployment & Konfigurasi Staging (FGD AI Two-Layer)

Dokumen ini menjadi panduan administrator server untuk menyiapkan lingkungan **staging terpisah** dari produksi (`https://kpisdm.dareliman.or.id/`) tanpa mencantumkan secret atau kredensial.

---

## 1. Isolasi Lingkungan Staging
1. Buat aplikasi staging terpisah di EasyPanel (mis. `faiz-staging`) beserta instance/schema **MySQL staging tersendiri** (dilarang mengarah ke database produksi).
2. Gunakan cabang/build yang sama dengan kode hasil Tahap 1–4 + Validasi RBAC.
3. Gunakan **hanya data uji teranonimkan** pada database staging; jangan menyalin atau memodifikasi data historis produksi untuk keperluan pengujian.

---

## 2. Environment Variable yang Disediakan Administrator Server
Konfigurasikan variabel berikut pada panel environment server staging (jangan disimpan di repositori):
- **Database Staging:** `DATABASE_URL` (atau `MYSQL_URL`) **atau** kombinasi `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, serta `MYSQL_SSL` (`true`/`1` bila TLS aktif).
- **Autentikasi & Sesi:** `SESSION_SECRET` (unik untuk staging, berbeda dari produksi).
- **Provider AI (khusus staging):** `AI_API_KEY` dan opsional `AI_OPENAI_BASE_URL` (hanya diuji di staging).
- **Feature Flag:** Pastikan `ai_two_layer_enabled` di `system_settings` bernilai `'0'` saat boot awal; aktifkan ke `'1'` **hanya di staging** setelah verifikasi database selesai.

---

## 3. Enam Akun Uji Staging (RBAC)
Siapkan 6 akun uji terpisah di database staging untuk menguji UI & endpoint API secara langsung:
1. `SUPER_ADMIN`
2. `ADMIN` (Kabid/Kabag SDM)
3. `KOORDINATOR` (ditugaskan ke sesi uji tertentu via `fgd_session_access`)
4. `STAF_SDM` (ditugaskan ke sesi uji tertentu via `fgd_session_access`)
5. `PIMPINAN`
6. `VISITOR`

---

## 4. Urutan Eksekusi Validasi Staging (Terpisah: DB vs HTTP API)
1. **Validasi Koneksi & Database Layer (tanpa menjalankan HTTP):**
   ```powershell
   node .\scripts\verify-fgd-v2-mysql.mjs
   ```
   Memverifikasi pre-flight koneksi (`SELECT 1`), keberadaan 5 tabel baru, `ai_two_layer_enabled = '0'`, foreign key `ON DELETE SET NULL`, dan rollback transaksi InnoDB.
2. **Validasi HTTP API & RBAC (setelah server staging berjalan):**
   - Uji `GET/POST /api/fgd/analysis-runs`, `GET/PATCH /api/fgd/analysis-runs/[id]`, dan `POST /api/fgd/analysis-runs/[id]/system2` dengan cookie sesi masing-masing dari 6 akun staging.
   - Uji alur E2E (upload transkrip teranonimkan → System 1 → rekonsiliasi → System 2 → Human Decision Gate `review_s2` → pengesahan `ratify`), konflik pengesahan lintas versi (`v1` vs `v2`), dan simulasi ketahanan (timeout, recovery, worker lock).
