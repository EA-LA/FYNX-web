'use strict';
// Margin calculator "How far can price move against you?" card, run against the real inline script.
// Expected values checked independently in Python (run 90).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const page = readFileSync(join(__dirname, '..', 'tools', 'margin.html'), 'utf8');
const inline = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .find(source => source.includes('function calculateMargin()'));
assert.ok(inline, 'The margin calculator script must exist');

function run(values) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/margin.html', runScripts: 'outside-only' });
  dom.window.eval(inline);
  const doc = dom.window.document;
  for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
  doc.getElementById('calculateBtn').click();
  const rows = [...doc.querySelectorAll('#roomTable tbody tr')].map(tr => [...tr.cells].map(td => {
    const cell = td.cloneNode(true);
    cell.querySelectorAll('.room-sub').forEach(n => n.remove());
    return cell.textContent.trim();
  }));
  const lots = doc.getElementById('roomLots').textContent.replace(/\s+/g, ' ');
  const hidden = doc.getElementById('roomCard').hidden;
  dom.window.close();
  return { rows, lots, hidden };
}

test('EURUSD default: pips to margin call, stop-out and zero; max lots', () => {
  const { rows, lots, hidden } = run({});
  assert.equal(hidden, false);
  assert.deepEqual(rows, [
    ['100%', '$4,166.67', '83.3', '1.09167', '1.10833'],
    ['50%', '$2,083.33', '291.7', '1.07083', '1.12917'],
    ['0%', '$0.00', '500.0', '1.05000', '1.15000'],
  ]);
  assert.match(lots, /free margin opens \(100% level\): 1\.22 lots/);
  assert.match(lots, /300% or more: 0\.31 lots/);
  assert.match(lots, /Margin per lot at this price and leverage: \$3,666\.67/);
});

test('USD-base JPY pair uses 0.01 pips and 3 decimals', () => {
  const { rows, lots } = run({ pairType: 'usdBase', accountBalance: '10000', lotSize: '2', entryPrice: '150.25', leverage: '100', pipSize: '0.01', usedMarginExisting: '0' });
  assert.deepEqual(rows.map(r => r.slice(2)), [
    ['601.0', '144.240', '156.260'],
    ['676.1', '143.489', '157.011'],
    ['751.3', '142.738', '157.763'], // exactly 751.25 pips; display rounds half up,
  ]);
  assert.match(lots, /100% level\): 10\.00 lots/);
  assert.match(lots, /300% or more: 3\.33 lots/);
});

test('a trade that opens below margin call says so instead of showing a distance', () => {
  const { rows, lots } = run({ accountBalance: '1000', usedMarginExisting: '0' });
  assert.match(rows[0][2], /Already below this level/);
  assert.match(rows[1][2], /Already below this level/);
  assert.deepEqual(rows[2].slice(2), ['100.0', '1.09000', '1.11000']);
  assert.match(lots, /100% level\): 0\.27 lots/);
});

test('invalid inputs hide the card', () => {
  const { hidden } = run({ leverage: '0' });
  assert.equal(hidden, true);
});

test('native form submission uses existing calculation, validation and reset without navigating', () => {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/margin.html', runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const doc = window.document;
    const get = id => doc.getElementById(id);
    window.eval(inline);
    const calculate = get('calculateBtn'), form = calculate.form;
    assert.ok(form, 'Calculate must be a native form submit button');
    assert.equal(calculate.type, 'submit');
    assert.equal(get('lotSize').form, form, 'number fields can submit by Enter');
    assert.equal(get('resetBtn').type, 'button');
    assert.equal(get('shareScenarioBtn').type, 'button');

    let submissions = 0;
    form.addEventListener('submit', event => {
      submissions++;
      assert.equal(event.defaultPrevented, true, 'calculation must not navigate');
    });
    get('lotSize').value = '0.50';
    form.requestSubmit(calculate);
    assert.equal(get('requiredMarginValue').textContent, '$1,833.33');
    assert.equal(submissions, 1);
    get('leverage').value = '0';
    form.requestSubmit(calculate);
    assert.equal(get('requiredMarginValue').textContent, '—');
    assert.equal(get('roomCard').hidden, true);
    assert.equal(submissions, 2);
    get('resetBtn').click();
    assert.equal(get('requiredMarginValue').textContent, '$3,666.67');
    assert.equal(submissions, 2);
    get('lotSize').value = '0.25';
    calculate.click(); // Scenario-link restore invokes the same calculate button.
    assert.equal(get('requiredMarginValue').textContent, '$916.67');
    assert.equal(submissions, 3);
  } finally {
    dom.window.close();
  }
});

