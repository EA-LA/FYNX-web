'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'debt-payoff.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const controller = scripts.find(code => code.includes('function calculatePayoff()'));
assert.ok(controller, 'must test the real inline Debt Payoff controller');

function boot({downloadsSupported=true} = {}) {
  const nodes = new Map(), files = [], removed = [], revoked = [];
  const inputs = {loanAmount: '10000', interestRate: '10', monthlyPayment: '300'};
  function el(id) {
    if (!nodes.has(id)) {
      nodes.set(id, {
        value: Object.hasOwn(inputs, id) ? inputs[id] : '',
        textContent: '',
        innerHTML: '',
        className: '',
        listeners: {},
        attributes: new Map(),
        setAttribute(name, value) { this.attributes.set(name, value); },
        removeAttribute(name) { this.attributes.delete(name); },
        addEventListener(name, fn) {
          (this.listeners[name] ||= []).push(fn);
        }
      });
    }
    return nodes.get(id);
  }
  const classes = new Set();
  const document = {
    getElementById: el,
    createElement(tag) {
      assert.equal(tag, 'a');
      return {click() { files.at(-1).name = this.download; }, remove() { removed.push(this.href); }};
    },
    body: {
      append() {},
      classList: {
        contains: name => classes.has(name),
        add: name => classes.add(name),
        remove: name => classes.delete(name)
      }
    }
  };
  const window = {
    addEventListener() {}, setTimeout(fn) { fn(); },
    Blob: class { constructor(parts, options) { this.body=parts.join(''); this.type=options.type; }},
    URL: {
      createObjectURL: downloadsSupported ? blob => { files.push(blob); return 'blob:fixture'; } : undefined,
      revokeObjectURL(url) { revoked.push(url); },
    },
  };
  vm.runInNewContext(controller, {document, window, Intl}, {timeout: 1000});
  function fire(id, name, event) {
    const handlers = el(id).listeners[name] || [];
    assert.ok(handlers.length, id + ' must register ' + name);
    handlers.forEach(fn => fn(event));
  }
  return {el, fire, files, removed, revoked};
}

test('the initial example still calculates its correct 40-month schedule', () => {
  const {el} = boot();
  assert.equal(el('monthsValue').textContent, '40 months');
  assert.equal(el('resultStatus').textContent, 'Payoff calculation completed.');
  assert.match(el('scheduleBody').innerHTML, /<tr>/);
});

for (const id of ['loanAmount', 'interestRate', 'monthlyPayment', 'extraPayment', 'targetMonths']) {
  test('editing ' + id + ' immediately invalidates all previous results', () => {
    const {el, fire} = boot();
    el(id).value = String(Number(el(id).value) + 1);
    fire(id, 'input');
    assert.equal(el('monthsValue').textContent, '—');
    assert.equal(el('interestValue').textContent, '$0.00');
    assert.equal(el('totalPaidValue').textContent, '$0.00');
    assert.equal(el('firstInterestValue').textContent, '$0.00');
    assert.equal(el('summaryText').textContent, 'No calculation yet.');
    assert.match(el('scheduleBody').innerHTML, /No payoff schedule yet/);
    assert.match(el('resultStatus').textContent, /Inputs changed.*Calculate again/);
  });
}

test('change events also invalidate stale outputs, and Calculate recomputes them', () => {
  const {el, fire} = boot();
  el('monthlyPayment').value = '600';
  fire('monthlyPayment', 'change');
  assert.equal(el('monthsValue').textContent, '—');
  fire('calculateBtn', 'click');
  assert.notEqual(el('monthsValue').textContent, '40 months');
  assert.notEqual(el('monthsValue').textContent, '—');
  assert.equal(el('resultStatus').textContent, 'Payoff calculation completed.');
});

test('invalid calculation errors recover after editing and recalculating', () => {
  const {el, fire} = boot();
  el('monthlyPayment').value = '0';
  fire('monthlyPayment', 'input');
  fire('calculateBtn', 'click');
  assert.match(el('resultStatus').textContent, /positive loan balance and monthly payment/);
  assert.equal(el('resultStatus').className, 'result-status error');
  assert.equal(el('scheduleExportBtn').disabled, true);
  assert.match(el('scheduleBody').innerHTML, /No payoff schedule yet/);
  el('monthlyPayment').value = '450';
  fire('monthlyPayment', 'input');
  assert.match(el('resultStatus').textContent, /Calculate again/);
  fire('calculateBtn', 'click');
  assert.equal(el('resultStatus').textContent, 'Payoff calculation completed.');
});

