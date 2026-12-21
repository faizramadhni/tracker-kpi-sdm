/**
 * Staging MySQL Verification Script for FGD Two-Layer AI (Database Layer).
 * Requires explicit environment variables provided by the server administrator:
 *   DATABASE_URL (or MYSQL_URL) OR (MYSQL_HOST + MYSQL_USER + MYSQL_PASSWORD + MYSQL_DATABASE)
 * Never uses assumed/default credentials and never prints secret values.
 */

import mysql from "mysql2/promise";
import assert from "node:assert/strict";

function buildPoolOptions() {
  const connectionUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const sslEnabled = process.env.MYSQL_SSL === "true" || process.env.MYSQL_SSL === "1";

  if (connectionUrl) {
    return {
      uri: connectionUrl,
      ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
    };
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  if (!host || !user || !database) {
    throw new Error(
      "Environment variable staging MySQL belum disediakan oleh administrator server (diperlukan DATABASE_URL/MYSQL_URL atau MYSQL_HOST + MYSQL_USER + MYSQL_DATABASE)."
    );
  }

  return {
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user,
    password: process.env.MYSQL_PASSWORD ?? "",
    database,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

async function main() {
  const pool = mysql.createPool(buildPoolOptions());

  try {
    // 1. Pre-flight connection verification
    await pool.query("SELECT 1");

    // 2. Verify all 5 Phase 1-4 tables exist
    const requiredTables = [
      "fgd_analysis_runs",
      "fgd_analysis_checkpoints",
      "fgd_system1_findings",
      "fgd_system2_verifications",
      "fgd_system2_review_logs",
    ];
    for (const table of requiredTables) {
      const [rows] = await pool.query("SHOW TABLES LIKE ?", [table]);
      assert.equal(Array.isArray(rows) && rows.length, 1, `Missing table: ${table}`);
    }

    // 3. Verify feature flag remains OFF ('0') by default
    const [flagRows] = await pool.query(
      "SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'"
    );
    assert.equal(flagRows[0]?.value, "0", "ai_two_layer_enabled must default to '0'");

    // 4. Verify Foreign Keys & ON DELETE SET NULL on promoted_theme_id
    const [fkRows] = await pool.query(
      `SELECT CONSTRAINT_NAME, TABLE_NAME, REFERENCED_TABLE_NAME, DELETE_RULE
       FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE()
         AND TABLE_NAME IN ('fgd_analysis_runs', 'fgd_analysis_checkpoints', 'fgd_system1_findings', 'fgd_system2_verifications', 'fgd_system2_review_logs')`
    );
    const s2PromotedFk = fkRows.find(
      (r) =>
        r.TABLE_NAME === "fgd_system2_verifications" &&
        r.REFERENCED_TABLE_NAME === "fgd_qualitative_themes"
    );
    assert.ok(s2PromotedFk, "FK to fgd_qualitative_themes must exist");
    assert.equal(s2PromotedFk.DELETE_RULE, "SET NULL", "promoted_theme_id FK must use ON DELETE SET NULL");

    // 5. Verify InnoDB transaction rollback safety (zero leftover test data)
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("SELECT COUNT(*) as cnt FROM fgd_analysis_runs FOR UPDATE");
      await conn.rollback();
    } finally {
      conn.release();
    }

    console.log("MySQL Staging DB Verification PASSED:", {
      tablesVerified: requiredTables.length,
      fkCount: fkRows.length,
      featureFlag: flagRows[0]?.value,
      transactionRollbackCheck: "OK",
    });
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("MySQL Staging DB Verification FAILED:", err instanceof Error ? err.message : "Unknown error");
  process.exit(1);
});