// Run 114: "Same trade, different leverage" table and stale-result guard.
// Expected values checked independently in Python decimal (run 114).
function runLev(values) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/margin.html', runScripts: 'outside-only' });
  dom.window.eval(inline);
  const doc = dom.window.document;
  for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
  doc.getElementById('calculateBtn').click();
  const rows = [...doc.querySelectorAll('#levTable tbody tr')].map(tr => [...tr.cells].map(td => td.textContent.trim()));
  const note = doc.getElementById('levNote').textContent;
  return { dom, doc, rows, note, hidden: doc.getElementById('levCard').hidden };
}

test('leverage table: EURUSD default, yours marked, 10:1 already below stop-out', () => {
  const { dom, rows, note, hidden } = runLev({});
  try {
    assert.equal(hidden, false);
    assert.deepEqual(rows, [
      ['10:1', '$11,000.00', '43%', 'Already below 50%', '-$6,500.00'],
      ['20:1', '$5,500.00', '83%', '200.0', '-$1,000.00'],
      ['30:1yours', '$3,666.67', '120%', '291.7', '$833.33'],
      ['50:1', '$2,200.00', '185%', '365.0', '$2,300.00'],
      // Preserve the existing display for the modeled 100:1 row.
      ['100:1', '$1,100.00', '312%', '420.0', '$3,400.00'],
      ['200:1', '$550.00', '476%', '447.5', '$3,950.00'],
      ['500:1', '$220.00', '694%', '464.0', '$4,280.00'],
    ]);
    assert.match(note, /One pip is worth \$10\.00 at every leverage/);
  } finally { dom.window.close(); }
});

test('leverage table: custom leverage is added in order; USD-base JPY pair', () => {
  const { dom, rows } = runLev({ pairType: 'usdBase', accountBalance: '10000', lotSize: '2', entryPrice: '150.25', leverage: '75', pipSize: '0.01', usedMarginExisting: '0' });
  try {
    assert.deepEqual(rows.map(r => r[0]), ['10:1', '20:1', '30:1', '50:1', '75:1yours', '100:1', '200:1', '500:1']);
    assert.deepEqual(rows[1].slice(1), ['$10,000.00', '100%', '375.6', '$0.00']);
    assert.deepEqual(rows[5].slice(1), ['$2,000.00', '500%', '676.1', '$8,000.00']);
    assert.deepEqual(rows[7].slice(1), ['$400.00', '2,500%', '736.2', '$9,600.00']);
  } finally { dom.window.close(); }
});

test('editing any input clears the old result until Calculate is pressed', () => {
  const { dom, doc } = runLev({});
  try {
    assert.equal(doc.getElementById('requiredMarginValue').textContent, '$3,666.67');
    const lev = doc.getElementById('leverage');
    lev.value = '50';
    lev.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(doc.getElementById('requiredMarginValue').textContent, '—');
    assert.equal(doc.getElementById('roomCard').hidden, true);
    assert.equal(doc.getElementById('levCard').hidden, true);
    assert.equal(doc.getElementById('statusTitle').textContent, 'Inputs changed');
    doc.getElementById('calculateBtn').click();
    assert.equal(doc.getElementById('requiredMarginValue').textContent, '$2,200.00');
    doc.getElementById('pairType').dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(doc.getElementById('requiredMarginValue').textContent, '—');
  } finally { dom.window.close(); }
});

