// Tests for assets/js/breadth-check.js (Breadth Confirmation Checklist lesson worksheet).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const B = require('../assets/js/breadth-check.js');
const raw = (v) => Object.fromEntries(B.FIELDS.map((k, i) => [k, v[i]]));
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('lesson example: index up while 40 advance and 60 decline reads narrow', () => {
  const x = B.readInputs(raw(B.PRESETS.lesson.v));
  assert.equal(x.error, undefined);
  const r = B.analyse(x);
  assert.equal(r.dir, 1);
  assert.equal(r.net, -20);
  near(r.ratio, 40 / 60);
  near(r.advShare, 40);
  assert.deepEqual(r.rows.map((q) => [q.key, q.reading]), [['adv', 'diverges'], ['sec', 'diverges'], ['eq', 'diverges']]);
  near(r.weight.gap, 1.1);
  assert.equal(r.verdict, 'narrow');
  const text = B.explain(x, r).join(' ');
  assert.match(text, /net advances −20, an advance\/decline ratio of 0\.67, 40\.0% of the members/);
  assert.match(text, /Narrow participation: 3 of 3 measures/);
  assert.match(text, /beat the equal-weighted version by 1\.10 percentage points/);
  assert.equal(r.ad, undefined);
});

test('broad preset confirms on every measure', () => {
  const x = B.readInputs(raw(B.PRESETS.broad.v));
  const r = B.analyse(x);
  near(r.advShare, (410 / 495) * 100);
  near(r.advShareAll, (410 / 500) * 100);
  near(r.rows.find((q) => q.key === 'vol').share, (3.1 / 3.7) * 100);
  assert.ok(r.rows.every((q) => q.reading === 'confirms'));
  assert.equal(r.verdict, 'broad');
  assert.match(B.explain(x, r).join(' '), /within 0\.25 points|typical member did at least as much/);
});

test('A/D preset: new index high not matched by the A/D line', () => {
  const x = B.readInputs(raw(B.PRESETS.adline.v));
  const r = B.analyse(x);
  // 120, 205, 165, 225, 130, -20, 10, -65
  assert.deepEqual(r.ad.line, [120, 205, 165, 225, 130, -20, 10, -65]);
  assert.equal(r.ad.kind, 'divergeHigh');
  assert.equal(r.ad.belowPeak, 290);
  assert.equal(r.ad.peakDay, 4);
  near(r.ad.idxChange, (4067 / 4000 - 1) * 100);
  assert.equal(r.ad.upDays, 4);
  const text = B.explain(x, r).join(' ');
  assert.match(text, /new 8-day high on the last day, but the A\/D line is 290 below its peak from day 4/);
});

test('A/D line confirm, low divergence and no-extreme cases', () => {
  let a = B.adLine([10, 20, 30], [100, 101, 102]);
  assert.equal(a.kind, 'confirmHigh');
  a = B.adLine([-10, -20, 40], [100, 99, 98]);
  assert.equal(a.kind, 'divergeLow'); // line -10, -30, 10: above its -30 low by 40
  assert.equal(a.abovePeak, 40);
  assert.equal(a.troughDay, 2);
  a = B.adLine([-10, -20, -5], [100, 99, 98]);
  assert.equal(a.kind, 'confirmLow');
  a = B.adLine([5, -5, 5], [100, 102, 101]);
  assert.equal(a.kind, 'none');
});

test('flat index and mixed readings', () => {
  const x = B.readInputs(raw(['0.02', '52', '48', '', '', '', '', '', '', '', '']));
  const r = B.analyse(x);
  assert.equal(r.verdict, 'flat');
  assert.equal(r.rows[0].reading, 'balanced');
  assert.equal(B.readShare(53, 1), 'mixed');
  assert.equal(B.readShare(56, 1), 'confirms');
  assert.equal(B.readShare(44, 1), 'diverges');
  assert.equal(B.readShare(30, -1), 'confirms');
  assert.equal(B.readShare(70, -1), 'diverges');
  const y = B.analyse(B.readInputs(raw(['1.2', '60', '40', '', '0.5', '', '', '', '', '', ''])));
  assert.equal(y.rows.find((q) => q.key === 'eq').reading, 'mixed'); // index beat equal weight by 0.7 pp
  assert.equal(y.verdict, 'leaning');
  const z = B.analyse(B.readInputs(raw(['-1', '30', '70', '', '', '7', '11', '', '', '', ''])));
  assert.equal(z.verdict, 'split'); // members confirm the fall, sectors (64% up) diverge
});

