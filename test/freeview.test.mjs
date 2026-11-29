import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PUBLIC = path.join(ROOT, "public");

test("FreeView HTML has Spanish UI, viewport meta, FreeView branding, and subpath-safe relative assets", () => {
  const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0"/);
  assert.match(html, /<title>FreeView — Gráficos en tiempo real<\/title>/);
  assert.match(html, /property="og:title" content="FreeView"/);
  assert.doesNotMatch(html, /\bTODO\b|\bFIXME\b|lorem ipsum/);

  // Must NOT contain hardcoded root-relative static asset paths (breaks GitHub Pages /FreeView/ subpath)
  const rootRefs = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(rootRefs.length, 0, `Unexpected root-relative asset paths: ${rootRefs.join(", ")}`);

  // All local asset refs must be ./relative and exist in public/
  const relRefs = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(relRefs.length >= 6, `Expected >= 6 relative asset refs, got ${relRefs.length}`);
  for (const ref of relRefs) {
    const full = path.join(PUBLIC, ref.replace(/^\.\//, ""));
    assert.ok(fs.existsSync(full), `Missing asset: ${ref}`);
    assert.ok(fs.statSync(full).size > 100, `Empty asset: ${ref}`);
  }
});

test("GitHub Pages workflow and .nojekyll are configured cleanly", () => {
  assert.ok(fs.existsSync(path.join(PUBLIC, ".nojekyll")), "Missing public/.nojekyll");
  const wf = fs.readFileSync(path.join(ROOT, ".github/workflows/pages.yml"), "utf8");
  assert.match(wf, /actions\/configure-pages/);
  assert.match(wf, /actions\/upload-pages-artifact/);
  assert.match(wf, /actions\/deploy-pages/);
  assert.match(wf, /path:\s*"\.\/public"/);
});

test("All frontend JS files parse cleanly", () => {
  for (const rel of ["js/indicators.js", "js/drawings.js", "js/feeds.js", "js/chart-pane.js", "js/app.js"]) {
    new vm.Script(fs.readFileSync(path.join(PUBLIC, rel), "utf8"), { filename: rel });
  }
});

test("TabFeeds static/GitHub Pages mode detection, Coinbase/Binance parsing & candle aggregation", () => {
  const sandbox = {
    window: { location: { protocol: "https:", hostname: "davizz-dev13.github.io" } },
    localStorage: { getItem: () => "", setItem: () => {}, removeItem: () => {} },
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(path.join(PUBLIC, "js/feeds.js"), "utf8"), sandbox);
  const feeds = sandbox.window.TabFeeds;

  assert.equal(feeds.isLikelyStaticHost({ protocol: "https:", hostname: "davizz-dev13.github.io" }), true);
  assert.equal(feeds.isLikelyStaticHost({ protocol: "http:", hostname: "localhost" }), false);
  assert.equal(feeds.getModeSync(), "static");
  assert.equal(feeds.isCryptoCoinbaseSymbol("BTC-USD"), true);
  assert.equal(feeds.isCryptoCoinbaseSymbol("NVDA"), false);

  // Coinbase candles: [time, low, high, open, close, volume] descending -> sorted ascending + 4h aggregation
  const cbRows = [
    [1700010000, 98, 105, 100, 104, 12],
    [1700006400, 95, 102, 99, 100, 8],
    [1700002800, 90, 101, 92, 99, 10],
    [1699999200, 88, 95, 90, 92, 5],
  ];
  const parsed1h = feeds._internals.parseCoinbaseCandles(cbRows, "1h");
  assert.equal(parsed1h.length, 4);
  assert.ok(parsed1h[0].time < parsed1h[3].time);
  assert.equal(parsed1h[0].open, 90);
  assert.equal(parsed1h[3].close, 104);

  const parsed4h = feeds._internals.parseCoinbaseCandles(cbRows, "4h");
  assert.ok(parsed4h.length >= 1 && parsed4h.length <= 2);
  assert.equal(parsed4h[parsed4h.length - 1].close, 104);

  // Weekly & monthly aggregation from daily bars
  const daily = [
    { time: Date.UTC(2026, 0, 5) / 1000, open: 100, high: 110, low: 95, close: 105, volume: 10 },
    { time: Date.UTC(2026, 0, 7) / 1000, open: 105, high: 115, low: 102, close: 112, volume: 15 },
    { time: Date.UTC(2026, 1, 2) / 1000, open: 112, high: 120, low: 110, close: 118, volume: 20 },
  ];
  const weekly = feeds.aggregateCandles(daily, "1wk");
  assert.equal(weekly.length, 2);
  assert.equal(weekly[0].open, 100);
  assert.equal(weekly[0].high, 115);
  assert.equal(weekly[0].close, 112);
  assert.equal(weekly[0].volume, 25);

  const monthly = feeds.aggregateCandles(daily, "1mo");
  assert.equal(monthly.length, 2);
  assert.equal(monthly[1].close, 118);

  // Binance kline pair conversion + parsing
  assert.equal(feeds._internals.toBinancePair("BTC-USD"), "BTCUSDT");
  assert.equal(feeds._internals.toBinancePair("ETH-EUR"), "ETHEUR");
  const bn = feeds._internals.parseBinanceKlines(
    [[1700000000000, "100.5", "105.0", "99.0", "103.2", "55.5"]],
    "1h"
  );
  assert.equal(bn.length, 1);
  assert.equal(bn[0].time, 1700000000);
  assert.equal(bn[0].close, 103.2);
});

test("TabIndicators math & exact RSI/MACD bar-index alignment", () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(PUBLIC, "js/indicators.js"), "utf8"), sandbox);
  const ind = sandbox.window.TabIndicators;
  const candles = Array.from({ length: 60 }, (_, i) => ({
    time: 1700000000 + i * 3600,
    open: 100 + i * 0.5, high: 102 + i * 0.5, low: 99 + i * 0.5, close: 101 + i * 0.5, volume: 1000,
  }));

  assert.equal(ind.calcSMA(candles, 20).length, 41);
  assert.equal(ind.calcEMA(candles, 21).length, 40);
  const rsi = ind.calcRSI(candles, 14, 14);
  assert.equal(rsi.rsi.length, candles.length, "RSI array must align 1:1 with candles length");
  assert.ok(rsi.lastValue > 95);
  const macd = ind.calcMACD(candles, 12, 26, 9);
  assert.equal(macd.macd.length, candles.length, "MACD array must align 1:1 with candles length");
  assert.equal(macd.histogram.length, candles.length);
});