test('out-of-range derived margin results clear the summary and both comparison cards', () => {
  const cases = [
    { lotSize: '1e308' }, // position units overflow
    { accountBalance: '1e308', leverage: '1e308', usedMarginExisting: '0' }, // margin level overflow
    { lotSize: '1e-300', contractSize: '1e-100' }, // position units underflow
  ];
  for (const values of cases) {
    const { dom, doc } = runLev(values);
    try {
      assert.equal(doc.getElementById('statusTitle').textContent, 'Calculation out of range');
      for (const id of ['requiredMarginValue', 'notionalValue', 'pipValueValue', 'totalUsedMarginValue', 'freeMarginValue', 'marginLevelValue']) {
        assert.equal(doc.getElementById(id).textContent, '—', id);
      }
      assert.equal(doc.getElementById('roomCard').hidden, true);
      assert.equal(doc.getElementById('levCard').hidden, true);
      doc.getElementById('resetBtn').click();
      assert.equal(doc.getElementById('requiredMarginValue').textContent, '$3,666.67');
      assert.equal(doc.getElementById('roomCard').hidden, false);
      assert.equal(doc.getElementById('levCard').hidden, false);
    } finally { dom.window.close(); }
  }
});

const scenarioSource = readFileSync(join(__dirname, '..', 'assets/js/scenario-link.js'), 'utf8');
async function openMargin(query = '') {
  const dom = new JSDOM(page, {url: 'https://www.fynxfinanceworld.com/tools/margin.html' + query, runScripts: 'outside-only'});
  const {window} = dom, get = id => window.document.getElementById(id), copied = [];
  Object.defineProperty(window.navigator, 'clipboard', {value: {writeText: async link => copied.push(link)}});
  window.eval(inline);
  window.eval(scenarioSource);
  if (window.document.readyState === 'loading') {
    await new Promise(resolve => window.document.addEventListener('DOMContentLoaded', resolve, {once: true}));
  }
  return {dom, window, get, copied};
}

test('an incomplete existing margin is not zero, shareable, or eligible for the API comparison', async () => {
  const {dom, window, get, copied} = await openMargin();
  try {
    const field = get('usedMarginExisting');
    // JSDOM does not implement native editing buffers. Chromium exposes this state after typing "1e".
    field.value = '';
    Object.defineProperty(field, 'validity', {configurable: true, value: {badInput: true}});
    get('marginInputs').requestSubmit(get('calculateBtn'));
    assert.equal(get('statusTitle').textContent, 'Invalid inputs');
    assert.match(get('statusDesc').textContent, /valid existing used margin/);
    for (const id of ['freeMarginValue', 'marginLevelValue', 'requiredMarginValue']) assert.equal(get(id).textContent, '—');
    assert.ok(get('roomCard').hidden && get('levCard').hidden);
    get('shareScenarioBtn').click();
    assert.deepEqual(copied, []);
    assert.match(window.document.querySelector('.scenario-link-status').textContent, /valid existing used margin/);
    await assert.rejects(window.fynxRiskPilot(), /Correct the margin inputs first/);
  } finally { dom.window.close(); }
});

