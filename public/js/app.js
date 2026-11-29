// FreeView — 1:1 TradingView Supercharts Application Controller
(() => {
  const LS = {
    WATCHLIST: "freeview_watchlist_v1",
    INDICATORS: "freeview_indicators_v1",
    ALERTS: "freeview_alerts_v1",
    PREFS: "freeview_prefs_v1",
  };

  const DEFAULT_WATCHLIST = [
    { symbol: "NVDA",     name: "NVIDIA",          group: "Acciones y ETFs" },
    { symbol: "GOOGL",    name: "Alphabet",        group: "Acciones y ETFs" },
    { symbol: "AAPL",     name: "Apple",           group: "Acciones y ETFs" },
    { symbol: "MSFT",     name: "Microsoft",       group: "Acciones y ETFs" },
    { symbol: "AMZN",     name: "Amazon",          group: "Acciones y ETFs" },
    { symbol: "HYG",      name: "iShares HY Bond", group: "Acciones y ETFs" },
    { symbol: "SPY",      name: "S&P 500 ETF",     group: "Acciones y ETFs" },
    { symbol: "QQQ",      name: "Nasdaq 100 ETF",  group: "Acciones y ETFs" },
    { symbol: "^IBEX",    name: "IBEX 35",         group: "Acciones y ETFs" },
    { symbol: "SAN.MC",   name: "Banco Santander", group: "Acciones y ETFs" },
    { symbol: "BTC-USD",  name: "Bitcoin",         group: "Cripto (WS 24/7)" },
    { symbol: "ETH-USD",  name: "Ethereum",        group: "Cripto (WS 24/7)" },
    { symbol: "SOL-USD",  name: "Solana",          group: "Cripto (WS 24/7)" },
    { symbol: "EURUSD=X", name: "EUR / USD",       group: "Macro y Divisas" },
    { symbol: "^TNX",     name: "Bono 10Y EEUU",   group: "Macro y Divisas" },
    { symbol: "GC=F",     name: "Oro Futuros",     group: "Macro y Divisas" },
  ];

  const DEFAULT_INDICATORS = [
    { id: "ind_vol",    type: "volume", color: "#26a69a", enabled: true },
    { id: "ind_sma50",  type: "sma", period: 50,  color: "#2962ff", enabled: true },
    { id: "ind_sma200", type: "sma", period: 200, color: "#ff9800", enabled: true },
    { id: "ind_rsi14",  type: "rsi", period: 14, smaPeriod: 14, color: "#7e57c2", enabled: true },
  ];

  const DEFAULT_PREFS = {
    layout: "1",
    panes: [
      { symbol: "BTC-USD", interval: "15m", chartType: "candles", scaleMode: "normal" },
      { symbol: "NVDA",    interval: "1d",  chartType: "candles", scaleMode: "normal" },
      { symbol: "HYG",     interval: "1wk", chartType: "candles", scaleMode: "normal" },
      { symbol: "^IBEX",   interval: "1d",  chartType: "candles", scaleMode: "normal" },
    ],
    pollMs: 5000,
    pollPaused: false,
    drawColor: "#2962ff",
    magnet: false,
    drawLocked: false,
    drawHidden: false,
    sidebarOpen: true,
    collapsedGroups: {},
  };

  const QUICK_RANGES = {
    "1D":   { interval: "5m",  range: "1d" },
    "5D":   { interval: "15m", range: "5d" },
    "1M":   { interval: "1h",  range: "1mo" },
    "3M":   { interval: "1d",  range: "3mo" },
    "6M":   { interval: "1d",  range: "6mo" },
    "YTD":  { interval: "1d",  range: "ytd" },
    "1A":   { interval: "1d",  range: "1y" },
    "5A":   { interval: "1wk", range: "5y" },
    "Todo": { interval: "1mo", range: "max" },
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      return JSON.parse(raw);
    } catch (_) {
      return structuredClone(fallback);
    }
  }

  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }

  function formatPrice(p) { return window.TabChartPane.formatPrice(p); }

  function formatSigned(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return "—";
    const sign = v > 0 ? "+" : "";
    const abs = Math.abs(v);
    if (abs >= 1000) return `${sign}${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (abs >= 1) return `${sign}${v.toFixed(2)}`;
    return `${sign}${v.toFixed(4)}`;
  }

  function formatTimeShort(tsSec) {
    if (!tsSec) return "—";
    return new Date(tsSec * 1000).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function formatDateTimeShort(tsSec) {
    if (!tsSec) return "—";
    return new Date(tsSec * 1000).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function playAlertBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      [880, 1174.66].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.3);
      });
    } catch (_) {}
  }

  const state = {
    watchlist: loadJson(LS.WATCHLIST, DEFAULT_WATCHLIST),
    indicators: loadJson(LS.INDICATORS, DEFAULT_INDICATORS),
    alerts: loadJson(LS.ALERTS, []),
    prefs: { ...structuredClone(DEFAULT_PREFS), ...loadJson(LS.PREFS, DEFAULT_PREFS) },
    quotes: new Map(),
    panes: [],
    activePaneIdx: 0,
    activeTool: "cursor",
    searchMode: "open", // "open" | "compare"
    coinbaseStatus: "disconnected",
    finnhubStatus: window.TabFeeds.finnhub.status,
    pollTimer: null,
    quoteTimer: null,
    clockTimer: null,
    lastPriceBySym: new Map(),
  };

  const $ = (id) => document.getElementById(id);

  function showToast(title, body = "", kind = "info") {
    const host = $("toast-container");
    const el = document.createElement("div");
    el.className = `toast toast-${kind}`;
    el.innerHTML = `<div class="toast-title">${title}</div>${body ? `<div class="toast-body">${body}</div>` : ""}`;
    host.appendChild(el);
    setTimeout(() => {
      el.classList.add("fade-out");
      setTimeout(() => el.remove(), 300);
    }, 4200);
  }

  function getActivePane() { return state.panes[state.activePaneIdx] || state.panes[0] || null; }

  function savePrefs() {
    state.panes.forEach((p, idx) => {
      state.prefs.panes[idx] = {
        symbol: p.symbol, interval: p.interval, chartType: p.chartType, scaleMode: p.scaleMode,
      };
    });
    saveJson(LS.PREFS, state.prefs);
  }

  // ============ LIVE MADRID CLOCK (BOTTOM BAR) ============
  function updateBottomClock() {
    const el = $("bottom-clock");
    if (!el) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString("es-ES", {
      timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    });
    const tzPart = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Madrid", timeZoneName: "shortOffset",
    }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value || "UTC+1";
    el.textContent = `${timeStr} (${tzPart.replace("GMT", "UTC")})`;
  }

  // ============ MULTI-CHART LAYOUT ============
  function paneCountForLayout(layout) {
    if (layout === "4") return 4;
    if (layout === "2h" || layout === "2v") return 2;
    return 1;
  }

  function buildLayout(layout) {
    state.prefs.layout = layout;
    const grid = $("charts-grid");
    grid.className = `charts-grid layout-${layout}`;

    for (const p of state.panes) p.destroy();
    state.panes = [];
    grid.innerHTML = "";

    const count = paneCountForLayout(layout);
    if (state.activePaneIdx >= count) state.activePaneIdx = 0;

    // Ensure distinct default symbols across multi-chart panes
    const usedSyms = new Set();
    const fallbacks = ["NVDA", "BTC-USD", "HYG", "^IBEX", "ETH-USD", "SPY"];

    for (let i = 0; i < count; i++) {
      const cfg = { ...(state.prefs.panes[i] || DEFAULT_PREFS.panes[i] || { symbol: "NVDA", interval: "1d", chartType: "candles", scaleMode: "normal" }) };
      if (i > 0 && usedSyms.has(cfg.symbol)) {
        const alt = fallbacks.find((s) => !usedSyms.has(s));
        if (alt) cfg.symbol = alt;
      }
      usedSyms.add(cfg.symbol);

      const cell = document.createElement("div");
      cell.className = "chart-pane-cell";
      grid.appendChild(cell);

      const pane = new window.TabChartPane.ChartPane(cell, {
        id: `pane-${i}`,
        symbol: cfg.symbol,
        interval: cfg.interval,
        chartType: cfg.chartType || "candles",
        scaleMode: cfg.scaleMode || "normal",
        indicators: state.indicators,
        onActivate: (clicked) => {
          const idx = state.panes.indexOf(clicked);
          if (idx >= 0 && idx !== state.activePaneIdx) {
            state.activePaneIdx = idx;
            syncToolbarFromActivePane();
          }
        },
        onMetaUpdate: (p, meta) => {
          if (meta && typeof meta.price === "number") {
            const existing = state.quotes.get(p.symbol) || {};
            if (existing.source !== "coinbase_ws") {
              // Preserve daily changePct from /api/quote when pane is on weekly/monthly range
              const keepDailyChg = typeof existing.changePct === "number" && ["1wk", "1mo"].includes(p.interval);
              state.quotes.set(p.symbol, {
                ...existing,
                symbol: p.symbol,
                price: meta.price,
                previousClose: meta.previousClose ?? existing.previousClose,
                change: keepDailyChg ? existing.change : meta.change,
                changePct: keepDailyChg ? existing.changePct : meta.changePct,
                dayHigh: meta.dayHigh ?? existing.dayHigh,
                dayLow: meta.dayLow ?? existing.dayLow,
                dayVolume: meta.dayVolume ?? existing.dayVolume,
                fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? existing.fiftyTwoWeekHigh,
                fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? existing.fiftyTwoWeekLow,
                marketState: meta.marketState,
                lastTime: meta.lastBarTime || meta.regularMarketTime,
                source: meta.source || "yahoo",
              });
              renderWatchlistRow(p.symbol);
            }
            checkPriceAlerts(p.symbol, meta.price);
          }
          if (p === getActivePane()) {
            syncToolbarFromActivePane();
            renderMarketDetailsStrip();
          }
        },
        onToggleIndicator: (indId) => toggleIndicator(indId),
        onEditIndicator: (indId) => editIndicatorInline(indId),
        onRemoveIndicator: (indId) => removeIndicator(indId),
        onDrawingDone: () => setDrawingTool("cursor"),
      });

      pane.setTool(state.activeTool);
      pane.setDrawColor(state.prefs.drawColor);
      pane.setMagnet(state.prefs.magnet);
      pane.setDrawLocked(state.prefs.drawLocked);
      pane.setDrawHidden(state.prefs.drawHidden);
      state.panes.push(pane);
    }

    document.querySelectorAll("[data-layout]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-layout") === layout);
    });

    syncToolbarFromActivePane();
    syncFeedSubscriptions();
    state.panes.forEach((pane) => pane.load(pane.symbol, pane.interval, false));
    savePrefs();
  }

  function syncToolbarFromActivePane() {
    const pane = getActivePane();
    state.panes.forEach((p, idx) => p.setActiveVisual(idx === state.activePaneIdx));
    if (!pane) return;

    $("active-symbol-label").textContent = pane.symbol;
    const wlEntry = state.watchlist.find((w) => w.symbol === pane.symbol);
    const subtitle = pane.meta?.name || wlEntry?.name || "";
    $("active-symbol-name").textContent = subtitle && subtitle !== pane.symbol ? subtitle : "";

    document.querySelectorAll("[data-interval]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-interval") === pane.interval);
    });

    $("chart-type-select").value = pane.chartType;
    $("btn-scale-log").classList.toggle("active", pane.scaleMode === "log");
    $("btn-scale-pct").classList.toggle("active", pane.scaleMode === "pct");
    $("btn-replay").classList.toggle("active", pane.replay.active);
    $("ind-count-badge").textContent = String(state.indicators.filter((i) => i.enabled !== false).length);

    document.querySelectorAll(".wl-row").forEach((row) => {
      row.classList.toggle("active", row.getAttribute("data-sym") === pane.symbol);
    });

    $("alert-sym-label").textContent = pane.symbol;
    const q = state.quotes.get(pane.symbol);
    const priceInput = $("alert-price-input");
    if (q && typeof q.price === "number" && !priceInput.matches(":focus")) {
      priceInput.placeholder = formatPrice(q.price);
    }

    updateLiveStatusBadge();
    renderMarketDetailsStrip();
  }

  function updateLiveStatusBadge() {
    const pane = getActivePane();
    const pill = $("live-status-pill");
    if (!pane) return;

    const sym = pane.symbol;
    const isCrypto = window.TabFeeds.isCryptoCoinbaseSymbol(sym);
    const isUsEq = window.TabFeeds.isUsEquityFinnhubSymbol(sym);

    if (isCrypto && state.coinbaseStatus === "connected") {
      pill.className = "status-pill status-ws";
      pill.innerHTML = `<span class="dot"></span><span>TIEMPO REAL · WS</span>`;
      pill.title = "Conectado en tiempo real tick a tick por WebSocket (Coinbase Exchange 24/7)";
      return;
    }
    if (isUsEq && state.finnhubStatus === "connected") {
      pill.className = "status-pill status-ws";
      pill.innerHTML = `<span class="dot"></span><span>TIEMPO REAL · FINNHUB WS</span>`;
      return;
    }
    if (state.prefs.pollPaused) {
      pill.className = "status-pill status-closed";
      pill.innerHTML = `<span class="dot"></span><span>PAUSADO</span>`;
      return;
    }

    const meta = pane.meta;
    const mState = meta?.marketState || "UNKNOWN";
    const lastTs = meta?.regularMarketTime || meta?.lastBarTime;

    if (mState === "REGULAR") {
      pill.className = "status-pill status-live";
      pill.innerHTML = `<span class="dot"></span><span>EN VIVO · ${formatTimeShort(meta?.fetchedAt)}</span>`;
    } else if (mState === "PRE") {
      pill.className = "status-pill status-pre";
      pill.innerHTML = `<span class="dot"></span><span>PRE-MARKET · ${formatTimeShort(meta?.fetchedAt)}</span>`;
    } else if (mState === "POST") {
      pill.className = "status-pill status-pre";
      pill.innerHTML = `<span class="dot"></span><span>AFTER-HOURS · ${formatTimeShort(meta?.fetchedAt)}</span>`;
    } else {
      pill.className = "status-pill status-closed";
      pill.innerHTML = `<span class="dot"></span><span>CERRADO${lastTs ? ` · ${formatDateTimeShort(lastTs)}` : ""}</span>`;
    }
  }

  // ============ TRADINGVIEW WATCHLIST TABLE ============
  function renderWatchlist() {
    const host = $("watchlist-list");
    host.innerHTML = "";

    const groups = new Map();
    for (const item of state.watchlist) {
      const g = item.group || "Mis símbolos";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(item);
    }

    const activeSym = getActivePane()?.symbol;

    for (const [groupName, items] of groups.entries()) {
      const collapsed = Boolean(state.prefs.collapsedGroups?.[groupName]);
      const sec = document.createElement("div");
      sec.className = "wl-group";

      const head = document.createElement("button");
      head.type = "button";
      head.className = "wl-group-header";
      head.innerHTML = `<span class="wl-caret">${collapsed ? "▸" : "▾"}</span><span>${groupName}</span><span class="wl-gcount">${items.length}</span>`;
      head.addEventListener("click", () => {
        if (!state.prefs.collapsedGroups) state.prefs.collapsedGroups = {};
        state.prefs.collapsedGroups[groupName] = !collapsed;
        savePrefs();
        renderWatchlist();
      });
      sec.appendChild(head);

      if (!collapsed) {
        for (const item of items) {
          const row = document.createElement("div");
          row.className = `wl-row${item.symbol === activeSym ? " active" : ""}`;
          row.setAttribute("data-sym", item.symbol);
          const isWs = window.TabFeeds.isCryptoCoinbaseSymbol(item.symbol);

          row.innerHTML = `
            <div class="wl-col-sym">
              <div class="wl-sym-line">
                <span class="wl-sym">${item.symbol}</span>
                ${isWs ? `<span class="wl-ws-dot" title="WebSocket 24/7 en vivo"></span>` : ""}
              </div>
              <div class="wl-name">${item.name || item.symbol}</div>
            </div>
            <div class="wl-col-num wl-price" data-wl-price="${item.symbol}">—</div>
            <div class="wl-col-num wl-chg-abs" data-wl-abs="${item.symbol}">—</div>
            <div class="wl-col-num wl-chg" data-wl-chg="${item.symbol}">—</div>
            <button class="wl-del" data-wl-del="${item.symbol}" title="Quitar">×</button>
          `;

          row.addEventListener("click", (e) => {
            if (e.target.closest("[data-wl-del]")) return;
            openSymbolInActivePane(item.symbol);
            if (window.innerWidth <= 900) toggleSidebar(false);
          });
          row.querySelector("[data-wl-del]").addEventListener("click", (e) => {
            e.stopPropagation();
            removeFromWatchlist(item.symbol);
          });

          sec.appendChild(row);
          renderWatchlistRow(item.symbol, row);
        }
      }
      host.appendChild(sec);
    }
  }

  function renderWatchlistRow(symbol, rowEl = null, flashDir = null) {
    const row = rowEl || document.querySelector(`.wl-row[data-sym="${CSS.escape(symbol)}"]`);
    if (!row) return;
    const q = state.quotes.get(symbol);
    const priceEl = row.querySelector("[data-wl-price]");
    const absEl = row.querySelector("[data-wl-abs]");
    const chgEl = row.querySelector("[data-wl-chg]");
    if (!q || typeof q.price !== "number") return;

    priceEl.textContent = formatPrice(q.price);
    const isUp = (q.changePct ?? 0) >= 0;
    const cls = isUp ? "up" : "down";

    if (typeof q.change === "number" && Number.isFinite(q.change)) {
      absEl.textContent = formatSigned(q.change);
      absEl.className = `wl-col-num wl-chg-abs ${cls}`;
    } else {
      absEl.textContent = "—";
    }

    if (typeof q.changePct === "number" && Number.isFinite(q.changePct)) {
      const sign = q.changePct >= 0 ? "+" : "";
      chgEl.textContent = `${sign}${q.changePct.toFixed(2)}%`;
      chgEl.className = `wl-col-num wl-chg ${cls}`;
    } else {
      chgEl.textContent = "0.00%";
      chgEl.className = "wl-col-num wl-chg";
    }

    if (flashDir) {
      priceEl.classList.remove("flash-up", "flash-down");
      void priceEl.offsetWidth;
      priceEl.classList.add(flashDir > 0 ? "flash-up" : "flash-down");
    }
  }

  function rangeBarHtml(label, low, high, current) {
    if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low || !Number.isFinite(current)) return "";
    const pct = Math.max(0, Math.min(100, ((current - low) / (high - low)) * 100));
    return `
      <div class="md-range-block">
        <div class="md-range-labels">
          <span>${formatPrice(low)}</span>
          <span class="md-range-title">${label}</span>
          <span>${formatPrice(high)}</span>
        </div>
        <div class="md-range-track">
          <div class="md-range-fill" style="width:${pct.toFixed(1)}%"></div>
          <div class="md-range-thumb" style="left:${pct.toFixed(1)}%"></div>
        </div>
      </div>
    `;
  }

  function renderMarketDetailsStrip() {
    const strip = $("market-details-strip");
    const pane = getActivePane();
    if (!pane) return;
    const sym = pane.symbol;
    const q = state.quotes.get(sym);
    const cb = window.TabFeeds.coinbase.getLatest(sym);
    const meta = pane.meta;

    const price = cb?.price ?? q?.price ?? meta?.price;
    const chg = cb?.change ?? q?.change ?? meta?.change;
    const chgPct = cb?.changePct ?? q?.changePct ?? meta?.changePct;
    const cls = (chgPct ?? 0) >= 0 ? "up" : "down";
    const sign = (chgPct ?? 0) >= 0 ? "+" : "";

    const dayLow = q?.dayLow ?? meta?.dayLow;
    const dayHigh = q?.dayHigh ?? meta?.dayHigh;
    const w52Low = q?.fiftyTwoWeekLow ?? meta?.fiftyTwoWeekLow;
    const w52High = q?.fiftyTwoWeekHigh ?? meta?.fiftyTwoWeekHigh;

    const marketBadge = cb
      ? `<span class="md-badge live">● WS 24/7</span>`
      : (meta?.marketState === "REGULAR"
        ? `<span class="md-badge live">● ABIERTO</span>`
        : `<span class="md-badge closed">● CERRADO</span>`);

    const bidAskHtml = cb ? `
      <div class="md-bidask">
        <div><label>Bid</label><strong class="up">${formatPrice(cb.bid)}</strong></div>
        <div><label>Ask</label><strong class="down">${formatPrice(cb.ask)}</strong></div>
        <div><label>Spread</label><strong>${formatPrice(cb.spread)}</strong></div>
      </div>
    ` : "";

    strip.innerHTML = `
      <div class="md-top">
        <div>
          <strong class="md-sym">${sym}</strong>
          <span class="md-exch">${meta?.exchange || (cb ? "Coinbase" : "")}</span>
        </div>
        ${marketBadge}
      </div>
      <div class="md-price-row">
        <span class="md-big-price">${formatPrice(price)}</span>
        <span class="md-curr">${meta?.currency || "USD"}</span>
        <span class="md-big-chg ${cls}">${formatSigned(chg)} (${typeof chgPct === "number" ? `${sign}${chgPct.toFixed(2)}%` : "—"})</span>
      </div>
      ${bidAskHtml}
      ${rangeBarHtml("Rango día", dayLow, dayHigh, price)}
      ${rangeBarHtml("Rango 52 sem.", w52Low, w52High, price)}
    `;
  }

  function addToWatchlist(symbol, name = "", group = "Mis símbolos") {
    const sym = symbol.trim().toUpperCase();
    if (!sym) return;
    if (state.watchlist.some((w) => w.symbol === sym)) { showToast(`${sym} ya está en tu lista`); return; }
    const inferredGroup = window.TabFeeds.isCryptoCoinbaseSymbol(sym) ? "Cripto (WS 24/7)" : group;
    state.watchlist.push({ symbol: sym, name: name || sym, group: inferredGroup });
    saveJson(LS.WATCHLIST, state.watchlist);
    renderWatchlist();
    syncFeedSubscriptions();
    refreshWatchlistQuotes();
    showToast("Añadido a Seguimiento", `${sym}${name ? ` (${name})` : ""}`, "success");
  }

  function removeFromWatchlist(symbol) {
    state.watchlist = state.watchlist.filter((w) => w.symbol !== symbol);
    saveJson(LS.WATCHLIST, state.watchlist);
    renderWatchlist();
    syncFeedSubscriptions();
  }

  function openSymbolInActivePane(symbol) {
    const pane = getActivePane();
    if (!pane) return;
    pane.load(symbol, pane.interval, false, "");
    document.querySelectorAll("[data-qrange]").forEach((b) => b.classList.remove("active"));
    syncToolbarFromActivePane();
    syncFeedSubscriptions();
    savePrefs();
  }

  // ============ FEEDS & POLLING ============
  function getAllTrackedSymbols() {
    const syms = new Set();
    state.watchlist.forEach((w) => syms.add(w.symbol));
    state.panes.forEach((p) => syms.add(p.symbol));
    state.alerts.filter((a) => a.active).forEach((a) => syms.add(a.symbol));
    return [...syms];
  }

  function syncFeedSubscriptions() {
    const all = getAllTrackedSymbols();
    window.TabFeeds.coinbase.setSymbols(all);
    window.TabFeeds.finnhub.setSymbols(all);
  }

  async function refreshWatchlistQuotes() {
    if (document.hidden || state.prefs.pollPaused) return;
    const all = getAllTrackedSymbols();
    if (all.length === 0) return;
    try {
      const quotes = await window.TabFeeds.fetchQuotes(all);
      for (const [sym, q] of Object.entries(quotes)) {
        const existing = state.quotes.get(sym);
        if (existing && existing.source === "coinbase_ws" && state.coinbaseStatus === "connected") continue;
        const prevPrice = existing?.price;
        state.quotes.set(sym, { ...existing, ...q });
        const flash = (typeof prevPrice === "number" && typeof q.price === "number" && prevPrice !== q.price)
          ? (q.price > prevPrice ? 1 : -1) : null;
        renderWatchlistRow(sym, null, flash);
        if (typeof q.price === "number") checkPriceAlerts(sym, q.price);
      }
      renderMarketDetailsStrip();
    } catch (_) {}
  }

  async function pollActiveNonCryptoPanes() {
    if (document.hidden || state.prefs.pollPaused) return;
    const isStatic = window.TabFeeds.getModeSync() === "static";
    for (const pane of state.panes) {
      if (pane.replay.active) continue;
      if (window.TabFeeds.isCryptoCoinbaseSymbol(pane.symbol) && state.coinbaseStatus === "connected") continue;
      if (window.TabFeeds.isUsEquityFinnhubSymbol(pane.symbol) && state.finnhubStatus === "connected") continue;
      if (isStatic && pane.meta?.marketState === "CLOSED") continue;
      pane.load(pane.symbol, pane.interval, true, pane.range);
    }
  }

  function restartPollTimers() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    if (state.quoteTimer) clearInterval(state.quoteTimer);
    state.pollTimer = null;
    state.quoteTimer = null;
    if (state.prefs.pollPaused || state.prefs.pollMs <= 0) { updateLiveStatusBadge(); return; }
    const isStatic = window.TabFeeds.getModeSync() === "static";
    const baseMs = Math.max(3000, Number(state.prefs.pollMs) || 5000);
    const paneMs = isStatic ? Math.max(15000, baseMs) : baseMs;
    const quoteMs = isStatic ? Math.max(30000, baseMs * 4) : Math.max(8000, baseMs * 2);
    state.pollTimer = setInterval(pollActiveNonCryptoPanes, paneMs);
    state.quoteTimer = setInterval(refreshWatchlistQuotes, quoteMs);
    updateLiveStatusBadge();
  }

  function handleLiveWsTick(tick) {
    const prev = state.quotes.get(tick.symbol);
    const prevPrice = prev?.price;
    state.quotes.set(tick.symbol, {
      ...(prev || {}),
      symbol: tick.symbol,
      price: tick.price,
      bid: tick.bid ?? prev?.bid ?? null,
      ask: tick.ask ?? prev?.ask ?? null,
      spread: tick.spread ?? prev?.spread ?? null,
      change: tick.change ?? prev?.change ?? null,
      changePct: tick.changePct ?? prev?.changePct ?? null,
      lastTime: tick.time,
      source: tick.source,
    });
    const flash = (typeof prevPrice === "number" && prevPrice !== tick.price) ? (tick.price > prevPrice ? 1 : -1) : null;
    renderWatchlistRow(tick.symbol, null, flash);
    for (const pane of state.panes) {
      if (pane.symbol === tick.symbol) pane.applyLiveTick(tick);
    }
    if (getActivePane()?.symbol === tick.symbol) renderMarketDetailsStrip();
    checkPriceAlerts(tick.symbol, tick.price);
  }

  // ============ INDICATORS (UNLIMITED) ============
  function applyIndicatorsToAllPanes() {
    saveJson(LS.INDICATORS, state.indicators);
    for (const pane of state.panes) pane.setIndicators(state.indicators);
    $("ind-count-badge").textContent = String(state.indicators.filter((i) => i.enabled !== false).length);
    renderIndicatorsModalList();
  }

  function addIndicator(ind) {
    const entry = { id: `ind_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, enabled: true, ...ind };
    state.indicators.push(entry);
    applyIndicatorsToAllPanes();
    showToast("Indicador añadido", describeIndicator(entry), "success");
  }

  function removeIndicator(id) {
    state.indicators = state.indicators.filter((i) => i.id !== id);
    applyIndicatorsToAllPanes();
  }

  function toggleIndicator(id) {
    const item = state.indicators.find((i) => i.id === id);
    if (!item) return;
    item.enabled = item.enabled === false;
    applyIndicatorsToAllPanes();
  }

  function editIndicatorInline(id) {
    const item = state.indicators.find((i) => i.id === id);
    if (!item) return;
    const curPeriod = item.period || 14;
    const res = window.prompt(`Nuevo período para ${describeIndicator(item)}:`, String(curPeriod));
    if (res === null) return;
    const num = parseInt(res, 10);
    if (Number.isFinite(num) && num >= 2 && num <= 500) {
      item.period = num;
      applyIndicatorsToAllPanes();
      showToast("Indicador actualizado", describeIndicator(item), "success");
    }
  }

  function describeIndicator(ind) {
    switch (ind.type) {
      case "sma": return `SMA (${ind.period || 20})`;
      case "ema": return `EMA (${ind.period || 21})`;
      case "bb": return `Bandas de Bollinger (${ind.period || 20}, ${ind.mult || 2})`;
      case "vwap": return "VWAP (intradía)";
      case "supertrend": return `SuperTrend (${ind.period || 10}, ${ind.mult || 3})`;
      case "donchian": return `Canal de Donchian (${ind.period || 20})`;
      case "volume": return "Volumen";
      case "rsi": return `RSI (${ind.period || 14})`;
      case "macd": return `MACD (${ind.fast || 12}, ${ind.slow || 26}, ${ind.signal || 9})`;
      default: return ind.type;
    }
  }

  function renderIndicatorsModalList() {
    const host = $("active-indicators-list");
    if (!host) return;
    if (state.indicators.length === 0) {
      host.innerHTML = `<div class="empty-hint">No hay indicadores activos. Añade tantos como quieras sin límite.</div>`;
      return;
    }
    host.innerHTML = state.indicators.map((ind) => `
      <div class="ind-active-row ${ind.enabled === false ? "muted" : ""}">
        <div class="ind-active-left">
          <span class="ind-color-dot" style="background:${ind.color || "#2962ff"}"></span>
          <span>${describeIndicator(ind)}</span>
        </div>
        <div class="ind-active-actions">
          <button class="mini-btn" data-ind-toggle="${ind.id}">${ind.enabled === false ? "Mostrar" : "Ocultar"}</button>
          <button class="mini-btn danger" data-ind-del="${ind.id}">Quitar</button>
        </div>
      </div>
    `).join("");
    host.querySelectorAll("[data-ind-toggle]").forEach((b) => b.addEventListener("click", () => toggleIndicator(b.getAttribute("data-ind-toggle"))));
    host.querySelectorAll("[data-ind-del]").forEach((b) => b.addEventListener("click", () => removeIndicator(b.getAttribute("data-ind-del"))));
  }

  // ============ PRICE ALERTS ============
  function checkPriceAlerts(symbol, price) {
    if (!Number.isFinite(price)) return;
    const prevPrice = state.lastPriceBySym.get(symbol);
    state.lastPriceBySym.set(symbol, price);

    let changed = false;
    for (const a of state.alerts) {
      if (!a.active || a.symbol !== symbol) continue;
      let hit = false;
      if (a.condition === "above") hit = prevPrice !== undefined ? (prevPrice < a.target && price >= a.target) || price >= a.target : price >= a.target;
      else if (a.condition === "below") hit = prevPrice !== undefined ? (prevPrice > a.target && price <= a.target) || price <= a.target : price <= a.target;

      if (hit) {
        a.active = false;
        a.triggeredAt = Date.now();
        a.triggeredPrice = price;
        changed = true;
        playAlertBeep();
        const msg = `${a.symbol} ${a.condition === "above" ? "superó" : "bajó de"} ${formatPrice(a.target)} (ahora ${formatPrice(price)})${a.note ? ` — ${a.note}` : ""}`;
        showToast("🔔 Alerta de precio", msg, "alert");
        if ("Notification" in window && Notification.permission === "granted") {
          try { new Notification(`FreeView: ${a.symbol}`, { body: msg }); } catch (_) {}
        }
      }
    }
    if (changed) { saveJson(LS.ALERTS, state.alerts); renderAlertsPanel(); }
  }

  function createAlert(symbol, condition, target, note = "") {
    const val = parseFloat(target);
    if (!symbol || !Number.isFinite(val) || val <= 0) {
      showToast("Precio inválido", "Introduce un precio objetivo válido", "error");
      return;
    }
    state.alerts.unshift({
      id: `al_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      symbol: symbol.toUpperCase(), condition, target: val, note: note.trim(),
      active: true, createdAt: Date.now(), triggeredAt: null,
    });
    saveJson(LS.ALERTS, state.alerts);
    renderAlertsPanel();
    syncFeedSubscriptions();
    showToast("Alerta creada", `${symbol} ${condition === "above" ? "≥" : "≤"} ${formatPrice(val)}`, "success");
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
  }

  function renderAlertsPanel() {
    const activeCount = state.alerts.filter((a) => a.active).length;
    const badge = $("alerts-count-badge");
    badge.textContent = String(activeCount);
    badge.classList.toggle("hidden", activeCount === 0);

    const list = $("alerts-list");
    if (state.alerts.length === 0) {
      list.innerHTML = `<div class="empty-hint">No tienes alertas creadas. Crea una arriba para recibir aviso sonoro y notificación en vivo.</div>`;
      return;
    }
    list.innerHTML = state.alerts.map((a) => {
      const condTxt = a.condition === "above" ? "Cruza arriba ≥" : "Cruza abajo ≤";
      const statusHtml = a.active
        ? `<span class="al-status active">ACTIVA</span>`
        : `<span class="al-status triggered">DISPARADA ${formatDateTimeShort(Math.floor((a.triggeredAt || Date.now()) / 1000))}</span>`;
      return `
        <div class="al-item ${a.active ? "" : "triggered"}">
          <div class="al-top"><strong>${a.symbol}</strong>${statusHtml}</div>
          <div class="al-desc">${condTxt} <b>${formatPrice(a.target)}</b></div>
          ${a.note ? `<div class="al-note">${a.note}</div>` : ""}
          <div class="al-actions">
            ${!a.active ? `<button class="mini-btn" data-al-rearm="${a.id}">Reactivar</button>` : ""}
            <button class="mini-btn danger" data-al-del="${a.id}">Eliminar</button>
          </div>
        </div>
      `;
    }).join("");
    list.querySelectorAll("[data-al-del]").forEach((b) => b.addEventListener("click", () => {
      state.alerts = state.alerts.filter((a) => a.id !== b.getAttribute("data-al-del"));
      saveJson(LS.ALERTS, state.alerts); renderAlertsPanel();
    }));
    list.querySelectorAll("[data-al-rearm]").forEach((b) => b.addEventListener("click", () => {
      const item = state.alerts.find((a) => a.id === b.getAttribute("data-al-rearm"));
      if (item) { item.active = true; item.triggeredAt = null; saveJson(LS.ALERTS, state.alerts); renderAlertsPanel(); }
    }));
  }

  // ============ DRAWING TOOLS ============
  function setDrawingTool(tool) {
    state.activeTool = tool;
    for (const pane of state.panes) pane.setTool(tool);
    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tool") === tool);
    });
  }

  function setDrawColor(color) {
    state.prefs.drawColor = color;
    for (const pane of state.panes) pane.setDrawColor(color);
    $("draw-color-dot").style.background = color;
    document.querySelectorAll("[data-draw-color]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-draw-color") === color);
    });
    savePrefs();
  }

  // ============ SEARCH / COMPARE MODAL ============
  let searchDebounce = null;
  function openModal(id) {
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    $(id)?.classList.remove("hidden");
  }
  function closeAllModals() {
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
  }

  function openSearchModal(mode = "open") {
    state.searchMode = mode;
    $("modal-search-title").textContent = mode === "compare"
      ? "Comparar o superponer símbolo (+)"
      : "Buscar símbolo global";
    openModal("modal-search");
    const inp = $("search-input");
    inp.value = "";
    runSymbolSearch("");
    setTimeout(() => inp.focus(), 30);
  }

  async function runSymbolSearch(query) {
    const host = $("search-results");
    const q = (query || "").trim();

    if (!q) {
      host.innerHTML = state.watchlist.map((w) => `
        <div class="search-row" data-pick-sym="${w.symbol}">
          <div><strong class="sr-sym">${w.symbol}</strong><span class="sr-name">${w.name}</span></div>
          <div class="sr-meta"><span class="sr-tag">${w.group}</span></div>
        </div>
      `).join("");
      bindSearchRows(host);
      return;
    }

    host.innerHTML = `<div class="empty-hint">Buscando "${q}" en mercados globales…</div>`;
    try {
      const results = await window.TabFeeds.searchSymbols(q);
      if (results.length === 0) {
        host.innerHTML = `<div class="empty-hint">Sin resultados para "${q}". Pulsa Enter para abrir el ticker exacto.</div>`;
        return;
      }
      host.innerHTML = results.map((r) => `
        <div class="search-row" data-pick-sym="${r.symbol}">
          <div><strong class="sr-sym">${r.symbol}</strong><span class="sr-name">${r.name}</span></div>
          <div class="sr-meta">
            <span class="sr-tag">${r.typeDisp || r.type}</span>
            <span class="sr-exch">${r.exchange}</span>
            ${state.searchMode === "open" ? `<button class="mini-btn sr-add" data-add-sym="${r.symbol}" data-add-name="${(r.name || "").replace(/"/g, "&quot;")}" title="Añadir a Seguimiento">+ Lista</button>` : ""}
          </div>
        </div>
      `).join("");
      bindSearchRows(host);
    } catch (err) {
      host.innerHTML = `<div class="empty-hint">Error en la búsqueda: ${err.message}</div>`;
    }
  }

  function bindSearchRows(host) {
    host.querySelectorAll("[data-pick-sym]").forEach((row) => {
      row.addEventListener("click", async (e) => {
        if (e.target.closest("[data-add-sym]")) return;
        const sym = row.getAttribute("data-pick-sym");
        closeAllModals();
        if (state.searchMode === "compare") {
          const ok = await getActivePane()?.addCompareSymbol(sym);
          if (ok) {
            syncToolbarFromActivePane();
            showToast("Comparación añadida", `Superpuesto ${sym} en escala %`, "success");
          }
        } else {
          openSymbolInActivePane(sym);
        }
      });
    });
    host.querySelectorAll("[data-add-sym]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        addToWatchlist(btn.getAttribute("data-add-sym"), btn.getAttribute("data-add-name") || "");
      });
    });
  }

  // ============ SIDEBAR & BACKUP ============
  function toggleSidebar(force) {
    const sb = $("right-sidebar");
    const open = typeof force === "boolean" ? force : sb.classList.contains("collapsed");
    sb.classList.toggle("collapsed", !open);
    state.prefs.sidebarOpen = open;
    savePrefs();
    setTimeout(() => state.panes.forEach((p) => p.resize()), 50);
  }

  function switchSidebarTab(tab) {
    document.querySelectorAll("[data-sb-tab]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-sb-tab") === tab));
    $("sb-panel-watchlist").classList.toggle("hidden", tab !== "watchlist");
    $("sb-panel-alerts").classList.toggle("hidden", tab !== "alerts");
  }

  function exportBackup() {
    const payload = {
      version: 1, app: "FreeView", exportedAt: new Date().toISOString(),
      watchlist: state.watchlist, indicators: state.indicators, alerts: state.alerts,
      prefs: state.prefs, drawings: window.TabDrawings.loadAllDrawings(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `freeview-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Copia exportada", "Archivo JSON descargado con tus dibujos, lista e indicadores.", "success");
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || "{}"));
        if (Array.isArray(data.watchlist)) { state.watchlist = data.watchlist; saveJson(LS.WATCHLIST, state.watchlist); }
        if (Array.isArray(data.indicators)) { state.indicators = data.indicators; saveJson(LS.INDICATORS, state.indicators); }
        if (Array.isArray(data.alerts)) { state.alerts = data.alerts; saveJson(LS.ALERTS, state.alerts); }
        if (data.drawings && typeof data.drawings === "object") window.TabDrawings.saveAllDrawings(data.drawings);
        if (data.prefs && typeof data.prefs === "object") { state.prefs = { ...state.prefs, ...data.prefs }; savePrefs(); }
        renderWatchlist(); renderAlertsPanel(); buildLayout(state.prefs.layout || "1");
        closeAllModals();
        showToast("Copia importada", "Dibujos, indicadores y lista restaurados.", "success");
      } catch (_) {
        showToast("Error al importar", "El archivo JSON no es válido.", "error");
      }
    };
    reader.readAsText(file);
  }

  // ============ BIND ALL CONTROLS ============
  function bindUI() {
    $("btn-symbol-search").addEventListener("click", () => openSearchModal("open"));
    $("btn-compare-symbol").addEventListener("click", () => openSearchModal("compare"));

    $("search-input").addEventListener("input", (e) => {
      clearTimeout(searchDebounce);
      const val = e.target.value;
      searchDebounce = setTimeout(() => runSymbolSearch(val), 220);
    });
    $("search-input").addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        const firstRow = $("search-results").querySelector("[data-pick-sym]");
        if (firstRow) firstRow.click();
        else if (e.target.value.trim()) {
          const sym = e.target.value.trim().toUpperCase();
          closeAllModals();
          if (state.searchMode === "compare") {
            await getActivePane()?.addCompareSymbol(sym);
            syncToolbarFromActivePane();
          } else openSymbolInActivePane(sym);
        }
      }
    });

    // Timeframes
    document.querySelectorAll("[data-interval]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const iv = btn.getAttribute("data-interval");
        const pane = getActivePane();
        if (!pane) return;
        document.querySelectorAll("[data-qrange]").forEach((b) => b.classList.remove("active"));
        pane.load(pane.symbol, iv, false, "");
        syncToolbarFromActivePane();
        savePrefs();
      });
    });

    // Bottom bar quick ranges (1D, 5D, 1M, 3M, 6M, YTD, 1A, 5A, Todo)
    document.querySelectorAll("[data-qrange]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-qrange");
        const cfg = QUICK_RANGES[key];
        const pane = getActivePane();
        if (!cfg || !pane) return;
        document.querySelectorAll("[data-qrange]").forEach((b) => b.classList.toggle("active", b === btn));
        pane.load(pane.symbol, cfg.interval, false, cfg.range);
        syncToolbarFromActivePane();
        savePrefs();
      });
    });

    // Chart type
    $("chart-type-select").addEventListener("change", (e) => {
      getActivePane()?.setChartType(e.target.value);
      savePrefs();
    });

    // Indicators modal
    $("btn-indicators").addEventListener("click", () => {
      renderIndicatorsModalList();
      openModal("modal-indicators");
    });
    document.querySelectorAll("[data-quick-ind]").forEach((btn) => {
      btn.addEventListener("click", () => addIndicator(JSON.parse(btn.getAttribute("data-quick-ind"))));
    });
    $("custom-ind-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const type = $("cind-type").value;
      const period = parseInt($("cind-period").value, 10) || 20;
      const mult = parseFloat($("cind-mult").value) || 2;
      const color = $("cind-color").value || "#2962ff";
      const cfg = { type, color };
      if (["sma", "ema", "donchian"].includes(type)) cfg.period = period;
      else if (["bb", "supertrend"].includes(type)) { cfg.period = period; cfg.mult = mult; }
      else if (type === "rsi") { cfg.period = period; cfg.smaPeriod = 14; }
      else if (type === "macd") { cfg.fast = 12; cfg.slow = 26; cfg.signal = 9; }
      addIndicator(cfg);
    });

    // Bar Replay
    $("btn-replay").addEventListener("click", () => {
      getActivePane()?.toggleReplay();
      syncToolbarFromActivePane();
    });

    // Top bar Undo / Redo
    $("btn-top-undo").addEventListener("click", () => getActivePane()?.undoDrawing());
    $("btn-top-redo").addEventListener("click", () => getActivePane()?.redoDrawing());

    // Multi-chart layout
    document.querySelectorAll("[data-layout]").forEach((btn) => {
      btn.addEventListener("click", () => buildLayout(btn.getAttribute("data-layout")));
    });

    // Bottom-right scale toggles (%, log, auto)
    $("btn-scale-auto").addEventListener("click", () => getActivePane()?.autoScale());
    $("btn-scale-log").addEventListener("click", () => {
      const pane = getActivePane();
      if (!pane) return;
      pane.setScaleMode(pane.scaleMode === "log" ? "normal" : "log");
      syncToolbarFromActivePane();
      savePrefs();
    });
    $("btn-scale-pct").addEventListener("click", () => {
      const pane = getActivePane();
      if (!pane) return;
      pane.setScaleMode(pane.scaleMode === "pct" ? "normal" : "pct");
      syncToolbarFromActivePane();
      savePrefs();
    });

    // Screenshot PNG & Fullscreen
    $("btn-screenshot").addEventListener("click", () => {
      const pane = getActivePane();
      if (!pane) return;
      try {
        const url = pane.exportScreenshotDataUrl();
        const a = document.createElement("a");
        a.href = url;
        a.download = `FreeView-${pane.symbol}-${pane.interval}.png`;
        a.click();
        showToast("Captura guardada", `${pane.symbol} (${pane.interval.toUpperCase()}) descargada como PNG`, "success");
      } catch (err) {
        showToast("Error en captura", err.message, "error");
      }
    });

    $("btn-fullscreen").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    // Pause / Resume live polling
    $("btn-poll-toggle").addEventListener("click", () => {
      state.prefs.pollPaused = !state.prefs.pollPaused;
      $("btn-poll-toggle").textContent = state.prefs.pollPaused ? "▶" : "⏸";
      savePrefs();
      restartPollTimers();
    });

    // Alerts & Sidebar
    $("btn-alerts-header").addEventListener("click", () => { toggleSidebar(true); switchSidebarTab("alerts"); });
    $("btn-sidebar-toggle").addEventListener("click", () => toggleSidebar());
    document.querySelectorAll("[data-sb-tab]").forEach((b) => b.addEventListener("click", () => switchSidebarTab(b.getAttribute("data-sb-tab"))));
    $("btn-wl-add").addEventListener("click", () => openSearchModal("open"));

    $("alert-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const pane = getActivePane();
      if (!pane) return;
      createAlert(pane.symbol, $("alert-cond-select").value, $("alert-price-input").value, $("alert-note-input").value);
      $("alert-price-input").value = "";
      $("alert-note-input").value = "";
    });

    // Left drawing rail
    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.getAttribute("data-tool");
        setDrawingTool(state.activeTool === t && t !== "cursor" ? "cursor" : t);
      });
    });

    $("btn-draw-color").addEventListener("click", (e) => {
      e.stopPropagation();
      $("draw-color-popover").classList.toggle("hidden");
    });
    document.querySelectorAll("[data-draw-color]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        setDrawColor(btn.getAttribute("data-draw-color"));
        $("draw-color-popover").classList.add("hidden");
      });
    });
    document.addEventListener("click", () => $("draw-color-popover").classList.add("hidden"));

    $("btn-draw-magnet").addEventListener("click", () => {
      state.prefs.magnet = !state.prefs.magnet;
      $("btn-draw-magnet").classList.toggle("active", state.prefs.magnet);
      state.panes.forEach((p) => p.setMagnet(state.prefs.magnet));
      savePrefs();
    });

    $("btn-draw-lock").addEventListener("click", () => {
      state.prefs.drawLocked = !state.prefs.drawLocked;
      $("btn-draw-lock").classList.toggle("active", state.prefs.drawLocked);
      state.panes.forEach((p) => p.setDrawLocked(state.prefs.drawLocked));
      savePrefs();
    });

    $("btn-draw-hide").addEventListener("click", () => {
      state.prefs.drawHidden = !state.prefs.drawHidden;
      $("btn-draw-hide").classList.toggle("active", state.prefs.drawHidden);
      state.panes.forEach((p) => p.setDrawHidden(state.prefs.drawHidden));
      savePrefs();
    });

    $("btn-draw-clear").addEventListener("click", () => {
      const pane = getActivePane();
      if (!pane) return;
      pane.drawingLayer?.clearSymbol();
      showToast("Dibujos borrados", `Se limpiaron los dibujos de ${pane.symbol}`);
    });

    // Settings modal
    $("btn-settings").addEventListener("click", () => {
      $("finnhub-key-input").value = window.TabFeeds.finnhub.apiKey || "";
      const proxyInput = $("custom-proxy-input");
      if (proxyInput) proxyInput.value = window.TabFeeds.getCustomBackendUrl() || "";
      $("poll-interval-select").value = String(state.prefs.pollMs || 5000);
      updateFinnhubStatusText();
      updateDataModeStatusText();
      openModal("modal-settings");
    });
    $("btn-save-settings").addEventListener("click", () => {
      const key = $("finnhub-key-input").value.trim();
      const prevProxy = window.TabFeeds.getCustomBackendUrl() || "";
      const proxyUrl = ($("custom-proxy-input")?.value || "").trim();
      window.TabFeeds.finnhub.saveKey(key);
      if (proxyUrl !== prevProxy) {
        window.TabFeeds.saveCustomBackendUrl(proxyUrl);
      }
      state.prefs.pollMs = parseInt($("poll-interval-select").value, 10) || 0;
      state.prefs.pollPaused = state.prefs.pollMs === 0;
      savePrefs();
      syncFeedSubscriptions();
      restartPollTimers();
      updateFinnhubStatusText();
      updateDataModeStatusText();
      closeAllModals();
      if (proxyUrl !== prevProxy) {
        refreshWatchlistQuotes();
        state.panes.forEach((p) => p.load(p.symbol, p.interval, false, p.range));
      }
      showToast("Ajustes guardados", key || proxyUrl ? "Configuración guardada localmente." : "Preferencias actualizadas.", "success");
    });

    $("btn-export-backup").addEventListener("click", exportBackup);
    $("btn-import-backup").addEventListener("click", () => $("import-file-input").click());
    $("import-file-input").addEventListener("change", (e) => {
      if (e.target.files?.[0]) importBackup(e.target.files[0]);
      e.target.value = "";
    });
    $("btn-reset-watchlist").addEventListener("click", () => {
      state.watchlist = structuredClone(DEFAULT_WATCHLIST);
      saveJson(LS.WATCHLIST, state.watchlist);
      renderWatchlist(); syncFeedSubscriptions(); refreshWatchlistQuotes();
      showToast("Lista restablecida");
    });

    document.querySelectorAll("[data-close-modal]").forEach((btn) => btn.addEventListener("click", closeAllModals));
    document.querySelectorAll(".modal-backdrop").forEach((bd) => bd.addEventListener("click", (e) => { if (e.target === bd) closeAllModals(); }));

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      const inInput = tag === "input" || tag === "textarea" || tag === "select";
      if (e.key === "Escape") { closeAllModals(); setDrawingTool("cursor"); return; }
      if (inInput) return;

      const k = e.key.toLowerCase();
      if (e.key === "/") { e.preventDefault(); openSearchModal("open"); }
      else if (k === "i") { e.preventDefault(); $("btn-indicators").click(); }
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === "z") { e.preventDefault(); getActivePane()?.redoDrawing(); }
      else if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); getActivePane()?.undoDrawing(); }
      else if (k === "t") setDrawingTool("trendline");
      else if (k === "h") setDrawingTool("hline");
      else if (k === "c") setDrawingTool("channel");
      else if (k === "r") setDrawingTool("rect");
      else if (k === "f") setDrawingTool("fib");
      else if (k === "l") setDrawingTool("long");
      else if (k === "s") setDrawingTool("short");
      else if (k === "x") setDrawingTool("text");
      else if (k === "m") setDrawingTool("measure");
    });

    // Auto-collapse right sidebar cleanly when entering narrow/mobile viewport
    window.addEventListener("resize", () => {
      if (window.innerWidth <= 900) {
        $("right-sidebar").classList.add("collapsed");
      }
      state.panes.forEach((p) => p.resize());
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !state.prefs.pollPaused) {
        refreshWatchlistQuotes();
        pollActiveNonCryptoPanes();
      }
    });
  }

  function updateFinnhubStatusText() {
    const el = $("finnhub-status-text");
    if (!el) return;
    const labels = {
      connected: "● Conectado (ticks en vivo USA activos)",
      connecting: "◌ Conectando a Finnhub…",
      disconnected: "○ Desconectado",
      error: "✕ Error de conexión o clave inválida",
      unconfigured: "Sin configurar (opcional — acciones ya cargan en vivo vía Yahoo)",
    };
    el.textContent = labels[state.finnhubStatus] || state.finnhubStatus;
  }

  function updateDataModeStatusText() {
    const el = $("data-mode-status");
    if (!el) return;
    const mode = window.TabFeeds.getModeSync();
    const custom = window.TabFeeds.getCustomBackendUrl();
    if (mode === "custom") {
      el.textContent = `● Servidor propio activo (${custom})`;
    } else if (mode === "server") {
      el.textContent = "● Servidor local / Worker activo (/api/*)";
    } else {
      el.textContent = "● Modo GitHub Pages / estático (cripto 100 % directo · acciones vía puente CORS público)";
    }
  }

  function init() {
    bindUI();
    $("draw-color-dot").style.background = state.prefs.drawColor;
    $("btn-draw-magnet").classList.toggle("active", Boolean(state.prefs.magnet));
    $("btn-draw-lock").classList.toggle("active", Boolean(state.prefs.drawLocked));
    $("btn-draw-hide").classList.toggle("active", Boolean(state.prefs.drawHidden));
    $("btn-poll-toggle").textContent = state.prefs.pollPaused ? "▶" : "⏸";
    if (window.innerWidth <= 900 || !state.prefs.sidebarOpen) {
      $("right-sidebar").classList.add("collapsed");
    }

    renderWatchlist();
    renderAlertsPanel();
    updateBottomClock();
    state.clockTimer = setInterval(updateBottomClock, 1000);

    window.TabFeeds.coinbase.onStatus((st) => { state.coinbaseStatus = st; updateLiveStatusBadge(); });
    window.TabFeeds.coinbase.onTick(handleLiveWsTick);
    window.TabFeeds.finnhub.onStatus((st) => { state.finnhubStatus = st; updateLiveStatusBadge(); updateFinnhubStatusText(); });
    window.TabFeeds.finnhub.onTick(handleLiveWsTick);

    buildLayout(state.prefs.layout || "1");
    refreshWatchlistQuotes();
    restartPollTimers();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
