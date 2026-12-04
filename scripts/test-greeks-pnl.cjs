// Greeks P&L estimate (site-qa run 133): hand-worked examples, an independent
// Taylor re-computation over random inputs, validation and the lesson wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const G = require('../assets/js/greeks-pnl.js');

const lesson = { type: 'call', side: 'long', contracts: 1, multiplier: 100, price: 2.5, delta: 0.4, gamma: 0.05, theta: -0.04, vega: 0.1, move: 1, days: 0, ivChange: 0 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('lesson example: delta 0.40, +1 move -> +0.40 first-order, +0.425 with gamma', () => {
  const r = G.analyse(lesson);
  near(r.change, 0.425);
  near(r.newPrice, 2.925);
  near(r.pnl, 42.5);
  near(r.newDelta, 0.45);
  assert.equal(r.driver, 'delta');
  assert.equal(r.stretched, false);
  assert.deepEqual(r.rows.map((x) => x.move), [-2, -1, -0.5, 0, 0.5, 1, 2]);
  const row = (m) => r.rows.find((x) => x.move === m);
  near(row(1).deltaOnly, 40);
  near(row(1).deltaGamma, 42.5);
  near(row(-2).deltaOnly, -80);
  near(row(-2).deltaGamma, -70);
  near(row(-0.5).deltaGamma, -19.375);
  near(row(2).full, 90);
  assert.equal(r.rows.filter((x) => x.yours).length, 1);
  assert.ok(row(1).yours);
});

test('earnings: stock up $3 but the volatility drop makes the call lose', () => {
  const r = G.analyse({ ...lesson, price: 4.2, delta: 0.5, gamma: 0.06, theta: -0.08, vega: 0.15, move: 3, days: 1, ivChange: -12 });
  // 1.50 + 0.27 - 0.08 - 1.80 = -0.11 per share
  near(r.change, -0.11);
  near(r.pnl, -11);
  assert.equal(r.driver, 'vega');
  near(r.breakdown.find((b) => b.greek === 'vega').position, -180);
  near(r.breakdown.find((b) => b.greek === 'delta').position, 150);
});

test('short put: every part flips sign for the seller', () => {
  const r = G.analyse({ type: 'put', side: 'short', contracts: 2, multiplier: 100, price: 1.8, delta: -0.3, gamma: 0.04, theta: -0.05, vega: 0.09, move: -2, days: 5, ivChange: 2 });
  // long put: 0.60 + 0.08 - 0.25 + 0.18 = 0.61; short 2 x 100 -> -122
  near(r.change, 0.61);
  near(r.pnl, -122);
  near(r.breakdown.find((b) => b.greek === 'theta').position, 50);
  near(r.newDelta, -0.38);
});

test('price floors at $0 and big moves are flagged', () => {
  const r = G.analyse({ ...lesson, move: -10, days: 30, ivChange: -20 });
  assert.equal(r.floored, true);
  near(r.newPrice, 0);
  near(r.pnl, -250);
  assert.equal(r.stretched, true); // 0.40 + 0.05 x -10 = -0.10 < 0
  const s = G.analyse({ ...lesson, side: 'short', move: -10, days: 30, ivChange: -20 });
  near(s.pnl, 250); // seller's gain capped at the premium
  const m = G.analyse({ ...lesson, move: 0.3 });
  assert.ok(m.rows.some((x) => x.yours && Math.abs(x.move - 0.3) < 1e-9));
  assert.ok(G.analyse({ ...lesson, move: 0 }).rows.some((x) => x.move === 0 && x.yours));
});

test('matches an independent Taylor estimate on 300 random options', () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 300; i++) {
    const type = rnd() < 0.5 ? 'call' : 'put';
    const price = 0.2 + rnd() * 20;
    const inp = {
      type, side: rnd() < 0.5 ? 'long' : 'short', contracts: 1 + Math.floor(rnd() * 20), multiplier: rnd() < 0.8 ? 100 : 50,
      price, delta: (type === 'call' ? 1 : -1) * rnd(), gamma: rnd() * 0.2, theta: -rnd() * price * 0.1, vega: rnd() * price * 0.3,
      move: (rnd() - 0.5) * 20, days: Math.floor(rnd() * 30), ivChange: (rnd() - 0.5) * 30,
    };
    const r = G.analyse(inp);
    assert.equal(r.error, undefined, JSON.stringify(inp));
    const raw = inp.delta * inp.move + (inp.gamma * inp.move ** 2) / 2 + inp.theta * inp.days + inp.vega * inp.ivChange;
    const ch = Math.max(raw, -price);
    const s = inp.side === 'short' ? -1 : 1;
    near(r.pnl, s * inp.contracts * inp.multiplier * ch, 1e-4);
    near(r.newPrice, price + ch, 1e-6);
    if (raw > -price) near(r.breakdown.reduce((a, b) => a + b.position, 0), r.pnl, 1e-4);
  }
});

