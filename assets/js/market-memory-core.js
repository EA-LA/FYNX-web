/* FYNX Market Memory · statistics engine (browser and Node).
 *
 * How did a market move after a type of event, compared with how it moves on ordinary days?
 *
 * Inputs are completed daily bars ({time, open, high, low, close}) and event dates. For each event:
 *   base     the last daily close before the event day (nothing on or after the event is used for the base)
 *   1 day    the close of the event day (first bar on or after the event date)
 *   7 days   the last close on or before event date + 7 calendar days
 *   30 days  the last close on or before event date + 30 calendar days
 * The same measurement from every other day in the same history is the baseline. The comparison reports the
 * typical move size on event days against ordinary days, the share of up moves with a Wilson 95% interval, and a
 * Welch t-test on the mean. Moves are also shown in ATR units (14-day average true range before the event) so that
 * quiet and volatile years are comparable.
 *
 * Minute and hour windows (1m to 4h) need intraday bars at the release time. The public archive holds daily bars,
 * so those windows are reported as not available instead of being estimated from daily data.
 *
 * Historical behaviour is a description of the past sample. It does not establish cause and does not predict. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxMarketMemory = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const MIN_SAMPLE = 8;
  const HORIZONS = [
    {id: '1m', label: '1 minute', intraday: true}, {id: '5m', label: '5 minutes', intraday: true}, {id: '15m', label: '15 minutes', intraday: true},
    {id: '30m', label: '30 minutes', intraday: true}, {id: '1h', label: '1 hour', intraday: true}, {id: '4h', label: '4 hours', intraday: true},
    {id: '1d', label: '24 hours', days: 0}, {id: '7d', label: '7 days', days: 7}, {id: '30d', label: '30 days', days: 30}
  ];
  const dayOf = t => new Date(typeof t === 'number' ? t : Date.parse(t)).toISOString().slice(0, 10);

  /** Sorted, validated daily series. Bars with non-positive or inconsistent prices are rejected. */
  function series(bars) {
    const rows = (Array.isArray(bars) ? bars : []).map(b => ({d: dayOf(b.time), o: +b.open, h: +b.high, l: +b.low, c: +b.close}))
      .filter(b => [b.o, b.h, b.l, b.c].every(v => Number.isFinite(v) && v > 0) && b.h >= Math.max(b.o, b.c) - 1e-9 && b.l <= Math.min(b.o, b.c) + 1e-9)
      .sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
    const out = []; for (const r of rows) if (!out.length || out[out.length - 1].d !== r.d) out.push(r);
    return out;
  }
  // Binary searches over the date strings.
  function firstOnOrAfter(s, d) { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].d < d) lo = m + 1; else hi = m; } return lo < s.length ? lo : -1; }
  function lastOnOrBefore(s, d) { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].d <= d) lo = m + 1; else hi = m; } return lo - 1; }
  function atrBefore(s, i, n = 14) {
    if (i < n + 1) return null;
    let sum = 0; for (let k = i - n; k < i; k++) sum += Math.max(s[k].h - s[k].l, Math.abs(s[k].h - s[k - 1].c), Math.abs(s[k].l - s[k - 1].c));
    return sum / n;
  }
  /** One measurement from the close before `date`. Returns null when the window is not complete in the data. */
  function measure(s, date, h) {
    const start = firstOnOrAfter(s, date); if (start <= 0) return null;
    const baseIdx = start - 1, base = s[baseIdx].c;
    let endIdx;
    if (h.days === 0) { endIdx = start; if (s[start].d > dayOf(Date.parse(date) + 4 * DAY)) return null; }   // event fell in a long market closure
    else {
      const end = dayOf(Date.parse(date) + h.days * DAY);
      if (s[s.length - 1].d < end) return null;   // the window has not finished yet
      endIdx = lastOnOrBefore(s, end); if (endIdx < start) return null;
    }
    const close = s[endIdx].c, atr = atrBefore(s, baseIdx + 1);
    return {base, close, from: s[baseIdx].d, to: s[endIdx].d, pct: (close / base - 1) * 100, atr: atr ? (close - base) / atr : null};
  }

  /* ---- statistics ---- */
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  function wilson(k, n, z = 1.959964) {
    if (!n) return {lo: null, hi: null};
    const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return {lo: (c - r) / d, hi: (c + r) / d};
  }
  // Regularized incomplete beta (Numerical Recipes continued fraction) for Student-t p-values.
  function lgamma(x) { const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const c of g) s += c / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
  function betacf(a, b, x) {
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap; if (Math.abs(d) < 1e-30) d = 1e-30; d = 1 / d; let h = d;
    for (let m = 1; m <= 200; m++) {
      const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; const del = d * c; h *= del;
      if (Math.abs(del - 1) < 3e-12) break;
    }
    return h;
  }
  function ibeta(a, b, x) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  const tTwoSided = (t, df) => df > 0 && Number.isFinite(t) ? ibeta(df / 2, 0.5, df / (df + t * t)) : null;
  /** Welch's t-test: event sample against baseline sample. */
  function welch(a, b) {
    if (a.length < 2 || b.length < 2) return {t: null, df: null, p: null};
    const va = sd(a) ** 2 / a.length, vb = sd(b) ** 2 / b.length, se = Math.sqrt(va + vb);
    if (!(se > 0)) return {t: null, df: null, p: null};
    const t = (mean(a) - mean(b)) / se, df = (va + vb) ** 2 / (va * va / (a.length - 1) + vb * vb / (b.length - 1));
    return {t, df, p: tTwoSided(t, df)};
  }
  function describe(values) {
    const n = values.length; if (!n) return {n: 0};
    const up = values.filter(v => v > 0).length, ci = wilson(up, n), abs = values.map(Math.abs);
    return {n, mean: mean(values), median: median(values), sd: sd(values), min: Math.min(...values), max: Math.max(...values), up, upShare: up / n, upLo: ci.lo, upHi: ci.hi, meanAbs: mean(abs), medianAbs: median(abs)};
  }

  /**
   * study(bars, events, {horizons, baseline: true}) →
   *   {market range, horizons: [{id, label, status, event: describe, baseline: describe, sizeRatio, test, rows}]}
   * `events` is an array of {date: 'YYYY-MM-DD', ...}. Events outside the bar history are skipped and counted.
   */
  function study(bars, events, opts = {}) {
    const s = series(bars), wanted = new Set(opts.horizons || HORIZONS.map(h => h.id));
    if (s.length < 60) return {status: 'insufficient-history', bars: s.length, horizons: []};
    const evs = [...new Map((Array.isArray(events) ? events : []).filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e?.date || '')).map(e => [e.date, e])).values()].sort((a, b) => a.date.localeCompare(b.date));
    const eventDays = new Set(evs.map(e => e.date));
    const inRange = evs.filter(e => e.date > s[0].d && e.date <= s[s.length - 1].d);
    const out = {status: 'ok', from: s[0].d, to: s[s.length - 1].d, bars: s.length, events: evs.length, eventsInRange: inRange.length, horizons: []};
    for (const h of HORIZONS) {
      if (!wanted.has(h.id)) continue;
      if (h.intraday) { out.horizons.push({id: h.id, label: h.label, status: 'needs-intraday'}); continue; }
      const rows = [];
      for (const e of inRange) { const m = measure(s, e.date, h); if (m) rows.push({...e, ...m}); }
      const ev = rows.map(r => r.pct), evAtr = rows.map(r => r.atr).filter(Number.isFinite);
      let baseline = null, test = null, sizeRatio = null, atrDescribe = evAtr.length ? describe(evAtr) : {n: 0};
      if (opts.baseline !== false) {
        // Every ordinary day in the same history, measured the same way. Event days are excluded.
        const base = [];
        for (let i = 1; i < s.length; i++) { if (eventDays.has(s[i].d)) continue; const m = measure(s, s[i].d, h); if (m) base.push(m.pct); }
        baseline = describe(base);
        if (ev.length >= 2 && base.length >= 2) { test = welch(ev, base); sizeRatio = baseline.meanAbs > 0 ? describe(ev).meanAbs / baseline.meanAbs : null; }
      }
      out.horizons.push({id: h.id, label: h.label, status: rows.length >= MIN_SAMPLE ? 'ok' : rows.length ? 'small-sample' : 'no-events',
        event: describe(ev), eventAtr: atrDescribe, baseline, sizeRatio, test, rows});
    }
    return out;
  }

  /** Plain-language reading of one horizon, worded so a description is never presented as a forecast. */
  function sentence(h, market, eventName) {
    if (!h || h.status === 'needs-intraday') return `${h?.label || 'This window'}: needs intraday prices at the release time, which the public archive does not hold.`;
    const e = h.event;
    if (!e || !e.n) return `No ${eventName} in the ${market} history could be measured over ${h.label}.`;
    const pct = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
    let txt = `Across ${e.n} ${eventName}${e.n === 1 ? '' : 's'}, ${market} rose over ${h.label} ${e.up} time${e.up === 1 ? '' : 's'} (${Math.round(e.upShare * 100)}%), with a median move of ${pct(e.median)}.`;
    if (h.sizeRatio != null) txt += ` The typical move size was ${h.sizeRatio.toFixed(2)}× an ordinary ${h.label === '24 hours' ? 'day' : h.label + ' window'}.`;
    if (h.status === 'small-sample') txt += ` With fewer than ${MIN_SAMPLE} events this is too small a sample to read much into.`;
    else if (h.test?.p != null) txt += h.test.p < 0.05 ? ' The difference in average move from ordinary days is statistically significant at the 5% level in this sample.' : ' The average move is not statistically different from ordinary days in this sample.';
    return txt;
  }


  /** Average path around events, in trading days: offset 0 is the event day, the base is the close before it.
   *  Returns [{k, mean, lo, hi, n}] with a 95% band (mean ± 1.96 standard errors) and the same path for ordinary days. */
  function path(bars, events, {before = 5, after = 22} = {}) {
    const s = series(bars), want = new Set((events || []).map(e => typeof e === 'string' ? e : e?.date).filter(Boolean));
    const collect = idxs => {
      const out = [];
      for (let k = -before; k <= after; k++) {
        const v = [];
        for (const i of idxs) { const j = i + k, base = s[i - 1]; if (base && j >= 0 && j < s.length && i + after < s.length) v.push((s[j].c / base.c - 1) * 100); }
        if (v.length) { const m = mean(v), se = v.length > 1 ? sd(v) / Math.sqrt(v.length) : 0; out.push({k, mean: m, lo: m - 1.96 * se, hi: m + 1.96 * se, n: v.length}); }
      }
      return out;
    };
    const ev = [], base = [];
    for (const e of [...want]) { const i = firstOnOrAfter(s, e); if (i > before && s[i].d <= dayOf(Date.parse(e) + 4 * DAY)) ev.push(i); }
    const evSet = new Set(ev);
    for (let i = before + 1; i < s.length - after; i++) if (!evSet.has(i)) base.push(i);
    return {event: collect(ev), baseline: collect(base), events: ev.length};
  }

  /** "0.4%", "215K", "-1.2M", "<0.1%" → number in the release's own unit (K/M/B/T scaled). null when not numeric. */
  function parseValue(v) {
    if (v == null) return null;
    const m = String(v).trim().replace(/,/g, '').match(/^[<>]?\s*(-?\d+(?:\.\d+)?)\s*([KMBT%]?)$/i);
    if (!m) return null;
    const scale = {K: 1e3, M: 1e6, B: 1e9, T: 1e12}[m[2].toUpperCase()] || 1;
    return Number(m[1]) * scale;
  }
  /** Above, below or in line with the published forecast. */
  function surprise(row) {
    const a = parseValue(row.actual), f = parseValue(row.forecast);
    if (a == null || f == null) return null;
    return a > f ? 'above' : a < f ? 'below' : 'inline';
  }

  return {HORIZONS, MIN_SAMPLE, series, measure, study, path, parseValue, surprise, describe, wilson, welch, tTwoSided, sentence, _internal: {firstOnOrAfter, lastOnOrBefore, atrBefore, ibeta}};
});
