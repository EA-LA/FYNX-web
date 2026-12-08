// [site-qa] run 100: Fibonacci "Entry plan" — where the entry sits, reference stop, targets in R.
// Reference values computed independently in Python (see AUTOPILOT.md run 100).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { plan } = require('../assets/js/fibonacci-calculator.js');
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

// Uptrend with your own stop: 55% pullback between 50% and 61.8%.
const up = plan({ high: 1.12, low: 1.10, entry: 1.109, stop: 1.106 });
near(up.depth, 0.55); assert.equal(up.zone.kind, 'between');
assert.equal(up.zone.shallow.ratio, 0.5); assert.equal(up.zone.deep.ratio, 0.618);
assert.equal(up.stop.source, 'custom'); near(up.stop.risk, 0.003);
near(up.targets[0].price, 1.12); near(up.targets[0].r, 3.6666666667, 1e-6);
near(up.targets[1].r, 5.48, 1e-6); near(up.targets[2].r, 7.7866666667, 1e-6);

// Downtrend, stop defaults to the swing start (the high).
const down = plan({ high: 1.12, low: 1.10, direction: 'down', entry: 1.111 });
assert.equal(down.stop.source, 'swing'); near(down.stop.price, 1.12);
near(down.depth, 0.55); near(down.targets[0].price, 1.10);
near(down.targets[0].r, 1.2222222222, 1e-6); near(down.targets[1].r, 1.8266666667, 1e-6); near(down.targets[2].r, 2.5955555556, 1e-6);

// JPY-style 3-decimal prices; entry exactly on 50% counts as "at" despite floating-point rounding.
const jpy = plan({ high: 151.2, low: 148.6, entry: 149.9 });
assert.equal(jpy.zone.kind, 'at'); assert.equal(jpy.zone.level.ratio, 0.5);
near(jpy.targets[0].r, 1, 1e-9); near(jpy.targets[1].r, 1.544, 1e-9);

// Outside the swing.
assert.equal(plan({ high: 120, low: 100, entry: 125 }).zone.kind, 'beyondEnd');
const past = plan({ high: 120, low: 100, entry: 125 });
assert.ok(past.targets[0].reward < 0, 'swing high already passed');
assert.equal(plan({ high: 120, low: 100, entry: 95, stop: 90 }).zone.kind, 'beyondStart');
assert.equal(plan({ high: 120, low: 100, entry: 120 }).zone.level.ratio, 0);

// Wrong-side stops and a default stop with no room are refused with plain messages.
assert.throws(() => plan({ high: 120, low: 100, entry: 110, stop: 111 }), /below the entry/);
assert.throws(() => plan({ high: 120, low: 100, direction: 'down', entry: 110, stop: 109 }), /above the entry/);
assert.throws(() => plan({ high: 120, low: 100, entry: 95 }), /no room for a stop/);
assert.throws(() => plan({ high: 120, low: 100, entry: 110, stop: -1 }), /positive stop/);

// Page wiring: optional stop field in the scenario link, 3-decimal precision, plan box present.
const html = fs.readFileSync(path.join(__dirname, '../tools/fibonacci.html'), 'utf8');
assert.match(html, /data-scenario-fields="[^"]*stopPrice[^"]*"/);
assert.match(html, /data-scenario-optional="[^"]*stopPrice[^"]*"/);
assert.match(html, /<option value="3">3 Decimals/);
assert.match(html, /id="fibPlan"[^>]*hidden/);
assert.doesNotMatch(html, /<table style="min-width:480px">/, 'levels table must fit iPhone without a sideways swipe');
console.log('Fibonacci entry plan: zone, stop, R targets, edge cases and page wiring passed.');

