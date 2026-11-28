// TabCharts Pro — Live Market Data Feed Engine
// 1) Cloudflare Worker API (/api/candles, /api/quote, /api/search) for global equities, ETFs, indices, FX, commodities
// 2) Coinbase Exchange WebSocket (wss://ws-feed.exchange.coinbase.com) for 24/7 tick-by-tick crypto
// 3) Optional Finnhub WebSocket (user's own free key in localStorage) for sub-second US stock ticks

window.TabFeeds = (() => {
  const FINNHUB_KEY_STORAGE = "tabcharts_finnhub_key";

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

  async function fetchCandles(symbol, interval = "1d", range = "") {
    const params = new URLSearchParams({ symbol, interval });
    if (range) params.set("range", range);
    const res = await fetch(`/api/candles?${params.toString()}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Error HTTP ${res.status}`);
    }
    return data;
  }

  async function fetchQuotes(symbols) {
    if (!symbols || symbols.length === 0) return {};
    const params = new URLSearchParams({ symbols: symbols.join(",") });
    const res = await fetch(`/api/quote?${params.toString()}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Error HTTP ${res.status}`);
    }
    return data.quotes || {};
  }

  async function searchSymbols(query) {
    if (!query || !query.trim()) return [];
    const params = new URLSearchParams({ q: query.trim() });
    const res = await fetch(`/api/search?${params.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.ok) return [];
    return data.results || [];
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

      this.ws.onerror = () => {
        // onclose will trigger reconnect
      };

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
        this.connect();
      }, delay);
    }

    getLatest(symbol) {
      return this.latest.get((symbol || "").toUpperCase()) || null;
    }
  }

  class FinnhubFeed {
    constructor() {
      this.ws = null;
      this.apiKey = this.loadKey();
      this.subscribed = new Set();
      this.listeners = new Set();
      this.statusListeners = new Set();
      this.status = this.apiKey ? "disconnected" : "unconfigured";
      this._timer = null;
      this.reconnectDelay = 2000;
    }

    loadKey() {
      try { return (localStorage.getItem(FINNHUB_KEY_STORAGE) || "").trim(); } catch (_) { return ""; }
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
      const next = new Set(symbols.map((s) => s.toUpperCase()).filter(isUsEquityFinnhubSymbol));
      const toAdd = [...next].filter((s) => !this.subscribed.has(s));
      const toRemove = [...this.subscribed].filter((s) => !next.has(s));
      this.subscribed = next;

      if (!this.apiKey) return;
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
        if (this.subscribed.size > 0) this.connect();
        return;
      }
      if (this.ws.readyState === WebSocket.OPEN) {
        for (const s of toRemove) this.ws.send(JSON.stringify({ type: "unsubscribe", symbol: s }));
        for (const s of toAdd) this.ws.send(JSON.stringify({ type: "subscribe", symbol: s }));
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
          // Use latest trade per symbol in batch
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

  return {
    isCryptoCoinbaseSymbol,
    isUsEquityFinnhubSymbol,
    fetchCandles,
    fetchQuotes,
    searchSymbols,
    coinbase: new CoinbaseFeed(),
    finnhub: new FinnhubFeed(),
  };
})();
