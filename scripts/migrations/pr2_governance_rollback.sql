-- PR2 Rollback Skrip Manual
DROP TABLE IF EXISTS fgd_session_exclusions;
DROP TABLE IF EXISTS fgd_session_access;

ALTER TABLE fgd_transcripts
  DROP COLUMN recording_deleted_at,
  DROP COLUMN retention_until,
  DROP COLUMN is_current,
  DROP COLUMN version;

ALTER TABLE fgd_qualitative_themes
  DROP COLUMN deleted_by,
  DROP COLUMN deleted_at,
  DROP COLUMN reviewed_by,
  DROP COLUMN updated_by,
  DROP COLUMN theme_status;

ALTER TABLE users DROP COLUMN is_reviewer;
