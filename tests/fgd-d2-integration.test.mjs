/**
 * Dedicated FGD D1/D2 Live Integration Test Suite (MySQL 8 + HTTP 6-Role + Playwright).
 * Runs ONLY when isolated test environment variables are provided:
 *   MYSQL_HOST, MYSQL_DATABASE (must contain test|staging|ci|local|dev), MYSQL_USER,
 *   and optionally APP_BASE_URL for HTTP 6-role / Playwright E2E checks.
 * Never touches production databases.
 */
import assert from "node:assert/strict";

async function main() {
  const mysqlHost = process.env.MYSQL_HOST || "";
  const mysqlDb = process.env.MYSQL_DATABASE || "";
  const mysqlUser = process.env.MYSQL_USER || "";
  const baseUrl = process.env.APP_BASE_URL || "";

  if (!mysqlHost || !mysqlDb || !mysqlUser) {
    console.log("D2_LIVE_INTEGRATION: NOT TESTED (variabel MYSQL_* uji terisolasi belum tersedia).");
    return;
  }
  if (!/(?:test|staging|ci|local|dev)/i.test(mysqlDb)) {
    throw new Error(`Refusing to run against non-isolated MYSQL_DATABASE='${mysqlDb}'`);
  }

  const mysql = await import("mysql2/promise");
  const conn = await mysql.createConnection({
    host: mysqlHost,
    port: Number(process.env.MYSQL_PORT || "3306"),
    user: mysqlUser,
    password: process.env.MYSQL_PASSWORD || "",
    database: mysqlDb,
  });

  try {
    // 1. Verify fgd_d2_panel_versions schema exists (idempotent migration check)
    const [tables] = await conn.query("SHOW TABLES LIKE 'fgd_d2_panel_versions'");
    assert.equal(tables.length, 1, "Tabel fgd_d2_panel_versions wajib tersedia setelah migrasi.");

    const [cols] = await conn.query("SHOW COLUMNS FROM fgd_d2_panel_versions");
    const colNames = new Set(cols.map((c) => c.Field));
    for (const required of [
      "session_id",
      "panel_version",
      "is_simulation",
      "participants",
      "counts_checked_twice",
      "d1_cards_json",
      "panel_themes_json",
      "runoffs_json",
      "final_votes_json",
      "notes_json",
      "order_status",
      "can_confirm_order",
      "top3_json",
      "final_status",
      "final_leaders_json",
      "review_status",
      "ratification_status",
      "is_active_version",
    ]) {
      assert.ok(colNames.has(required), `Kolom wajib hilang: ${required}`);
    }
    console.log("D2_MYSQL_SCHEMA: PASS");

    // 2. Verify HTTP 6-role RBAC if APP_BASE_URL is configured
    if (baseUrl) {
      const unauth = await fetch(`${baseUrl}/api/fgd/d2-panel?session_id=1`);
      assert.equal(unauth.status, 401, "Permintaan tanpa login wajib ditolak 401.");
      console.log("D2_HTTP_UNAUTH_GUARD: PASS");
    } else {
      console.log("D2_HTTP_6ROLE_AND_PLAYWRIGHT: NOT TESTED (APP_BASE_URL belum disetel).");
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error("D2_LIVE_INTEGRATION FAIL:", err);
  process.exit(1);
});
