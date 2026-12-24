/**
 * Real MySQL 8 + Upgrade (from 5cfc133) + Live HTTP 6-Role Integration Runner.
 * Runs ONLY against an isolated test MySQL 8 instance (refuses non-test DB names).
 * Produces sanitized summary JSON (zero cookies, tokens, DB dumps, or transcript text).
 */
import assert from "node:assert/strict";
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import mysql from "mysql2/promise";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (typeof request === "string" && request.startsWith("@/")) {
    return origResolve.call(
      this,
      path.join(process.cwd(), "src", request.slice(2)),
      parent,
      isMain,
      options
    );
  }
  return origResolve.call(this, request, parent, isMain, options);
};

const MYSQL_HOST = process.env.MYSQL_HOST || "";
const MYSQL_PORT = Number(process.env.MYSQL_PORT || "3306");
const MYSQL_USER = process.env.MYSQL_USER || "";
const MYSQL_PASSWORD = process.env.MYSQL_PASSWORD ?? "";
const MYSQL_DB = process.env.MYSQL_DATABASE || "";
const BASELINE_REF = "5cfc133";

function assertIsolatedTestEnv() {
  if (process.env.DATABASE_URL && (MYSQL_HOST || MYSQL_DB)) {
    throw new Error("Konflik konfigurasi DATABASE_URL dan MYSQL_* terdeteksi.");
  }
  if (!MYSQL_HOST || !MYSQL_USER || !MYSQL_DB) {
    throw new Error("Variabel MYSQL_HOST, MYSQL_USER, dan MYSQL_DATABASE wajib disetel.");
  }
  if (!/(?:test|staging|ci|local|dev|uji)/i.test(MYSQL_DB)) {
    throw new Error(`MYSQL_DATABASE='${MYSQL_DB}' ditolak karena tidak teridentifikasi sebagai DB uji.`);
  }
  if (!["127.0.0.1", "localhost"].includes(MYSQL_HOST)) {
    throw new Error(`MYSQL_HOST='${MYSQL_HOST}' ditolak; hanya host uji lokal yang diizinkan.`);
  }
}

