// Rate-gap carry estimate on tools/interest-rates.html (site-qa run 116).
// Expected values worked by hand: units x (base - quote) / 100 / 365.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { carry, parseLots } = require('../assets/js/rate-carry.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('long earns the positive gap per day, week, 30 days and year', () => {
  const r = carry({ lots: 1, direction: 'long', baseRate: 4, quoteRate: 2 });
  near(r.perDay, 100000 * 0.02 / 365); // 5.4794...
  assert.deepEqual(r.periods.map(p => p.days), [1, 7, 30, 365]);
  near(r.periods[3].amount, 2000);
  near(r.periods[2].amount, 164.38356164383563);
  assert.equal(r.earns, true);
});

test('short pays the same gap; negative gap flips', () => {
  const s = carry({ lots: 2.5, direction: 'short', baseRate: 4, quoteRate: 0.5 });
  near(s.perDay, -250000 * 0.035 / 365); // -23.97
  near(s.periods[3].amount, -8750);
  assert.equal(s.earns, false);
  const l = carry({ lots: 1, direction: 'long', baseRate: 0, quoteRate: 3.75 });
  near(l.periods[3].amount, -3750);
  const z = carry({ lots: 1, direction: 'long', baseRate: 2, quoteRate: 2 });
  assert.equal(z.zero, true);
});

test('rejects bad sizes and missing rates', () => {
  assert.ok(carry({ lots: 0, direction: 'long', baseRate: 1, quoteRate: 0 }).error);
  assert.ok(carry({ lots: 0.001, direction: 'long', baseRate: 1, quoteRate: 0 }).error);
  assert.ok(carry({ lots: 20000, direction: 'long', baseRate: 1, quoteRate: 0 }).error);
  assert.ok(carry({ lots: 1, direction: 'long', baseRate: undefined, quoteRate: 0 }).error);
  assert.equal(parseLots('1,000'), 1000);
  assert.equal(parseLots('0.5 lots'), 0.5);
  assert.ok(Number.isNaN(parseLots('abc')));
  assert.ok(Number.isNaN(parseLots('-1')));
});

test('page wiring: widget markup, script order and event hook', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'tools/interest-rates.html'), 'utf8');
  for (const id of ['rateCarry', 'carryLots', 'carryDirection', 'carryStatus', 'carryResult']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.indexOf('rate-carry.js') < html.indexOf('macro-data.js?'), 'rate-carry loads before macro-data');
  assert.ok(/Not a quote from any broker/.test(html));
  const src = fs.readFileSync(path.join(root, 'assets/js/macro-data.js'), 'utf8');
  assert.ok(src.includes("'fynx:rate-difference'"));
});

test('lot parser rejects ambiguous or malformed comma grouping', () => {
  for (const input of ["1,5","0,5","1,,000","10,00","12,34.5",",5","1,","1.2,3","0,500","01,000","1,000,00","1 000","1e3","-1","abc","",null]) {
    assert.ok(Number.isNaN(parseLots(input)), String(input));
  }
  for (const [input, expected] of [["1",1],["0.5 lots",0.5],[".5",0.5],["1,000",1000],["1,234.56",1234.56],["10,000",10000],[" 2.5 LOTS ",2.5],["1,234,567",1234567],["0001",1]]) {
    assert.equal(parseLots(input), expected, input);
  }
  assert.ok(carry({ lots: parseLots('1,5'), direction: 'long', baseRate: 4, quoteRate: 2 }).error);
  assert.ok(carry({ lots: parseLots('1,234,567'), direction: 'long', baseRate: 4, quoteRate: 2 }).error);
});

/* Execute the real public macro and carry scripts with deterministic synthetic
 * response fixtures; no live observations or network access in these tests. */
function macroFixture(payloads, source) {
  const nodes = new Map(), listeners = new Map(), events = [];
  function node() {
    const attrs = new Map(), handlers = new Map();
    return {
      textContent: '', value: '', children: [],
      append(...children) { this.children.push(...children); if (!this.value && children[0]?.value) this.value = children[0].value; },
      replaceChildren(...children) { this.children = children; },
      set selectedIndex(i) { this.value = this.children[i].value; },
      setAttribute(k, v) { attrs.set(k, v); },
      getAttribute(k) { return attrs.get(k); },
      removeAttribute(k) { attrs.delete(k); },
      classList: { toggle() {}, add() {}, remove() {} },
      addEventListener(k, fn) { handlers.set(k, fn); },
      trigger(k) { return handlers.get(k)(); }
    };
  }
  const document = {
    readyState: 'complete', body: { dataset: { macroKind: 'rates' } },
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); },
    createElement: node, createTextNode: text => text,
    addEventListener(k, fn) { listeners.set(k, fn); },
    dispatchEvent(e) { events.push(e.detail); listeners.get(e.type)?.(e); }
  };
  document.getElementById('carryLots').value = '1';
  document.getElementById('carryDirection').value = 'long';
  const context = {
    document, window: {}, AbortSignal: { timeout() {} },
    CustomEvent: function(type, options) { this.type = type; this.detail = options.detail; },
    fetch: async () => {
      const payload = payloads.shift();
      if (payload instanceof Error) throw payload;
      return { ok: true, json: async () => payload };
    }
  };
  const vm = require('node:vm');
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets/js/rate-carry.js'), 'utf8'), context);
  vm.runInNewContext(source, context);
  return { get: id => document.getElementById(id), events, refresh: () => document.getElementById('refreshData').trigger('click') };
}
const macroSource = () => fs.readFileSync(path.join(__dirname, '..', 'assets/js/macro-data.js'), 'utf8');
const ratePayload = (base, quote, cacheStatus = 'fresh') => ({
  rows: [{ area: 'US', value: base, observationDate: '2026-01-01' }, { area: 'XM', value: quote, observationDate: '2026-01-01' }],
  fetchedAt: '2026-01-02T00:00:00Z', cacheStatus
});
const settleMacro = () => new Promise(resolve => setImmediate(resolve));

