// Portfolio-level options risk box (site-qa run 140): hand-worked presets, an independent
// random check of the stress estimate, validation, saved state and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const R = require('../assets/js/options-portfolio-risk.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const KEYS = ['name', 'qty', 'mult', 'delta', 'gamma', 'vega', 'theta'];
const rows = (key) => R.PRESETS[key].rows.map((r) => Object.fromEntries(KEYS.map((k, i) => [k, r[i]])));
const opts = (o) => ({ spot: 100, largest: 10, volShock: 5, days: 1, hedge: false, ...o });

test('lesson example: two 0.40-delta calls x 100 = +80 shares, offset by 80 short shares', () => {
  const { legs, error } = R.readRows(rows('lesson'));
  assert.equal(error, '');
  const t = R.totals(legs);
  assert.deepEqual(t.per[0], { delta: 80, gamma: 8, vega: 24, theta: -10 });
  assert.deepEqual(t.per[1], { delta: -80, gamma: 0, vega: 0, theta: 0 });
  assert.equal(t.delta, 0);
  assert.equal(t.grossDelta, 160);
  const r = R.analyse(legs, opts());
  assert.equal(r.nearNeutral, true);
  assert.deepEqual(r.rows.map((x) => x.pct), [-10, -5, -2, 0, 2, 5, 10]);
  // +10%: dS = 10 -> 0.5 x 8 x 100 = 400, vega +/-5 x 24 = +/-120, theta -10
  assert.deepEqual(r.rows[6].pnl, [270, 390, 510]);
  assert.deepEqual(r.rows[3].pnl, [-130, -10, 110]);
  assert.deepEqual(r.worst, { pnl: -130, pct: 0, vol: -5 });
  near(r.coverMove.dollars, Math.sqrt(2.5));
  const note = R.explain(r, opts()).join(' ');
  assert.match(note, /Net delta is close to zero/);
  assert.match(note, /move about ±\$1\.58 \(about ±1\.6%\) in a day for gamma to pay for it/);
});

test('short straddle: delta neutral but loses on a big move and a volatility rise', () => {
  const { legs } = R.readRows(rows('straddle'));
  const t = R.totals(legs);
  assert.equal(t.delta, 0);
  assert.equal(t.gamma, -40);
  assert.equal(t.vega, -200);
  assert.equal(t.theta, 55);
  const r = R.analyse(legs, opts());
  assert.equal(r.worst.pnl, -2945); // -0.5 x 40 x 100 - 200 x 5 + 55
  assert.equal(Math.abs(r.worst.pct), 10);
  assert.equal(r.worst.vol, 5);
  assert.equal(r.best.pnl, 55 + 1000); // no move, volatility -5
  near(r.coverMove.dollars, Math.sqrt(110 / 40));
  const note = R.explain(r, opts()).join(' ');
  assert.match(note, /Net gamma is negative/);
  assert.match(note, /Time decay earns \+\$55 a day, but a one-day move beyond about ±\$1\.66/);
  assert.match(note, /a 5-point rise in implied volatility alone costs −\$1,000/);
  assert.match(note, /even though net delta is about zero/);
});

test('calendar spread: small net delta, hedge sells 8 shares', () => {
  const { legs } = R.readRows(rows('calendar'));
  const t = R.totals(legs);
  assert.deepEqual([t.delta, t.gamma, t.vega, t.theta], [8, -20, 56, 32]);
  const plain = R.analyse(legs, opts());
  const hedged = R.analyse(legs, opts({ hedge: true }));
  assert.equal(hedged.hedgeShares, -8);
  // +5% (dS 5), vol unchanged: plain 8x5 - 0.5x20x25 + 32 = -178; hedged drops the 40
  assert.equal(plain.rows[5].pnl[1], -178);
  assert.equal(hedged.rows[5].pnl[1], -218);
  assert.equal(hedged.rows[1].pnl[1], 40 - 250 + 32 - 40);
});

