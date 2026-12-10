// Tests for assets/js/volatility-regime.js (Volatility Regime Playbook lesson worksheet).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const V = require('../assets/js/volatility-regime.js');
const raw = (v) => Object.fromEntries(V.FIELDS.map((k, i) => [k, v[i]]));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('lesson example: ATR 10 -> 20 doubles a 2-ATR stop and halves the size', () => {
  const x = V.readInputs(raw(V.PRESETS.lesson.v));
  assert.equal(x.error, undefined);
  const r = V.analyse(x);
  assert.equal(r.calm.stop, 20);
  assert.equal(r.now.stop, 40);
  assert.equal(r.calm.size, 50); // 1000 / (20 x 1)
  assert.equal(r.now.size, 25); // 1000 / (40 x 1)
  assert.equal(r.now.loss, 1000);
  assert.equal(r.keptLoss, 2000); // 50 x 40 x 1
  assert.equal(r.keptTimes, 2);
  // Rows: 5, 10 (calm), 15, 20 (today, same as 2x calm), 30
  assert.deepEqual(r.rows.map((q) => q.atr), [5, 10, 15, 20, 30]);
  assert.deepEqual(r.rows.map((q) => q.tag), [null, 'calm', null, 'now', null]);
  assert.deepEqual(r.rows.map((q) => q.size), [100, 50, 33, 25, 16]);
  const text = V.explain(x, r).join(' ');
  assert.match(text, /from 20 pts to 40 pts/);
  assert.match(text, /0\.50× the calm size/);
  assert.match(text, /\$2,000 at the stop: 2\.00× the budget/);
});

test('futures preset: size rounds down to zero and the IV converts to points', () => {
  const x = V.readInputs(raw(V.PRESETS.futures.v));
  const r = V.analyse(x);
  near(r.calm.stop, 37.5);
  near(r.now.stop, 67.5);
  near(r.calm.raw, 2000 / (37.5 * 50)); // 1.0667
  assert.equal(r.calm.size, 1);
  assert.equal(r.now.size, 0); // 2000 / 3375 = 0.59
  assert.equal(r.now.loss, 0);
  near(r.keptLoss, 3375);
  // 5000 x 0.20 / sqrt(252) = 62.994...
  near(r.implied.sd, 62.99407883487119, 1e-9);
  near(r.implied.range, 62.99407883487119 * 1.5957691216057308, 1e-6);
  near(r.implied.atrVsRange, 45 / (62.99407883487119 * 1.5957691216057308), 1e-9);
  const text = V.explain(x, r).join(' ');
  assert.match(text, /even one size step \(1\) would lose \$3,375/);
  assert.match(text, /about 62\.99 pts/);
  assert.match(text, /options imply wider ranges/);
  assert.equal(r.rows.find((q) => q.tag === 'now').atr, 45); // 45 is not a multiple row, so it is added
  assert.equal(r.rows.length, 6);
});

test('quiet preset: smaller range raises the size and warns about event risk', () => {
  const x = V.readInputs(raw(V.PRESETS.quiet.v));
  const r = V.analyse(x);
  assert.equal(r.calm.size, 25);
  assert.equal(r.now.size, 50);
  assert.equal(r.rows.find((q) => q.tag === 'now').atr, 10);
  near(r.rows[0].atrPct, 0.25); // 10 / 4000
  const text = V.explain(x, r).join(' ');
  assert.match(text, /2\.00× the size/);
  assert.match(text, /\$50 for every extra point/);
  assert.doesNotMatch(text, /Keeping the calm size/);
});

test('fractional size steps round down, never up', () => {
  const s = V.sizeFor(1000, 30, 10, 0.1); // raw 3.333 -> 3.3
  assert.equal(s.size, 3.3);
  near(s.loss, 990);
  assert.equal(V.sizeFor(900, 30, 10, 1).size, 3); // exact 3, no float drop to 2
  assert.equal(V.sizeFor(300, 10, 1, 0.01).size, 30);
});

test('input validation', () => {
  const base = V.PRESETS.lesson.v.slice();
  const bad = (i, v) => { const a = base.slice(); a[i] = v; return V.readInputs(raw(a)).error; };
  assert.match(bad(0, ''), /loss budget/);
  assert.match(bad(0, '-5'), /loss budget/);
  assert.match(bad(3, '0'), /stop multiple/);
  assert.match(bad(3, '11'), /stop multiple/);
  assert.match(bad(5, 'abc'), /today's ATR/);
  assert.match(bad(7, '20'), /index level too/);
  const a = base.slice(); a[6] = '5000'; a[7] = '400';
  assert.match(V.readInputs(raw(a)).error, /implied volatility/);
  const ok = base.slice(); ok[0] = '$1,000'; ok[6] = '5,000'; ok[7] = '20%';
  const x = V.readInputs(raw(ok));
  assert.equal(x.budget, 1000);
  assert.equal(x.price, 5000);
  assert.equal(x.iv, 20);
});

test('same ATR in both regimes', () => {
  const a = V.PRESETS.lesson.v.slice(); a[5] = '10';
  const x = V.readInputs(raw(a));
  const r = V.analyse(x);
  assert.equal(r.rows.find((q) => q.tag === 'calm-now').atr, 10);
  assert.equal(r.rows.length, 5);
  assert.match(V.explain(x, r)[0], /same in both regimes/);
});

test('saved state round trip and guards', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = raw(V.PRESETS.futures.v);
  assert.equal(V.saveState(mem, state), true);
  assert.deepEqual(V.loadState(mem), state);
  assert.equal(V.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(V.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(V.loadState({ getItem() { return JSON.stringify({ b: '1' }); } }), null);
  for (const p of Object.values(V.PRESETS)) assert.equal(p.v.length, V.FIELDS.length);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/indices/volatility-regime-playbook.html'), 'utf8');
  const t = require('../content/lesson-tools.cjs')['/learn/lessons/indices/volatility-regime-playbook.html'];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  assert.ok(html.includes(t.head), 'page has the generator head');
  assert.ok(html.includes('<a href="#vrBox">Try the numbers</a>'));
  for (const k of V.FIELDS) assert.ok(html.includes(`id="vr${k.charAt(0).toUpperCase() + k.slice(1)}"`), k);
  for (const id of ['vrStatus', 'vrStop', 'vrSize', 'vrLoss', 'vrKept', 'vrRows', 'vrNote', 'vrSaveMsg', 'vrClear']) assert.ok(html.includes(`id="${id}"`), id);
});


test('reject malformed numeric formatting without changing supported formats', () => {
  const malformed = ['1 00', '1%00', '1,00', '1. 5', '1$$00', '1%%', '%1', '1, 000', '1,,000', '$100%', '1e2'];
  for (const value of malformed) {
    assert.ok(Number.isNaN(V.parseNumber(value)), value);
    const input = raw(V.PRESETS.lesson.v);
    input.b = value;
    assert.match(V.readInputs(input).error, /loss budget/);
  }
  const valid = [['$1,000', 1000], ['1,234.50', 1234.5], [' 20 % ', 20], ['−1.5', -1.5], ['+.5', 0.5], ['$ 100', 100], ['1,000,000', 1000000]];
  for (const [value, expected] of valid) assert.equal(V.parseNumber(value), expected, value);
  for (const field of V.FIELDS) {
    const input = raw(V.PRESETS.futures.v);
    input[field] = '1 0';
    assert.ok(V.readInputs(input).error, field);
  }
});