test('Reset clears results without pretending a new calculation happened', () => {
  const {el, fire} = boot();
  el('loanAmount').value = '25000';
  fire('loanAmount', 'input');
  fire('calculateBtn', 'click');
  fire('resetBtn', 'click');
  assert.equal(el('loanAmount').value, 10000);
  assert.equal(el('interestRate').value, 10);
  assert.equal(el('monthlyPayment').value, 300);
  assert.equal(el('monthsValue').textContent, '—');
  assert.match(el('scheduleBody').innerHTML, /No payoff schedule yet/);
});

test('updated calculation state is announced accessibly', () => {
  assert.match(html, /id="resultStatus"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
});

// [site-qa] run 84: optional extra payment + "Pay it off faster" comparison.
test('extra monthly payment is added and compared with the plain payment', () => {
  const {el, fire} = boot();
  assert.match(el('fasterList').innerHTML, /\$330\.00\/month[\s\S]*36 months[\s\S]*4 months sooner[\s\S]*saves \$190\.34/);
  el('extraPayment').value = '100';
  fire('calculateBtn', 'click');
  assert.equal(el('monthsValue').textContent, '29 months');
  assert.equal(el('interestValue').textContent, '$1,260.38');
  assert.match(el('summaryText').textContent, /Without the \$100\.00 extra it would take 40 months and \$1,764\.16 in interest, so the extra saves 11 months and \$503\.78/);
  assert.match(el('fasterList').innerHTML, /faster-mine[\s\S]*your extra[\s\S]*11 months sooner/);
});

test('an extra payment that rescues a too-low payment is explained, negative extra rejected', () => {
  const {el, fire} = boot();
  el('loanAmount').value = '5000'; el('interestRate').value = '24'; el('monthlyPayment').value = '90'; el('extraPayment').value = '60';
  fire('calculateBtn', 'click');
  assert.equal(el('monthsValue').textContent, '56 months');
  assert.match(el('fasterList').innerHTML, /Without the extra, the debt would never be paid off/);
  el('extraPayment').value = '-5';
  fire('calculateBtn', 'click');
  assert.match(el('resultStatus').textContent, /valid non-negative extra payment/);
  assert.equal(el('resultStatus').className, 'result-status error');
  assert.equal(el('scheduleExportBtn').disabled, true);
  assert.match(el('scheduleBody').innerHTML, /No payoff schedule yet/);
});


test('one-time principal compares interest and time without changing the regular schedule', () => {
  const {el, fire} = boot();
  const rows = el('scheduleBody').innerHTML;
  el('upfrontPayment').value = '2000';
  fire('upfrontPayment', 'input');
  assert.match(el('upfrontResult').textContent, /Calculate again/);
  assert.equal(el('scheduleBody').innerHTML, rows);
  fire('calculateBtn', 'click');
  assert.match(el('upfrontResult').textContent, /40 months and \$1,764\.16.*31 months and \$1,085\.22.*9 months sooner and save \$678\.94/);
  assert.equal(el('scheduleBody').innerHTML, rows);
  assert.equal(el('monthsValue').textContent, '40 months');
  el('upfrontPayment').value = '10000';
  fire('calculateBtn', 'click');
  assert.match(el('upfrontResult').textContent, /paid off today.*40 months sooner and save \$1,764\.16/);
});

test('a lower balance can rescue an otherwise non-amortizing plan without claiming savings', () => {
  const {el, fire} = boot();
  el('loanAmount').value = '5000';
  el('interestRate').value = '24';
  el('monthlyPayment').value = '90';
  el('upfrontPayment').value = '1000';
  fire('calculateBtn', 'click');
  assert.match(el('resultStatus').textContent, /Payment is too low/);
  assert.match(el('upfrontResult').textContent, /Without.*does not exceed.*With.*\d months and .*Interest savings cannot be estimated/);
});

test('a zero rate correctly shows zero future interest savings', () => {
  const {el, fire} = boot();
  el('interestRate').value = '0';
  el('upfrontPayment').value = '2000';
  fire('calculateBtn', 'click');
  assert.match(el('upfrontResult').textContent, /34 months and \$0\.00.*27 months and \$0\.00.*7 months sooner and save \$0\.00/);
});

test('invalid upfront inputs never alter the regular schedule and are recoverable', () => {
  const {el, fire} = boot();
  for (const value of ['10000.01', '-1', '0', '0.001']) {
    el('upfrontPayment').value = value;
    fire('calculateBtn', 'click');
    assert.equal(el('upfrontPayment').attributes.get('aria-invalid'), 'true');
    assert.match(el('upfrontResult').textContent, /no greater than the loan balance/);
    assert.equal(el('monthsValue').textContent, '40 months');
  }
  el('upfrontPayment').value = '.50';
  fire('upfrontPayment', 'input');
  assert.equal(el('upfrontPayment').attributes.has('aria-invalid'), false);
  fire('calculateBtn', 'click');
  assert.match(el('upfrontResult').textContent, /With \$0\.50 paid today/);
});

test('model changes and reset clear stale comparisons; the scenario link omits upfront data', () => {
  const {el, fire} = boot();
  el('upfrontPayment').value = '2000';
  fire('calculateBtn', 'click');
  el('extraPayment').value = '100';
  fire('extraPayment', 'input');
  assert.match(el('upfrontResult').textContent, /Calculate again/);
  fire('calculateBtn', 'click');
  assert.match(el('upfrontResult').textContent, /Without the one-time payment: 29 months/);
  fire('resetBtn', 'click');
  assert.equal(el('upfrontPayment').value, '');
  assert.match(el('upfrontResult').textContent, /Enter a one-time principal payment/);
  assert.doesNotMatch(html.match(/data-scenario-fields="[^"]+"/)[0], /upfrontPayment/);
});

test('Enter in the one-time input prevents a native change from immediately clearing results', () => {
  const {el, fire} = boot();
  el('upfrontPayment').value = '2000';
  let prevented = false;
  fire('upfrontPayment', 'keydown', {key: 'Enter', preventDefault() { prevented = true; }});
  assert.equal(prevented, true);
  assert.match(el('upfrontResult').textContent, /9 months sooner/);
  fire('upfrontPayment', 'change');
  assert.match(el('upfrontResult').textContent, /9 months sooner/);
  el('upfrontPayment').value = '500';
  fire('upfrontPayment', 'change');
  assert.match(el('upfrontResult').textContent, /Calculate again/);
});


test('the CSV exports the regular monthly rows in USD, without raw input or currency formatting',()=>{
  const {el,fire,files,removed,revoked}=boot();
  assert.equal(el('scheduleExportBtn').disabled,false);
  fire('scheduleExportBtn','click');
  const [{name,body,type}]=files;
  assert.equal(name,'fynx-debt-payoff-schedule.csv');
  assert.equal(type,'text/csv;charset=utf-8');
  assert.match(body,/^Month,Starting Balance \(USD\),Interest \(USD\),Payment \(USD\),Principal Paid \(USD\),Ending Balance \(USD\)\r\n/);
  const csv=body.trimEnd().split('\r\n').slice(1);
  assert.equal(csv.length,40);
  assert.equal(csv[0],'1,10000.00,83.33,300.00,216.67,9783.33');
  assert.match(csv.at(-1),/^40,\d+\.\d{2},\d+\.\d{2},\d+\.\d{2},\d+\.\d{2},0\.00$/);
  const visibleRows=[...el('scheduleBody').innerHTML.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
    .map(row=>[...row[1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(cell=>cell[1].replace(/[$,]/g,'')).join(','));
  assert.deepEqual(csv,visibleRows);
  assert.deepEqual(removed,['blob:fixture']);
  assert.deepEqual(revoked,['blob:fixture']);
  assert.match(el('scheduleExportStatus').textContent,/40 monthly payments/);
});

test('base edits and invalid payoff suppress export, while the separate one-time comparison does not change it',()=>{
  const {el,fire,files}=boot();
  fire('scheduleExportBtn','click');
  el('upfrontPayment').value='2000';
  fire('upfrontPayment','input');
  fire('calculateBtn','click');
  fire('scheduleExportBtn','click');
  assert.equal(files[0].body,files[1].body);
  el('extraPayment').value='100';
  fire('extraPayment','input');
  assert.equal(el('scheduleExportBtn').disabled,true);
  fire('scheduleExportBtn','click');
  assert.equal(files.length,2);
  fire('calculateBtn','click');
  fire('scheduleExportBtn','click');
  assert.match(files[2].body,/^1,10000.00,83.33,400.00,316.67,9683.33$/m);

  el('monthlyPayment').value='0';
  fire('calculateBtn','click');
  assert.equal(el('scheduleExportBtn').disabled,true);
  fire('resetBtn','click');
  assert.equal(el('scheduleExportBtn').disabled,true);
});

test('export guards against unsignaled changes and gracefully handles missing download support',()=>{
  const h=boot();
  h.el('monthlyPayment').value='999';
  h.fire('scheduleExportBtn','click');
  assert.equal(h.files.length,0);
  assert.equal(h.el('scheduleExportBtn').disabled,true);
  assert.match(h.el('scheduleExportStatus').textContent,/Calculate again/);

  const unsupported=boot({downloadsSupported:false});
  unsupported.fire('scheduleExportBtn','click');
  assert.equal(unsupported.files.length,0);
  assert.match(unsupported.el('scheduleExportStatus').textContent,/couldn’t prepare the CSV/);
  assert.match(unsupported.el('scheduleBody').innerHTML,/<tr>/);
  assert.match(html,/id="scheduleExportStatus"[^>]*role="status"/);
});

test('a base payment beyond the modeled horizon is not called non-amortizing', () => {
  const {el, fire} = boot();
  el('loanAmount').value = '2400';
  el('interestRate').value = '0';
  el('monthlyPayment').value = '1';
  el('extraPayment').value = '2';
  fire('calculateBtn', 'click');
  assert.equal(el('monthsValue').textContent, '800 months');
  for (const copy of [el('summaryText').textContent, el('fasterList').innerHTML]) {
    assert.match(copy, /Without the .*longer than the 1,200-month calculation limit/);
    assert.doesNotMatch(copy, /never|does not cover/);
  }
});

test('payoff exactly at the calculation limit is valid; just beyond it is not', () => {
  const {el, fire} = boot();
  el('loanAmount').value = '1200';
  el('interestRate').value = '0';
  el('monthlyPayment').value = '1';
  el('upfrontPayment').value = '1';
  fire('calculateBtn', 'click');
  assert.match(el('monthsValue').textContent, /^1200 months$/);
  assert.match(el('upfrontResult').textContent, /1200 months/);
  el('loanAmount').value = '1201';
  fire('loanAmount', 'input');
  fire('calculateBtn', 'click');
  assert.match(el('resultStatus').textContent, /exceeded the allowed range/);
  assert.equal(el('monthsValue').textContent, '—');
  assert.match(el('upfrontResult').textContent, /1200 months/);
});

test('milestones use the first monthly balance crossing and show interest paid through that payment', () => {
  const {el,fire}=boot();
  for(const [id,value] of Object.entries({loanAmount:'12000',interestRate:'12',monthlyPayment:'1000'}))el(id).value=value;
  fire('calculateBtn','click');
  assert.equal(el('principalMilestones').hidden,false);
  const list=el('principalMilestoneList').innerHTML;
  const rows=[...list.matchAll(/<strong>([^<]+)<\/strong><span>([^<]+)<\/span>/g)].map(m=>m.slice(1));
  assert.deepEqual(rows,[
    ['25% of principal repaid','Month 4 · $8,426.85 balance left · $426.85 interest paid so far'],
    ['50% of principal repaid','Month 7 · $5,652.09 balance left · $652.09 interest paid so far'],
    ['75% of principal repaid','Month 10 · $2,793.25 balance left · $793.25 interest paid so far']
  ]);
});

test('milestones can share a payment, ignore the separate lump sum, and clear on stale or invalid input', () => {
  const {el,fire}=boot();
  for(const [id,value] of Object.entries({loanAmount:'12000',interestRate:'0',monthlyPayment:'10000',upfrontPayment:'5000'}))el(id).value=value;
  fire('calculateBtn','click');
  assert.equal(el('principalMilestones').hidden,false);
  assert.equal((el('principalMilestoneList').innerHTML.match(/Month 1 · \$2,000\.00 balance left · \$0\.00 interest paid so far/g)||[]).length,3);
  const shown=el('principalMilestoneList').innerHTML;
  el('upfrontPayment').value='1000';fire('upfrontPayment','input');
  assert.equal(el('principalMilestoneList').innerHTML,shown);
  el('monthlyPayment').value='0';fire('monthlyPayment','input');
  assert.equal(el('principalMilestones').hidden,true);
  assert.equal(el('principalMilestoneList').innerHTML,'');
  fire('calculateBtn','click');
  assert.equal(el('principalMilestones').hidden,true);
  fire('resetBtn','click');
  assert.equal(el('principalMilestones').hidden,true);
});

test('annual breakdown includes the exact last partial payment year and clears when inputs change', () => {
  const {el,fire}=boot();
  el('loanAmount').value='1250';el('interestRate').value='0';el('monthlyPayment').value='100';
  fire('calculateBtn','click');
  assert.equal(el('payoffYears').hidden,false);
  const rows=el('payoffYearsBody').innerHTML;
  assert.match(rows,/Year 1 · months 1–12<\/th><td>\$1,200\.00<\/td><td>\$1,200\.00<\/td><td>\$0\.00<\/td><td>\$50\.00/);
  assert.match(rows,/Year 2 · month 13<\/th><td>\$50\.00<\/td><td>\$50\.00<\/td><td>\$0\.00<\/td><td>\$0\.00/);
  el('monthlyPayment').value='110';fire('monthlyPayment','input');
  assert.equal(el('payoffYears').hidden,true);
  assert.equal(el('payoffYearsBody').innerHTML,'');
  fire('calculateBtn','click');assert.equal(el('payoffYears').hidden,false);
  assert.doesNotMatch(el('payoffYearsBody').innerHTML,/Year 2/);
});

test('interest and principal reconcile in a one-payment plan and invalid plans expose no yearly rows', () => {
  const {el,fire}=boot();
  el('loanAmount').value='1000';el('interestRate').value='12';el('monthlyPayment').value='1020';
  fire('calculateBtn','click');
  assert.match(el('payoffYearsBody').innerHTML,/Year 1 · month 1<\/th><td>\$1,010\.00<\/td><td>\$1,000\.00<\/td><td>\$10\.00<\/td><td>\$0\.00/);
  el('monthlyPayment').value='10';fire('calculateBtn','click');
  assert.equal(el('payoffYears').hidden,true);
  assert.equal(el('payoffYearsBody').innerHTML,'');
});

test('alternate annual rate compares 0% without changing the calculated schedule', () => {
  assert.match(html,/label for="alternateDebtRate"/);
  const {el,fire}=boot(), rows=el('scheduleBody').innerHTML;
  el('alternateDebtRate').value='0';fire('alternateDebtRate','input');
  const result=el('alternateDebtRateResult').textContent;
  assert.match(result,/34 months and \$0\.00 in interest/);
  assert.match(result,/6 months sooner/);
  assert.match(result,/less interest/);
  assert.equal(el('monthsValue').textContent,'40 months');
  assert.equal(el('scheduleExportBtn').disabled,false);
  assert.equal(el('scheduleBody').innerHTML,rows);
});

test('alternate annual rate distinguishes matching, slower, and non-repaying estimates', () => {
  const {el,fire}=boot();
  const set=v=>{el('alternateDebtRate').value=v;fire('alternateDebtRate','input');return el('alternateDebtRateResult').textContent;};
  assert.match(set('10'),/same payoff time and interest/);
  assert.match(set('20'),/later.*more interest/);
  assert.match(set('60'),/does not exceed the first month’s interest/);
  assert.doesNotMatch(el('alternateDebtRateResult').textContent,/paid off in/);
  assert.match(set('-1'),/nonnegative annual rate/);
  assert.equal(el('alternateDebtRate').attributes.get('aria-invalid'),'true');
  assert.match(set(''),/Enter another annual rate/);
  assert.equal(el('alternateDebtRate').attributes.has('aria-invalid'),false);
});

test('alternate rate recomputes only against current inputs and resets with the tool', () => {
  const {el,fire}=boot();
  el('extraPayment').value='100';fire('extraPayment','input');
  el('alternateDebtRate').value='0';fire('alternateDebtRate','input');
  assert.match(el('alternateDebtRateResult').textContent,/Calculate the regular plan/);
  fire('calculateBtn','click');
  assert.match(el('alternateDebtRateResult').textContent,/25 months and \$0\.00/);
  el('monthlyPayment').value='0';fire('monthlyPayment','input');fire('calculateBtn','click');
  assert.doesNotMatch(el('alternateDebtRateResult').textContent,/25 months/);
  fire('resetBtn','click');
  assert.equal(el('alternateDebtRate').value,'');
  assert.match(el('alternateDebtRateResult').textContent,/Enter another annual rate/);
});
