// FreeView — Live Market Data Feed Engine
// Supports:
// 1) Local / Cloudflare Worker backend (/api/candles, /api/quote, /api/search) or custom Worker URL
// 2) Static / GitHub Pages mode (zero backend required):
//    - Crypto (*-USD, *-EUR, *-USDC, *-USDT): 100% direct Coinbase Exchange REST + WebSocket (Binance Vision fallback)
//    - Equities, ETFs, Indices, Bonds, FX & Search: Yahoo Finance v8 via public CORS relay pool with concurrency limit & TTL cache
// 3) Optional Finnhub WebSocket & REST quote boost (user's own free key in localStorage)

window.TabFeeds = (() => {
  const FINNHUB_KEY_STORAGE = "tabcharts_finnhub_key";
  const CUSTOM_BACKEND_STORAGE = "freeview_backend_url";

  const YF_HOSTS = [
    "https://query1.finance.yahoo.com",
    "https://query2.finance.yahoo.com",
  ];

  const PUBLIC_RELAYS = [
    {
      name: "cors.lol",
      build: (u) => `https://api.cors.lol/?url=${encodeURIComponent(u)}`,
      timeoutMs: 14000,
    },
    {
      name: "allorigins",
      build: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
      timeoutMs: 10000,
    },
    {
      name: "codetabs",
      build: (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
      timeoutMs: 9000,
    },
  ];

  const INTERVAL_MAP = {
    "1m":  { yf: "1m",  defaultRange: "5d",  aggSec: 0,     cbGran: 60,    bn: "1m" },
    "2m":  { yf: "2m",  defaultRange: "5d",  aggSec: 120,   cbGran: 60,    bn: "1m" },
    "5m":  { yf: "5m",  defaultRange: "1mo", aggSec: 0,     cbGran: 300,   bn: "5m" },
    "15m": { yf: "15m", defaultRange: "1mo", aggSec: 0,     cbGran: 900,   bn: "15m" },
    "30m": { yf: "30m", defaultRange: "1mo", aggSec: 1800,  cbGran: 900,   bn: "30m" },
    "1h":  { yf: "60m", defaultRange: "3mo", aggSec: 0,     cbGran: 3600,  bn: "1h" },
    "4h":  { yf: "60m", defaultRange: "6mo", aggSec: 14400, cbGran: 3600,  bn: "4h" },
    "1d":  { yf: "1d",  defaultRange: "2y",  aggSec: 0,     cbGran: 86400, bn: "1d" },
    "1wk": { yf: "1wk", defaultRange: "5y",  aggSec: 0,     cbGran: 86400, bn: "1w",  aggMode: "week" },
    "1mo": { yf: "1mo", defaultRange: "10y", aggSec: 0,     cbGran: 86400, bn: "1M",  aggMode: "month" },
  };

  // Seconds of history requested per backfill step when the user scrolls left,
  // bounded by each provider's limits (Yahoo intraday depth, Coinbase 300 bars/call).
  const BACKFILL_WINDOW_SEC = {
    "1m":  4 * 86400,
    "2m":  4 * 86400,
    "5m":  12 * 86400,
    "15m": 12 * 86400,
    "30m": 12 * 86400,
    "1h":  45 * 86400,
    "4h":  90 * 86400,
    "1d":  2 * 365 * 86400,
    "1wk": 5 * 365 * 86400,
    "1mo": 10 * 365 * 86400,
  };

  const LOCAL_CATALOG = [
    { symbol: "NVDA",     name: "NVIDIA Corporation",      exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "GOOGL",    name: "Alphabet Inc.",           exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "AAPL",     name: "Apple Inc.",              exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "MSFT",     name: "Microsoft Corporation",   exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "AMZN",     name: "Amazon.com, Inc.",        exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "META",     name: "Meta Platforms, Inc.",    exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "TSLA",     name: "Tesla, Inc.",             exchange: "NASDAQ", type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "HYG",      name: "iShares iBoxx $ HY Bond", exchange: "NYSE",   type: "ETF",            typeDisp: "ETF" },
    { symbol: "SPY",      name: "SPDR S&P 500 ETF Trust",  exchange: "NYSE",   type: "ETF",            typeDisp: "ETF" },
    { symbol: "QQQ",      name: "Invesco QQQ Trust",       exchange: "NASDAQ", type: "ETF",            typeDisp: "ETF" },
    { symbol: "^IBEX",    name: "IBEX 35",                 exchange: "MCE",    type: "INDEX",          typeDisp: "Index" },
    { symbol: "SAN.MC",   name: "Banco Santander, S.A.",   exchange: "MCE",    type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "BBVA.MC",  name: "Banco Bilbao Vizcaya",    exchange: "MCE",    type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "ITX.MC",   name: "Inditex, S.A.",           exchange: "MCE",    type: "EQUITY",         typeDisp: "Equity" },
    { symbol: "BTC-USD",  name: "Bitcoin USD",             exchange: "Coinbase", type: "CRYPTOCURRENCY", typeDisp: "Cryptocurrency" },
    { symbol: "ETH-USD",  name: "Ethereum USD",            exchange: "Coinbase", type: "CRYPTOCURRENCY", typeDisp: "Cryptocurrency" },
    { symbol: "SOL-USD",  name: "Solana USD",              exchange: "Coinbase", type: "CRYPTOCURRENCY", typeDisp: "Cryptocurrency" },
    { symbol: "XRP-USD",  name: "XRP USD",                 exchange: "Coinbase", type: "CRYPTOCURRENCY", typeDisp: "Cryptocurrency" },
    { symbol: "DOGE-USD", name: "Dogecoin USD",            exchange: "Coinbase", type: "CRYPTOCURRENCY", typeDisp: "Cryptocurrency" },
    { symbol: "EURUSD=X", name: "EUR / USD",               exchange: "FX",     type: "CURRENCY",       typeDisp: "Currency" },
    { symbol: "^TNX",     name: "CBOE Interest Rate 10Y",  exchange: "NYB",    type: "INDEX",          typeDisp: "Index" },
    { symbol: "GC=F",     name: "Gold Futures",            exchange: "COMEX",  type: "FUTURE",         typeDisp: "Future" },
  ];

  // Runtime state
  let detectedMode = null; // "server" | "custom" | "static"
  let modeProbePromise = null;
  let customBackendUrl = "";
  try {
    customBackendUrl = (localStorage.getItem(CUSTOM_BACKEND_STORAGE) || "").trim();
  } catch (_) {}

  const relayCooldowns = new Map(); // relayName -> epochMs
  const inflightMap = new Map();    // key -> Promise
  const candleCache = new Map();    // key -> { ts, data }
  const quoteCache = new Map();     // sym -> { ts, quote }
  const searchCache = new Map();    // q -> { ts, results }

  // Concurrency queue for public CORS relay (max 3 concurrent)
  const MAX_RELAY_CONCURRENCY = 3;
  let activeRelayCount = 0;
  const relayQueue = [];

  function runWithRelaySlot(taskFn) {
    return new Promise((resolve, reject) => {
      const exec = () => {
        activeRelayCount++;
        Promise.resolve()
          .then(taskFn)
          .then(resolve, reject)
          .finally(() => {
            activeRelayCount--;
            const next = relayQueue.shift();
            if (next) next();
          });
      };
      if (activeRelayCount < MAX_RELAY_CONCURRENCY) exec();
      else relayQueue.push(exec);
    });
  }

  function isCryptoCoinbaseSymbol(sym) {
    if (!sym) return false;
    const s = sym.toUpperCase();
    return /^[A-Z0-9]{2,10}-(USD|EUR|GBP|USDC|USDT)$/.test(s);
  }

  function isUsEquityFinnhubSymbol(sym) {
    if (!sym) return false;
    const s = sym.toUpperCase();
    return /^[A-Z]{1,5}(\.[AB])?$/.test(s);
  }

  function isCustomRelayTemplate(url) {
    if (!url) return false;
    return url.includes("{url}") || /[?&](url|quest)=$/i.test(url);
  }

  function isLikelyStaticHost(loc = (typeof window !== "undefined" ? window.location : null)) {
    if (!loc) return true;
    if (loc.protocol === "file:") return true;
    const host = (loc.hostname || "").toLowerCase();
    return (
      host.endsWith(".github.io") ||
      host.endsWith(".gitlab.io") ||
      host.endsWith(".surge.sh")
    );
  }

  function getCustomBackendUrl() {
    return customBackendUrl;
  }

  function saveCustomBackendUrl(url) {
    customBackendUrl = (url || "").trim().replace(/\/+$/, "");
    try {
      if (customBackendUrl) localStorage.setItem(CUSTOM_BACKEND_STORAGE, customBackendUrl);
      else localStorage.removeItem(CUSTOM_BACKEND_STORAGE);
    } catch (_) {}
    detectedMode = null;
    modeProbePromise = null;
    clearCaches();
  }

  function clearCaches() {
    candleCache.clear();
    quoteCache.clear();
    searchCache.clear();
    relayCooldowns.clear();
  }

  function getModeSync() {
    if (customBackendUrl && !isCustomRelayTemplate(customBackendUrl)) return "custom";
    if (detectedMode) return detectedMode;
    return isLikelyStaticHost() ? "static" : "server";
  }

  async function detectBackendMode() {
    if (customBackendUrl && !isCustomRelayTemplate(customBackendUrl)) {
      detectedMode = "custom";
      return "custom";
    }
    if (detectedMode) return detectedMode;
    if (isLikelyStaticHost()) {
      detectedMode = "static";
      return "static";
    }
    if (modeProbePromise) return modeProbePromise;
    modeProbePromise = (async () => {
      try {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
        const res = await fetch("./api/health", { cache: "no-store", signal: ctrl?.signal });
        if (timer) clearTimeout(timer);
        if (res.ok) {
          const j = await res.json().catch(() => null);
          if (j && j.ok) {
            detectedMode = "server";
            return "server";
          }
        }
      } catch (_) {}
      detectedMode = "static";
      return "static";
    })();
    return modeProbePromise;
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 10000, opts = {}) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, { cache: "no-store", ...opts, signal: ctrl?.signal });
      const text = await res.text();
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}: ${text.slice(0, 80)}`);
        err.status = res.status;
        throw err;
      }
      try {
        return JSON.parse(text);
      } catch (_) {
        const err = new Error("Respuesta no JSON del proveedor");
        err.status = 502;
        throw err;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // ---- Aggregation helpers ----
  function aggregateCandlesBySec(candles, bucketSec) {
    if (!bucketSec || bucketSec <= 0 || !candles || candles.length === 0) return candles || [];
    const map = new Map();
    for (const c of candles) {
      const bucket = Math.floor(c.time / bucketSec) * bucketSec;
      const prev = map.get(bucket);
      if (!prev) {
        map.set(bucket, {
          time: bucket,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume || 0,
        });
      } else {
        if (c.high > prev.high) prev.high = c.high;
        if (c.low < prev.low) prev.low = c.low;
        prev.close = c.close;
        prev.volume += c.volume || 0;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
  }

  function aggregateCandlesByCalendar(candles, mode) {
    if (!candles || candles.length === 0) return [];
    const map = new Map();
    for (const c of candles) {
      const d = new Date(c.time * 1000);
      let bucket;
      if (mode === "week") {
        // UTC Monday 00:00:00
        const day = d.getUTCDay(); // 0=Sun..6=Sat
        const diff = (day + 6) % 7;
        const mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff);
        bucket = Math.floor(mon / 1000);
      } else if (mode === "month") {
        const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
        bucket = Math.floor(first / 1000);
      } else {
        bucket = c.time;
      }
      const prev = map.get(bucket);
      if (!prev) {
        map.set(bucket, {
          time: bucket,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume || 0,
        });
      } else {
        if (c.high > prev.high) prev.high = c.high;
        if (c.low < prev.low) prev.low = c.low;
        prev.close = c.close;
        prev.volume += c.volume || 0;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
  }

  function aggregateCandles(candles, intervalReq) {
    const cfg = INTERVAL_MAP[intervalReq];
    if (!cfg) return candles;
    if (cfg.aggMode) return aggregateCandlesByCalendar(candles, cfg.aggMode);
    if (cfg.aggSec && cfg.aggSec > 0) return aggregateCandlesBySec(candles, cfg.aggSec);
    return candles;
  }

  // ---- Yahoo JSON parsers (matching _worker.js schema 1:1) ----
  function deriveMarketState(meta) {
    if (!meta) return "UNKNOWN";
    if (meta.marketState) return meta.marketState;
    const inst = (meta.instrumentType || "").toUpperCase();
    if (inst === "CRYPTOCURRENCY") return "REGULAR";
    const nowSec = Math.floor(Date.now() / 1000);
    const tp = meta.currentTradingPeriod;
    if (tp) {
      if (tp.regular && nowSec >= tp.regular.start && nowSec < tp.regular.end) return "REGULAR";
      if (tp.pre && nowSec >= tp.pre.start && nowSec < tp.pre.end) return "PRE";
      if (tp.post && nowSec >= tp.post.start && nowSec < tp.post.end) return "POST";
      return "CLOSED";
    }
    return "UNKNOWN";
  }

  function parseYahooChart(raw, symbolRaw, intervalReq, rangeReq, sourceLabel = "yahoo_relay") {
    if (raw?.chart?.error) {
      throw new Error(raw.chart.error.description || raw.chart.error.code || "Error de Yahoo Finance");
    }
    const result = raw?.chart?.result?.[0];
    if (!result) throw new Error("Sin datos para el símbolo solicitado");

    const meta = result.meta || {};
    // Un relay puede devolver contenido cacheado de otra URL: rechaza si el simbolo no coincide
    if (meta.symbol && String(meta.symbol).toUpperCase() !== String(symbolRaw).toUpperCase()) {
      throw new Error(`Datos no corresponden al simbolo solicitado (${symbolRaw})`);
    }
    const timestamps = result.timestamp || [];
    const quote = result.indicators?.quote?.[0] || {};
    const opens = quote.open || [];
    const highs = quote.high || [];
    const lows = quote.low || [];
    const closes = quote.close || [];
    const volumes = quote.volume || [];

    const byTime = new Map();
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      const o = opens[i];
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
      if (
        typeof t !== "number" ||
        typeof o !== "number" || !Number.isFinite(o) ||
        typeof h !== "number" || !Number.isFinite(h) ||
        typeof l !== "number" || !Number.isFinite(l) ||
        typeof c !== "number" || !Number.isFinite(c)
      ) {
        continue;
      }
      const v = typeof volumes[i] === "number" && Number.isFinite(volumes[i]) ? volumes[i] : 0;
      byTime.set(t, {
        time: Math.floor(t),
        open: o,
        high: Math.max(o, h, l, c),
        low: Math.min(o, h, l, c),
        close: c,
        volume: v,
      });
    }

    let candles = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    if (intervalReq === "4h") {
      candles = aggregateCandlesBySec(candles, 14400);
    }

    const lastCandle = candles.length > 0 ? candles[candles.length - 1] : null;
    const price = typeof meta.regularMarketPrice === "number"
      ? meta.regularMarketPrice
      : (lastCandle ? lastCandle.close : null);

    let prevClose = typeof meta.previousClose === "number" && meta.previousClose > 0
      ? meta.previousClose
      : null;
    if (prevClose === null && ["1d", "1wk", "1mo"].includes(intervalReq) && candles.length >= 2) {
      prevClose = candles[candles.length - 2].close;
    }
    if (prevClose === null && typeof meta.chartPreviousClose === "number" && meta.chartPreviousClose > 0) {
      prevClose = meta.chartPreviousClose;
    }

    const change = price !== null && prevClose !== null ? price - prevClose : null;
    const changePct = change !== null && prevClose ? (change / prevClose) * 100 : null;

    return {
      ok: true,
      symbol: meta.symbol || symbolRaw,
      name: meta.shortName || meta.longName || meta.symbol || symbolRaw,
      exchange: meta.fullExchangeName || meta.exchangeName || "",
      currency: meta.currency || "USD",
      instrumentType: meta.instrumentType || "EQUITY",
      timezone: meta.exchangeTimezoneName || "UTC",
      marketState: deriveMarketState(meta),
      price,
      previousClose: prevClose,
      change,
      changePct,
      dayHigh: meta.regularMarketDayHigh ?? null,
      dayLow: meta.regularMarketDayLow ?? null,
      dayVolume: meta.regularMarketVolume ?? null,
      fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
      fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
      regularMarketTime: meta.regularMarketTime ?? null,
      lastBarTime: lastCandle ? lastCandle.time : null,
      interval: intervalReq,
      range: rangeReq,
      source: sourceLabel,
      fetchedAt: Math.floor(Date.now() / 1000),
      candles,
    };
  }

  function parseYahooSpark(sparkRaw, symbols) {
    const quotes = {};
    for (const sym of symbols) {
      const entry = sparkRaw?.[sym];
      if (!entry) continue;
      const closes = (entry.close || []).filter((v) => typeof v === "number" && Number.isFinite(v));
      const tsList = (entry.timestamp || []).filter((v) => typeof v === "number" && Number.isFinite(v));
      const price = closes.length > 0 ? closes[closes.length - 1] : null;
      const prevClose = closes.length >= 2
        ? closes[closes.length - 2]
        : (typeof entry.chartPreviousClose === "number" ? entry.chartPreviousClose : null);
      const change = price !== null && prevClose !== null ? price - prevClose : null;
      const changePct = change !== null && prevClose ? (change / prevClose) * 100 : null;
      if (price !== null) {
        quotes[sym] = {
          symbol: sym,
          price,
          previousClose: prevClose,
          change,
          changePct,
          lastTime: tsList.length > 0 ? tsList[tsList.length - 1] : null,
          source: "yahoo_relay",
        };
      }
    }
    return quotes;
  }

  // ---- Crypto direct REST (Coinbase Exchange + Binance Vision fallback, CORS ACAO: *) ----
  function toBinancePair(sym) {
    const parts = sym.toUpperCase().split("-");
    if (parts.length !== 2) return null;
    const base = parts[0];
    const quote = parts[1] === "USD" ? "USDT" : parts[1];
    return `${base}${quote}`;
  }

  function parseCoinbaseCandles(rows, intervalReq) {
    if (!Array.isArray(rows)) return [];
    const byTime = new Map();
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 6) continue;
      // Coinbase: [time, low, high, open, close, volume]
      const t = Number(r[0]);
      const low = Number(r[1]);
      const high = Number(r[2]);
      const open = Number(r[3]);
      const close = Number(r[4]);
      const volume = Number(r[5]) || 0;
      if (!Number.isFinite(t) || !Number.isFinite(open) || !Number.isFinite(close)) continue;
      byTime.set(t, {
        time: Math.floor(t),
        open,
        high: Math.max(open, high, low, close),
        low: Math.min(open, high, low, close),
        close,
        volume,
      });
    }
    const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    return aggregateCandles(sorted, intervalReq);
  }

  function parseBinanceKlines(rows, intervalReq) {
    if (!Array.isArray(rows)) return [];
    const byTime = new Map();
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 6) continue;
      const t = Math.floor(Number(r[0]) / 1000);
      const open = parseFloat(r[1]);
      const high = parseFloat(r[2]);
      const low = parseFloat(r[3]);
      const close = parseFloat(r[4]);
      const volume = parseFloat(r[5]) || 0;
      if (!Number.isFinite(t) || !Number.isFinite(open) || !Number.isFinite(close)) continue;
      byTime.set(t, {
        time: t,
        open,
        high: Math.max(open, high, low, close),
        low: Math.min(open, high, low, close),
        close,
        volume,
      });
    }
    const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    if (intervalReq === "2m") return aggregateCandlesBySec(sorted, 120);
    return sorted;
  }

  async function fetchCryptoCandlesDirect(symbolRaw, intervalReq = "1d", rangeReq = "") {
    const sym = symbolRaw.toUpperCase();
    const cfg = INTERVAL_MAP[intervalReq] || INTERVAL_MAP["1d"];
    const baseName = sym.split("-")[0];
    const quoteCcy = sym.split("-")[1] || "USD";

    // For 1wk / 1mo, Binance Vision gives up to 500 native weekly/monthly bars; try Coinbase first for standard ranges
    const preferBinanceForLong = intervalReq === "1wk" || intervalReq === "1mo";

    async function tryCoinbase() {
      const candlesUrl = `https://api.exchange.coinbase.com/products/${encodeURIComponent(sym)}/candles?granularity=${cfg.cbGran}`;
      const statsUrl = `https://api.exchange.coinbase.com/products/${encodeURIComponent(sym)}/stats`;
      const [rawCandles, stats] = await Promise.all([
        fetchJsonWithTimeout(candlesUrl, 9000),
        fetchJsonWithTimeout(statsUrl, 7000).catch(() => null),
      ]);
      const candles = parseCoinbaseCandles(rawCandles, intervalReq);
      if (!candles.length) throw new Error("Coinbase devolvió velas vacías");
      const last = candles[candles.length - 1];
      const statsLast = stats?.last ? parseFloat(stats.last) : null;
      const statsOpen = stats?.open ? parseFloat(stats.open) : null;
      const price = Number.isFinite(statsLast) ? statsLast : last.close;
      const prevClose = Number.isFinite(statsOpen)
        ? statsOpen
        : (candles.length >= 2 ? candles[candles.length - 2].close : last.open);
      const change = price !== null && prevClose !== null ? price - prevClose : null;
      const changePct = change !== null && prevClose ? (change / prevClose) * 100 : null;
      let hiAll = -Infinity;
      let loAll = Infinity;
      for (const c of candles) {
        if (c.high > hiAll) hiAll = c.high;
        if (c.low < loAll) loAll = c.low;
      }
      return {
        ok: true,
        symbol: sym,
        name: `${baseName} / ${quoteCcy}`,
        exchange: "Coinbase Exchange",
        currency: quoteCcy,
        instrumentType: "CRYPTOCURRENCY",
        timezone: "UTC",
        marketState: "REGULAR",
        price,
        previousClose: prevClose,
        change,
        changePct,
        dayHigh: stats?.high ? parseFloat(stats.high) : last.high,
        dayLow: stats?.low ? parseFloat(stats.low) : last.low,
        dayVolume: stats?.volume ? parseFloat(stats.volume) : last.volume,
        fiftyTwoWeekHigh: Number.isFinite(hiAll) ? hiAll : null,
        fiftyTwoWeekLow: Number.isFinite(loAll) ? loAll : null,
        regularMarketTime: Math.floor(Date.now() / 1000),
        lastBarTime: last.time,
        interval: intervalReq,
        range: rangeReq || cfg.defaultRange,
        source: "coinbase_direct",
        fetchedAt: Math.floor(Date.now() / 1000),
        candles,
      };
    }

    async function tryBinance() {
      const pair = toBinancePair(sym);
      if (!pair) throw new Error("Par cripto no compatible con Binance");
      const klinesUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(cfg.bn)}&limit=500`;
      const tickerUrl = `https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`;
      const [rawKlines, ticker] = await Promise.all([
        fetchJsonWithTimeout(klinesUrl, 9000),
        fetchJsonWithTimeout(tickerUrl, 7000).catch(() => null),
      ]);
      const candles = parseBinanceKlines(rawKlines, intervalReq);
      if (!candles.length) throw new Error("Binance devolvió velas vacías");
      const last = candles[candles.length - 1];
      const tPrice = ticker?.lastPrice ? parseFloat(ticker.lastPrice) : null;
      const tOpen = ticker?.openPrice ? parseFloat(ticker.openPrice) : null;
      const price = Number.isFinite(tPrice) ? tPrice : last.close;
      const prevClose = Number.isFinite(tOpen)
        ? tOpen
        : (candles.length >= 2 ? candles[candles.length - 2].close : last.open);
      const change = price !== null && prevClose !== null ? price - prevClose : null;
      const changePct = ticker?.priceChangePercent
        ? parseFloat(ticker.priceChangePercent)
        : (change !== null && prevClose ? (change / prevClose) * 100 : null);
      let hiAll = -Infinity;
      let loAll = Infinity;
      for (const c of candles) {
        if (c.high > hiAll) hiAll = c.high;
        if (c.low < loAll) loAll = c.low;
      }
      return {
        ok: true,
        symbol: sym,
        name: `${baseName} / ${quoteCcy}`,
        exchange: "Binance Vision",
        currency: quoteCcy,
        instrumentType: "CRYPTOCURRENCY",
        timezone: "UTC",
        marketState: "REGULAR",
        price,
        previousClose: prevClose,
        change,
        changePct,
        dayHigh: ticker?.highPrice ? parseFloat(ticker.highPrice) : last.high,
        dayLow: ticker?.lowPrice ? parseFloat(ticker.lowPrice) : last.low,
        dayVolume: ticker?.volume ? parseFloat(ticker.volume) : last.volume,
        fiftyTwoWeekHigh: Number.isFinite(hiAll) ? hiAll : null,
        fiftyTwoWeekLow: Number.isFinite(loAll) ? loAll : null,
        regularMarketTime: Math.floor(Date.now() / 1000),
        lastBarTime: last.time,
        interval: intervalReq,
        range: rangeReq || cfg.defaultRange,
        source: "binance_direct",
        fetchedAt: Math.floor(Date.now() / 1000),
        candles,
      };
    }

    const order = preferBinanceForLong ? [tryBinance, tryCoinbase] : [tryCoinbase, tryBinance];
    let lastErr = null;
    for (const fn of order) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`No se pudieron cargar velas cripto para ${sym}`);
  }

  async function fetchCryptoQuotesDirect(cryptoSymbols) {
    const quotes = {};
    const nowSec = Math.floor(Date.now() / 1000);
    await Promise.all(
      cryptoSymbols.map(async (sym) => {
        try {
          const stats = await fetchJsonWithTimeout(
            `https://api.exchange.coinbase.com/products/${encodeURIComponent(sym)}/stats`,
            7000
          );
          const price = parseFloat(stats.last);
          const open = parseFloat(stats.open);
          if (Number.isFinite(price)) {
            const change = Number.isFinite(open) ? price - open : null;
            const changePct = change !== null && open ? (change / open) * 100 : null;
            quotes[sym] = {
              symbol: sym,
              price,
              previousClose: Number.isFinite(open) ? open : null,
              change,
              changePct,
              lastTime: nowSec,
              source: "coinbase_direct",
            };
            return;
          }
        } catch (_) {}

        // Fallback to Binance Vision 24hr ticker
        try {
          const pair = toBinancePair(sym);
          if (!pair) return;
          const t = await fetchJsonWithTimeout(
            `https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`,
            7000
          );
          const price = parseFloat(t.lastPrice);
          const open = parseFloat(t.openPrice);
          if (Number.isFinite(price)) {
            quotes[sym] = {
              symbol: sym,
              price,
              previousClose: Number.isFinite(open) ? open : null,
              change: Number.isFinite(open) ? price - open : null,
              changePct: t.priceChangePercent ? parseFloat(t.priceChangePercent) : null,
              lastTime: nowSec,
              source: "binance_direct",
            };
          }
        } catch (_) {}
      })
    );
    return quotes;
  }

  // ---- Yahoo Finance via Public CORS Relay pool (Static / GitHub Pages mode) ----
  function getRelayList() {
    const relays = [];
    if (customBackendUrl && isCustomRelayTemplate(customBackendUrl)) {
      relays.push({
        name: "custom_relay",
        build: (u) =>
          customBackendUrl.includes("{url}")
            ? customBackendUrl.replace("{url}", encodeURIComponent(u))
            : `${customBackendUrl}${encodeURIComponent(u)}`,
        timeoutMs: 10000,
      });
    }
    return relays.concat(PUBLIC_RELAYS);
  }

  let relayRotation = 0;

  // Healthy relays first (cooldown-aware), rotating the starting one so a
  // rate-limited primary does not sink every request.
  function orderedRelays() {
    const now = Date.now();
    const list = getRelayList().slice();
    const healthy = list.filter((r) => (relayCooldowns.get(r.name) || 0) <= now);
    const cooling = list.filter((r) => (relayCooldowns.get(r.name) || 0) > now);
    const pool = healthy.length > 0 ? healthy : list;
    const start = pool.length > 0 ? relayRotation++ % pool.length : 0;
    const rotated = pool.slice(start).concat(pool.slice(0, start));
    return healthy.length > 0 ? rotated.concat(cooling) : rotated;
  }

  async function fetchYahooViaRelay(pathAndQuery) {
    const dedupeKey = `relay:${pathAndQuery}`;
    if (inflightMap.has(dedupeKey)) return inflightMap.get(dedupeKey);

    const promise = runWithRelaySlot(async () => {
      const relays = orderedRelays();
      const primary = relays[0];
      const secondaries = relays.slice(1);
      let lastErr = null;

      // 1) Try primary relay first (fast path ~300ms)
      try {
        const data = await fetchJsonWithTimeout(primary.build(`${YF_HOSTS[0]}${pathAndQuery}`), primary.timeoutMs);
        relayCooldowns.delete(primary.name);
        return data;
      } catch (err) {
        lastErr = err;
        relayCooldowns.set(primary.name, Date.now() + 12000);
      }

      // 2) Race secondary public relays in parallel (max ~5.5s total instead of sequential 22s!)
      if (secondaries.length > 0) {
        try {
          const raceTasks = secondaries.map((relay, idx) =>
            fetchJsonWithTimeout(relay.build(`${YF_HOSTS[(idx + 1) % YF_HOSTS.length]}${pathAndQuery}`), relay.timeoutMs)
          );
          return await Promise.any(raceTasks);
        } catch (aggErr) {
          lastErr = aggErr?.errors?.[0] || lastErr;
        }
      }

      // 3) Short backoff retry on primary relay (cors.lol rolling bucket refills after a few seconds)
      for (const waitMs of [2000, 4000, 6000]) {
        await new Promise((r) => setTimeout(r, waitMs));
        try {
          const data = await fetchJsonWithTimeout(primary.build(`${YF_HOSTS[1]}${pathAndQuery}`), primary.timeoutMs);
          relayCooldowns.delete(primary.name);
          return data;
        } catch (err) {
          lastErr = err;
        }
      }

      throw lastErr || new Error("Puente CORS temporalmente ocupado; reintenta en unos segundos");
    }).finally(() => {
      inflightMap.delete(dedupeKey);
    });

    inflightMap.set(dedupeKey, promise);
    return promise;
  }

  async function fetchFinnhubRestQuote(sym, apiKey) {
    if (!apiKey || !isUsEquityFinnhubSymbol(sym)) return null;
    try {
      const d = await fetchJsonWithTimeout(
        `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(apiKey)}`,
        6000
      );
      if (typeof d?.c === "number" && d.c > 0) {
        return {
          symbol: sym,
          price: d.c,
          previousClose: typeof d.pc === "number" ? d.pc : null,
          change: typeof d.d === "number" ? d.d : null,
          changePct: typeof d.dp === "number" ? d.dp : null,
          lastTime: typeof d.t === "number" ? d.t : Math.floor(Date.now() / 1000),
          source: "finnhub_rest",
        };
      }
    } catch (_) {}
    return null;
  }

  // ---- Unified public API ----
  function getApiBase(mode) {
    if (mode === "custom") return customBackendUrl;
    return ".";
  }

  async function fetchCandles(symbol, interval = "1d", range = "", opts = {}) {
    const sym = (symbol || "NVDA").trim().toUpperCase();
    const mode = await detectBackendMode();

    if (mode === "server" || mode === "custom") {
      const params = new URLSearchParams({ symbol: sym, interval });
      if (range) params.set("range", range);
      const base = getApiBase(mode);
      const res = await fetch(`${base}/api/candles?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Error HTTP ${res.status}`);
      }
      return data;
    }

    // Static / GitHub Pages mode
    const cfg = INTERVAL_MAP[interval] || INTERVAL_MAP["1d"];
    const rangeReq = range || cfg.defaultRange;
    const cacheKey = `${sym}|${interval}|${rangeReq}`;
    const cached = candleCache.get(cacheKey);
    const cacheTtl = isCryptoCoinbaseSymbol(sym) ? 10000 : 20000;
    if (cached && !opts.force && Date.now() - cached.ts < cacheTtl) {
      return cached.data;
    }

    try {
      let data;
      if (isCryptoCoinbaseSymbol(sym)) {
        data = await fetchCryptoCandlesDirect(sym, interval, rangeReq);
      } else {
        const yfPath = `/v8/finance/chart/${encodeURIComponent(sym)}?interval=${encodeURIComponent(cfg.yf)}&range=${encodeURIComponent(rangeReq)}&includePrePost=true`;
        const raw = await fetchYahooViaRelay(yfPath);
        data = parseYahooChart(raw, sym, interval, rangeReq, "yahoo_relay");
      }
      candleCache.set(cacheKey, { ts: Date.now(), data });
      return data;
    } catch (err) {
      // If we have a recent cached response and this was a background poll, keep it gracefully
      if (cached && opts.silent) return cached.data;
      throw err;
    }
  }

  // Older-history backfill: candles strictly before `beforeTime` (epoch seconds).
  async function fetchOlderCryptoCandles(sym, cfg, intervalReq, before) {
    // Coinbase: up to 300 bars per call with explicit start/end
    const gran = cfg.cbGran || 86400;
    const end = before - 1;
    const start = Math.max(0, end - gran * 300);
    const cbUrl = `https://api.exchange.coinbase.com/products/${encodeURIComponent(sym)}/candles?granularity=${gran}&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`;
    try {
      const rows = await fetchJsonWithTimeout(cbUrl, 9000);
      const candles = parseCoinbaseCandles(rows, intervalReq).filter((c) => c.time < before);
      if (candles.length) return candles;
    } catch (_) {}
    // Binance Vision fallback: up to 1000 bars ending at beforeTime
    const pair = toBinancePair(sym);
    if (!pair) return [];
    try {
      const bnUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(cfg.bn)}&limit=1000&endTime=${before * 1000 - 1}`;
      const rows = await fetchJsonWithTimeout(bnUrl, 9000);
      return parseBinanceKlines(rows, intervalReq).filter((c) => c.time < before);
    } catch (_) {
      return [];
    }
  }

  async function fetchOlderCandles(symbol, interval = "1d", beforeTime = 0) {
    const sym = (symbol || "").trim().toUpperCase();
    const cfg = INTERVAL_MAP[interval] || INTERVAL_MAP["1d"];
    const before = Math.floor(Number(beforeTime));
    if (!sym || !Number.isFinite(before) || before <= 0) return [];

    const mode = await detectBackendMode();
    if (mode === "server" || mode === "custom") {
      try {
        const params = new URLSearchParams({ symbol: sym, interval, before: String(before) });
        const base = getApiBase(mode);
        const res = await fetch(`${base}/api/candles?${params.toString()}`, { cache: "no-store" });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) return [];
        return (data.candles || []).filter((c) => c.time < before);
      } catch (_) {
        return [];
      }
    }

    if (isCryptoCoinbaseSymbol(sym)) {
      return fetchOlderCryptoCandles(sym, cfg, interval, before);
    }

    const winSec = BACKFILL_WINDOW_SEC[interval] || 25 * 86400;
    const p2 = before - 1;
    const p1 = Math.max(0, p2 - winSec);
    const yfPath = `/v8/finance/chart/${encodeURIComponent(sym)}?interval=${encodeURIComponent(cfg.yf)}&period1=${p1}&period2=${p2}&includePrePost=true`;
    const raw = await fetchYahooViaRelay(yfPath);
    const parsed = parseYahooChart(raw, sym, interval, "", "yahoo_relay");
    return (parsed.candles || []).filter((c) => c.time < before);
  }

  async function fetchQuotes(symbols) {
    if (!symbols || symbols.length === 0) return {};
    const cleanSyms = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
    const mode = await detectBackendMode();

    if (mode === "server" || mode === "custom") {
      const params = new URLSearchParams({ symbols: cleanSyms.join(",") });
      const base = getApiBase(mode);
      const res = await fetch(`${base}/api/quote?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Error HTTP ${res.status}`);
      }
      return data.quotes || {};
    }

    // Static / GitHub Pages mode
    const now = Date.now();
    const quotes = {};
    const cryptoNeeded = [];
    const equityNeeded = [];

    for (const sym of cleanSyms) {
      const ttl = isCryptoCoinbaseSymbol(sym) ? 10000 : 25000;
      const hit = quoteCache.get(sym);
      if (hit && now - hit.ts < ttl) {
        quotes[sym] = hit.quote;
      } else if (isCryptoCoinbaseSymbol(sym)) {
        cryptoNeeded.push(sym);
      } else {
        equityNeeded.push(sym);
      }
    }

    const tasks = [];

    if (cryptoNeeded.length > 0) {
      tasks.push(
        fetchCryptoQuotesDirect(cryptoNeeded).then((cq) => {
          for (const [k, v] of Object.entries(cq)) {
            quotes[k] = v;
            quoteCache.set(k, { ts: Date.now(), quote: v });
          }
        })
      );
    }

    if (equityNeeded.length > 0) {
      tasks.push(
        (async () => {
          // Single batched Yahoo spark request for all non-crypto watchlist symbols!
          try {
            const sparkPath = `/v8/finance/spark?symbols=${encodeURIComponent(equityNeeded.join(","))}&range=5d&interval=1d`;
            const sparkRaw = await fetchYahooViaRelay(sparkPath);
            const parsed = parseYahooSpark(sparkRaw, equityNeeded);
            for (const [k, v] of Object.entries(parsed)) {
              quotes[k] = v;
              quoteCache.set(k, { ts: Date.now(), quote: v });
            }
          } catch (_) {}

          // Optional Finnhub REST fallback for any missing US equities if user has a key
          const fhKey = finnhubInstance.apiKey;
          const missingAfterSpark = equityNeeded.filter((s) => !quotes[s]);
          if (fhKey && missingAfterSpark.length > 0) {
            await Promise.all(
              missingAfterSpark.slice(0, 6).map(async (sym) => {
                const fq = await fetchFinnhubRestQuote(sym, fhKey);
                if (fq) {
                  quotes[sym] = fq;
                  quoteCache.set(sym, { ts: Date.now(), quote: fq });
                }
              })
            );
          }

          // Chart fallback per symbol for anything spark did not return (bounded)
          const stillMissing = equityNeeded.filter((s) => !quotes[s]).slice(0, 8);
          for (const sym of stillMissing) {
            try {
              const raw = await fetchYahooViaRelay(`/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=5d`);
              const parsed = parseYahooChart(raw, sym, "1d", "5d", "yahoo_relay");
              if (parsed.price !== null) {
                const q = {
                  symbol: sym,
                  name: parsed.name,
                  price: parsed.price,
                  previousClose: parsed.previousClose,
                  change: parsed.change,
                  changePct: parsed.changePct,
                  marketState: parsed.marketState,
                  lastTime: parsed.regularMarketTime || parsed.lastBarTime,
                  source: "yahoo_relay",
                };
                quotes[sym] = q;
                quoteCache.set(sym, { ts: Date.now(), quote: q });
              }
            } catch (_) {}
          }
        })()
      );
    }

    await Promise.all(tasks);
    return quotes;
  }

  async function searchSymbols(query) {
    if (!query || !query.trim()) return [];
    const q = query.trim();
    const mode = await detectBackendMode();

    if (mode === "server" || mode === "custom") {
      const params = new URLSearchParams({ q });
      const base = getApiBase(mode);
      const res = await fetch(`${base}/api/search?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) return [];
      return data.results || [];
    }

    // Static / GitHub Pages mode
    const qKey = q.toLowerCase();
    const cached = searchCache.get(qKey);
    if (cached && Date.now() - cached.ts < 120000) return cached.results;

    try {
      const path = `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0&enableFuzzyQuery=true`;
      const raw = await fetchYahooViaRelay(path);
      const results = (raw?.quotes || [])
        .filter((item) => item && item.symbol && item.quoteType !== "OPTION")
        .slice(0, 15)
        .map((item) => ({
          symbol: item.symbol,
          name: item.shortname || item.longname || item.symbol,
          exchange: item.exchDisp || item.exchange || "",
          type: item.quoteType || "EQUITY",
          typeDisp: item.typeDisp || item.quoteType || "",
        }));
      searchCache.set(qKey, { ts: Date.now(), results });
      return results;
    } catch (_) {
      // Graceful local catalog fallback so search never feels broken
      const localMatches = LOCAL_CATALOG.filter(
        (item) => item.symbol.toLowerCase().includes(qKey) || item.name.toLowerCase().includes(qKey)
      );
      if (localMatches.length > 0) return localMatches;
      // Allow jumping directly to the exact symbol typed
      const sym = q.toUpperCase().replace(/\s+/g, "");
      if (/^[A-Z0-9^.=_-]{1,16}$/.test(sym)) {
        return [{ symbol: sym, name: `Abrir símbolo directo (${sym})`, exchange: "Directo", type: "EQUITY", typeDisp: "Directo" }];
      }
      return [];
    }
  }

  class CoinbaseFeed {
    constructor() {
      this.ws = null;
      this.subscribed = new Set();
      this.listeners = new Set();
      this.statusListeners = new Set();
      this.status = "disconnected";
      this.reconnectDelay = 1500;
      this._timer = null;
      this._closedManually = false;
      this.latest = new Map();
    }

    onTick(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    onStatus(fn) {
      this.statusListeners.add(fn);
      fn(this.status);
      return () => this.statusListeners.delete(fn);
    }

    _setStatus(st) {
      if (this.status === st) return;
      this.status = st;
      for (const fn of this.statusListeners) {
        try { fn(st); } catch (_) {}
      }
    }

    setSymbols(symbols) {
      const next = new Set(symbols.map((s) => s.toUpperCase()).filter(isCryptoCoinbaseSymbol));
      const toAdd = [...next].filter((s) => !this.subscribed.has(s));
      const toRemove = [...this.subscribed].filter((s) => !next.has(s));
      this.subscribed = next;

      if (this.subscribed.size === 0) return;

      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        this.connect();
        return;
      }

      if (this.ws.readyState === WebSocket.OPEN) {
        if (toRemove.length > 0) {
          this.ws.send(JSON.stringify({ type: "unsubscribe", product_ids: toRemove, channels: ["ticker"] }));
        }
        if (toAdd.length > 0) {
          this.ws.send(JSON.stringify({ type: "subscribe", product_ids: toAdd, channels: ["ticker"] }));
        }
      }
    }

    connect() {
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      this._closedManually = false;
      this._setStatus("connecting");
      try {
        this.ws = new WebSocket("wss://ws-feed.exchange.coinbase.com");
      } catch (_) {
        this._scheduleReconnect();
        return;
      }

      this.ws.onopen = () => {
        this.reconnectDelay = 1500;
        this._setStatus("connected");
        const products = [...this.subscribed];
        if (products.length > 0) {
          this.ws.send(JSON.stringify({
            type: "subscribe",
            product_ids: products,
            channels: ["ticker"],
          }));
        }
      };

      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type !== "ticker" || !msg.product_id || !msg.price) return;
          const price = parseFloat(msg.price);
          if (!Number.isFinite(price)) return;
          const bid = msg.best_bid ? parseFloat(msg.best_bid) : null;
          const ask = msg.best_ask ? parseFloat(msg.best_ask) : null;
          const open24h = msg.open_24h ? parseFloat(msg.open_24h) : null;
          const vol24h = msg.volume_24h ? parseFloat(msg.volume_24h) : null;
          const tsSec = msg.time ? Math.floor(new Date(msg.time).getTime() / 1000) : Math.floor(Date.now() / 1000);
          const change = open24h ? price - open24h : null;
          const changePct = open24h ? ((price - open24h) / open24h) * 100 : null;

          const tick = {
            symbol: msg.product_id.toUpperCase(),
            price,
            bid,
            ask,
            spread: bid !== null && ask !== null ? ask - bid : null,
            open24h,
            change,
            changePct,
            volume24h: vol24h,
            lastSize: msg.last_size ? parseFloat(msg.last_size) : 0,
            time: tsSec,
            source: "coinbase_ws",
          };
          this.latest.set(tick.symbol, tick);
          for (const fn of this.listeners) {
            try { fn(tick); } catch (_) {}
          }
        } catch (_) {}
      };

      this.ws.onerror = () => {};

      this.ws.onclose = () => {
        this._setStatus("disconnected");
        if (!this._closedManually && this.subscribed.size > 0) {
          this._scheduleReconnect();
        }
      };
    }

    _scheduleReconnect() {
      if (this._timer) return;
      const delay = this.reconnectDelay;
      this.reconnectDelay = Math.min(20000, this.reconnectDelay * 1.6);
      this._timer = setTimeout(() => {
        this._timer = null;
        if (!this._closedManually && this.subscribed.size > 0) {
          this.connect();
        }
      }, delay);
    }

    getLatest(symbol) {
      return this.latest.get((symbol || "").toUpperCase()) || null;
    }

    disconnect() {
      this._closedManually = true;
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
    }
  }

  class FinnhubFeed {
    constructor() {
      this.ws = null;
      this.apiKey = "";
      try {
        this.apiKey = localStorage.getItem(FINNHUB_KEY_STORAGE) || "";
      } catch (_) {}
      this.subscribed = new Set();
      this.listeners = new Set();
      this.statusListeners = new Set();
      this.status = this.apiKey ? "disconnected" : "unconfigured";
      this._timer = null;
      this.reconnectDelay = 2000;
    }

    onTick(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    onStatus(fn) {
      this.statusListeners.add(fn);
      fn(this.status);
      return () => this.statusListeners.delete(fn);
    }

    _setStatus(st) {
      if (this.status === st) return;
      this.status = st;
      for (const fn of this.statusListeners) {
        try { fn(st); } catch (_) {}
      }
    }

    saveKey(key) {
      const clean = (key || "").trim();
      this.apiKey = clean;
      try {
        if (clean) localStorage.setItem(FINNHUB_KEY_STORAGE, clean);
        else localStorage.removeItem(FINNHUB_KEY_STORAGE);
      } catch (_) {}
      this.disconnect();
      if (clean) {
        this.connect();
      } else {
        this._setStatus("unconfigured");
      }
    }

    setSymbols(symbols) {
      const next = new Set(symbols.map((s) => s.toUpperCase()).filter(isUsEquityFinnhubSymbol));
      const toAdd = [...next].filter((s) => !this.subscribed.has(s));
      const toRemove = [...this.subscribed].filter((s) => !next.has(s));
      this.subscribed = next;

      if (!this.apiKey || this.subscribed.size === 0) return;

      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        this.connect();
        return;
      }

      if (this.ws.readyState === WebSocket.OPEN) {
        for (const s of toRemove) {
          this.ws.send(JSON.stringify({ type: "unsubscribe", symbol: s }));
        }
        for (const s of toAdd) {
          this.ws.send(JSON.stringify({ type: "subscribe", symbol: s }));
        }
      }
    }

    connect() {
      if (!this.apiKey) {
        this._setStatus("unconfigured");
        return;
      }
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      this._setStatus("connecting");
      try {
        this.ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(this.apiKey)}`);
      } catch (_) {
        this._setStatus("error");
        return;
      }

      this.ws.onopen = () => {
        this.reconnectDelay = 2000;
        this._setStatus("connected");
        for (const s of this.subscribed) {
          this.ws.send(JSON.stringify({ type: "subscribe", symbol: s }));
        }
      };

      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type !== "trade" || !Array.isArray(msg.data)) return;
          const latestBySym = new Map();
          for (const tr of msg.data) {
            if (!tr.s || typeof tr.p !== "number") continue;
            latestBySym.set(tr.s.toUpperCase(), {
              symbol: tr.s.toUpperCase(),
              price: tr.p,
              lastSize: tr.v || 0,
              time: Math.floor((tr.t || Date.now()) / 1000),
              source: "finnhub_ws",
            });
          }
          for (const tick of latestBySym.values()) {
            for (const fn of this.listeners) {
              try { fn(tick); } catch (_) {}
            }
          }
        } catch (_) {}
      };

      this.ws.onerror = () => {
        this._setStatus("error");
      };

      this.ws.onclose = () => {
        if (!this.apiKey) {
          this._setStatus("unconfigured");
          return;
        }
        this._setStatus("disconnected");
        if (this.subscribed.size > 0) {
          const delay = this.reconnectDelay;
          this.reconnectDelay = Math.min(30000, this.reconnectDelay * 1.8);
          this._timer = setTimeout(() => {
            this._timer = null;
            this.connect();
          }, delay);
        }
      };
    }

    disconnect() {
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
    }
  }

  const coinbaseInstance = new CoinbaseFeed();
  const finnhubInstance = new FinnhubFeed();

  return {
    isCryptoCoinbaseSymbol,
    isUsEquityFinnhubSymbol,
    isLikelyStaticHost,
    detectBackendMode,
    getModeSync,
    getCustomBackendUrl,
    saveCustomBackendUrl,
    clearCaches,
    aggregateCandles,
    fetchCandles,
    fetchOlderCandles,
    fetchQuotes,
    searchSymbols,
    coinbase: coinbaseInstance,
    finnhub: finnhubInstance,
    _internals: {
      parseCoinbaseCandles,
      parseBinanceKlines,
      parseYahooChart,
      parseYahooSpark,
      toBinancePair,
      aggregateCandlesBySec,
      aggregateCandlesByCalendar,
    },
  };
})();
