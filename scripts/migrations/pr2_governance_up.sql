-- PR2 Migrasi Additive (dijalankan manual jika auto-migrate belum berjalan)
ALTER TABLE users ADD COLUMN is_reviewer TINYINT NOT NULL DEFAULT 0;

ALTER TABLE fgd_qualitative_themes
  ADD COLUMN theme_status VARCHAR(20) NOT NULL DEFAULT 'Draf',
  ADD COLUMN updated_by INT NULL,
  ADD COLUMN reviewed_by INT NULL,
  ADD COLUMN deleted_at DATETIME NULL,
  ADD COLUMN deleted_by INT NULL;

ALTER TABLE fgd_transcripts
  ADD COLUMN version INT NOT NULL DEFAULT 1,
  ADD COLUMN is_current TINYINT NOT NULL DEFAULT 1,
  ADD COLUMN retention_until VARCHAR(30) NULL,
  ADD COLUMN recording_deleted_at VARCHAR(30) NULL;

CREATE TABLE IF NOT EXISTS fgd_session_access (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  session_id INT NOT NULL,
  user_id INT NOT NULL,
  role_in_session VARCHAR(30) NOT NULL CHECK (role_in_session IN ('FASILITATOR', 'NOTULEN', 'ANALIS')),
  assigned_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fgd_access_session_user (session_id, user_id),
  CONSTRAINT fk_fgd_access_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_fgd_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fgd_session_exclusions (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  session_id INT NOT NULL,
  user_id INT NOT NULL,
  reason TEXT NOT NULL,
  excluded_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fgd_excl_session_user (session_id, user_id),
  CONSTRAINT fk_fgd_excl_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_fgd_excl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
