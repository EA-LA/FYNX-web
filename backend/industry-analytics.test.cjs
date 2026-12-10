'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {compute, membersFrom, periodReturn} = require('./industry-analytics.cjs');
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

test('10-week breadth requires the latest ten positive weekly closes', () => {
  for (const invalid of [null, 0, -100, NaN, Infinity, '100']) {
    const c = closes(23, 15);
    c.w[14] = invalid;
    assert.equal(compute([member('INVALID', c)]).groups[0].aboveMa, null);
  }
  assert.equal(compute([member('SHORT', closes(23, 9))]).groups[0].aboveMa, null);
  const olderGap = closes(23, 15);
  olderGap.w[0] = null;
  assert.equal(compute([member('VALID', olderGap)]).groups[0].aboveMa, 100);
  assert.equal(compute([member('BELOW', closes(23, 10), 90)]).groups[0].aboveMa, 0);
});

test('invalid latest weekly closes do not distort group breadth or strength ranking', () => {
  const broken = closes(23, 53);
  broken.w[52] = null;
  const a = member('VALID', closes(23, 53), 90);
  const b = member('GAP', broken, 150);
  assert.equal(compute([a, b]).groups[0].aboveMa, 0);
  const c = member('OTHER', closes(23, 53), 120);
  c.industry = 'Other';
  const result = compute([b, c]);
  assert.equal(result.groups.find(g => g.name === 'Test').score, null);
});

test('invalid scanner capitalizations fall back to positive index metadata', () => {
  const eq = {indices: {sp500: ['A', 'B']}, info: {A: {cap: 300}, B: {cap: 100}},
    closes: {A: {...closes(23, 53), p: 120}, B: {...closes(23, 53), p: 100}}};
  for (const bad of [0, -50, null, NaN, Infinity, '300']) {
    const scan = {stocks: {fields: ['symbol', 'marketCap', 'price'], rows: [['A', bad, 120], ['B', 100, 100]]}};
    const members = membersFrom(eq, scan);
    assert.equal(members[0].cap, 300);
    const result = compute(members);
    assert.equal(result.benchmark.r1m, 15);
    assert.equal(result.groups[0].cap, 400);
  }
  const scan = {stocks: {fields: ['symbol', 'marketCap', 'price'], rows: [['A', 100, 120], ['B', 100, 100]]}};
  assert.equal(compute(membersFrom(eq, scan)).benchmark.r1m, 10);
});

test('nonpositive capitalization never reduces a group total or supplies a weight', () => {
  const eq = {indices: {sp500: ['BAD']}, info: {BAD: {cap: -500}}, closes: {BAD: {...closes(23, 53), p: 120}}};
  assert.equal(membersFrom(eq, null)[0].cap, null);
  const bad = {...member('BAD', closes(23, 53), 200), cap: -500};
  const good = member('GOOD', closes(23, 53));
  const result = compute([bad, good]);
  assert.equal(result.groups[0].cap, 100);
  assert.equal(result.benchmark.r1m, 10);
  assert.equal(compute([bad]).benchmark.r1m, null);
});

test('strength scores give identical groups a neutral average percentile rather than zero', () => {
  const groups = ['A', 'B', 'C'].map(name => ({...member(name, closes(23, 53)), industry: name, sector: name}));
  for (const group of ['industry', 'sector']) {
    const result = compute(groups, {group});
    assert.equal(result.groups.length, 3);
    for (const row of result.groups) assert.equal(row.score, 50);
  }
});

test('tied leaders share their occupied ranks without changing distinct or unavailable ranks', () => {
  const make = (name, price, c = closes(23, 53)) => ({...member(name, c, price), industry: name});
  const groups = [make('A', 110), make('B', 110), make('C', 90), make('GAP', 120, closes(5, 8))];
  const check = rows => {
    const result = compute(rows);
    const score = name => result.groups.find(g => g.name === name).score;
    assert.equal(score('A'), 75);
    assert.equal(score('B'), 75);
    assert.equal(score('C'), 0);
    assert.equal(score('GAP'), null);
  };
  check(groups);
  check([...groups].reverse());
  const distinct = compute([make('HIGH', 110), make('LOW', 90)]);
  assert.equal(distinct.groups.find(g => g.name === 'HIGH').score, 100);
  assert.equal(distinct.groups.find(g => g.name === 'LOW').score, 0);
  assert.equal(compute([make('ONLY', 110)]).groups[0].score, null);
});
