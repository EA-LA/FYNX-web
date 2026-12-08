'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const T = {
  store: {get: () => null}, finite: Number.isFinite, el: () => ({}),
  TABBED: new Set(), PAGE_NAMES: [], PANELS: {}, PANEL_DESC: {}, EXTRA_GROUPS: [], RENDER: {}, LINK_LABEL: {},
};
const window = {FynxTerminalPlugins: []};
for (const name of ['quantlab', 'quantlab-research']) {
  const file = new URL(`../assets/js/terminal/${name}.js`, require('node:url').pathToFileURL(__filename));
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {window, document: {head: {append() {}}}}, {filename: name});
  window.FynxTerminalPlugins.pop()(T, {add() {}});
}
const ranges = (analysis, day) => T.QuantResearch.weekdayHourMoveRanges(analysis, day);
const sample = (dow, hour, returns) => returns.map((r, i) => ({dow, tod: hour * 60 + i, r}));
const cell = n => ({v: 1, n});
const grid = (R, vol) => ({R, vol, hours: [9, 10, 11], days: [1, 2], avgA: .01});
const plain = m => Array.from(m, ([hour, r]) => [hour, r.low, r.high]);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} vs ${expected}`);

test('hourly move range depends on magnitude, not direction or other weekday samples', () => {
  const R = [...sample(1, 9, [.07, -.02, 0, .01, -.03, .04, -.05, .06]),
    ...sample(1, 10, Array(8).fill(0)), ...sample(2, 9, Array(8).fill(.08))];
  const a = grid(R, [[cell(8), cell(8), null], [cell(8), null, null]]);
  const m = ranges(a, 1);
  near(m.get(9).low, .0175);
  near(m.get(9).high, .0525);
  assert.deepEqual(plain(m).slice(1), [[10, 0, 0]]);
  assert.deepEqual(plain(ranges(a, 2)), [[9, .08, .08]]);
  assert.equal(R[0].r, .07, 'leaves underlying observations intact');
});
test('omits sparse hours and refuses mismatched or unusable samples', () => {
  const R = [...sample(1, 9, Array(7).fill(.02)), ...sample(1, 10, [0, 1, 2, 3, 4, 5, 6, NaN]),
    ...sample(1, 11, Array(9).fill(.01)), {dow: 1, tod: NaN, r: .01}];
  const a = grid(R, [[cell(7), cell(8), cell(8)], []]);
  assert.equal(ranges(a, 1).size, 0);
  assert.equal(ranges(a, 0).size, 0);
  assert.equal(ranges({...a, R: null}, 1).size, 0);
});
