// Opening range breakout planner (site-qa run 134): hand-worked examples, an independent
// brute-force check of the whole-contract count, validation and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const O = require('../assets/js/opening-range.js');

const lesson = { side: 'long', high: 102, low: 100, buffer: 0.1, pointValue: 50, budget: 500, cost: 0, stop: null, check: 102.1 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('lesson example: 100-102 range, 102.10 entry, $50/point, $500 budget', () => {
  const r = O.analyse(lesson);
  assert.equal(r.width, 2);
  assert.equal(r.entry, 102.1);
  assert.equal(r.mid, 101);
  assert.equal(r.target, 104.1);
  const [far, mid] = r.plans;
  // Far side: 2.1 pts x 50 = 105 -> floor(500/105) = 4, loss 420
  assert.deepEqual([far.stop, far.distance, far.risk, far.contracts, far.loss, far.unused], [100, 2.1, 105, 4, 420, 80]);
  near(far.r, 100 / 105);
  assert.equal(far.targetProfit, 400);
  // Midpoint: 1.1 x 50 = 55 -> 9, loss 495
  assert.deepEqual([mid.stop, mid.distance, mid.risk, mid.contracts, mid.loss], [101, 1.1, 55, 9, 495]);
  near(mid.r, 100 / 55);
  assert.equal(r.plans.length, 2);
  assert.deepEqual(r.check, { price: 102.1, pos: 'above', beyond: 0.1, reached: true, share: 0.05 });
});

test('wider range with costs: 100-104, $4 per contract', () => {
  const r = O.analyse({ ...lesson, high: 104, cost: 4, check: null });
  const [far, mid] = r.plans;
  assert.equal(far.risk, 209); // 4.1 x 50 + 4
  assert.equal(far.contracts, 2);
  assert.equal(far.loss, 418);
  assert.equal(mid.risk, 109); // 2.1 x 50 + 4
  assert.equal(mid.contracts, 4);
  near(far.r, 196 / 209);
  assert.equal(r.check, null);
});

test('short breakdown with your own stop and a price below the range', () => {
  const r = O.analyse({ side: 'short', high: 5012, low: 4988, buffer: 0.5, pointValue: 5, budget: 300, cost: 1.5, stop: 5004, check: 4986 });
  assert.equal(r.entry, 4987.5);
  assert.equal(r.target, 4963.5);
  assert.deepEqual(r.plans.map((p) => [p.key, p.stop, p.risk, p.contracts, p.loss]), [
    ['far', 5012, 124, 2, 248], ['mid', 5000, 64, 4, 256], ['own', 5004, 84, 3, 252],
  ]);
  assert.equal(r.plans[2].targetProfit, 355.5); // 3 x (24 x 5 - 1.5)
  assert.equal(r.check.pos, 'below');
  assert.equal(r.check.beyond, 2);
  assert.equal(r.check.reached, true);
  const inside = O.analyse({ side: 'short', high: 5012, low: 4988, buffer: 0.5, pointValue: 5, budget: 300, cost: 0, stop: null, check: 4988 });
  assert.equal(inside.check.pos, 'inside');
  assert.equal(inside.check.reached, false);
});

test('a range too wide for the budget gives 0 contracts; a short target below 0 is not a price', () => {
  const r = O.analyse({ ...lesson, high: 120, budget: 300, check: null });
  assert.equal(r.plans[0].contracts, 0);
  assert.equal(r.plans[0].loss, 0);
  assert.equal(r.plans[0].unused, 300);
  const s = O.analyse({ ...lesson, side: 'short', high: 3, low: 1, check: null });
  assert.equal(s.target, null);
  assert.equal(s.plans[0].r, null);
});

test('400 random cases: contracts is the largest count whose loss stays inside the budget', () => {
  let seed = 134;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 400; i++) {
    const side = rnd() < 0.5 ? 'long' : 'short';
    const low = Math.round((50 + rnd() * 5000) * 100) / 100;
    const high = Math.round((low + 0.25 + rnd() * low * 0.03) * 100) / 100;
    const buffer = Math.round(rnd() * 2 * 100) / 100;
    const pointValue = [1, 2, 5, 10, 20, 50][Math.floor(rnd() * 6)];
    const budget = Math.round((50 + rnd() * 5000) * 100) / 100;
    const cost = Math.round(rnd() * 10 * 100) / 100;
    const r = O.analyse({ side, high, low, buffer, pointValue, budget, cost, stop: null, check: null });
    assert.ok(!r.error, r.error);
    const entry = side === 'long' ? high + buffer : low - buffer;
    for (const p of r.plans) {
      const stop = p.key === 'far' ? (side === 'long' ? low : high) : (high + low) / 2;
      const per = Math.abs(entry - stop) * pointValue + cost;
      let n = 0;
      while ((n + 1) * per <= budget + 1e-7) n++;
      assert.equal(p.contracts, n, JSON.stringify({ side, high, low, buffer, pointValue, budget, cost, key: p.key }));
      assert.ok(p.loss <= budget + 1e-7);
    }
  }
});

test('validation and number parsing', () => {
  assert.match(O.analyse({ ...lesson, high: 100 }).error, /high must be above/);
  assert.match(O.analyse({ ...lesson, low: 0 }).error, /range low/);
  assert.match(O.analyse({ ...lesson, pointValue: 0 }).error, /one point/);
  assert.match(O.analyse({ ...lesson, budget: 0 }).error, /loss budget/);
  assert.match(O.analyse({ ...lesson, cost: 500 }).error, /whole loss budget/);
  assert.match(O.analyse({ ...lesson, stop: 103 }).error, /below the entry/);
  assert.match(O.analyse({ ...lesson, side: 'short', stop: 99 }).error, /above the entry/);
  assert.match(O.analyse({ ...lesson, side: 'short', buffer: 100 }).error, /at or below 0/);
  assert.match(O.analyse({ ...lesson, check: 0 }).error, /price to check/);
  for (const input of ['1,5', '1 0', '2$5', '12,34', '1.2,3', '$', '-5']) {
    assert.ok(Number.isNaN(O.parseNumber(input)), input);
    assert.ok(O.analyse({ ...lesson, high: O.parseNumber(input) }).error, input);
  }
  assert.equal(O.parseNumber(' $5,012.25 '), 5012.25);
  assert.equal(O.parseOptional('  ', null), null);
});

test('lesson page and generator config both carry the widget', () => {
  const root = join(__dirname, '..');
  const route = '/learn/lessons/indices/opening-range-strategy.html';
  const html = readFileSync(join(root, route.slice(1)), 'utf8');
  for (const id of ['orBox', 'orSide', 'orHigh', 'orLow', 'orBuffer', 'orPoint', 'orBudget', 'orCost', 'orStop', 'orCheck', 'orHead', 'orBody', 'orNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /href="#orBox"/);
  const cfg = require('../content/lesson-tools.cjs')[route];
  assert.ok(cfg && cfg.html.includes('id="orBox"') && cfg.head.includes('opening-range.js'));
  assert.ok(html.includes(cfg.head));
  const i = html.indexOf('<form class="lesson-tool" id="orBox"');
  assert.equal(html.slice(i, html.indexOf('</form>', i) + 7), cfg.html);
});
