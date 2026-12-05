'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/js/terminal/analyst.js'), 'utf8'), {window, document: {head: {append() {}}}});
const T = {
  el: () => ({}), QuantLab: {}, QuantResearch: {ui: {}}, finite: Number.isFinite, store: {get() {}},
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: []
};
window.FynxTerminalPlugins[0](T);
const {customDcf, customDcfDrivers} = T.Analyst;
const base = Object.freeze({rev0: 1000, netDebt: 0, shares: 10});
const initial = Object.freeze({g0: '0', margin: '20', wacc: '10', tg: '0'});
const compute = (values = initial) => customDcf(base, values).result;
const impacts = (values = initial) => Object.fromEntries(customDcfDrivers(base, values, compute(values)).map(d => [d.key, d]));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} vs ${expected}`);

test('assumption impacts are signed dollars per share from the current custom inputs', () => {
  const changes = impacts();
  near(compute().perShare, 200);
  near(changes.margin.down.delta, -10);
  near(changes.margin.up.delta, 10);
  near(changes.wacc.down.delta, 20 / 0.09 - 200);
  near(changes.wacc.up.delta, 20 / 0.11 - 200);
  assert.equal(changes.g0.up.assumption, 1);
  assert.equal(changes.tg.down.assumption, -1);
  assert.ok(changes.g0.up.delta > 0 && changes.g0.down.delta < 0);
  assert.ok(changes.tg.up.delta > 0 && changes.tg.down.delta < 0);
  assert.equal(impacts({...initial, wacc: '12.34567891'}).wacc.down.assumption, 11.34567891);
});

test('out-of-bounds shocks and invalid WACC/growth pairs are labeled, not silently clamped', () => {
  const changes = impacts({...initial, margin: '-100', tg: '9.5'});
  assert.equal(changes.margin.down.assumption, -101);
  assert.match(changes.margin.down.error, /between -100 and 100/);
  assert.equal(changes.wacc.down.delta, undefined);
  assert.match(changes.wacc.down.error, /0.1 percentage point above/);
  assert.match(changes.tg.up.error, /0.1 percentage point above/);
  assert.ok(Number.isFinite(changes.wacc.up.delta));
  assert.ok(Number.isFinite(changes.tg.down.delta));
});

test('zero effects stay numeric and negative modeled values retain the correct direction', () => {
  const zero = impacts({...initial, margin: '0'});
  near(zero.g0.up.delta, 0);
  near(zero.wacc.down.delta, 0);
  const negative = impacts({...initial, margin: '-20'});
  near(compute({...initial, margin: '-20'}).perShare, -200);
  assert.ok(negative.wacc.up.delta > 0);
  assert.ok(negative.tg.up.delta < 0);
});

test('recalculating from another valid scenario does not mutate earlier assumptions', () => {
  const updated = {...initial, g0: '6', wacc: '12', tg: '2'};
  const changes = impacts(updated);
  const current = compute(updated).perShare;
  for (const [key, d] of Object.entries(changes)) {
    for (const [suffix, sign] of [['down', -1], ['up', 1]]) {
      const input = String(Number(updated[key]) + sign);
      near(d[suffix].delta, compute({...updated, [key]: input}).perShare - current);
    }
  }
  assert.deepEqual(updated, {g0: '6', margin: '20', wacc: '12', tg: '2'});
});
