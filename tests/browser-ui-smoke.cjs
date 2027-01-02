const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
  if (pathname === "/" || pathname === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(fs.readFileSync(path.join(root, "index.html")));
    return;
  }
  if (pathname === "/sw.js") {
    res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
    res.end(fs.readFileSync(path.join(root, "sw.js")));
    return;
  }
  res.writeHead(404); res.end("Not found");
});

async function main() {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error && error.message ? error.message : String(error)));

  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input && input.url ? input.url : String(input);
      if (url.includes("/api/v3/time")) {
        return new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify({ serverTime: Date.now() }), { status: 200, headers: { "content-type": "application/json" } })), 150));
      }
      if (/^https?:/i.test(url)) return Promise.reject(new Error("Deterministic browser smoke blocked external request: " + url));
      return nativeFetch(input, init);
    };
    document.addEventListener("DOMContentLoaded", () => {
      setTimeout(() => { const demo = document.getElementById("demoBtn"); if (demo) demo.click(); }, 0);
    }, { once: true });
  });

  try {
    await page.goto("http://127.0.0.1:" + address.port + "/", { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForSelector("#heroLivePrice", { timeout: 20000 });
    await page.waitForFunction(() => document.getElementById("wsText") && document.getElementById("wsText").textContent.includes("DEMO"), { timeout: 20000 });
    assert.ok(await page.locator("#demoBtn").evaluate((el) => el.classList.contains("demo-on")), "DEMO modu etkinleşmedi");
    assert.ok((await page.locator("#heroLivePrice").innerText()).trim().length > 0, "Terminal fiyat alanı boş");
    console.log("Browser UI boot: terminal loaded in DEMO mode.");

    const dock = (tab) => page.locator('.dock-btn[data-tab="' + tab + '"]');
    await dock("watchlist").click();
    await page.getByText(/Takip Listesi/).waitFor({ timeout: 5000 });
    await dock("scanner").click();
    await page.locator("#runScanBtn").waitFor({ timeout: 5000 });
    await page.locator("#runScanBtn").click();
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll("#root table tbody tr");
      return rows.length >= 4 && document.querySelector("#root")?.innerText.includes("BTCUSDT");
    }, { timeout: 30000 });
    const scanRows = await page.locator("#root table tbody tr").count();
    assert.ok(scanRows >= 4, "DEMO tarayıcı 4 sembol sonucu üretmedi: " + scanRows);
    await dock("risk").click();
    await page.locator("#rkCalcBtn").click();
    await page.getByText("Gerçek Risk", { exact: true }).waitFor({ timeout: 5000 });
    console.log("Browser UI navigation: watchlist, scanner and risk screens passed.");

    await dock("positions").click();
    await page.locator("#mpAddBtn").waitFor({ timeout: 5000 });
    await page.locator("#mpSymbol").fill("ETHUSDT");
    await page.locator("#mpEntry").fill("3000");
    await page.locator("#mpQty").fill("0.5");
    await page.locator("#mpSL").fill("2900");
    await page.locator("#mpTP1").fill("3150");
    await page.locator("#mpTP2").fill("3300");
    await page.locator("#mpNote").fill("CI local-only position test");
    await page.locator("#mpAddBtn").click();
    const cardSelector = '[data-position-card="ETHUSDT"]';
    await page.locator(cardSelector).waitFor({ timeout: 5000 });
    assert.ok((await page.locator("#mpMessage").innerText()).includes("yerel olarak kaydedildi"), "Manuel pozisyon yerel olarak kaydedilmedi");

    let card = page.locator(cardSelector);
    await card.locator("[data-edit-qty]").fill("0.4");
    await card.locator("[data-save-position]").click();
    await page.locator(cardSelector).waitFor({ timeout: 5000 });
    card = page.locator(cardSelector);
    await card.locator("[data-reduce-qty]").fill("0.1");
    await card.locator("[data-exit-price]").fill("3100");
    await card.locator("[data-reduce-position]").click();
    await page.locator(cardSelector).waitFor({ timeout: 5000 });
    card = page.locator(cardSelector);
    await card.locator("[data-exit-price]").fill("3200");
    await card.locator("[data-close-position]").click();
    await page.locator(cardSelector).waitFor({ state: "detached", timeout: 5000 });
    assert.ok((await page.locator("#root").innerText()).includes("Kapanan / azaltılan pozisyon geçmişi (2)"), "Kısmi satış ve kapatma geçmişi eksik");
    const historyText = await page.locator("#root").innerText();
    assert.ok(historyText.includes("PARTIAL_REDUCE"), "Kısmi azaltma geçmişi etiketi eksik");
    assert.ok(historyText.includes("CLOSE"), "Tam kapatma geçmişi etiketi eksik");
    assert.ok((await page.locator("#root").innerText()).includes("Binance'e emir gönderilmez"), "Yerel manuel kayıt uyarısı eksik");
    console.log("Manual position UI: add, edit, partial reduce, close and local history passed.");

    await dock("backtest").click();
    await page.locator("#btRunBtn").waitFor({ timeout: 5000 });
    await page.locator("#btBars").fill("1024");
    await page.locator("#btRunBtn").click();
    console.log("Browser backtest clicked; demo=" + await page.locator("#demoBtn").evaluate((el) => el.classList.contains("demo-on")) + "; bars=" + await page.locator("#btBars").inputValue());
    try {
      await page.waitForFunction(() => {
        const root = document.getElementById("root");
        return root && root.innerText.includes("TEST OOS · İşlem / PF") && root.innerText.includes("Rolling pencere");
      }, null, { timeout: 120000 });
    } catch (error) {
      const rootText = await page.locator("#root").innerText().catch(() => "root okunamadı");
      const wsText = await page.locator("#wsText").innerText().catch(() => "ws okunamadı");
      const statusText = await page.locator("#statusBanner").innerText().catch(() => "status okunamadı");
      console.error("Browser backtest diagnostic: " + JSON.stringify({
        demo: await page.locator("#demoBtn").evaluate((el) => el.classList.contains("demo-on")).catch(() => null),
        ws: wsText, status: statusText, pageErrors, rootTail: rootText.slice(-5000)
      }));
      throw error;
    }
    assert.ok((await page.locator("#root").innerText()).includes("TEST OOS"), "Backtest TEST OOS sonuç özeti oluşturulmadı");
    console.log("Browser analysis workflows: 4-symbol scanner and rolling backtest passed.");
    await dock("alerts").click();
    await page.locator("#alAddBtn").waitFor({ timeout: 5000 });
    await page.locator("#alSym").fill("BTCUSDT");
    await page.locator("#alVal").fill("70000");
    await page.locator("#alAddBtn").click();
    assert.ok((await page.locator("#root").innerText()).includes("BTCUSDT"), "Alarm ekleme akışı başarısız");
    assert.equal(pageErrors.length, 0, "Browser JavaScript hataları: " + pageErrors.join(" | "));
    console.log("Browser UI smoke: all screen and manual local workflows passed.");
  } finally {
    await context.close();
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => { console.error("Browser UI smoke failed:", error && error.stack ? error.stack : error); process.exitCode = 1; });
