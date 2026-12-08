// Stop Management in Fast Markets lesson box (site-qa run 128). Expected values
// computed independently by hand: planned = |entry - trigger| x mult x N,
// stop-market = |entry - fill| x mult x N, beyond plan = |trigger - fill| x mult x N,
// stop-limit fills only when the gap price is at or better than trigger -/+ offset.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const S = require('../assets/js/stop-slippage.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const lesson = { side: 'long', entry: 104, trigger: 100, fill: 98.5, multiplier: 20, contracts: 2, offset: 1, budget: null };

test('lesson example: 1.5 points of slippage on two $20 contracts adds $60', () => {
  const r = S.analyse(lesson);
  close(r.stopPts, 4);
  close(r.planned, 160);
  close(r.plannedPerContract, 80);
  close(r.gap.slipPts, 1.5);
  close(r.gap.marketLoss, 220);
  close(r.gap.beyondPlan, 60);
  close(r.beyondShare, 0.375);
  // Limit 99; the market is at 98.5, so the stop-limit does not fill.
  close(r.limit.price, 99);
  assert.equal(r.limit.filled, false);
  close(r.limit.worstIfFilled, 200);
  assert.equal(r.gap.limit.openLoss, 220);
  assert.equal(r.gap.limit.loss, null);
  assert.deepEqual(r.rows.map((x) => x.fill), [100, 99, 98.5, 98, 96, 92]);
  assert.deepEqual(r.rows.map((x) => x.limit.filled), [true, true, false, false, false, false]);
  assert.deepEqual(r.rows.map((x) => x.marketLoss), [160, 200, 220, 240, 320, 480]);
  assert.equal(r.rows.filter((x) => x.yours).length, 1);
  assert.equal(r.rows.find((x) => x.yours).fill, 98.5);
});

test('a wider stop-limit (limit 98) fills at 98.5; a fill exactly at the limit counts as filled', () => {
  const r = S.analyse({ ...lesson, offset: 2 });
  close(r.limit.price, 98);
  assert.equal(r.limit.filled, true);
  close(r.gap.limit.loss, 220);
  close(r.limit.worstIfFilled, 240);
  const atLimit = r.rows.find((x) => x.fill === 98);
  assert.equal(atLimit.limit.filled, true);
  close(atLimit.limit.loss, 240);
  assert.equal(r.rows.find((x) => x.fill === 96).limit.filled, false);
});

test('budget: $500 fits 6 contracts at the planned stop but 4 at the gap', () => {
  const r = S.analyse({ ...lesson, contracts: 5, offset: null, budget: 500 });
  assert.equal(r.limit, null);
  assert.ok(r.rows.every((x) => x.limit === null));
  assert.equal(r.fitPlanned, 6); // 500 / 80 = 6.25
  assert.equal(r.fitGap, 4); // 500 / 110 = 4.5
  close(r.gap.marketLoss, 550);
  const exact = S.analyse({ ...lesson, offset: null, budget: 440 }); // 4 x 110
  assert.equal(exact.fitGap, 4);
  const tiny = S.analyse({ ...lesson, budget: 50 });
  assert.equal(tiny.fitPlanned, 0);
});

test('short through a gap: buy stop at 82 fills at 85', () => {
  const r = S.analyse({ side: 'short', entry: 80, trigger: 82, fill: 85, multiplier: 1000, contracts: 1, offset: 0.5, budget: null });
  close(r.planned, 2000);
  close(r.gap.slipPts, 3);
  close(r.gap.marketLoss, 5000);
  close(r.gap.beyondPlan, 3000);
  close(r.beyondShare, 1.5);
  close(r.limit.price, 82.5);
  assert.equal(r.limit.filled, false);
  close(r.limit.worstIfFilled, 2500);
  assert.deepEqual(r.rows.map((x) => x.fill), [82, 82.5, 83, 84, 85, 86]);
  assert.deepEqual(r.rows.map((x) => x.limit.filled), [true, true, false, false, false, false]);
});

test('no slippage: fill at the trigger matches the plan and merges with the 0 row', () => {
  const r = S.analyse({ ...lesson, fill: 100 });
  close(r.gap.marketLoss, 160);
  close(r.gap.beyondPlan, 0);
  assert.equal(r.limit.filled, true);
  assert.equal(r.rows.length, 5);
  assert.ok(r.rows[0].yours);
});

test('rows with a fill price at or below 0 are left out', () => {
  const r = S.analyse({ ...lesson, entry: 3, trigger: 1, fill: 0.5, offset: null });
  assert.ok(r.rows.every((x) => x.fill > 0));
  assert.deepEqual(r.rows.map((x) => x.fill), [1, 0.5]);
});

test('300 random positions match an independent brute-force calculation', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const side = rnd() < 0.5 ? 'long' : 'short';
    const entry = Math.round((50 + rnd() * 5000) * 100) / 100;
    const stop = Math.round((0.25 + rnd() * 40) * 4) / 4;
    const slip = Math.round(rnd() * 30 * 4) / 4;
    const trigger = side === 'long' ? entry - stop : entry + stop;
    const fill = side === 'long' ? trigger - slip : trigger + slip;
    const offset = Math.round(rnd() * 20 * 4) / 4;
    const multiplier = [5, 20, 50, 100, 1000][i % 5];
    const contracts = 1 + (i % 9);
    const budget = 100 + Math.round(rnd() * 20000);
    const r = S.analyse({ side, entry, trigger, fill, multiplier, contracts, offset, budget });
    assert.equal(r.error, undefined, JSON.stringify({ side, entry, trigger, fill }));
    close(r.planned, Math.abs(entry - trigger) * multiplier * contracts, 1e-6);
    close(r.gap.marketLoss, Math.abs(entry - fill) * multiplier * contracts, 1e-6);
    close(r.gap.beyondPlan, Math.abs(trigger - fill) * multiplier * contracts, 1e-6);
    assert.equal(r.limit.filled, slip <= offset + 1e-9);
    assert.equal(r.fitGap, Math.floor(budget / (Math.abs(entry - fill) * multiplier) + 1e-9));
    assert.ok(r.fitGap <= r.fitPlanned);
  }
});

