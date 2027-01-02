const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
const scriptStart = html.indexOf("<script>");
const scriptEnd = html.indexOf("</script>", scriptStart);
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "index.html içindeki motor script alanı bulunamadı");

const moduleShim = { exports: {} };
new Function("module", html.slice(scriptStart + 8, scriptEnd))(moduleShim);
const api = moduleShim.exports;

assert.equal(api.ENGINE_VERSION, "analysis-v10.4-public-spot", "Beklenmeyen motor sürümü");
assert.equal(typeof api.SelfTestEngine.runAll, "function", "SelfTestEngine dışa aktarılmamış");
assert.equal(typeof api.BacktestEngine.runWalkForward, "function", "runWalkForward dışa aktarılmamış");

const report = api.SelfTestEngine.runAll();
console.log("Motor testleri: " + report.passed + "/" + report.total + " geçti; " + report.failed + " başarısız.");
for (const item of report.tests.filter((t) => t.status !== "PASS")) {
  console.error("FAIL #" + item.id + " " + item.name + ": " + (item.error || item.actual));
}
assert.equal(report.failed, 0, "Motor SelfTestEngine testlerinde hata var");
assert.ok(report.total >= 237, "Test sayısı beklenenden düşük: " + report.total);
assert.deepEqual(api.BINANCE_WS_BASES, [
  "wss://stream.binance.com:443",
  "wss://stream.binance.com:9443",
  "wss://data-stream.binance.vision"
]);

const shortHistory = api.MarketDataEngine.makeDemo("BTCUSDT", "1h", 620);
const shortWindows = api.BacktestEngine.runWalkForward({ symbol: "BTCUSDT", tf: "1h", rawCandles: shortHistory, isDemo: true });
assert.equal(shortWindows.length, 0, "Yetersiz geçmiş yanlışlıkla rolling OOS üretti");

const history = api.MarketDataEngine.makeDemo("BTCUSDT", "1h", 1200);
const windows = api.BacktestEngine.runWalkForward({ symbol: "BTCUSDT", tf: "1h", rawCandles: history, isDemo: true });
assert.ok(windows.length > 0, "Yeterli geçmişte rolling OOS penceresi üretilmedi");
for (const w of windows) {
  assert.ok(w.diagnostics, "Pencere " + w.window + ": TEST teşhisi eksik");
  assert.ok(Number.isFinite(w.diagnostics.evaluatedBars), "Pencere " + w.window + ": evaluatedBars geçersiz");
  assert.ok(Number.isFinite(w.diagnostics.validDecisionBars), "Pencere " + w.window + ": validDecisionBars geçersiz");
  assert.ok(Number.isFinite(w.diagnostics.queuedEntries), "Pencere " + w.window + ": queuedEntries geçersiz");
  assert.ok(Number.isFinite(w.diagnostics.executedEntries), "Pencere " + w.window + ": executedEntries geçersiz");
  assert.ok(Number.isFinite(w.diagnostics.strategyBuySignals), "Pencere " + w.window + ": strategyBuySignals geçersiz");
  assert.ok(w.diagnostics.strategyFailures && typeof w.diagnostics.topStrategyFailure === "string", "Pencere " + w.window + ": strateji teşhisi eksik");
  assert.ok(w.diagnostics.tradePlanFailures && typeof w.diagnostics.topTradePlanFailure === "string", "Pencere " + w.window + ": TradePlan teşhisi eksik");
}

console.log("Rolling OOS pencereleri:", windows.map((w) => ({
  window: w.window, oosTrades: w.oosTradeCount, evaluated: w.diagnostics.evaluatedBars,
  valid: w.diagnostics.validDecisionBars, buys: w.diagnostics.buySignals,
  strategyBuys: w.diagnostics.strategyBuySignals, queued: w.diagnostics.queuedEntries,
  filled: w.diagnostics.executedEntries, gate: w.diagnostics.topGate,
  strategyBlock: w.diagnostics.topStrategyFailure, planBlock: w.diagnostics.topTradePlanFailure
})));
console.log("Kısa geçmiş ve rolling OOS doğrulamaları geçti.");
