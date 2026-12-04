// IV around an event (site-qa run 139): hand-worked examples, an independent
// Black-Scholes check by numerical integration, validation, history and the
// lesson wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const I = require('../assets/js/iv-event.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const lesson = { spot: 100, year: 365, d1: 7, iv1: 60, d2: 35, iv2: 40 };

test('lesson example: 60% over 7 days, 40% over 35 days', () => {
  const r = I.analyse(lesson);
  // base^2 = (1600*35 - 3600*7) / 28 = 1100; event^2 = 25200 - 1100*6 = 18600
  near(r.base, Math.sqrt(1100));
  near(r.eventDay, Math.sqrt(18600 / 365));
  near(r.typical, Math.sqrt(2 / Math.PI) * Math.sqrt(18600 / 365));
  near(r.ivDrop, 60 - Math.sqrt(1100));
  // ATM straddle ~ 0.8 x S x vol x sqrt(T): 0.7979 x 100 x 0.6 x sqrt(7/365) = 6.63
  near(r.straddle, 6.6278, 1e-3);
  near(r.call, r.put, 1e-9); // zero rates, ATM: call = put
  assert.equal(r.rows.length, 9);
  assert.ok(r.straddleBreakeven.up > r.typical && r.straddleBreakeven.down < -r.typical);
  assert.ok(r.callBreakeven > 0 && r.callBreakeven < r.typical);
  // the no-move row loses exactly straddle - value after
  near(r.rows[4].straddle, r.noMoveStraddle - r.straddle);
  assert.ok(r.rows[4].call < 0, 'no move: the call loses from the IV drop');
});

test('break-evens really are where the P&L crosses zero', () => {
  const r = I.analyse(lesson);
  const base = r.base / 100, T = 6 / 365;
  const after = (m) => I.bs(100 * (1 + m / 100), 100, base, T);
  near(after(r.straddleBreakeven.up).call + after(r.straddleBreakeven.up).put, r.straddle, 1e-6);
  near(after(r.straddleBreakeven.down).call + after(r.straddleBreakeven.down).put, r.straddle, 1e-6);
  near(after(r.callBreakeven).call, r.call, 1e-6);
});

test('trading-day count and a front option that expires on the event day', () => {
  const r = I.analyse({ spot: 50, year: 252, d1: 3, iv1: 80, d2: 23, iv2: 45 });
  near(r.base, Math.sqrt((2025 * 23 - 6400 * 3) / 20));
  near(r.eventDay, Math.sqrt((19200 - 1368.75 * 2) / 252));
  const e = I.analyse({ spot: 100, year: 365, d1: 1, iv1: 120, d2: 30, iv2: 40 });
  assert.ok(!e.error);
  // after the event only intrinsic value remains
  near(e.noMoveStraddle, 0);
  const up = e.rows[8];
  near(up.straddle + e.straddle, Math.abs(up.price - 100), 1e-9);
});

test('independent Black-Scholes check (numerical integration over the lognormal)', () => {
  const integrate = (S, K, v, t) => {
    const sd = v * Math.sqrt(t); let sum = 0; const n = 20000, lo = -9, hi = 9, h = (hi - lo) / n;
    for (let k = 0; k <= n; k++) {
      const z = lo + k * h; const w = (k === 0 || k === n) ? 1 : (k % 2 ? 4 : 2);
      const ST = S * Math.exp(-0.5 * sd * sd + sd * z);
      sum += w * Math.max(0, ST - K) * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
    }
    return sum * h / 3;
  };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 60; n++) {
    const S = 20 + rnd() * 300, K = S * (0.7 + rnd() * 0.6), v = 0.05 + rnd() * 1.5, t = 1 / 365 + rnd() * 0.5;
    const r = I.bs(S, K, v, t);
    near(r.call, integrate(S, K, v, t), 1e-4 * S);
    near(r.put, r.call - S + K, 1e-9);
  }
  near(I.normCdf(0), 0.5, 1e-7);
  near(I.normCdf(1.96), 0.9750021, 1e-6);
});

