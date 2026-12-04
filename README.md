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