test('independent check: 300 random books against a leg-by-leg Taylor sum', () => {
  let seed = 140;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let k = 0; k < 300; k++) {
    const n = 2 + Math.floor(rnd() * 5);
    const legs = Array.from({ length: n }, (_, i) => ({ name: `L${i}`, qty: Math.round((rnd() - 0.5) * 20) || 1, mult: rnd() < 0.3 ? 1 : 100, delta: -1 + 2 * rnd(), gamma: rnd() * 0.1, vega: rnd() * 0.4, theta: -rnd() * 0.2 }));
    const o = { spot: 20 + rnd() * 400, largest: 1 + rnd() * 30, volShock: Math.round(rnd() * 10), days: Math.floor(rnd() * 10), hedge: rnd() < 0.5 };
    const r = R.analyse(legs, o);
    let netDelta = 0;
    for (const l of legs) netDelta += l.qty * l.mult * l.delta;
    const hedge = o.hedge ? (Math.round(-netDelta) || 0) : 0;
    for (const row of r.rows) {
      const dS = o.spot * row.pct / 100;
      r.vols.forEach((v, j) => {
        let want = hedge * dS;
        for (const l of legs) want += l.qty * l.mult * (l.delta * dS + 0.5 * l.gamma * dS * dS + l.vega * v + l.theta * o.days);
        near(row.pnl[j], want, 1e-5);
      });
    }
  }
});

test('validation, options and parsing', () => {
  assert.equal(R.parseNumber('−0.05', true), -0.05);
  assert.equal(R.parseNumber('1,000', false), 1000);
  assert.ok(Number.isNaN(R.parseNumber('-1', false)));
  const ok = { name: 'A', qty: '1', mult: '100', delta: '0.5', gamma: '0.02', vega: '0.1', theta: '-0.03' };
  const empty = Object.fromEntries(KEYS.map((k) => [k, '']));
  assert.match(R.readRows([ok]).error, /at least two/);
  assert.equal(R.readRows([ok, empty, ok]).error, '');
  assert.match(R.readRows([ok, { ...ok, name: 'B', qty: '0' }]).error, /^B: enter a quantity other than 0/);
  assert.match(R.readRows([ok, { ...ok, name: '', mult: '0' }]).error, /^Position 2: enter a multiplier/);
  assert.match(R.readRows([ok, { ...ok, delta: '1.2' }]).error, /between −1 and 1/);
  assert.match(R.readRows([ok, { ...ok, gamma: '-0.1' }]).error, /gamma of one long option/);
  assert.match(R.readRows(Array(7).fill(ok)).error, /at most 6/);
  assert.equal(R.readOptions({ spot: '100', largest: '10', vol: '', days: '0' }).error, '');
  assert.match(R.readOptions({ spot: '0', largest: '10', vol: '5', days: '1' }).error, /underlying price/);
  assert.match(R.readOptions({ spot: '100', largest: '60', vol: '5', days: '1' }).error, /largest move/);
  assert.match(R.readOptions({ spot: '100', largest: '10', vol: '5', days: '1.5' }).error, /whole days/);
  assert.deepEqual(R.moveSteps(5), [-5, -2.5, -1, 0, 1, 2.5, 5]);
  const r = R.analyse(R.readRows([ok, ok]).legs, opts({ volShock: 0 }));
  assert.deepEqual(r.vols, [0]);
});

test('saved state round trip and storage failures', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = { rows: R.PRESETS.lesson.rows, spot: '100', largest: '10', vol: '5', days: '1', hedge: true };
  assert.equal(R.saveState(mem, state), true);
  assert.deepEqual(R.loadState(mem), state);
  assert.equal(R.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(R.saveState(null, state), false);
  assert.equal(R.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(R.loadState({ getItem() { return JSON.stringify({ rows: [R.PRESETS.lesson.rows[0]] }); } }), null);
  assert.equal(R.loadState({ getItem() { throw new Error('blocked'); } }), null);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/options/portfolio-level-options-risk.html'), 'utf8');
  const t = require('../content/lesson-tools.cjs')['/learn/lessons/options/portfolio-level-options-risk.html'];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  const release = require('./build-release-assets.cjs');
  assert.ok(html.includes(release.rewriteReferences(t.head, 'learn/lessons/options/portfolio-level-options-risk.html', new Set(release.ASSETS))), 'page has the generator head with released asset identities');
  assert.ok(html.includes('<a href="#porBox">Try the numbers</a>'));
  for (const id of ['porLegs', 'porAddRow', 'porSpot', 'porMove', 'porVol', 'porDays', 'porHedge', 'porStatus', 'porDelta', 'porRows', 'porGrid', 'porSaveMsg']) assert.ok(html.includes(`id="${id}"`), id);
});