test('input validation', () => {
  const bad = (v, re) => assert.match(B.readInputs(raw(v)).error || '', re);
  bad(['', '40', '60', '', '', '', '', '', '', '', ''], /index return/);
  bad(['1', '40.5', '60', '', '', '', '', '', '', '', ''], /advancing members/);
  bad(['1', '0', '0', '', '', '', '', '', '', '', ''], /at least one/);
  bad(['1', '40', '60', '', '', '12', '11', '', '', '', ''], /cannot be more/);
  bad(['1', '40', '60', '', '', '4', '', '', '', '', ''], /sectors you counted/);
  bad(['1', '40', '60', '', '', '', '', '1', '', '', ''], /down volume/);
  bad(['1', '40', '60', '', '', '', '', '', '', '1, 2, x', '1, 2, 3'], /Daily net advances/);
  bad(['1', '40', '60', '', '', '', '', '', '', '1, 2, 3', '1, 2'], /one close for each day/);
  bad(['1', '40', '60', '', '', '', '', '', '', '1, 2', '1, 2'], /between 3 and 60/);
  bad(['1', '40', '60', '', '', '', '', '', '', '1.5, 2, 3', '1, 2, 3'], /whole numbers/);
  assert.equal(B.readInputs(raw(['−0.8', '40', '60', '', '', '', '', '', '', '', ''])).idx, -0.8);
  assert.deepEqual(B.parseList('120, −40;60\n5'), [120, -40, 60, 5]);
});

test('300 random sessions match an independent recomputation', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let n = 0; n < 300; n++) {
    const idx = Math.round((rnd() * 4 - 2) * 100) / 100;
    const adv = Math.floor(rnd() * 500), dec = Math.floor(rnd() * 500) + 1;
    const secAll = 11, secUp = Math.floor(rnd() * 12);
    const days = 3 + Math.floor(rnd() * 10);
    const net = Array.from({ length: days }, () => Math.round(rnd() * 400 - 200));
    const closes = Array.from({ length: days }, () => Math.round(4000 + rnd() * 200));
    const x = B.readInputs(raw([String(idx), String(adv), String(dec), '', '', String(secUp), String(secAll), '', '', net.join(','), closes.join(',')]));
    assert.equal(x.error, undefined);
    const r = B.analyse(x);
    const dir = Math.abs(idx) < 0.05 ? 0 : idx > 0 ? 1 : -1;
    const read = (share) => {
      const s = dir >= 0 ? share : 100 - share;
      if (dir === 0) return share > 55 ? 'leans up' : share < 45 ? 'leans down' : 'balanced';
      return s > 55 ? 'confirms' : s < 45 ? 'diverges' : 'mixed';
    };
    assert.equal(r.rows[0].reading, read((adv * 100) / (adv + dec)));
    assert.equal(r.rows[1].reading, read((secUp * 100) / secAll));
    let cum = 0; const line = net.map((v) => (cum += v));
    assert.deepEqual(r.ad.line, line);
    const last = days - 1;
    const hi = closes[last] > Math.max(...closes.slice(0, last));
    const lo = closes[last] < Math.min(...closes.slice(0, last));
    const lhi = line[last] > Math.max(...line.slice(0, last));
    const llo = line[last] < Math.min(...line.slice(0, last));
    const kind = hi ? (lhi ? 'confirmHigh' : 'divergeHigh') : lo ? (llo ? 'confirmLow' : 'divergeLow') : 'none';
    assert.equal(r.ad.kind, kind);
  }
});

test('saved state round-trips and rejects bad data', () => {
  const mem = { v: null, setItem(k, v) { this.v = v; }, getItem() { return this.v; } };
  const s = raw(B.PRESETS.adline.v);
  assert.equal(B.saveState(mem, s), true);
  assert.deepEqual(B.loadState(mem), s);
  mem.v = '{"idx":5}';
  assert.equal(B.loadState(mem), null);
  assert.equal(B.saveState({ setItem() { throw new Error('blocked'); } }, s), false);
});

