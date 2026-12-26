/**
 * FGD Acceptance & Staging Runner (npm run test:fgd:acceptance).
 * - Refuses to run against non-isolated/production targets or conflicting DATABASE_URL vs MYSQL_*.
 * - Runs local non-MySQL acceptance checks unconditionally.
 * - Runs MySQL + HTTP 6-role checks only when an isolated test MySQL instance is configured & reachable.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import os from "node:os";

function checkPort(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (!settled) {
        settled = true;
        sock.destroy();
        resolve(ok);
      }
    };
    sock.setTimeout(timeoutMs);
    sock.on("connect", () => done(true));
    sock.on("timeout", () => done(false));
    sock.on("error", () => done(false));
    sock.connect(port, host);
  });
}

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const mysqlHost = process.env.MYSQL_HOST || "";
  const mysqlDb = process.env.MYSQL_DATABASE || "";
  const mysqlPort = Number(process.env.MYSQL_PORT || "3306");

  if (dbUrl && (mysqlHost || mysqlDb)) {
    console.error("FAIL: Konflik konfigurasi antara DATABASE_URL dan MYSQL_* terdeteksi.");
    process.exit(1);
  }
  if (mysqlDb && !/(?:test|staging|ci|local|dev)/i.test(mysqlDb)) {
    console.error(`FAIL: MYSQL_DATABASE='${mysqlDb}' tidak terbukti sebagai basis data uji terisolasi.`);
    process.exit(1);
  }

  const integrationOnly = process.argv.includes("--integration-only");
  const requireIntegration = process.argv.includes("--require-integration");
  const outDir = path.join(os.tmpdir(), "tracker-test-dist");

  if (!integrationOnly) {
    console.log("1. Menjalankan TypeScript check (tsc --noEmit)...");
    execSync("node ./node_modules/typescript/bin/tsc --noEmit", { stdio: "inherit" });

    console.log("2. Mengompilasi & menjalankan seluruh unit test non-MySQL...");
    execSync(`node ./node_modules/typescript/bin/tsc -p tsconfig.test.json --outDir "${outDir}"`, { stdio: "inherit" });

    const testFiles = fs
      .readdirSync(path.join(outDir, "tests"))
      .filter((f) => f.endsWith(".test.js") && f !== "mysql-integration.test.js" && f !== "http-integration.test.js")
      .map((f) => `"${path.join(outDir, "tests", f)}"`)
      .join(" ");
    execSync(`node --test ${testFiles}`, {
      stdio: "inherit",
      env: { ...process.env, NODE_PATH: path.join(process.cwd(), "node_modules") },
    });
    console.log("Local TypeScript + Non-MySQL Unit Tests: PASS");
  }

  const hasMysqlEnv = Boolean(mysqlHost && mysqlDb && process.env.MYSQL_USER);
  const portOpen = hasMysqlEnv ? await checkPort(mysqlHost, mysqlPort) : false;

  if (!hasMysqlEnv || !portOpen) {
    const reason = !hasMysqlEnv
      ? "variabel MYSQL_* uji terisolasi belum disetel"
      : `port ${mysqlHost}:${mysqlPort} tidak dapat dijangkau`;
    console.log(`MySQL / Upgrade 5cfc133 / HTTP 6-Role / Browser Live: NOT TESTED (${reason}).`);
    if (requireIntegration) {
      console.error("FAIL (--require-integration): Pengujian integrasi MySQL/Upgrade/HTTP/Browser wajib dijalankan tetapi lingkungan tidak tersedia.");
      process.exit(1);
    }
    return;
  }

  const nodeEnv = {
    ...process.env,
    NODE_PATH: path.join(process.cwd(), "node_modules"),
  };

  let integrationFailed = false;
  console.log("3. Menjalankan migrasi, upgrade 5cfc133, integrasi MySQL & HTTP 6-role terisolasi...");
  try {
    execSync("node ./scripts/ci-fgd-integration.mjs", { stdio: "inherit", env: nodeEnv });
  } catch (err) {
    integrationFailed = true;
    console.error("ci-fgd-integration.mjs gagal:", err?.message || err);
  }

  console.log("4. Menjalankan verifikasi browser Playwright + Chromium...");
  try {
    execSync("node ./tests/browser-fgd-e2e.mjs", { stdio: "inherit", env: nodeEnv });
  } catch (err) {
    integrationFailed = true;
    console.error("browser-fgd-e2e.mjs gagal:", err?.message || err);
  }

  if (fs.existsSync("ci-integration-summary.json")) {
    const s = JSON.parse(fs.readFileSync("ci-integration-summary.json", "utf8"));
    const required = ["mysqlEmpty", "nativePersistence", "idempotencyAndVersioning", "upgradeFrom5cfc133",
      "q1q25BackfillAndMigration", "httpSixRoles", "fgdD2Live", "browserE2E"];
    const allPass = required.every((k) => s.parts?.[k] === "PASS") &&
      Object.values(s.parts || {}).every((v) => v === "PASS") && s.d2?.status === "PASS";
    if (allPass) {
      const { periksaD2 } = await import("../tests/d2-ci/gerbang-d2.mjs");
      const hosted = process.env.GITHUB_ACTIONS === "true";
      const head = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
      if (hosted && head !== process.env.GITHUB_SHA) throw new Error("SHA kandidat tidak sesuai.");
      const run = hosted ? process.env.GITHUB_RUN_ID + "-" + process.env.GITHUB_RUN_ATTEMPT : "0-1";
      periksaD2(s.d2, head, run);
    } else {
      console.error("Bukti CI kurang atau gagal:", required.filter(k => s.parts?.[k] !== "PASS"), s.d2?.status);
    }
    if (!allPass) integrationFailed = true;
  } else {
    integrationFailed = true;
  }

  if (integrationFailed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
