// Share size for two stops (site-qa run 131): hand-worked examples, an independent
// brute-force check of the whole-share count, validation and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const Z = require('../assets/js/share-size-stops.js');

const lesson = { side: 'long', budget: 100, entry: 60, stop1: 57.5, stop2: 55, fees: 0, slippage: 0, cash: null, gap: null };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('lesson example: $100 budget, $60 entry, $2.50 stop -> 40 shares, $2,400; twice the distance -> 20', () => {
  const r = Z.analyse(lesson);
  assert.equal(r.one.distance, 2.5);
  assert.equal(r.one.before, 40);
  assert.equal(r.one.shares, 40);
  assert.equal(r.one.value, 2400);
  assert.equal(r.one.loss, 100);
  assert.equal(r.one.unused, 0);
  assert.equal(r.two.shares, 20);
  assert.equal(r.two.value, 1200);
  assert.equal(r.distanceRatio, 2);
  assert.equal(r.shareRatio, 0.5);
  assert.equal(r.one.gap, null);
  assert.equal(r.one.fitsCash, null);
});

test('costs, cash and a gap: fees $2, slippage $0.05, cash $2,000, opens at $56', () => {
  const r = Z.analyse({ ...lesson, fees: 2, slippage: 0.05, cash: 2000, gap: 56 });
  // (100 - 2) / 2.55 = 38.43 -> 38; loss 38 x 2.55 + 2 = 98.90
  assert.equal(r.one.risk, 2.55);
  assert.equal(r.one.shares, 38);
  assert.equal(r.one.value, 2280);
  near(r.one.loss, 98.9);
  near(r.one.unused, 1.1);
  assert.equal(r.one.fitsCash, false);
  assert.equal(r.one.cashShort, 280);
  assert.equal(r.one.cashShares, 33);
  near(r.one.cashLoss, 33 * 2.55 + 2);
  // Gap through stop 1: 38 x 4 + 2 = 154 = 1.54x
  assert.equal(r.one.gap.hit, true);
  assert.equal(r.one.gap.loss, 154);
  assert.equal(r.one.gap.times, 1.54);
  // Stop 2: 98 / 5.05 = 19.4 -> 19; $56 is above the $55 stop: not triggered, open loss 76
  assert.equal(r.two.shares, 19);
  assert.equal(r.two.fitsCash, true);
  near(r.two.loss, 97.95);
  assert.equal(r.two.gap.hit, false);
  assert.equal(r.two.gap.loss, 76);
  assert.equal(r.two.gap.times, null);
});

test('short that gaps up: $150 budget, $40 entry, stops 41.20 and 42.40, opens at $44', () => {
  const r = Z.analyse({ side: 'short', budget: 150, entry: 40, stop1: 41.2, stop2: 42.4, fees: 2, slippage: 0.03, cash: null, gap: 44 });
  assert.equal(r.one.shares, 120); // 148 / 1.23 = 120.3
  near(r.one.loss, 149.6);
  assert.equal(r.one.gap.loss, 482);
  near(r.one.gap.times, 482 / 150);
  assert.equal(r.two.shares, 60); // 148 / 2.43 = 60.9
  assert.equal(r.two.gap.hit, true);
  assert.equal(r.two.gap.loss, 242);
});

test('a stop too wide for the budget gives 0 shares, not a negative or fractional size', () => {
  const r = Z.analyse({ ...lesson, budget: 50, stop1: 0, stop2: null, fees: 5 });
  assert.equal(r.one.shares, 0);
  assert.equal(r.one.loss, 0);
  assert.equal(r.one.unused, 50);
  assert.equal(r.one.oneShare, 65);
  assert.equal(r.two, null);
});