test('shared Margin blanks roundtrip as explicit zero without changing old omitted links or initial defaults', async () => {
  const from = await openMargin();
  try {
    assert.equal(from.get('usedMarginExisting').value, '500', 'fresh form still opens with sample amount');
    from.get('usedMarginExisting').value = '';
    from.get('calculateBtn').click();
    assert.equal(from.get('freeMarginValue').textContent, '$1,333.33');
    assert.equal(from.get('marginLevelValue').textContent, '136.36%');
    from.get('shareScenarioBtn').click();
    assert.equal(from.get('usedMarginExisting').value, '', 'copy never changes the visible value');
    assert.equal(from.window.location.search, '', 'copy never exposes the inputs through navigation');
    const blank = new URL(from.copied[0]);
    assert.equal(blank.searchParams.get('usedMarginExisting'), '0');

    for (const existing of ['0', undefined, '1500']) {
      const url = new URL(blank);
      if (existing === undefined) url.searchParams.delete('usedMarginExisting');
      else url.searchParams.set('usedMarginExisting', existing);
      const to = await openMargin(url.search);
      try {
        const expect = existing === '1500' ? ['1500', '-$166.67', '96.77%'] : existing === '0'
          ? ['0', '$1,333.33', '136.36%'] : ['500', '$833.33', '120.00%'];
        assert.deepEqual([to.get('usedMarginExisting').value, to.get('freeMarginValue').textContent, to.get('marginLevelValue').textContent], expect);
      } finally { to.dom.window.close(); }
    }

    // The serializer's new normalization is opt-in; another page's blank still stays omitted.
    const other = new JSDOM('<form><input id="optional" type="number"><span><button type="button" data-scenario-fields="optional">Copy</button></span></form>',
      {url: 'https://www.fynxfinanceworld.com/tools/another.html', runScripts: 'outside-only'});
    const copied = [];
    try {
      Object.defineProperty(other.window.navigator, 'clipboard', {value: {writeText: async link => copied.push(link)}});
      other.window.eval(scenarioSource);
      if (other.window.document.readyState === 'loading') await new Promise(resolve => other.window.document.addEventListener('DOMContentLoaded', resolve, {once: true}));
      other.window.document.querySelector('button').click();
      assert.equal(new URL(copied[0]).searchParams.has('optional'), false);
    } finally { other.window.close(); }
  } finally { from.dom.window.close(); }
});


test('custom margin threshold uses the validated snapshot and leaves the standard rows unchanged', () => {
  const { dom, doc } = runLev({});
  try {
    const input = doc.getElementById('customMarginLevel');
    const output = doc.getElementById('customMarginResult');
    const rows = doc.querySelector('#roomTable tbody').innerHTML;
    const lev = doc.querySelector('#levTable tbody').innerHTML;
    const set = value => { input.value = value; input.dispatchEvent(new dom.window.Event('input')); };
    assert.equal(output.getAttribute('role'), 'status');
    assert.equal(input.form, null);
    assert.equal(output.textContent, '');
    set('80');
    assert.match(output.textContent, /\$3,333\.33.*166\.7 pips.*1\.08333.*1\.11667/);
    set('62.5');
    assert.match(output.textContent, /\$2,604\.17.*239\.6 pips/);
    set('150');
    assert.match(output.textContent, /Already at or below/);
    set('0');
    assert.match(output.textContent, /positive margin level/);
    set('-1');
    assert.match(output.textContent, /positive margin level/);
    set('1e308');
    assert.match(output.textContent, /outside the supported calculation range/);
    set('');
    assert.equal(output.textContent, '');
    assert.equal(doc.querySelector('#roomTable tbody').innerHTML, rows);
    assert.equal(doc.querySelector('#levTable tbody').innerHTML, lev);
    set('80');
    doc.getElementById('leverage').value = '50';
    doc.getElementById('leverage').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(output.textContent, '');
    assert.equal(doc.getElementById('roomCard').hidden, true);
    doc.getElementById('calculateBtn').click();
    assert.match(output.textContent, /\$2,160\.00.*284\.0 pips/);
    doc.getElementById('resetBtn').click();
    assert.equal(input.value, '');
    assert.equal(output.textContent, '');
  } finally { dom.window.close(); }
});

test('custom threshold supports JPY precision and rejects an incomplete number', () => {
  const { dom, doc } = runLev({ pairType: 'usdBase', accountBalance: '10000', lotSize: '2', entryPrice: '150.25', leverage: '100', pipSize: '0.01', usedMarginExisting: '0' });
  try {
    const input = doc.getElementById('customMarginLevel');
    const output = doc.getElementById('customMarginResult');
    input.value = '75'; input.dispatchEvent(new dom.window.Event('input'));
    assert.match(output.textContent, /\$1,500\.00.*638\.6 pips.*143\.864.*156\.636/);
    input.value = '';
    Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } });
    input.dispatchEvent(new dom.window.Event('input'));
    assert.match(output.textContent, /positive margin level/);
  } finally { dom.window.close(); }
});

