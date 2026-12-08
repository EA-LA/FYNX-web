// Crypto stress test box (site-qa run 130): hand-worked examples, an independent
// bisection check of the maintenance move, validation and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const X = require('../assets/js/crypto-stress.js');

const lesson = { side: 'long', size: 10000, collateral: 3000, move: 15, collateralDrop: 15, gap: 10, maintenance: 5 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('lesson example: $10,000 long falls 15%, collateral $3,000 falls 15%, then 10% more', () => {
  const r = X.analyse(lesson);
  assert.equal(r.stressed.priceLoss, 1500);
  assert.equal(r.stressed.collateral, 2550);
  assert.equal(r.stressed.equity, 1050);
  assert.equal(r.stressed.needed, 425);
  assert.equal(r.stressed.below, false);
  assert.equal(r.stressedStable.equity, 1500);
  // After the gap: 25% total, collateral down 25% -> 2,250 - 2,500 = -250
  assert.equal(r.afterGap.equity, -250);
  assert.equal(r.afterGap.negative, true);
  assert.equal(r.gapCollateralDrop, 25);
  assert.equal(r.afterGapStable.equity, 500);
  assert.equal(r.afterGapStable.needed, 375);
  assert.equal(r.afterGapStable.below, false);
  // (3000 - 500) / (3000 + 9500) = 20%; stable (2500 / 9500) = 26.315...%
  near(r.reach, 20);
  near(r.reachStable, 2500 / 9500 * 100);
  near(r.leverage, 10000 / 3000, 1e-7);
  const reachRow = r.rows.find((row) => row.label.includes('reaches maintenance'));
  assert.ok(reachRow);
  near(reachRow.move, 20);
  near(reachRow.equity, reachRow.needed);
  assert.ok(r.rows.some((row) => row.yours && row.label.includes('your move')));
  assert.ok(r.rows.some((row) => row.yours && row.label.includes('after the extra move')));
});

test('short: a 20% rise on $10,000 with $2,000 stablecoin collateral', () => {
  const r = X.analyse({ side: 'short', size: 10000, collateral: 2000, move: 20, collateralDrop: 0, gap: 10, maintenance: 5 });
  assert.equal(r.stressed.equity, 0);
  assert.equal(r.stressed.needed, 600);
  assert.equal(r.stressed.below, true);
  assert.equal(r.afterGap.equity, -1000);
  // (2000 - 500) / (10000 + 500) = 14.2857%
  near(r.reach, 1500 / 10500 * 100);
  assert.equal(r.reach, r.reachStable);
});

test('fully funded long never reaches maintenance before 0; under-funded starts below', () => {
  const full = X.analyse({ ...lesson, collateral: 10000, collateralDrop: 0, gap: 0 });
  assert.equal(full.reach, null);
  assert.equal(full.afterGap, null);
  const thin = X.analyse({ ...lesson, collateral: 400 });
  assert.equal(thin.reach, 0);
  assert.equal(thin.startBelow, true);
});

test('independent check: maintenance move matches bisection on 300 random cases', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const side = rnd() < 0.5 ? 'long' : 'short';
    const size = Math.round(1000 + rnd() * 99000);
    const collateral = Math.round(200 + rnd() * size * 1.2);
    const move = Math.round(1 + rnd() * 60);
    const collateralDrop = rnd() < 0.3 ? 0 : Math.round(rnd() * 80);
    const maintenance = Math.round(rnd() * 100) / 10;
    const input = { side, size, collateral, move, collateralDrop, gap: 0, maintenance };
    const r = X.analyse(input);
    assert.ok(!r.error, r.error);
    const b = collateralDrop / 100 / (move / 100);
    // independent equity minus requirement, written from the definitions
    const gapAt = (x) => {
      const coll = Math.max(collateral * (1 - b * x), 0);
      const eq = coll - size * x;
      const need = maintenance / 100 * size * (side === 'long' ? 1 - x : 1 + x);
      return eq - need;
    };
    const hi = side === 'long' ? 1 : 20;
    if (gapAt(0) <= 0) { assert.equal(r.reach, 0); continue; }
    if (gapAt(hi - 1e-12) > 0) { assert.equal(r.reach, null, JSON.stringify(input)); continue; }
    let lo = 0, up = hi;
    for (let k = 0; k < 200; k++) { const mid = (lo + up) / 2; if (gapAt(mid) > 0) lo = mid; else up = mid; }
    near(r.reach, lo * 100, 1e-5);
    // the stressed state agrees with the definitions too
    near(r.stressed.equity - r.stressed.needed, gapAt(move / 100), 1e-6);
  }
});

