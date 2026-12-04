// Opening-range breakout plan (site-qa run 134): hand-worked examples, an independent
// brute-force check of the whole-unit count, validation and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const O = require('../assets/js/opening-range.js');

const lesson = { high: 102, low: 100, buffer: 0.1, stopAt: 'opposite', budget: 200, pointValue: 1, slippage: 0 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('lesson example: 100-102 range, 102.10 entry, stop 100, $200 -> 95 units, $199.50', () => {
  const r = O.analyse(lesson);
  assert.equal(r.width, 2);
  assert.equal(r.mid, 101);
  near(r.widthPct, 1.98019802);
  assert.equal(r.long.entry, 102.1);
  assert.equal(r.long.stop, 100);
  assert.equal(r.long.distance, 2.1);
  assert.equal(r.long.units, 95); // 200 / 2.10 = 95.24
  near(r.long.loss, 199.5);
  near(r.long.unused, 0.5);
  assert.deepEqual(r.long.targets, [104.2, 106.3]);
  assert.equal(r.short.entry, 99.9);
  assert.equal(r.short.stop, 102);
  assert.equal(r.short.units, 95);
  assert.deepEqual(r.short.targets, [97.8, 95.7]);
});

test('wider range, same budget: 100-104 -> 48 units; widths table', () => {
  const r = O.analyse({ ...lesson, high: 104 });
  assert.equal(r.long.distance, 4.1);
  assert.equal(r.long.units, 48); // 200 / 4.10 = 48.78
  near(r.long.loss, 196.8);
  const rows = O.analyse(lesson).rows;
  assert.deepEqual(rows.map((x) => x.width), [1, 2, 3, 4, 6]);
  // distance = w + 0.10: 1.1 -> 181, 2.1 -> 95, 3.1 -> 64, 4.1 -> 48, 6.1 -> 32
  assert.deepEqual(rows.map((x) => x.units), [181, 95, 64, 48, 32]);
  assert.equal(rows.find((x) => x.yours).multiple, 1);
});

test('index future, stop at the middle, $50 a point, 0.5 point slippage', () => {
  const r = O.analyse({ high: 5016.5, low: 5000, buffer: 0.25, stopAt: 'middle', budget: 1000, pointValue: 50, slippage: 0.5 });
  assert.equal(r.mid, 5008.25);
  assert.equal(r.long.entry, 5016.75);
  assert.equal(r.long.stop, 5008.25);
  assert.equal(r.long.distance, 8.5);
  assert.equal(r.long.perUnit, 450); // (8.5 + 0.5) x 50
  assert.equal(r.long.units, 2);
  assert.equal(r.long.loss, 900);
  assert.equal(r.short.entry, 4999.75);
  assert.equal(r.short.distance, 8.5);
  assert.equal(r.short.units, 2);
  assert.deepEqual(r.long.targets, [5025.25, 5033.75]);
});

test('budget below one unit -> 0 units, loss 0, whole budget unused', () => {
  const r = O.analyse({ ...lesson, budget: 100, pointValue: 50 });
  assert.equal(r.long.perUnit, 105);
  assert.equal(r.long.units, 0);
  assert.equal(r.long.loss, 0);
  assert.equal(r.long.unused, 100);
});

test('short targets that would fall to 0 or below are null; widths table guards ranges reaching 0', () => {
  const r = O.analyse({ high: 3, low: 1, buffer: 0.1, stopAt: 'opposite', budget: 100, pointValue: 1, slippage: 0 });
  assert.equal(r.short.entry, 0.9);
  assert.deepEqual(r.short.targets, [null, null]);
  const three = r.rows.find((x) => x.multiple === 3);
  assert.equal(three.low, null); // mid 2, width 6 -> low -1
  assert.equal(three.units, undefined);
});

test('independent brute force: units is the largest whole n with n x (d + s) x V <= budget', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 400; i++) {
    const low = Math.round((5 + rnd() * 500) * 100) / 100;
    const high = Math.round((low + 0.05 + rnd() * 20) * 100) / 100;
    const input = {
      high, low,
      buffer: Math.round(rnd() * 100) / 100,
      stopAt: rnd() < 0.5 ? 'opposite' : 'middle',
      budget: Math.round((10 + rnd() * 3000) * 100) / 100,
      pointValue: [1, 2, 5, 20, 50][Math.floor(rnd() * 5)],
      slippage: Math.round(rnd() * 50) / 100,
    };
    const r = O.analyse(input);
    assert.ok(!r.error, r.error);
    for (const s of [r.long, r.short]) {
      // Work in integer cents/hundredths to avoid relying on the module's rounding.
      const dCents = Math.round(Math.abs(s.entry - s.stop) * 1e4);
      const perUnitCents = (dCents + Math.round(input.slippage * 1e4)) * input.pointValue; // in 1e-4 $
      const budgetCents = Math.round(input.budget * 1e4);
      let n = 0;
      while ((n + 1) * perUnitCents <= budgetCents) n++;
      assert.equal(s.units, n, JSON.stringify({ input, side: s.dir }));
      assert.ok(s.loss <= input.budget + 1e-9);
    }
    const expectStopLong = input.stopAt === 'middle' ? (high + low) / 2 : low;
    near(r.long.stop, expectStopLong, 1e-7);
  }
});

