import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";
import { hashPassword } from "./auth-utils";

export type UserRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "KOORDINATOR"
  | "STAF_SDM"
  | "PIMPINAN";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "tracker_kpi.db");

declare global {
  var __kpiDb: DatabaseSync | undefined;
}

function createSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'KOORDINATOR', 'STAF_SDM', 'PIMPINAN')),
      job_title TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT,
      updated_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS decision_gates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'BELUM' CHECK (status IN ('BELUM', 'TERPENUHI')),
      approved_by TEXT,
      approved_at TEXT,
      evidence_url TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS workplan_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER REFERENCES workplan_tasks(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      output_evidence TEXT NOT NULL,
      pic TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      actual_end_date TEXT,
      status TEXT NOT NULL DEFAULT 'BELUM' CHECK (status IN ('BELUM', 'BERJALAN', 'SELESAI', 'TERLAMBAT', 'TERBLOKIR')),
      dependency_codes TEXT,
      required_gate_code TEXT,
      schedule_warning TEXT,
      evidence_file_path TEXT,
      evidence_link TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS workplan_date_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES workplan_tasks(id) ON DELETE CASCADE,
      old_start TEXT NOT NULL,
      old_end TEXT NOT NULL,
      new_start TEXT NOT NULL,
      new_end TEXT NOT NULL,
      reason TEXT NOT NULL,
      changed_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS data_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DIMINTA' CHECK (status IN ('DIMINTA', 'DITERIMA', 'DIVERIFIKASI', 'DITOLAK')),
      pic TEXT NOT NULL,
      due_date TEXT,
      received_date TEXT,
      blocking_stage_code TEXT,
      notes TEXT,
      file_path TEXT,
      version TEXT NOT NULL DEFAULT 'v1.0',
      owner_name TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      parent_unit_id INTEGER REFERENCES units(id),
      active_employees INTEGER NOT NULL DEFAULT 0
    );

    -- Data pegawai internal Bidang SDM (nama, NIP, email hanya diakses oleh Bidang SDM, dilarang untuk Pimpinan)
    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nip TEXT NOT NULL UNIQUE,
      nama TEXT NOT NULL,
      email TEXT,
      unit_id INTEGER REFERENCES units(id),
      job_level TEXT NOT NULL,
      employment_status TEXT NOT NULL DEFAULT 'Aktif',
      tenure_years REAL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS survey_monitoring_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_id INTEGER NOT NULL REFERENCES units(id),
      invited_count INTEGER NOT NULL DEFAULT 0,
      responded_count INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      recorded_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS survey_nudge_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_id INTEGER REFERENCES units(id),
      action_date TEXT NOT NULL,
      action_taken TEXT NOT NULL,
      pic TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS survey_aggregate_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      round TEXT NOT NULL CHECK (round IN ('P1', 'P2')),
      unit_id INTEGER REFERENCES units(id),
      job_level TEXT,
      dimension TEXT NOT NULL,
      respondent_count INTEGER NOT NULL DEFAULT 0,
      avg_csi REAL,
      satisfied_pct REAL,
      enps_promoter_pct REAL,
      enps_passive_pct REAL,
      enps_detractor_pct REAL,
      imported_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS priority_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      problem_statement TEXT NOT NULL,
      evidence TEXT,
      root_cause TEXT,
      is_hypothesis INTEGER NOT NULL DEFAULT 1,
      impact_score INTEGER DEFAULT 3,
      urgency_score INTEGER DEFAULT 3,
      cost_score INTEGER DEFAULT 3,
      risk_score INTEGER DEFAULT 3,
      feasibility_score INTEGER DEFAULT 3,
      priority_level TEXT DEFAULT 'SEDANG',
      intervention_plan TEXT,
      pic TEXT,
      schedule TEXT,
      estimated_cost REAL,
      output_target TEXT,
      outcome_indicator TEXT,
      eval_method TEXT,
      status TEXT NOT NULL DEFAULT 'TERBUKA',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fgd_job_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      level_mapping_desc TEXT NOT NULL,
      target_participants INTEGER NOT NULL DEFAULT 7,
      sort_order INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS fgd_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dimension TEXT NOT NULL,
      target_group_id INTEGER REFERENCES fgd_job_groups(id),
      core_question TEXT NOT NULL,
      probing_notes TEXT,
      purpose TEXT,
      sort_order INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS fgd_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES fgd_job_groups(id),
      session_date TEXT NOT NULL,
      session_time TEXT NOT NULL,
      location TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 90,
      facilitator TEXT NOT NULL,
      notetaker TEXT NOT NULL,
      participant_count INTEGER NOT NULL DEFAULT 0,
      participant_notes_internal TEXT,
      logistics_needs TEXT,
      invitation_status TEXT NOT NULL DEFAULT 'Direncanakan',
      budget_item_id INTEGER,
      prep_checklist TEXT,
      recording_or_doc_path TEXT,
      status TEXT NOT NULL DEFAULT 'Terjadwal'
    );

    CREATE TABLE IF NOT EXISTS fgd_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES fgd_sessions(id) ON DELETE CASCADE,
      question_id INTEGER REFERENCES fgd_questions(id),
      structured_notes TEXT NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fgd_qualitative_themes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES fgd_sessions(id) ON DELETE CASCADE,
      theme_category TEXT NOT NULL,
      frequency INTEGER NOT NULL DEFAULT 1,
      anonymized_quote TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issue_fgd_links (
      issue_id INTEGER NOT NULL REFERENCES priority_issues(id) ON DELETE CASCADE,
      fgd_session_id INTEGER NOT NULL REFERENCES fgd_sessions(id) ON DELETE CASCADE,
      PRIMARY KEY (issue_id, fgd_session_id)
    );

    CREATE TABLE IF NOT EXISTS risks_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      logged_date TEXT NOT NULL,
      description TEXT NOT NULL,
      related_stage_code TEXT,
      impact TEXT NOT NULL,
      risk_level TEXT NOT NULL CHECK (risk_level IN ('RENDAH', 'SEDANG', 'TINGGI', 'KRITIS')),
      mitigation TEXT NOT NULL,
      pic TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'TERBUKA' CHECK (status IN ('TERBUKA', 'MITIGASI', 'SELESAI')),
      due_date TEXT,
      created_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budget_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      planned_amount REAL,
      actual_amount REAL,
      status TEXT NOT NULL DEFAULT 'Belum Diisi',
      evidence_path TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function seedDatabase(db: DatabaseSync) {
  const userCount = (
    db.prepare("SELECT COUNT(*) as cnt FROM users").get() as { cnt: number }
  ).cnt;
  if (userCount > 0) return;

  // 1. Users (gunakan NIY sebagai username & kata sandi awal untuk SDM)
  const insertUser = db.prepare(
    "INSERT INTO users (username, name, role, job_title, password_hash) VALUES (?, ?, ?, ?, ?)"
  );
  insertUser.run(
    "24041541",
    "Faiz Ramadhani",
    "SUPER_ADMIN",
    "Staff Bidang SDM",
    hashPassword("24041541")
  );
  insertUser.run(
    "17041065",
    "Redo Pratama Harista",
    "ADMIN",
    "Kepala Bidang SDM",
    hashPassword("17041065")
  );
  insertUser.run(
    "20021247",
    "Joni Herman",
    "ADMIN",
    "Kepala Bagian Recruitment dan Pengembangan",
    hashPassword("20021247")
  );
  insertUser.run(
    "22021414",
    "Alfurqanul Hakim",
    "ADMIN",
    "Kepala Bagian Legal Personalia",
    hashPassword("22021414")
  );
  insertUser.run(
    "pimpinan",
    "Ketua Yayasan Dar el-Iman",
    "PIMPINAN",
    "Ketua Yayasan",
    hashPassword("pimpinan123")
  );

  // 2. System Settings
  const insertSetting = db.prepare(
    "INSERT INTO system_settings (key, value, description) VALUES (?, ?, ?)"
  );
  insertSetting.run(
    "min_respondent_threshold",
    "5",
    "Ambang minimum jumlah responden per unit agar data dapat ditampilkan"
  );
  insertSetting.run(
    "target_response_rate",
    "",
    "Target response rate survei (%) — kosong hingga ditetapkan Admin"
  );
  insertSetting.run(
    "kpi_satisfied_definition",
    "",
    "Definisi pegawai puas (belum dikunci; menunggu persetujuan Kepala Bidang SDM dan Ketua Yayasan)"
  );
  insertSetting.run(
    "kpi_csi_threshold",
    "",
    "Ambang nilai CSI untuk kategori puas (jika menggunakan opsi proporsi)"
  );
  insertSetting.run("kpi_target_pct", "80", "Target KPI SDM-CUS-002 (%)");
  insertSetting.run("survey_close_date", "2026-12-09", "Tanggal penutupan Survei Putaran 1");
  insertSetting.run("active_employees_total", "518", "Total pegawai aktif Yayasan Dar el-Iman");

  // 3. Decision Gates
  const insertGate = db.prepare(
    "INSERT INTO decision_gates (code, title, description, status) VALUES (?, ?, ?, ?)"
  );
  insertGate.run(
    "A",
    "Definisi KPI Disetujui",
    "Rumus, ambang batas 'puas', dan penyebut disetujui oleh Kepala Bidang SDM & Ketua Yayasan.",
    "BELUM"
  );
  insertGate.run(
    "B",
    "Instrumen Produksi Terverifikasi",
    "Form survei produksi, label skala, rumus CSI, dan data per butir (25 butir) diterima & terverifikasi.",
    "BELUM"
  );
  insertGate.run(
    "C",
    "Protokol Kerahasiaan Disetujui",
    "Protokol kerahasiaan data survei dan FGD telah disetujui secara resmi.",
    "BELUM"
  );
  insertGate.run(
    "D",
    "Survei Putaran 1 Ditutup",
    "Periode pengumpulan data Survei Putaran 1 resmi ditutup.",
    "BELUM"
  );

  // 4. Workplan Tasks (Kode 12-21)
  const insertTask = db.prepare(`
    INSERT INTO workplan_tasks
    (code, title, output_evidence, pic, start_date, end_date, status, dependency_codes, required_gate_code, schedule_warning, evidence_link)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertTask.run(
    "12",
    "Tetapkan definisi puas, dimensi, skala, target respons",
    "Dokumen definisi & rumus",
    "Kepala Bidang SDM",
    "2026-10-01",
    "2026-10-31",
    "BELUM",
    null,
    null,
    null,
    null
  );
  insertTask.run(
    "13",
    "Instrumen survei final (disetujui)",
    "Instrumen terverifikasi",
    "Kabag Legal & Personalia",
    "2026-10-01",
    "2026-10-31",
    "SELESAI",
    "14",
    null,
    null,
    "https://simak.dareliman.or.id/instrumen-final"
  );
  insertTask.run(
    "14",
    "Susun draf kuesioner dan form digital",
    "Draf instrumen & form",
    "Staf SDM",
    "2026-10-01",
    "2026-10-31",
    "SELESAI",
    null,
    null,
    null,
    "https://simak.dareliman.or.id/draf-kuesioner"
  );
  insertTask.run(
    "15",
    "Uji coba instrumen ke kelompok kecil",
    "Instrumen tervalidasi",
    "Staf SDM",
    "2026-10-01",
    "2026-10-31",
    "BELUM",
    "14",
    null,
    null,
    null
  );
  insertTask.run(
    "16",
    "Sosialisasi tujuan survei dan jaminan kerahasiaan",
    "Materi sosialisasi",
    "Kabag Legal & Personalia",
    "2026-10-01",
    "2026-10-31",
    "SELESAI",
    null,
    null,
    null,
    "https://drive.dareliman.or.id/materi-sosialisasi"
  );
  insertTask.run(
    "17",
    "Survei Putaran 1",
    "Data mentah survei",
    "Staf SDM",
    "2026-10-01",
    "2026-11-30",
    "BERJALAN",
    "13,16",
    null,
    "Jadwal tidak sinkron: data menunjukkan survei dibuka 12 Sep dan ditutup 9 Des 2026",
    null
  );
  insertTask.run(
    "18",
    "Olah data, laporan, rencana tindak lanjut per unit",
    "Laporan survei & rencana aksi",
    "Kabag Legal & Personalia",
    "2026-11-01",
    "2026-11-30",
    "BELUM",
    "17",
    "D",
    null,
    null
  );
  insertTask.run(
    "19",
    "Eksekusi tindak lanjut (quick wins) dan pulse survey/FGD per level jabatan",
    "Laporan tindak lanjut",
    "Staf SDM",
    "2026-12-01",
    "2027-03-31",
    "BELUM",
    "18",
    "C",
    null,
    null
  );
  insertTask.run(
    "20",
    "Survei Putaran 2",
    "Data mentah survei",
    "Staf SDM",
    "2027-05-01",
    "2027-05-31",
    "BELUM",
    "19",
    null,
    null,
    null
  );
  insertTask.run(
    "21",
    "Laporan akhir, perbandingan P1 vs P2, rekomendasi",
    "Laporan akhir KPI",
    "Kabag Legal & Personalia",
    "2027-06-01",
    "2027-06-30",
    "BELUM",
    "20",
    "D",
    null,
    null
  );

  // 5. Data & Documents (10 item awal)
  const insertDoc = db.prepare(`
    INSERT INTO data_documents
    (title, category, status, pic, due_date, blocking_stage_code, notes, owner_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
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
    insertDoc.run(...d);
  }

  // 6. Units awal (untuk monitoring & agregasi)
  const insertUnit = db.prepare(
    "INSERT INTO units (name, parent_unit_id, active_employees) VALUES (?, ?, ?)"
  );
  insertUnit.run("Yayasan & Sekretariat", null, 38);
  insertUnit.run("Unit Pendidikan SDIT", null, 145);
  insertUnit.run("Unit Pendidikan SMPIT & SMAIT", null, 130);
  insertUnit.run("Unit Pendidikan TKIT & PAUD", null, 65);
  insertUnit.run("Unit Dakwah & Media", null, 42);
  insertUnit.run("Unit Usaha & Sosial", null, 58);
  insertUnit.run("Keamanan, Sarpras & Kebersihan", null, 40);

  // 7. FGD Job Groups (5 kelompok awal)
  const insertGroup = db.prepare(
    "INSERT INTO fgd_job_groups (name, level_mapping_desc, target_participants, sort_order) VALUES (?, ?, ?, ?)"
  );
  insertGroup.run("Pimpinan / Kepala Unit / Mudir", "Level jabatan B–D (struktural & kepala unit)", 7, 1);
  insertGroup.run("Pendidik / Asatidz-Ustadzah Fungsional", "Guru, ustadz/ustadzah, wali kelas", 8, 2);
  insertGroup.run("Tenaga Kependidikan & Administrasi", "Tata usaha, operator, keuangan, staf kantor", 7, 3);
  insertGroup.run("Keamanan & Kebersihan", "Satpam, petugas kebersihan, penjaga sekolah", 6, 4);
  insertGroup.run("Unit Usaha & Sosial", "Pegawai unit usaha, koperasi, lazis/sosial", 6, 5);

  // 8. Risks & Issues (7 risiko awal)
  const insertRisk = db.prepare(`
    INSERT INTO risks_issues
    (logged_date, description, related_stage_code, impact, risk_level, mitigation, pic, status, due_date, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const initialRisks = [
    ["2026-10-01", "Definisi KPI 'puas' belum dikunci", "12", "Skor kepuasan tidak dapat dihitung resmi dan laporan terkunci", "KRITIS", "Ajukan opsi rumus (a vs b) ke Kepala Bidang SDM & Ketua Yayasan", "Kepala Bidang SDM", "TERBUKA", "2026-10-31"],
    ["2026-10-01", "Risiko anonimitas data responden", "16", "Menurunnya kepercayaan pegawai untuk mengisi survei secara jujur", "TINGGI", "Pisahkan akses data individu khusus Bidang SDM & terapkan ambang n>=5", "Kabag Legal & Personalia", "MITIGASI", "2026-10-31"],
    ["2026-10-05", "Nonresponse bias (response rate sementara masih 24,1%)", "17", "Hasil tidak mewakili populasi seluruh pegawai", "TINGGI", "Lakukan pengingat terarah ke unit dengan cakupan terendah", "Staf SDM", "TERBUKA", "2026-12-09"],
    ["2026-10-10", "Pola jawaban seragam (straight-lining)", "18", "Distorsi skor CSI pada butir-butir tertentu", "SEDANG", "Lakukan pemeriksaan kualitas data sebelum analisis agregat", "Kabag Recruitment & Pengembangan", "TERBUKA", "2026-12-15"],
    ["2026-10-01", "Data pegawai tidak bersih (mutasi/resign belum mutakhir)", "17", "Penyebut target responden tidak akurat", "SEDANG", "Rekonsiliasi kerangka sampel NIP/email dengan data aktif 518 pegawai", "Staf SDM", "TERBUKA", "2026-11-15"],
    ["2026-10-15", "Jadwal intervensi menyusut akibat perpanjangan survei hingga 9 Des 2026", "19", "Waktu eksekusi quick wins sebelum Putaran 2 menjadi lebih sempit", "TINGGI", "Prioritaskan quick wins berdampak tinggi pada Des 2026–Feb 2027", "Kabag Legal & Personalia", "TERBUKA", "2026-12-20"],
    ["2026-10-01", "Anggaran tahun berjalan (Jul 2026–Jun 2027) belum ada", "19", "Pelaksanaan FGD dan intervensi berpotensi tertunda", "TINGGI", "Susun rancangan anggaran FGD & intervensi untuk persetujuan Yayasan", "Kepala Bidang SDM", "TERBUKA", "2026-11-15"],
  ];
  for (const r of initialRisks) {
    insertRisk.run(...r, "Sistem (Data Awal)");
  }

  // 9. Budget Items (nominal kosong/null sampai Admin mengisi)
  const insertBudget = db.prepare(
    "INSERT INTO budget_items (category, description, planned_amount, actual_amount, status) VALUES (?, ?, NULL, NULL, ?)"
  );
  insertBudget.run("Survei Putaran 2", "Operasional & publikasi Survei Putaran 2", "Belum Diisi");
  insertBudget.run("FGD", "Konsumsi, ruang, & perlengkapan FGD (5 kelompok jabatan)", "Belum Diisi");
  insertBudget.run("Intervensi / Quick Wins", "Pelaksanaan program tindak lanjut & quick wins", "Belum Diisi");
  insertBudget.run("Sosialisasi", "Materi & kegiatan sosialisasi program kepuasan kerja", "Belum Diisi");

  // 10. Audit Log awal
  db.prepare(`
    INSERT INTO audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, summary)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(1, "Sistem", "ADMIN", "CREATE", "SYSTEM", "init", "Inisialisasi basis data dan data awal Tracker KPI SDM-CUS-002");
}

export function getDb(): DatabaseSync {
  if (!global.__kpiDb) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const db = new DatabaseSync(DB_PATH);
    createSchema(db);
    seedDatabase(db);
    ensureSuperAdminAndOfficialAccounts(db);
    global.__kpiDb = db;
  }
  return global.__kpiDb;
}