// [site-qa] run 101: levels-table marks for the entry (retracement rows only; 0%/100% are not rows).
const { entryMarks } = require('../assets/js/fibonacci-calculator.js');
const marksOf = p => [...entryMarks(p.zone).entries()];
assert.deepEqual(marksOf(plan({ high: 1.12, low: 1.10, entry: 1.109, stop: 1.106 })), [[0.5, 'Entry zone'], [0.618, 'Entry zone']]);
assert.deepEqual(marksOf(plan({ high: 151.2, low: 148.6, entry: 149.9 })), [[0.5, 'Your entry']]);
// Shallow pullback between 0% (swing high) and 23.6%: only the 23.6% row is in the table.
assert.deepEqual(marksOf(plan({ high: 120, low: 100, entry: 119 })), [[0.236, 'Entry zone']]);
// Deep pullback between 78.6% and 100%: only 78.6%.
assert.deepEqual(marksOf(plan({ high: 120, low: 100, direction: 'down', entry: 118 })), [[0.786, 'Entry zone']]);
// At the swing end, or outside the swing: nothing marked.
assert.deepEqual(marksOf(plan({ high: 120, low: 100, entry: 120 })), []);
assert.deepEqual(marksOf(plan({ high: 120, low: 100, entry: 125 })), []);
assert.equal(entryMarks(null).size, 0);
console.log('fibonacci entry marks: ok');

    
// A blank optional field is not the same as a browser number field with badInput.
// Exercise the production controller using a small DOM double that models the
// native number-input state (value="", valueAsNumber=NaN, validity.badInput=true).
{
  for (const entry of [undefined, null, NaN, 0, -1]) {
    assert.throws(() => plan({ high: 120, low: 100, direction: 'down', entry }), /positive entry price/);
  }
  const nodes = new Map();
  function node() {
    return {
      value: '', valueAsNumber: NaN, validity: { badInput: false }, hidden: false,
      removeAttribute(k) { delete this[k]; },
      textContent: '', children: [], listeners: {},
      addEventListener(event, cb) { this.listeners[event] = cb; },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; }
    };
  }
  const get = id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
  function set(id, value, badInput = false) {
    Object.assign(get(id), { value, valueAsNumber: value === '' ? NaN : Number(value), validity: { badInput } });
  }
  set('swingHigh', '120'); set('swingLow', '100');
  set('trendDirection', 'up'); set('pricePrecision', '4'); set('entryPrice', '110');
  const document = { getElementById: id => id === 'customPullback' || id === 'customPullbackResult' ? null : get(id), createElement: node };
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/fibonacci-calculator.js'), 'utf8');
  require('node:vm').runInNewContext(source, { document });
  const change = (id, value, badInput = false) => { set(id, value, badInput); get(id).listeners.input(); };
  assert.equal(get('fibPlanTable').hidden, false, 'blank stop uses swing start');
  change('stopPrice', '', true);
  assert.equal(get('fibPlanTable').hidden, true, 'invalid stop must not silently use swing start');
  assert.match(get('fibPlanError').textContent, /positive stop price/);
  change('stopPrice', '105');
  assert.equal(get('fibPlanTable').hidden, false, 'valid stop recovers');
  assert.equal(get('fibPlanError').hidden, true);
  change('entryPrice', '', true);
  assert.equal(get('fibError').hidden, false, 'invalid entry must not be treated as omitted');
  assert.equal(get('fibPlan').hidden, true);
  assert.equal(get('fibLevels').children.length, 0);
  change('entryPrice', '');
  assert.equal(get('fibError').hidden, true, 'genuinely blank entry is allowed');
  assert.equal(get('fibPlan').hidden, true);
  assert.equal(get('fibLevels').children.length, 8);
  change('entryPrice', '110');
  assert.equal(get('fibPlan').hidden, false);
  assert.equal(get('fibPlanTable').hidden, false);
}
console.log('Fibonacci optional number input and entry plan validation: ok');