test('adverse move estimates follow the last valid setup without changing opening metrics', async () => {
  const { dom, window, get, copied } = await openMargin();
  try {
    const input = get('adverseMovePips');
    const output = get('adverseMoveResult');
    const set = value => { input.value = value; input.dispatchEvent(new window.Event('input')); };
    assert.equal(input.form, null);
    assert.equal(output.getAttribute('role'), 'status');
    assert.equal(output.textContent, '');
    set('0');
    assert.match(output.textContent, /Modeled loss: \$0\.00.*Equity: \$5,000\.00.*Free margin: \$833\.33.*Margin level: 120\.00%/);
    set('25.5');
    assert.match(output.textContent, /Modeled loss: \$255\.00.*Equity: \$4,745\.00.*Free margin: \$578\.33.*Margin level: 113\.88%/);
    assert.equal(get('marginLevelValue').textContent, '120.00%');
    get('shareScenarioBtn').click();
    assert.equal(new URL(copied[0]).searchParams.has('adverseMovePips'), false);
    set('501');
    assert.match(output.textContent, /Equity: -\$10\.00.*Free margin: -\$4,176\.67.*Margin level: -0\.24%/);
    set('-5');
    assert.match(output.textContent, /zero or more/);
    set('1e308');
    assert.match(output.textContent, /outside the supported/);
    set('');
    assert.equal(output.textContent, '');
    set('10');
    get('leverage').value = '50';
    get('leverage').dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(output.textContent, '');
    assert.equal(get('roomCard').hidden, true);
    get('calculateBtn').click();
    assert.match(output.textContent, /Free margin: \$2,200\.00.*181\.48%/);
    get('resetBtn').click();
    assert.equal(input.value, '');
    assert.equal(output.textContent, '');
  } finally { dom.window.close(); }
});

test('adverse move uses the conversion basis and rejects incomplete numeric edits', () => {
  const { dom, doc } = runLev({ pairType: 'usdBase', accountBalance: '10000', lotSize: '2', entryPrice: '150.25', leverage: '100', pipSize: '0.01', usedMarginExisting: '0' });
  try {
    const input = doc.getElementById('adverseMovePips');
    const output = doc.getElementById('adverseMoveResult');
    input.value = '20';
    input.dispatchEvent(new dom.window.Event('input'));
    assert.match(output.textContent, /Modeled loss: \$266\.22.*Equity: \$9,733\.78.*Free margin: \$7,733\.78.*Margin level: 486\.69%/);
    input.value = '';
    Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } });
    input.dispatchEvent(new dom.window.Event('input'));
    assert.match(output.textContent, /zero or more/);
  } finally { dom.window.close(); }
});


test('leverage comparison downloads displayed numeric results and clears stale exports', () => {
  const { dom, doc } = runLev({});
  try {
    const box = doc.getElementById('levExport');
    const link = doc.getElementById('levExportLink');
    const read = () => decodeURIComponent(link.getAttribute('href').split(',')[1]).trim().split('\r\n');
    assert.equal(box.hidden, false);
    assert.equal(link.getAttribute('download'), 'fynx-margin-leverage-comparison.csv');
    assert.equal(read()[0], 'Leverage (ratio),Selected leverage,Margin needed (USD),Margin level (%),Pips to 50% stop-out,Status,Free margin after trade (USD)');
    assert.equal(read().length, 8);
    assert.equal(read()[1], '10,No,11000.00,43,,Already below 50%,-6500.00');
    assert.equal(read()[3], '30,Yes,3666.67,120,291.7,,833.33');
    const lev = doc.getElementById('leverage');
    lev.value = '75';
    lev.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(box.hidden, true);
    assert.equal(link.hasAttribute('href'), false);
    doc.getElementById('calculateBtn').click();
    assert.equal(box.hidden, false);
    assert.equal(read().length, 9);
    assert.equal(read().filter(row => row.includes(',Yes,')).length, 1);
    assert.match(read().find(row => row.includes(',Yes,')), /^75,Yes,/);
    lev.value = '0';
    doc.getElementById('calculateBtn').click();
    assert.equal(box.hidden, true);
    assert.equal(link.hasAttribute('href'), false);
    doc.getElementById('resetBtn').click();
    assert.equal(read()[3], '30,Yes,3666.67,120,291.7,,833.33');
  } finally { dom.window.close(); }
});