test('public comparison and carry reject unavailable numerical observations without coercion', async () => {
  for (const bad of [null, undefined, '', '4', NaN, Infinity]) {
    for (const values of [[bad, 2], [4, bad]]) {
      const f = macroFixture([ratePayload(...values)], macroSource());
      await settleMacro();
      assert.equal(f.get('rateDifference').textContent, 'Comparison unavailable');
      assert.match(f.get('differenceDates').textContent, /Both published numerical observations/);
      assert.equal(f.events.at(-1).baseRate, undefined);
      assert.equal(f.events.at(-1).quoteRate, undefined);
      assert.equal(f.get('carryResult').children.length, 0);
    }
  }
  const f = macroFixture([ratePayload(0, -0.5)], macroSource());
  await settleMacro();
  assert.equal(f.get('rateDifference').textContent, '0.500 percentage points');
  assert.equal(f.events.at(-1).baseRate, 0);
  assert.equal(f.events.at(-1).quoteRate, -0.5);
  assert.equal(f.get('carryResult').children.length, 1);
});

test('retained policy-rate comparisons explicitly warn after refresh failure and clear warning on recovery', async () => {
  const f = macroFixture([ratePayload(4, 2), new Error('offline'), ratePayload(3, 2, 'stale'), ratePayload(3, 2)], macroSource());
  await settleMacro();
  assert.equal(f.get('rateDifference').textContent, '2.000 percentage points');
  assert.doesNotMatch(f.get('differenceDates').textContent, /previously retrieved/);
  await f.refresh();
  assert.equal(f.get('rateDifference').textContent, '2.000 percentage points');
  assert.match(f.get('differenceDates').textContent, /previously retrieved/);
  await f.refresh();
  assert.equal(f.get('rateDifference').textContent, '1.000 percentage points');
  assert.match(f.get('differenceDates').textContent, /previously retrieved/);
  await f.refresh();
  assert.equal(f.get('rateDifference').textContent, '1.000 percentage points');
  assert.doesNotMatch(f.get('differenceDates').textContent, /previously retrieved/);
});

test('a failed first load explicitly marks comparison unavailable without an estimate', async () => {
  const f = macroFixture([new Error('offline')], macroSource());
  await settleMacro();
  assert.equal(f.get('rateDifference').textContent, 'Comparison unavailable');
  assert.equal(f.get('carryResult').children.length, 0);
});

test('carry scenario compares independent signed basis-point shifts without changing baseline', () => {
  const { carryShift } = require('../assets/js/rate-carry.js');
  const inputs = {lots:1,direction:'long',baseRate:4,quoteRate:2};
  const r = carryShift(inputs, -25, 50);
  near(r.before.gap, 2);
  near(r.after.gap, 1.25);
  near(r.after30, 100000 * 0.0125 * 30 / 365);
  near(r.delta30, 100000 * -0.0075 * 30 / 365);
  near(carryShift({...inputs,direction:'short'}, -25, 50).delta30, -r.delta30);
  assert.equal(carryShift(inputs, -25, -25).delta30, 0);
  assert.equal(carryShift(inputs, -200, 0).after30, 0);
  near(carryShift({...inputs,baseRate:-0.25,quoteRate:0}, 25, -25).after.gap, 0.25);
  for (const value of [NaN,Infinity,1.5,10001,'25',null]) assert.ok(carryShift(inputs,value,0).error);
  assert.ok(carryShift({...inputs,baseRate:undefined},0,0).error);
  assert.ok(carryShift({...inputs,lots:0},0,0).error);
  assert.ok(carryShift({...inputs,baseRate:1e308},0,0).error);
  assert.ok(carryShift({...inputs,baseRate:Number.MAX_VALUE,quoteRate:-Number.MAX_VALUE},0,0).error);
});

test('a hypothetical rate change updates only the what-if result and clears on blank or missing rates', async () => {
  const f=macroFixture([ratePayload(4,2),ratePayload(null,2)],macroSource());
  await settleMacro();
  const base=f.get('carryBaseShift'), quote=f.get('carryQuoteShift'), status=f.get('carryShiftStatus');
  const change=(field,value)=>{field.value=value;field.trigger('input');};
  assert.equal(status.textContent,'');
  change(base,'-25');change(quote,'50');
  assert.match(status.textContent,/Long USD\/EUR.*1\.250 percentage points.*164\.38 USD.*102\.74 USD.*−61\.64 USD/);
  assert.equal(f.get('rateDifference').textContent,'2.000 percentage points');
  assert.match(f.get('carryStatus').textContent,/about 5\.48 USD a day/);
  f.get('carryDirection').value='short';f.get('carryDirection').trigger('change');
  assert.match(status.textContent,/Short USD\/EUR.*\+61\.64 USD/);
  change(base,'0');change(quote,'');
  assert.match(status.textContent,/change: 0\.00 USD/);
  change(base,'');assert.equal(status.textContent,'');
  change(base,'0.5');assert.match(status.textContent,/whole basis points/);
  change(base,'25');
  await f.refresh();assert.match(status.textContent,/needs two published numerical rates/i);
  assert.equal(f.get('carryResult').children.length,0);
});
