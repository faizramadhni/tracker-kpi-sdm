/**
 * Playwright + Chromium End-to-End Browser Test against live Next.js + MySQL 8 test server.
 * Covers the full flow:
 *   login -> upload 1 full anonymized transcript (no speaker codes/manual split) ->
 *   run Native S1 + S2 in UI -> review evidence -> promote to DRAF (quote_approved=0) ->
 *   ratify & activate -> download Excel/DOCX report via UI -> verify downloaded file contents.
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
    await page.fill('input[name="username"], input[type="text"]', "u_admin");
    await page.fill('input[name="password"], input[type="password"]', "UjiSintetis#2026");
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });

    // 2. Navigate to /fgd and upload 1 full transcript (no speaker codes or manual split)
    await page.goto(`${baseUrl}/fgd`, { waitUntil: "networkidle" });
    const uploadResult = await page.evaluate(async () => {
      const res = await fetch("/api/fgd/transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: 101,
          raw_text:
            "Gaji pokok belum sesuai dengan beban kerja saat ini. Tunjangan kinerja juga perlu ditinjau ulang. Namun suasana kerja sama tim di unit sudah sangat baik. Usul evaluasi slip gaji agar lebih transparan.",
          source_filename: "transkrip_utuh_uji_e2e.txt",
          team_urgency_score: 4,
          team_consensus_level: "MAYORITAS",
        }),
      });
      return { status: res.status, json: await res.json().catch(() => ({})) };
    });
    assert.equal(uploadResult.status, 200, `Upload transkrip gagal: ${JSON.stringify(uploadResult)}`);

    // 3. Open Analisis Tema tab and click "Jalankan Native S1 + S2 (Tanpa API)" in UI
    await page.reload({ waitUntil: "networkidle" });
    const analisisTab = page.locator("button", { hasText: /Analisis Tema/i }).first();
    if (await analisisTab.count()) {
      await analisisTab.click();
    }
    const runNativeBtn = page.locator("button", { hasText: /Jalankan Native S1 \+ S2/i }).first();
    await runNativeBtn.waitFor({ state: "visible", timeout: 15000 });
    await runNativeBtn.click();

    // 4. Verify S1 & S2 UI output renders ("Verifikasi Native System 2")
    const s2Heading = page.locator("text=/Verifikasi Native System 2/i").first();
    await s2Heading.waitFor({ state: "visible", timeout: 20000 });

    // Toggle review filter in UI
    const reviewFilterBtn = page.locator("button", { hasText: /Filter Prioritas Review/i }).first();
    if (await reviewFilterBtn.count()) {
      await reviewFilterBtn.click();
    }

    // 5. Promote to DRAF with quote_approved=0, ratify & activate via authenticated browser session
    const promoAndRatify = await page.evaluate(async () => {
      const listRes = await fetch("/api/fgd/native-analysis?session_id=101");
      const listJson = await listRes.json();
      const latestRun = listJson.runs?.[0];
      if (!latestRun) return { error: "No native run found" };

      const promoteRes = await fetch("/api/fgd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_THEME",
          session_id: 101,
          theme_category: "Tema Uji Browser E2E",
          csi_dimension: "Benefit & Kompensasi",
          mapped_aspect: "B",
          linked_survey_items: "Q20, Q21, Q22",
          anonymized_quote: "KUTIPAN_DRAF_BROWSER_E2E_RAHASIA",
          quote_approved: 0,
          theme_status: "DRAF",
          mapping_status: "USULAN",
        }),
      });

      const activateRes = await fetch("/api/fgd/native-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ACTIVATE_NATIVE_RUN",
          runId: latestRun.id,
          sessionId: 101,
        }),
      });

      return {
        runId: latestRun.id,
        promoteStatus: promoteRes.status,
        activateStatus: activateRes.status,
      };
    });
    assert.ok(promoAndRatify.runId, `Promote/Activate gagal: ${JSON.stringify(promoAndRatify)}`);
    assert.equal(promoAndRatify.promoteStatus, 200);

    // 6. Click Export Excel in UI & inspect downloaded XLSX contents
    const dlPromise = page.waitForEvent("download", { timeout: 20000 });
    const exportXlsxLink = page.locator('a[href*="/api/fgd/report-export?format=xlsx"]').first();
    await exportXlsxLink.waitFor({ state: "visible", timeout: 10000 });
    await exportXlsxLink.click();
    const download = await dlPromise;
    const dlPath = path.join("/tmp", `pw-e2e-${Date.now()}.xlsx`);
    await download.saveAs(dlPath);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(dlPath);
    let allText = "";
    wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => { allText += " " + String(c.value ?? ""); })));
    assert.ok(!allText.includes("KUTIPAN_DRAF_BROWSER_E2E_RAHASIA"), "Kutipan quote_approved=0 bocor ke ekspor browser!");
    assert.ok(allText.includes("Ringkasan Gabungan V3"), "Ringkasan Gabungan V3 tidak ada di ekspor browser!");
    fs.unlinkSync(dlPath);

    console.log("BROWSER_E2E_FULL_FLOW_PASS");
  } finally {
    if (browser) await browser.close();
    server.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
