'use strict';
// Crypto calculator "If the price moves" table and price precision, run against the real inline script.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const page = readFileSync(join(__dirname, '..', 'tools', 'crypto.html'), 'utf8');
const inline = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .find(source => source.includes('function calculateCryptoTrade()'));
assert.ok(inline, 'The crypto calculator script must exist');

function run(values) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/crypto.html', runScripts: 'outside-only' });
  dom.window.eval(inline);
  const doc = dom.window.document;
  for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
  doc.getElementById('calculateBtn').click();
  const table = doc.getElementById('moveTable');
  const headers = [...doc.querySelectorAll('#moveTable thead th[scope="col"]')].map(th => th.textContent.trim());
  const rowHeaders = [...doc.querySelectorAll('#moveTable tbody th[scope="row"]')].map(th => th.textContent.trim());
  const rows = [...doc.querySelectorAll('#moveTable tbody tr')].map(tr => [...tr.cells].map(cell => cell.textContent.trim()));
  const region = table && [table.parentElement.getAttribute('role'), table.parentElement.tabIndex,
    doc.getElementById(table.parentElement.getAttribute('aria-labelledby'))?.textContent];
  const text = doc.getElementById('resultArea').textContent.replace(/\s+/g, ' ');
  dom.window.close();
  return { rows, text, headers, rowHeaders, region };
}

test('long BTC example: moves, your exit and break-even after fees (checked in Python)', () => {
  const { rows, text, headers, rowHeaders, region } = run({ capital: '1000', entryPrice: '65000', exitPrice: '70000', feePercent: '0.1', tradeType: 'long' });
  const byLabel = Object.fromEntries(rows.map(r => [r[0], r.slice(1)]));
  assert.deepEqual(byLabel['−50%'], ['$32,500.00', '−$501.50', '−50.15%']);
  assert.deepEqual(byLabel['+10%'], ['$71,500.00', '+$97.90', '+9.79%']);
  assert.deepEqual(byLabel['+100%'], ['$130,000.00', '+$997.00', '+99.70%']);
  assert.deepEqual(byLabel['Your exit'], ['$70,000.00', '+$74.85', '+7.48%']);
  assert.deepEqual(byLabel['Break-even'], ['$65,130.13', '$0.00', '0.00%']);
  assert.equal(rows.length, 10);
  assert.deepEqual(headers, ['Move','Exit price','Net P/L','ROI']);
  assert.deepEqual(rowHeaders, rows.map(r => r[0]));
  assert.deepEqual(region, ['region',0,'If the price moves']);
  const prices = rows.map(r => Number(r[1].replace(/[$,]/g, '')));
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b), 'rows sorted by price');
  assert.match(text, /Net Profit: \$74\.85/);
});

test('cheap coins keep their decimals instead of rounding to cents', () => {
  const { rows, text } = run({ capital: '500', entryPrice: '0.1234', exitPrice: '0.15', feePercent: '0.1', tradeType: 'long' });
  assert.match(text, /Break-even Price\s*\$0\.1236\b/);
  const be = rows.find(r => r[0] === 'Break-even');
  assert.equal(be[1], '$0.1236');
});

test('short that more than doubles warns that the loss exceeds the stake', () => {
  const { rows, text } = run({ capital: '500', entryPrice: '0.1234', exitPrice: '0.2468', feePercent: '0.1', tradeType: 'short' });
  assert.match(text, /loses more than the \$500\.00 you put in/);
  const exit = rows.find(r => r[0] === 'Your exit');
  assert.deepEqual(exit.slice(2), ['−$501.50', '−100.30%']);
});

test('errors show no table', () => {
  const { rows } = run({ capital: '', entryPrice: '100', exitPrice: '110', feePercent: '0', tradeType: 'long' });
  assert.equal(rows.length, 0);
});

function plan(values) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/crypto.html', runScripts: 'outside-only' });
  dom.window.eval(inline);
  const doc = dom.window.document;
  for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
  doc.getElementById('calculateBtn').click();
  const box = doc.getElementById('planCheck');
  const rows = box ? Object.fromEntries([...box.querySelectorAll('.plan-row')].map(r => [r.querySelector('dt').textContent, r.querySelector('dd').textContent])) : null;
  const notes = box ? [...box.querySelectorAll('.plan-warn')].map(n => n.textContent) : [];
  const clear = () => { doc.getElementById('clearBtn').click(); return [doc.getElementById('targetProfit').value, doc.getElementById('stopPrice').value, doc.getElementById('planCheck')]; };
  return { rows, notes, clear };
}

const btc = { capital: '1000', entryPrice: '65000', exitPrice: '70000', feePercent: '0.1', tradeType: 'long' };

test('plan check is hidden when target and stop are blank', () => {
  assert.equal(plan(btc).rows, null);
});

