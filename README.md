# Tracker KPI SDM-CUS-002 (Tingkat Kepuasan Kerja Pegawai)

Aplikasi web internal **Bidang SDM Yayasan Dar el-Iman** untuk mengelola seluruh siklus KPI **SDM-CUS-002** (bobot 15%, target 80% pegawai puas, periode Jul 2026–Jun 2027).

> Catatan: Aplikasi ini **tidak menggantikan survei** (survei tetap dijalankan di SIMAK). Aplikasi ini mengelola rencana kerja, gerbang keputusan, pengumpulan dokumen, monitoring agregat, hasil & tindak lanjut, FGD, risiko, anggaran, pelaporan, dan jejak audit.

## Teknologi
- **Framework**: Next.js 15 (App Router, TypeScript)
- **Styling**: Tailwind CSS 4 (responsif untuk desktop & HP)
- **Basis Data**: SQLite lokal via `node:sqlite` (`data/tracker_kpi.db`)
- **Ekspor**: `jspdf` (PDF) & `docx` (DOCX)

## Prasyarat & Instalasi
1. Pastikan **Node.js LTS** (v22.5+ atau v24/v26 dengan dukungan `node:sqlite`) sudah terpasang.
2. Pasang dependensi:
   ```bash
   npm install
   ```
3. Jalankan mode pengembangan:
   ```bash
   npm run dev
   ```
   Atau bangun & jalankan mode produksi:
   ```bash
   npm run build
   npm start
   ```
4. Buka `http://localhost:3000` di peramban. Basis data SQLite dan data awal akan dibuat otomatis saat pertama kali diakses.

## Akun Bawaan (RBAC)
- **Admin (Kepala Bidang SDM)**: `admin` / `admin123`
- **Koordinator (Kabag Legal & Personalia)**: `kabag.legal` / `sdm123`
- **Koordinator (Kabag Recruitment & Pengembangan)**: `kabag.rek` / `sdm123`
- **Staf SDM**: `staf.sdm` / `sdm123`
- **Pimpinan (Ketua Yayasan — hanya lihat agregat)**: `pimpinan` / `pimpinan123`

## Cara Menambah Pengguna
1. Masuk menggunakan akun **Admin** (`admin`).
2. Buka menu **11. Register & Audit Log** (`/audit-log`).
3. Klik tombol **Tambah Pengguna**, isi `username`, `nama lengkap`, `peran`, `jabatan`, dan `kata sandi awal`, lalu klik **Simpan Pengguna**.
4. Seluruh penambahan pengguna dan perubahan data otomatis tercatat pada tabel `audit_logs`.

## Batasan Penyamaran Transkrip FGD
Penyamaran otomatis (`anonymizeTranscriptText` di `src/lib/fgd-transcript-analyzer.ts`) menyamarkan email, nomor telepon Indonesia, NIP, panggilan bergelar (`Ustadz/Ustadzah/Ust./Bapak/Ibu/Pak/Bu + nama`), nama lengkap dari `employees` (aktif & nonaktif), token nama `>= 4` huruf, serta daftar kata tambahan per sesi (`extra_mask_words`).

**Batasan yang perlu diperhatikan**:
- Nama panggilan, inisial, atau alias di luar tabel `employees` dan `extra_mask_words` tidak dijamin 100% terdeteksi; staf SDM tetap wajib memeriksa hasil anonimisasi sebelum menyetujui kutipan (`quote_approved = 1`).
- Kata atau panggilan `<= 3` huruf (misalnya `"Ali"`, `"Nur"`, `"Edi"`) **tidak** disamarkan bila berdiri sendiri agar tidak merusak kata umum Bahasa Indonesia, kecuali didahului gelar (`Ustadz Ali`), cocok persis dengan nama lengkap terdaftar, atau dimasukkan secara manual ke `extra_mask_words`.
- Kata umum yang berbunyi seperti nama tidak disamarkan bila tidak terdaftar di `employees` dan tidak didahului gelar.

## Kebijakan Retensi Transkrip & Cadangan Database
- Batas retensi transkrip (`fgd_transcripts.retention_until`) dihitung dari `system_settings.transcript_retention_days` (default `30` hari) sejak laporan berstatus **Final** disetujui. Tidak ada penghapusan otomatis; Peninjau mendapat daftar pengingat pada `/api/fgd/transcript/retention` dan SDM menandai rekaman dihapus secara manual (`mark_recording_deleted`).
- **Perhatian Cadangan (Backup) Database**: Cadangan otomatis MySQL (snapshot harian/mingguan di EasyPanel atau dump manual) dapat menyimpan salinan teks transkrip lebih lama daripada `retention_until`. Pemilik sistem wajib menerapkan rotasi/kedaluwarsa cadangan (maksimal sesuai kebijakan retensi Yayasan) serta menghapus dump manual lama setelah masa retensi berakhir.

## Hook Pra-Commit & Tes MySQL Terisolasi
- Menjalankan `npm install` (via skrip `prepare` di `package.json`) akan mengaktifkan hook lokal di `.githooks/pre-commit` (`git config core.hooksPath .githooks`) untuk memblokir commit berkas hasil ekspor (`*.pdf`, `*.docx`, `*.xlsx`, `*.csv`) atau folder data (`data/`, `uploads/`, `exports/`, `scratch/`).
- Untuk menjalankan tes integrasi terhadap MySQL uji terisolasi (memerlukan Docker): `docker compose -f docker-compose.test.yml up -d --wait`. Workflow CI siap salin tersedia di `docs/ci/privacy-check.yml`.

## Catatan Audit Log & Migrasi
- Trigger append-only pada tabel `audit_logs` bersifat **disarankan (opsional)**; lihat `docs/migration-checklist.md`.
