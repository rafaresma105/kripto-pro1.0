const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scriptStart = html.indexOf("<script>");
const scriptEnd = html.indexOf("</script>", scriptStart);
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "index.html motor script alanı bulunamadı");
const shim = { exports: {} };
new Function("module", html.slice(scriptStart + 8, scriptEnd))(shim);
const api = shim.exports;

const BASES = ["https://api.binance.com/api/v3", "https://data-api.binance.vision/api/v3"];
const usedHosts = new Set();
async function getJson(pathname) {
  const errors = [];
  for (const base of BASES) {
    try {
      const response = await fetch(base + pathname, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      if (data && !Array.isArray(data) && data.code !== undefined && data.msg) throw new Error("Binance API " + data.code + ": " + data.msg);
      usedHosts.add(base);
      return data;
    } catch (error) { errors.push(base + " -> " + (error && error.message ? error.message : String(error))); }
  }
  throw new Error(pathname + " başarısız: " + errors.join(" | "));
}

async function main() {
  const server = await getJson("/time");
  assert.ok(Number.isFinite(server.serverTime), "Binance serverTime geçersiz");

  const info = await getJson("/exchangeInfo?symbol=BTCUSDT");
  const meta = Array.isArray(info.symbols) ? info.symbols.find((item) => item.symbol === "BTCUSDT") : null;
  assert.ok(meta && meta.status === "TRADING", "BTCUSDT Spot işlem sembolü bulunamadı");
  const priceFilter = meta.filters.find((filter) => filter.filterType === "PRICE_FILTER");
  const lotFilter = meta.filters.find((filter) => filter.filterType === "LOT_SIZE");
  assert.ok(priceFilter && Number(priceFilter.tickSize) > 0, "BTCUSDT tickSize eksik");
  assert.ok(lotFilter && Number(lotFilter.stepSize) > 0, "BTCUSDT stepSize eksik");

  const rawKlines = await getJson("/klines?symbol=BTCUSDT&interval=1h&limit=300");
  assert.ok(Array.isArray(rawKlines) && rawKlines.length >= 250, "Yetersiz gerçek 1H mum verisi");
  const candles = rawKlines.map((row) => api.MarketDataEngine.parseKline(row));
  const validation = api.DataValidationEngine.validate(candles, "1h", { nowMs: Date.now(), checkStale: false });
  assert.ok(validation.valid && validation.closedCount >= 250, "Gerçek Binance 1H mum doğrulaması başarısız: " + JSON.stringify(validation.errors));

  const depth = await getJson("/depth?symbol=BTCUSDT&limit=1000");
  assert.ok(Number.isFinite(depth.lastUpdateId) && depth.bids.length > 0 && depth.asks.length > 0, "REST order-book snapshot eksik");
  const bookTicker = await getJson("/ticker/bookTicker?symbol=BTCUSDT");
  const bid = Number(bookTicker.bidPrice), ask = Number(bookTicker.askPrice);
  assert.ok(bookTicker.symbol === "BTCUSDT" && bid > 0 && ask > bid, "Book ticker fiyatları geçersiz");
  const spreadBps = ((ask - bid) / ((ask + bid) / 2)) * 10000;

  console.log("Binance public REST: OK; hosts=" + Array.from(usedHosts).join(",") + "; 1H closed=" + validation.closedCount + "; tickSize=" + priceFilter.tickSize + "; spreadBps=" + spreadBps.toFixed(3));
  const realOos = await runRealHistoricalBacktest();
  const wsResult = await syncLiveDepth();
  console.log("Real market BTC target sensitivity: " + JSON.stringify(realOos.strategyResults.map((item) => ({name:item.name,trades:item.trades,netPnl:item.netPnl,pf:item.profitFactor,expectancy:item.expectancy,maxDD:item.maxDrawdownPct,blockers:item.blockers,topStrategy:item.strategyBlockers,topPlan:item.planBlockers}))));
  console.log("Real market ETH/SOL baseline OOS: " + JSON.stringify(realOos.altResults));
  console.log("Binance public WebSocket depth: SYNCED; endpoint=" + wsResult.endpoint + "; events=" + wsResult.events + "; lastUpdateId=" + wsResult.lastUpdateId + "; spreadBps=" + wsResult.metrics.spreadBps + "; depthRatio=" + wsResult.metrics.depthToOrderRatio);
}

async function runRealHistoricalBacktest() {
  const engine = api.MarketDataEngine;
  const symbol = "BTCUSDT", mainTf = "1h";
  const fetcher = (path) => getJson(path);
  const mainResult = await engine.getKlinesBackward(symbol, mainTf, 1500, null, fetcher);
  assert.ok(mainResult.candles.length >= 1200 && !mainResult.hitPageLimit, "Gerçek 1H backtest geçmişi eksik: " + mainResult.candles.length);
  const mainCandles = mainResult.candles;
  const cfg = api.ANALYSIS_CONFIG.backtest;
  const warmupBars = Math.max(cfg.minWarmupBars || 520, api.ANALYSIS_CONFIG.minimumCandles[mainTf] || 250);
  assert.ok(mainCandles.length > warmupBars + 504, "Rolling OOS için gerçek 1H mum sayısı yetersiz.");
  const evalStart = mainCandles[warmupBars].openTime;
  const endTs = mainCandles[mainCandles.length - 1].closeTime;
  const mtfByTf = {};
  const fetchStats = { "1h": { bars: mainCandles.length, pages: mainResult.pages } };
  for (const tf of api.TF_LIST) {
    if (tf === mainTf) {
      mtfByTf[tf] = mainCandles;
      continue;
    }
    const warmupStart = evalStart - (warmupBars + 5) * api.TF_MS[tf];
    const result = await engine.getKlinesForward(symbol, tf, warmupStart, endTs, fetcher);
    assert.ok(result.candles.length >= 520 && !result.hitPageLimit, tf + " gerçek MTF geçmişi eksik: " + result.candles.length);
    mtfByTf[tf] = result.candles;
    fetchStats[tf] = { bars: result.candles.length, pages: result.pages };
  }
  const btcCandles = mtfByTf["4h"];
  assert.ok(Array.isArray(btcCandles) && btcCandles.length >= 520, "BTC 4H geçmişi eksik.");
  const opts = {
    symbol, tf: mainTf, rawCandles: mainCandles, mtfByTf, btcCandles,
    initialCapital: 10000, isDemo: false
  };
  const planConfig = api.ANALYSIS_CONFIG.tradePlan;
  const baselineTargets = { tp1: planConfig.takeProfit1R, tp2: planConfig.takeProfit2R };
  const scenarios = [
    { name: "CURRENT", tp1: baselineTargets.tp1, tp2: baselineTargets.tp2 },
    { name: "TP_2R_3R", tp1: 2.0, tp2: 3.0 },
    { name: "TP_2.25R_3.5R", tp1: 2.25, tp2: 3.5 },
    { name: "TP_2.5R_4R", tp1: 2.5, tp2: 4.0 }
  ];
  const scenarioResults = [];
  try {
    for (const scenario of scenarios) {
      planConfig.takeProfit1R = scenario.tp1;
      planConfig.takeProfit2R = scenario.tp2;
      const windows = api.BacktestEngine.runWalkForward(opts);
      assert.ok(Array.isArray(windows) && windows.length > 0, scenario.name + ": gerçek Binance verisiyle rolling OOS pencere üretilemedi.");
      const unreliable = windows.filter((window) => !window.reliable);
      assert.equal(unreliable.length, 0, scenario.name + ": gerçek backtest MTF/BTC geçmiş kapsamı eksik: " + JSON.stringify(unreliable.map((window) => window.warnings)));
      scenarioResults.push({
        name: scenario.name, tp1: scenario.tp1, tp2: scenario.tp2,
        trades: windows.map((window) => window.oosTradeCount),
        netPnl: windows.map((window) => window.outOfSample.netPnl),
        profitFactor: windows.map((window) => window.outOfSample.profitFactor),
        expectancy: windows.map((window) => window.outOfSample.expectancy),
        maxDrawdownPct: windows.map((window) => window.outOfSample.maxDrawdownPct),
        reliableWindows: windows.filter((window) => window.reliable).length,
        blockers: windows.map((window) => window.diagnostics && window.diagnostics.topGate),
        strategyBlockers: windows.map((window) => window.diagnostics && window.diagnostics.topStrategyFailure),
        planBlockers: windows.map((window) => window.diagnostics && window.diagnostics.topTradePlanFailure)
      });
    }
  } finally {
    planConfig.takeProfit1R = baselineTargets.tp1;
    planConfig.takeProfit2R = baselineTargets.tp2;
  }
  const altResults = [];
  for (const altSymbol of ["ETHUSDT", "SOLUSDT"]) {
    const altMainResult = await engine.getKlinesBackward(altSymbol, mainTf, 1500, null, fetcher);
    assert.ok(altMainResult.candles.length >= 1200 && !altMainResult.hitPageLimit, altSymbol + " 1H geçmişi eksik.");
    const altMain = altMainResult.candles;
    const altEvalStart = altMain[warmupBars].openTime;
    const altEndTs = altMain[altMain.length - 1].closeTime;
    const altMtf = {};
    for (const tf of api.TF_LIST) {
      if (tf === mainTf) {
        altMtf[tf] = altMain;
      } else {
        const start = altEvalStart - (warmupBars + 50) * api.TF_MS[tf];
        const result = await engine.getKlinesForward(altSymbol, tf, start, altEndTs, fetcher);
        assert.ok(result.candles.length >= 520 && !result.hitPageLimit, altSymbol + " " + tf + " MTF geçmişi eksik.");
        altMtf[tf] = result.candles;
      }
    }
    const btcStart = altEvalStart - (warmupBars + 50) * api.TF_MS["4h"];
    const altBtcResult = await engine.getKlinesForward("BTCUSDT", "4h", btcStart, altEndTs, fetcher);
    assert.ok(altBtcResult.candles.length >= 520 && !altBtcResult.hitPageLimit, altSymbol + " için BTC 4H geçmişi eksik.");
    const altWindows = api.BacktestEngine.runWalkForward({
      symbol: altSymbol, tf: mainTf, rawCandles: altMain, mtfByTf: altMtf,
      btcCandles: altBtcResult.candles, initialCapital: 10000, isDemo: false
    });
    assert.ok(altWindows.length > 0, altSymbol + " için rolling OOS penceresi üretilemedi.");
    const badCoverage = altWindows.filter((window) => !window.reliable);
    assert.equal(badCoverage.length, 0, altSymbol + " rolling OOS veri kapsamı eksik: " + JSON.stringify(badCoverage.map((window) => window.warnings)));
    altResults.push({
      symbol: altSymbol,
      trades: altWindows.map((window) => window.oosTradeCount),
      netPnl: altWindows.map((window) => window.outOfSample.netPnl),
      profitFactor: altWindows.map((window) => window.outOfSample.profitFactor),
      expectancy: altWindows.map((window) => window.outOfSample.expectancy),
      maxDrawdownPct: altWindows.map((window) => window.outOfSample.maxDrawdownPct),
      blockers: altWindows.map((window) => window.diagnostics && window.diagnostics.topGate),
      strategyBlockers: altWindows.map((window) => window.diagnostics && window.diagnostics.topStrategyFailure),
      planBlockers: altWindows.map((window) => window.diagnostics && window.diagnostics.topTradePlanFailure)
    });
  }
  const baseline = scenarioResults[0];
  return {
    windows: baseline.trades,
    reliableWindows: baseline.reliableWindows,
    tradeCounts: baseline.trades,
    topBlockers: baseline.blockers,
    strategyResults: scenarioResults,
    altResults,
    fetchStats
  };
}

async function syncLiveDepth() {
  if (typeof WebSocket !== "function") throw new Error("Node.js WebSocket API mevcut değil");
  const endpoints = ["wss://stream.binance.com:443", "wss://stream.binance.com:9443", "wss://data-stream.binance.vision"];
  const failures = [];
  for (const endpoint of endpoints) {
    try {
      const result = await syncDepthAt(endpoint);
      return { ...result, endpoint };
    } catch (error) {
      failures.push(endpoint + " -> " + (error && error.message ? error.message : String(error)));
    }
  }
  throw new Error("Tüm Binance market-data WebSocket uçları başarısız: " + failures.join(" | "));
}

function syncDepthAt(endpoint) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(endpoint + "/stream?streams=btcusdt@depth@100ms");
    const manager = api.OrderBookSyncManager;
    let state = manager.createState("BTCUSDT");
    let events = 0, lastSnapshotEvent = 0, snapshotInFlight = false, settled = false;
    const deadline = setTimeout(() => finish(false, new Error(endpoint + " üzerinden depth 10 saniyede senkronize olamadı")), 10000);
    function finish(ok, value) {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      try { ws.close(); } catch (_) {}
      if (ok) resolve(value); else reject(value);
    }
    function checkSynced() {
      if (!state.synced) return;
      const metrics = manager.computeMetrics(state, 1000, Date.now());
      if (metrics.available && metrics.synced && metrics.strictLive) finish(true, { events, lastUpdateId: state.lastUpdateId, metrics });
    }
    async function refreshSnapshot() {
      if (snapshotInFlight || settled) return;
      snapshotInFlight = true;
      try {
        const snapshot = await getJson("/depth?symbol=BTCUSDT&limit=1000");
        state = manager.applySnapshot(state, { ...snapshot, symbol: "BTCUSDT" }, Date.now());
        lastSnapshotEvent = events;
        checkSynced();
      } catch (error) { finish(false, error); }
      finally { snapshotInFlight = false; }
    }
    ws.addEventListener("message", (message) => {
      if (settled) return;
      let payload;
      try { payload = JSON.parse(String(message.data)); } catch (_) { return; }
      const event = payload && payload.data ? payload.data : payload;
      if (!event || event.e !== "depthUpdate" || !Number.isFinite(event.U) || !Number.isFinite(event.u)) return;
      events++;
      if (state.synced || state.snapshotReady) state = manager.applyDepthUpdate(state, event, Date.now());
      else state = manager.bufferEvent(state, event);
      checkSynced();
      if (!state.synced && events - lastSnapshotEvent >= 3 && !snapshotInFlight) refreshSnapshot();
    });
    ws.addEventListener("error", () => finish(false, new Error("Binance WebSocket bağlantı hatası")));
    ws.addEventListener("close", (event) => {
      if (!settled) finish(false, new Error("Binance WebSocket kapandı: " + event.code + " " + event.reason));
    });
  });
}

main().catch((error) => { console.error("Binance public smoke test başarısız:", error && error.stack ? error.stack : error); process.exitCode = 1; });
