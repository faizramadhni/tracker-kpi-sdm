import mysql, { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { resolveSurveyPeriodKey } from "./kpi-calculation";
import { hashPassword } from "./auth-utils";
import { importFgdSeedIfNeeded } from "./fgd-seed";
import {
  FGD_NATIVE_REVIEW_LOG_DDL,
  FGD_V2_PHASE1_TABLES_DDL,
} from "./fgd-ai-v2-ddl";
import { FGD_D2_PANEL_TABLES_DDL } from "./fgd-d2-ddl";
import { REVIEW_DDL } from "./fgd-review-snapshot";

export type UserRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "KOORDINATOR"
  | "STAF_SDM"
  | "PIMPINAN"
  | "VISITOR";

declare global {
  var __kpiMysqlPool: Pool | undefined;
  var __kpiDbInitPromise: Promise<void> | undefined;
}

function getPoolConfig(): mysql.PoolOptions {
  const connectionUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const sslEnabled =
    process.env.MYSQL_SSL === "true" || process.env.MYSQL_SSL === "1";

  const allowPublicKeyRetrieval =
    process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL !== "false" && !sslEnabled;

  if (connectionUrl) {
    return {
      uri: connectionUrl,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      dateStrings: true,
      charset: "utf8mb4",
      allowPublicKeyRetrieval,
      ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
    };
  }

  return {
    host: process.env.MYSQL_HOST || "localhost",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "",
    database: process.env.MYSQL_DATABASE || "tracker_kpi",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    charset: "utf8mb4",
    allowPublicKeyRetrieval,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

function getPool(): Pool {
  if (!global.__kpiMysqlPool) {
    global.__kpiMysqlPool = mysql.createPool(getPoolConfig());
  }
  return global.__kpiMysqlPool;
}

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(191) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'KOORDINATOR', 'STAF_SDM', 'PIMPINAN', 'VISITOR')),
    job_title VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    is_active TINYINT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS system_settings (
    \`key\` VARCHAR(191) NOT NULL PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT,
    updated_by INT,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT,
    user_name VARCHAR(255) NOT NULL,
    user_role VARCHAR(50) NOT NULL,
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id VARCHAR(191),
    summary TEXT NOT NULL,
    old_value MEDIUMTEXT,
    new_value MEDIUMTEXT,
    reason TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS decision_gates (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'BELUM' CHECK (status IN ('BELUM', 'TERPENUHI')),
    approved_by VARCHAR(255),
    approved_at VARCHAR(50),
    evidence_url TEXT,
    notes TEXT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS workplan_tasks (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    parent_id INT NULL,
    code VARCHAR(50) NOT NULL,
    title VARCHAR(500) NOT NULL,
    output_evidence TEXT NOT NULL,
    pic VARCHAR(255) NOT NULL,
    start_date VARCHAR(30) NOT NULL,
    end_date VARCHAR(30) NOT NULL,
    actual_end_date VARCHAR(30),
    status VARCHAR(30) NOT NULL DEFAULT 'BELUM' CHECK (status IN ('BELUM', 'BERJALAN', 'SELESAI', 'TERLAMBAT', 'TERBLOKIR')),
    dependency_codes VARCHAR(255),
    required_gate_code VARCHAR(20),
    schedule_warning TEXT,
    evidence_file_path TEXT,
    evidence_link TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_workplan_parent FOREIGN KEY (parent_id) REFERENCES workplan_tasks(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS workplan_date_logs (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    task_id INT NOT NULL,
    old_start VARCHAR(30) NOT NULL,
    old_end VARCHAR(30) NOT NULL,
    new_start VARCHAR(30) NOT NULL,
    new_end VARCHAR(30) NOT NULL,
    reason TEXT NOT NULL,
    changed_by VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_date_logs_task FOREIGN KEY (task_id) REFERENCES workplan_tasks(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS data_documents (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(500) NOT NULL,
    category VARCHAR(100) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'DIMINTA' CHECK (status IN ('DIMINTA', 'DITERIMA', 'DIVERIFIKASI', 'DITOLAK')),
    pic VARCHAR(255) NOT NULL,
    due_date VARCHAR(30),
    received_date VARCHAR(30),
    blocking_stage_code VARCHAR(50),
    notes TEXT,
    file_path TEXT,
    version VARCHAR(50) NOT NULL DEFAULT 'v1.0',
    owner_name VARCHAR(255) NOT NULL,
    approved_by VARCHAR(255),
    approved_at VARCHAR(50),
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS units (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(191) NOT NULL UNIQUE,
    parent_unit_id INT NULL,
    active_employees INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_units_parent FOREIGN KEY (parent_unit_id) REFERENCES units(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS employees (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    nip VARCHAR(100) NOT NULL UNIQUE,
    nama VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    unit_id INT NULL,
    job_level VARCHAR(255) NOT NULL,
    employment_status VARCHAR(100) NOT NULL DEFAULT 'Aktif',
    tenure_years DOUBLE DEFAULT 0,
    is_active TINYINT NOT NULL DEFAULT 1,
    survey_p1_filled TINYINT NOT NULL DEFAULT 0,
    survey_p2_filled TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_employees_unit FOREIGN KEY (unit_id) REFERENCES units(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS survey_monitoring_snapshots (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    unit_id INT NOT NULL,
    invited_count INT NOT NULL DEFAULT 0,
    responded_count INT NOT NULL DEFAULT 0,
    recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_by VARCHAR(255) NOT NULL,
    CONSTRAINT fk_snapshots_unit FOREIGN KEY (unit_id) REFERENCES units(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS survey_nudge_logs (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    unit_id INT NULL,
    action_date VARCHAR(30) NOT NULL,
    action_taken TEXT NOT NULL,
    pic VARCHAR(255) NOT NULL,
    created_by VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_nudge_unit FOREIGN KEY (unit_id) REFERENCES units(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS survey_aggregate_results (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    round VARCHAR(10) NOT NULL CHECK (round IN ('P1', 'P2')),
    unit_id INT NULL,
    job_level VARCHAR(255),
    dimension VARCHAR(255) NOT NULL,
    respondent_count INT NOT NULL DEFAULT 0,
    avg_csi DOUBLE,
    satisfied_pct DOUBLE,
    enps_promoter_pct DOUBLE,
    enps_passive_pct DOUBLE,
    enps_detractor_pct DOUBLE,
    imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_agg_unit FOREIGN KEY (unit_id) REFERENCES units(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS priority_issues (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    problem_statement TEXT NOT NULL,
    evidence TEXT,
    root_cause TEXT,
    is_hypothesis TINYINT NOT NULL DEFAULT 1,
    impact_score INT DEFAULT 3,
    urgency_score INT DEFAULT 3,
    cost_score INT DEFAULT 3,
    risk_score INT DEFAULT 3,
    feasibility_score INT DEFAULT 3,
    priority_level VARCHAR(50) DEFAULT 'SEDANG',
    intervention_plan TEXT,
    pic VARCHAR(255),
    schedule VARCHAR(255),
    estimated_cost DOUBLE,
    output_target TEXT,
    outcome_indicator TEXT,
    eval_method TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'TERBUKA',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_job_groups (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(50) NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    level_mapping_desc TEXT NOT NULL,
    mapped_job_levels VARCHAR(255) NULL,
    target_participants INT NOT NULL DEFAULT 7,
    sort_order INT NOT NULL DEFAULT 1,
    fgd_policy VARCHAR(50) NULL,
    alternative_policy TEXT NULL,
    policy_reason TEXT NULL,
    merge_with VARCHAR(50) NULL,
    session_codes VARCHAR(100) NULL,
    subgroup_rule_json TEXT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_session_plans (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(30) NOT NULL UNIQUE,
    label VARCHAR(255) NOT NULL,
    job_group_codes VARCHAR(100) NOT NULL,
    subgroup VARCHAR(100) NULL,
    priority INT NOT NULL DEFAULT 1,
    focus_dimensions VARCHAR(255) NOT NULL,
    modules VARCHAR(100) NOT NULL,
    duration_minutes INT NOT NULL DEFAULT 120,
    target_main INT NOT NULL DEFAULT 10,
    target_reserve INT NOT NULL DEFAULT 2,
    sort_order INT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_protocol_configs (
    config_key VARCHAR(100) NOT NULL PRIMARY KEY,
    config_json MEDIUMTEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_questions (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(50) NULL UNIQUE,
    dimension VARCHAR(255) NOT NULL,
    module_code VARCHAR(50) NULL,
    target_group_id INT NULL,
    core_question TEXT NOT NULL,
    probing_notes TEXT,
    purpose TEXT,
    applies_to_sessions TEXT NULL,
    core_for_sessions TEXT NULL,
    linked_survey_items VARCHAR(255) NULL,
    decision_question VARCHAR(100) NULL,
    phase VARCHAR(100) NULL,
    evidence_note_sdm_only TEXT NULL,
    sort_order INT NOT NULL DEFAULT 1,
    CONSTRAINT fk_fgd_q_group FOREIGN KEY (target_group_id) REFERENCES fgd_job_groups(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_sessions (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    group_id INT NOT NULL,
    plan_code VARCHAR(30) NULL,
    session_date VARCHAR(30) NOT NULL,
    session_time VARCHAR(30) NOT NULL,
    location VARCHAR(255) NOT NULL,
    duration_minutes INT NOT NULL DEFAULT 120,
    facilitator VARCHAR(255) NOT NULL,
    notetaker VARCHAR(255) NOT NULL,
    participant_count INT NOT NULL DEFAULT 0,
    participant_notes_internal TEXT,
    logistics_needs TEXT,
    invitation_status VARCHAR(100) NOT NULL DEFAULT 'Direncanakan',
    budget_item_id INT NULL,
    prep_checklist TEXT,
    recording_or_doc_path TEXT,
    audio_consent_all TINYINT NOT NULL DEFAULT 0,
    recording_deleted_at VARCHAR(30) NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'Terjadwal',
    CONSTRAINT fk_fgd_s_group FOREIGN KEY (group_id) REFERENCES fgd_job_groups(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_session_participants (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    plan_code VARCHAR(30) NOT NULL,
    nip VARCHAR(100) NOT NULL,
    nama VARCHAR(255) NOT NULL,
    job_level VARCHAR(255) NOT NULL,
    unit_name VARCHAR(255) NOT NULL,
    unit_tier VARCHAR(20) NOT NULL DEFAULT 'UMUM',
    is_small_unit TINYINT NOT NULL DEFAULT 0,
    slot_type VARCHAR(20) NOT NULL,
    slot_number INT NOT NULL,
    reason TEXT,
    attendance_status VARCHAR(30) NOT NULL DEFAULT 'TERPILIH',
    locked_by VARCHAR(255) NOT NULL,
    locked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_fgd_plan_nip (plan_code, nip)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_notes (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    question_id INT NULL,
    structured_notes MEDIUMTEXT NOT NULL,
    created_by VARCHAR(255) NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_fgd_notes_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE,
    CONSTRAINT fk_fgd_notes_question FOREIGN KEY (question_id) REFERENCES fgd_questions(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_qualitative_themes (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    theme_category VARCHAR(255) NOT NULL,
    frequency INT NOT NULL DEFAULT 1,
    sticker_count INT NOT NULL DEFAULT 0,
    anonymized_quote TEXT NOT NULL,
    impact_note TEXT NULL,
    root_cause_note TEXT NULL,
    proposed_solution TEXT NULL,
    action_category VARCHAR(10) NULL,
    is_strong_theme TINYINT NOT NULL DEFAULT 0,
    csi_dimension VARCHAR(100) NULL,
    source_type VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
    team_urgency_score INT NOT NULL DEFAULT 3,
    consensus_level VARCHAR(30) NOT NULL DEFAULT 'SEBAGIAN',
    relevance_score INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_fgd_themes_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_transcripts (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    source_filename VARCHAR(255) NULL,
    anonymized_text MEDIUMTEXT NOT NULL,
    pii_masked_count INT NOT NULL DEFAULT 0,
    word_count INT NOT NULL DEFAULT 0,
    segment_count INT NOT NULL DEFAULT 0,
    analysis_json MEDIUMTEXT NOT NULL,
    team_observation_notes TEXT NULL,
    team_consensus_level VARCHAR(30) NOT NULL DEFAULT 'SEBAGIAN',
    team_urgency_score INT NOT NULL DEFAULT 3,
    uploaded_by VARCHAR(255) NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_fgd_transcript_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS issue_fgd_links (
    issue_id INT NOT NULL,
    fgd_session_id INT NOT NULL,
    PRIMARY KEY (issue_id, fgd_session_id),
    CONSTRAINT fk_link_issue FOREIGN KEY (issue_id) REFERENCES priority_issues(id) ON DELETE CASCADE,
    CONSTRAINT fk_link_session FOREIGN KEY (fgd_session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS risks_issues (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    logged_date VARCHAR(30) NOT NULL,
    description TEXT NOT NULL,
    related_stage_code VARCHAR(50),
    impact TEXT NOT NULL,
    risk_level VARCHAR(30) NOT NULL CHECK (risk_level IN ('RENDAH', 'SEDANG', 'TINGGI', 'KRITIS')),
    mitigation TEXT NOT NULL,
    pic VARCHAR(255) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'TERBUKA' CHECK (status IN ('TERBUKA', 'MITIGASI', 'SELESAI')),
    due_date VARCHAR(30),
    created_by VARCHAR(255) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS budget_items (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    category VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    planned_amount DOUBLE,
    actual_amount DOUBLE,
    status VARCHAR(50) NOT NULL DEFAULT 'Belum Diisi',
    evidence_path TEXT,
    updated_by VARCHAR(255),
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_session_access (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    user_id INT NOT NULL,
    role_in_session VARCHAR(30) NOT NULL CHECK (role_in_session IN ('FASILITATOR', 'NOTULEN', 'ANALIS')),
    assigned_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_fgd_access_session_user (session_id, user_id),
    CONSTRAINT fk_fgd_access_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE,
    CONSTRAINT fk_fgd_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_session_exclusions (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    user_id INT NOT NULL,
    reason TEXT NOT NULL,
    excluded_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_fgd_excl_session_user (session_id, user_id),
    CONSTRAINT fk_fgd_excl_session FOREIGN KEY (session_id) REFERENCES fgd_sessions(id) ON DELETE CASCADE,
    CONSTRAINT fk_fgd_excl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS survey_import_metadata (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    round VARCHAR(10) NOT NULL,
    snapshot_date VARCHAR(30) NULL,
    source_label VARCHAR(255) NULL,
    total_respondents INT NOT NULL DEFAULT 0,
    complete_25_count INT NULL,
    satisfied_official_count INT NULL,
    missing_item_count INT NULL,
    duplicate_count INT NULL,
    exact_threshold_count INT NULL,
    csi_histogram_json MEDIUMTEXT NULL,
    is_simulation TINYINT NOT NULL DEFAULT 0,
    imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_theme_votes (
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
    entered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_transcript_segments (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    transcript_id INT NOT NULL,
    seq INT NOT NULL,
    text TEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS fgd_recommendations (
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
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  ...FGD_V2_PHASE1_TABLES_DDL,
  REVIEW_DDL,
];

async function ensureColumn(
  pool: Pool,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const [cols] = await pool.query<RowDataPacket[]>(
    `SHOW COLUMNS FROM \`${table}\` LIKE ?`,
    [column]
  );
  if (cols.length === 0) {
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

async function ensureUniqueIndex(
  pool: Pool,
  table: string,
  indexName: string,
  column: string
): Promise<void> {
  const [idxs] = await pool.query<RowDataPacket[]>(
    `SHOW INDEX FROM \`${table}\` WHERE Key_name = ?`,
    [indexName]
  );
  if (idxs.length === 0) {
    await pool.query(
      `ALTER TABLE \`${table}\` ADD UNIQUE INDEX \`${indexName}\` (\`${column}\`)`
    );
  }
}

async function ensureIndex(
  pool: Pool,
  table: string,
  indexName: string,
  column: string
): Promise<void> {
  const [idxs] = await pool.query<RowDataPacket[]>(
    `SHOW INDEX FROM \`${table}\` WHERE Key_name = ?`,
    [indexName]
  );
  if (idxs.length === 0) {
    await pool.query(
      `ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (\`${column}\`)`
    );
  }
}

async function createSchema(pool: Pool): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await pool.query(stmt);
  }

  // Migrasi aman kolom status partisipasi pada tabel employees yang sudah ada
  await ensureColumn(pool, "employees", "survey_p1_filled", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "employees", "survey_p2_filled", "TINYINT NOT NULL DEFAULT 0");

  // Migrasi aman kolom penyelarasan Modul FGD
  await ensureColumn(pool, "fgd_job_groups", "mapped_job_levels", "VARCHAR(255) NULL");
  await ensureColumn(pool, "fgd_job_groups", "code", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_job_groups", "fgd_policy", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_job_groups", "alternative_policy", "TEXT NULL");
  await ensureColumn(pool, "fgd_job_groups", "policy_reason", "TEXT NULL");
  await ensureColumn(pool, "fgd_job_groups", "merge_with", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_job_groups", "session_codes", "VARCHAR(100) NULL");
  await ensureColumn(pool, "fgd_job_groups", "subgroup_rule_json", "TEXT NULL");
  await ensureUniqueIndex(pool, "fgd_job_groups", "uq_fgd_job_groups_code", "code");

  await ensureColumn(pool, "fgd_questions", "code", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_questions", "module_code", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_questions", "applies_to_sessions", "TEXT NULL");
  await ensureColumn(pool, "fgd_questions", "core_for_sessions", "TEXT NULL");
  await ensureColumn(pool, "fgd_questions", "linked_survey_items", "VARCHAR(255) NULL");
  await ensureColumn(pool, "fgd_questions", "decision_question", "VARCHAR(100) NULL");
  await ensureColumn(pool, "fgd_questions", "phase", "VARCHAR(100) NULL");
  await ensureColumn(pool, "fgd_questions", "evidence_note_sdm_only", "TEXT NULL");
  await ensureUniqueIndex(pool, "fgd_questions", "uq_fgd_questions_code", "code");

  await ensureColumn(pool, "users", "is_reviewer", "TINYINT NOT NULL DEFAULT 0");

  await ensureColumn(pool, "fgd_sessions", "plan_code", "VARCHAR(30) NULL");
  await ensureColumn(pool, "fgd_sessions", "audio_consent_all", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_sessions", "recording_deleted_at", "VARCHAR(30) NULL");
  await ensureColumn(pool, "fgd_sessions", "is_simulation", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_transcripts", "extra_mask_words", "TEXT NULL");
  await ensureColumn(pool, "fgd_transcripts", "version", "INT NOT NULL DEFAULT 1");
  await ensureColumn(pool, "fgd_transcripts", "is_current", "TINYINT NOT NULL DEFAULT 1");
  await ensureColumn(pool, "fgd_transcripts", "retention_until", "VARCHAR(30) NULL");
  await ensureColumn(pool, "fgd_transcripts", "recording_deleted_at", "VARCHAR(30) NULL");

  await ensureColumn(pool, "fgd_qualitative_themes", "sticker_count", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_qualitative_themes", "impact_note", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "root_cause_note", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "proposed_solution", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "action_category", "VARCHAR(10) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "is_strong_theme", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_qualitative_themes", "csi_dimension", "VARCHAR(100) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "source_type", "VARCHAR(30) NOT NULL DEFAULT 'MANUAL'");
  await ensureColumn(pool, "fgd_qualitative_themes", "team_urgency_score", "INT NOT NULL DEFAULT 3");
  await ensureColumn(pool, "fgd_qualitative_themes", "consensus_level", "VARCHAR(30) NOT NULL DEFAULT 'SEBAGIAN'");
  await ensureColumn(pool, "fgd_qualitative_themes", "relevance_score", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_qualitative_themes", "quote_approved", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_qualitative_themes", "linked_survey_items", "VARCHAR(255) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "is_simulation", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_qualitative_themes", "theme_status", "VARCHAR(20) NOT NULL DEFAULT 'Draf'");
  await ensureColumn(pool, "fgd_qualitative_themes", "updated_by", "INT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "reviewed_by", "INT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "deleted_at", "DATETIME NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "deleted_by", "INT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "mapping_status", "VARCHAR(20) NOT NULL DEFAULT 'USULAN'");
  await ensureColumn(pool, "fgd_qualitative_themes", "mapped_aspect", "VARCHAR(120) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "mapped_items", "VARCHAR(255) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "mapping_confirmed_by", "VARCHAR(100) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "mapping_confirmed_at", "DATETIME NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "status_triangulasi", "VARCHAR(30) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "bukti_triangulasi", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "situasi", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "perbedaan_pendapat", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "keyakinan", "VARCHAR(20) NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "keyakinan_alasan", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "bukti", "TEXT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "analysis_source", "VARCHAR(20) NOT NULL DEFAULT 'MANUAL'");

  await ensureIndex(pool, "fgd_qualitative_themes", "idx_fgd_themes_session_id", "session_id");
  await ensureIndex(pool, "fgd_qualitative_themes", "idx_fgd_themes_category", "theme_category");
  await ensureIndex(pool, "fgd_theme_votes", "idx_fgd_votes_session_id", "session_id");
  await ensureIndex(pool, "fgd_theme_votes", "idx_fgd_votes_theme_id", "theme_id");
  await ensureIndex(pool, "fgd_transcript_segments", "idx_fgd_segments_transcript_id", "transcript_id");
  await ensureIndex(pool, "survey_aggregate_results", "idx_survey_agg_unit_id", "unit_id");
  await ensureIndex(pool, "fgd_analysis_runs", "idx_fgd_runs_session_id", "session_id");
  await ensureIndex(pool, "fgd_analysis_runs", "idx_fgd_runs_status", "status");
  await ensureIndex(pool, "fgd_system1_findings", "idx_fgd_s1_run_id", "run_id");
  await ensureIndex(pool, "fgd_system2_verifications", "idx_fgd_s2_run_id", "run_id");

  await ensureColumn(pool, "fgd_system1_findings", "secondary_aspect_code", "VARCHAR(5) NULL");
  await ensureColumn(pool, "fgd_system1_findings", "employee_experience", "TEXT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "expressed_expectation", "TEXT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "proposed_improvement", "TEXT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "contradicting_evidence_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "evidence_strength", "VARCHAR(20) NOT NULL DEFAULT 'SEDANG'");
  await ensureColumn(pool, "fgd_system1_findings", "analytical_confidence", "VARCHAR(20) NOT NULL DEFAULT 'SEDANG'");
  await ensureColumn(pool, "fgd_system1_findings", "uncertainty_notes", "TEXT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "finding_status", "VARCHAR(20) NOT NULL DEFAULT 'DRAF'");
  await ensureColumn(pool, "fgd_system1_findings", "finding_scope", "VARCHAR(20) NOT NULL DEFAULT 'CHUNK'");
  await ensureColumn(pool, "fgd_system1_findings", "discussion_depth_score", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_system1_findings", "is_ai_priority", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_system1_findings", "ai_priority_rank", "INT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "ai_priority_rationale", "TEXT NULL");

  await ensureColumn(pool, "fgd_system2_verifications", "hypothesis_id", "VARCHAR(64) NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "system1_finding_id", "INT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "origin_layer", "VARCHAR(20) NOT NULL DEFAULT 'SYSTEM_1'");
  await ensureColumn(pool, "fgd_system2_verifications", "idempotency_key", "VARCHAR(128) NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "contextual_evidence_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "source_segment_refs_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "verification_reason", "TEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "limitation_notes", "TEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "rca_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "cross_dimension_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "triangulation_status", "VARCHAR(30) NOT NULL DEFAULT 'BELUM_DAPAT_DINILAI'");
  await ensureColumn(pool, "fgd_system2_verifications", "triangulation_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "recommendations_json", "MEDIUMTEXT NULL");
  await ensureColumn(pool, "fgd_system2_verifications", "evidence_recheck_flagged", "TINYINT NOT NULL DEFAULT 0");

  await ensureColumn(pool, "fgd_analysis_runs", "ratification_status", "VARCHAR(30) NOT NULL DEFAULT 'BELUM_DISAHKAN'");
  await ensureColumn(pool, "fgd_analysis_runs", "ratified_by", "INT NULL");
  await ensureColumn(pool, "fgd_analysis_runs", "ratified_by_role", "VARCHAR(30) NULL");
  await ensureColumn(pool, "fgd_analysis_runs", "ratified_at", "DATETIME NULL");
  await ensureColumn(pool, "fgd_analysis_runs", "ratification_notes", "TEXT NULL");

  await ensureColumn(pool, "fgd_system2_review_logs", "run_version", "INT NOT NULL DEFAULT 1");
  await ensureColumn(pool, "fgd_system2_review_logs", "reviewer_role", "VARCHAR(30) NOT NULL DEFAULT 'ADMIN'");

  await ensureColumn(pool, "fgd_qualitative_themes", "transcript_id", "INT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "transcript_version", "INT NULL");
  await ensureColumn(pool, "fgd_qualitative_themes", "is_superseded", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "fgd_qualitative_themes", "evidence_verification_status", "VARCHAR(30) NOT NULL DEFAULT 'PERLU_VERIFIKASI'");
  await ensureColumn(pool, "fgd_theme_votes", "sticker_record_status", "VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN'");

  // Tahap A: Native System 1 persistence & versioning (reuse fgd_analysis_runs & fgd_system1_findings)
  await ensureColumn(pool, "fgd_analysis_runs", "analysis_source", "VARCHAR(30) NOT NULL DEFAULT 'EXTERNAL_AI'");
  await ensureColumn(pool, "fgd_analysis_runs", "transcript_version", "INT NOT NULL DEFAULT 1");
  await ensureColumn(pool, "fgd_analysis_runs", "taxonomy_version", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_analysis_runs", "dictionary_version", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_analysis_runs", "engine_version", "VARCHAR(50) NULL");
  await ensureColumn(pool, "fgd_analysis_runs", "input_fingerprint", "VARCHAR(128) NULL");
  await ensureIndex(pool, "fgd_analysis_runs", "idx_fgd_runs_fingerprint", "input_fingerprint");

  await ensureColumn(pool, "fgd_system1_findings", "review_reason", "VARCHAR(100) NULL");
  await ensureColumn(pool, "fgd_system1_findings", "human_review_status", "VARCHAR(20) NOT NULL DEFAULT 'DRAF'");
  await ensureColumn(pool, "fgd_system1_findings", "human_review_notes", "TEXT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "reviewed_by", "INT NULL");
  await ensureColumn(pool, "fgd_system1_findings", "reviewed_at", "DATETIME NULL");

  await pool.execute(FGD_NATIVE_REVIEW_LOG_DDL);
  for (const ddl of FGD_D2_PANEL_TABLES_DDL) {
    await pool.execute(ddl);
  }

  // Tahap A: Item-level Q1-Q25 aggregate table (no individual employee scores)
  await pool.execute(
    `CREATE TABLE IF NOT EXISTS survey_item_aggregates (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      period_key VARCHAR(40) NULL,
      round VARCHAR(10) NOT NULL,
      unit_id INT NULL,
      q_code VARCHAR(10) NOT NULL,
      dimension VARCHAR(100) NOT NULL,
      valid_n INT NOT NULL DEFAULT 0,
      total_respondents INT NOT NULL DEFAULT 0,
      avg_score DECIMAL(5,2) NULL,
      satisfied_pct DECIMAL(5,2) NULL,
      scope_key VARCHAR(80) GENERATED ALWAYS AS (
        IF(
          period_key IS NULL,
          NULL,
          CONCAT(period_key, '|', round, '|', IFNULL(CAST(unit_id AS CHAR), 'YAYASAN'), '|', q_code)
        )
      ) STORED,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_survey_item_round_q (round, q_code),
      KEY idx_survey_item_unit (round, unit_id),
      KEY idx_survey_item_period_round (period_key, round),
      UNIQUE KEY uq_survey_item_scope (scope_key),
      CONSTRAINT fk_survey_item_unit FOREIGN KEY (unit_id) REFERENCES units(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await ensureColumn(pool, "survey_import_metadata", "period_key", "VARCHAR(40) NULL");
  await ensureColumn(pool, "survey_item_aggregates", "period_key", "VARCHAR(40) NULL");
  await ensureColumn(
    pool,
    "survey_item_aggregates",
    "scope_key",
    "VARCHAR(80) GENERATED ALWAYS AS (IF(period_key IS NULL, NULL, CONCAT(period_key, '|', round, '|', IFNULL(CAST(unit_id AS CHAR), 'YAYASAN'), '|', q_code))) STORED"
  );
  await ensureIndex(pool, "survey_item_aggregates", "idx_survey_item_period_round", "period_key");
  await ensureUniqueIndex(pool, "survey_item_aggregates", "uq_survey_item_scope", "scope_key");
  const [fkItemRows] = await pool.query<RowDataPacket[]>(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'survey_item_aggregates'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY'
       AND CONSTRAINT_NAME = 'fk_survey_item_unit'`
  );
  if (fkItemRows.length === 0) {
    const [orphanRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt
       FROM survey_item_aggregates sia
       LEFT JOIN units u ON sia.unit_id = u.id
       WHERE sia.unit_id IS NOT NULL AND u.id IS NULL`
    );
    if (Number(orphanRows[0]?.cnt || 0) === 0) {
      await pool.query(
        "ALTER TABLE survey_item_aggregates ADD CONSTRAINT fk_survey_item_unit FOREIGN KEY (unit_id) REFERENCES units(id)"
      );
    }
  }
  await pool.execute(
    `INSERT IGNORE INTO system_settings (\`key\`, value, description)
     VALUES ('ai_two_layer_enabled', '0', 'Feature flag aktivasi analisis FGD dua lapisan (System 1 & System 2), default nonaktif')`
  );

  await ensureColumn(pool, "priority_issues", "golongan", "VARCHAR(10) NULL");
  await ensureColumn(pool, "priority_issues", "start_date", "VARCHAR(30) NULL");
  await ensureColumn(pool, "priority_issues", "end_date", "VARCHAR(30) NULL");
  await ensureColumn(pool, "priority_issues", "dependencies", "TEXT NULL");
  await ensureColumn(pool, "priority_issues", "renstra_ref", "VARCHAR(255) NULL");
  await ensureColumn(pool, "priority_issues", "action_track", "VARCHAR(30) NULL");
  await ensureColumn(pool, "priority_issues", "priority_label", "VARCHAR(30) NULL");

  // Impor idempoten seed FGD (UPSERT_BY_CODE) tanpa menyentuh data employees/survei
  await importFgdSeedIfNeeded(pool);

  // Bersihkan peringatan jadwal statis lama agar selalu dihitung dinamis
  await pool.execute(
    "UPDATE workplan_tasks SET schedule_warning = NULL WHERE code = '17' AND schedule_warning LIKE 'Jadwal tidak sinkron: data menunjukkan survei dibuka 12 Sep%'"
  );

  // Pastikan CHECK constraint tabel users mengizinkan peran VISITOR
  const [chkRows] = await pool.query<RowDataPacket[]>(
    `SELECT tc.CONSTRAINT_NAME, cc.CHECK_CLAUSE
     FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
     JOIN INFORMATION_SCHEMA.CHECK_CONSTRAINTS cc
       ON tc.CONSTRAINT_SCHEMA = cc.CONSTRAINT_SCHEMA
      AND tc.CONSTRAINT_NAME = cc.CONSTRAINT_NAME
     WHERE tc.TABLE_SCHEMA = DATABASE()
       AND tc.TABLE_NAME = 'users'
       AND tc.CONSTRAINT_TYPE = 'CHECK'`
  );
  for (const row of chkRows) {
    if (row.CHECK_CLAUSE && !String(row.CHECK_CLAUSE).includes("VISITOR")) {
      await pool.query(
        `ALTER TABLE users DROP CHECK \`${row.CONSTRAINT_NAME}\``
      );
      await pool.query(
        "ALTER TABLE users ADD CONSTRAINT chk_users_role CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'KOORDINATOR', 'STAF_SDM', 'PIMPINAN', 'VISITOR'))"
      );
    }
  }
}

async function seedDatabase(pool: Pool): Promise<void> {
  const [countRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) as cnt FROM users"
  );
  const userCount = Number(countRows[0]?.cnt ?? 0);
  if (userCount > 0) return;

  // 1. Users (tanpa kredensial bawaan di kode; gunakan SEED_INITIAL_PASSWORD atau acak per akun)
  const cryptoMod = await import("node:crypto");
  const initialPwd = (u: string) =>
    process.env.SEED_INITIAL_PASSWORD ||
    `${u}-${cryptoMod.randomBytes(12).toString("base64url")}`;
  const usersToSeed: Array<[string, string, UserRole, string, string]> = [
    ["24041541", "Faiz Ramadhani", "SUPER_ADMIN", "Staff Bidang SDM", hashPassword(initialPwd("24041541"))],
    ["17041065", "Redo Pratama Harista", "ADMIN", "Kepala Bidang SDM", hashPassword(initialPwd("17041065"))],
    ["20021247", "Joni Herman", "ADMIN", "Kepala Bagian Recruitment dan Pengembangan", hashPassword(initialPwd("20021247"))],
    ["22021414", "Alfurqanul Hakim", "ADMIN", "Kepala Bagian Legal Personalia", hashPassword(initialPwd("22021414"))],
    ["pimpinan", "Ketua Yayasan Dar el-Iman", "PIMPINAN", "Ketua Yayasan", hashPassword(initialPwd("pimpinan"))],
  ];
  for (const u of usersToSeed) {
    await pool.execute(
      "INSERT INTO users (username, name, role, job_title, password_hash) VALUES (?, ?, ?, ?, ?)",
      u
    );
  }

  // 2. System Settings
  const settingsToSeed: Array<[string, string, string]> = [
    ["min_respondent_threshold", "5", "Ambang minimum jumlah responden per unit agar data dapat ditampilkan"],
    ["target_response_rate", "", "Target response rate survei (%) — kosong hingga ditetapkan Admin"],
    ["kpi_satisfied_definition", "", "Definisi pegawai puas (belum dikunci; menunggu persetujuan Kepala Bidang SDM dan Ketua Yayasan)"],
    ["kpi_csi_threshold", "", "Ambang nilai CSI untuk kategori puas (jika menggunakan opsi proporsi)"],
    ["kpi_target_pct", "80", "Target KPI SDM-CUS-002 (%)"],
    ["survey_close_date", "2026-12-09", "Tanggal penutupan Survei Putaran 1"],
    ["active_employees_total", "", "Total pegawai aktif Yayasan Dar el-Iman (diutamakan dari tabel employees)"],
  ];
  for (const s of settingsToSeed) {
    await pool.execute(
      "INSERT INTO system_settings (`key`, value, description) VALUES (?, ?, ?)",
      s
    );
  }

  // 3. Decision Gates
  const gatesToSeed: Array<[string, string, string, string]> = [
    ["A", "Definisi KPI Disetujui", "Rumus, ambang batas 'puas', dan penyebut disetujui oleh Kepala Bidang SDM & Ketua Yayasan.", "BELUM"],
    ["B", "Instrumen Produksi Terverifikasi", "Form survei produksi, label skala, rumus CSI, dan data per butir (25 butir) diterima & terverifikasi.", "BELUM"],
    ["C", "Protokol Kerahasiaan Disetujui", "Protokol kerahasiaan data survei dan FGD telah disetujui secara resmi.", "BELUM"],
    ["D", "Survei Putaran 1 Ditutup", "Periode pengumpulan data Survei Putaran 1 resmi ditutup.", "BELUM"],
  ];
  for (const g of gatesToSeed) {
    await pool.execute(
      "INSERT INTO decision_gates (code, title, description, status) VALUES (?, ?, ?, ?)",
      g
    );
  }

  // 4. Workplan Tasks (Kode 12-21)
  const tasksToSeed: Array<Array<string | null>> = [
    ["12", "Tetapkan definisi puas, dimensi, skala, target respons", "Dokumen definisi & rumus", "Kepala Bidang SDM", "2026-10-01", "2026-10-31", "BELUM", null, null, null, null],
    ["13", "Instrumen survei final (disetujui)", "Instrumen terverifikasi", "Kabag Legal & Personalia", "2026-10-01", "2026-10-31", "SELESAI", "14", null, null, "https://simak.dareliman.or.id/instrumen-final"],
    ["14", "Susun draf kuesioner dan form digital", "Draf instrumen & form", "Staf SDM", "2026-10-01", "2026-10-31", "SELESAI", null, null, null, "https://simak.dareliman.or.id/draf-kuesioner"],
    ["15", "Uji coba instrumen ke kelompok kecil", "Instrumen tervalidasi", "Staf SDM", "2026-10-01", "2026-10-31", "BELUM", "14", null, null, null],
    ["16", "Sosialisasi tujuan survei dan jaminan kerahasiaan", "Materi sosialisasi", "Kabag Legal & Personalia", "2026-10-01", "2026-10-31", "SELESAI", null, null, null, "https://drive.dareliman.or.id/materi-sosialisasi"],
    ["17", "Survei Putaran 1", "Data mentah survei", "Staf SDM", "2026-10-01", "2026-11-30", "BERJALAN", "13,16", null, null, null],
    ["18", "Olah data, laporan, rencana tindak lanjut per unit", "Laporan survei & rencana aksi", "Kabag Legal & Personalia", "2026-11-01", "2026-11-30", "BELUM", "17", "D", null, null],
    ["19", "Eksekusi tindak lanjut (quick wins) dan pulse survey/FGD per level jabatan", "Laporan tindak lanjut", "Staf SDM", "2026-12-01", "2027-03-31", "BELUM", "18", "C", null, null],
    ["20", "Survei Putaran 2", "Data mentah survei", "Staf SDM", "2027-05-01", "2027-05-31", "BELUM", "19", null, null, null],
    ["21", "Laporan akhir, perbandingan P1 vs P2, rekomendasi", "Laporan akhir KPI", "Kabag Legal & Personalia", "2027-06-01", "2027-06-30", "BELUM", "20", "D", null, null],
  ];
  for (const t of tasksToSeed) {
    await pool.execute(
      `INSERT INTO workplan_tasks
       (code, title, output_evidence, pic, start_date, end_date, status, dependency_codes, required_gate_code, schedule_warning, evidence_link)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      t
    );
  }

  // 5. Data & Documents (10 item awal)
  const initialDocs = [
    ["Lembar Definisi KPI", "Kebijakan", "DIMINTA", "Kepala Bidang SDM", "2026-10-15", "12", "Menunggu persetujuan definisi puas", "Kepala Bidang SDM"],
    ["Form survei produksi + label skala", "Instrumen", "DIMINTA", "Kabag Legal & Personalia", "2026-10-20", "13", "Verifikasi kesesuaian dengan SIMAK", "Kabag Legal & Personalia"],
    ["Spesifikasi rumus CSI dan aturan kategori eNPS", "Metodologi", "DIMINTA", "Kepala Bidang SDM", "2026-10-20", "18", "Menentukan rumus agregasi resmi", "Kepala Bidang SDM"],
    ["Data respons per butir (25 butir) dari SIMAK", "Data Survei", "DIMINTA", "Staf SDM", "2026-12-10", "18", "Diekspor setelah Survei Putaran 1 ditutup", "Staf SDM"],
    ["Kerangka sampel per unit (NIP, nama, email, unit, status, masa kerja)", "Data Pegawai", "DIMINTA", "Staf SDM", "2026-10-10", "17", "Khusus internal Bidang SDM untuk validasi", "Staf SDM"],
    ["Protokol Kerahasiaan Survei", "Tata Kelola", "DIMINTA", "Kabag Legal & Personalia", "2026-10-15", "19", "Syarat Gerbang C sebelum FGD", "Kabag Legal & Personalia"],
    ["Rencana Analisis", "Metodologi", "DIMINTA", "Kabag Recruitment & Pengembangan", "2026-11-15", "18", "Panduan analisis kuantitatif & kualitatif", "Kabag Recruitment & Pengembangan"],
    ["Buku Kode Tematik komentar terbuka", "Kualitatif", "DIMINTA", "Kabag Recruitment & Pengembangan", "2026-12-15", "18", "Untuk pengkodean komentar terbuka anonim", "Kabag Recruitment & Pengembangan"],
    ["Anggaran tahun berjalan (Jul 2026-Jun 2027) untuk survei, FGD, intervensi", "Anggaran", "DIMINTA", "Kepala Bidang SDM", "2026-10-30", "19", "Menunggu pengesahan nominal anggaran", "Kepala Bidang SDM"],
    ["Panduan FGD", "Kualitatif", "DIMINTA", "Kabag Recruitment & Pengembangan", "2026-12-01", "19", "Berisi protokol, pertanyaan inti, & probing", "Kabag Recruitment & Pengembangan"],
  ];
  for (const d of initialDocs) {
    await pool.execute(
      `INSERT INTO data_documents
       (title, category, status, pic, due_date, blocking_stage_code, notes, owner_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      d
    );
  }

  // 6. Units awal
  const unitsToSeed: Array<[string, number | null, number]> = [
    ["Yayasan & Sekretariat", null, 38],
    ["Unit Pendidikan SDIT", null, 145],
    ["Unit Pendidikan SMPIT & SMAIT", null, 130],
    ["Unit Pendidikan TKIT & PAUD", null, 65],
    ["Unit Dakwah & Media", null, 42],
    ["Unit Usaha & Sosial", null, 58],
    ["Keamanan, Sarpras & Kebersihan", null, 40],
  ];
  for (const unit of unitsToSeed) {
    await pool.execute(
      "INSERT INTO units (name, parent_unit_id, active_employees) VALUES (?, ?, ?)",
      unit
    );
  }

  // 7. FGD Job Groups (berbasis level jabatan database A-H)
  const groupsToSeed: Array<[string, string, string, number, number]> = [
    ["Level A & B", "Pengurus Yayasan (Level A, B)", "A, B", 5, 1],
    ["Level C", "Kepala Bidang / Divisi (Level C)", "C, Kepala Bidang SDM, Kepala Bagian Recruitment dan Pengembangan, Kepala Bagian Legal Personalia", 10, 2],
    ["Level D", "Kepala Unit (Level D)", "D", 10, 3],
    ["Level E", "Wakil Kepala Unit (Level E)", "E", 10, 4],
    ["Level F", "Bendahara & Wali Kelas (Level F)", "F", 10, 5],
    ["Level G", "Guru Biasa / Pendidik (Level G)", "G, Staff Bidang SDM", 10, 6],
    ["Level H", "Operator: OB, Pegawai Dapur, Satpam (Level H)", "H", 10, 7],
  ];
  for (const grp of groupsToSeed) {
    await pool.execute(
      "INSERT INTO fgd_job_groups (name, level_mapping_desc, mapped_job_levels, target_participants, sort_order) VALUES (?, ?, ?, ?, ?)",
      grp
    );
  }

  // 8. Risks & Issues (7 risiko awal)
  const initialRisks = [
    ["2026-10-01", "Definisi KPI 'puas' belum dikunci", "12", "Skor kepuasan tidak dapat dihitung resmi dan laporan terkunci", "KRITIS", "Ajukan opsi rumus (a vs b) ke Kepala Bidang SDM & Ketua Yayasan", "Kepala Bidang SDM", "TERBUKA", "2026-10-31"],
    ["2026-10-01", "Risiko anonimitas data responden", "16", "Menurunnya kepercayaan pegawai untuk mengisi survei secara jujur", "TINGGI", "Pisahkan akses data individu khusus Bidang SDM & terapkan ambang n>=5", "Kabag Legal & Personalia", "MITIGASI", "2026-10-31"],
    ["2026-10-05", "Nonresponse bias (response rate sementara masih 24,1%)", "17", "Hasil tidak mewakili populasi seluruh pegawai", "TINGGI", "Lakukan pengingat terarah ke unit dengan cakupan terendah", "Staf SDM", "TERBUKA", "2026-12-09"],
    ["2026-10-10", "Pola jawaban seragam (straight-lining)", "18", "Distorsi skor CSI pada butir-butir tertentu", "SEDANG", "Lakukan pemeriksaan kualitas data sebelum analisis agregat", "Kabag Recruitment & Pengembangan", "TERBUKA", "2026-12-15"],
    ["2026-10-01", "Data pegawai tidak bersih (mutasi/resign belum mutakhir)", "17", "Penyebut target responden tidak akurat", "SEDANG", "Rekonsiliasi kerangka sampel NIP/email dengan data pegawai aktif", "Staf SDM", "TERBUKA", "2026-11-15"],
    ["2026-10-15", "Jadwal intervensi menyusut akibat perpanjangan survei hingga 9 Des 2026", "19", "Waktu eksekusi quick wins sebelum Putaran 2 menjadi lebih sempit", "TINGGI", "Prioritaskan quick wins berdampak tinggi pada Des 2026–Feb 2027", "Kabag Legal & Personalia", "TERBUKA", "2026-12-20"],
    ["2026-10-01", "Anggaran tahun berjalan (Jul 2026–Jun 2027) belum ada", "19", "Pelaksanaan FGD dan intervensi berpotensi tertunda", "TINGGI", "Susun rancangan anggaran FGD & intervensi untuk persetujuan Yayasan", "Kepala Bidang SDM", "TERBUKA", "2026-11-15"],
  ];
  for (const r of initialRisks) {
    await pool.execute(
      `INSERT INTO risks_issues
       (logged_date, description, related_stage_code, impact, risk_level, mitigation, pic, status, due_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...r, "Sistem (Data Awal)"]
    );
  }

  // 9. Budget Items
  const budgetsToSeed: Array<[string, string, string]> = [
    ["Survei Putaran 2", "Operasional & publikasi Survei Putaran 2", "Belum Diisi"],
    ["FGD", "Konsumsi, ruang, & perlengkapan FGD (5 kelompok jabatan)", "Belum Diisi"],
    ["Intervensi / Quick Wins", "Pelaksanaan program tindak lanjut & quick wins", "Belum Diisi"],
    ["Sosialisasi", "Materi & kegiatan sosialisasi program kepuasan kerja", "Belum Diisi"],
  ];
  for (const b of budgetsToSeed) {
    await pool.execute(
      "INSERT INTO budget_items (category, description, planned_amount, actual_amount, status) VALUES (?, ?, NULL, NULL, ?)",
      b
    );
  }

  // 10. Audit Log awal
  await pool.execute(
    `INSERT INTO audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [1, "Sistem", "ADMIN", "CREATE", "SYSTEM", "init", "Inisialisasi basis data MySQL dan data awal Tracker KPI SDM-CUS-002"]
  );
}

async function ensureSuperAdminAndOfficialAccounts(pool: Pool): Promise<void> {
  // Hapus akun duplikat/demo lama agar daftar pengguna bersih dan berbasis NIY
  await pool.execute(
    "DELETE FROM users WHERE username IN ('admin', 'kabag.legal', 'kabag.rek', 'staf.sdm', 'faiz', 'redo', 'joni', 'alfurqan')"
  );

  const officialUsers: Array<[string, string, UserRole, string]> = [
    ["24041541", "Faiz Ramadhani", "SUPER_ADMIN", "Staff Bidang SDM"],
    ["17041065", "Redo Pratama Harista", "ADMIN", "Kepala Bidang SDM"],
    ["20021247", "Joni Herman", "ADMIN", "Kepala Bagian Recruitment dan Pengembangan"],
    ["22021414", "Alfurqanul Hakim", "ADMIN", "Kepala Bagian Legal Personalia"],
  ];

  for (const [niy, fullName, role, title] of officialUsers) {
    await pool.execute(
      `INSERT INTO users (username, name, role, job_title, password_hash)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         job_title = VALUES(job_title)`,
      [niy, fullName, role, title, hashPassword(niy)]
    );
  }

  // Sinkronkan juga ke kerangka sampel internal SDM (tabel employees)
  const [unitRows] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM units ORDER BY id ASC LIMIT 1"
  );
  const sdmUnitId = (unitRows[0]?.id as number | undefined) ?? null;

  for (const [niy, fullName, , title] of officialUsers) {
    await pool.execute(
      `INSERT INTO employees (nip, nama, unit_id, job_level, employment_status)
       VALUES (?, ?, ?, ?, 'Aktif')
       ON DUPLICATE KEY UPDATE
         nama = VALUES(nama),
         job_level = VALUES(job_level)`,
      [niy, fullName, sdmUnitId, title]
    );
  }
}

export async function getDb(): Promise<Pool> {
  const pool = getPool();
  if (!global.__kpiDbInitPromise) {
    global.__kpiDbInitPromise = (async () => {
      await createSchema(pool);
      await seedDatabase(pool);
      await ensureSuperAdminAndOfficialAccounts(pool);
    })().catch((err) => {
      global.__kpiDbInitPromise = undefined;
      throw err;
    });
  }
  await global.__kpiDbInitPromise;
  return pool;
}

export async function queryAll<T = RowDataPacket>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const pool = await getDb();
  const [rows] = await pool.query<RowDataPacket[]>(sql, params);
  return rows as T[];
}

export async function queryOne<T = RowDataPacket>(
  sql: string,
  params: unknown[] = []
): Promise<T | undefined> {
  const rows = await queryAll<T>(sql, params);
  return rows[0];
}

export async function execute(
  sql: string,
  params: unknown[] = []
): Promise<ResultSetHeader> {
  const pool = await getDb();
  const [result] = await pool.execute<ResultSetHeader>(sql, params as never);
  return result;
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  const pool = await getDb();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const res = await fn(conn);
    await conn.commit();
    return res;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function resolveActiveSurveyPeriodKey(
  round: "P1" | "P2" = "P1",
  explicitPeriodKey?: string | null
): Promise<string> {
  if (explicitPeriodKey && explicitPeriodKey.trim()) {
    return resolveSurveyPeriodKey({ explicitPeriodKey });
  }
  const settingRows = await queryAll<RowDataPacket & { key: string; value: string | null }>(
    "SELECT `key`, value FROM system_settings WHERE `key` IN ('survey_period_key', 'survey_cycle', 'survey_close_date', 'survey_p2_date')"
  );
  const map = new Map<string, string>();
  for (const r of settingRows) {
    if (r.value) map.set(String(r.key), String(r.value));
  }
  const settingExplicit = map.get("survey_period_key") || map.get("survey_cycle") || null;
  if (settingExplicit) {
    return resolveSurveyPeriodKey({ explicitPeriodKey: settingExplicit });
  }
  const metaRow = await queryOne<RowDataPacket & { period_key: string | null; snapshot_date: string | null }>(
    "SELECT period_key, snapshot_date FROM survey_import_metadata WHERE round = ? ORDER BY id DESC LIMIT 1",
    [round]
  );
  if (metaRow?.period_key) {
    return resolveSurveyPeriodKey({ explicitPeriodKey: String(metaRow.period_key) });
  }
  const closeDate = round === "P2" ? map.get("survey_p2_date") || map.get("survey_close_date") : map.get("survey_close_date");
  return resolveSurveyPeriodKey({
    closeDate: closeDate || null,
    snapshotDate: metaRow?.snapshot_date || null,
  });
}

export async function logAudit(params: {
  userId: number | null;
  userName: string;
  userRole: string;
  action: "CREATE" | "UPDATE" | "DELETE" | "APPROVE" | "LOGIN" | "EXPORT" | "VIEW" | "AUDIT_VIEW";
  entityType: string;
  entityId?: string | number | null;
  summary: string;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
}): Promise<void> {
  await execute(
    `INSERT INTO audit_logs
     (user_id, user_name, user_role, action, entity_type, entity_id, summary, old_value, new_value, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId,
      params.userName,
      params.userRole,
      params.action,
      params.entityType,
      params.entityId !== undefined && params.entityId !== null
        ? String(params.entityId)
        : null,
      params.summary,
      params.oldValue !== undefined ? JSON.stringify(params.oldValue) : null,
      params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
      params.reason ?? null,
    ]
  );
}
