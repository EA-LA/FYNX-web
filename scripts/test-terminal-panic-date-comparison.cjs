const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
global.window = {FynxTerminalPlugins: []};
const node = () => ({style: {}, append() {}});
global.document = {head: node()};
const T = {el: node, finite: Number.isFinite, store: {get: () => null},
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, TABBED: new Set(), EXTRA_GROUPS: []};
eval(fs.readFileSync(path.join(__dirname, '../assets/js/terminal/quantlab.js'), 'utf8'));
window.FynxTerminalPlugins[0](T, null);
const compare = T.QuantLab.panicDateComparison;
const fixture = {avg: [.25, .75, .85], share: [.5, .75, .9], dd: [-.125, 0, NaN]};

test('selected-minus-baseline uses correlation units and percentage points', () => {
  const rows = compare(fixture, 0, 1);
  assert.deepEqual(rows.map(r => [r.label,r.baseline,r.selected,r.delta]), [
    ['Average correlation',.25,.75,.5], ['Top factor share',.5,.75,25], ['SPY drawdown',-.125,0,12.5]
  ]);
  assert.deepEqual(compare(fixture, 1, 0).map(r => r.delta), [-.5, -25, -12.5]);
});

test('missing context leaves a missing delta without hiding other metrics', () => {
  const rows = compare(fixture, 0, 2);
  assert.equal(rows[0].delta, .6);
  assert.equal(rows[2].baseline, -.125);
  assert.ok(Number.isNaN(rows[2].selected) && Number.isNaN(rows[2].delta));
});

test('a real same-day zero is measured, including a zero-percent SPY drawdown', () => {
  const rows = compare(fixture, 1, 1);
  assert.deepEqual(rows.map(r => r.delta), [0,0,0]);
  assert.equal(rows[2].selected, 0);
});
