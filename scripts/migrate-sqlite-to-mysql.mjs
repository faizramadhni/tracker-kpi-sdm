import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(process.cwd(), ".env.local"));
loadEnvFile(path.join(process.cwd(), ".env"));

const args = process.argv.slice(2);
const sqliteArg = args.find((a) => a.startsWith("--sqlite="));
const freshMode = args.includes("--fresh");
const sqlitePath = sqliteArg
  ? sqliteArg.slice("--sqlite=".length)
  : process.env.SQLITE_PATH || path.join(process.cwd(), "data", "tracker_kpi.db");

const TABLES_IN_ORDER = [
  "users",
  "system_settings",
  "audit_logs",
  "decision_gates",
  "workplan_tasks",
  "workplan_date_logs",
  "data_documents",
  "units",
  "employees",
  "survey_monitoring_snapshots",
  "survey_nudge_logs",
  "survey_aggregate_results",
  "priority_issues",
  "fgd_job_groups",
  "fgd_questions",
  "fgd_sessions",
  "fgd_notes",
  "fgd_qualitative_themes",
  "issue_fgd_links",
  "risks_issues",
  "budget_items",
];

function getMysqlConfig() {
  const url = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const sslEnabled =
    process.env.MYSQL_SSL === "true" || process.env.MYSQL_SSL === "1";

  const allowPublicKeyRetrieval =
    process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL !== "false" && !sslEnabled;

  if (url) {
    return {
      uri: url,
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
    charset: "utf8mb4",
    allowPublicKeyRetrieval,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

async function main() {
  if (!fs.existsSync(sqlitePath)) {
    console.error(`File SQLite tidak ditemukan: ${sqlitePath}`);
    console.error("Gunakan --sqlite=/path/ke/tracker_kpi.db untuk menentukan lokasi file.");
    process.exit(1);
  }

  console.log(`Membuka SQLite: ${sqlitePath}`);
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });

  console.log("Menghubungkan ke MySQL...");
  const conn = await mysql.createConnection(getMysqlConfig());

  try {
    await conn.query("SET FOREIGN_KEY_CHECKS = 0");

    if (freshMode) {
      console.log("Mode --fresh aktif: mengosongkan tabel MySQL terlebih dahulu...");
      for (const table of [...TABLES_IN_ORDER].reverse()) {
        await conn.query(`TRUNCATE TABLE \`${table}\``);
      }
    }

    for (const table of TABLES_IN_ORDER) {
      const tableExists = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
        .get(table);
      if (!tableExists) {
        console.log(`- ${table}: tidak ada di SQLite, dilewati.`);
        continue;
      }

      const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all();
      if (rows.length === 0) {
        console.log(`- ${table}: 0 baris.`);
        continue;
      }

      const cols = Object.keys(rows[0]);
      const colList = cols.map((c) => `\`${c}\``).join(", ");
      const placeholders = cols.map(() => "?").join(", ");
      const sql = `INSERT IGNORE INTO \`${table}\` (${colList}) VALUES (${placeholders})`;

      let inserted = 0;
      for (const row of rows) {
        const values = cols.map((c) => row[c] ?? null);
        const [res] = await conn.execute(sql, values);
        inserted += res.affectedRows || 0;
      }
      console.log(`- ${table}: ${inserted}/${rows.length} baris dimigrasikan.`);
    }

    await conn.query("SET FOREIGN_KEY_CHECKS = 1");
    console.log("Migrasi SQLite -> MySQL selesai.");
  } finally {
    await conn.end();
    sqlite.close();
  }
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
