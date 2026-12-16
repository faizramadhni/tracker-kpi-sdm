-- Migrasi Additive PR3 Terpadu (jalankan manual di produksi setelah peninjauan)
-- Tidak menghapus kolom, tabel, atau data lama.

CREATE TABLE IF NOT EXISTS fgd_theme_votes (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  session_id INT NOT NULL,
  theme_id INT NULL,
  theme_category VARCHAR(150) NOT NULL,
  cards_green INT NOT NULL DEFAULT 0,
  cards_yellow INT NOT NULL DEFAULT 0,
  cards_blue INT NOT NULL DEFAULT 0,
  stickers INT NOT NULL DEFAULT 0,
  tradeoff_votes INT NOT NULL DEFAULT 0,
  entered_by VARCHAR(100) NULL,
  entered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_fgd_votes_session_id (session_id),
  INDEX idx_fgd_votes_theme_id (theme_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fgd_transcript_segments (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  transcript_id INT NOT NULL,
  seq INT NOT NULL,
  text TEXT NOT NULL,
  INDEX idx_fgd_segments_transcript_id (transcript_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fgd_recommendations (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  jenis VARCHAR(20) NOT NULL DEFAULT 'REKOMENDASI',
  theme_id INT NULL,
  aspek VARCHAR(120) NULL,
  isi TEXT NOT NULL,
  golongan VARCHAR(20) NULL,
  tipe VARCHAR(30) NULL,
  bidang_terlibat VARCHAR(255) NULL,
  indikator_awal TEXT NULL,
  opsi_dan_risiko TEXT NULL,
  batas_waktu VARCHAR(100) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAF',
  created_by INT NULL,
  updated_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_fgd_rec_theme_id (theme_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE fgd_qualitative_themes
  ADD COLUMN IF NOT EXISTS mapping_status VARCHAR(20) NOT NULL DEFAULT 'USULAN',
  ADD COLUMN IF NOT EXISTS mapped_aspect VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS mapped_items VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS mapping_confirmed_by VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS mapping_confirmed_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS status_triangulasi VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS bukti_triangulasi TEXT NULL,
  ADD COLUMN IF NOT EXISTS situasi TEXT NULL,
  ADD COLUMN IF NOT EXISTS perbedaan_pendapat TEXT NULL,
  ADD COLUMN IF NOT EXISTS keyakinan VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS keyakinan_alasan TEXT NULL,
  ADD COLUMN IF NOT EXISTS bukti TEXT NULL,
  ADD COLUMN IF NOT EXISTS analysis_source VARCHAR(20) NOT NULL DEFAULT 'MANUAL';

CREATE INDEX IF NOT EXISTS idx_fgd_themes_session_id ON fgd_qualitative_themes (session_id);
CREATE INDEX IF NOT EXISTS idx_fgd_themes_category ON fgd_qualitative_themes (theme_category);
CREATE INDEX IF NOT EXISTS idx_survey_agg_unit_id ON survey_aggregate_results (unit_id);
