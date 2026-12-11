// Tests for assets/js/event-day-size.js (Event-Day Positioning lesson worksheet).
// Expected numbers are worked by hand in the comments, not taken from the module.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const E = require('../assets/js/event-day-size.js');
const raw = (v) => Object.fromEntries(E.FIELDS.map((k, i) => [k, v[i]]));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('lesson preset: 30-pt stop, spread 1 -> 5, 40-pt gap, $1,000 budget', () => {
  const x = E.readInputs(raw(E.PRESETS.lesson.v));
  assert.equal(x.error, undefined);
  const r = E.analyse(x);
  assert.equal(r.usual.points, 31); // 30 + 1
  assert.equal(r.usual.size, 32); // floor(1000 / 31 = 32.26)
  assert.equal(r.usual.loss, 992); // 32 x 31
  assert.equal(r.held.points, 75); // 30 + 5 + 40
  assert.equal(r.held.size, 13); // floor(1000 / 75 = 13.33)
  assert.equal(r.held.loss, 975);
  assert.equal(r.keptLoss, 2400); // 32 x 75
  near(r.keptTimes, 2.4);
  assert.equal(r.wait, true); // 5 > 3
  // gaps 0, 15, 30, 60 (multiples of the stop) plus yours (40), sorted
  assert.deepEqual(r.rows.map((q) => q.gap), [0, 15, 30, 40, 60]);
  assert.deepEqual(r.rows.map((q) => q.tag), [null, null, null, 'yours', null]);
  assert.deepEqual(r.rows.map((q) => q.points), [35, 50, 65, 75, 95]);
  assert.deepEqual(r.rows.map((q) => q.size), [28, 20, 15, 13, 10]);
  assert.deepEqual(r.rows.map((q) => q.kept), [1120, 1600, 2080, 2400, 3040]);
});

test('futures preset: $50 a point, no spread limit', () => {
  const r = E.analyse(E.readInputs(raw(E.PRESETS.futures.v)));
  near(r.usual.raw, 2000 / (12.25 * 50)); // 3.27
  assert.equal(r.usual.size, 3);
  near(r.usual.loss, 1837.5);
  assert.equal(r.held.points, 28); // 12 + 1 + 15
  assert.equal(r.held.size, 1); // 2000 / 1400 = 1.43
  assert.equal(r.keptLoss, 4200); // 3 x 28 x 50
  assert.equal(r.wait, false);
  assert.deepEqual(r.rows.map((q) => q.gap), [0, 6, 12, 15, 24]);
});

test('fractional size step rounds down without float drift', () => {
  const r = E.analyse(E.readInputs(raw(E.PRESETS.calm.v)));
  assert.equal(r.usual.size, 19.2); // 500 / 26 = 19.23
  near(r.usual.loss, 499.2);
  assert.equal(r.held.size, 15.8); // 500 / 31.5 = 15.87
  near(r.held.loss, 497.7);
  assert.ok(r.held.loss <= 500 && r.usual.loss <= 500);
  assert.equal(r.wait, false); // 1.5 <= 3
  // A gap equal to an existing row is tagged instead of duplicated (stop 25 -> 0.5x = 12.5).
  const x = E.readInputs(raw(['500', '1', '0.1', '25', '1', '1.5', '12.5', '']));
  assert.deepEqual(E.analyse(x).rows.map((q) => q.tag), [null, 'yours', null, null]);
});

test('spread exactly at the limit does not trigger wait; zero size is explained', () => {
  const x = E.readInputs(raw(['1000', '1', '1', '30', '1', '3', '0', '3']));
  assert.equal(E.analyse(x).wait, false);
  const tiny = E.readInputs(raw(['10', '50', '1', '12', '0.25', '1', '15', '']));
  const r = E.analyse(tiny);
  assert.equal(r.usual.size, 0);
  assert.equal(r.held.size, 0);
  const text = E.explain(tiny, r).join(' ');
  assert.match(text, /Even one size step/);
  assert.match(E.explain(E.readInputs(raw(E.PRESETS.lesson.v)), E.analyse(E.readInputs(raw(E.PRESETS.lesson.v)))).join(' '), /2\.40× the budget/);
});

test('input validation', () => {
  const base = E.PRESETS.lesson.v;
  const withField = (k, v) => { const o = raw(base); o[k] = v; return E.readInputs(o); };
  assert.match(withField('b', '').error, /loss budget/);
  assert.match(withField('stop', '0').error, /stop distance/);
  assert.match(withField('sp1', '-1').error, /spread you expect/);
  assert.match(withField('gap', 'abc').error, /past the stop/);
  assert.match(withField('max', '0').error, /widest spread/);
  assert.equal(withField('max', '').maxSpread, null);
  assert.equal(withField('sp0', '0').spread, 0);
  for (const bad of ['1 00', '1,00', '1e2', '1..5']) assert.ok(Number.isNaN(E.parseNumber(bad)), bad);
  assert.equal(E.parseNumber('$1,000'), 1000);
  assert.equal(E.parseNumber('.5'), 0.5);
});

test('saved state only accepts the expected string fields', () => {
  const mem = {}; const store = { setItem(k, v) { mem[k] = v; }, getItem(k) { return mem[k] ?? null; } };
  const state = raw(E.PRESETS.calm.v);
  assert.equal(E.saveState(store, state), true);
  assert.deepEqual(E.loadState(store), state);
  assert.equal(E.saveState({ setItem() { throw new Error('blocked'); } }, state), false);
  assert.equal(E.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(E.loadState({ getItem() { return JSON.stringify({ b: '1' }); } }), null);
  for (const p of Object.values(E.PRESETS)) assert.equal(p.v.length, E.FIELDS.length);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const route = '/learn/lessons/indices/event-day-positioning.html';
  const html = readFileSync(join(__dirname, '..' + route), 'utf8');
  const t = require('../content/lesson-tools.cjs')[route];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  assert.ok(html.includes(t.head), 'page has the generator head');
  assert.ok(html.includes('<a href="#edBox">Try the numbers</a>'));
  for (const k of E.FIELDS) assert.ok(html.includes(`id="ed${k.charAt(0).toUpperCase() + k.slice(1)}"`), k);
  for (const id of ['edStatus', 'edUsual', 'edHeld', 'edKept', 'edRule', 'edRows', 'edNote', 'edSaveMsg', 'edClear']) assert.ok(html.includes(`id="${id}"`), id);
});
