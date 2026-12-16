import mysql from "mysql2/promise";

/**
 * Skrip diagnostik baca-saja (T3): membandingkan N baris agregat "Keseluruhan"
 * dengan jumlah employees.survey_p1_filled = 1 tanpa menampilkan nama/email dan tanpa mengubah data.
 *
 * PENGAMAN: Menolak berjalan jika host bukan lokal (localhost/127.0.0.1/::1)
 * dan nama database bukan database uji (mengandung "test" atau "uji").
 */
export function assertSafeLocalTestDb(host: string, database: string) {
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  const isLocal = localHosts.has(host.trim().toLowerCase());
  const isTestName = /(test|uji)/i.test(database);
  if (!isLocal && !isTestName) {
    throw new Error(
      `DITOLAK: Skrip diagnostik hanya boleh berjalan di database lokal atau bernama uji/test (host="${host}", db="${database}").`
    );
  }
}

export async function runT3ReconciliationFromSql(conn: mysql.Connection) {
  const [overallRows] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT respondent_count FROM survey_aggregate_results
     WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
       AND LOWER(dimension) IN ('keseluruhan', 'overall', 'total')
     ORDER BY id DESC LIMIT 1`
  );
  const [empFilledRows] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) as cnt FROM employees
     WHERE is_active = 1 AND employment_status = 'Aktif' AND survey_p1_filled = 1`
  );
  const [empNoEmailRows] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) as cnt FROM employees
     WHERE is_active = 1 AND employment_status = 'Aktif' AND (email IS NULL OR TRIM(email) = '')`
  );
  const [empInactiveRows] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) as cnt FROM employees
     WHERE is_active = 0 OR employment_status != 'Aktif'`
  );

  const aggregateOverallN =
    overallRows[0]?.respondent_count !== undefined
      ? Number(overallRows[0].respondent_count)
      : null;
  const employeesFilledN = Number(empFilledRows[0]?.cnt ?? 0);
  const difference =
    aggregateOverallN !== null ? aggregateOverallN - employeesFilledN : null;

  return {
    aggregateOverallN,
    employeesFilledN,
    difference,
    unmatchedReasons: [
      {
        reason: "Responden impor SIMAK tidak cocok dengan pegawai aktif (ejaan nama/email berbeda atau nonaktif)",
        count: difference !== null && difference > 0 ? difference : 0,
      },
      {
        reason: "Pegawai aktif tanpa email (pencocokan hanya mengandalkan nama)",
        count: Number(empNoEmailRows[0]?.cnt ?? 0),
      },
      {
        reason: "Pegawai nonaktif di tabel employees (tidak ditandai survey_p1_filled)",
        count: Number(empInactiveRows[0]?.cnt ?? 0),
      },
    ],
  };
}

async function main() {
  const host = process.env.MYSQL_TEST_HOST || process.env.MYSQL_HOST || "localhost";
  const database = process.env.MYSQL_TEST_DATABASE || process.env.MYSQL_DATABASE || "";
  assertSafeLocalTestDb(host, database);

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.MYSQL_TEST_PORT || process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_TEST_USER || "root",
    password: process.env.MYSQL_TEST_PASSWORD || "",
    database,
  });

  try {
    const result = await runT3ReconciliationFromSql(conn);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
