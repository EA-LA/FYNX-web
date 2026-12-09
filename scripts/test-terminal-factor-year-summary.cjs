'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/js/terminal/factorloop.js'), 'utf8'), {window});
const T = {
  QuantLab: {}, QuantResearch: {ui: {}}, finite: Number.isFinite, store: {get() {}},
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: []
};
window.FynxTerminalPlugins[0](T);
const {validationByYear, validationWindowMatches} = T.FactorLoop;

test('group by the last trading date, sort newest first and average each signed IC equally', () => {
  const rows = Object.freeze([
    {from: '2025-12-22', through: '2026-01-21', ic: -0.4, n: 25},
    {from: '2024-12-02', through: '2024-12-31', ic: 0.125, n: 30},
    {from: '2026-05-12', through: '2026-06-10', ic: 0.2, n: 50},
    {from: '2025-01-01', through: '2025-02-01', ic: 0, n: 43}
  ].map(Object.freeze));
  const s = validationByYear(rows);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), [
    {year: '2026', count: 2, positive: 1, zero: 0, negative: 1, meanIc: -0.1},
    {year: '2025', count: 1, positive: 0, zero: 1, negative: 0, meanIc: 0},
    {year: '2024', count: 1, positive: 1, zero: 0, negative: 0, meanIc: 0.125}
  ]);
  assert.equal(rows[0].from, '2025-12-22');
});

test('do not invent years or correlation metrics for unusable rows', () => {
  const s = validationByYear([
    {through: '2026-02-30', ic: 0.2}, {through: '2026-01-02', ic: NaN},
    {through: '2026-01-03', ic: 1.1}, {through: '2026-12-01', ic: '0'},
    {through: '2026', ic: 0}, {ic: -1}, {through: '2024-02-29', ic: -0}
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), [{year: '2024', count: 1, positive: 0, zero: 1, negative: 0, meanIc: 0}]);
  assert.equal(validationByYear([]).length, 0);
});

test('window filter uses valid, full-precision IC, and keeps unavailable rows only in All', () => {
  const input = [-1, -0.000001, -0, 0, 0.000001, 1, 1.1, -1.1, NaN, Infinity, null, '0'];
  const indices = sign => input.flatMap((ic, i) => validationWindowMatches({ic}, sign) ? [i] : []);
  assert.deepEqual(indices('all'), input.map((_, i) => i));
  assert.deepEqual(indices('negative'), [0, 1]);
  assert.deepEqual(indices('zero'), [2, 3]);
  assert.deepEqual(indices('positive'), [4, 5]);
  assert.equal(validationWindowMatches(null, 'zero'), false);
  assert.equal(validationWindowMatches({ic: 0}, 'unknown'), false);
});

test('compare signs on paired held-out observations, retaining genuine zero and excluding unavailable data', () => {
  const {validationDirectionCounts} = T.FactorLoop;
  const record = (ic, spread) => Object.freeze({ic, spread});
  const rows = Object.freeze([
    record(0.4, 0.01), record(0.000001, -0.001), record(0.4, -0),
    record(0, 0.001), record(-0, 0), record(-1, 0.00000001), record(-0.2, -0.01),
    record(null, 0), record(1.01, 0.02), record(-0.5, NaN), record('0', 0),
    record(0.1, Infinity), null, record(0.2, '0')
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(validationDirectionCounts(rows))), {
    counts:[[1,1,1],[1,1,0],[1,0,1]], unavailable:7
  });
  assert.deepEqual(JSON.parse(JSON.stringify(validationDirectionCounts([]))), {
    counts:[[0,0,0],[0,0,0],[0,0,0]], unavailable:0
  });
});

test('spread filters combine with rank IC without treating unavailable or tiny values as zero', () => {
  assert.equal(validationWindowMatches({ic: 0.2, spread: -0.000001}, 'positive', 'negative'), true);
  assert.equal(validationWindowMatches({ic: -0.2, spread: -0.000001}, 'positive', 'negative'), false);
  assert.equal(validationWindowMatches({ic: 0.2, spread: -0.000001}, 'positive', 'zero'), false);
  assert.equal(validationWindowMatches({ic: 0.2, spread: -0}, 'positive', 'zero'), true);
  assert.equal(validationWindowMatches({ic: -0.2, spread: 0.000001}, 'negative', 'positive'), true);
  assert.equal(validationWindowMatches({ic: NaN, spread: 0.02}, 'all', 'positive'), true);
  for (const spread of [NaN, null, '0', Infinity]) {
    assert.equal(validationWindowMatches({ic: 0.2, spread}, 'positive', 'zero'), false);
    assert.equal(validationWindowMatches({ic: 0.2, spread}, 'positive', 'all'), true);
  }
  assert.equal(validationWindowMatches({ic: 0.2, spread: 0}, 'all', 'unknown'), false);
});
