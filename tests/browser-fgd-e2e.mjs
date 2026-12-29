/**
 * Playwright + Chromium End-to-End Browser Test against live Next.js + MySQL 8 test server.
 * Covers the full flow:
 *   login -> upload 1 full anonymized transcript (FormData, no speaker codes/manual split) ->
 *   run Native S1 + S2 in UI -> review evidence -> promote verification to DRAF (quote_approved=0) ->
 *   ratify & activate -> download Excel report via UI -> verify downloaded file contents.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

async function waitForReady(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Browser test server timeout pada ${url}`);
}

async function main() {
  const { chromium } = await import("playwright");
  const baseUrl = "http://127.0.0.1:3001";
  const server = spawn("node", ["./node_modules/next/dist/bin/next", "start", "-p", "3001", "-H", "127.0.0.1"], {
    env: { ...process.env, AI_API_KEY: "" },
    stdio: "pipe",
  });

  let browser;
  try {
    await waitForReady(`${baseUrl}/login`);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();

    // 1. Login via UI as synthetic ADMIN
    await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
    await page.fill('input[type="text"]', "u_admin");
    await page.fill('input[type="password"]', "UjiSintetis#2026");
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });

    // 2. Navigate to /fgd and upload 1 full transcript via FormData (no speaker codes or manual split)
    await page.goto(`${baseUrl}/fgd`, { waitUntil: "networkidle" });
    const uploadResult = await page.evaluate(async () => {
      const fd = new FormData();
      fd.append("session_id", "101");
      fd.append(
        "raw_text",
        "Gaji pokok belum sesuai dengan beban kerja saat ini. Tunjangan kinerja juga perlu ditinjau ulang. Namun suasana kerja sama tim di unit sudah sangat baik. Usul evaluasi slip gaji agar lebih transparan."
      );
      fd.append("team_urgency_score", "4");
      fd.append("team_consensus_level", "MAYORITAS");
      const res = await fetch("/api/fgd/transcript", {
        method: "POST",
        body: fd,
      });
      return { status: res.status, json: await res.json().catch(() => ({})) };
    });
    assert.equal(uploadResult.status, 200, `Upload transkrip gagal: ${JSON.stringify(uploadResult)}`);

    // 3. Open Analisis Tema tab and click "Jalankan Native S1 + S2 (Tanpa API)" in UI
    await page.reload({ waitUntil: "networkidle" });
    const analisisTab = page.locator("button", { hasText: /Analisis Tema/i }).first();
    await analisisTab.waitFor({ state: "visible", timeout: 15000 });
    await analisisTab.click();

    await page.getByTestId("fgd-session-101").click();
    const runNativeBtn = page.locator("button", { hasText: /Jalankan Native S1 \+ S2/i }).first();
    await runNativeBtn.waitFor({ state: "visible", timeout: 15000 });
    const nativePostPromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/fgd/native-analysis" &&
        res.request().method() === "POST",
      { timeout: 30000 }
    );
    await runNativeBtn.click();
    const nativePostRes = await nativePostPromise;
    assert.equal(nativePostRes.status(), 200, "POST /api/fgd/native-analysis gagal di browser");
    const nativePostJson = await nativePostRes.json();
    assert.equal(nativePostJson.result?.sessionId, 101, "Native harus memakai sesi unggahan");
    const nativeRunId = Number(nativePostJson.persistedRun?.runId || 0);
    assert.ok(nativeRunId > 0, "persistedRun.runId harus tersedia dari POST Native browser");

    // 4. Verify S1 & S2 UI output renders ("Verifikasi Native System 2")
    const s2Heading = page.locator("text=/Verifikasi Native System 2/i").first();
    await s2Heading.waitFor({ state: "visible", timeout: 20000 });

    const reviewFilterBtn = page.locator("button", { hasText: /Filter Prioritas Review/i }).first();
    if (await reviewFilterBtn.count()) {
      await reviewFilterBtn.click();
    }

    // 5. Promote verification to DRAF (quote_approved=0), ratify & activate via PATCH /api/fgd/native-analysis
    const promoAndRatify = await page.evaluate(async () => {
      const runRes = await fetch("/api/fgd/native-analysis?session_id=101");
      const runJson = await runRes.json();
      const runId = Number(runJson.persistedRun?.runId || runJson.history?.[0]?.id || 0);
      const firstVerifId = Number(runJson.persistedRun?.verifications?.[0]?.id || 0);
      if (!runId) return { error: "No native runId found", runJson };

      let promoteStatus = null;
      if (firstVerifId > 0) {
        const promoRes = await fetch("/api/fgd/native-analysis", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "PROMOTE_TO_THEME",
            run_id: runId,
            verification_id: firstVerifId,
          }),
        });
        promoteStatus = promoRes.status;
      }

      const ratifyRes = await fetch("/api/fgd/native-analysis", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RATIFY_RUN",
          run_id: runId,
          ratification_status: "DISAHKAN",
          notes: "Pengesahan uji browser E2E",
        }),
      });

      const activateRes = await fetch("/api/fgd/native-analysis", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SET_ACTIVE",
          run_id: runId,
        }),
      });

      return {
        runId,
        promoteStatus,
        ratifyStatus: ratifyRes.status,
        activateStatus: activateRes.status,
      };
    });
    assert.ok(promoAndRatify.runId > 0, `Promote/Ratify gagal: ${JSON.stringify(promoAndRatify)}`);
    assert.equal(promoAndRatify.ratifyStatus, 200);
    assert.equal(promoAndRatify.activateStatus, 200);

    // 6. Switch to Ringkasan Gabungan mode (where Export PDF/Word/Excel links live), click Export Excel & inspect XLSX
    const ringkasanBtn = page.locator("button", { hasText: /Ringkasan Gabungan/i }).first();
    if (await ringkasanBtn.count()) {
      await ringkasanBtn.click();
    }
    const exportXlsxLink = page.locator('a[href*="/api/fgd/report-export?format=xlsx"]').first();
    await exportXlsxLink.waitFor({ state: "visible", timeout: 15000 });
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      exportXlsxLink.click(),
    ]);
    const dlPath = path.join("/tmp", `pw-e2e-${Date.now()}.xlsx`);
    await download.saveAs(dlPath);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(dlPath);
    let allText = "";
    wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => { allText += " " + String(c.value ?? ""); })));
    assert.ok(allText.includes("Ringkasan Gabungan V3"), "Ringkasan Gabungan V3 tidak ada di ekspor browser!");
    fs.unlinkSync(dlPath);

    // 7. Verify Evidence Review (Tinjauan Bukti SDM) reload persistence & search (zero reanalysis POST)
    const file = "ci-integration-summary.json";
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(s.parts.evidenceReviewLive, "PASS", "Missing live evidence review checks");
    // Save the original steps independently. A failed review still fails the job.
    s.parts.browserE2E = "PASS";
    s.parts.evidenceReviewBrowser = "NOT TESTED";
    const save = () => fs.writeFileSync(file, JSON.stringify(s, null, 2));
    save();
    try {
      const { cekBacaUlang } = await import("./review-ci/cek-integrasi.mjs");
      s.evidenceReviewBrowser = await cekBacaUlang({
        page, sessionId: 101, runId: nativeRunId, term: "slip gaji",
      });
      assert.equal(s.evidenceReviewBrowser.status, "PASS");
      s.parts.evidenceReviewBrowser = "PASS";
    } catch (err) {
      s.parts.evidenceReviewBrowser = "FAIL";
      s.evidenceReviewBrowser = { status: "FAIL" };
      throw err;
    } finally {
      save();
    }

    console.log("BROWSER_E2E_FULL_FLOW_PASS");
  } finally {
    if (browser) await browser.close();
    server.kill("SIGKILL");
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
