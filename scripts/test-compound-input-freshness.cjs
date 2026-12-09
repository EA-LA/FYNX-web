'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the actual page controller, not a rewritten calculator.
const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'compound.html'), 'utf8');
const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const controller = inlineScripts.find(code => code.includes('function calculateCompound()'));
assert.ok(controller, 'Compound Calculator controller must be present in the production HTML');

function boot() {
  const defaults = {
    startingBalance: '1000', monthlyDeposit: '200', annualRate: '12',
    years: '10', compoundFrequency: '12', depositTiming: 'end'
  };
  const nodes = new Map();
  function el(id) {
    if (!nodes.has(id)) {
      nodes.set(id, {
        _value: Object.hasOwn(defaults, id) ? defaults[id] : '',
        get value() { return this._value; },
        set value(value) { this._value = String(value); },
        textContent: '', innerHTML: '', className: '', listeners: {},
        attributes: new Map(),
        setAttribute(name, value) { this.attributes.set(name, value); },
        removeAttribute(name) { this.attributes.delete(name); },
        addEventListener(name, handler) { (this.listeners[name] ||= []).push(handler); }
      });
    }
    return nodes.get(id);
  }
  const classes = new Set();
  const downloads = [], revoked = [];
  let blob, failDownload = false;
  const document = {
    createElement(tag) {
      assert.equal(tag, "a");
      return { click() { if (failDownload) throw Error("blocked"); downloads.push({ name: this.download, csv: blob.parts.join(""), type: blob.type }); }, remove() {} };
    },
    getElementById: el,
    body: { appendChild() {}, classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      remove: name => classes.delete(name)
    }}
  };
  const window = { addEventListener() {} };
  const Blob = class { constructor(parts, options) { this.parts = parts; this.type = options.type; } };
  const URL = { createObjectURL(value) { blob = value; return "blob:test"; }, revokeObjectURL(value) { revoked.push(value); } };
  vm.runInNewContext(controller, { document, window, Intl, Blob, URL, setTimeout: callback => callback() }, { timeout: 1000 });
  function fire(id, event) {
    const handlers = el(id).listeners[event] || [];
    assert.ok(handlers.length, id + ' should register ' + event + ' listener');
    for (const handler of handlers) handler();
  }
  return { el, fire, downloads, revoked, blockDownload() { failDownload = true; } };
}

function assertCleared(el) {
  assert.equal(el('endingBalance').textContent, '$0.00');
  assert.equal(el('totalContributions').textContent, '$0.00');
  assert.equal(el('totalGrowth').textContent, '$0.00');
  assert.equal(el('returnMultiple').textContent, '0.00x');
  assert.match(el('scheduleBody').innerHTML, /No calculation yet/);
  assert.match(el('summaryText').textContent, /Inputs changed.*Calculate again/);
}

test('initial example still renders a real projection and yearly schedule', () => {
  const { el } = boot();
  assert.match(el('summaryText').textContent, /Starting with.*could grow to/);
  assert.notEqual(el('endingBalance').textContent, '$0.00');
  assert.match(el('scheduleBody').innerHTML, /Year 10/);
});

for (const [id, newValue] of [
  ['startingBalance', '4000'],
  ['monthlyDeposit', '350'],
  ['annualRate', '7'],
  ['years', '15'],
  ['compoundFrequency', '4'],
  ['depositTiming', 'beginning']
]) {
  test('editing ' + id + ' invalidates stale projection and schedule', () => {
    const { el, fire } = boot();
    el(id).value = newValue;
    fire(id, 'input');
    assertCleared(el);
  });
}

test('select change events invalidate output even when input is not dispatched', () => {
  const { el, fire } = boot();
  el('depositTiming').value = 'beginning';
  fire('depositTiming', 'change');
  assertCleared(el);
});

