// Index weighting comparer (site-qa run 138): hand-worked examples, an independent random
// check of the three index returns, validation, saved state and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const I = require('../assets/js/index-weights.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const rows = (key) => I.PRESETS[key].rows.map(([name, price, shares, change]) => ({ name, price, shares, change }));

test('lesson example: 80% member +5%, 20% member -5% -> cap-weighted +3%', () => {
  const { members, error } = I.readRows(rows('lesson'));
  assert.equal(error, '');
  const r = I.analyse(members);
  near(r.methods.cap.ret, 3);
  near(r.methods.price.ret, 250 / 150);
  near(r.methods.equal.ret, 0);
  assert.deepEqual(r.methods.cap.weights, [80, 20]);
  near(r.methods.cap.contrib[0], 4);
  near(r.methods.cap.contrib[1], -1);
  assert.deepEqual(r.breadth, { up: 1, down: 1, flat: 0 });
  near(r.topCap.after, 840 / 1030 * 100);
  near(r.effective, 1 / (0.64 + 0.04));
  near(r.spread, 3);
  const note = I.explain(members, r).join(' ');
  assert.match(note, /cap-weighted \+3\.00%, price-weighted \+1\.67%, equal-weighted 0\.00%/);
  assert.match(note, /Large Co is 66\.7% of the price-weighted index but 80\.0% of the cap-weighted one/);
});

test('narrow leadership: index up while four of five members fall', () => {
  const { members } = I.readRows(rows('narrow'));
  const r = I.analyse(members);
  near(r.methods.cap.ret, (10000 * 4 - 1600 - 1800 - 500 - 1200) / 14400);
  near(r.methods.price.ret, (800 - 80 - 90 - 20 - 60) / 410);
  near(r.methods.equal.ret, -0.2);
  assert.equal(r.breadth.down, 4);
  near(r.methods.cap.upShare, 10000 / 14400 * 100);
  assert.match(I.explain(members, r).join(' '), /rose although 4 of 5 members fell: Mega alone added \+2\.78 pts/);
});

test('one high share price dominates the price-weighted version', () => {
  const { members } = I.readRows(rows('pricey'));
  const r = I.analyse(members);
  near(r.methods.price.weights[0], 500 / 610 * 100);
  near(r.methods.cap.ret, 3200 / 4700);
  near(r.methods.price.ret, -1380 / 610);
  assert.equal(r.signsDiffer, true);
  const t = I.oneMember(members, 0, 10);
  near(t.price.then, (5000 + 120) / 610);
  near(t.price.diff, 500 / 610 * 13);
  near(t.equal.diff, 13 / 4);
  near(t.cap.diff, 500 / 4700 * 13);
  assert.equal(I.oneMember(members, 9, 10), null);
  assert.equal(I.oneMember(members, 0, -100), null);
});

test('independent check: 300 random baskets', () => {
  let seed = 138;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let k = 0; k < 300; k++) {
    const n = 2 + Math.floor(rnd() * 7);
    const members = Array.from({ length: n }, (_, i) => ({ name: `M${i}`, price: 1 + rnd() * 999, shares: 0.1 + rnd() * 500, change: -30 + rnd() * 60 }));
    const r = I.analyse(members);
    let pv = 0, p = 0, cv = 0, c = 0, e = 0;
    for (const m of members) { pv += m.price * (1 + m.change / 100); p += m.price; cv += m.price * m.shares * (1 + m.change / 100); c += m.price * m.shares; e += m.change; }
    near(r.methods.price.ret, (pv / p - 1) * 100, 1e-6); // price index level change, same divisor
    near(r.methods.cap.ret, (cv / c - 1) * 100, 1e-6); // total market value change
    near(r.methods.equal.ret, e / n, 1e-6);
    for (const key of ['cap', 'price', 'equal']) near(r.methods[key].weights.reduce((a, b) => a + b, 0), 100, 1e-6);
  }
});

test('validation and parsing', () => {
  assert.equal(I.parseNumber('1,234.5', false), 1234.5);
  assert.equal(I.parseNumber('$50', false), 50);
  assert.ok(Number.isNaN(I.parseNumber('-5', false)));
  assert.equal(I.parseNumber('−5', true), -5);
  assert.equal(I.parseNumber('+2.5%', true), 2.5);
  assert.ok(Number.isNaN(I.parseNumber('1,23', true)));
  const ok = { name: 'A', price: '10', shares: '1', change: '1' };
  assert.match(I.readRows([ok]).error, /at least two/);
  assert.equal(I.readRows([ok, { name: '', price: '', shares: '', change: '' }, ok]).error, '');
  assert.match(I.readRows([ok, { name: 'B', price: '0', shares: '1', change: '1' }]).error, /^B: enter a share price/);
  assert.match(I.readRows([ok, { name: '', price: '5', shares: '', change: '1' }]).error, /^Member 2: enter shares/);
  assert.match(I.readRows([ok, { name: 'C', price: '5', shares: '1', change: '-100' }]).error, /above −100%/);
  assert.match(I.readRows([ok, { name: 'C', price: '5', shares: '1', change: 'x' }]).error, /move in %/);
  assert.match(I.readRows(Array(9).fill(ok)).error, /at most 8/);
});

test('saved state round trip and storage failures', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = { rows: [['A', '10', '1', '2'], ['B', '20', '2', '-1']], pick: 1, shock: '-10' };
  assert.equal(I.saveState(mem, state), true);
  assert.deepEqual(I.loadState(mem), state);
  assert.equal(I.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(I.saveState(null, state), false);
  assert.equal(I.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(I.loadState({ getItem() { return JSON.stringify({ rows: [['A', '1', '1', '1']] }); } }), null);
  assert.equal(I.loadState({ getItem() { throw new Error('blocked'); } }), null);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/indices/index-trading-fundamentals.html'), 'utf8');
  const tools = require('../content/lesson-tools.cjs');
  const t = tools['/learn/lessons/indices/index-trading-fundamentals.html'];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  const release = require('./build-release-assets.cjs');
  assert.ok(html.includes(release.rewriteReferences(t.head, 'learn/lessons/indices/index-trading-fundamentals.html', new Set(release.ASSETS))), 'page has the generator head with released asset identities');
  assert.ok(html.includes('<a href="#ixBox">Try the numbers</a>'));
  for (const id of ['ixMembers', 'ixAddRow', 'ixStatus', 'ixCap', 'ixPrice', 'ixEqual', 'ixRows', 'ixPick', 'ixShock', 'ixShockRows', 'ixSaveMsg']) assert.ok(html.includes(`id="${id}"`), id);
});


test('reject embedded separators and misplaced units in index inputs', () => {
  for (const value of ['1 00', '1, 000', '1$00', '100$', '$$100', '100%', '1\t00']) {
    assert.ok(Number.isNaN(I.parseNumber(value, false)), value);
    assert.match(I.readRows([{ name: 'A', price: value, shares: '1', change: '1' }]).error, /^A: enter a share price/);
  }
  for (const value of ['1 0', '1%0', '%10', '10%%', '$10', '+ 10', '1\n0']) {
    assert.ok(Number.isNaN(I.parseNumber(value, true)), value);
    assert.match(I.readRows([{ name: 'A', price: '10', shares: '1', change: value }]).error, /^A: enter today/);
  }
  assert.equal(I.parseNumber(' $ 1,234.50 ', false), 1234.5);
  assert.equal(I.parseNumber(' −2.5 % ', true), -2.5);
});