test('leverage comparison exposes remaining free margin and a named keyboard-scrollable region', () => {
  const { dom, doc, rows } = runLev({});
  try {
    const region = doc.getElementById('levTable').parentElement;
    assert.equal(region.tabIndex, 0);
    assert.equal(region.getAttribute('role'), 'region');
    assert.equal(region.getAttribute('aria-labelledby'), 'levTitle');
    assert.equal(region.getAttribute('aria-describedby'), 'levIntro');
    assert.match(doc.getElementById('levIntro').textContent, /Negative free margin/);
    assert.equal(doc.querySelector('#levTable thead th:last-child').textContent, 'Free margin after trade');
    assert.equal(rows.find(row => row[0].includes('yours')).at(-1), doc.getElementById('freeMarginValue').textContent);
  } finally { dom.window.close(); }
});

test('threshold table distinguishes zero pips of room from already below', () => {
  const base = { entryPrice: '1', leverage: '100', usedMarginExisting: '0' };
  const atCall = run({ ...base, accountBalance: '1000' });
  assert.deepEqual(atCall.rows[0], ['100%', '$1,000.00', '0.0', '1.00000', '1.00000']);
  assert.equal(atCall.rows[1][2], '50.0');
  const atStop = run({ ...base, accountBalance: '500' });
  assert.match(atStop.rows[0][2], /Already below/);
  assert.deepEqual(atStop.rows[1], ['50%', '$500.00', '0.0', '1.00000', '1.00000']);
  assert.match(run({ ...base, accountBalance: '499' }).rows[1][2], /Already below/);
  assert.equal(run({ ...base, accountBalance: '501' }).rows[1][2], '0.1');
});

test('exactly 50% is zero pips in the leverage comparison and CSV, not below', () => {
  const {dom,doc,rows} = runLev({ entryPrice: '1', leverage: '100', accountBalance: '500', usedMarginExisting: '0' });
  try {
    assert.equal(rows.find(row=>row[0]==='50:1')[3], 'Already below 50%');
    assert.deepEqual(rows.find(row=>row[0]==='100:1yours'), ['100:1yours', '$1,000.00', '50%', '0.0', '-$500.00']);
    assert.equal(rows.find(row=>row[0]==='200:1')[3], '25.0');
    const href = doc.getElementById('levExportLink').getAttribute('href');
    const csv = decodeURIComponent(href.split(',').slice(1).join(','));
    assert.match(csv, /^100,Yes,1000\.00,50,0\.0,,-500\.00\r?$/m);
    assert.match(csv, /^50,No,2000\.00,25,,Already below 50%,-1500\.00\r?$/m);
  } finally { dom.window.close(); }
});

test('leverage table and CSV do not round across the 50% and 100% boundaries', () => {
  for (const [balance, expected, belowStop, negativeFree] of [
    ['499', '49.9', true, true], ['499.99', '49.999', true, true],
    ['500', '50', false, true],
    ['500.01', '50.001', false, true], ['501', '50.1', false, true],
    ['999.99', '99.999', false, true], ['1000', '100', false, false],
    ['1000.01', '100.001', false, false],
  ]) {
    const {dom, doc, rows} = runLev({entryPrice: '1', leverage: '100', accountBalance: balance, usedMarginExisting: '0'});
    try {
      const selected = rows.find(row => row[0] === '100:1yours');
      assert.equal(selected[2], expected + '%', balance);
      assert.equal(selected[3] === 'Already below 50%', belowStop, balance);
      assert.equal(selected[4].startsWith('-'), negativeFree, balance);
      const url = doc.getElementById('levExportLink').getAttribute('href');
      const selectedCsv = decodeURIComponent(url.split(',')[1]).split('\r\n').find(line => line.startsWith('100,Yes,')).split(',');
      assert.equal(selectedCsv[3], expected, balance);
      assert.equal(selectedCsv[5] === 'Already below 50%', belowStop, balance);
    } finally { dom.window.close(); }
  }
});