test('bad input gives a message; parser accepts $ and commas only as thousands', () => {
  assert.match(S.analyse({ ...lesson, side: 'flat' }).error, /long or short/);
  assert.match(S.analyse({ ...lesson, entry: NaN }).error, /entry/);
  assert.match(S.analyse({ ...lesson, trigger: 105 }).error, /below the entry/);
  assert.match(S.analyse({ ...lesson, side: 'short' }).error, /above the entry/);
  assert.match(S.analyse({ ...lesson, fill: 101 }).error, /at or below the trigger/);
  assert.match(S.analyse({ side: 'short', entry: 80, trigger: 82, fill: 81, multiplier: 1, contracts: 1, offset: null, budget: null }).error, /at or above the trigger/);
  assert.match(S.analyse({ ...lesson, multiplier: 0 }).error, /multiplier/);
  assert.match(S.analyse({ ...lesson, contracts: 1.5 }).error, /whole number of contracts/);
  assert.match(S.analyse({ ...lesson, offset: NaN }).error, /offset/);
  assert.match(S.analyse({ ...lesson, offset: 100 }).error, /at or below 0/);
  assert.match(S.analyse({ ...lesson, budget: 0 }).error, /budget/);
  assert.equal(S.parseNumber('$1,000.50'), 1000.5);
  assert.equal(S.parseNumber('.5'), 0.5);
  for (const t of ['1,5', '98,5', '1e3', '-2', '', '1 0', '10,00']) assert.ok(Number.isNaN(S.parseNumber(t)), t);
  assert.equal(S.parseOptional('  '), null);
});

test('lesson page and generator config both carry the widget', () => {
  const root = join(__dirname, '..');
  const route = '/learn/lessons/futures/stop-management-in-fast-markets.html';
  const html = readFileSync(join(root, route.slice(1)), 'utf8');
  for (const id of ['smBox', 'smSide', 'smEntry', 'smTrigger', 'smFill', 'smMult', 'smQty', 'smOffset', 'smBudget', 'smBody', 'smNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /\/assets\/js\/stop-slippage\.js\?v=/);
  assert.match(html, /href="#smBox"/);
  const cfg = require('../content/lesson-tools.cjs')[route];
  assert.ok(cfg && cfg.html.includes('id="smBox"') && cfg.head.includes('stop-slippage.js'));
  assert.ok(html.includes(cfg.head));
  const i = html.indexOf('<form class="lesson-tool" id="smBox"');
  assert.equal(html.slice(i, html.indexOf('</form>', i) + 7), cfg.html);
});

test('budget comparison shows planned headroom and gap overrun without changing sizing', () => {
  const r = S.analyse({ ...lesson, contracts: 5, budget: 500 });
  assert.equal(S.budgetComparison(r.budget, r.planned), 'Loss budget: $100.00 remaining');
  assert.equal(S.budgetComparison(r.budget, r.gap.marketLoss), 'Loss budget: $50.00 over budget');
  assert.equal(S.budgetComparison(220, 220), 'Loss budget: exactly used');
  assert.equal(S.budgetComparison(null, 220), '');
  assert.equal(S.budgetComparison(220.001, 220), 'Loss budget: less than $0.01 remaining');
  assert.equal(S.budgetComparison(219.999, 220), 'Loss budget: less than $0.01 over budget');
  assert.equal(S.budgetComparison(200000.25, 100000), 'Loss budget: $100,000.25 remaining');
});

test('positive stops and per-contract losses that round to zero are rejected', () => {
  const tinyLong = { ...lesson, entry: 1.000000001, trigger: 1, fill: 1, offset: null, budget: 500 };
  const tinyShort = { ...tinyLong, side: 'short', entry: 1, trigger: 1.000000001, fill: 1.000000002 };
  for (const input of [tinyLong, tinyShort, { ...lesson, multiplier: 1e-10 }]) {
    assert.match(S.analyse(input).error, /supported precision/);
  }
  const supported = S.analyse({ ...tinyLong, entry: 1.00000001, multiplier: 1, budget: 1 });
  assert.equal(supported.error, undefined);
  assert.equal(supported.planned, 2e-8);
  assert.equal(supported.fitPlanned, 100000000);
});

test('budget sizing rejects counts beyond safe integer precision', () => {
  const input = { ...lesson, entry: 2, trigger: 1, fill: 1, offset: null, multiplier: 1e-8, budget: 1e12 };
  assert.match(S.analyse(input).error, /contract count.*supported precision/);
  const withoutBudget = S.analyse({ ...input, budget: null });
  assert.equal(withoutBudget.error, undefined);
  assert.equal(withoutBudget.planned, 2e-8);
  assert.equal(withoutBudget.fitPlanned, null);
  const normal = S.analyse({ ...lesson, budget: 500 });
  assert.equal(normal.fitPlanned, 6);
  assert.equal(normal.fitGap, 4);
});
