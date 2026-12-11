'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const M = require('../assets/js/terminal/trader-math.js');
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const T = (pl, date = '2026-12-01', extra = {}) => ({symbol: 'EURUSD', pl, date, ...extra});

test('expectancy follows (win rate × average win) − (loss rate × average loss)', () => {
  const s = M.stats([T(200), T(100), T(-50), T(-50), T(0)]);
  assert.equal(s.n, 5); assert.equal(s.wins, 2); assert.equal(s.losses, 2); assert.equal(s.breakeven, 1);
  close(s.winRate, 0.5); close(s.avgWin, 150); close(s.avgLoss, 50);
  close(s.expectancy, 0.5 * 150 - 0.5 * 50); close(s.profitFactor, 3); close(s.payoff, 3);
  close(s.breakEvenWinRate, 50 / 200); assert.equal(s.sufficient, false); assert.equal(s.reliability, 'insufficient');
});
test('no losses gives an infinite profit factor, no trades gives nulls (never a fabricated number)', () => {
  assert.equal(M.stats([T(10)]).profitFactor, Infinity);
  const e = M.stats([]); assert.equal(e.winRate, null); assert.equal(e.expectancy, null); assert.equal(e.profitFactor, null);
});
test('fees and swap are reported but never subtracted twice from recorded P/L', () => {
  const s = M.stats([T(100, '2026-12-01', {fees: 5, swap: -2}), T(-40)]);
  close(s.net, 60); close(s.costs.fees, 5); close(s.costs.swap, -2); assert.equal(s.costs.sample, 1);
});
test('drawdown is measured peak to trough on the realized curve', () => {
  const d = M.drawdown([100, -30, -50, 40, -100, 200], 1000);
  close(d.max, 140); close(d.current, 0); close(d.maxPct, 140 / 1100);
  assert.deepEqual(M.streaks([1, -1, -1, -1, 2, -1]), {maxWins: 1, maxLosses: 3, currentLosses: 1, currentWins: 0});
});
test('direction is inferred from the stop and planned R:R from entry/stop/target', () => {
  const [t] = M.normalise([{symbol: 'eur/usd', pl: 1, entry: '1.1000', sl: '1.0950', tp: '1.1100'}]);
  assert.equal(t.side, 'long'); close(t.plannedRR, 2, 1e-6); assert.equal(t.symbol, 'EUR/USD');
});
test('Wilson interval brackets the observed rate', () => {
  const [lo, hi] = M.wilson(30, 50); assert.ok(lo < 0.6 && hi > 0.6 && lo > 0.45 && hi < 0.75);
  assert.equal(M.wilson(0, 0), null);
});
test('period P/L uses Monday-start weeks and calendar months', () => {
  const p = M.periodPL([T(10, '2026-12-10'), T(-4, '2026-12-08'), T(7, '2026-12-06'), T(3, '2026-11-30')], '2026-12-10');
  assert.deepEqual(p.day, {n: 1, net: 10}); assert.deepEqual(p.week, {n: 2, net: 6}); assert.deepEqual(p.month, {n: 3, net: 13});
});
test('losing-streak probability matches exact enumeration', () => {
  // brute force for n=6, k=3, q=0.4
  let exact = 0; for (let m = 0; m < 64; m++) { let run = 0, hit = false, p = 1; for (let i = 0; i < 6; i++) { const loss = (m >> i) & 1; p *= loss ? 0.4 : 0.6; run = loss ? run + 1 : 0; if (run >= 3) hit = true; } if (hit) exact += p; }
  close(M.probLosingStreak(0.4, 3, 6), exact, 1e-12); assert.equal(M.probLosingStreak(0.4, 7, 6), 0);
  close(M.probLosingStreak(1, 2, 5), 1);
});
test('risk of ruin is monotonic in risk per trade and in edge', () => {
  const low = M.riskOfRuin({p: 0.5, payoff: 1.5, riskPct: 0.01}), high = M.riskOfRuin({p: 0.5, payoff: 1.5, riskPct: 0.05});
  assert.ok(low >= 0 && low < high && high <= 1, `${low} ${high}`);
  const worse = M.riskOfRuin({p: 0.4, payoff: 1, riskPct: 0.05}); assert.ok(worse > high);
  assert.equal(M.riskOfRuin({p: 0, payoff: 1, riskPct: 0.01}), null);
});
test('position sizes round down so risk never exceeds the plan', () => {
  const fx = M.positionSize({kind: 'forex', balance: 10000, riskPct: 1, entry: 1.1, stop: 1.095});
  assert.equal(fx.units, 0.2); assert.ok(fx.actualRisk <= 100 + 1e-9); close(fx.pips, 50, 1e-6);
  const st = M.positionSize({kind: 'stock', balance: 25000, riskPct: 0.5, entry: 185.2, stop: 182.5});
  assert.equal(st.units, 46); assert.ok(st.actualRisk <= 125);
  const fut = M.positionSize({kind: 'futures', balance: 50000, riskPct: 1, entry: 6000, stop: 5990, tickValue: 12.5, tickSize: 0.25});
  assert.equal(fut.units, 1); close(fut.perUnitRisk, 500);
  assert.equal(M.positionSize({kind: 'stock', balance: 1000, riskPct: 1, entry: 10, stop: 10}), null);
});
test('a failed mandatory rule is never hidden by a high pass count', () => {
  const plan = {maxRiskPct: 1, minRR: 1.5, maxTrades: 5, maxDailyLossPct: 3};
  const ok = M.validate({direction: 'long', entry: 100, stop: 98, target: 106, balance: 10000, riskPct: 0.5, plan, events: [], symbol: 'AAPL', checklist: {'Checked news': true}});
  assert.equal(ok.verdict, 'Rules Satisfied');
  const bad = M.validate({direction: 'long', entry: 100, stop: 98, target: 106, balance: 10000, riskPct: 2, plan, events: [], symbol: 'AAPL', checklist: {'Checked news': true}});
  assert.equal(bad.verdict, 'Rules Not Satisfied'); assert.ok(bad.passed >= 4);
  const wrongSide = M.validate({direction: 'short', entry: 100, stop: 98, target: 90, balance: 10000, riskPct: 0.5, plan, events: []});
  assert.equal(wrongSide.verdict, 'Rules Not Satisfied');
  const missing = M.validate({direction: 'long', entry: 100, stop: 98, plan, events: []});
  assert.equal(missing.verdict, 'Insufficient Data');
  const limit = M.validate({direction: 'long', entry: 100, stop: 98, target: 106, balance: 10000, riskPct: 0.5, plan, todayPL: -400, events: []});
  assert.equal(limit.verdict, 'Rules Not Satisfied');
  const ev = M.validate({direction: 'long', entry: 1.1, stop: 1.09, target: 1.13, balance: 10000, riskPct: 0.5, plan, symbol: 'EURUSD', now: Date.parse('2026-12-10T13:20:00Z'), events: [{impact: 'high', currency: 'USD', name: 'CPI', time: '2026-12-10T13:30:00Z'}]});
  assert.equal(ev.verdict, 'Caution');
});
test('discipline score needs enough records', () => {
  const few = M.discipline([T(1), T(-1)], {maxTrades: 1}); assert.equal(few.score, null);
  const many = Array.from({length: 12}, (_, i) => T(i % 3 ? 5 : -5, `2026-11-${String(10 + i).padStart(2, '0')}`, {entry: 1, sl: 0.9, tp: 1.2}));
  const d = M.discipline(many, {maxTrades: 3, minRR: 1.5}); assert.equal(d.score, 100);
});
