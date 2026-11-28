const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
global.window = {FynxTerminalPlugins: []};
global.document = {head: {append() {}}};
const T = {el: () => ({style: {}, append() {}}), store: {get: () => null}, finite: Number.isFinite,
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: [], TABBED: new Set()};
for (const file of ['quantlab.js', 'quantlab-research.js']) eval(fs.readFileSync(path.join(__dirname, '../assets/js/terminal', file), 'utf8'));
for (const plugin of window.FynxTerminalPlugins) plugin(T, null);
const summarize = T.QuantResearch.rmomPauseSummary;
const pause = (day, volScaled, extra = {}) => ({formed: '2025-01-31', through: '2025-02-' + day,
  volScaled, bear: true, hiVol: true, wr: 0, ...extra});

test('only active pause-rule periods contribute; measured zero is not missing', () => {
  const records = [pause('10', -.05), pause('15', .03), pause('20', 0), pause('22', NaN),
    pause('21', -.9, {bear: false}), pause('23', -.8, {hiVol: false}), pause('24', .2, {wr: 1})];
  assert.deepEqual(summarize(records), {losses: 1, gains: 1, flat: 1, unavailable: 1, recent: [records[2], records[1], records[0]]});
});

test('recent view is bounded and newest first without affecting totals or input order', () => {
  const records = Array.from({length: 8}, (_, i) => pause('1' + i, -.01));
  const copy = records.slice();
  assert.deepEqual(summarize(records), {losses: 8, gains: 0, flat: 0, unavailable: 0, recent: copy.slice(-5).reverse()});
  assert.deepEqual(records, copy);
});

test('empty and unmeasured histories do not invent flat or winning periods', () => {
  assert.deepEqual(summarize([]), {losses: 0, gains: 0, flat: 0, unavailable: 0, recent: []});
  assert.deepEqual(summarize([pause('10', NaN)]), {losses: 0, gains: 0, flat: 0, unavailable: 1, recent: []});
});