test('recalculation after editing uses changed assumptions, not old output', () => {
  const { el, fire } = boot();
  const initial = el('endingBalance').textContent;
  el('monthlyDeposit').value = '700';
  fire('monthlyDeposit', 'input');
  assertCleared(el);
  fire('calculateBtn', 'click');
  assert.notEqual(el('endingBalance').textContent, '$0.00');
  assert.notEqual(el('endingBalance').textContent, initial);
  assert.match(el('summaryText').textContent, /adding \$700.00 per month/);
  assert.match(el('scheduleBody').innerHTML, /Year 10/);
});

test('Reset restores defaults and clears calculated output', () => {
  const { el, fire } = boot();
  el('years').value = '30';
  fire('calculateBtn', 'click');
  fire('resetBtn', 'click');
  assert.equal(el('years').value, '10');
  assert.equal(el('depositTiming').value, 'end');
  assert.equal(el('startingBalance').value, '1000');
  assert.equal(el('endingBalance').textContent, '$0.00');
  assert.match(el('summaryText').textContent, /Fill in the numbers and calculate/);
  assert.match(el('scheduleBody').innerHTML, /No calculation yet/);
});

test('projection updates are communicated to assistive technology', () => {
  assert.match(html, /id="summaryText"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
});


test('delaying deposits uses the same month-by-month model without modifying the current projection', () => {
  const { el, fire } = boot();
  const originalRows = el('scheduleBody').innerHTML;
  assert.equal(el('endingBalance').textContent, '$49,308.12');
  el('depositDelayMonths').value = '12';
  fire('depositDelayMonths', 'input');
  assert.match(el('depositDelayResult').textContent, /\$49,308\.12 with no delay; \$41,878\.90 after skipping 12 months \(\$2,400\.00 not deposited\).*\$7,429\.22 lower/);
  assert.equal(el('scheduleBody').innerHTML, originalRows);
  assert.equal(el('endingBalance').textContent, '$49,308.12');
  assert.match(html, /id="depositDelayResult"[^>]*role="status"/);
  assert.doesNotMatch(html.match(/data-scenario-fields="[^"]+"/)[0], /depositDelayMonths/);
});

test('opening balance compounds during a delay, including a full-plan skip, and honors deposit timing', () => {
  const { el, fire } = boot();
  el('depositDelayMonths').value = '120';
  fire('depositDelayMonths', 'input');
  assert.match(el('depositDelayResult').textContent, /\$3,300\.39 after skipping 120 months \(\$24,000\.00 not deposited\)/);
  el('depositDelayMonths').value = '12';
  el('depositTiming').value = 'beginning';
  fire('depositTiming', 'change');
  assert.match(el('depositDelayResult').textContent, /Calculate a valid projection/);
  fire('calculateBtn', 'click');
  assert.match(el('depositDelayResult').textContent, /\$49,768\.20.*\$42,264\.69.*\$7,503\.51 lower/);
});

test('shorter projections reject out-of-range months without clearing the standard result', () => {
  const { el, fire } = boot();
  el('years').value = '1';
  fire('calculateBtn', 'click');
  for (const value of ['13','1.5','0','-2']) {
    el('depositDelayMonths').value = value;
    fire('depositDelayMonths', 'input');
    assert.match(el('depositDelayResult').textContent, /1 to 12 months/);
    assert.equal(el('depositDelayMonths').attributes.get('aria-invalid'), 'true');
    assert.notEqual(el('endingBalance').textContent, '$0.00');
  }
  el('depositDelayMonths').value = '1';
  fire('depositDelayMonths', 'input');
  assert.equal(el('depositDelayMonths').attributes.has('aria-invalid'), false);
  assert.match(el('depositDelayResult').textContent, /after skipping 1 month/);
});

test('0% return keeps the modeled gap equal to skipped principal; no deposits gives no comparison', () => {
  const { el, fire } = boot();
  el('annualRate').value = '0';
  el('depositDelayMonths').value = '12';
  fire('calculateBtn', 'click');
  assert.match(el('depositDelayResult').textContent, /\$25,000\.00 with no delay; \$22,600\.00.*\$2,400\.00 lower/);
  el('monthlyDeposit').value = '0';
  fire('calculateBtn', 'click');
  assert.match(el('depositDelayResult').textContent, /Set a monthly deposit above \$0/);
});

test('base validation, overflow and reset do not leave stale amounts', () => {
  const { el, fire } = boot();
  el('depositDelayMonths').value = '12';
  fire('depositDelayMonths', 'input');
  el('years').value = '0';
  fire('calculateBtn', 'click');
  assert.match(el('depositDelayResult').textContent, /Calculate a valid projection/);
  el('years').value = '100';
  el('annualRate').value = '1e100';
  fire('calculateBtn', 'click');
  assert.match(el('depositDelayResult').textContent, /Calculate a valid projection/);
  fire('resetBtn', 'click');
  assert.equal(el('depositDelayMonths').value, '');
  assert.match(el('depositDelayResult').textContent, /Enter how many months/);
});


test('a negative monthly return still applies to the starting balance while deposits are skipped', () => {
  const { el, fire } = boot();
  el('years').value = '1';
  el('annualRate').value = '-12'; // Monthly rate -1%; 12 months.
  el('depositDelayMonths').value = '6';
  fire('calculateBtn', 'click');
  const partialEnd = 1000 * 0.99 ** 12 + 200 * (1 - 0.99 ** 6) / 0.01;
  const us = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  assert.ok(el('depositDelayResult').textContent.includes(us.format(partialEnd) + ' after skipping 6 months'));
});

test('yearly CSV matches the visible schedule and contains only numeric USD fields and fixed labels', () => {
  const { el, fire, downloads, revoked } = boot();
  assert.equal(el('downloadCompoundCsv').disabled, false);
  fire('downloadCompoundCsv', 'click');
  assert.equal(downloads[0].name, 'fynx-compound-yearly-schedule.csv');
  assert.equal(downloads[0].type, 'text/csv;charset=utf-8');
  const lines = downloads[0].csv.trim().split('\r\n');
  assert.equal(lines.length, 11);
  assert.equal(lines[0], 'Year,Starting Balance (USD),Deposits (USD),Interest Earned (USD),Ending Balance (USD),Status');
  assert.match(lines[1], /^1,1000\.00,2400\.00,\d+\.\d{2},\d+\.\d{2},Accelerating$/);
  assert.match(lines[10], /^10,\d+\.\d{2},2400\.00,\d+\.\d{2},49308\.12,Growing$/);
  assert.equal(revoked.length, 1);
  assert.match(el('compoundCsvStatus').textContent, /prepared on your device/);
  el('annualRate').value = '0';
  el('years').value = '2';
  fire('calculateBtn', 'click');
  fire('downloadCompoundCsv', 'click');
  assert.equal(downloads[1].csv.trim().split('\r\n')[2], '2,3400.00,2400.00,0.00,5800.00,Growing');
});

test('edited, reset, invalid and overflow projections cannot export stale results', () => {
  const { el, fire, downloads } = boot();
  el('monthlyDeposit').value = '500';
  fire('monthlyDeposit', 'input');
  assert.equal(el('downloadCompoundCsv').disabled, true);
  fire('downloadCompoundCsv', 'click');
  assert.equal(downloads.length, 0);
  fire('calculateBtn', 'click');
  assert.equal(el('downloadCompoundCsv').disabled, false);
  fire('downloadCompoundCsv', 'click');
  assert.match(downloads[0].csv, /,6000\.00,/);
  el('years').value = '0';
  fire('calculateBtn', 'click');
  assert.equal(el('downloadCompoundCsv').disabled, true);
  el('years').value = '100';
  el('annualRate').value = '1e100';
  fire('calculateBtn', 'click');
  assert.equal(el('downloadCompoundCsv').disabled, true);
  assert.match(el('compoundCsvStatus').textContent, /outside the supported numeric range/);
  fire('downloadCompoundCsv', 'click');
  assert.equal(downloads.length, 1);
  fire('resetBtn', 'click');
  assert.equal(el('downloadCompoundCsv').disabled, true);
  fire('calculateBtn', 'click');
  assert.equal(el('downloadCompoundCsv').disabled, false);
});

test('negative interest is retained and download failure is announced with URL cleanup', () => {
  const { el, fire, downloads, revoked, blockDownload } = boot();
  el('annualRate').value = '-12';
  el('monthlyDeposit').value = '0';
  el('years').value = '1';
  fire('calculateBtn', 'click');
  fire('downloadCompoundCsv', 'click');
  assert.match(downloads[0].csv, /1,1000\.00,0\.00,-113\.62,886\.38,Shrinking/);
  blockDownload();
  fire('downloadCompoundCsv', 'click');
  assert.equal(downloads.length, 1);
  assert.equal(revoked.length, 2);
  assert.match(el('compoundCsvStatus').textContent, /could not start/);
  assert.equal(el('downloadCompoundCsv').disabled, false);
  assert.match(html, /id="downloadCompoundCsv" type="button" aria-describedby="compoundCsvStatus" disabled/);
  assert.match(html, /id="compoundCsvStatus" role="status" aria-live="polite"/);
});

test('annual deposit increases start in year two and do not change the base schedule or CSV', () => {
  const { el, fire, downloads } = boot();
  el('annualRate').value = '0';
  el('years').value = '2';
  fire('calculateBtn', 'click');
  const baseRows = el('scheduleBody').innerHTML;
  fire('downloadCompoundCsv', 'click');
  el('depositStepRate').value = '10';
  fire('depositStepRate', 'input');
  assert.match(el('depositStepResult').textContent, /\$5,800\.00 with a fixed deposit; \$6,040\.00 with yearly increases/);
  assert.match(el('depositStepResult').textContent, /Ending balance difference: \$240\.00\. Extra deposits: \$240\.00\. Final monthly deposit: \$220\.00/);
  assert.equal(el('scheduleBody').innerHTML, baseRows);
  assert.equal(el('endingBalance').textContent, '$5,800.00');
  fire('downloadCompoundCsv', 'click');
  assert.equal(downloads[1].csv, downloads[0].csv);
  const share = html.match(/<button[^>]*id="shareScenarioBtn"[^>]*>/)[0];
  assert.doesNotMatch(share, /depositStepRate/);
});

test('deposit increase compares beginning-of-month deposits under negative returns', () => {
  const { el, fire } = boot();
  el('depositTiming').value = 'beginning';
  el('annualRate').value = '-12';
  el('years').value = '2';
  el('depositStepRate').value = '10';
  fire('calculateBtn', 'click');
  const factor = 0.99, months = 12;
  const accrued = deposit => deposit * factor * (1 - factor ** months) / (1 - factor);
  const ending = (1000 * factor ** months + accrued(200)) * factor ** months + accrued(220);
  const expected = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'}).format(ending);
  assert.ok(el('depositStepResult').textContent.includes(expected + ' with yearly increases'));
  assert.match(el('depositStepResult').textContent, /Extra deposits: \$240\.00/);
});

test('deposit increase supports zero, one year, blank and invalid inputs without stale amounts', () => {
  const { el, fire } = boot(), field = el('depositStepRate'), result = el('depositStepResult');
  for (const val of ['0','10']) {
    el('years').value = val === '0' ? '10' : '1';
    field.value = val;
    fire('calculateBtn', 'click');
    assert.match(result.textContent, /Ending balance difference: \$0\.00.*Extra deposits: \$0\.00/);
  }
  field.value = '26';
  fire('depositStepRate', 'input');
  assert.equal(field.attributes.get('aria-invalid'), 'true');
  assert.doesNotMatch(result.textContent, /\$/);
  field.value = '';
  fire('depositStepRate', 'input');
  assert.equal(field.attributes.has('aria-invalid'), false);
  field.value = '10';
  fire('depositStepRate', 'input');
  fire('annualRate', 'input');
  assert.match(result.textContent, /Calculate a valid projection/);
  fire('resetBtn', 'click');
  assert.equal(field.value,'');
  assert.match(result.textContent, /Enter an annual increase/);
});

test('zero monthly deposit and overflow have distinct messages', () => {
  const { el, fire } = boot();
  el('depositStepRate').value = '25';
  el('monthlyDeposit').value = '0';
  fire('calculateBtn', 'click');
  assert.match(el('depositStepResult').textContent, /monthly deposit above \$0/);
  el('annualRate').value = '0';
  el('monthlyDeposit').value = '1e304';
  el('years').value = '100';
  fire('calculateBtn', 'click');
  assert.match(el('depositStepResult').textContent, /increase exceeds the supported numeric range/);
  assert.equal(el('downloadCompoundCsv').disabled, false, 'overflow in optional comparison does not invalidate the base schedule');
});

test('yearly schedule has a named keyboard-scroll region and explicit column headers', () => {
  const window = html.match(/<div class="table-wrap"[^>]*>[\s\S]*?<\/table>/)?.[0] || '';
  assert.match(window, /tabindex="0"/);
  assert.match(window, /role="region"/);
  assert.match(window, /aria-labelledby="compoundScheduleCaption"/);
  assert.match(window, /<caption id="compoundScheduleCaption">Yearly projection schedule<\/caption>/);
  assert.deepEqual([...window.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(match => match[1]),
    ['Year', 'Starting Balance', 'Deposits', 'Interest Earned', 'Ending Balance', 'Status']);
});

test('alternative annual return compares the same plan without changing the schedule or CSV', () => {
  const { el, fire, downloads } = boot();
  for (const [id, value] of Object.entries({startingBalance:1200,monthlyDeposit:0,years:1,annualRate:0,compoundFrequency:1})) el(id).value=value;
  fire('calculateBtn','click');
  const schedule=el('scheduleBody').innerHTML;
  fire('downloadCompoundCsv','click');
  const field=el('alternateReturnRate'), answer=el('alternateReturnResult');
  for(const [input,expected] of [['10',/\$1,320\.00.*\$120\.00 higher/],['-10',/\$1,080\.00.*\$120\.00 lower/],['0',/\$1,200\.00.*same ending balance/]]){
    field.value=input;fire('alternateReturnRate','input');assert.match(answer.textContent,expected);
  }
  assert.equal(el('endingBalance').textContent,'$1,200.00');
  assert.equal(el('scheduleBody').innerHTML,schedule);
  fire('downloadCompoundCsv','click');
  assert.equal(downloads[0].csv,downloads[1].csv);
  assert.doesNotMatch(html.match(/data-scenario-fields="[^"]+"/)[0],/alternateReturnRate/);
});

test('alternative return uses deposit timing and invalidates safely on edit and reset', () => {
  const { el, fire }=boot();
  for (const [id,value] of Object.entries({startingBalance:0,monthlyDeposit:100,years:1,annualRate:0,compoundFrequency:12,alternateReturnRate:12})) el(id).value=value;
  const answer=el('alternateReturnResult');
  fire('calculateBtn','click');
  assert.match(answer.textContent,/\$1,268\.25.*\$68\.25 higher/);
  el('depositTiming').value='beginning';fire('depositTiming','change');
  assert.equal(answer.textContent,'Calculate your main projection first.');
  fire('calculateBtn','click');
  assert.match(answer.textContent,/\$1,280\.93.*\$80\.93 higher/);
  const alt=el('alternateReturnRate');
  alt.value='-1200';fire('alternateReturnRate','input');assert.match(answer.textContent,/does not wipe out/);
  alt.value='1e308';fire('alternateReturnRate','input');assert.match(answer.textContent,/supported numeric range/);
  alt.value='';alt.validity={badInput:true};fire('alternateReturnRate','input');assert.match(answer.textContent,/valid alternative/);
  alt.validity={badInput:false};fire('alternateReturnRate','input');assert.equal(answer.textContent,'');
  alt.value='5';fire('resetBtn','click');assert.equal(answer.textContent,'');assert.equal(alt.value,'');
});