test('validation and parsing', () => {
  assert.match(G.analyse({ ...lesson, delta: -0.4 }).error, /call’s delta/);
  assert.match(G.analyse({ ...lesson, type: 'put' }).error, /put’s delta/);
  assert.match(G.analyse({ ...lesson, contracts: 1.5 }).error, /whole number/);
  assert.match(G.analyse({ ...lesson, gamma: -1 }).error, /gamma/);
  assert.match(G.analyse({ ...lesson, theta: -3 }).error, /theta/);
  assert.match(G.analyse({ ...lesson, days: 400 }).error, /days/);
  assert.match(G.analyse({ ...lesson, price: 0 }).error, /price/);
  assert.match(G.analyse({ ...lesson, ivChange: NaN }).error, /implied volatility/);
  assert.equal(G.parseNumber('−0.30', true), -0.3);
  assert.equal(G.parseNumber('-2', true), -2);
  assert.equal(G.parseNumber('+3', true), 3);
  assert.ok(Number.isNaN(G.parseNumber('-2')));
  assert.ok(Number.isNaN(G.parseNumber('1,5')));
  assert.equal(G.parseNumber('$2.50'), 2.5);
  assert.equal(G.money(-11), '−$11.00');
  assert.equal(G.money(42.5), '+$42.50');
  assert.equal(G.moveLabel(-0.5), '−$0.5');
});

test('lesson page carries the box, its assets and the table-of-contents link', () => {
  const route = '/learn/lessons/options/reading-the-greeks-in-real-time.html';
  const html = readFileSync(join(__dirname, '..' + route), 'utf8');
  assert.match(html, /<form class="lesson-tool" id="grkBox"/);
  assert.match(html, /<a href="#grkBox">Try the numbers<\/a><a href="#practice">/);
  assert.match(html, /\/assets\/js\/greeks-pnl\.js\?v=/);
  const tools = require('../content/lesson-tools.cjs');
  assert.ok(html.includes(tools[route].html), 'page matches content/lesson-tools.cjs');
  assert.ok(html.includes(tools[route].head), 'head matches content/lesson-tools.cjs');
});

test('small per-share changes are not rounded away before scaling the position', () => {
  const input = { ...lesson, contracts: 10000, multiplier: 1000, gamma: 0, theta: -0.000000004, vega: 0, move: 0, days: 1 };
  for (const side of ['long', 'short']) {
    const r = G.analyse({ ...input, side });
    near(r.pnl, side === 'long' ? -0.04 : 0.04, 1e-9);
    near(r.pnl, r.breakdown.find(b => b.greek === 'theta').position, 1e-9);
    near(r.rows.find(row => row.yours).full, r.pnl, 1e-9);
  }
  const tiny = G.analyse({ ...input, theta: 0, move: 0.000000004 });
  near(tiny.pnl, 0.016, 1e-9);
  assert.equal(tiny.rows.length, 7);
  assert.equal(tiny.rows.filter(row => row.yours).length, 1);
  assert.equal(tiny.rows.find(row => row.yours).move, 0.000000004);
  near(tiny.rows.find(row => row.yours).full, tiny.pnl, 1e-9);
  assert.equal(G.moveLabel(0), 'No move');
  assert.equal(G.moveLabel(0.000000004), '+$4.000e-9');
  assert.equal(G.moveLabel(-0.000000004), '−$4.000e-9');
  const floor = G.analyse({ ...input, price: 0.000000003, theta: -0.000000002, days: 2 });
  assert.equal(floor.floored, true);
  near(floor.newPrice, 0, 1e-12);
  near(floor.pnl, -0.03, 1e-9);
});
