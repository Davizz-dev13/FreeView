import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PUBLIC = path.join(ROOT, "public");

test("FreeView HTML has Spanish UI, viewport meta, FreeView branding, and valid local assets", () => {
  const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0"/);
  assert.match(html, /<title>FreeView — Gráficos en tiempo real<\/title>/);
  assert.match(html, /property="og:title" content="FreeView"/);
  assert.doesNotMatch(html, /\bTODO\b|\bFIXME\b|lorem ipsum/);

  const refs = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 6);
  for (const ref of refs) {
    const full = path.join(PUBLIC, ref.replace(/^\//, ""));
    assert.ok(fs.existsSync(full), `Missing asset: ${ref}`);
    assert.ok(fs.statSync(full).size > 100, `Empty asset: ${ref}`);
  }
});

test("All frontend JS files parse cleanly", () => {
  for (const rel of ["js/indicators.js", "js/drawings.js", "js/feeds.js", "js/chart-pane.js", "js/app.js"]) {
    new vm.Script(fs.readFileSync(path.join(PUBLIC, rel), "utf8"), { filename: rel });
  }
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