test('extreme event moves omit impossible underlying prices without dropping valid scenarios', () => {
  for (const year of [365, 252]) {
    const input = { spot: 100, year, d1: 30, iv1: 500, d2: 60, iv2: 360 };
    const r = I.analyse(input);
    assert.ok(!r.error);
    assert.ok(r.rows.length < I.MOVE_STEPS.length);
    assert.deepEqual(r.rows.map(row => row.step), I.MOVE_STEPS.filter(step => step * r.typical > -100));
    for (const row of r.rows) {
      assert.ok(row.price > 0);
      assert.ok([row.price, row.straddle, row.call, row.put].every(Number.isFinite));
      const after = I.bs(row.price, input.spot, r.base / 100, (input.d1 - 1) / year);
      near(row.straddle, after.call + after.put - r.straddle);
    }
  }
});

test('impossible term structures and bad inputs are explained, not computed', () => {
  assert.match(I.analyse({ ...lesson, iv2: 20 }).error, /less total variance/);
  assert.match(I.analyse({ ...lesson, iv1: 30 }).error, /no extra variance/);
  assert.match(I.analyse({ ...lesson, d2: 7 }).error, /more days left/);
  assert.match(I.analyse({ ...lesson, d1: 0 }).error, /at least 1/);
  assert.match(I.analyse({ ...lesson, d1: 2.5 }).error, /whole number/);
  assert.match(I.analyse({ ...lesson, spot: NaN }).error, /underlying price/);
  assert.match(I.analyse({ ...lesson, year: 360 }).error, /365/);
  assert.equal(I.parseNumber('1,5'), NaN);
  assert.equal(I.parseNumber('1,250.5'), 1250.5);
  assert.equal(I.parseNumber('60%'), 60);
});

test('IV rank and percentile', () => {
  const p = I.parseReadings(I.EXAMPLE_HISTORY);
  assert.equal(p.values.length, 20);
  const h = I.history(38, p.values);
  assert.equal(h.low, 24); assert.equal(h.high, 52); near(h.rank, 50); near(h.percentile, 80); near(h.median, 30.5);
  assert.equal(I.history(60, p.values).outside, 'above');
  assert.equal(I.history(30, [30, 30, 30, 30, 30]).rank, null);
  assert.match(I.history(30, [1, 2, 3]).error, /five/);
  assert.match(I.parseReadings('20, abc').error, /abc/);
  assert.deepEqual(I.parseReadings('20\n21;22 23, 24').values, [20, 21, 22, 23, 24]);
});

test('saved state round trip and storage failures', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = { spot: '100', year: '365', d1: '7', iv1: '60', d2: '35', iv2: '40', cur: '', hist: '20 21' };
  assert.equal(I.saveState(mem, state), true);
  assert.deepEqual(I.loadState(mem), state);
  assert.equal(I.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(I.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(I.loadState({ getItem() { return '[1]'; } }), null);
  assert.deepEqual(I.loadState({ getItem() { return JSON.stringify({ spot: 5, d1: '3' }); } }), { d1: '3' });
});

test('lesson page carries the box, its assets and the generator config', () => {
  const route = '/learn/lessons/options/iv-regimes-and-strategy-selection.html';
  const html = readFileSync(join(__dirname, '..' + route), 'utf8');
  const t = require('../content/lesson-tools.cjs')[route];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  assert.ok(html.includes(t.head), 'page has the generator head');
  assert.ok(html.includes('<a href="#iveBox">Try the numbers</a>'));
  for (const id of ['iveSpot', 'iveYear', 'iveD1', 'iveIv1', 'iveD2', 'iveIv2', 'iveStatus', 'iveMove', 'iveBase', 'iveDrop', 'iveStr', 'iveRows', 'iveNote', 'iveCur', 'iveHist', 'iveHistExample', 'iveHistClear', 'iveHistOut', 'iveSaveMsg']) assert.ok(html.includes(`id="${id}"`), id);
});
