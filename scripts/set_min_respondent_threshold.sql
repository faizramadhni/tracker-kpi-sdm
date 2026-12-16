-- Skrip SQL manual untuk menaikkan ambang kerahasiaan minimum responden per sel ke >= 5.
-- Jalankan secara manual oleh pemilik setelah tinjauan. Jangan dijalankan otomatis dari kode.

UPDATE system_settings
SET value = '5',
    updated_at = NOW()
WHERE `key` = 'min_respondent_threshold'
  AND (value IS NULL OR CAST(value AS SIGNED) < 5);

INSERT INTO system_settings (`key`, value, description, updated_at)
SELECT 'min_respondent_threshold', '5', 'Ambang pelaporan minimum responden per unit/level (minimal 5)', NOW()
WHERE NOT EXISTS (
  SELECT 1 FROM system_settings WHERE `key` = 'min_respondent_threshold'
);