test('long plan check: exit for target, loss at stop, reward to risk (checked in Python)', () => {
  const { rows, clear } = plan({ ...btc, targetProfit: '150', stopPrice: '62000' });
  assert.match(rows['Exit price for +$150.00'], /^\$74,889\.89\+15\.22% from entry$/);
  assert.match(rows['Loss at stop'], /^−\$48\.11−4\.62% from entry, −4\.81% of the stake$/);
  assert.match(rows['Reward to risk'], /^1\.56 : 1/);
  assert.deepEqual(clear(), ['', '', null]);
});

test('short plan check and an unreachable short target', () => {
  const short = { ...btc, exitPrice: '60000', tradeType: 'short' };
  const { rows } = plan({ ...short, targetProfit: '150', stopPrice: '68000' });
  assert.match(rows['Exit price for +$150.00'], /^\$55,129\.87−15\.18% from entry$/);
  assert.match(rows['Loss at stop'], /^−\$48\.20/);
  assert.match(rows['Reward to risk'], /^1\.56 : 1/);
  const far = plan({ ...short, targetProfit: '1000' });
  assert.equal(Object.keys(far.rows).length, 0);
  assert.match(far.notes[0], /cannot make \$1,000\.00.*most it could make after fees is \$999\.00/);
});

test('stop on the wrong side or a non-positive target explains instead of calculating', () => {
  const { rows, notes } = plan({ ...btc, targetProfit: '-5', stopPrice: '66000' });
  assert.equal(Object.keys(rows).length, 0);
  assert.match(notes[0], /Target profit must be a number above 0/);
  assert.match(notes[1], /For a long the stop goes below the entry price of \$65,000\.00/);
  const losing = plan({ ...btc, exitPrice: '64000', stopPrice: '62000' });
  assert.ok(losing.rows['Loss at stop']);
  assert.ok(!losing.rows['Reward to risk']);
  assert.match(losing.notes[0], /needs an exit that ends in profit/);
});

test('unrepresentable main calculations and price-move rows do not render a result table', () => {
  for (const values of [
    { capital: '1e308', entryPrice: '1', exitPrice: '2' },
    { capital: '1e-300', entryPrice: '1e300', exitPrice: '1e300' },
    { capital: '1e308', entryPrice: '10', exitPrice: '10' },
    { capital: '1e-100', entryPrice: '1', exitPrice: '1e308' }
  ]) {
    const { rows, text } = run({ ...btc, ...values });
    assert.equal(rows.length, 0);
    assert.match(text, /supported calculation range/);
  }
});

test('unrepresentable optional target and stop show warnings without hiding the main result', () => {
  const target = { ...btc, targetProfit: '1e308' };
  const stop = { ...btc, capital: '1000000', entryPrice: '1', exitPrice: '0.9', tradeType: 'short', stopPrice: '1e308' };
  for (const [values, warning] of [[target, /Target profit exceeds/], [stop, /Stop price exceeds/]]) {
    const { rows, text } = run(values);
    assert.equal(rows.length, 10);
    assert.match(text, warning);
    assert.doesNotMatch(text, /NaN|∞|Infinity/);
    assert.equal(Object.keys(plan(values).rows).length, 0);
  }
});

test('price-move CSV matches the current table and excludes user-entered labels and plan fields', () => {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/crypto.html', runScripts: 'outside-only' });
  dom.window.eval(inline);
  const doc = dom.window.document;
  const set = (id, value) => { doc.getElementById(id).value = value; };
  const calculate = () => doc.getElementById('calculateBtn').click();
  const link = () => doc.getElementById('moveExport');
  const csv = () => decodeURIComponent(link().getAttribute('href').split(',').slice(1).join(','));
  assert.equal(link(), null);
  for (const [id, value] of Object.entries({ ...btc, coin: '=1+1', targetProfit: '159', stopPrice: '62000' })) set(id, value);
  calculate();
  assert.equal(link().download, 'fynx-crypto-price-moves.csv');
  const lines = csv().trim().split(/\r?\n/);
  assert.equal(lines.length, 11);
  assert.equal(lines[0], 'Scenario,Exit price (USD),Net P/L (USD),ROI (%)');
  assert.ok(lines.includes('Your exit,70000.00,74.85,7.48'));
  assert.ok(lines.includes('Break-even,65130.13,0.00,0.00'));
  assert.ok(lines.includes('Price move -50%,32500.00,-501.50,-50.15'));
  assert.ok(lines.includes('Price move 0%,65000.00,-2.00,-0.20'));
  assert.doesNotMatch(csv(), /=1\+1|62000|159/);
  set('exitPrice', '60000');
  doc.getElementById('exitPrice').dispatchEvent(new dom.window.Event('input'));
  assert.equal(link(), null);
  set('tradeType', 'short');
  calculate();
  assert.match(csv(), /Your exit,60000\.00,75\.00,7\.50/);
  set('entryPrice', '0.1234');
  set('exitPrice', '0.15');
  set('capital', '500');
  set('tradeType', 'long');
  calculate();
  assert.match(csv(), /Break-even,0\.1236,0\.00,0\.00/);
  set('capital', '');
  calculate();
  assert.equal(link(), null);
  set('capital', '500');
  calculate();
  assert.ok(link());
  doc.getElementById('clearBtn').click();
  assert.equal(link(), null);
  dom.window.close();
});