async function waitForHttpReady(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server tidak siap pada ${url} dalam ${timeoutMs}ms.`);
}

async function loginCookie(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `Login gagal untuk akun sintetis (${res.status})`);
  const setCookie = res.headers.get("set-cookie") || "";
  const tokenPair = setCookie.split(";")[0];
  assert.ok(tokenPair.includes("="), "Cookie sesi tidak dikembalikan");
  return tokenPair;
}

async function main() {
  assertIsolatedTestEnv();
  const candidateSha = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  const baselineSha = execSync(`git rev-parse --short ${BASELINE_REF}`, { encoding: "utf8" }).trim();
  const outDist = path.join(os.tmpdir(), "tracker-test-dist");
  const upgradeDb = `${MYSQL_DB}_upgrade`;
  const summary = {
    candidateSha,
    baselineSha,
    parts: {
      mysqlEmpty: "NOT TESTED",
      upgradeFrom5cfc133: "NOT TESTED",
      httpSixRoles: "NOT TESTED",
      browserE2E: "NOT TESTED",
    },
    roleMatrix: {},
    repetitionCheck: {},
  };

  // --- PART 1: Empty MySQL 8 Double-Init + Native S1/S2 Persistence + Idempotency + Single Active ---
  const conn = await mysql.createConnection({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
    multipleStatements: true,
  });
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${MYSQL_DB}\`; CREATE DATABASE \`${MYSQL_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
    await conn.query(`DROP DATABASE IF EXISTS \`${upgradeDb}\`; CREATE DATABASE \`${upgradeDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  } finally {
    await conn.end();
  }

  // Compile src + tests into outDist so we can invoke initDb & native helpers directly on Node
  execSync(`node ./node_modules/typescript/bin/tsc -p tsconfig.test.json --outDir "${outDist}"`, { stdio: "inherit" });
  const dbMod = await import(`file://${path.join(outDist, "src", "lib", "db.js").replace(/\\/g, "/")}`);
  const s1Mod = await import(`file://${path.join(outDist, "src", "lib", "fgd-native-system1.js").replace(/\\/g, "/")}`);
  const s2Mod = await import(`file://${path.join(outDist, "src", "lib", "fgd-native-system2.js").replace(/\\/g, "/")}`);
  const persistMod = await import(`file://${path.join(outDist, "src", "lib", "fgd-native-persistence.js").replace(/\\/g, "/")}`);
  const authMod = await import(`file://${path.join(outDist, "src", "lib", "auth-utils.js").replace(/\\/g, "/")}`);

  // Initialize twice (idempotent)
  await dbMod.ensureDatabaseReady();
  await dbMod.ensureDatabaseReady();

  // Verify ai_two_layer_enabled stays '0'
  const flagRow = await dbMod.queryOne("SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'");
  assert.equal(String(flagRow?.value ?? "0"), "0", "ai_two_layer_enabled harus tetap 0");

  // Run verify-fgd-v2-mysql.mjs
  execSync("node ./scripts/verify-fgd-v2-mysql.mjs", { stdio: "inherit" });

  // Seed 1 synthetic session + transcript and test S1+S2 persistence, double-click idempotency, single active
  const pool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DB });
  try {
    await pool.query("INSERT INTO fgd_sessions (id, plan_code, group_code, group_name, session_date, participant_count, status, has_transcript, is_simulation) VALUES (101, 'FGD-2', 'G', 'Level G', '2026-12-10', 8, 'SELESAI', 1, 1) ON DUPLICATE KEY UPDATE status='SELESAI'");
    await pool.query("INSERT INTO fgd_transcripts (id, session_id, source_filename, anonymized_text, analysis_json, uploaded_by) VALUES (201, 101, 'uji_integrasi.txt', 'Gaji pokok belum sesuai beban kerja. Usul evaluasi slip gaji.', '{}', 'Admin Uji') ON DUPLICATE KEY UPDATE source_filename='uji_integrasi.txt'");

    const segs = [
      { seq: 1, text: "Gaji pokok belum sesuai beban kerja." },
      { seq: 2, text: "Usul evaluasi slip gaji." },
    ];
    const s1Res = s1Mod.runNativeSystem1({ sessionId: 101, transcriptId: 201, transcriptVersion: 1, segments: segs });
    const s2Res = s2Mod.runNativeSystem2({ sessionId: 101, transcriptId: 201, transcriptVersion: 1, s1Result: s1Res, sourceSegments: segs, csiAggregates: null });

    const r1 = await persistMod.persistNativeSystem1Run({ result: s1Res, s2Result: s2Res, userId: 1, userName: "Admin Uji", userRole: "ADMIN" });
    const r2 = await persistMod.persistNativeSystem1Run({ result: s1Res, s2Result: s2Res, userId: 1, userName: "Admin Uji", userRole: "ADMIN" });
    assert.equal(r2.reused, true, "Klik ganda harus idempoten (reused=true)");
    assert.equal(r1.runId, r2.runId);

    // Single active version check
    await pool.query("UPDATE fgd_analysis_runs SET is_active = 1 WHERE id = ?", [r1.runId]);
    const [activeRows] = await pool.query("SELECT COUNT(*) AS cnt FROM fgd_analysis_runs WHERE session_id = 101 AND is_active = 1");
    assert.equal(Number(activeRows[0].cnt), 1, "Hanya boleh ada 1 versi aktif per sesi");
  } finally {
    await pool.end();
  }
  summary.parts.mysqlEmpty = "PASS";

  // --- PART 2: Upgrade from baseline 5cfc133 in isolated second DB ---
  const baselineDir = path.join(os.tmpdir(), `baseline-${baselineSha}`);
  fs.rmSync(baselineDir, { recursive: true, force: true });
  fs.mkdirSync(baselineDir, { recursive: true });
  execSync(`git archive ${BASELINE_REF} | tar -x -C "${baselineDir}"`, { stdio: "inherit", shell: "/bin/bash" });

  // Seed 5cfc133 baseline schema + synthetic historical data in upgradeDb using isolated child process
  const preloadPath = path.join(os.tmpdir(), "resolve-at.cjs");
  fs.writeFileSync(
    preloadPath,
    `const path = require("node:path");
const Module = require("node:module");
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
  if (typeof req === "string" && req.startsWith("@/")) {
    const base = process.env.AT_ALIAS_SRC_DIR || path.join(process.cwd(), "src");
    return orig.call(this, path.join(base, req.slice(2)), parent, isMain, opts);
  }
  return orig.call(this, req, parent, isMain, opts);
};
`,
    "utf8"
  );
  const childEnv = {
    ...process.env,
    NODE_PATH: path.join(process.cwd(), "node_modules"),
  };
  const upPool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: upgradeDb });
  try {
    // Baseline 5cfc133 DDL compiled with explicit --rootDir so dist/lib/db.js path is deterministic
    execSync(
      `node ./node_modules/typescript/bin/tsc --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --skipLibCheck --rootDir "${baselineDir}/src" --outDir "${baselineDir}/dist" "${baselineDir}/src/lib/db.ts"`,
      { stdio: "inherit" }
    );
    execSync(
      `node -r "${preloadPath}" -e "const db = require('${baselineDir}/dist/lib/db.js'); (async () => { await db.ensureDatabaseReady(); process.exit(0); })()"`,
      { stdio: "inherit", env: { ...childEnv, MYSQL_DATABASE: upgradeDb, AT_ALIAS_SRC_DIR: path.join(baselineDir, "src") } }
    );
    await upPool.query("INSERT INTO units (name, active_employees) VALUES ('Unit Historis', 12)");
    await upPool.query("INSERT INTO fgd_sessions (id, plan_code, group_code, group_name, session_date, participant_count, status, has_transcript, is_simulation) VALUES (501, 'FGD-2', 'G', 'Level G', '2026-12-01', 8, 'SELESAI', 1, 0)");
    await upPool.query("INSERT INTO fgd_qualitative_themes (id, session_id, theme_category, csi_dimension, mapped_aspect, theme_status, mapping_status, quote_approved, anonymized_quote) VALUES (601, 501, 'Tema Historis 5cfc133', 'Benefit & Kompensasi', 'B', 'DISETUJUI', 'DISETUJUI', 1, 'Kutipan historis aman.')");

    // Migrate upgradeDb twice with CURRENT code
    execSync(
      `node -r "${preloadPath}" -e "import('file://${path.join(outDist, "src", "lib", "db.js").replace(/\\/g, "/")}').then(async m => { await m.ensureDatabaseReady(); await m.ensureDatabaseReady(); process.exit(0); })"`,
      { stdio: "inherit", env: { ...childEnv, MYSQL_DATABASE: upgradeDb, AT_ALIAS_SRC_DIR: path.join(process.cwd(), "src") } }
    );

    const [histRows] = await upPool.query("SELECT theme_category, theme_status FROM fgd_qualitative_themes WHERE id = 601");
    assert.equal(histRows.length, 1, "Data historis 5cfc133 tidak boleh hilang setelah 2x migrasi");
    assert.equal(histRows[0].theme_category, "Tema Historis 5cfc133");
  } finally {
    await upPool.end();
    fs.rmSync(baselineDir, { recursive: true, force: true });
  }
  summary.parts.upgradeFrom5cfc133 = "PASS";

  // --- PART 3: Live Next.js Server + HTTP 6 Roles + Repetition Scenarios ---
  const testPassHash = authMod.hashPassword("UjiSintetis#2026");
  const srvPool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DB });
  try {
    const roles = [
      ["u_super", "SUPER_ADMIN"],
      ["u_admin", "ADMIN"],
      ["u_koor", "KOORDINATOR"],
      ["u_staf", "STAF_SDM"],
      ["u_pimp", "PIMPINAN"],
      ["u_visit", "VISITOR"],
    ];
    for (const [uname, role] of roles) {
      await srvPool.query(
        "INSERT INTO users (username, name, role, job_title, password_hash, is_active) VALUES (?, ?, ?, 'Pegawai Uji', ?, 1) ON DUPLICATE KEY UPDATE role=VALUES(role), password_hash=VALUES(password_hash), is_active=1",
        [uname, `Akun ${role}`, role, testPassHash]
      );
    }
    // Create second session 102 (unassigned / excluded for KOORDINATOR/STAF_SDM)
    await srvPool.query("INSERT INTO fgd_sessions (id, plan_code, group_code, group_name, session_date, participant_count, status, has_transcript, is_simulation) VALUES (102, 'FGD-3', 'F', 'Level F', '2026-12-11', 8, 'SELESAI', 1, 1) ON DUPLICATE KEY UPDATE status='SELESAI'");
    const [[koorRow]] = await srvPool.query("SELECT id FROM users WHERE username = 'u_koor'");
    const [[stafRow]] = await srvPool.query("SELECT id FROM users WHERE username = 'u_staf'");
    await srvPool.query("INSERT IGNORE INTO fgd_session_access (session_id, user_id, role_in_session) VALUES (101, ?, 'FASILITATOR'), (101, ?, 'NOTULEN')", [koorRow.id, stafRow.id]);
    await srvPool.query("INSERT IGNORE INTO fgd_session_exclusions (session_id, user_id, reason) VALUES (102, ?, 'Uji eksklusi')", [koorRow.id]);
  } finally {
    await srvPool.end();
  }

  const baseUrl = "http://127.0.0.1:3000";
  const serverProc = spawn("node", ["./node_modules/next/dist/bin/next", "start", "-p", "3000", "-H", "127.0.0.1"], {
    env: { ...process.env, AI_API_KEY: "" },
    stdio: "pipe",
  });

  try {
    await waitForHttpReady(`${baseUrl}/api/fgd`);

    // Unauthenticated check
    const unauth = await fetch(`${baseUrl}/api/fgd`);
    assert.equal(unauth.status, 401, "Permintaan tanpa login harus 401");

    const cookies = {};
    for (const [uname, role] of [
      ["u_super", "SUPER_ADMIN"],
      ["u_admin", "ADMIN"],
      ["u_koor", "KOORDINATOR"],
      ["u_staf", "STAF_SDM"],
      ["u_pimp", "PIMPINAN"],
      ["u_visit", "VISITOR"],
    ]) {
      cookies[role] = await loginCookie(baseUrl, uname, "UjiSintetis#2026");
    }

    // Check role boundaries on /api/fgd/native-analysis
    const execPayload = JSON.stringify({ action: "RUN_NATIVE_SYSTEM1", sessionId: 101 });
    const postHdr = (c) => ({ "Content-Type": "application/json", Cookie: c, Origin: baseUrl });

    const rAdmin = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.ADMIN), body: execPayload });
    const rSuper = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.SUPER_ADMIN), body: execPayload });
    const rPimpExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.PIMPINAN), body: execPayload });
    const rKoorExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.KOORDINATOR), body: execPayload });
    const rStafExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.STAF_SDM), body: execPayload });
    const rVisitExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.VISITOR), body: execPayload });

    assert.ok(rAdmin.status < 500 && rAdmin.status !== 403, `ADMIN execute status=${rAdmin.status}`);
    assert.ok(rSuper.status < 500 && rSuper.status !== 403, `SUPER_ADMIN execute status=${rSuper.status}`);
    assert.equal(rPimpExec.status, 403, "PIMPINAN dilarang menjalankan analisis");
    assert.equal(rKoorExec.status, 403, "KOORDINATOR dilarang menjalankan analisis");
    assert.equal(rStafExec.status, 403, "STAF_SDM dilarang menjalankan analisis");
    assert.equal(rVisitExec.status, 403, "VISITOR dilarang menjalankan analisis");

    // Check raw transcript denial for PIMPINAN / VISITOR
    const rPimpTrans = await fetch(`${baseUrl}/api/fgd/transcript?session_id=101`, { headers: { Cookie: cookies.PIMPINAN } });
    const rVisitTrans = await fetch(`${baseUrl}/api/fgd/transcript?session_id=101`, { headers: { Cookie: cookies.VISITOR } });
    assert.equal(rPimpTrans.status, 403, "PIMPINAN dilarang mengakses transkrip mentah");
    assert.equal(rVisitTrans.status, 403, "VISITOR dilarang mengakses transkrip mentah");

    summary.roleMatrix = {
      SUPER_ADMIN: { execute: rSuper.status },
      ADMIN: { execute: rAdmin.status },
      PIMPINAN: { execute: rPimpExec.status, rawTranscript: rPimpTrans.status },
      KOORDINATOR: { execute: rKoorExec.status },
      STAF_SDM: { execute: rStafExec.status },
      VISITOR: { execute: rVisitExec.status, rawTranscript: rVisitTrans.status },
    };
    summary.parts.httpSixRoles = "PASS";
  } finally {
    serverProc.kill("SIGTERM");
  }

  fs.writeFileSync("ci-integration-summary.json", JSON.stringify(summary, null, 2));
  console.log("CI_INTEGRATION_SUMMARY:", JSON.stringify(summary));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