test('validation and parsing', () => {
  assert.match(X.analyse({ ...lesson, move: 0 }).error, /price fall/);
  assert.match(X.analyse({ ...lesson, move: 101 }).error, /100%/);
  assert.match(X.analyse({ ...lesson, gap: 90 }).error, /extra move up to 85%/);
  assert.equal(X.analyse({ ...lesson, side: 'short', move: 150, gap: 50 }).error, undefined);
  assert.match(X.analyse({ ...lesson, collateralDrop: 101 }).error, /stablecoin/);
  assert.match(X.analyse({ ...lesson, maintenance: 50 }).error, /maintenance/);
  assert.match(X.analyse({ ...lesson, size: NaN }).error, /position size/);
  assert.equal(X.parseNumber('10,000'), 10000);
  assert.equal(X.parseNumber('$3,000'), 3000);
  assert.equal(X.parseNumber('15%'), 15);
  assert.ok(Number.isNaN(X.parseNumber('-5')));
  assert.ok(Number.isNaN(X.parseNumber('1.2.3')));
  assert.equal(X.parseOptional('  ', 0), 0);
  assert.equal(X.money(-250), '−$250.00');
});

test('lesson page and generator config both carry the widget', () => {
  const root = join(__dirname, '..');
  const route = '/learn/lessons/crypto/risk-during-high-volatility-regimes.html';
  const html = readFileSync(join(root, route.slice(1)), 'utf8');
  for (const id of ['cxBox', 'cxSide', 'cxSize', 'cxColl', 'cxMove', 'cxDrop', 'cxGap', 'cxMaint', 'cxHead', 'cxBody', 'cxNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /href="#cxBox"/);
  const cfg = require('../content/lesson-tools.cjs')[route];
  assert.ok(cfg && cfg.html.includes('id="cxBox"') && cfg.head.includes('crypto-stress.js'));
  assert.ok(html.includes(cfg.head));
  const i = html.indexOf('<form class="lesson-tool" id="cxBox"');
  assert.equal(html.slice(i, html.indexOf('</form>', i) + 7), cfg.html);
});

test('rejects ambiguous numeric formatting without treating it as a blank or different value', () => {
  for (const input of ['1,5', '1 0', '2$5', '1%%', '$15%', '12,34', '1,000,00', '1.2,3', '$', '%']) {
    assert.ok(Number.isNaN(X.parseNumber(input)), input);
    assert.ok(Number.isNaN(X.parseOptional(input, 0)), input);
    assert.ok(X.analyse({ ...lesson, move: X.parseNumber(input) }).error, input);
    assert.ok(X.analyse({ ...lesson, gap: X.parseOptional(input, 0) }).error, input);
  }
  for (const [input, expected] of [['  $ 1,234.50  ', 1234.5], ['15 %', 15], ['.5', 0.5], ['0', 0], ['1,000,000', 1000000], ['12.50', 12.5]]) {
    assert.equal(X.parseNumber(input), expected, input);
  }
  assert.equal(X.parseOptional('  ', 0), 0);
  assert.equal(X.parseOptional('0%', 9), 0);
  assert.equal(X.analyse({ ...lesson, move: X.parseNumber('15%'), gap: X.parseOptional('10 %', 0) }).afterGap.equity, -250);
});
