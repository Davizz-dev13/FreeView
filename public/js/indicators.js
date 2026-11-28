// FreeView — Technical Indicators Engine (1:1 TradingView math + exact bar-index alignment)
window.TabIndicators = (() => {
  function toHeikinAshi(candles) {
    const out = [];
    let prevOpen = null;
    let prevClose = null;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const haClose = (c.open + c.high + c.low + c.close) / 4;
      const haOpen = prevOpen === null ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2;
      const haHigh = Math.max(c.high, haOpen, haClose);
      const haLow = Math.min(c.low, haOpen, haClose);
      out.push({ time: c.time, open: haOpen, high: haHigh, low: haLow, close: haClose, volume: c.volume || 0 });
      prevOpen = haOpen;
      prevClose = haClose;
    }
    return out;
  }

  function calcSMA(candles, period = 20) {
    const p = Math.max(1, Math.floor(period));
    const out = [];
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
      sum += candles[i].close;
      if (i >= p) sum -= candles[i - p].close;
      if (i >= p - 1) out.push({ time: candles[i].time, value: sum / p });
    }
    return out;
  }

  function calcEMAValues(values, period) {
    const p = Math.max(1, Math.floor(period));
    const k = 2 / (p + 1);
    const out = new Array(values.length).fill(null);
    if (values.length < p) return out;
    let sum = 0;
    for (let i = 0; i < p; i++) sum += values[i];
    let ema = sum / p;
    out[p - 1] = ema;
    for (let i = p; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  function calcEMA(candles, period = 21) {
    const closes = candles.map((c) => c.close);
    const vals = calcEMAValues(closes, period);
    const out = [];
    for (let i = 0; i < candles.length; i++) {
      if (vals[i] !== null) out.push({ time: candles[i].time, value: vals[i] });
    }
    return out;
  }

  function calcBollinger(candles, period = 20, mult = 2) {
    const p = Math.max(2, Math.floor(period));
    const m = Number(mult) || 2;
    const upper = [], middle = [], lower = [];
    for (let i = p - 1; i < candles.length; i++) {
      let sum = 0;
      for (let j = i - p + 1; j <= i; j++) sum += candles[j].close;
      const mean = sum / p;
      let sq = 0;
      for (let j = i - p + 1; j <= i; j++) {
        const d = candles[j].close - mean;
        sq += d * d;
      }
      const std = Math.sqrt(sq / p);
      const t = candles[i].time;
      middle.push({ time: t, value: mean });
      upper.push({ time: t, value: mean + m * std });
      lower.push({ time: t, value: mean - m * std });
    }
    return { upper, middle, lower };
  }

  function calcVWAP(candles) {
    const out = [];
    let cumPV = 0, cumV = 0, lastDay = null;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const dayKey = Math.floor(c.time / 86400);
      if (lastDay !== null && dayKey !== lastDay) { cumPV = 0; cumV = 0; }
      lastDay = dayKey;
      const typical = (c.high + c.low + c.close) / 3;
      const vol = c.volume > 0 ? c.volume : 1;
      cumPV += typical * vol;
      cumV += vol;
      out.push({ time: c.time, value: cumPV / cumV });
    }
    return out;
  }

  function calcDonchian(candles, period = 20) {
    const p = Math.max(2, Math.floor(period));
    const upper = [], middle = [], lower = [];
    for (let i = p - 1; i < candles.length; i++) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - p + 1; j <= i; j++) {
        if (candles[j].high > hi) hi = candles[j].high;
        if (candles[j].low < lo) lo = candles[j].low;
      }
      const t = candles[i].time;
      upper.push({ time: t, value: hi });
      lower.push({ time: t, value: lo });
      middle.push({ time: t, value: (hi + lo) / 2 });
    }
    return { upper, middle, lower };
  }

  function calcSuperTrend(candles, period = 10, mult = 3) {
    const p = Math.max(2, Math.floor(period));
    const m = Number(mult) || 3;
    if (candles.length < p + 1) return { combined: [] };

    const tr = new Array(candles.length).fill(0);
    tr[0] = candles[0].high - candles[0].low;
    for (let i = 1; i < candles.length; i++) {
      const c = candles[i], prevC = candles[i - 1].close;
      tr[i] = Math.max(c.high - c.low, Math.abs(c.high - prevC), Math.abs(c.low - prevC));
    }

    const atr = new Array(candles.length).fill(null);
    let sum = 0;
    for (let i = 0; i < p; i++) sum += tr[i];
    atr[p - 1] = sum / p;
    for (let i = p; i < candles.length; i++) atr[i] = (atr[i - 1] * (p - 1) + tr[i]) / p;

    const finalUpper = new Array(candles.length).fill(null);
    const finalLower = new Array(candles.length).fill(null);
    const dir = new Array(candles.length).fill(1);
    const combined = [];

    for (let i = p - 1; i < candles.length; i++) {
      const c = candles[i];
      const hl2 = (c.high + c.low) / 2;
      const basicUpper = hl2 + m * atr[i];
      const basicLower = hl2 - m * atr[i];

      if (i === p - 1) {
        finalUpper[i] = basicUpper;
        finalLower[i] = basicLower;
        dir[i] = 1;
      } else {
        const prevClose = candles[i - 1].close;
        finalUpper[i] = (basicUpper < finalUpper[i - 1] || prevClose > finalUpper[i - 1]) ? basicUpper : finalUpper[i - 1];
        finalLower[i] = (basicLower > finalLower[i - 1] || prevClose < finalLower[i - 1]) ? basicLower : finalLower[i - 1];
        dir[i] = dir[i - 1] === 1
          ? (c.close < finalLower[i] ? -1 : 1)
          : (c.close > finalUpper[i] ? 1 : -1);
      }
      combined.push({
        time: c.time,
        value: dir[i] === 1 ? finalLower[i] : finalUpper[i],
        color: dir[i] === 1 ? "#26a69a" : "#ef5350",
      });
    }
    return { combined };
  }

  // Wilder's RSI with exact whitespace padding so sub-pane aligns 1:1 with main chart bars
  function calcRSI(candles, period = 14, smaPeriod = 14) {
    const p = Math.max(2, Math.floor(period));
    if (candles.length <= p) return { rsi: [], sma: [], lastValue: null };

    let gainSum = 0, lossSum = 0;
    for (let i = 1; i <= p; i++) {
      const diff = candles[i].close - candles[i - 1].close;
      if (diff >= 0) gainSum += diff; else lossSum -= diff;
    }
    let avgGain = gainSum / p;
    let avgLoss = lossSum / p;

    const rsi = [];
    const numericVals = [];
    for (let i = 0; i < p; i++) {
      rsi.push({ time: candles[i].time }); // Whitespace keeps logical index 1:1!
    }

    const pushRsi = (idx) => {
      const val = avgLoss === 0 ? 100 : (avgGain === 0 ? 0 : 100 - 100 / (1 + avgGain / avgLoss));
      rsi.push({ time: candles[idx].time, value: val });
      numericVals.push({ idx, val });
    };
    pushRsi(p);

    for (let i = p + 1; i < candles.length; i++) {
      const diff = candles[i].close - candles[i - 1].close;
      avgGain = (avgGain * (p - 1) + (diff > 0 ? diff : 0)) / p;
      avgLoss = (avgLoss * (p - 1) + (diff < 0 ? -diff : 0)) / p;
      pushRsi(i);
    }

    const sma = [];
    const sp = Math.max(2, Math.floor(smaPeriod || 14));
    const smaByIdx = new Map();
    let sSum = 0;
    for (let i = 0; i < numericVals.length; i++) {
      sSum += numericVals[i].val;
      if (i >= sp) sSum -= numericVals[i - sp].val;
      if (i >= sp - 1) smaByIdx.set(numericVals[i].idx, sSum / sp);
    }
    for (let i = 0; i < candles.length; i++) {
      if (smaByIdx.has(i)) sma.push({ time: candles[i].time, value: smaByIdx.get(i) });
      else sma.push({ time: candles[i].time });
    }

    const lastValue = numericVals.length ? numericVals[numericVals.length - 1].val : null;
    return { rsi, sma, lastValue };
  }

  // MACD with exact whitespace padding so sub-pane aligns 1:1 with main chart bars
  function calcMACD(candles, fast = 12, slow = 26, signal = 9) {
    const closes = candles.map((c) => c.close);
    const emaFast = calcEMAValues(closes, fast);
    const emaSlow = calcEMAValues(closes, slow);

    const macdRaw = [];
    const macdIdx = [];
    const macdMap = new Map();
    for (let i = 0; i < candles.length; i++) {
      if (emaFast[i] !== null && emaSlow[i] !== null) {
        const v = emaFast[i] - emaSlow[i];
        macdRaw.push(v);
        macdIdx.push(i);
        macdMap.set(i, v);
      }
    }

    const sigRaw = calcEMAValues(macdRaw, signal);
    const sigMap = new Map();
    const histMap = new Map();
    let prevHist = null;
    for (let j = 0; j < macdRaw.length; j++) {
      if (sigRaw[j] !== null) {
        const idx = macdIdx[j];
        const sVal = sigRaw[j];
        const hVal = macdRaw[j] - sVal;
        sigMap.set(idx, sVal);
        let color;
        if (hVal >= 0) color = prevHist !== null && hVal < prevHist ? "#b2dfdb" : "#26a69a";
        else color = prevHist !== null && hVal > prevHist ? "#ffcdd2" : "#ef5350";
        histMap.set(idx, { value: hVal, color });
        prevHist = hVal;
      }
    }

    const macd = [], signalLine = [], histogram = [];
    for (let i = 0; i < candles.length; i++) {
      const t = candles[i].time;
      macd.push(macdMap.has(i) ? { time: t, value: macdMap.get(i) } : { time: t });
      signalLine.push(sigMap.has(i) ? { time: t, value: sigMap.get(i) } : { time: t });
      histogram.push(histMap.has(i) ? { time: t, ...histMap.get(i) } : { time: t });
    }

    const lastValue = macdRaw.length ? macdRaw[macdRaw.length - 1] : null;
    return { macd, signal: signalLine, histogram, lastValue };
  }

  return {
    toHeikinAshi, calcSMA, calcEMA, calcBollinger, calcVWAP, calcDonchian, calcSuperTrend, calcRSI, calcMACD,
  };
})();
