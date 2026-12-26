/**
 * Additive, idempotent DDL for FGD D1/D2 Panel & Voting Versioning.
 * Safe to run repeatedly on MySQL 8+. Never drops, truncates, or deletes historical rows.
 */

export const FGD_D2_PANEL_TABLES_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS fgd_d2_panel_versions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    panel_version INT NOT NULL,
    is_simulation TINYINT(1) NOT NULL DEFAULT 0,
    participants INT NOT NULL,
    counts_checked_twice TINYINT(1) NOT NULL DEFAULT 0,
    d1_cards_json LONGTEXT NULL,
    panel_themes_json LONGTEXT NOT NULL,
    runoffs_json LONGTEXT NULL,
    final_votes_json LONGTEXT NULL,
    notes_json LONGTEXT NULL,
    order_status VARCHAR(24) NOT NULL,
    can_confirm_order TINYINT(1) NOT NULL DEFAULT 0,
    top3_json TEXT NULL,
    final_status VARCHAR(24) NOT NULL,
    final_leaders_json TEXT NULL,
    stickers_json LONGTEXT NULL,
    critical_ids_json TEXT NULL,
    runoff_trace_json LONGTEXT NULL,
    issues_json LONGTEXT NULL,
    review_status VARCHAR(24) NOT NULL DEFAULT 'DRAF',
    ratification_status VARCHAR(24) NOT NULL DEFAULT 'UNRATIFIED',
    is_active_version TINYINT(1) NOT NULL DEFAULT 1,
    revision_reason TEXT NULL,
    created_by_id INT NULL,
    created_by_name VARCHAR(120) NULL,
    created_by_role VARCHAR(40) NULL,
    confirmed_by_id INT NULL,
    confirmed_by_name VARCHAR(120) NULL,
    confirmed_at DATETIME NULL,
    ratified_by_id INT NULL,
    ratified_by_name VARCHAR(120) NULL,
    ratified_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_fgd_d2_session_version (session_id, panel_version),
    KEY idx_fgd_d2_session_active (session_id, is_active_version),
    KEY idx_fgd_d2_simulation (is_simulation)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];
