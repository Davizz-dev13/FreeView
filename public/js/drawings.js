// FreeView — 1:1 TradingView Supercharts HTML5 Canvas Drawing Engine
window.TabDrawings = (() => {
  const STORAGE_KEY = "freeview_drawings_v1";

  const FIB_LEVELS = [
    { level: 0,     color: "#787b86", fill: "rgba(120,123,134,0.06)" },
    { level: 0.236, color: "#f44336", fill: "rgba(244,67,54,0.07)" },
    { level: 0.382, color: "#ff9800", fill: "rgba(255,152,0,0.07)" },
    { level: 0.5,   color: "#4caf50", fill: "rgba(76,175,80,0.07)" },
    { level: 0.618, color: "#26a69a", fill: "rgba(38,166,154,0.14)", golden: true },
    { level: 0.786, color: "#2962ff", fill: "rgba(41,98,255,0.08)" },
    { level: 1,     color: "#787b86", fill: "rgba(120,123,134,0.05)" },
  ];

  function loadAllDrawings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("tabcharts_drawings_v1");
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveAllDrawings(map) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch (_) {}
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || "#ab47bc").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0");
    const r = parseInt(full.slice(0, 2), 16) || 171;
    const g = parseInt(full.slice(2, 4), 16) || 71;
    const b = parseInt(full.slice(4, 6), 16) || 188;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function formatDuration(sec) {
    const s = Math.abs(Math.round(sec));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ${m % 60}m`;
    const d = Math.floor(h / 24);
    if (d < 30) return `${d}d ${h % 24}h`;
    const mo = Math.floor(d / 30);
    return `${mo}M ${d % 30}d`;
  }

  function formatPrice(p) {
    if (p === null || p === undefined || !Number.isFinite(p)) return "—";
    const abs = Math.abs(p);
    if (abs >= 1000) return p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (abs >= 1) return p.toFixed(2);
    if (abs >= 0.01) return p.toFixed(4);
    return p.toFixed(6);
  }

  class DrawingLayer {
    constructor(canvas, getContext, onChange) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.getContext = getContext;
      this.onChange = onChange || (() => {});
      this.tool = "cursor";
      this.color = "#2962ff";
      this.magnet = false;
      this.locked = false;
      this.hidden = false;
      this.draft = null;
      this.measureResult = null;
      this.hoverPoint = null;
      this.redoStacks = new Map(); // symbol -> [drawing]
      this._raf = null;

      this._bindEvents();
    }

    setTool(tool) {
      this.tool = tool || "cursor";
      this.draft = null;
      if (this.tool !== "measure") this.measureResult = null;
      const interactive = this.tool !== "cursor" && !this.locked;
      this.canvas.style.pointerEvents = interactive ? "auto" : "none";
      this.canvas.style.cursor = interactive ? "crosshair" : "default";
      this.scheduleRender();
    }

    setColor(color) {
      this.color = color || "#2962ff";
      this.scheduleRender();
    }

    setMagnet(enabled) { this.magnet = Boolean(enabled); }

    setLocked(enabled) {
      this.locked = Boolean(enabled);
      this.setTool(this.locked ? "cursor" : this.tool);
    }

    setHidden(enabled) {
      this.hidden = Boolean(enabled);
      this.scheduleRender();
    }

    getSymbolDrawings(symbol) {
      if (!symbol) return [];
      const all = loadAllDrawings();
      return Array.isArray(all[symbol]) ? all[symbol] : [];
    }

    setSymbolDrawings(symbol, list, evt = "update") {
      if (!symbol) return;
      const all = loadAllDrawings();
      all[symbol] = list;
      saveAllDrawings(all);
      this.onChange(symbol, list, evt);
      this.scheduleRender();
    }

    undoLast() {
      const { symbol } = this.getContext();
      if (!symbol) return false;
      if (this.draft) { this.draft = null; this.scheduleRender(); return true; }
      if (this.measureResult) { this.measureResult = null; this.scheduleRender(); return true; }
      const list = this.getSymbolDrawings(symbol);
      if (list.length === 0) return false;
      const popped = list.pop();
      if (!this.redoStacks.has(symbol)) this.redoStacks.set(symbol, []);
      this.redoStacks.get(symbol).push(popped);
      this.setSymbolDrawings(symbol, list, "undo");
      return true;
    }

    redoLast() {
      const { symbol } = this.getContext();
      if (!symbol) return false;
      const stack = this.redoStacks.get(symbol);
      if (!stack || stack.length === 0) return false;
      const item = stack.pop();
      const list = this.getSymbolDrawings(symbol);
      list.push(item);
      this.setSymbolDrawings(symbol, list, "redo");
      return true;
    }

    clearSymbol() {
      const { symbol } = this.getContext();
      if (!symbol) return;
      this.draft = null;
      this.measureResult = null;
      this.redoStacks.delete(symbol);
      this.setSymbolDrawings(symbol, [], "clear");
    }

    resize(width, height) {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(width));
      const h = Math.max(1, Math.floor(height));
      if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
        this.canvas.style.width = `${w}px`;
        this.canvas.style.height = `${h}px`;
      }
      this.scheduleRender();
    }

    scheduleRender() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = null;
        this.render();
      });
    }

    _estimateBarStep(candles) {
      if (!candles || candles.length < 2) return 86400;
      const diffs = [];
      const start = Math.max(1, candles.length - 20);
      for (let i = start; i < candles.length; i++) {
        const d = candles[i].time - candles[i - 1].time;
        if (d > 0) diffs.push(d);
      }
      if (diffs.length === 0) return 86400;
      diffs.sort((a, b) => a - b);
      return diffs[Math.floor(diffs.length / 2)];
    }

    _timeToLogical(time, candles) {
      if (!candles || candles.length === 0) return null;
      const n = candles.length;
      const step = this._estimateBarStep(candles);
      if (time <= candles[0].time) return (time - candles[0].time) / step;
      if (time >= candles[n - 1].time) return (n - 1) + (time - candles[n - 1].time) / step;
      let lo = 0, hi = n - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (candles[mid].time === time) return mid;
        if (candles[mid].time < time) lo = mid + 1; else hi = mid - 1;
      }
      const i0 = Math.max(0, hi), i1 = Math.min(n - 1, lo);
      const span = candles[i1].time - candles[i0].time;
      return span <= 0 ? i0 : i0 + (time - candles[i0].time) / span;
    }

    _logicalToTime(logical, candles) {
      if (!candles || candles.length === 0) return Math.floor(Date.now() / 1000);
      const n = candles.length;
      const step = this._estimateBarStep(candles);
      if (logical <= 0) return Math.round(candles[0].time + logical * step);
      if (logical >= n - 1) return Math.round(candles[n - 1].time + (logical - (n - 1)) * step);
      const i0 = Math.floor(logical), i1 = Math.min(n - 1, i0 + 1);
      return Math.round(candles[i0].time + (logical - i0) * (candles[i1].time - candles[i0].time));
    }

    _pointToXY(pt, chart, series, candles) {
      if (!pt || !chart || !series) return null;
      const ts = chart.timeScale();
      let x = ts.timeToCoordinate(pt.time);
      if (x === null || x === undefined) {
        const logical = this._timeToLogical(pt.time, candles);
        if (logical !== null) x = ts.logicalToCoordinate(logical);
      }
      const y = series.priceToCoordinate(pt.price);
      if (x === null || x === undefined || y === null || y === undefined) return null;
      return { x, y };
    }

    _xyToPoint(x, y) {
      const { chart, series, candles } = this.getContext();
      if (!chart || !series || !candles || candles.length === 0) return null;
      const ts = chart.timeScale();
      let price = series.coordinateToPrice(y);
      if (price === null || price === undefined || !Number.isFinite(price)) return null;
      const logical = ts.coordinateToLogical(x);
      if (logical === null || logical === undefined) return null;
      const time = this._logicalToTime(logical, candles);

      if (this.magnet) {
        const idx = Math.max(0, Math.min(candles.length - 1, Math.round(logical)));
        const bar = candles[idx];
        if (bar) {
          const candidates = [bar.open, bar.high, bar.low, bar.close];
          let best = candidates[0], bestDist = Math.abs(price - best);
          for (const c of candidates) {
            const d = Math.abs(price - c);
            if (d < bestDist) { bestDist = d; best = c; }
          }
          return { time: bar.time, price: best, logical: idx };
        }
      }
      return { time, price, logical };
    }

    _commitDrawing(symbol, item) {
      this.redoStacks.delete(symbol);
      const list = this.getSymbolDrawings(symbol);
      list.push(item);
      this.setSymbolDrawings(symbol, list, "done");
    }

    _bindEvents() {
      this.canvas.addEventListener("mousedown", (e) => {
        if (this.tool === "cursor" || this.locked) return;
        if (e.button === 2) {
          this.draft = null;
          this.measureResult = null;
          this.scheduleRender();
          return;
        }
        if (e.button !== 0) return;

        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const pt = this._xyToPoint(x, y);
        if (!pt) return;

        const { symbol, candles } = this.getContext();
        if (!symbol) return;

        // 1-click tools: hline, text
        if (this.tool === "hline") {
          this._commitDrawing(symbol, {
            id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: "hline",
            color: this.color,
            p1: { time: pt.time, price: pt.price },
          });
          return;
        }

        if (this.tool === "text") {
          const txt = window.prompt("Texto de la nota en el gráfico:", "Zona clave");
          if (txt && txt.trim()) {
            this._commitDrawing(symbol, {
              id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: "text",
              color: this.color,
              text: txt.trim(),
              p1: { time: pt.time, price: pt.price },
            });
          } else {
            this.onChange(symbol, this.getSymbolDrawings(symbol), "done");
          }
          return;
        }

        // 1-click instant Long / Short R:R position box (or click 1 entry, click 2 target+width)
        if (this.tool === "long" || this.tool === "short") {
          if (!this.draft) {
            const step = this._estimateBarStep(candles);
            const isLong = this.tool === "long";
            const defaultTarget = pt.price * (isLong ? 1.05 : 0.95);
            const defaultStop = pt.price * (isLong ? 0.975 : 1.025);
            this.draft = {
              id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: this.tool,
              p1: { time: pt.time, price: pt.price },
              p2: { time: pt.time + step * 14, price: defaultTarget },
              stopPrice: defaultStop,
            };
            this.scheduleRender();
          } else {
            const isLong = this.draft.type === "long";
            const entry = this.draft.p1.price;
            const target = isLong ? Math.max(pt.price, entry * 1.003) : Math.min(pt.price, entry * 0.997);
            const reward = Math.abs(target - entry);
            const stop = isLong ? entry - reward / 2 : entry + reward / 2;
            const step = this._estimateBarStep(candles);
            const endTime = Math.max(pt.time, this.draft.p1.time + step * 5);
            const finalItem = {
              ...this.draft,
              p2: { time: endTime, price: target },
              stopPrice: stop,
            };
            this.draft = null;
            this._commitDrawing(symbol, finalItem);
          }
          return;
        }

        // 3-click tool: Parallel Channel
        if (this.tool === "channel") {
          if (!this.draft) {
            this.draft = {
              id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: "channel",
              color: this.color,
              step: 1,
              p1: { time: pt.time, price: pt.price },
              p2: { time: pt.time, price: pt.price },
              p3: null,
            };
            this.scheduleRender();
          } else if (this.draft.step === 1) {
            this.draft.p2 = { time: pt.time, price: pt.price };
            this.draft.p3 = { time: pt.time, price: pt.price };
            this.draft.step = 2;
            this.scheduleRender();
          } else {
            const finalItem = {
              id: this.draft.id,
              type: "channel",
              color: this.draft.color,
              p1: this.draft.p1,
              p2: this.draft.p2,
              p3: { time: pt.time, price: pt.price },
            };
            this.draft = null;
            this._commitDrawing(symbol, finalItem);
          }
          return;
        }

        // 2-click tools: trendline, rect, fib, measure
        if (!this.draft) {
          this.measureResult = null;
          this.draft = {
            id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: this.tool,
            color: this.color,
            p1: { time: pt.time, price: pt.price },
            p2: { time: pt.time, price: pt.price },
          };
          this.scheduleRender();
        } else {
          this.draft.p2 = { time: pt.time, price: pt.price };
          if (this.tool === "measure") {
            this.measureResult = { ...this.draft };
            this.draft = null;
            this.scheduleRender();
          } else {
            const finalItem = { ...this.draft };
            this.draft = null;
            this._commitDrawing(symbol, finalItem);
          }
        }
      });

      this.canvas.addEventListener("mousemove", (e) => {
        if (this.tool === "cursor" || this.locked) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const pt = this._xyToPoint(x, y);
        this.hoverPoint = pt ? { x, y, pt } : null;
        if (this.draft && pt) {
          if (this.draft.type === "channel" && this.draft.step === 2) {
            this.draft.p3 = { time: pt.time, price: pt.price };
          } else if (this.draft.type === "long" || this.draft.type === "short") {
            const isLong = this.draft.type === "long";
            const entry = this.draft.p1.price;
            const target = isLong ? Math.max(pt.price, entry * 1.003) : Math.min(pt.price, entry * 0.997);
            const reward = Math.abs(target - entry);
            this.draft.p2 = { time: pt.time, price: target };
            this.draft.stopPrice = isLong ? entry - reward / 2 : entry + reward / 2;
          } else {
            this.draft.p2 = { time: pt.time, price: pt.price };
          }
        }
        this.scheduleRender();
      });

      this.canvas.addEventListener("mouseleave", () => {
        this.hoverPoint = null;
        this.scheduleRender();
      });

      this.canvas.addEventListener("contextmenu", (e) => {
        if (this.tool !== "cursor") {
          e.preventDefault();
          this.draft = null;
          this.measureResult = null;
          this.scheduleRender();
        }
      });
    }

    render() {
      const ctx = this.ctx;
      const dpr = window.devicePixelRatio || 1;
      const w = this.canvas.width / dpr;
      const h = this.canvas.height / dpr;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const { chart, series, candles, symbol } = this.getContext();
      if (!chart || !series || !candles || candles.length === 0) {
        ctx.restore();
        return;
      }

      const plotW = Math.max(0, w - 64);
      const plotH = Math.max(0, h - 26);

      if (!this.hidden) {
        const items = this.getSymbolDrawings(symbol);
        for (const item of items) {
          this._drawItem(ctx, item, chart, series, candles, plotW, plotH, false);
        }
      }
      if (this.draft) {
        this._drawItem(ctx, this.draft, chart, series, candles, plotW, plotH, true);
      }
      if (this.measureResult) {
        this._drawItem(ctx, this.measureResult, chart, series, candles, plotW, plotH, false);
      }

      if (this.tool !== "cursor" && !this.locked && this.hoverPoint && this.hoverPoint.pt) {
        const xy = this._pointToXY(this.hoverPoint.pt, chart, series, candles);
        if (xy && xy.x <= plotW && xy.y <= plotH) {
          ctx.beginPath();
          ctx.arc(xy.x, xy.y, this.magnet ? 5 : 3.5, 0, Math.PI * 2);
          ctx.fillStyle = this.color;
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    _drawItem(ctx, item, chart, series, candles, plotW, plotH, isDraft) {
      const color = item.color || "#2962ff";

      if (item.type === "hline") {
        const y = series.priceToCoordinate(item.p1.price);
        if (y === null || y === undefined || y < -10 || y > plotH + 10) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();

        const label = formatPrice(item.p1.price);
        ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
        const tw = ctx.measureText(label).width + 12;
        const tagX = Math.max(4, plotW - tw - 4);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(tagX, y - 9, tw, 18, 3);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, tagX + tw / 2, y);
        ctx.restore();
        return;
      }

      if (item.type === "text") {
        const a = this._pointToXY(item.p1, chart, series, candles);
        if (!a) return;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, plotW, plotH); ctx.clip();
        const txt = item.text || "Nota";
        ctx.font = "600 12px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
        const tw = ctx.measureText(txt).width + 16;
        ctx.fillStyle = "rgba(30, 34, 45, 0.92)";
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(a.x, a.y - 12, tw, 24, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#f0f3fa";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, a.x + 8, a.y);
        ctx.restore();
        return;
      }

      const a = this._pointToXY(item.p1, chart, series, candles);
      const b = this._pointToXY(item.p2 || item.p1, chart, series, candles);
      if (!a || !b) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, plotW, plotH);
      ctx.clip();

      if (item.type === "trendline") {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        for (const p of [a, b]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = "#131722";
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      } else if (item.type === "channel") {
        const cPt = item.p3 ? this._pointToXY(item.p3, chart, series, candles) : null;
        // Baseline
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();

        if (cPt) {
          // Parallel offset projected vertically from baseline
          const dy = cPt.y - (a.x === b.x ? a.y : a.y + ((b.y - a.y) * (cPt.x - a.x)) / (b.x - a.x));
          const a2 = { x: a.x, y: a.y + dy };
          const b2 = { x: b.x, y: b.y + dy };

          ctx.fillStyle = hexToRgba(color, 0.16);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b2.x, b2.y); ctx.lineTo(a2.x, a2.y);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = color;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y); ctx.stroke();

          // Dashed midline
          ctx.strokeStyle = hexToRgba(color, 0.7);
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y + dy / 2); ctx.lineTo(b.x, b.y + dy / 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (item.type === "rect") {
        const rx = Math.min(a.x, b.x), ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x), rh = Math.abs(b.y - a.y);
        ctx.fillStyle = hexToRgba(color, 0.22);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = hexToRgba(color, 0.9);
        ctx.lineWidth = 1.4;
        ctx.strokeRect(rx, ry, rw, rh);
        const hi = Math.max(item.p1.price, item.p2.price);
        const lo = Math.min(item.p1.price, item.p2.price);
        if (rw > 44 && rh > 16) {
          ctx.font = "600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillStyle = "#e2e6f0";
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(`Zona ${formatPrice(lo)} – ${formatPrice(hi)}`, rx + 6, ry + 5);
        }
      } else if (item.type === "long" || item.type === "short") {
        const isLong = item.type === "long";
        const entry = item.p1.price;
        const target = item.p2.price;
        const stop = item.stopPrice ?? (isLong ? entry * 0.975 : entry * 1.025);
        const yEntry = series.priceToCoordinate(entry);
        const yTarget = series.priceToCoordinate(target);
        const yStop = series.priceToCoordinate(stop);
        if (yEntry == null || yTarget == null || yStop == null) { ctx.restore(); return; }

        const x1 = Math.min(a.x, b.x);
        const x2 = Math.max(a.x, b.x, x1 + 95);
        const rw = x2 - x1;

        // Profit zone (green)
        const tpTop = Math.min(yEntry, yTarget);
        const tpH = Math.abs(yTarget - yEntry);
        ctx.fillStyle = "rgba(38, 166, 154, 0.24)";
        ctx.fillRect(x1, tpTop, rw, tpH);
        ctx.strokeStyle = "#26a69a";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x1, tpTop, rw, tpH);

        // Loss zone (red)
        const slTop = Math.min(yEntry, yStop);
        const slH = Math.abs(yStop - yEntry);
        ctx.fillStyle = "rgba(239, 83, 80, 0.24)";
        ctx.fillRect(x1, slTop, rw, slH);
        ctx.strokeStyle = "#ef5350";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x1, slTop, rw, slH);

        // Entry midline
        ctx.strokeStyle = "#b2b5be";
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(x1, yEntry); ctx.lineTo(x2, yEntry); ctx.stroke();

        // Metrics pills (iconic TradingView Long/Short labels)
        const reward = Math.abs(target - entry);
        const risk = Math.abs(entry - stop) || 1e-9;
        const rr = reward / risk;
        const tpPct = (reward / entry) * 100;
        const slPct = (risk / entry) * 100;

        ctx.font = "600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        const midLabel = `${isLong ? "LARGO" : "CORTO"} · R/B ${rr.toFixed(2)} · Entrada ${formatPrice(entry)}`;
        const tpLabel = `Objetivo: ${formatPrice(target)} (+${tpPct.toFixed(2)}%)`;
        const slLabel = `Stop: ${formatPrice(stop)} (-${slPct.toFixed(2)}%)`;

        const drawBadge = (txt, bg, yCenter) => {
          const bw = ctx.measureText(txt).width + 14;
          const bx = Math.max(4, Math.min(plotW - bw - 4, x1 + (rw - bw) / 2));
          ctx.fillStyle = bg;
          ctx.beginPath(); ctx.roundRect(bx, yCenter - 9, bw, 18, 3); ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, bx + bw / 2, yCenter);
        };

        drawBadge(midLabel, "#363a45", yEntry);
        if (tpH >= 18) drawBadge(tpLabel, "rgba(38,166,154,0.92)", isLong ? yTarget - 11 : yTarget + 11);
        if (slH >= 18) drawBadge(slLabel, "rgba(239,83,80,0.92)", isLong ? yStop + 11 : yStop - 11);
      } else if (item.type === "fib") {
        const x1 = Math.min(a.x, b.x);
        const x2 = Math.max(a.x, b.x, x1 + 60);
        const p1 = item.p1.price, p2 = item.p2.price, diff = p1 - p2;

        ctx.strokeStyle = "rgba(209,212,220,0.35)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);

        const ys = FIB_LEVELS.map((f) => {
          const price = p2 + diff * f.level;
          return { ...f, price, y: series.priceToCoordinate(price) };
        });

        for (let i = 0; i < ys.length - 1; i++) {
          if (ys[i].y == null || ys[i + 1].y == null) continue;
          ctx.fillStyle = ys[i + 1].fill;
          ctx.fillRect(x1, Math.min(ys[i].y, ys[i + 1].y), x2 - x1, Math.abs(ys[i + 1].y - ys[i].y));
        }

        ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        for (const f of ys) {
          if (f.y == null) continue;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = f.golden ? 2 : 1.2;
          ctx.beginPath(); ctx.moveTo(x1, f.y); ctx.lineTo(x2, f.y); ctx.stroke();
          const lbl = `${f.level.toFixed(f.level === 0 || f.level === 1 ? 0 : f.level === 0.5 ? 1 : 3)} (${formatPrice(f.price)})`;
          ctx.fillStyle = f.golden ? "#4dd0c4" : f.color;
          ctx.fillText(lbl, x1 + 5, f.y - 2);
        }
      } else if (item.type === "measure") {
        const rx = Math.min(a.x, b.x), ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x), rh = Math.abs(b.y - a.y);
        const dPrice = item.p2.price - item.p1.price;
        const pct = item.p1.price !== 0 ? (dPrice / item.p1.price) * 100 : 0;
        const isUp = dPrice >= 0;
        const accent = isUp ? "#2962ff" : "#ef5350";

        ctx.fillStyle = isUp ? "rgba(41,98,255,0.20)" : "rgba(239,83,80,0.20)";
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(rx, ry, rw, rh);

        ctx.beginPath();
        ctx.moveTo(rx, ry + rh / 2); ctx.lineTo(rx + rw, ry + rh / 2);
        ctx.moveTo(rx + rw / 2, ry); ctx.lineTo(rx + rw / 2, ry + rh);
        ctx.strokeStyle = hexToRgba(accent, 0.55);
        ctx.lineWidth = 1;
        ctx.stroke();

        const l1 = this._timeToLogical(item.p1.time, candles) ?? 0;
        const l2 = this._timeToLogical(item.p2.time, candles) ?? 0;
        const bars = Math.max(0, Math.round(Math.abs(l2 - l1)));
        const dur = formatDuration(item.p2.time - item.p1.time);
        const sign = dPrice >= 0 ? "+" : "";
        const line1 = `${sign}${formatPrice(dPrice)} (${sign}${pct.toFixed(2)}%)`;
        const line2 = `${bars} velas · ${dur}`;

        ctx.font = "600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        const boxW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 20;
        const boxH = 38;
        const boxX = Math.max(6, Math.min(plotW - boxW - 6, rx + rw / 2 - boxW / 2));
        const boxY = isUp ? Math.max(6, ry - boxH - 8) : Math.min(plotH - boxH - 6, ry + rh + 8);

        ctx.fillStyle = accent;
        ctx.beginPath(); ctx.roundRect(boxX, boxY, boxW, boxH, 5); ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(line1, boxX + boxW / 2, boxY + 13);
        ctx.font = "500 10.5px ui-sans-serif, system-ui, sans-serif";
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fillText(line2, boxX + boxW / 2, boxY + 28);
      }

      if (isDraft && item.type !== "measure") {
        const hint = item.type === "channel" && item.step === 2
          ? "3er clic: anchura del canal · Esc cancelar"
          : "Haz clic para fijar · Esc cancelar";
        ctx.font = "500 10px ui-sans-serif, system-ui, sans-serif";
        ctx.fillStyle = "rgba(255,255,255,0.78)";
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText(hint, Math.min(b.x + 8, plotW - 190), Math.max(18, b.y - 6));
      }

      ctx.restore();
    }
  }

  return { DrawingLayer, loadAllDrawings, saveAllDrawings, STORAGE_KEY };
})();