function ensureSuperAdminAndOfficialAccounts(db: DatabaseSync) {
  const tableDef = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get() as { sql: string } | undefined;

  if (tableDef && !tableDef.sql.includes("SUPER_ADMIN")) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'KOORDINATOR', 'STAF_SDM', 'PIMPINAN')),
        job_title TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users_new (id, username, name, role, job_title, password_hash, is_active, created_at)
      SELECT id, username, name, role, job_title, password_hash, is_active, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Hapus akun duplikat/demo lama agar daftar pengguna bersih dan berbasis NIY
  db.prepare(
    "DELETE FROM users WHERE username IN ('admin', 'kabag.legal', 'kabag.rek', 'staf.sdm', 'faiz', 'redo', 'joni', 'alfurqan')"
  ).run();

  const officialUsers: Array<[string, string, UserRole, string]> = [
    ["24041541", "Faiz Ramadhani", "SUPER_ADMIN", "Staff Bidang SDM"],
    ["17041065", "Redo Pratama Harista", "ADMIN", "Kepala Bidang SDM"],
    ["20021247", "Joni Herman", "ADMIN", "Kepala Bagian Recruitment dan Pengembangan"],
    ["22021414", "Alfurqanul Hakim", "ADMIN", "Kepala Bagian Legal Personalia"],
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (username, name, role, job_title, password_hash)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(username) DO UPDATE SET
      name = excluded.name,
      role = excluded.role,
      job_title = excluded.job_title
  `);

  for (const [niy, fullName, role, title] of officialUsers) {
    insertUser.run(niy, fullName, role, title, hashPassword(niy));
  }

  // Sinkronkan juga ke kerangka sampel internal SDM (tabel employees) dengan jabatan rapi
  const sdmUnit = db
    .prepare("SELECT id FROM units ORDER BY id ASC LIMIT 1")
    .get() as { id: number } | undefined;
  const insertEmp = db.prepare(`
    INSERT INTO employees (nip, nama, unit_id, job_level, employment_status)
    VALUES (?, ?, ?, ?, 'Aktif')
    ON CONFLICT(nip) DO UPDATE SET
      nama = excluded.nama,
      job_level = excluded.job_level
  `);
  for (const [niy, fullName, , title] of officialUsers) {
    insertEmp.run(niy, fullName, sdmUnit?.id ?? null, title);
  }
}

export function logAudit(params: {
  userId: number | null;
  userName: string;
  userRole: string;
  action: "CREATE" | "UPDATE" | "DELETE" | "APPROVE" | "LOGIN" | "EXPORT";
  entityType: string;
  entityId?: string | number | null;
  summary: string;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO audit_logs
    (user_id, user_name, user_role, action, entity_type, entity_id, summary, old_value, new_value, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.userId,
    params.userName,
    params.userRole,
    params.action,
    params.entityType,
    params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
    params.summary,
    params.oldValue !== undefined ? JSON.stringify(params.oldValue) : null,
    params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
    params.reason ?? null
  );
}