// Custom pullback is a preview until the user explicitly applies the displayed price.
{
  const nodes = new Map();
  function node() {
    return {
      value: '', get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
      validity: { badInput: false }, disabled: false, hidden: false, textContent: '', children: [], listeners: {}, attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; delete this[k]; },
      addEventListener(event, cb) { this.listeners[event] = cb; },
      append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; }
    };
  }
  const get = id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
  const set = (id, value) => { get(id).value = value; };
  for (const [id, value] of Object.entries({ swingHigh: '120', swingLow: '100', trendDirection: 'up', pricePrecision: '2', entryPrice: '110', stopPrice: '101' })) set(id, value);
  const document = { getElementById: get, createElement: node };
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/fibonacci-calculator.js'), 'utf8');
  require('node:vm').runInNewContext(source, { document });
  const button = get('useCustomEntry');
  const change = (id, value, event = 'input') => { set(id, value); get(id).listeners[event](); };
  const click = () => button.listeners.click();
  assert.equal(button.disabled, true);
  change('customPullback', '70.5');
  assert.equal(button.disabled, false);
  assert.equal(get('entryPrice').value, '110', 'preview must not replace an existing entry');
  click();
  assert.equal(get('entryPrice').value, '105.90');
  assert.equal(get('stopPrice').value, '101');
  assert.equal(get('fibPlanTable').hidden, false);
  assert.match(get('customPullbackResult').textContent, /Entry price updated/);
  change('trendDirection', 'down', 'change');
  assert.equal(get('entryPrice').value, '105.90', 'direction change must not reapply entry');
  change('stopPrice', '119');
  click();
  assert.equal(get('entryPrice').value, '114.10');
  assert.equal(get('stopPrice').value, '119');
  assert.equal(get('fibPlanTable').hidden, false);
  change('pricePrecision', '3', 'change');
  click();
  assert.equal(get('entryPrice').value, '114.100');
  for (const value of ['', '101', '-1', '70.1234']) {
    change('customPullback', value);
    assert.equal(button.disabled, true);
    click(); // even a synthetic click must not apply invalid or empty input
    assert.equal(get('entryPrice').value, '114.100');
  }
  get('customPullback').validity.badInput = true;
  change('customPullback', '');
  assert.equal(button.disabled, true);
  get('customPullback').validity.badInput = false;
  change('customPullback', '50');
  change('swingHigh', '90');
  assert.equal(button.disabled, true);
  change('swingLow', '0.0001');
  change('swingHigh', '0.0002');
  change('pricePrecision', '2', 'change');
  assert.equal(button.disabled, true, 'do not apply a displayed zero');
  assert.match(get('customPullbackResult').textContent, /Increase price precision/);
  change('pricePrecision', '5', 'change');
  assert.equal(button.disabled, false);
  click();
  assert.equal(get('entryPrice').value, '0.00015');
  get('resetBtn').listeners.click();
  assert.equal(button.disabled, true);
  assert.equal(get('customPullback').value, '');
  assert.equal(get('entryPrice').value, '1.1124');
  change('pricePrecision', '2', 'change');
  change('swingHigh', '1.104'); change('swingLow', '1.100');
  change('entryPrice', '1.102');
  assert.match(get('fibPlanZone').textContent, /50%/);
  change('entryPrice', '1.103');
  assert.match(get('fibPlanZone').textContent, /25% pullback.*between 23[.]6%.*38[.]2%.*Increase Price Precision/);
  change('pricePrecision', '4', 'change');
  assert.match(get('fibPlanZone').textContent, /25% pullback.*between 23[.]6%.*38[.]2%/);
  assert.doesNotMatch(get('fibPlanZone').textContent, /Increase Price Precision/);
  change('pricePrecision', '2', 'change');
  change('entryPrice', '1.1041');
  assert.match(get('fibPlanZone').textContent, /above the swing high/);
  assert.match(html, /<button\b[^>]*id="useCustomEntry"[^>]*type="button"[^>]*disabled>/);
  assert.match(html, /#useCustomEntry:focus-visible/);
}
console.log('Fibonacci custom pullback to entry: preview, explicit application, precision, validation and reset passed.');


