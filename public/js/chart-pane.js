// FreeView — 1:1 TradingView Supercharts Chart Pane
window.TabChartPane = (() => {
  const INTERVAL_SECONDS = {
    "1m": 60, "2m": 120, "5m": 300, "15m": 900, "30m": 1800,
    "1h": 3600, "4h": 14400, "1d": 86400, "1wk": 604800, "1mo": 2592000,
  };

  const COMPARE_COLORS = ["#ff9800", "#e040fb", "#00bcd4", "#ffeb3b", "#ff5252"];

  function isIntraday(interval) {
    return ["1m", "2m", "5m", "15m", "30m", "1h", "4h"].includes(interval);
  }

  function formatPrice(p) {
    if (p === null || p === undefined || !Number.isFinite(p)) return "—";
    const abs = Math.abs(p);
    if (abs >= 1000) return p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (abs >= 1) return p.toFixed(2);
    if (abs >= 0.01) return p.toFixed(4);
    return p.toFixed(6);
  }

  function formatVol(v) {
    if (!Number.isFinite(v) || v <= 0) return "0";
    if (v >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return Math.round(v).toString();
  }

  function getPriceFormat(candles) {
    if (!candles || candles.length === 0) return { type: "price", precision: 2, minMove: 0.01 };
    const last = candles[candles.length - 1].close;
    const abs = Math.abs(last);
    if (abs < 0.01) return { type: "price", precision: 6, minMove: 0.000001 };
    if (abs < 2) return { type: "price", precision: 4, minMove: 0.0001 };
    return { type: "price", precision: 2, minMove: 0.01 };
  }

  const CHART_BASE_OPTS = {
    layout: {
      background: { type: "solid", color: "#131722" },
      textColor: "#b2b5be",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', 'Inter', Roboto, sans-serif",
      fontSize: 11.5,
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: "rgba(42, 46, 57, 0.52)" },
      horzLines: { color: "rgba(42, 46, 57, 0.52)" },
    },
    crosshair: {
      mode: 0,
      vertLine: { color: "rgba(178, 181, 190, 0.45)", width: 1, style: 2, labelBackgroundColor: "#2962ff" },
      horzLine: { color: "rgba(178, 181, 190, 0.45)", width: 1, style: 2, labelBackgroundColor: "#2962ff" },
    },
    rightPriceScale: {
      borderColor: "#2a2e39",
      scaleMargins: { top: 0.08, bottom: 0.2 },
    },
    timeScale: {
      borderColor: "#2a2e39",
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 8,
      barSpacing: 8,
    },
  };

  class ChartPane {
    constructor(containerEl, opts = {}) {
      this.id = opts.id || "pane-0";
      this.container = containerEl;
      this.symbol = opts.symbol || "NVDA";
      this.interval = opts.interval || "1d";
      this.range = opts.range || "";
      this.chartType = opts.chartType || "candles";
      this.scaleMode = opts.scaleMode || "normal";
      this.indicators = opts.indicators || [];
      this.onActivate = opts.onActivate || (() => {});
      this.onMetaUpdate = opts.onMetaUpdate || (() => {});
      this.onToggleIndicator = opts.onToggleIndicator || (() => {});
      this.onEditIndicator = opts.onEditIndicator || (() => {});
      this.onRemoveIndicator = opts.onRemoveIndicator || (() => {});
      this.onDrawingDone = opts.onDrawingDone || (() => {});

      this.meta = null;
      this.fullCandles = [];
      this.visibleCandles = [];
      this.chart = null;
      this.mainSeries = null;
      this.volumeSeries = null;
      this.overlaySeries = [];
      this.compareItems = []; // [{ symbol, color, candles, series }]
      this._preCompareScale = null;
      this.subPanes = [];
      this.drawingLayer = null;
      this._syncingRange = false;
      this._loadSeq = 0;
      this._resizeObserver = null;
      this._lastHoverBar = null;
      this._backfill = { inFlight: false, exhausted: false, lastAt: 0 };

      this.replay = { active: false, selecting: false, playing: false, index: -1, speed: 1, timer: null };

      this._buildDOM();
      this._initMainChart();
      this._initResizeObserver();
    }

    _buildDOM() {
      this.container.innerHTML = "";
      this.container.classList.add("chart-pane");
      this.container.dataset.paneId = this.id;
      this.container.addEventListener("mousedown", () => this.onActivate(this));

      this.mainWrap = document.createElement("div");
      this.mainWrap.className = "pane-main-wrap";

      this.chartHost = document.createElement("div");
      this.chartHost.className = "pane-chart-host";

      this.drawCanvas = document.createElement("canvas");
      this.drawCanvas.className = "pane-draw-canvas";

      this.legendEl = document.createElement("div");
      this.legendEl.className = "pane-legend";

      this.replayBar = document.createElement("div");
      this.replayBar.className = "pane-replay-bar hidden";

      this.loadingEl = document.createElement("div");
      this.loadingEl.className = "pane-loading hidden";
      this.loadingEl.innerHTML = `<span class="spinner"></span><span>Cargando datos reales…</span>`;

      this.errorEl = document.createElement("div");
      this.errorEl.className = "pane-error hidden";

      this.mainWrap.appendChild(this.chartHost);
      this.mainWrap.appendChild(this.drawCanvas);
      this.mainWrap.appendChild(this.legendEl);
      this.mainWrap.appendChild(this.replayBar);
      this.mainWrap.appendChild(this.loadingEl);
      this.mainWrap.appendChild(this.errorEl);

      this.subPanesHost = document.createElement("div");
      this.subPanesHost.className = "pane-subpanes-host";

      this.container.appendChild(this.mainWrap);
      this.container.appendChild(this.subPanesHost);
    }

    _initMainChart() {
      const LWC = window.LightweightCharts;
      this.chart = LWC.createChart(this.chartHost, {
        ...CHART_BASE_OPTS,
        width: Math.max(200, this.chartHost.clientWidth || 600),
        height: Math.max(180, this.chartHost.clientHeight || 400),
      });

      this.drawingLayer = new window.TabDrawings.DrawingLayer(
        this.drawCanvas,
        () => ({ chart: this.chart, series: this.mainSeries, candles: this.visibleCandles, symbol: this.symbol }),
        (_sym, _list, evt) => { if (evt === "done") this.onDrawingDone(); }
      );

      this.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        this.drawingLayer.scheduleRender();
        if (this._syncingRange || !range) return;
        this._syncingRange = true;
        for (const sp of this.subPanes) {
          try { sp.chart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
        }
        this._syncingRange = false;
        this._maybeBackfill(range);
      });

      this.chart.subscribeCrosshairMove((param) => {
        if (!param || !param.time) {
          this._lastHoverBar = null;
          this._renderLegend(null);
          return;
        }
        const bar = this.visibleCandles.find((c) => c.time === param.time);
        if (bar) {
          this._lastHoverBar = bar;
          this._renderLegend(bar);
        }
      });

      this.chart.subscribeClick((param) => {
        if (!this.replay.active || !this.replay.selecting || !param || !param.time) return;
        const idx = this.fullCandles.findIndex((c) => c.time === param.time);
        if (idx >= 5) {
          this.replay.selecting = false;
          this.replay.index = idx;
          this._applyReplaySlice(true);
          this._renderReplayBar();
        }
      });
    }

    _initResizeObserver() {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.container);
    }

    resize() {
      if (!this.chart) return;
      const w = Math.max(120, this.chartHost.clientWidth);
      const h = Math.max(120, this.chartHost.clientHeight);
      this.chart.applyOptions({ width: w, height: h });
      this.drawingLayer.resize(w, h);
      for (const sp of this.subPanes) {
        const sw = Math.max(120, sp.hostEl.clientWidth);
        const sh = Math.max(70, sp.hostEl.clientHeight);
        sp.chart.applyOptions({ width: sw, height: sh });
      }
    }

    setActiveVisual(isActive) { this.container.classList.toggle("active", Boolean(isActive)); }
    setTool(tool) { this.drawingLayer?.setTool(tool); }
    setDrawColor(color) { this.drawingLayer?.setColor(color); }
    setMagnet(enabled) { this.drawingLayer?.setMagnet(enabled); }
    setDrawLocked(locked) { this.drawingLayer?.setLocked(locked); }
    setDrawHidden(hidden) { this.drawingLayer?.setHidden(hidden); }
    undoDrawing() { return this.drawingLayer?.undoLast(); }
    redoDrawing() { return this.drawingLayer?.redoLast(); }

    setIndicators(indicators) {
      this.indicators = Array.isArray(indicators) ? indicators : [];
      this._rebuildSeries(false);
    }

    setChartType(type) {
      this.chartType = type;
      this._rebuildSeries(false);
    }

    setScaleMode(mode) {
      this.scaleMode = mode;
      const LWC = window.LightweightCharts;
      let pm = LWC.PriceScaleMode.Normal;
      if (mode === "log") pm = LWC.PriceScaleMode.Logarithmic;
      else if (mode === "pct") pm = LWC.PriceScaleMode.Percentage;
      this.chart.priceScale("right").applyOptions({ mode: pm });
      this.drawingLayer.scheduleRender();
    }

    autoScale() {
      this.chart.priceScale("right").applyOptions({ autoScale: true });
      this.chart.timeScale().fitContent();
      this.drawingLayer.scheduleRender();
    }

    // ============ COMPARE SYMBOL OVERLAY (+) ============
    async addCompareSymbol(symbol) {
      const sym = (symbol || "").trim().toUpperCase();
      if (!sym || sym === this.symbol) return false;
      if (this.compareItems.some((c) => c.symbol === sym)) return false;

      const data = await window.TabFeeds.fetchCandles(sym, this.interval, this.range);
      if (!data.candles || data.candles.length === 0) return false;

      if (this.compareItems.length === 0) {
        this._preCompareScale = this.scaleMode;
        this.scaleMode = "pct";
      }

      const color = COMPARE_COLORS[this.compareItems.length % COMPARE_COLORS.length];
      this.compareItems.push({ symbol: sym, color, candles: data.candles, series: null });
      this._rebuildSeries(false);
      return true;
    }

    removeCompareSymbol(symbol) {
      this.compareItems = this.compareItems.filter((c) => c.symbol !== symbol);
      if (this.compareItems.length === 0 && this._preCompareScale) {
        this.scaleMode = this._preCompareScale;
        this._preCompareScale = null;
      }
      this._rebuildSeries(false);
    }

    // Load older history when the user scrolls near the left edge of the chart.
    async _maybeBackfill(range) {
      if (!range || this.replay.active) return;
      if (this._backfill.inFlight || this._backfill.exhausted) return;
      if (Date.now() - this._backfill.lastAt < 800) return;
      if (!this.fullCandles || this.fullCandles.length === 0) return;
      if (typeof range.from !== "number" || range.from > 25) return;

      const sym = this.symbol;
      const iv = this.interval;
      const before = this.fullCandles[0].time;
      this._backfill.inFlight = true;
      this._backfill.lastAt = Date.now();
      try {
        const older = await window.TabFeeds.fetchOlderCandles(sym, iv, before);
        if (sym !== this.symbol || iv !== this.interval) return;
        const fresh = (older || []).filter((c) => c && typeof c.time === "number" && c.time < before);
        if (fresh.length === 0) {
          this._backfill.exhausted = true;
          return;
        }
        const byTime = new Map();
        for (const c of fresh) byTime.set(c.time, c);
        for (const c of this.fullCandles) byTime.set(c.time, c);
        const merged = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
        const added = merged.length - this.fullCandles.length;
        if (added <= 0) {
          this._backfill.exhausted = true;
          return;
        }
        // Backfill compare series as well so they stay aligned
        for (const ci of this.compareItems) {
          try {
            const ciBefore = ci.candles && ci.candles[0] ? ci.candles[0].time : before;
            const cOlder = await window.TabFeeds.fetchOlderCandles(ci.symbol, iv, ciBefore);
            const cFresh = (cOlder || []).filter((c) => c && typeof c.time === "number" && c.time < ciBefore);
            if (cFresh.length > 0) {
              const m = new Map();
              for (const c of cFresh) m.set(c.time, c);
              for (const c of ci.candles || []) m.set(c.time, c);
              ci.candles = Array.from(m.values()).sort((a, b) => a.time - b.time);
            }
          } catch (_) {}
        }
        const ts = this.chart.timeScale();
        let vr = null;
        try { vr = ts.getVisibleLogicalRange(); } catch (_) {}
        this.fullCandles = merged;
        if (!this.replay.active) this.visibleCandles = this.fullCandles;
        this._rebuildSeries(false, Boolean(this.range));
        if (vr) {
          try { ts.setVisibleLogicalRange({ from: vr.from + added, to: vr.to + added }); } catch (_) {}
        }
      } catch (_) {
        // transient error (relay busy, provider hiccup): retry on next scroll
      } finally {
        this._backfill.inFlight = false;
      }
    }

    async load(symbol, interval, silent = false, range = "") {
      const targetSym = (symbol || this.symbol).toUpperCase();
      const targetIv = interval || this.interval;
      const targetRange = range !== undefined ? range : this.range;
      const changed = targetSym !== this.symbol || targetIv !== this.interval || targetRange !== this.range;
      this.symbol = targetSym;
      this.interval = targetIv;
      this.range = targetRange;

      if (changed && this.replay.active) this.exitReplay(true);
      if (changed) this._backfill = { inFlight: false, exhausted: false, lastAt: 0 };

      const seq = ++this._loadSeq;
      if (!silent) {
        this.errorEl.classList.add("hidden");
        this.loadingEl.classList.remove("hidden");
      }

      try {
        const data = await window.TabFeeds.fetchCandles(targetSym, targetIv, targetRange, { silent });
        if (seq !== this._loadSeq) return;

        this.meta = data;
        const fresh = data.candles || [];
        if (fresh.length === 0) throw new Error(`Sin velas disponibles para ${targetSym}`);
        // On background refreshes keep any backfilled history older than the fresh window
        if (silent && !changed && this.fullCandles.length > 0) {
          const firstFresh = fresh[0].time;
          const older = this.fullCandles.filter((c) => c.time < firstFresh);
          this.fullCandles = older.length > 0 ? older.concat(fresh) : fresh;
        } else {
          this.fullCandles = fresh;
        }

        // Reload any active compare symbols on interval/range change
        if (changed && this.compareItems.length > 0) {
          await Promise.all(
            this.compareItems.map(async (ci) => {
              try {
                const cd = await window.TabFeeds.fetchCandles(ci.symbol, targetIv, targetRange);
                if (cd.candles) ci.candles = cd.candles;
              } catch (_) {}
            })
          );
        }

        let savedRange = null;
        if (silent && !changed) {
          try { savedRange = this.chart.timeScale().getVisibleLogicalRange(); } catch (_) {}
        }

        this.chart.applyOptions({
          timeScale: { timeVisible: isIntraday(targetIv), secondsVisible: false },
        });

        if (this.replay.active) {
          this.onMetaUpdate(this, data);
          return;
        }

        this.visibleCandles = this.fullCandles;
        this._rebuildSeries(!silent || changed, Boolean(targetRange));

        if (savedRange) {
          try { this.chart.timeScale().setVisibleLogicalRange(savedRange); } catch (_) {}
        }

        this.loadingEl.classList.add("hidden");
        this.errorEl.classList.add("hidden");
        this.onMetaUpdate(this, data);
      } catch (err) {
        if (seq !== this._loadSeq) return;
        this.loadingEl.classList.add("hidden");
        if (changed) {
          // No dejar velas, meta ni leyenda del simbolo/rango anterior bajo la etiqueta nueva
          this.fullCandles = [];
          this.visibleCandles = [];
          this.meta = null;
          this._lastHoverBar = null;
          this._clearAllSeries();
          this._renderLegend(null);
        }
        if (!silent) {
          this.errorEl.textContent = `No se pudieron cargar datos para ${targetSym}: ${err.message}`;
          this.errorEl.classList.remove("hidden");
        }
      }
    }

    _clearAllSeries() {
      if (this.mainSeries) { try { this.chart.removeSeries(this.mainSeries); } catch (_) {} this.mainSeries = null; }
      if (this.volumeSeries) { try { this.chart.removeSeries(this.volumeSeries); } catch (_) {} this.volumeSeries = null; }
      for (const s of this.overlaySeries) { try { this.chart.removeSeries(s); } catch (_) {} }
      this.overlaySeries = [];
      for (const ci of this.compareItems) {
        if (ci.series) { try { this.chart.removeSeries(ci.series); } catch (_) {} ci.series = null; }
      }
      for (const sp of this.subPanes) {
        try { sp.chart.remove(); } catch (_) {}
        if (sp.el && sp.el.parentNode) sp.el.parentNode.removeChild(sp.el);
      }
      this.subPanes = [];
    }

    _rebuildSeries(fitView, fitExactRange = false) {
      if (!this.chart || this.visibleCandles.length === 0) return;

      let prevRange = null;
      if (!fitView) {
        try { prevRange = this.chart.timeScale().getVisibleLogicalRange(); } catch (_) {}
      }

      this._clearAllSeries();

      const candles = this.visibleCandles;
      const displayCandles = this.chartType === "heikin"
        ? window.TabIndicators.toHeikinAshi(candles)
        : candles;
      const pf = getPriceFormat(displayCandles);

      const hasVolume = this.indicators.some((ind) => ind.enabled !== false && ind.type === "volume");
      this.chart.priceScale("right").applyOptions({
        scaleMargins: { top: 0.08, bottom: hasVolume ? 0.22 : 0.06 },
      });

      if (this.chartType === "line") {
        this.mainSeries = this.chart.addLineSeries({
          color: "#2962ff", lineWidth: 2, priceFormat: pf, lastValueVisible: true, priceLineVisible: true,
        });
        this.mainSeries.setData(displayCandles.map((c) => ({ time: c.time, value: c.close })));
      } else if (this.chartType === "area") {
        this.mainSeries = this.chart.addAreaSeries({
          lineColor: "#2962ff", topColor: "rgba(41,98,255,0.36)", bottomColor: "rgba(41,98,255,0.02)",
          lineWidth: 2, priceFormat: pf, lastValueVisible: true, priceLineVisible: true,
        });
        this.mainSeries.setData(displayCandles.map((c) => ({ time: c.time, value: c.close })));
      } else {
        this.mainSeries = this.chart.addCandlestickSeries({
          upColor: "#26a69a", downColor: "#ef5350", borderUpColor: "#26a69a", borderDownColor: "#ef5350",
          wickUpColor: "#26a69a", wickDownColor: "#ef5350", priceFormat: pf, lastValueVisible: true, priceLineVisible: true,
        });
        this.mainSeries.setData(displayCandles);
      }

      // Compare symbol overlay series
      for (const ci of this.compareItems) {
        if (!ci.candles || ci.candles.length === 0) continue;
        ci.series = this.chart.addLineSeries({
          color: ci.color,
          lineWidth: 1.8,
          priceLineVisible: false,
          lastValueVisible: true,
          title: ci.symbol,
        });
        ci.series.setData(ci.candles.map((c) => ({ time: c.time, value: c.close })));
      }

      // Volume histogram on bottom of main chart
      if (hasVolume) {
        this.volumeSeries = this.chart.addHistogramSeries({
          priceFormat: { type: "volume" }, priceScaleId: "vol", lastValueVisible: false, priceLineVisible: false,
        });
        this.chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false });
        this.volumeSeries.setData(
          candles.map((c) => ({
            time: c.time,
            value: c.volume || 0,
            color: c.close >= c.open ? "rgba(38,166,154,0.42)" : "rgba(239,83,80,0.42)",
          }))
        );
      }

      // Unlimited overlays + sub-panes
      const activeInds = this.indicators.filter((i) => i.enabled !== false);
      const subInds = [];

      for (const ind of activeInds) {
        if (ind.type === "sma") {
          const s = this.chart.addLineSeries({ color: ind.color || "#2962ff", lineWidth: 1.6, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          s.setData(window.TabIndicators.calcSMA(candles, ind.period || 20));
          this.overlaySeries.push(s);
        } else if (ind.type === "ema") {
          const s = this.chart.addLineSeries({ color: ind.color || "#ff9800", lineWidth: 1.6, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          s.setData(window.TabIndicators.calcEMA(candles, ind.period || 21));
          this.overlaySeries.push(s);
        } else if (ind.type === "bb") {
          const bb = window.TabIndicators.calcBollinger(candles, ind.period || 20, ind.mult || 2);
          const cMain = ind.color || "#2962ff";
          const sU = this.chart.addLineSeries({ color: cMain, lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          const sM = this.chart.addLineSeries({ color: "#ff9800", lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          const sL = this.chart.addLineSeries({ color: cMain, lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          sU.setData(bb.upper); sM.setData(bb.middle); sL.setData(bb.lower);
          this.overlaySeries.push(sU, sM, sL);
        } else if (ind.type === "vwap") {
          const s = this.chart.addLineSeries({ color: ind.color || "#e040fb", lineWidth: 1.8, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          s.setData(window.TabIndicators.calcVWAP(candles));
          this.overlaySeries.push(s);
        } else if (ind.type === "donchian") {
          const dc = window.TabIndicators.calcDonchian(candles, ind.period || 20);
          const cCol = ind.color || "#26c6da";
          const sU = this.chart.addLineSeries({ color: cCol, lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          const sM = this.chart.addLineSeries({ color: "rgba(38,198,218,0.5)", lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          const sL = this.chart.addLineSeries({ color: cCol, lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          sU.setData(dc.upper); sM.setData(dc.middle); sL.setData(dc.lower);
          this.overlaySeries.push(sU, sM, sL);
        } else if (ind.type === "supertrend") {
          const st = window.TabIndicators.calcSuperTrend(candles, ind.period || 10, ind.mult || 3);
          const s = this.chart.addLineSeries({ color: "#26a69a", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          s.setData(st.combined);
          this.overlaySeries.push(s);
        } else if (ind.type === "rsi" || ind.type === "macd") {
          subInds.push(ind);
        }
      }

      for (const ind of subInds) this._createSubPane(ind, candles);

      this.setScaleMode(this.scaleMode);

      if (fitView) {
        const n = candles.length;
        if (!fitExactRange && n > 130) {
          this.chart.timeScale().setVisibleLogicalRange({ from: n - 125, to: n + 6 });
        } else {
          this.chart.timeScale().fitContent();
        }
      } else if (prevRange) {
        try { this.chart.timeScale().setVisibleLogicalRange(prevRange); } catch (_) {}
      }

      const curRange = this.chart.timeScale().getVisibleLogicalRange();
      if (curRange) {
        this._syncingRange = true;
        for (const sp of this.subPanes) {
          try { sp.chart.timeScale().setVisibleLogicalRange(curRange); } catch (_) {}
        }
        this._syncingRange = false;
      }

      requestAnimationFrame(() => {
        this.resize();
        this._renderLegend(this._lastHoverBar);
      });
    }

    _createSubPane(ind, candles) {
      const LWC = window.LightweightCharts;
      const el = document.createElement("div");
      el.className = "sub-pane";

      const lbl = document.createElement("div");
      lbl.className = "sub-pane-label";

      const hostEl = document.createElement("div");
      hostEl.className = "sub-pane-host";

      el.appendChild(lbl);
      el.appendChild(hostEl);
      this.subPanesHost.appendChild(el);

      const subChart = LWC.createChart(hostEl, {
        ...CHART_BASE_OPTS,
        width: Math.max(120, hostEl.clientWidth || this.chartHost.clientWidth || 600),
        height: 112,
        rightPriceScale: { borderColor: "#2a2e39", scaleMargins: { top: 0.12, bottom: 0.12 } },
        timeScale: { borderColor: "#2a2e39", visible: false, rightOffset: 8 },
      });

      const seriesList = [];

      if (ind.type === "rsi") {
        const period = ind.period || 14;
        const smaP = ind.smaPeriod || 14;
        const res = window.TabIndicators.calcRSI(candles, period, smaP);

        const sRsi = subChart.addLineSeries({ color: ind.color || "#7e57c2", lineWidth: 1.8, priceLineVisible: false, lastValueVisible: true });
        sRsi.setData(res.rsi);
        sRsi.createPriceLine({ price: 70, color: "rgba(239,83,80,0.5)", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
        sRsi.createPriceLine({ price: 50, color: "rgba(120,123,134,0.3)", lineWidth: 1, lineStyle: 3, axisLabelVisible: false });
        sRsi.createPriceLine({ price: 30, color: "rgba(38,166,154,0.5)", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });

        const sSma = subChart.addLineSeries({ color: "#ffca28", lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false });
        sSma.setData(res.sma);
        seriesList.push(sRsi, sSma);

        const lastRsi = res.lastValue !== null ? res.lastValue.toFixed(1) : "—";
        lbl.innerHTML = `<span class="ind-dot" style="background:${ind.color || "#7e57c2"}"></span><span>RSI (${period})</span><strong class="sub-val">${lastRsi}</strong><button class="pill-ico" data-sp-edit="${ind.id}" title="Configurar">⚙</button><button class="pill-ico danger" data-sp-del="${ind.id}" title="Quitar">×</button>`;
      } else if (ind.type === "macd") {
        const fast = ind.fast || 12, slow = ind.slow || 26, sig = ind.signal || 9;
        const res = window.TabIndicators.calcMACD(candles, fast, slow, sig);

        const sHist = subChart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
        sHist.setData(res.histogram);
        const sMacd = subChart.addLineSeries({ color: "#2962ff", lineWidth: 1.6, priceLineVisible: false, lastValueVisible: true });
        sMacd.setData(res.macd);
        const sSig = subChart.addLineSeries({ color: "#ff9800", lineWidth: 1.4, priceLineVisible: false, lastValueVisible: false });
        sSig.setData(res.signal);
        seriesList.push(sHist, sMacd, sSig);

        const lastM = res.lastValue !== null ? res.lastValue.toFixed(2) : "—";
        lbl.innerHTML = `<span class="ind-dot" style="background:#2962ff"></span><span>MACD (${fast}, ${slow}, ${sig})</span><strong class="sub-val">${lastM}</strong><button class="pill-ico danger" data-sp-del="${ind.id}" title="Quitar">×</button>`;
      }

      lbl.querySelector("[data-sp-edit]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onEditIndicator(ind.id);
      });
      lbl.querySelector("[data-sp-del]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onRemoveIndicator(ind.id);
      });

      subChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (this._syncingRange || !range) return;
        this._syncingRange = true;
        try { this.chart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
        for (const other of this.subPanes) {
          if (other.chart !== subChart) {
            try { other.chart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
          }
        }
        this._syncingRange = false;
      });

      this.subPanes.push({ id: ind.id, type: ind.type, el, hostEl, chart: subChart, seriesList });
    }

    applyLiveTick(tick) {
      if (!tick || tick.symbol !== this.symbol) return;
      if (this.replay.active || !this.mainSeries || this.visibleCandles.length === 0) return;

      const stepSec = INTERVAL_SECONDS[this.interval] || 86400;
      const tickTime = tick.time || Math.floor(Date.now() / 1000);
      const bucket = Math.floor(tickTime / stepSec) * stepSec;
      const last = this.visibleCandles[this.visibleCandles.length - 1];

      let updatedBar;
      if (bucket <= last.time || (this.interval === "1d" && Math.abs(tickTime - last.time) < 86400)) {
        last.close = tick.price;
        if (tick.price > last.high) last.high = tick.price;
        if (tick.price < last.low) last.low = tick.price;
        if (tick.lastSize) last.volume = (last.volume || 0) + tick.lastSize;
        updatedBar = last;
      } else {
        updatedBar = {
          time: bucket, open: tick.price, high: tick.price, low: tick.price, close: tick.price, volume: tick.lastSize || 0,
        };
        this.visibleCandles.push(updatedBar);
        if (this.fullCandles !== this.visibleCandles) this.fullCandles.push(updatedBar);
      }

      if (this.chartType === "line" || this.chartType === "area") {
        this.mainSeries.update({ time: updatedBar.time, value: updatedBar.close });
      } else if (this.chartType === "heikin") {
        const haAll = window.TabIndicators.toHeikinAshi(this.visibleCandles.slice(-3));
        if (haAll.length) this.mainSeries.update(haAll[haAll.length - 1]);
      } else {
        this.mainSeries.update(updatedBar);
      }

      if (this.volumeSeries) {
        this.volumeSeries.update({
          time: updatedBar.time,
          value: updatedBar.volume || 0,
          color: updatedBar.close >= updatedBar.open ? "rgba(38,166,154,0.42)" : "rgba(239,83,80,0.42)",
        });
      }

      if (this.meta) {
        this.meta.price = tick.price;
        if (tick.change !== null && tick.change !== undefined) this.meta.change = tick.change;
        if (tick.changePct !== null && tick.changePct !== undefined) this.meta.changePct = tick.changePct;
        this.meta.lastBarTime = updatedBar.time;
      }

      if (!this._lastHoverBar) this._renderLegend(null);
      this.drawingLayer.scheduleRender();
    }

    _renderLegend(hoverBar) {
      const bar = hoverBar || (this.visibleCandles.length ? this.visibleCandles[this.visibleCandles.length - 1] : null);
      if (!bar) { this.legendEl.innerHTML = ""; return; }
      const isUp = bar.close >= bar.open;
      const cls = isUp ? "up" : "down";
      const diff = bar.close - bar.open;
      const pct = bar.open ? (diff / bar.open) * 100 : 0;
      const sign = diff >= 0 ? "+" : "";
      const nameStr = this.meta?.name && this.meta.name !== this.symbol ? ` · ${this.meta.name}` : "";
      const exch = this.meta?.exchange ? ` · ${this.meta.exchange}` : "";

      const overlayBadges = this.indicators
        .filter((i) => i.type !== "rsi" && i.type !== "macd")
        .map((i) => {
          const hidden = i.enabled === false;
          const lbl = this._indicatorLabel(i);
          const canEdit = ["sma", "ema", "bb", "supertrend", "donchian"].includes(i.type);
          return `<span class="legend-ind-pill ${hidden ? "is-hidden" : ""}">
            <i style="background:${i.color || "#2962ff"}"></i>
            <span>${lbl}</span>
            <button class="pill-ico" data-toggle-ind="${i.id}" title="${hidden ? "Mostrar" : "Ocultar"}">${hidden ? "◌" : "◉"}</button>
            ${canEdit ? `<button class="pill-ico" data-edit-ind="${i.id}" title="Configurar período/color">⚙</button>` : ""}
            <button class="pill-ico danger" data-remove-ind="${i.id}" title="Quitar">×</button>
          </span>`;
        })
        .join("");

      const compareBadges = this.compareItems
        .map((ci) => `<span class="legend-ind-pill compare-pill"><i style="background:${ci.color}"></i><span>vs ${ci.symbol}</span><button class="pill-ico danger" data-remove-cmp="${ci.symbol}" title="Quitar comparación">×</button></span>`)
        .join("");

      this.legendEl.innerHTML = `
        <div class="legend-row-top">
          <strong class="legend-sym">${this.symbol}</strong>
          <span class="legend-iv">${this.interval.toUpperCase()}</span>
          <span class="legend-name">${nameStr}${exch}</span>
          ${this.replay.active ? `<span class="legend-replay-tag">REPLAY</span>` : ""}
        </div>
        <div class="legend-ohlc ${cls}">
          <span>A <b>${formatPrice(bar.open)}</b></span>
          <span>Máx <b>${formatPrice(bar.high)}</b></span>
          <span>Mín <b>${formatPrice(bar.low)}</b></span>
          <span>C <b>${formatPrice(bar.close)}</b></span>
          <span>${sign}${formatPrice(diff)} (${sign}${pct.toFixed(2)}%)</span>
          ${bar.volume ? `<span class="legend-vol">Vol <b>${formatVol(bar.volume)}</b></span>` : ""}
        </div>
        ${(overlayBadges || compareBadges) ? `<div class="legend-inds">${compareBadges}${overlayBadges}</div>` : ""}
      `;

      this.legendEl.querySelectorAll("[data-toggle-ind]").forEach((btn) => {
        btn.addEventListener("click", (e) => { e.stopPropagation(); this.onToggleIndicator(btn.getAttribute("data-toggle-ind")); });
      });
      this.legendEl.querySelectorAll("[data-edit-ind]").forEach((btn) => {
        btn.addEventListener("click", (e) => { e.stopPropagation(); this.onEditIndicator(btn.getAttribute("data-edit-ind")); });
      });
      this.legendEl.querySelectorAll("[data-remove-ind]").forEach((btn) => {
        btn.addEventListener("click", (e) => { e.stopPropagation(); this.onRemoveIndicator(btn.getAttribute("data-remove-ind")); });
      });
      this.legendEl.querySelectorAll("[data-remove-cmp]").forEach((btn) => {
        btn.addEventListener("click", (e) => { e.stopPropagation(); this.removeCompareSymbol(btn.getAttribute("data-remove-cmp")); });
      });
    }

    _indicatorLabel(ind) {
      switch (ind.type) {
        case "sma": return `SMA ${ind.period || 20}`;
        case "ema": return `EMA ${ind.period || 21}`;
        case "bb": return `BB (${ind.period || 20}, ${ind.mult || 2})`;
        case "vwap": return "VWAP";
        case "supertrend": return `SuperTrend (${ind.period || 10}, ${ind.mult || 3})`;
        case "donchian": return `Donchian (${ind.period || 20})`;
        case "volume": return "Vol";
        default: return ind.type.toUpperCase();
      }
    }

    // Export clean PNG screenshot of this pane (chart + drawings + sub-panes)
    exportScreenshotDataUrl() {
      const mainCanvas = this.chart.takeScreenshot();
      const subCanvases = this.subPanes.map((sp) => sp.chart.takeScreenshot());
      const totalH = mainCanvas.height + subCanvases.reduce((s, c) => s + c.height, 0);
      const out = document.createElement("canvas");
      out.width = mainCanvas.width;
      out.height = totalH;
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#131722";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(mainCanvas, 0, 0);
      if (this.drawCanvas.width > 0 && this.drawCanvas.height > 0) {
        ctx.drawImage(this.drawCanvas, 0, 0, mainCanvas.width, mainCanvas.height);
      }
      // Title watermark in top-left of exported image
      ctx.font = "bold 14px -apple-system, sans-serif";
      ctx.fillStyle = "#f0f3fa";
      ctx.fillText(`FreeView · ${this.symbol} (${this.interval.toUpperCase()})`, 14, 24);

      let yOff = mainCanvas.height;
      for (const sc of subCanvases) {
        ctx.drawImage(sc, 0, yOff);
        yOff += sc.height;
      }
      return out.toDataURL("image/png");
    }

    // ============ BAR REPLAY ENGINE ============
    toggleReplay() {
      if (this.replay.active) { this.exitReplay(); return false; }
      if (this.fullCandles.length < 15) return false;
      this.replay.active = true;
      this.replay.selecting = true;
      this.replay.playing = false;
      this.replay.index = Math.max(10, this.fullCandles.length - 50);
      this.replayBar.classList.remove("hidden");
      this._renderReplayBar();
      this._renderLegend(null);
      return true;
    }

    _applyReplaySlice(fit) {
      const idx = Math.max(5, Math.min(this.fullCandles.length - 1, this.replay.index));
      this.replay.index = idx;
      this.visibleCandles = this.fullCandles.slice(0, idx + 1);
      this._rebuildSeries(fit);
    }

    replayJumpBack(bars = 50) {
      if (!this.replay.active) return;
      this.replayStopPlay();
      this.replay.selecting = false;
      this.replay.index = Math.max(10, this.fullCandles.length - bars);
      this._applyReplaySlice(true);
      this._renderReplayBar();
    }

    replayStep() {
      if (!this.replay.active) return;
      if (this.replay.selecting) { this.replayJumpBack(50); return; }
      if (this.replay.index >= this.fullCandles.length - 1) { this.replayStopPlay(); this._renderReplayBar(); return; }
      this.replay.index++;
      this._applyReplaySlice(false);
      this._renderReplayBar();
    }

    replayTogglePlay() {
      if (!this.replay.active) return;
      if (this.replay.selecting) this.replayJumpBack(50);
      if (this.replay.playing) {
        this.replayStopPlay();
      } else {
        this.replay.playing = true;
        const ms = Math.round(900 / this.replay.speed);
        this.replay.timer = setInterval(() => {
          if (this.replay.index >= this.fullCandles.length - 1) {
            this.replayStopPlay(); this._renderReplayBar(); return;
          }
          this.replayStep();
        }, ms);
      }
      this._renderReplayBar();
    }

    replayStopPlay() {
      this.replay.playing = false;
      if (this.replay.timer) { clearInterval(this.replay.timer); this.replay.timer = null; }
    }

    replaySetSpeed(spd) {
      this.replay.speed = spd;
      if (this.replay.playing) { this.replayStopPlay(); this.replayTogglePlay(); }
      else this._renderReplayBar();
    }

    exitReplay(silent) {
      this.replayStopPlay();
      this.replay.active = false;
      this.replay.selecting = false;
      this.replayBar.classList.add("hidden");
      if (!silent && this.fullCandles.length > 0) {
        this.visibleCandles = this.fullCandles;
        this._rebuildSeries(true);
      }
    }

    _renderReplayBar() {
      const r = this.replay, total = this.fullCandles.length;
      if (r.selecting) {
        this.replayBar.innerHTML = `
          <span class="replay-hint">Bar Replay: haz clic en una vela para cortar el historial</span>
          <button class="rbtn" data-ract="jump50">⏮ -50 velas</button>
          <button class="rbtn" data-ract="jump100">⏮ -100 velas</button>
          <button class="rbtn rbtn-close" data-ract="exit">✕ Salir</button>
        `;
      } else {
        this.replayBar.innerHTML = `
          <button class="rbtn" data-ract="jump50" title="Saltar 50 velas atrás">⏮ -50</button>
          <button class="rbtn rbtn-primary" data-ract="play">${r.playing ? "⏸ Pausa" : "▶ Play"}</button>
          <button class="rbtn" data-ract="step" title="Avanzar 1 vela">⏭ +1 vela</button>
          <div class="replay-speeds">
            ${[1, 2, 5].map((s) => `<button class="rbtn ${r.speed === s ? "active" : ""}" data-rspeed="${s}">${s}×</button>`).join("")}
          </div>
          <span class="replay-counter">Vela ${r.index + 1} / ${total}</span>
          <button class="rbtn rbtn-close" data-ract="exit">✕ Salir</button>
        `;
      }
      this.replayBar.querySelectorAll("[data-ract]").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const act = b.getAttribute("data-ract");
          if (act === "jump50") this.replayJumpBack(50);
          else if (act === "jump100") this.replayJumpBack(100);
          else if (act === "play") this.replayTogglePlay();
          else if (act === "step") this.replayStep();
          else if (act === "exit") this.exitReplay();
        });
      });
      this.replayBar.querySelectorAll("[data-rspeed]").forEach((b) => {
        b.addEventListener("click", (e) => { e.stopPropagation(); this.replaySetSpeed(Number(b.getAttribute("data-rspeed")) || 1); });
      });
    }

    destroy() {
      this.replayStopPlay();
      if (this._resizeObserver) this._resizeObserver.disconnect();
      this._clearAllSeries();
      if (this.chart) { try { this.chart.remove(); } catch (_) {} this.chart = null; }
    }
  }

  return { ChartPane, formatPrice, formatVol, isIntraday };
})();
