'use strict';
// [site-qa] run 119: "Bond price at different yields" on the bond prices lesson.
// Expected prices come from an independent cash-flow-by-cash-flow sum in Python.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { price, analyse, validate, parseNumber } = require('../assets/js/bond-price.js');

const near = (a, b, eps = 0.0001) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const bond = (face, couponPct, years, freq, yieldPct) => ({ face, couponPct, years, freq, yieldPct });

test('matches the lesson text: 1-year zero at 5% = $952.38, at 6% = $943.40', () => {
  near(price(bond(1000, 0, 1, 1, 5)), 952.3810);
  near(price(bond(1000, 0, 1, 1, 6)), 943.3962);
});

test('coupon bonds priced from discounted cash flows', () => {
  near(price(bond(1000, 4, 10, 2, 5)), 922.0542);
  near(price(bond(1000, 4, 10, 2, 6)), 851.2253);
  near(price(bond(1000, 4, 10, 2, 4)), 1000);
  near(price(bond(1000, 5, 30, 2, 6)), 861.6222);
  near(price(bond(1000, 5, 30, 2, 4)), 1173.8044);
  near(price(bond(1000, 6, 5, 1, 8)), 920.1458);
  // zero yield: just the sum of the payments
  near(price(bond(100, 3, 2.5, 2, 0)), 107.5);
});

test('analyse: discount/premium/par, current yield and the yield table', () => {
  const r = analyse(bond(1000, 4, 10, 2, 5));
  assert.equal(r.vsFace, 'discount');
  near(r.currentYield, 4.33814, 1e-4);
  assert.deepEqual(r.rows.map((x) => x.yieldPct), [3, 4, 4.5, 5, 5.5, 6, 7]);
  assert.equal(r.rows.filter((x) => x.yours).length, 1);
  near(r.up.price, 851.2253);
  near(r.down.price, 1000);
  // convexity: a 1-point fall lifts the price more than a 1-point rise cuts it
  assert.ok(r.down.changePct > Math.abs(r.up.changePct));
  assert.equal(analyse(bond(1000, 5, 30, 2, 5)).vsFace, 'par');
  assert.equal(analyse(bond(1000, 5, 30, 2, 4)).vsFace, 'premium');
  assert.equal(analyse(bond(1000, 0, 1, 1, 5)).currentYield, null);
  // yields below 0 are left out of the table
  assert.deepEqual(analyse(bond(1000, 2, 5, 1, 0.5)).rows.map((x) => x.yieldPct), [0, 0.5, 1, 1.5, 2.5]);
});

test('validation messages instead of wrong numbers', () => {
  assert.match(validate(bond(0, 4, 10, 2, 5)), /face value/);
  assert.match(validate(bond(1000, 60, 10, 2, 5)), /coupon/);
  assert.match(validate(bond(1000, 4, 10.3, 2, 5)), /whole number of coupon periods/);
  assert.match(validate(bond(1000, 4, 2.5, 1, 5)), /whole years/);
  assert.match(validate(bond(1000, 4, 10, 2, NaN)), /market yield/);
  assert.equal(validate(bond(1000, 4, 2.5, 2, 5)), '');
  assert.ok(Number.isNaN(parseNumber('abc')));
  assert.equal(parseNumber('$1,000'), 1000);
  assert.equal(parseNumber('5%'), 5);
});

test('lesson page and generator both carry the widget', () => {
  const root = join(__dirname, '..');
  const html = readFileSync(join(root, 'learn/lessons/bonds/bond-prices-and-yields-explained.html'), 'utf8');
  for (const id of ['bondBox', 'bondFace', 'bondCoupon', 'bondYears', 'bondFreq', 'bondYield', 'bondBody', 'bondNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /\/assets\/js\/bond-price\.js\?v=/);
  assert.match(html, /href="#bondBox"/);
  const gen = readFileSync(join(root, 'scripts/build-discovery.cjs'), 'utf8');
  assert.match(gen, /lesson-tools\.cjs/);
});

test('positive maturity must contain at least one full coupon period', () => {
  for (const freq of [1, 2, 4, 12]) {
    const invalid = bond(1000, 4, 1e-12, freq, 5);
    assert.match(validate(invalid), /whole/);
    assert.ok(analyse(invalid).error);
    assert.equal(validate(bond(1000, 4, 1 / freq, freq, 5)), '');
  }
});

test('tiny positive yields are discounted accurately and the current row matches the price', () => {
  for (const yieldPct of [0, 0.00000005, 0.0000002, 0.0000011, 0.123456789]) {
    const b = bond(1e9, 5, 100, 1, yieldPct);
    const y = yieldPct / 100;
    // Independent discounted cash-flow sum, rather than the annuity formula.
    let expected = 0;
    for (let k = 1; k <= 100; k++) expected += (5e7 + (k === 100 ? 1e9 : 0)) * Math.exp(-k * Math.log1p(y));
    near(price(b), expected, 0.0001);
    const r = analyse(b);
    const own = r.rows.find(row => row.yours);
    assert.equal(own.yieldPct, yieldPct);
    assert.equal(own.price, r.price);
    assert.equal(own.change, 0);
    assert.equal(own.changePct, 0);
  }
});

test('reject ambiguous grouping and misplaced or mismatched units', () => {
  for (const input of ['0,05%', '1,,000', '1 0', '5%0', '$$100', '1,00', '$5%', '5%%']) {
    assert.ok(Number.isNaN(parseNumber(input)), input);
  }
  assert.equal(parseNumber('$ 1,000.50', 'currency'), 1000.5);
  assert.equal(parseNumber('0.05%', 'percent'), 0.05);
  assert.equal(parseNumber('.5', 'plain'), 0.5);
  for (const [input, unit] of [['5%', 'currency'], ['$5', 'percent'], ['5%', 'plain'], ['$5', 'plain']]) {
    assert.ok(Number.isNaN(parseNumber(input, unit)), input);
  }
  assert.match(analyse(bond(1000, 4, 10, 2, parseNumber('0,05%', 'percent'))).error, /market yield/);
});


test('scheduled coupon and principal cash flows are independent of market yield', () => {
  for (const yieldPct of [0, 5, 12]) {
    const r = analyse(bond(1000, 4, 10, 2, yieldPct));
    assert.equal(r.periods, 20);
    near(r.couponPerPeriod, 20);
    near(r.totalCoupons, 400);
    near(r.totalCashFlows, 1400);
  }
  const quarterly = analyse(bond(2500, 6, 2.5, 4, 8));
  assert.equal(quarterly.periods, 10);
  near(quarterly.couponPerPeriod, 37.5);
  near(quarterly.totalCoupons, 375);
  near(quarterly.totalCashFlows, 2875);
  const zero = analyse(bond(1000, 0, 1, 1, 5));
  near(zero.couponPerPeriod, 0);
  near(zero.totalCoupons, 0);
  near(zero.totalCashFlows, 1000);
});