// Export uses the current displayed levels, never the account or entry/stop data.
{
  const nodes = new Map();
  const node = () => ({
    value: '', get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
    validity: { badInput: false }, hidden: false, textContent: '', children: [], listeners: {},
    addEventListener(event, cb) { this.listeners[event] = cb; },
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
    removeAttribute(k) { delete this[k]; }, setAttribute(k, v) { this[k] = v; }
  });
  const get = id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
  for (const [id, value] of Object.entries({ swingHigh: '120', swingLow: '100', trendDirection: 'up', pricePrecision: '2', entryPrice: '110', stopPrice: '101' })) get(id).value = value;
  const document = { getElementById: get, createElement: node };
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/fibonacci-calculator.js'), 'utf8');
  require('node:vm').runInNewContext(source, { document });
  const link = get('fibLevelsExport');
  const csv = () => decodeURIComponent(link.href.split(',')[1]).trim().split('\r\n');
  const change = (id, value, event = 'input') => { get(id).value = value; get(id).listeners[event](); };
  assert.match(html, /<a\b[^>]*id="fibLevelsExport"[^>]*download="fynx-fibonacci-levels.csv"[^>]*hidden>/);
  assert.match(html, /#fibLevelsExport\[hidden\]\{display:none\}/);
  assert.equal(link.hidden, false);
  assert.equal(csv()[0], 'Type,Ratio (%),Price');
  assert.equal(csv().length, 9);
  assert.equal(csv()[1], 'Retracement,23.6,115.28');
  assert.equal(csv()[8], 'Extension,200,140.00');
  const initial = link.href;
  change('stopPrice', '102');
  assert.equal(link.href, initial, 'stop is not exported');
  change('entryPrice', '111');
  assert.equal(link.href, initial, 'entry is not exported');
  change('trendDirection', 'down', 'change');
  assert.equal(csv()[1], 'Retracement,23.6,104.72');
  assert.equal(csv()[8], 'Extension,200,80.00');
  change('pricePrecision', '3', 'change');
  assert.equal(csv()[8], 'Extension,200,80.000');
  change('swingHigh', '90');
  assert.equal(link.hidden, true);
  assert.equal(link.href, undefined, 'invalid input must remove stale download');
  change('swingHigh', '130');
  assert.equal(link.hidden, false);
  assert.equal(csv()[8], 'Extension,200,70.000');
  get('resetBtn').listeners.click();
  assert.equal(csv()[8], 'Extension,200,1.1400');
}
console.log('Fibonacci CSV: displayed prices, precision, privacy, invalidation and reset passed.');

// A tight swing can display as a single price at coarse precision, but the entry is still distinct.
{
  const swing = { high: 1.104, low: 1.100 };
  const midpoint = plan({ ...swing, entry: 1.102 });
  assert.equal(midpoint.zone.level.ratio, 0.5);
  assert.deepEqual(marksOf(midpoint), [[0.5, 'Your entry']]);
  const shallow = plan({ ...swing, entry: 1.103 });
  assert.deepEqual(marksOf(shallow), [[0.236, 'Entry zone'], [0.382, 'Entry zone']]);
  assert.equal(plan({ ...swing, entry: 1.1041 }).zone.kind, 'beyondEnd');
  assert.equal(plan({ ...swing, entry: 1.0999, stop: 1.09 }).zone.kind, 'beyondStart');
  const downTight = plan({ ...swing, direction: 'down', entry: 1.101 });
  assert.deepEqual(marksOf(downTight), [[0.236, 'Entry zone'], [0.382, 'Entry zone']]);
  assert.equal(plan({ ...swing, direction: 'down', entry: 1.1 }).zone.level.ratio, 0);
}
console.log('Fibonacci precise entry zones for tight swings and nearby outside prices: ok');