test('lesson page carries the generator html and head', () => {
  const tools = require('../content/lesson-tools.cjs');
  const tool = tools['/learn/lessons/indices/breadth-confirmation-checklist.html'];
  const page = readFileSync(join(__dirname, '..', 'learn/lessons/indices/breadth-confirmation-checklist.html'), 'utf8');
  assert.ok(page.includes(tool.html));
  assert.ok(page.includes(tool.head));
  assert.ok(page.includes('<a href="#brBox">Try the numbers</a>'));
  for (const k of B.FIELDS) assert.ok(page.includes(`id="br${k.charAt(0).toUpperCase()}${k.slice(1)}"`), k);
});


function mountBreadth(source, storage) {
  const nodes = new Map();
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', textContent: '', hidden: false, handlers: {},
      addEventListener(event, fn) { this.handlers[event] = fn; },
      querySelectorAll() { return []; }, appendChild() {}, focus() {}
    });
    return nodes.get(id);
  }
  const doc = { readyState: 'complete', defaultView: { localStorage: storage }, getElementById: node, createElement: () => ({ textContent: '', appendChild() {} }) };
  const mod = { exports: {} };
  new Function('module', 'document', source)(mod, doc);
  return { node, api: mod.exports, clear: () => node('brClear').handlers.click(), input: () => node('brBox').handlers.input() };
}
function storageWith(api) {
  let saved = JSON.stringify(Object.fromEntries(api.FIELDS.map((k,i) => [k,api.PRESETS.lesson.v[i]])));
  return { blocked: false, getItem() { return saved; }, setItem(k,v) { if (this.blocked) throw Error('blocked'); saved = v; } };
}


test('clear replaces persisted inputs, reload remains empty, invalid edits report unsaved', () => {
  const source = readFileSync(join(__dirname, '..', 'assets/js/breadth-check.js'), 'utf8');
  const store = storageWith(B);
  const ui = mountBreadth(source, store);
  ui.input();
  ui.node('brIdx').value = '';
  ui.input();
  assert.match(ui.node('brSaveMsg').textContent, /not saved/);
  ui.clear();
  assert.ok(Object.values(JSON.parse(store.getItem())).every(v => v === ''));
  assert.equal(mountBreadth(source, store).node('brIdx').value, '');
});
test('clear reports when browser storage is blocked', () => {
  const source = readFileSync(join(__dirname, '..', 'assets/js/breadth-check.js'), 'utf8');
  const store = storageWith(B);
  const ui = mountBreadth(source, store);
  store.blocked = true;
  ui.clear();
  assert.match(ui.node('brSaveMsg').textContent, /screen only/);
  assert.equal(ui.node('brIdx').value, '');
});

test('malformed scalar formatting is rejected without changing valid formatted values', () => {
  for (const value of ['1%2', '1 2', '1,00', '1. 5', '1%%', '%2', '1$2', '1,,000', '$1%', '1,000,00']) {
    assert.ok(Number.isNaN(B.parseNumber(value)), value);
  }
  for (const [value, expected] of [['$1,000', 1000], ['1,234.50', 1234.5], ['−0.8%', -0.8], ['+2 %', 2], ['.5', 0.5], ['-1,000', -1000]]) {
    assert.equal(B.parseNumber(value), expected, value);
  }
  const base = raw(B.PRESETS.broad.v);
  for (const field of ['idx', 'adv', 'dec', 'unch', 'eq', 'secUp', 'secAll', 'uv', 'dv']) {
    assert.ok(B.readInputs({ ...base, [field]: '1 2' }).error, field);
  }
  const valid = B.readInputs({ ...base, idx: '+1.2 %', uv: '$3,100', dv: '600' });
  assert.equal(valid.error, undefined);
  assert.equal(valid.idx, 1.2);
  assert.equal(valid.uv, 3100);
  assert.equal(valid.dv, 600);
  assert.deepEqual(B.parseList('120, -40;60'), [120, -40, 60]);
});
