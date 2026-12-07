'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {compute, periodReturn} = require('./industry-analytics.cjs');
const closes = (days, weeks) => ({d: Array(days).fill(100), w: Array(weeks).fill(100)});
const member = (sym, c, price = 110) => ({sym, sector: 'Test', industry: 'Test', cap: 100, price, c});

test('monthly and annual returns require their full close windows', () => {
  assert.equal(periodReturn(closes(22, 52), 110, '1M'), null);
  assert.equal(periodReturn(closes(22, 52), 110, '1Y'), null);
  assert.ok(Math.abs(periodReturn(closes(23, 53), 110, '1M') - 10) < 1e-10);
  assert.ok(Math.abs(periodReturn(closes(23, 53), 110, '1Y') - 10) < 1e-10);
  assert.ok(Math.abs(periodReturn(closes(6, 14), 110, '1W') - 10) < 1e-10);
  assert.ok(Math.abs(periodReturn(closes(6, 14), 110, '3M') - 10) < 1e-10);
});

test('short histories cannot distort weighted monthly or annual returns', () => {
  const result = compute([member('FULL', closes(23, 53)), member('SHORT', closes(5, 8), 200)]);
  assert.equal(result.benchmark.r1m, 10);
  assert.equal(result.benchmark.r1y, 10);
  assert.equal(result.groups[0].r1m, 10);
  assert.equal(result.groups[0].r1y, 10);
  assert.equal(result.groups[0].n, 2);
});

test('52-week high breadth excludes members without 52 valid weekly closes', () => {
  const short = member('SHORT', closes(23, 40));
  assert.equal(compute([short]).groups[0].nearHigh, null);
  const incomplete = closes(23, 53);
  incomplete.w[20] = null;
  assert.equal(compute([member('GAP', incomplete)]).groups[0].nearHigh, null);
  const full = member('FULL', closes(23, 52), 90);
  assert.equal(compute([full, short]).groups[0].nearHigh, 0);
  assert.equal(compute([member('AT_HIGH', closes(23, 52))]).groups[0].nearHigh, 100);
});
