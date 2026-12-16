-- Rollback Migrasi PR3 Terpadu (jalankan manual hanya jika ingin membatalkan skema PR3)

DROP INDEX IF EXISTS idx_fgd_themes_session_id ON fgd_qualitative_themes;
DROP INDEX IF EXISTS idx_fgd_themes_category ON fgd_qualitative_themes;
DROP INDEX IF EXISTS idx_survey_agg_unit_id ON survey_aggregate_results;

ALTER TABLE fgd_qualitative_themes
  DROP COLUMN IF EXISTS mapping_status,
  DROP COLUMN IF EXISTS mapped_aspect,
  DROP COLUMN IF EXISTS mapped_items,
  DROP COLUMN IF EXISTS mapping_confirmed_by,
  DROP COLUMN IF EXISTS mapping_confirmed_at,
  DROP COLUMN IF EXISTS status_triangulasi,
  DROP COLUMN IF EXISTS bukti_triangulasi,
  DROP COLUMN IF EXISTS situasi,
  DROP COLUMN IF EXISTS perbedaan_pendapat,
  DROP COLUMN IF EXISTS keyakinan,
  DROP COLUMN IF EXISTS keyakinan_alasan,
  DROP COLUMN IF EXISTS bukti,
  DROP COLUMN IF EXISTS analysis_source;

DROP TABLE IF EXISTS fgd_recommendations;
DROP TABLE IF EXISTS fgd_transcript_segments;
DROP TABLE IF EXISTS fgd_theme_votes;
