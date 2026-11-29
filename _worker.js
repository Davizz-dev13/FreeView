// FreeView — Cloudflare Worker Backend
// Proxies Yahoo Finance live chart/quote/search endpoints with zero CORS blocks
// and serves static frontend assets via env.ASSETS.

const YF_HOSTS = [
  "https://query1.finance.yahoo.com",
  "https://query2.finance.yahoo.com",
];

const YF_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
  "Referer": "https://finance.yahoo.com/",
};

const INTERVAL_MAP = {
  "1m":  { yf: "1m",  defaultRange: "5d",  aggHours: 0 },
  "2m":  { yf: "2m",  defaultRange: "5d",  aggHours: 0 },
  "5m":  { yf: "5m",  defaultRange: "1mo", aggHours: 0 },
  "15m": { yf: "15m", defaultRange: "1mo", aggHours: 0 },
  "30m": { yf: "30m", defaultRange: "1mo", aggHours: 0 },
  "1h":  { yf: "60m", defaultRange: "3mo", aggHours: 0 },
  "4h":  { yf: "60m", defaultRange: "6mo", aggHours: 4 },
  "1d":  { yf: "1d",  defaultRange: "2y",  aggHours: 0 },
  "1wk": { yf: "1wk", defaultRange: "5y",  aggHours: 0 },
  "1mo": { yf: "1mo", defaultRange: "10y", aggHours: 0 },
};

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...extra,
  };
}

function jsonResponse(data, status = 200, cacheControl = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
    }),
  });
}

