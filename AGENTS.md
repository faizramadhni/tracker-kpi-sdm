# AGENTS.md — Pedoman Pengembangan & Tata Kelola Agen (Tracker KPI SDM-CUS-002)

Setiap agen atau pengembang yang bekerja pada repositori ini wajib mematuhi aturan berikut.

---

## 1. Prinsip Mutlak Perubahan Kode & Database
1. **EXTEND, VERSION, PRESERVE:** Jangan menghapus atau menimpa modul, API, UI, maupun data historis yang sudah berjalan. Jika membuat sistem baru, buat versi/modul terpisah secara aditif.
2. **Database Safety:** Dilarang melakukan `DROP`, `TRUNCATE`, atau `DELETE` destruktif pada migrasi skema. Semua migrasi di `src/lib/db.ts` (dan `src/lib/fgd-ai-v2-ddl.ts`) harus idempoten dan aditif (`CREATE TABLE IF NOT EXISTS`, `ensureColumn`, `ensureIndex`).
3. **Feature Flag:** Fitur eksperimental atau integrasi AI baru wajib di-gate dengan flag di `system_settings` dengan nilai default `'0'` (nonaktif).

---

## 2. Aturan Privasi, Anonimisasi & Integritas KPI
1. **Tanpa Skor Individu di DB:** Tabel `employees` hanya menyimpan roster & flag biner `survey_p1_filled`/`survey_p2_filled`.
2. **Disclosure Control (`src/lib/disclosure.ts`):**
   - `min_cell_n = max(5, min_respondent_threshold)`.
   - Sel ber-`N < 5` dihapus di server (bukan sekadar disembunyikan di CSS) atau digabung (`Level A–C`, `Gabungan Unit (N < 5)` bila gabungan `>= 5`).
   - Terapkan penekanan pelengkap dan penyembunyian `0%`/`100%` untuk `N < 10`.
3. **Perhitungan KPI Tunggal (`src/lib/kpi-calculation.ts`):** Semua metrik resmi Dashboard, Results, Reports, dan SIMAK Import wajib menggunakan `computeOfficialKpiSummary()`. Dilarang mengembalikan angka hardcode cadangan.
4. **Kerahasiaan FGD & Audit Log:**
   - Konten mentah FGD, observasi, dan kutipan belum disetujui hanya untuk `ADMIN`/`SUPER_ADMIN` (serta tunduk pada `fgd_session_exclusions`).
   - Isi transkrip mentah **dilarang** masuk ke `audit_logs` (catat hanya metadata seperti `run_id`, `size`, `hash`).
   - Kutipan ekspor wajib memiliki `quote_approved = 1` (maks. 2 kalimat, bebas PII & penanda pembicara).

---

## 3. Aturan Metodologis Analisis AI FGD (System 1 & System 2)
1. **Satu Transkrip Utuh:** SDM mengunggah satu transkrip lengkap; pemecahan (*chunking*) dilakukan internal secara teknis dengan overlap, dan hasil akhirnya direkonsiliasi di tingkat satu sesi.
2. **Tanpa Atribusi Pembicara:** Jangan membuat `speaker_pseudonym`, jangan menghitung jumlah pegawai yang menyampaikan isu, jangan mengidentifikasi suara mayoritas/minoritas, dan jangan menyimpulkan durasi tanpa timestamp valid.
3. **Klasifikasi Aspek Resmi (`O, P, K, L, B, N, X`):**
   - `O` (Organization), `P` (Work), `K` (Personal Development & Career), `L` (Work Environment), `B` (Benefits & Compensation), `N` (Commitment & Values), `X` (Other / di luar enam aspek).
   - Pisahkan kategori tema dari kewenangan penyelesaian masalah (SDM vs non-SDM).
4. **Pemisahan Tugas Lapisan AI:**
   - **System 1:** Deteksi awal, tema/subtema, indikasi masalah, hipotesis awal, kutipan sumber, indikasi kontradiksi (bukan akar masalah final).
   - **System 2:** Memeriksa ulang transkrip lengkap + temuan S1 + data CSI/KPI untuk menguji hipotesis (`TERVERIFIKASI`, `TERBANTAH`, `PARSIAL`, `PERLU_DATA_TAMBAHAN`), RCA, kekuatan bukti, keyakinan analisis, dan rekomendasi.
   - **Prioritas AI vs Stiker:** Penentuan 3 tema menonjol AI (berdasarkan kedalaman, kejelasan, dampak, relevansi, kekuatan bukti) terpisah dari voting stiker peserta FGD.
5. **Human Decision Gate:** Semua hasil AI berstatus `DRAF` hingga diperiksa dan disetujui/dikoreksi/ditolak oleh manusia yang berwenang.

---

## 4. Verifikasi Wajib Sebelum Selesai
- Jalankan `tsc --noEmit`, `next build`, dan seluruh unit test non-MySQL melalui `tsconfig.test.json`.
- Jangan mengklaim tes MySQL lulus jika tidak dijalankan pada lingkungan dengan MySQL aktif; tandai sebagai `BELUM DIVERIFIKASI`.
