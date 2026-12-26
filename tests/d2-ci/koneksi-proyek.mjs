/**
 * Tiga fungsi penghubung D1/D2 untuk pengujian integrasi CI (Playwright & unduhan laporan).
 * Memanfaatkan autentikasi UI, pemilih sesi FgdClient, dan endpoint /api/fgd/report-export yang ada.
 */
import assert from "node:assert/strict";

const TEST_PASSWORD = process.env.CI_SYNTHETIC_PASSWORD || "UjiSintetis#2026";

/**
 * 1. Login melalui form UI /login, buka /fgd -> tab Analisis Tema -> pilih sesi.
 */
export async function loginDanPilihSesi(page, { baseUrl, role, username, sessionId }) {
  assert.ok(baseUrl && username && sessionId, "Parameter loginDanPilihSesi tidak lengkap.");
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="text"]', username);
  await page.fill('input[type="password"]', TEST_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });

  await page.goto(`${baseUrl}/fgd`, { waitUntil: "networkidle" });
  await pilihSesi(page, sessionId);
  const meRes = await page.request.get(`${baseUrl}/api/auth/me`, { maxRedirects: 0 });
  assert.equal(meRes.status(), 200, "Sesi login UI tidak valid.");
  const meJson = await meRes.json();
  assert.equal(meJson.user?.role, role, `Role login (${meJson.user?.role}) tidak sesuai ekspektasi (${role}).`);
}

/**
 * 2. Klik tombol sesi di tab Analisis Tema.
 * Jika attemptOnly=true, cukup pemicu klik untuk menguji dialog konfirmasi perubahan belum disimpan.
 */
export async function pilihSesi(page, sessionId, { attemptOnly = false } = {}) {
  assert.ok(Number.isSafeInteger(sessionId) && sessionId > 0);
  const target = page.locator('[data-testid="d2-panel-' + sessionId + '"]');
  const ready = page.locator('[data-testid="d2-panel-' + sessionId + '"][data-ready="yes"]');
  const sessionBtn = page.getByTestId("fgd-session-" + sessionId);
  if (attemptOnly) {
    await sessionBtn.click({ timeout: 10000 });
    return;
  }
  const analisisTab = page.locator("button", { hasText: /Analisis Tema/i }).first();
  await analisisTab.waitFor({ state: "visible", timeout: 15000 });
  // Ensure /api/fgd data finished loading (and ignore transient hydration delays)
  const loadingIndicator = page.locator("text=/Memuat data FGD/i");
  if (await loadingIndicator.isVisible().catch(() => false)) {
    await loadingIndicator.waitFor({ state: "hidden", timeout: 15000 });
  }
  await target.or(sessionBtn).first().isVisible().catch(() => false);
  if (!(await target.isVisible().catch(() => false)) && !(await sessionBtn.isVisible().catch(() => false))) {
    await analisisTab.click({ timeout: 15000 });
    await page.locator("text=/Pilih Sesi FGD atau Ringkasan Gabungan/i").first().waitFor({ state: "visible", timeout: 15000 });
  }
  if (!(await target.or(sessionBtn).first().isVisible().catch(() => false))) {
    const visibleIds = await page.locator('[data-testid^="fgd-session-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    const bodyText = await page.locator("body").innerText().catch(() => "");
    throw new Error(
      `Sesi fgd-session-${sessionId} tidak terlihat pada URL ${page.url()}. Visible: ${JSON.stringify(visibleIds)}. Snippet: ${bodyText.slice(0, 300)}`
    );
  }
  if (!(await target.isVisible().catch(() => false))) await sessionBtn.click();
  await ready.waitFor({ state: "visible", timeout: 15000 });
}

/**
 * 3. Unduh laporan PDF/DOCX/XLSX langsung melalui HTTP server Next.js.
 */
export async function unduhLaporan({
  baseUrl,
  sessionId,
  cookies,
  mode,
  format,
}) {
  assert.ok(["official", "working"].includes(mode), `Mode laporan tidak valid: ${mode}`);
  assert.ok(["pdf", "docx", "xlsx"].includes(format), `Format laporan tidak valid: ${format}`);

  const cookieHeader = cookies?.ADMIN || cookies?.SUPER_ADMIN || "";
  assert.ok(cookieHeader, "Cookie sesi terautentikasi diperlukan untuk mengunduh laporan.");

  const url = `${baseUrl}/api/fgd/report-export?format=${format}&mode=${mode}&session_id=${sessionId}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Cookie: cookieHeader },
    redirect: "manual",
  });

  assert.equal(
    res.status,
    200,
    `Unduhan laporan ${mode}.${format} sesi #${sessionId} gagal dengan HTTP ${res.status}`
  );

  const ctype = (res.headers.get("content-type") || "").toLowerCase();
  if (format === "pdf") {
    assert.ok(ctype.includes("pdf"), `Content-Type PDF tidak valid: ${ctype}`);
  } else if (format === "docx") {
    assert.ok(
      ctype.includes("wordprocessingml") || ctype.includes("octet-stream"),
      `Content-Type DOCX tidak valid: ${ctype}`
    );
  } else if (format === "xlsx") {
    assert.ok(
      ctype.includes("spreadsheetml") || ctype.includes("octet-stream"),
      `Content-Type XLSX tidak valid: ${ctype}`
    );
  }

  const buf = Buffer.from(await res.arrayBuffer());
  assert.ok(buf.length > 0, `Berkas ${mode}.${format} kosong.`);
  return buf;
}
