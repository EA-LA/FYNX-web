'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {YahooDailyProvider, ResilientProvider} = require('./refresh-public-research.cjs');
const DAY = 86400000;
const day = s => s + 'T00:00:00.000Z';
// Yahoo FX timestamps are the session date at 00:00 London-ish; indices carry the exchange open. Both map to the date.
function yahooChart(rows, gmtoffset = 0) {
  return {chart: {result: [{meta: {gmtoffset}, timestamp: rows.map(r => r.t), indicators: {quote: [{open: rows.map(r => r.o), high: rows.map(r => r.h), low: rows.map(r => r.l), close: rows.map(r => r.c)}]}}]}};
}
const sec = s => Date.parse(day(s)) / 1000;
test('fallback bars are scaled to the archive on overlapping sessions and incomplete days are dropped', async () => {
  const ref = [{time: day('2026-12-01'), close: 100}, {time: day('2026-12-02'), close: 101}, {time: day('2026-12-03'), close: 102}];
  const rows = [['2026-12-01', 102], ['2026-12-02', 103.02], ['2026-12-03', 104.04], ['2026-12-04', 105.06], ['2026-12-05', 106.08]].map(([d, c]) => ({t: sec(d) + 14.5 * 3600, o: c, h: c * 1.01, l: c * 0.99, c}));
  rows.push({t: sec('2026-12-05') + 3600, o: null, h: null, l: null, c: null});
  const p = new YahooDailyProvider({fetcher: async () => yahooChart(rows, -18000), now: () => Date.parse(day('2026-12-05')) + 3600000});
  const bars = await p.history({symbol: {id: 'SPX500'}, from: day('2026-12-01'), to: day('2026-12-06'), reference: ref});
  assert.deepEqual(bars.map(b => b.time.slice(0, 10)), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.ok(Math.abs(bars.fallbackScale - 1 / 1.02) < 1e-9);
  assert.ok(Math.abs(bars[0].close - 100) < 1e-6 && Math.abs(bars[3].close - 103) < 1e-6);
  assert.ok(bars.every(b => b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close)));
});
test('fallback refuses to splice without enough overlap or with a mismatched series', async () => {
  const rows = [['2026-12-01', 100], ['2026-12-02', 100]].map(([d, c]) => ({t: sec(d), o: c, h: c, l: c, c}));
  const p = new YahooDailyProvider({fetcher: async () => yahooChart(rows), now: () => Date.parse(day('2026-12-09'))});
  await assert.rejects(p.history({symbol: {id: 'EURUSD'}, from: day('2026-12-01'), to: day('2026-12-08'), reference: [{time: day('2026-12-01'), close: 100}]}), {providerFailure: 'alignment'});
  const off = [['2026-12-01', 2], ['2026-12-02', 2], ['2026-12-03', 2]].map(([d, c]) => ({t: sec(d), o: c, h: c, l: c, c}));
  const q = new YahooDailyProvider({fetcher: async () => yahooChart(off), now: () => Date.parse(day('2026-12-09'))});
  await assert.rejects(q.history({symbol: {id: 'EURUSD'}, from: day('2026-12-01'), to: day('2026-12-08'), reference: ['01', '02', '03'].map(d => ({time: day('2026-12-' + d), close: 1}))}), {providerFailure: 'alignment'});
});
test('resilient provider uses the fallback only for access, connection and rate failures', async () => {
  const deny = {history: async () => { throw Object.assign(new Error('x'), {providerFailure: 'access-denied'}); }};
  const bad = {history: async () => { throw Object.assign(new Error('x'), {providerFailure: undefined}); }};
  const fb = {history: async () => [{time: day('2026-12-01')}]};
  const r = await new ResilientProvider({primary: deny, fallback: fb}).history({});
  assert.equal(r.fallback, true);
  await assert.rejects(new ResilientProvider({primary: bad, fallback: fb}).history({}));
});