async function fetchYahooJson(pathAndQuery) {
  let lastError = null;
  for (const host of YF_HOSTS) {
    try {
      const res = await fetch(`${host}${pathAndQuery}`, {
        headers: YF_HEADERS,
        cf: { cacheTtl: 0, cacheEverything: false },
      });
      if (!res.ok) {
        lastError = new Error(`Yahoo HTTP ${res.status} on ${host}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("Yahoo Finance unreachable");
}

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

function aggregateCandles(candles, hours) {
  if (!hours || hours <= 1 || candles.length === 0) return candles;
  const bucketSec = hours * 3600;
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

function extractCandles(result, aggHours) {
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
  if (aggHours > 1) {
    candles = aggregateCandles(candles, aggHours);
  }
  return candles;
}

async function handleCandles(url) {
  const symbolRaw = (url.searchParams.get("symbol") || "NVDA").trim().toUpperCase();
  if (!symbolRaw || symbolRaw.length > 32) {
    return jsonResponse({ ok: false, error: "Símbolo inválido" }, 400);
  }
  const intervalReq = (url.searchParams.get("interval") || "1d").trim();
  const cfg = INTERVAL_MAP[intervalReq] || INTERVAL_MAP["1d"];
  const rangeReq = (url.searchParams.get("range") || cfg.defaultRange).trim();
  const includePrePost = url.searchParams.get("prepost") === "false" ? "false" : "true";
  const beforeSec = Math.floor(Number(url.searchParams.get("before") || 0));

  const BACKFILL_SEC = {
    "1m": 4 * 86400, "2m": 4 * 86400, "5m": 25 * 86400, "15m": 25 * 86400,
    "30m": 25 * 86400, "1h": 90 * 86400, "4h": 180 * 86400,
    "1d": 2 * 365 * 86400, "1wk": 5 * 365 * 86400, "1mo": 10 * 365 * 86400,
  };
  const path = beforeSec > 0
    ? `/v8/finance/chart/${encodeURIComponent(symbolRaw)}?interval=${encodeURIComponent(cfg.yf)}&period1=${Math.max(0, beforeSec - (BACKFILL_SEC[intervalReq] || 25 * 86400))}&period2=${beforeSec}&includePrePost=${includePrePost}`
    : `/v8/finance/chart/${encodeURIComponent(symbolRaw)}?interval=${encodeURIComponent(cfg.yf)}&range=${encodeURIComponent(rangeReq)}&includePrePost=${includePrePost}`;
  const raw = await fetchYahooJson(path);

  if (raw?.chart?.error) {
    return jsonResponse({
      ok: false,
      error: raw.chart.error.description || raw.chart.error.code || "Error de Yahoo Finance",
    }, 404);
  }

  const result = raw?.chart?.result?.[0];
  if (!result) {
    return jsonResponse({ ok: false, error: "Sin datos para el símbolo solicitado" }, 404);
  }

  const meta = result.meta || {};
  const candles = extractCandles(result, cfg.aggHours);
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : null;
  const price = typeof meta.regularMarketPrice === "number"
    ? meta.regularMarketPrice
    : (lastCandle ? lastCandle.close : null);

  // Accurate previous daily close:
  // meta.previousClose is present on intraday ranges; for daily/longer ranges, use penultimate daily bar if interval=1d, else meta.chartPreviousClose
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

  return jsonResponse({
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
    source: "yahoo",
    fetchedAt: Math.floor(Date.now() / 1000),
    candles,
  });
}

async function handleQuote(url) {
  const symbolsParam = (url.searchParams.get("symbols") || "").trim();
  if (!symbolsParam) {
    return jsonResponse({ ok: false, error: "Falta parámetro symbols" }, 400);
  }
  const symbols = [...new Set(
    symbolsParam
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.length > 0 && s.length <= 32)
  )].slice(0, 40);

  if (symbols.length === 0) {
    return jsonResponse({ ok: false, error: "Sin símbolos válidos" }, 400);
  }

  const quotes = {};
  const fetchedAt = Math.floor(Date.now() / 1000);

  try {
    const sparkPath = `/v8/finance/spark?symbols=${encodeURIComponent(symbols.join(","))}&range=5d&interval=1d`;
    const sparkRaw = await fetchYahooJson(sparkPath);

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
      quotes[sym] = {
        symbol: sym,
        price,
        previousClose: prevClose,
        change,
        changePct,
        lastTime: tsList.length > 0 ? tsList[tsList.length - 1] : null,
        source: "yahoo",
      };
    }
  } catch (_) {
    // Fall through to individual fallback below
  }

  // Fallback for any missing symbols (bounded to max 5 per request to keep latency fast)
  const missing = symbols.filter((s) => !quotes[s]).slice(0, 5);
  await Promise.all(
    missing.map(async (sym) => {
      try {
        const raw = await fetchYahooJson(`/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=5d`);
        const res = raw?.chart?.result?.[0];
        if (!res) return;
        const meta = res.meta || {};
        const closes = (res.indicators?.quote?.[0]?.close || []).filter((v) => typeof v === "number" && Number.isFinite(v));
        const price = typeof meta.regularMarketPrice === "number"
          ? meta.regularMarketPrice
          : (closes.length ? closes[closes.length - 1] : null);
        const prevClose = typeof meta.previousClose === "number"
          ? meta.previousClose
          : (closes.length >= 2 ? closes[closes.length - 2] : (meta.chartPreviousClose ?? null));
        const change = price !== null && prevClose !== null ? price - prevClose : null;
        const changePct = change !== null && prevClose ? (change / prevClose) * 100 : null;
        quotes[sym] = {
          symbol: sym,
          name: meta.shortName || meta.longName || sym,
          price,
          previousClose: prevClose,
          change,
          changePct,
          marketState: deriveMarketState(meta),
          lastTime: meta.regularMarketTime ?? null,
          source: "yahoo",
        };
      } catch (_) {}
    })
  );

  return jsonResponse({
    ok: true,
    fetchedAt,
    quotes,
  });
}

async function handleSearch(url) {
  const q = (url.searchParams.get("q") || "").trim();
  if (!q || q.length > 80) {
    return jsonResponse({ ok: true, query: q, results: [] });
  }
  const path = `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=16&newsCount=0&enableFuzzyQuery=true`;
  const raw = await fetchYahooJson(path);
  const results = (raw?.quotes || [])
    .filter((item) => item && item.symbol && item.quoteType !== "OPTION")
    .map((item) => ({
      symbol: item.symbol,
      name: item.shortname || item.longname || item.symbol,
      exchange: item.exchDisp || item.exchange || "",
      type: item.quoteType || "EQUITY",
      typeDisp: item.typeDisp || item.quoteType || "",
    }));

  return jsonResponse(
    { ok: true, query: q, results },
    200,
    "public, max-age=120"
  );
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname.startsWith("/api/")) {
      try {
        if (pathname === "/api/health") {
          return jsonResponse({ ok: true, service: "freeview-worker", now: Date.now() });
        }
        if (pathname === "/api/candles") {
          return await handleCandles(url);
        }
        if (pathname === "/api/quote") {
          return await handleQuote(url);
        }
        if (pathname === "/api/search") {
          return await handleSearch(url);
        }
        return jsonResponse({ ok: false, error: "Endpoint no encontrado" }, 404);
      } catch (err) {
        return jsonResponse(
          { ok: false, error: err?.message || "Error consultando datos de mercado" },
          502
        );
      }
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
};