test('comparison rows with unsafe unit counts or zero rounded risk are unavailable', () => {
  const input = { ...lesson, buffer: 0, budget: 1e8, pointValue: 1e-8 };
  const r = O.analyse(input);
  assert.ok(!r.error);
  assert.equal(r.long.units, 5000000000000000);
  assert.equal(r.rows[0].units, undefined);
  assert.match(r.rows[0].unavailable, /precision/);
  assert.equal(r.rows[1].units, r.long.units);
  assert.equal(r.rows[3].units, 2500000000000000);
  const tiny = O.analyse({ ...input, budget: 1, pointValue: 3e-9 });
  assert.ok(!tiny.error);
  assert.equal(tiny.rows[0].units, undefined);
  assert.match(tiny.rows[0].unavailable, /precision/);
  const buffered = O.analyse({ ...lesson, high: 3, low: 2, buffer: 1.6 });
  assert.equal(buffered.rows[3].units, undefined);
  assert.match(buffered.rows[3].unavailable, /Short entry/);
});

test('validation messages', () => {
  assert.match(O.analyse({ ...lesson, high: 100 }).error, /high must be above/);
  assert.match(O.analyse({ ...lesson, low: NaN }).error, /range low/);
  assert.match(O.analyse({ ...lesson, buffer: -1 }).error, /buffer of 0 or more/);
  assert.match(O.analyse({ ...lesson, buffer: 100 }).error, /short entry at or below 0/);
  assert.match(O.analyse({ ...lesson, budget: 0 }).error, /loss budget/);
  assert.match(O.analyse({ ...lesson, pointValue: 0 }).error, /\$ value of a 1-point move/);
  assert.match(O.analyse({ ...lesson, slippage: -0.1 }).error, /slippage/);
  assert.match(O.analyse({ ...lesson, stopAt: 'x' }).error, /stop goes/);
  assert.equal(O.parseNumber('1,5'), NaN);
  assert.equal(O.parseNumber('$1,000.50'), 1000.5);
  assert.equal(O.parseNumber('-2'), NaN);
  assert.equal(O.decimalsOf('5016.50', '5000', '0.25'), 2);
  assert.equal(O.decimalsOf('1.08455', '1.0812'), 5);
});

test('lesson page carries the box, its TOC link and assets; config matches', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/indices/opening-range-strategy.html'), 'utf8');
  assert.match(html, /<a href="#orbBox">Try the numbers<\/a><a href="#practice">/);
  assert.match(html, /<\/section><form class="lesson-tool" id="orbBox"[\s\S]*<\/form><section id="practice">/);
  assert.match(html, /\/assets\/js\/opening-range\.js\?v=[\w-]+" defer/);
  assert.match(html, /\/assets\/css\/lesson-tool\.css\?v=/);
  for (const id of ['orbHigh', 'orbLow', 'orbBuffer', 'orbStopAt', 'orbBudget', 'orbPoint', 'orbSlip', 'orbStatus', 'orbResult', 'orbBody', 'orbWidths', 'orbNote', 'orbRange', 'orbLong', 'orbShort', 'orbWide']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const cfg = require('../content/lesson-tools.cjs');
  const entry = cfg['/learn/lessons/indices/opening-range-strategy.html'];
  assert.ok(entry && html.includes(entry.html) && html.includes(entry.head));
});