test('unchanged price exposes the round-trip fee drag for long and short positions', () => {
  for (const tradeType of ['long', 'short']) {
    const { rows } = run({ ...btc, tradeType });
    assert.deepEqual(rows.find(r => r[0] === '0% (unchanged)'), ['0% (unchanged)', '$65,000.00', '−$2.00', '−0.20%']);
    const flat = run({ ...btc, tradeType, feePercent: '0', exitPrice: btc.entryPrice }).rows;
    assert.deepEqual(flat.find(r => r[0] === '0% (unchanged)'), ['0% (unchanged)', '$65,000.00', '$0.00', '0.00%']);
    assert.ok(flat.some(r => r[0] === 'Your exit'));
    assert.ok(flat.some(r => r[0] === 'Break-even'));
  }
});

const feeInputs = {capital:'1000',entryPrice:'100',exitPrice:'110',feePercent:'1',tradeType:'long'};
function feeDom(values = {}) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/crypto.html', runScripts: 'outside-only' });
  dom.window.eval(inline);
  const doc = dom.window.document;
  for (const [id, value] of Object.entries({...feeInputs,...values})) {
    const input = doc.getElementById(id);
    assert.ok(input, id);
    input.value = value;
  }
  doc.getElementById('calculateBtn').click();
  return { dom, doc };
}
function feeRows(doc) {
  return Object.fromEntries([...doc.querySelectorAll('#feeComparison .plan-row')].map(row => [
    row.querySelector('dt').textContent, row.querySelector('dd').textContent
  ]));
}
test('fee comparison holds long prices and quantity fixed and does not change the original CSV or share fields', () => {
  const base = feeDom();
  const comparison = feeDom({compareFeePercent:'0.5'});
  try {
    assert.equal(base.doc.getElementById('feeComparison'),null);
    assert.deepEqual(feeRows(comparison.doc),{
      'Total trading fees':'$21.00 → $10.50',
      'Net P/L':'$79.00 → $89.50',
      'Change in net P/L':'+$10.50'
    });
    for(const selector of ['.big-result','#moveExport']) {
      assert.equal(comparison.doc.querySelector(selector).outerHTML,base.doc.querySelector(selector).outerHTML);
    }
    assert.equal(comparison.doc.getElementById('shareScenarioBtn').dataset.scenarioFields, 'capital,entryPrice,exitPrice,feePercent,tradeType,targetProfit,stopPrice');
  } finally { base.dom.window.close(); comparison.dom.window.close(); }
});
test('higher fees lower net P/L for a short; zero is a valid comparison', () => {
  const short = feeDom({tradeType:'short',exitPrice:'90',compareFeePercent:'2'});
  const zero = feeDom({compareFeePercent:'0'});
  try {
    assert.deepEqual(feeRows(short.doc),{
      'Total trading fees':'$19.00 → $38.00',
      'Net P/L':'$81.00 → $62.00',
      'Change in net P/L':'−$19.00'
    });
    assert.equal(feeRows(zero.doc)['Change in net P/L'],'+$21.00');
  } finally { short.dom.window.close(); zero.dom.window.close(); }
});
test('invalid optional fees preserve the original result, and Clear removes the comparison', () => {
  for(const compareFeePercent of ['-1','100']) {
    const {dom,doc}=feeDom({compareFeePercent});
    try {
      assert.match(doc.querySelector('#feeComparison').textContent,/between 0% and less than 100%/);
      assert.equal(doc.querySelector('.big-result').textContent,'Net Profit: $79.00');
      assert.ok(doc.querySelector('#moveExport'));
      doc.getElementById('clearBtn').click();
      assert.equal(doc.getElementById('compareFeePercent').value,'');
      assert.equal(doc.querySelector('#feeComparison'),null);
    } finally {dom.window.close();}
  }
});
test('tiny changes are not silently called zero, and equal fees stay neutral', () => {
  const tiny=feeDom({compareFeePercent:'0.99999999'});
  const equal=feeDom({compareFeePercent:'1'});
  try {
    assert.equal(feeRows(tiny.doc)['Change in net P/L'],'Increase under $0.01');
    assert.equal(feeRows(equal.doc)['Change in net P/L'],'$0.00');
  } finally {tiny.dom.window.close();equal.dom.window.close();}
});
