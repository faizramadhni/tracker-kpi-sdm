import test from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { assertSafeLocalTestDb, runT3ReconciliationFromSql } from "../scripts/reconcile-t3";
import { applyDisclosureControl } from "../src/lib/disclosure";

/**
 * Suite integrasi terhadap MySQL uji terisolasi (memerlukan docker-compose.test.yml atau MySQL lokal).
 * Menolak berjalan jika host bukan lokal atau nama database bukan test/uji.
 */
test("Real MySQL integration: small-N unit rows, unit_id IS NOT NULL, and T3 reconciliation", async () => {
  const host = process.env.MYSQL_TEST_HOST || "127.0.0.1";
  const database = process.env.MYSQL_TEST_DATABASE || "tracker_kpi_test";
  assertSafeLocalTestDb(host, database);

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.MYSQL_TEST_PORT || 3307),
    user: process.env.MYSQL_TEST_USER || "root",
    password: process.env.MYSQL_TEST_PASSWORD || "test_root_password",
    database,
  });

  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS units (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(191) NOT NULL UNIQUE,
        active_employees INT NOT NULL DEFAULT 0
      )
    `);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS employees (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        nip VARCHAR(100) NOT NULL UNIQUE,
        nama VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        job_level VARCHAR(255) NOT NULL,
        employment_status VARCHAR(100) NOT NULL DEFAULT 'Aktif',
        is_active TINYINT NOT NULL DEFAULT 1,
        survey_p1_filled TINYINT NOT NULL DEFAULT 0
      )
    `);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS survey_aggregate_results (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        round VARCHAR(10) NOT NULL,
        unit_id INT NULL,
        job_level VARCHAR(255),
        dimension VARCHAR(255) NOT NULL,
        respondent_count INT NOT NULL DEFAULT 0,
        avg_csi DOUBLE,
        satisfied_pct DOUBLE
      )
    `);

    await conn.query("DELETE FROM survey_aggregate_results");
    await conn.query("DELETE FROM employees");
    await conn.query("DELETE FROM units");

    await conn.query("INSERT INTO units (id, name, active_employees) VALUES (1, 'Unit Besar', 25), (2, 'Unit Kecil', 3)");
    await conn.query("INSERT INTO employees (nip, nama, email, job_level, survey_p1_filled) VALUES ('1', 'Pegawai 1', 'p1@uji.test', 'Guru', 1), ('2', 'Pegawai 2', '', 'Guru', 0)");
    await conn.query(`
      INSERT INTO survey_aggregate_results (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct)
      VALUES
        ('P1', NULL, NULL, 'Keseluruhan', 5, 78.0, 60.0),
        ('P1', 1, NULL, 'Ringkasan CSI Unit', 20, 80.0, 65.0),
        ('P1', 2, NULL, 'Ringkasan CSI Unit', 3, 90.0, 100.0)
    `);

    const [unitRows] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT unit_id, respondent_count, avg_csi, satisfied_pct FROM survey_aggregate_results WHERE round = 'P1' AND unit_id IS NOT NULL"
    );
    const dRes = applyDisclosureControl(
      unitRows.map((r) => ({
        unit_id: Number(r.unit_id),
        respondent_count: Number(r.respondent_count),
        avg_csi: Number(r.avg_csi),
        satisfied_pct: Number(r.satisfied_pct),
      })),
      { minCellN: 5, hasComparisonTotal: true }
    );
    assert.equal(dRes.visible.length, 0); // Unit Kecil (N=3) + complementary Unit Besar suppressed!

    const t3 = await runT3ReconciliationFromSql(conn);
    assert.equal(t3.aggregateOverallN, 5);
    assert.equal(t3.employeesFilledN, 1);
    assert.equal(t3.difference, 4);
  } finally {
    await conn.end();
  }
});