test('300 random cases: whole shares is the largest count whose loss stays inside the budget', () => {
  let seed = 131;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 300; i++) {
    const side = rnd() < 0.5 ? 'long' : 'short';
    const entry = Math.round((5 + rnd() * 400) * 100) / 100;
    const dist = Math.round((0.05 + rnd() * entry * 0.2) * 100) / 100;
    const budget = Math.round((20 + rnd() * 2000) * 100) / 100;
    const fees = Math.round(rnd() * Math.min(15, budget * 0.5) * 100) / 100;
    const slippage = Math.round(rnd() * 0.3 * 100) / 100;
    const stop1 = side === 'long' ? Math.round((entry - dist) * 100) / 100 : Math.round((entry + dist) * 100) / 100;
    if (side === 'long' && stop1 < 0) continue;
    const r = Z.analyse({ side, budget, entry, stop1, stop2: null, fees, slippage, cash: null, gap: null });
    assert.equal(r.error, undefined, JSON.stringify({ side, budget, entry, stop1 }));
    // Brute force in cents to avoid float noise.
    const riskC = Math.round((Math.abs(entry - stop1) + slippage) * 100);
    const budgetC = Math.round(budget * 100), feesC = Math.round(fees * 100);
    let n = 0;
    while ((n + 1) * riskC + feesC <= budgetC) n++;
    assert.equal(r.one.shares, n, JSON.stringify({ side, budget, entry, stop1, fees, slippage }));
    if (n > 0) assert.ok(r.one.loss <= budget + 1e-9);
    near(r.one.value, n * entry, 1e-6);
  }
});

test('validation: wrong-side stops, gap on the wrong side, fees above the budget', () => {
  assert.match(Z.analyse({ ...lesson, stop1: 61 }).error, /below the entry/);
  assert.match(Z.analyse({ ...lesson, stop2: 60 }).error, /stop 2/);
  assert.match(Z.analyse({ ...lesson, side: 'short' }).error, /above the entry/);
  assert.match(Z.analyse({ ...lesson, gap: 61 }).error, /gap price below/);
  assert.match(Z.analyse({ ...lesson, fees: 100 }).error, /whole loss budget/);
  assert.match(Z.analyse({ ...lesson, budget: 0 }).error, /loss budget/);
  assert.match(Z.analyse({ ...lesson, cash: 0 }).error, /cash/);
  for (const input of ['1,5', '1 0', '2$5', '12,34', '1,000,00', '1.2,3', '$', '-5']) {
    assert.ok(Number.isNaN(Z.parseNumber(input)), input);
    assert.ok(Z.analyse({ ...lesson, entry: Z.parseNumber(input) }).error, input);
    assert.ok(Z.analyse({ ...lesson, gap: Z.parseOptional(input, null) }).error, input);
  }
  assert.equal(Z.parseNumber(' $2,000.50 '), 2000.5);
  assert.equal(Z.parseOptional('  ', null), null);
});


test('unrepresentable stop distances and share counts show validation instead of invalid results', () => {
  const tiny = { ...lesson, entry: 1, stop1: 0.999999999, stop2: null };
  assert.match(Z.analyse(tiny).error, /stop 1.*too small/);
  assert.match(Z.analyse({ ...tiny, side: 'short', stop1: 1.000000001 }).error, /stop 1.*too small/);
  assert.match(Z.analyse({ ...tiny, stop1: 0.5, stop2: 0.999999999 }).error, /stop 2.*too small/);
  assert.match(Z.analyse({ ...tiny, budget: 1e12, stop1: 0.99999999 }).error, /share count is too large/);
  assert.match(Z.analyse({ ...tiny, stop1: 0.5, stop2: 0.99999999, budget: 1e12 }).error, /share count is too large/);
  assert.match(Z.analyse({ ...tiny, side: 'short', entry: 1e-10, stop1: 1, cash: 1e12 }).error, /share count is too large/);
  const valid = Z.analyse({ ...tiny, stop1: 0.99, stop2: 0.98, cash: 100 });
  assert.equal(valid.one.shares, 10000);
  assert.equal(valid.two.shares, 5000);
  assert.equal(valid.one.cashShares, 100);
});

test('lesson page and generator config both carry the widget', () => {
  const root = join(__dirname, '..');
  const route = '/learn/lessons/stocks/position-sizing-without-guesswork.html';
  const html = readFileSync(join(root, route.slice(1)), 'utf8');
  for (const id of ['pzBox', 'pzSide', 'pzBudget', 'pzEntry', 'pzStop1', 'pzStop2', 'pzFees', 'pzSlip', 'pzCash', 'pzGap', 'pzHead', 'pzBody', 'pzNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /href="#pzBox"/);
  const cfg = require('../content/lesson-tools.cjs')[route];
  assert.ok(cfg && cfg.html.includes('id="pzBox"') && cfg.head.includes('share-size-stops.js'));
  assert.ok(html.includes(cfg.head));
  const i = html.indexOf('<form class="lesson-tool" id="pzBox"');
  assert.equal(html.slice(i, html.indexOf('</form>', i) + 7), cfg.html);
});
