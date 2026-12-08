// ETF cost of owning (site-qa run 132): hand-worked examples, an independent
// re-computation of the total as "no-cost benchmark minus what you end with",
// validation and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const E = require('../assets/js/etf-cost.js');

const lesson = { amount: 10000, nav: 100, ask: 100.10, bid: 100.06, commission: 0, expensePct: 0.2, years: 5, returnPct: 0 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('lesson example: $100.10 vs $100.00 NAV is a 0.10% premium; 5 years at 0.20%', () => {
  const r = E.analyse(lesson);
  assert.equal(r.shares, 99); // floor(10,000 / 100.10)
  near(r.spent, 9909.9);
  near(r.leftover, 90.1);
  near(r.premiumPct, 0.1);
  near(r.premium, 9.9);
  near(r.spread, 0.04);
  near(r.roundTripNow, 3.96);
  near(r.yearlyFee, 19.8);
  // 9,900 x (1 - 0.998^5) = 98.6048; exit half-spread 9,900 x 0.998^5 x 0.0002 = 1.9603
  near(r.yours.expense, 98.60479121);
  near(r.yours.exitSpread, 1.96027904);
  near(r.yours.total, 110.46507025);
  near(r.yours.totalPct, 1.1046507);
  near(r.crossover, 0.59963973, 1e-4);
  assert.deepEqual(r.rows.map((x) => x.years), [1 / 12, 1, 3, 5, 10, 20]);
  assert.equal(r.rows.filter((x) => x.yours).length, 1);
});

test('short trade in a thin fund: one-off costs dominate a 3-month hold', () => {
  const r = E.analyse({ amount: 5000, nav: 25, ask: 25.15, bid: 24.95, commission: 1, expensePct: 0.75, years: 0.25, returnPct: 0 });
  assert.equal(r.shares, 198);
  near(r.premium, 29.7);
  near(r.yours.expense, 9.30746831);
  near(r.yours.exitSpread, 19.76277013);
  near(r.yours.total, 60.77023844);
  assert.ok(r.crossover > 1 && r.crossover < 2);
  assert.equal(E.holdLabel(0.25), '3 months');
});

test('long hold with growth: fee on a growing balance', () => {
  const r = E.analyse({ amount: 10000, nav: 50, ask: 50.01, bid: 49.99, commission: 0, expensePct: 0.03, years: 20, returnPct: 6 });
  assert.equal(r.shares, 199);
  near(r.yours.expense, 190.9212906);
  near(r.yours.total, 199.25530593);
});

test('total equals the no-cost benchmark minus what you end with (300 random cases)', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 300; i++) {
    const nav = 5 + rnd() * 400;
    const ask = nav * (1 + (rnd() - 0.5) * 0.02);
    const bid = rnd() < 0.3 ? null : ask - nav * rnd() * 0.01 - 0.01;
    const inp = { amount: 1000 + rnd() * 100000, nav, ask, bid, commission: rnd() < 0.5 ? 0 : rnd() * 10, expensePct: rnd() * 2, years: 0.1 + rnd() * 30, returnPct: (rnd() - 0.3) * 20 };
    const r = E.analyse(inp);
    assert.equal(r.error, undefined, JSON.stringify(inp));
    const n = Math.floor((inp.amount - inp.commission) / ask);
    assert.equal(r.shares, n);
    const g = 1 + inp.returnPct / 100, e = inp.expensePct / 100, h = bid == null ? 0 : (ask - bid) / 2 / nav;
    const left = inp.amount - n * ask - inp.commission;
    const bench = n * nav * g ** inp.years + n * (ask - nav) + inp.commission + left;
    const end = n * nav * (g * (1 - e)) ** inp.years * (1 - h) - inp.commission + left;
    near(r.yours.total, bench - end, 1e-5 * Math.max(1, inp.amount / 1000));
    near(r.yours.endValue, end, 1e-5 * Math.max(1, inp.amount / 1000));
  }
});

test('validation and parsing', () => {
  assert.match(E.analyse({ ...lesson, bid: 100.2 }).error, /bid must be below/);
  assert.match(E.analyse({ ...lesson, amount: 50 }).error, /one share/);
  assert.match(E.analyse({ ...lesson, expensePct: 12 }).error, /expense ratio/);
  assert.match(E.analyse({ ...lesson, years: 0 }).error, /years/);
  assert.match(E.analyse({ ...lesson, ask: 200 }).error, /50%/);
  assert.match(E.analyse({ ...lesson, returnPct: -60 }).error, /yearly return/);
  assert.equal(E.analyse({ ...lesson, bid: null }).spreadPct, null);
  assert.equal(E.analyse({ ...lesson, expensePct: 0 }).crossover, null);
  assert.equal(E.parseNumber('10,000'), 10000);
  assert.equal(E.parseNumber('$100.10'), 100.1);
  assert.ok(Number.isNaN(E.parseNumber('1,5')));
  assert.equal(E.parseNumber('0.2%'), 0.2);
  assert.equal(E.parseNumber('-3', true), -3);
  assert.equal(E.parseNumber('−3', true), -3);
  assert.ok(Number.isNaN(E.parseNumber('-3')));
});

test('lesson page carries the box, its assets and the table-of-contents link', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/funds/etf-basics-for-new-traders.html'), 'utf8');
  assert.match(html, /<form class="lesson-tool" id="etfBox"/);
  assert.match(html, /<a href="#etfBox">Try the numbers<\/a>/);
  assert.match(html, /\/assets\/js\/etf-cost\.js\?v=/);
  for (const id of ['etfAmount', 'etfNav', 'etfAsk', 'etfBid', 'etfComm', 'etfEr', 'etfYears', 'etfRet', 'etfStatus', 'etfResult', 'etfBody', 'etfNote']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const tools = require('../content/lesson-tools.cjs');
  assert.ok(html.includes(tools['/learn/lessons/funds/etf-basics-for-new-traders.html'].html), 'page matches content/lesson-tools.cjs');
});

test('first fee crossover is not missed when a falling fund shrinks later', () => {
  const input = { ...lesson, bid: null, expensePct: 1, returnPct: -10 };
  const r = E.analyse(input);
  const diff = (t) => r.shares * input.nav * 0.9 ** t * (1 - 0.99 ** t) - r.premium;
  assert.ok(diff(100) < 0 && diff(5) > 0);
  assert.ok(r.crossover > 0 && r.crossover < 1);
  near(diff(r.crossover), 0, 1e-5);
  assert.ok(diff(r.crossover / 2) < 0);
  const withSpread = E.analyse({ ...input, bid: 100.06 });
  const spreadDiff = (t) => diff(t) - r.shares * input.nav * (0.9 * 0.99) ** t * (100.10 - 100.06) / (2 * input.nav);
  near(spreadDiff(withSpread.crossover), 0, 1e-5);
  assert.ok(withSpread.crossover > r.crossover);
  assert.equal(E.analyse({ ...input, commission: 1000 }).crossover, null);
});