test("_worker.js returns live real data for /api/health, /api/candles, /api/quote, /api/search", async () => {
  const mod = await import(path.join(ROOT, "_worker.js"));
  const env = { ASSETS: { fetch: async () => new Response("ok", { status: 200 }) } };

  const h = await (await mod.default.fetch(new Request("http://local/api/health"), env)).json();
  assert.equal(h.ok, true);
  assert.equal(h.service, "freeview-worker");

  const c = await (await mod.default.fetch(new Request("http://local/api/candles?symbol=NVDA&interval=1d&range=3mo"), env)).json();
  assert.equal(c.ok, true);
  assert.ok(c.candles.length >= 20);
  assert.ok(typeof c.fiftyTwoWeekHigh === "number" && c.fiftyTwoWeekHigh > 0);

  const q = await (await mod.default.fetch(new Request("http://local/api/quote?symbols=NVDA,HYG,BTC-USD"), env)).json();
  assert.equal(q.ok, true);
  assert.ok(q.quotes.NVDA?.price > 0);
  assert.ok(q.quotes["BTC-USD"]?.price > 0);

  const s = await (await mod.default.fetch(new Request("http://local/api/search?q=nvidia"), env)).json();
  assert.equal(s.ok, true);
  assert.ok(s.results.some((x) => x.symbol === "NVDA"));
});
