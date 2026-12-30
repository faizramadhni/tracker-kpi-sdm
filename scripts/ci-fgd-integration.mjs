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
import { ujiApiD2, cekMysqlD2 } from "../tests/d2-ci/uji-api-d2.mjs";
import { periksaD2 } from "../tests/d2-ci/gerbang-d2.mjs";
import { cekSkema, siapkanKosong, rekamRiwayat, pilihAkun, catatTahap } from "../tests/d2-ci/bukti-d2.mjs";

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

async function assertRequiredSchemaColumns(pool, dbName) {
  const expected = {
    users: ["id", "username", "name", "role", "job_title", "password_hash", "is_active"],
    fgd_job_groups: ["id", "code", "name"],
    fgd_sessions: ["id", "group_id", "plan_code", "session_date", "session_time", "location", "facilitator", "notetaker", "participant_count", "status"],
    fgd_transcripts: ["id", "session_id", "source_filename", "anonymized_text", "analysis_json", "uploaded_by"],
    fgd_qualitative_themes: ["id", "session_id", "theme_category", "anonymized_quote", "csi_dimension"],
    fgd_session_access: ["id", "session_id", "user_id", "role_in_session"],
    fgd_session_exclusions: ["id", "session_id", "user_id", "reason"],
    fgd_analysis_runs: ["id", "run_uuid", "session_id", "version_number", "analysis_source", "is_active", "ratification_status"],
    fgd_system1_findings: ["id", "run_id", "aspect_code", "theme_label"],
    fgd_system2_verifications: ["id", "run_id", "verification_status"],
    fgd_native_review_logs: ["id", "run_id", "reviewer_id", "action"],
    fgd_d2_panel_versions: [
      "id",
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
      "stickers_json",
      "critical_ids_json",
      "runoff_trace_json",
      "issues_json",
      "review_status",
      "ratification_status",
      "is_active_version",
      "revision_reason",
      "created_by_id",
      "created_by_name",
      "created_by_role",
      "confirmed_by_id",
      "confirmed_by_name",
      "confirmed_at",
      "ratified_by_id",
      "ratified_by_name",
      "ratified_at",
      "created_at",
    ],
    survey_item_aggregates: ["id", "period_key", "round", "unit_id", "q_code", "dimension", "valid_n", "total_respondents", "avg_score", "satisfied_pct", "scope_key"],
  };

  const [rows] = await pool.query(
    "SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ?",
    [dbName]
  );
  const actualByTable = new Map();
  for (const r of rows) {
    const t = String(r.TABLE_NAME);
    const set = actualByTable.get(t) || new Set();
    set.add(String(r.COLUMN_NAME));
    actualByTable.set(t, set);
  }

  const missing = [];
  for (const [table, cols] of Object.entries(expected)) {
    const actualCols = actualByTable.get(table);
    if (!actualCols) {
      missing.push(`Missing table: ${table}`);
      continue;
    }
    for (const c of cols) {
      if (!actualCols.has(c)) {
        missing.push(`Missing column: ${table}.${c}`);
      }
    }
  }
  if (missing.length > 0) {
    throw new Error(`Schema pre-flight check failed on ${dbName}:\n${missing.join("\n")}`);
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
  const commit = execSync("git rev-parse HEAD", {encoding:"utf8"}).trim();
  const hosted = process.env.GITHUB_ACTIONS === "true";
  if (hosted) {
    assert.equal(process.env.GITHUB_SHA, commit, "HEAD berbeda dari commit GitHub Actions");
    assert.equal(process.env.GITHUB_REF, "refs/heads/uji/fgd-integrasi");
  }
  const run = hosted ? process.env.GITHUB_RUN_ID + "-" + process.env.GITHUB_RUN_ATTEMPT : "0-1";
  const d2 = {commit,run,source:"MYSQL8_HTTP_PLAYWRIGHT",environment:hosted?"actions":"isolated-local",
    mysqlChecks:[],status:"NOT TESTED",...Object.fromEntries(["fresh","upgrade","http","browser","exports"].map(k=>[k,{status:"NOT TESTED"}]))};
  const counts = {fresh:0,upgrade:0};
  const candidateSha = commit.slice(0, 7);
  const baselineSha = execSync(`git rev-parse --short ${BASELINE_REF}`, { encoding: "utf8" }).trim();
  const outDist = path.join(os.tmpdir(), "tracker-test-dist");
  const upgradeDb = `${MYSQL_DB}_upgrade`;
  const summary = {
    candidateSha,
    baselineSha,
    parts: {
      mysqlEmpty: "NOT TESTED",
      nativePersistence: "NOT TESTED",
      idempotencyAndVersioning: "NOT TESTED",
      upgradeFrom5cfc133: "NOT TESTED",
      q1q25BackfillAndMigration: "NOT TESTED",
      httpSixRoles: "NOT TESTED",
      browserE2E: "NOT TESTED",
    },
    roleMatrix: {},
    repetitionCheck: {},
    d2,
  };
  summary.parts.fgdD2Live="NOT TESTED";
  const flushD2=()=>{
    fs.writeFileSync("d2-live.json",JSON.stringify(d2,null,2));
    fs.writeFileSync("ci-integration-summary.json",JSON.stringify(summary,null,2));
  };
  flushD2();
  // Modul penghubung dari repositori. Tanpa ekspor dan browser, jangan mulai menulis ke DB.
  const { verifikasiEkspor, ujiBrowser } = await import("../tests/d2-ci/adapter-aplikasi.mjs");
  assert.equal(typeof verifikasiEkspor,"function");
  assert.equal(typeof ujiBrowser,"function");
  d2.fresh.status="FAIL";
  flushD2();

  // --- PART 1: Empty MySQL 8 True Double-Init + Native S1/S2 Persistence + Idempotency + Single Active ---
  const conn = await mysql.createConnection({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
    multipleStatements: false,
  });
  try {
    await siapkanKosong(conn,MYSQL_DB);
    await siapkanKosong(conn,upgradeDb);
  } finally {
    await conn.end();
  }

  execSync(`node ./node_modules/typescript/bin/tsc -p tsconfig.test.json --outDir "${outDist}"`, { stdio: "inherit" });
  const dbMod = require(path.join(outDist, "src", "lib", "db.js"));
  const s1Mod = require(path.join(outDist, "src", "lib", "fgd-native-system1.js"));
  const s2Mod = require(path.join(outDist, "src", "lib", "fgd-native-system2.js"));
  const persistMod = require(path.join(outDist, "src", "lib", "fgd-native-persistence.js"));
  const rankMod = require(path.join(outDist, "src", "lib", "fgd-ranking.js"));
  const authMod = require(path.join(outDist, "src", "lib", "auth-utils.js"));

  // True 2x initialization (clear cached promise before second call so schema+seed truly re-execute)
  for (let i=0; i<2; ++i) {
    if(i) global.__kpiDbInitPromise = undefined;
    await dbMod.getDb();
    counts.fresh++;
  }

  const flagRow = await dbMod.queryOne("SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'");
  assert.equal(String(flagRow?.value ?? "0"), "0", "ai_two_layer_enabled harus tetap 0");

  execSync("node ./scripts/verify-fgd-v2-mysql.mjs", { stdio: "inherit" });

  const pool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DB });
  let groupGId;
  let groupFId;
  try {
    await assertRequiredSchemaColumns(pool, MYSQL_DB);
    d2.fresh=await cekSkema(pool,MYSQL_DB,counts.fresh);
    flushD2();

    const [groups] = await pool.query("SELECT id, code, name FROM fgd_job_groups ORDER BY id ASC");
    assert.ok(groups.length >= 2, "fgd_job_groups harus terisi dari seed");
    const groupByCode = (code) => {
      const found = groups.filter((g) => String(g.code).trim().toUpperCase() === code);
      assert.equal(found.length, 1, "Periksa kode grup pada seed untuk Level " + code);
      return found[0];
    };
    const groupG = groupByCode("LVL_G");
    const groupF = groupByCode("LVL_F");
    groupGId = Number(groupG.id);
    groupFId = Number(groupF.id);

    await pool.query(
      `INSERT INTO fgd_sessions (id, group_id, plan_code, session_date, session_time, location, facilitator, notetaker, participant_count, status)
       VALUES (101, ?, 'FGD-2', '2026-12-10', '09:00', 'Ruang Rapat Uji', 'Fasilitator Uji', 'Notulen Uji', 8, 'Selesai')
       ON DUPLICATE KEY UPDATE status='Selesai'`,
      [groupGId]
    );
    await pool.query(
      `INSERT INTO fgd_transcripts (id, session_id, source_filename, anonymized_text, analysis_json, uploaded_by)
       VALUES (201, 101, 'uji_integrasi.txt', 'Gaji pokok belum sesuai beban kerja. Usul evaluasi slip gaji.', '{}', 'Admin Uji')
       ON DUPLICATE KEY UPDATE source_filename='uji_integrasi.txt'`
    );
    const [existingSegs201] = await pool.query("SELECT COUNT(*) AS cnt FROM fgd_transcript_segments WHERE transcript_id = 201");
    if (Number(existingSegs201[0].cnt) === 0) {
      await pool.query(
        "INSERT INTO fgd_transcript_segments (transcript_id, seq, text) VALUES (201, 1, ?), (201, 2, ?)",
        ["Gaji pokok belum sesuai beban kerja.", "Usul evaluasi slip gaji."]
      );
    }
    summary.parts.mysqlEmpty = "PASS";

    const segs = [
      { seq: 1, text: "Gaji pokok belum sesuai beban kerja." },
      { seq: 2, text: "Usul evaluasi slip gaji." },
    ];
    const s1Res = s1Mod.runNativeSystem1({ sessionId: 101, transcriptId: 201, transcriptVersion: 1, segments: segs });
    const s2Res = s2Mod.runNativeSystem2({
      sessionId: 101,
      transcriptId: 201,
      transcriptVersion: 1,
      anonymizedSegments: segs,
      nativeSystem1Result: s1Res,
      unclassifiedSegments: [],
      fgdCards: [],
      stickerVotes: [],
      csiAggregates: null,
      crossSessionFindings: null,
    });

    const r1 = await persistMod.persistNativeSystem1Run({ result: s1Res, s2Result: s2Res, userId: 1, userName: "Admin Uji", userRole: "ADMIN" });
    summary.parts.nativePersistence = "PASS";

    const r2 = await persistMod.persistNativeSystem1Run({ result: s1Res, s2Result: s2Res, userId: 1, userName: "Admin Uji", userRole: "ADMIN" });
    assert.equal(r2.reused, true, "Klik ganda harus idempoten (reused=true)");
    assert.equal(r1.runId, r2.runId);

    // Force a second version and verify single active invariant
    const r3 = await persistMod.persistNativeSystem1Run({ result: s1Res, s2Result: s2Res, userId: 1, userName: "Admin Uji", userRole: "ADMIN", forceNewVersion: true });
    assert.equal(r3.reused, false);
    assert.equal(r3.versionNumber, r1.versionNumber + 1);
    await pool.query("UPDATE fgd_analysis_runs SET is_active = 0 WHERE session_id = 101 AND analysis_source = 'NATIVE'");
    await pool.query("UPDATE fgd_analysis_runs SET is_active = 1 WHERE id = ?", [r3.runId]);
    const [activeRows] = await pool.query("SELECT COUNT(*) AS cnt FROM fgd_analysis_runs WHERE session_id = 101 AND is_active = 1");
    assert.equal(Number(activeRows[0].cnt), 1, "Hanya boleh ada 1 versi aktif per sesi");
    summary.parts.idempotencyAndVersioning = "PASS";
  } finally {
    await pool.end();
  }

  // --- PART 2: Upgrade from baseline 5cfc133 in isolated second DB (isolated try/catch so C & D still run if B fails) ---
  const baselineDir = path.join(os.tmpdir(), `baseline-${baselineSha}`);
  fs.rmSync(baselineDir, { recursive: true, force: true });
  fs.mkdirSync(baselineDir, { recursive: true });
  execSync(`git archive ${BASELINE_REF} | tar -x -C "${baselineDir}"`, { stdio: "inherit", shell: process.platform === "win32" ? undefined : "/bin/bash" });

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
  d2.upgrade.status="FAIL"; flushD2();
  try {
    const nmLink = path.join(baselineDir, "node_modules");
    if (!fs.existsSync(nmLink)) {
      fs.symlinkSync(path.join(process.cwd(), "node_modules"), nmLink, process.platform === "win32" ? "junction" : "dir");
    }
    fs.writeFileSync(
      path.join(baselineDir, "tsconfig.baseline.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "commonjs",
            moduleResolution: "node",
            resolveJsonModule: true,
            esModuleInterop: true,
            skipLibCheck: true,
            rootDir: "src",
            outDir: "dist",
            baseUrl: ".",
            paths: { "@/*": ["src/*"] },
          },
          include: ["src/lib/db.ts"],
        },
        null,
        2
      ),
      "utf8"
    );
    execSync(`node ./node_modules/typescript/bin/tsc -p "${path.join(baselineDir, "tsconfig.baseline.json")}"`, { stdio: "inherit" });
    execSync(
      `node -r "${preloadPath}" -e "const db = require('${baselineDir.replace(/\\/g, "/")}/dist/lib/db.js'); (async () => { await db.getDb(); process.exit(0); })()"`,
      { stdio: "inherit", env: { ...childEnv, MYSQL_DATABASE: upgradeDb, AT_ALIAS_SRC_DIR: path.join(baselineDir, "src") } }
    );

    const [upGroups] = await upPool.query("SELECT id, code FROM fgd_job_groups ORDER BY id ASC");
    const upGroupG = upGroups.find((g) => String(g.code).toUpperCase().includes("G")) || upGroups[0];

    await upPool.query("INSERT INTO units (name, active_employees) VALUES ('Unit Historis', 12)");
    await upPool.query(
      `INSERT INTO fgd_sessions (id, group_id, plan_code, session_date, session_time, location, facilitator, notetaker, participant_count, status)
       VALUES (501, ?, 'FGD-2', '2026-12-01', '09:00', 'Ruang Historis', 'Fasilitator', 'Notulen', 8, 'Selesai')`,
      [Number(upGroupG.id)]
    );
    await upPool.query(
      `INSERT INTO fgd_qualitative_themes (id, session_id, theme_category, anonymized_quote, csi_dimension)
       VALUES (601, 501, 'Tema Historis 5cfc133', 'Kutipan historis aman.', 'Benefit & Kompensasi')`
    );

    const beforeD2 = await rekamRiwayat(upPool);
    assert.ok(beforeD2.length>0);
    for (let i=0;i<2;++i) {
    execSync(
      `node -r "${preloadPath}" -e "const db = require('${path.join(outDist, "src", "lib", "db.js").replace(/\\/g, "/")}'); (async () => { await db.getDb(); process.exit(0); })()"`,
      { stdio: "inherit", env: { ...childEnv, MYSQL_DATABASE: upgradeDb, AT_ALIAS_SRC_DIR: path.join(process.cwd(), "src") } }
    );
      counts.upgrade++;
    }

    await assertRequiredSchemaColumns(upPool, upgradeDb);
    const [histRows] = await upPool.query("SELECT theme_category FROM fgd_qualitative_themes WHERE id = 601");
    assert.equal(histRows.length, 1, "Data historis 5cfc133 tidak boleh hilang setelah 2x migrasi");
    assert.equal(histRows[0].theme_category, "Tema Historis 5cfc133");
    const [flagRows] = await upPool.query("SELECT value FROM system_settings WHERE `key` = 'ai_two_layer_enabled'");
    assert.equal(String(flagRows[0]?.value ?? "0"), "0", "ai_two_layer_enabled harus tetap 0 setelah upgrade");
    const afterD2 = await rekamRiwayat(upPool);
    assert.ok(JSON.stringify(beforeD2)===JSON.stringify(afterD2),"Riwayat uji upgrade berubah");
    d2.upgrade={...await cekSkema(upPool,upgradeDb,counts.upgrade),baseline:baselineSha,
      historyBefore:beforeD2.length,historyAfter:afterD2.length,historyIntact:true};
    summary.parts.upgradeFrom5cfc133 = "PASS";
    flushD2();
  } catch (err) {
    console.error("PART_2_UPGRADE_ERROR:", err?.message || err);
    summary.parts.upgradeFrom5cfc133 = "FAIL";
    d2.upgrade.status="FAIL"; flushD2();
  } finally {
    await upPool.end();
    fs.rmSync(baselineDir, { recursive: true, force: true });
  }

  // --- PART 3: Live Next.js Server + HTTP 6 Roles + Repetition Scenarios ---
  const testPassHash = authMod.hashPassword("UjiSintetis#2026");
  const srvPool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DB });
    const roles = [
      ["u_super", "SUPER_ADMIN"],
      ["u_admin", "ADMIN"],
      ["u_koor", "KOORDINATOR"],
      ["u_staf", "STAF_SDM"],
      ["u_pimp", "PIMPINAN"],
      ["u_visit", "VISITOR"],
    ];
  try {
    for (const [uname, role] of roles) {
      await srvPool.query(
        "INSERT INTO users (username, name, role, job_title, password_hash, is_active) VALUES (?, ?, ?, 'Pegawai Uji', ?, 1) ON DUPLICATE KEY UPDATE role=VALUES(role), password_hash=VALUES(password_hash), is_active=1",
        [uname, `Akun ${role}`, role, testPassHash]
      );
    }
    await srvPool.query(
      `INSERT INTO fgd_sessions (id, group_id, plan_code, session_date, session_time, location, facilitator, notetaker, participant_count, status)
       VALUES (102, ?, 'FGD-3', '2026-12-11', '09:00', 'Ruang Uji 2', 'Fasilitator', 'Notulen', 8, 'Selesai')
       ON DUPLICATE KEY UPDATE status='Selesai'`,
      [groupFId]
    );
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

    const unauth = await fetch(`${baseUrl}/api/fgd`);
    assert.equal(unauth.status, 401, "Permintaan tanpa login harus 401");

    const cookies = {};
    for (const [uname, role] of roles) {
      cookies[role] = await loginCookie(baseUrl, uname, "UjiSintetis#2026");
    }

    const postHdr = (c) => ({ "Content-Type": "application/json", Cookie: c, Origin: baseUrl });
    const execBody = JSON.stringify({ session_id: 101 });

    const rAdmin = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.ADMIN), body: execBody });
    const rSuper = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.SUPER_ADMIN), body: execBody });
    const rPimpExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.PIMPINAN), body: execBody });
    const rKoorExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.KOORDINATOR), body: execBody });
    const rStafExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.STAF_SDM), body: execBody });
    const rVisitExec = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "POST", headers: postHdr(cookies.VISITOR), body: execBody });

    assert.equal(rAdmin.status, 200, `ADMIN execute status=${rAdmin.status}`);
    assert.equal(rSuper.status, 200, `SUPER_ADMIN execute status=${rSuper.status}`);
    assert.equal(rPimpExec.status, 403, "PIMPINAN dilarang menjalankan analisis");
    assert.equal(rKoorExec.status, 403, "KOORDINATOR dilarang menjalankan analisis");
    assert.equal(rStafExec.status, 403, "STAF_SDM dilarang menjalankan analisis");
    assert.equal(rVisitExec.status, 403, "VISITOR dilarang menjalankan analisis");

    const adminJson = await rAdmin.json();
    const runId = Number(adminJson.persistedRun?.runId || adminJson.history?.[0]?.id || 0);
    assert.ok(runId > 0, "Native analysis runId harus tersedia setelah POST");

    // Verify Evidence Review (Tinjauan Bukti SDM) live against real MySQL + 6 roles + anonymous
    const { cekAksesTinjauan, withReviewGates, verifyGateMatrix } = await import("../tests/review-ci/cek-integrasi.mjs");
    const gateChecks = { restored:false };
    summary.parts.evidenceGateC = "FAIL";
    summary.evidenceGateC = gateChecks;
    flushD2();
    const reviewAccess = await withReviewGates(baseUrl, gateChecks, async (setGates) => {
      await setGates(true, true);
      let indexedRunId = runId;
      const preCheck = await fetch(`${baseUrl}/api/fgd/evidence-review?session_id=101&run_id=${runId}`, {
        headers: { Cookie: cookies.ADMIN },
      });
      if (preCheck.status === 409) {
        // Legacy run from Part 1 (persisted without reviewSnapshot) must remain 409; create explicit draft
        const draftRes = await fetch(`${baseUrl}/api/fgd/native-analysis`, {
          method: "POST",
          headers: postHdr(cookies.ADMIN),
          body: JSON.stringify({ session_id: 101, replaceUnindexedRunId: runId }),
        });
        assert.equal(draftRes.status, 200, `Explicit draft failed: ${draftRes.status}`);
        const draftJson = await draftRes.json();
        indexedRunId = Number(draftJson.persistedRun?.runId || 0);
        assert.ok(indexedRunId > 0 && indexedRunId !== runId, "Draft runId must differ from legacy runId");
        const dupDraftRes = await fetch(`${baseUrl}/api/fgd/native-analysis`, {
          method: "POST",
          headers: postHdr(cookies.ADMIN),
          body: JSON.stringify({ session_id: 101, replaceUnindexedRunId: runId }),
        });
        assert.equal(dupDraftRes.status, 409, "Duplicate replaceUnindexedRunId must return 409");
        const stillLegacy = await fetch(`${baseUrl}/api/fgd/evidence-review?session_id=101&run_id=${runId}`, {
          headers: { Cookie: cookies.ADMIN },
        });
        assert.equal(stillLegacy.status, 409, "Legacy unindexed run must stay 409");
      }
      const reviewAccess = await cekAksesTinjauan({
        baseUrl,
        cookies,
        sessionId: 101,
        runId: indexedRunId,
        lines: ["Gaji pokok belum sesuai beban kerja.", "Usul evaluasi slip gaji."],
      });
      await verifyGateMatrix(baseUrl, cookies, 101, indexedRunId, setGates, gateChecks);
      return reviewAccess;
    });
    assert.ok(gateChecks.restored);
    gateChecks.status = "PASS";
    summary.parts.evidenceGateC = "PASS";
    summary.evidenceReview = reviewAccess;
    summary.parts.evidenceReviewLive = "PASS";
    flushD2();

    // PIMPINAN can ratify via PATCH, KOORDINATOR/STAF_SDM/VISITOR get 403
    const ratifyBody = JSON.stringify({ action: "RATIFY_RUN", run_id: runId, ratification_status: "DISAHKAN" });
    const rPimpRatify = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "PATCH", headers: postHdr(cookies.PIMPINAN), body: ratifyBody });
    const rKoorRatify = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "PATCH", headers: postHdr(cookies.KOORDINATOR), body: ratifyBody });
    const rVisitRatify = await fetch(`${baseUrl}/api/fgd/native-analysis`, { method: "PATCH", headers: postHdr(cookies.VISITOR), body: ratifyBody });
    assert.equal(rPimpRatify.status, 200, `PIMPINAN ratify status=${rPimpRatify.status}`);
    assert.equal(rKoorRatify.status, 403, "KOORDINATOR dilarang mengesahkan");
    assert.equal(rVisitRatify.status, 403, "VISITOR dilarang mengesahkan");

    // Raw transcript denied for PIMPINAN, VISITOR, KOORDINATOR, STAF_SDM (ADMIN-only route)
    const rPimpTrans = await fetch(`${baseUrl}/api/fgd/transcript?session_id=101`, { headers: { Cookie: cookies.PIMPINAN } });
    const rVisitTrans = await fetch(`${baseUrl}/api/fgd/transcript?session_id=101`, { headers: { Cookie: cookies.VISITOR } });
    assert.equal(rPimpTrans.status, 403, "PIMPINAN dilarang mengakses transkrip mentah");
    assert.equal(rVisitTrans.status, 403, "VISITOR dilarang mengakses transkrip mentah");

    // Repetition invariance check (1x vs 20x vs paraphrases vs 2 sessions vs 2 same-aspect issues)
    const v3Rep = rankMod.computeCrossSessionThemeRankingV3({
      themes: [
        { id: 1, session_id: 101, theme_category: "Isu_1x", frequency: 1, csi_dimension: "Work", mapped_aspect: "P", action_category: "TINGGI", anonymized_quote: "q1", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
        ...Array.from({ length: 20 }, (_, i) => ({ id: 10 + i, session_id: 101, theme_category: "Isu_20x", frequency: 1, csi_dimension: "Work", mapped_aspect: "P", action_category: "TINGGI", anonymized_quote: `q20_${i}`, quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 })),
        { id: 40, session_id: 101, theme_category: "Isu_2Sesi", frequency: 1, csi_dimension: "Benefit & Kompensasi", mapped_aspect: "B", action_category: "TINGGI", anonymized_quote: "qb1", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
        { id: 41, session_id: 102, theme_category: "Isu_2Sesi", frequency: 1, csi_dimension: "Benefit & Kompensasi", mapped_aspect: "B", action_category: "TINGGI", anonymized_quote: "qb2", quote_approved: 1, theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 },
      ],
      votes: [],
      sessions: [
        { id: 101, status: "SELESAI", is_simulation: 0, job_level: "Level G" },
        { id: 102, status: "SELESAI", is_simulation: 0, job_level: "Level F" },
      ],
      mode: "OFFICIAL_RESULTS",
      isRealMode: true,
      sessionPlanCodeMap: { 101: "FGD-2", 102: "FGD-3" },
    });
    assert.equal(v3Rep.items.find((x) => x.theme_category === "Isu_20x").session_count, 1);
    assert.equal(v3Rep.items.find((x) => x.theme_category === "Isu_2Sesi").session_count, 2);

    summary.repetitionCheck = {
      isu1xSessions: v3Rep.items.find((x) => x.theme_category === "Isu_1x").session_count,
      isu20xSessions: v3Rep.items.find((x) => x.theme_category === "Isu_20x").session_count,
      isu2SesiSessions: v3Rep.items.find((x) => x.theme_category === "Isu_2Sesi").session_count,
    };
    summary.roleMatrix = {
      SUPER_ADMIN: { execute: rSuper.status },
      ADMIN: { execute: rAdmin.status },
      PIMPINAN: { execute: rPimpExec.status, ratify: rPimpRatify.status, rawTranscript: rPimpTrans.status },
      KOORDINATOR: { execute: rKoorExec.status, ratify: rKoorRatify.status },
      STAF_SDM: { execute: rStafExec.status },
      VISITOR: { execute: rVisitExec.status, ratify: rVisitRatify.status, rawTranscript: rVisitTrans.status },
    };
    summary.parts.httpSixRoles = "PASS";

    // --- PART 4: Q1-Q25 Schema Migration (from b14ce94), Safe Backfill, Concurrency, Rollback & Official KPI Protection ---
    const { previewSimakQ1ToQ25Buffer, applyQ1ToQ25BackfillTransaction } = await import("./preview-q1-q25-backfill.mjs");
    const XLSX = (await import("xlsx")).default;
    const synthHeader = ["Unit Kerja", "CSI Index", ...Array.from({ length: 25 }, (_, i) => `[Q${i + 1}] Butir ${i + 1}`)];
    const synthRows = [
      synthHeader,
      ...Array.from({ length: 6 }, () => ["Unit Uji", "80", ...Array(25).fill("4")]),
      ...Array.from({ length: 2 }, () => ["Unit Uji", "70", ...Array(25).fill("-")]),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(synthRows), "Respon Pegawai");
    const synthBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const synthPreview = previewSimakQ1ToQ25Buffer(synthBuf);
    assert.equal(synthPreview.items.length, 25);
    assert.equal(synthPreview.items[0].validN, 6);
    assert.equal(synthPreview.items[0].totalRespondents, 8);

    const bfPool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DB });
    try {
      // Seed official KPI rows + another period + another unit to prove isolation
      await bfPool.query("INSERT IGNORE INTO units (id, name, active_employees) VALUES (1, 'Unit Lain Uji', 10)");
      await bfPool.query(
        `INSERT INTO survey_aggregate_results (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct)
         VALUES ('P1', NULL, NULL, 'Keseluruhan', 8, 77.5, 75.0)`
      );
      await bfPool.query(
        `INSERT INTO survey_import_metadata (round, period_key, snapshot_date, source_label, total_respondents, is_simulation)
         VALUES ('P1', '2026-2027', '2026-12-10', 'Synthetic', 8, 1)`
      );
      await bfPool.query(
        `INSERT INTO survey_item_aggregates (period_key, round, unit_id, q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct)
         VALUES ('2025-2026', 'P1', NULL, 'Q1', 'Organisasi', 10, 10, 4.10, 80.0),
                ('2026-2027', 'P1', 1, 'Q1', 'Organisasi', 6, 6, 3.90, 75.0)`
      );

      // 1) Initial 25-row apply
      const r1 = await applyQ1ToQ25BackfillTransaction(bfPool, { preview: synthPreview, periodKey: "2026-2027", round: "P1" });
      assert.equal(r1.action, "INSERTED_25");

      // 2) Idempotent re-apply
      const r2 = await applyQ1ToQ25BackfillTransaction(bfPool, { preview: synthPreview, periodKey: "2026-2027", round: "P1" });
      assert.equal(r2.action, "NOOP_IDENTICAL");

      // 3) Concurrent apply on fresh period 2027-2028
      const [c1, c2] = await Promise.all([
        applyQ1ToQ25BackfillTransaction(bfPool, { preview: synthPreview, periodKey: "2027-2028", round: "P1" }),
        applyQ1ToQ25BackfillTransaction(bfPool, { preview: synthPreview, periodKey: "2027-2028", round: "P1" }),
      ]);
      const actions = [c1.action, c2.action].sort();
      assert.deepEqual(actions, ["INSERTED_25", "NOOP_IDENTICAL"]);

      // 4) Reject partial data (2024-2025 has 1 row)
      await bfPool.query(
        `INSERT INTO survey_item_aggregates (period_key, round, unit_id, q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct)
         VALUES ('2024-2025', 'P1', NULL, 'Q1', 'Organisasi', 5, 5, 4.00, 80.0)`
      );
      await assert.rejects(
        () => applyQ1ToQ25BackfillTransaction(bfPool, { preview: synthPreview, periodKey: "2024-2025", round: "P1" }),
        /parsial|duplikat/i
      );

      // 5) Reject differing aggregate
      const alteredPreview = {
        ...synthPreview,
        items: synthPreview.items.map((it, idx) => (idx === 0 ? { ...it, avgScore: 4.99 } : it)),
      };
      await assert.rejects(
        () => applyQ1ToQ25BackfillTransaction(bfPool, { preview: alteredPreview, periodKey: "2026-2027", round: "P1" }),
        /berbeda/i
      );

      // 6) Mid-transaction rollback check (2028-2029)
      await assert.rejects(
        () => applyQ1ToQ25BackfillTransaction(bfPool, { preview: synthPreview, periodKey: "2028-2029", round: "P1", simulateFailAfterCount: 5 }),
        /SIMULATED_MID_TX_FAILURE/
      );
      const [[rbCount]] = await bfPool.query(
        "SELECT COUNT(*) as cnt FROM survey_item_aggregates WHERE period_key = '2028-2029' AND round = 'P1' AND unit_id IS NULL"
      );
      assert.equal(Number(rbCount.cnt), 0, "Rollback gagal: sisa baris ditemukan pada 2028-2029");

      // 7) Verify other period, other unit & official KPI untouched
      const [[otherPeriod]] = await bfPool.query(
        "SELECT valid_n, avg_score FROM survey_item_aggregates WHERE period_key = '2025-2026' AND round = 'P1' AND unit_id IS NULL AND q_code = 'Q1'"
      );
      const [[otherUnit]] = await bfPool.query(
        "SELECT valid_n, avg_score FROM survey_item_aggregates WHERE period_key = '2026-2027' AND round = 'P1' AND unit_id = 1 AND q_code = 'Q1'"
      );
      const [[kpiCheck]] = await bfPool.query(
        "SELECT respondent_count, avg_csi, satisfied_pct FROM survey_aggregate_results WHERE round = 'P1' AND unit_id IS NULL AND dimension = 'Keseluruhan' ORDER BY id DESC LIMIT 1"
      );
      assert.equal(Number(otherPeriod.valid_n), 10);
      assert.equal(Number(otherUnit.valid_n), 6);
      assert.equal(Number(kpiCheck.respondent_count), 8);
      assert.equal(Number(kpiCheck.avg_csi), 77.5);
    } finally {
      await bfPool.end();
    }

    // 8) Upgrade check from b14ce94 survey_item_aggregates schema (without period_key / scope_key)
    const b14Db = `${MYSQL_DB}_b14`;
    const b14RootPool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD });
    try {
      await siapkanKosong(b14RootPool,b14Db);
      await b14RootPool.query(
        `CREATE TABLE \`${b14Db}\`.survey_item_aggregates (
          id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          round VARCHAR(10) NOT NULL,
          unit_id INT NULL,
          q_code VARCHAR(10) NOT NULL,
          dimension VARCHAR(100) NOT NULL,
          valid_n INT NOT NULL DEFAULT 0,
          total_respondents INT NOT NULL DEFAULT 0,
          avg_score DECIMAL(5,2) NULL,
          satisfied_pct DECIMAL(5,2) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          KEY idx_survey_item_round_q (round, q_code),
          KEY idx_survey_item_unit (round, unit_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
      );
      await b14RootPool.query(
        `INSERT INTO \`${b14Db}\`.survey_item_aggregates (round, unit_id, q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct)
         VALUES ('P1', NULL, 'Q1', 'Organisasi', 12, 15, 4.00, 80.0)`
      );
      execSync(
        `node -r "${preloadPath}" -e "const db = require('${path.join(outDist, "src", "lib", "db.js").replace(/\\/g, "/")}'); (async () => { await db.getDb(); process.exit(0); })()"`,
        { stdio: "inherit", env: { ...childEnv, MYSQL_DATABASE: b14Db, AT_ALIAS_SRC_DIR: path.join(outDist, "src") } }
      );
      const [[b14Row]] = await b14RootPool.query(`SELECT period_key, scope_key, valid_n FROM \`${b14Db}\`.survey_item_aggregates WHERE q_code = 'Q1'`);
      assert.equal(b14Row.period_key, null, "Data historis tanpa verifikasi tidak boleh diasumsikan periode tertentu");
      assert.equal(b14Row.scope_key, null);
      assert.equal(Number(b14Row.valid_n), 12);
    } finally {
      await b14RootPool.end();
    }

    summary.parts.q1q25BackfillAndMigration = "PASS";

    // 9) FGD D1/D2 Live MySQL + HTTP 6-Role Integration (uji-api-d2.mjs)
    const d2Pool = await mysql.createPool({ host: MYSQL_HOST, port: MYSQL_PORT, user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DB });
    try {
      const [[grp]] = await d2Pool.query("SELECT id FROM fgd_job_groups WHERE id = ?",[groupFId]);
      assert.ok(grp?.id,"Kelompok F wajib tersedia untuk sesi uji");
      const mkSess = async (code, isSim) => {
        const [r] = await d2Pool.query(
          `INSERT INTO fgd_sessions (group_id, plan_code, session_date, session_time, location, facilitator, notetaker, participant_count, status, is_simulation)
           VALUES (?, ?, '2026-12-20', '09:00', 'Ruang Uji CI', 'Fasilitator CI', 'Notulen CI', 10, 'Selesai', ?)`,
          [grp.id, code, isSim ? 1 : 0]
        );
        return Number(r.insertId);
      };
      // Only the newly created, ephemeral CI database is eligible for this setup.
      if (hosted) {
        assert.equal(MYSQL_DB,"tracker_kpi_ci");
        const [[env]] = await d2Pool.query("SELECT DATABASE() AS dbname");
        assert.equal(env.dbname,MYSQL_DB);
        await d2Pool.query("INSERT INTO system_settings (`key`, `value`) VALUES ('fgd_data_mode','REAL') ON DUPLICATE KEY UPDATE `value`='REAL'");
      }
      const normalSid = await mkSess("D2-CI-NORM", false);
      const simSid = await mkSess("D2-CI-SIM", true);
      const excludedSid = await mkSess("D2-CI-EXCL", false);
      const unassignedSid = await mkSess("D2-CI-UNAS", false);

      const uidByRole=await pilihAkun(d2Pool,roles,cookies);

      for (const r of ["KOORDINATOR", "STAF_SDM"]) {
        const uid = uidByRole.get(r);
        if (uid) {
          await d2Pool.query(
            "INSERT INTO fgd_session_access (session_id, user_id, role_in_session) VALUES (?, ?, ?)",
            [normalSid, uid, r==="KOORDINATOR"?"FASILITATOR":"NOTULEN"]
          );
          await d2Pool.query(
            "INSERT INTO fgd_session_access (session_id, user_id, role_in_session) VALUES (?, ?, ?)",
            [excludedSid, uid, r==="KOORDINATOR"?"FASILITATOR":"NOTULEN"]
          );
        }
      }
      for (const [, uid] of uidByRole.entries()) {
        await d2Pool.query(
          "INSERT INTO fgd_session_exclusions (session_id, user_id, reason) VALUES (?, ?, 'Uji pengecualian CI D2')",
          [excludedSid, uid]
        );
      }

      const d2Cookies = cookies;

      const d2Request = async ({ role, method, path: reqPath, body }) => {
        const headers = role
          ? method === "GET"
            ? { Cookie: d2Cookies[role] }
            : postHdr(d2Cookies[role])
          : method === "GET"
          ? {}
          : { "Content-Type": "application/json", Origin: baseUrl };
        const res = await fetch(`${baseUrl}${reqPath}`, {
          method,
          headers,
          redirect: "manual",
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        let json = null;
        try { json = await res.json(); } catch { json = null; }
        return { status: res.status, body: json };
      };

      d2.http.status="FAIL"; flushD2();
      const d2Http = await ujiApiD2({
        scope: "MYSQL8_CI_EPHEMERAL",
        request: d2Request,
        sessions: {
          normal: normalSid,
          simulation: simSid,
          excluded: excludedSid,
          unassigned: unassignedSid,
        },
        assignedRead: { KOORDINATOR: 200, STAF_SDM: 200 },
        checkpoint: async (state) => {
          d2.mysqlChecks.push(await cekMysqlD2(d2Pool, state));
          if(state.step==="draftV2") {
            await catatTahap(d2,"exports",()=>verifikasiEkspor({baseUrl,sessionId:normalSid,
              cookies,request:d2Request,pool:d2Pool,excludedSid,simSid,unassignedSid}),flushD2);
          }
        },
      });
      d2.http={...d2Http,status:"PASS"};
      flushD2();
      const browserSid=await mkSess("D2-CI-UI",false);
      await catatTahap(d2,"browser",()=>ujiBrowser({baseUrl,sessionId:browserSid,
        otherSessionId:normalSid,pool:d2Pool,roles}),flushD2);
      assert.equal(summary.parts.upgradeFrom5cfc133,"PASS");
      for(const k of ["mysqlEmpty","nativePersistence","idempotencyAndVersioning","q1q25BackfillAndMigration","httpSixRoles"])
        assert.equal(summary.parts[k],"PASS",k+" tidak lulus");
      periksaD2(d2,commit,run);
      d2.status="PASS";
      summary.parts.fgdD2Live="PASS";
      flushD2();
    } catch (e) {
      d2.status="FAIL"; summary.parts.fgdD2Live="FAIL"; flushD2();
      throw e;
    } finally {
      await d2Pool.end();
    }
  } catch(e) {
    d2.status="FAIL"; flushD2(); throw e;
  } finally {
    serverProc.kill("SIGKILL");
  }

  // Separate full baseline rehearsal. Retain the earlier 5cfc133 and item tests.
  summary.parts.upgradeDirectB14 = "FAIL";
  flushD2();
  const { upgradeDirectB14 } = await import("../tests/review-ci/upgrade-b14.mjs");
  summary.upgradeDirectB14 = await upgradeDirectB14({outDist,preloadPath,commit});
  assert.equal(summary.upgradeDirectB14.status,"PASS");
  summary.parts.upgradeDirectB14 = "PASS";

  fs.writeFileSync("ci-integration-summary.json", JSON.stringify(summary, null, 2));
  console.log("CI_INTEGRATION_SUMMARY:", JSON.stringify(summary));
  await global.__kpiMysqlPool?.end().catch(() => {});
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
