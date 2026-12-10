'use strict';
// Pip calculator "What a move is worth" table and risk fit, run against the real inline script.
// Expected values come from an independent Python calculation (site-qa run 98).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const page = readFileSync(join(__dirname, '..', 'tools', 'pip.html'), 'utf8');
const inline = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .find(source => source.includes('function renderMoves('));
assert.ok(inline, 'The pip calculator script must exist');

function open(locale = 'en-US') {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/pip.html', runScripts: 'outside-only' });
  Object.defineProperty(dom.window.navigator, 'language', {value: locale});
  dom.window.eval(inline);
  return dom;
}
function set(dom, values) {
  const doc = dom.window.document;
  for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
}
function read(dom) {
  const doc = dom.window.document;
  return {
    shown: doc.getElementById('resultsBox').style.display !== 'none',
    your: doc.getElementById('yourOut').textContent,
    error: doc.getElementById('error').textContent,
    rows: [...doc.querySelectorAll('#pipMoveTable tbody tr')].map(tr => [...tr.cells].map(td => td.textContent)),
    yours: [...doc.querySelectorAll('#pipMoveTable tbody tr.pm-yours')].map(tr => tr.cells[0].textContent),
    risk: doc.getElementById('riskOut').hidden ? null : doc.getElementById('riskOut').textContent,
  };
}
function calc(values) {
  const dom = open();
  set(dom, values);
  dom.window.document.getElementById('calcBtn').click();
  const out = read(dom);
  dom.window.close();
  return out;
}

test('0.5 lots EURUSD: move table, your 25-pip move and the risk fit', () => {
  const r = calc({ price: '1', lots: '0.5', pipIncrement: '0.0001', pipMove: '25', riskAmount: '100' });
  assert.equal(r.your, '5.00 USD');
  assert.deepEqual(r.rows.map(row => row[0]), ['1 pip', '5 pips', '10 pips', '20 pips', '25 pips (yours)', '50 pips', '100 pips']);
  const by = Object.fromEntries(r.rows.map(row => [row[0], row.slice(1)]));
  assert.deepEqual(by['1 pip'], ['0.0001', '5.00']);
  assert.deepEqual(by['25 pips (yours)'], ['0.0025', '125.00']);
  assert.deepEqual(by['100 pips'], ['0.0100', '500.00']);
  assert.match(r.risk, /At 0\.5 lots, 100\.00 USD covers a stop of 20 pips \(price distance 0\.0020\)\./);
  assert.match(r.risk, /For a 25-pip stop, 100\.00 USD allows 0\.40 lots \(rounded down to 0\.01\), losing 100\.00 USD at the stop\./);
});

test('JPY pair with a typed conversion rate rounds sizes down', () => {
  const r = calc({ price: '0.0066667', lots: '1', pipIncrement: '0.01', pipMove: '30', riskAmount: '100' });
  assert.equal(r.your, '6.67 USD');
  const by = Object.fromEntries(r.rows.map(row => [row[0], row.slice(1)]));
  assert.deepEqual(by['30 pips (yours)'], ['0.30', '200.00']);
  assert.deepEqual(by['10 pips'], ['0.10', '66.67']);
  assert.match(r.risk, /covers a stop of 14\.9 pips \(price distance 0\.149\)/);
  assert.match(r.risk, /allows 0\.49 lots .* losing 98\.00 USD/);
});

test('fractional move and an amount too small for 0.01 lots', () => {
  let r = calc({ price: '1', lots: '0.03', pipMove: '37.5', riskAmount: '50' });
  assert.deepEqual(r.yours, ['37.5 pips (yours)']);
  assert.deepEqual(r.rows.find(row => row[0].startsWith('37.5'))[1], '0.00375');
  assert.match(r.risk, /covers a stop of 166\.6 pips/);
  assert.match(r.risk, /allows 0\.13 lots .* losing 48\.75 USD/);
  r = calc({ price: '1', lots: '1', pipMove: '500', riskAmount: '40' });
  assert.match(r.risk, /less than the smallest 0\.01 lot would lose \(50\.00 USD\)/);
});

test('optional fields: blank is fine, bad values explain themselves', () => {
  let r = calc({ price: '1', lots: '1', pipMove: '', riskAmount: '' });
  assert.equal(r.rows.length, 6);
  assert.equal(r.risk, null);
  r = calc({ price: '1', lots: '1', pipMove: '-5' });
  assert.equal(r.shown, false);
  assert.match(r.error, /positive pip move, or leave it blank/);
  r = calc({ price: '1', lots: '0' });
  assert.match(r.error, /positive number of lots/);
});

test('result follows the inputs after the first Calculate (no stale numbers)', () => {
  const dom = open();
  const doc = dom.window.document;
  set(dom, { price: '1', lots: '1' });
  doc.getElementById('calcBtn').click();
  assert.equal(read(dom).your, '10.00 USD');
  const lots = doc.getElementById('lots');
  lots.value = '2';
  lots.dispatchEvent(new dom.window.Event('input'));
  assert.equal(read(dom).your, '20.00 USD');
  const size = doc.getElementById('pipIncrement');
  size.value = '0.01';
  size.dispatchEvent(new dom.window.Event('change'));
  assert.equal(read(dom).your, '2000.00 USD');
  lots.value = '';
  lots.dispatchEvent(new dom.window.Event('input'));
  assert.equal(read(dom).shown, false, 'an emptied field hides the old result');
  doc.getElementById('clearBtn').click();
  lots.value = '3';
  lots.dispatchEvent(new dom.window.Event('input'));
  assert.equal(read(dom).shown, false, 'after Clear nothing calculates until Calculate');
  dom.window.close();
});

function delayedRates(t) {
  const dom = open();
  t.after(() => dom.window.close());
  const {window:w} = dom, doc = w.document;
  const get = id => doc.getElementById(id), requests = [];
  w.AbortSignal.timeout = () => new w.AbortController().signal;
  w.fetch = url => new Promise((resolve, reject) => requests.push({url: new URL(url), resolve, reject}));
  const edit = (id, value, type = 'input') => {
    get(id).value = value;
    get(id).dispatchEvent(new w.Event(type, {bubbles: true}));
  };
  const success = async (index, rate) => {
    const r = requests[index], curr = r.url.searchParams.get('symbols');
    r.resolve({ok: true, json: async () => ({base: r.url.searchParams.get('base'), date: new Date().toISOString().slice(0, 10), rates: {[curr]:rate}})});
    await new Promise(setImmediate);
  };
  return {dom, get, requests, edit, success};
}

test('pending reference rate hides old output, and a typed broker rate wins over a late success', async t => {
  const f = delayedRates(t);
  f.get('calcBtn').click();
  assert.equal(read(f.dom).your, '10.00 USD');
  f.edit('accountCcy', 'EUR', 'change');
  assert.equal(f.requests.length, 1);
  assert.equal(f.get('price').value, '');
  assert.equal(read(f.dom).shown, false, 'last USD result is no longer presented under the EUR selection');
  f.edit('price', '0.8');
  assert.equal(read(f.dom).your, '8.00 EUR');
  assert.match(f.get('noteOut').textContent, /entered manually/);
  await f.success(0, 0.9);
  assert.equal(f.get('price').value, '0.8');
  assert.equal(read(f.dom).your, '8.00 EUR');
  assert.match(f.get('rateStatus').textContent, /Manual rate/);
});

test('a late failure cannot clear a typed broker rate, including when the prior rate mode was manual', async t => {
  const f = delayedRates(t);
  f.edit('price', '0.95');
  f.edit('accountCcy', 'GBP', 'change');
  f.edit('price', '0.7');
  f.get('calcBtn').click();
  f.requests[0].reject(Error('Synthetic reference outage'));
  await new Promise(setImmediate);
  assert.equal(f.get('price').value, '0.7');
  assert.equal(read(f.dom).your, '7.00 GBP');
  assert.match(f.get('rateStatus').textContent, /Manual rate/);
});

test('Clear does not assume parity: cross-currency restarts the lookup; matching currency keeps exact parity', async t => {
  const f = delayedRates(t);
  f.edit('accountCcy', 'EUR', 'change');
  f.get('clearBtn').click();
  assert.equal(f.requests.length, 2);
  assert.equal(f.get('price').value, '');
  assert.equal(read(f.dom).shown, false);
  await f.success(0, 0.75);
  assert.equal(f.get('price').value, '', 'pre-Clear request cannot write into a blank field');
  await f.success(1, 0.9);
  assert.equal(f.get('price').value, '0.9');
  assert.equal(read(f.dom).shown, false, 'Clear restores an uncalculated state');
  f.get('calcBtn').click();
  assert.equal(read(f.dom).your, '9.00 EUR');
  assert.match(f.get('noteOut').textContent, /ECB daily reference rate/);
  f.edit('accountCcy', 'USD', 'change');
  f.get('clearBtn').click();
  assert.equal(f.requests.length, 2);
  assert.equal(f.get('price').value, '1');
  assert.match(f.get('rateStatus').textContent, /exactly 1/);
  f.edit('pair', 'custom', 'change');
  f.get('clearBtn').click();
  assert.equal(f.get('price').value, '');
  assert.equal(f.requests.length, 2);
});


test('decimal comma edits keep their scale, do not rewrite the field, and export a dot decimal', async t => {
  const dom = open('es-ES'); t.after(() => dom.window.close());
  const doc = dom.window.document;
  const edit = (id, text) => {
    const input = doc.getElementById(id);
    input.value = text;
    input.dispatchEvent(new dom.window.Event('input', {bubbles: true}));
    return input.value;
  };
  assert.equal(edit('lots', '0,10'), '0,10');
  doc.getElementById('calcBtn').click();
  assert.equal(read(dom).your, '1.00 USD');
  assert.equal(edit('lots', '0,25'), '0,25');
  assert.equal(read(dom).your, '2.50 USD');
  edit('price', '0,8');
  edit('pipMove', '3,5');
  edit('riskAmount', '25,5');
  const out = read(dom);
  assert.equal(out.your, '2.00 USD');
  assert.deepEqual(out.rows.find(row => row[0].startsWith('3.5')), ['3.5 pips (yours)', '0.00035', '7.00']);
  assert.match(out.risk, /25\.50 USD/);
  const pilot = await dom.window.fynxRiskPilot();
  assert.equal(pilot.input.lot_size, '0.25');
  assert.equal(pilot.input.quote_to_account_rate, '0.8');
  assert.equal(pilot.local, '2.00');
  edit('lots', '1,2,3');
  assert.equal(read(dom).shown, false);
  assert.match(read(dom).error, /positive number of lots/);
});

test('grouped dot and comma amounts stay readable without confusing decimal commas with thousands', t => {
  for (const [locale, typed, expected] of [
    ['en-US', '1,000', '10000.00 USD'],
    ['en-US', '1,000.25', '10002.50 USD'],
    ['en-US', '0,100', '1.00 USD'],
    ['es-ES', '1,000', '10.00 USD'],
    ['es-ES', '1.000,25', '10002.50 USD'],
    ['es-ES', '1 000,25', '10002.50 USD'],
    ['es-ES', '0.25', '2.50 USD'],
  ]) {
    const dom=open(locale); t.after(() => dom.window.close());
    const doc=dom.window.document,lots=doc.getElementById('lots');
    lots.value=typed; lots.dispatchEvent(new dom.window.Event('input', {bubbles:true}));
    doc.getElementById('calcBtn').click();
    assert.equal(read(dom).your, expected, locale + ': ' + typed);
  }
});

test('reference rates reject malformed numbers, future and impossible dates without stale output', async t => {
  const f = delayedRates(t);
  f.dom.window.Date.now = () => Date.UTC(2026, 11, 1, 14);
  f.get('calcBtn').click();
  assert.equal(read(f.dom).your, '10.00 USD');
  const cases = [
    {date:'2026-12-02', rates:{GBP:0.78}},
    {date:'2026-11-31', rates:{GBP:0.78}},
    {date:'2026-11-23', rates:{GBP:0.78}},
    {date:'2026-12-01', rates:{GBP:Infinity}},
    {date:'2026-12-01', rates:{GBP:true}},
    {date:'2026-12-01', rates:{GBP:[0.78]}},
    {date:'2026-12-01', rates:{GBP:'0.78'}},
    {date:'2026-12-01', rates:{GBP:0}},
    {date:'2026-12-01', rates:{GBP:-1}},
    {date:'2026-12-01', rates:{}},
    {rates:{GBP:0.78}},
  ];
  async function respond(payload) {
    f.edit('accountCcy', 'GBP', 'change');
    f.requests.at(-1).resolve({ok:true, json:async () => ({base:'USD', ...payload})});
    await new Promise(setImmediate);
  }
  for (const payload of cases) {
    await respond(payload);
    assert.equal(f.get('price').value, '');
    assert.equal(read(f.dom).shown, false);
    assert.match(f.get('rateStatus').textContent, /Enter your broker/);
  }
  await respond({date:'2026-11-30', rates:{GBP:0.78}});
  assert.equal(f.get('price').value, '0.78');
  assert.equal(read(f.dom).your, '7.80 GBP');
  assert.match(f.get('rateStatus').textContent, /observed 2026-11-30/);
  await respond({date:'2026-12-01', rates:{GBP:0.79}});
  assert.equal(read(f.dom).your, '7.90 GBP');
  assert.match(f.get('rateStatus').textContent, /observed 2026-12-01/);
});


test('reference rates must identify the requested quote currency as their base', async t => {
  const f = delayedRates(t);
  f.dom.window.Date.now = () => Date.UTC(2026, 11, 1, 14);
  f.get('calcBtn').click();
  const payload = {date:'2026-12-01', rates:{GBP:0.78}};
  for (const data of [payload, {...payload, base:'EUR'}, {...payload, base:['USD']}]) {
    f.edit('accountCcy', 'GBP', 'change');
    assert.equal(f.requests.at(-1).url.searchParams.get('base'), 'USD');
    f.requests.at(-1).resolve({ok:true, json:async () => data});
    await new Promise(setImmediate);
    assert.equal(f.get('price').value, '');
    assert.equal(read(f.dom).shown, false);
    assert.match(f.get('rateStatus').textContent, /Enter your broker/);
  }
  f.edit('accountCcy', 'GBP', 'change');
  f.requests.at(-1).resolve({ok:true, json:async () => ({...payload, base:'USD'})});
  await new Promise(setImmediate);
  assert.equal(f.get('price').value, '0.78');
  assert.equal(read(f.dom).your, '7.80 GBP');
  assert.match(f.get('rateStatus').textContent, /observed 2026-12-01/);
});

test('finite inputs cannot render overflowing or underflowed pip and risk results', () => {
  for (const values of [
    { price: '1e308' },
    { lots: '1e308' },
    { lots: '1e306' },
    { price: '5e-324', lots: '0.001' },
    { price: '1e-200', riskAmount: '1e200' },
    { riskAmount: '1e308', pipMove: '0.1' },
  ]) {
    const r = calc({ price: '1', lots: '1', pipIncrement: '0.0001', pipMove: '', riskAmount: '', ...values });
    assert.equal(r.shown, false, JSON.stringify(values));
    assert.match(r.error, /supported calculation range/);
    assert.equal(r.your, '—');
    assert.deepEqual(r.rows, []);
    assert.equal(r.risk, null);
  }
});

test('editing an overflowing input clears old output and normal inputs recover', t => {
  const dom = open(); t.after(() => dom.window.close());
  const doc = dom.window.document, lots = doc.getElementById('lots');
  set(dom, { price: '1', lots: '1', pipIncrement: '0.0001', pipMove: '25', riskAmount: '100' });
  doc.getElementById('calcBtn').click();
  assert.equal(read(dom).your, '10.00 USD');
  lots.value = '1e308';
  lots.dispatchEvent(new dom.window.Event('input'));
  assert.equal(read(dom).shown, false);
  assert.deepEqual(read(dom).rows, []);
  assert.equal(read(dom).risk, null);
  lots.value = '0.5';
  lots.dispatchEvent(new dom.window.Event('input'));
  assert.equal(read(dom).error, '');
  assert.equal(read(dom).your, '5.00 USD');
  assert.match(read(dom).risk, /covers a stop of 20 pips/);
});

test('moves CSV exports the current modeled table and blocks invalid or cleared results', async t => {
  const dom = open('es-ES'); t.after(() => dom.window.close());
  const {window:w} = dom, doc = w.document;
  const get = id => doc.getElementById(id);
  const downloads = [], revoked = [], clicked = [];
  w.URL.createObjectURL = blob => { downloads.push(blob); return 'blob:fixture'; };
  w.URL.revokeObjectURL = url => revoked.push(url);
  w.HTMLAnchorElement.prototype.click = function () { clicked.push(this.download); };
  const readCSV = blob => new Promise((resolve, reject) => {
    const reader = new w.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(blob);
  });
  const button = get('downloadMovesBtn');
  button.click();
  assert.equal(downloads.length, 0);
  set(dom, {price:'1', lots:'0,5', pipMove:'25', riskAmount:''});
  get('calcBtn').click();
  button.click();
  assert.equal(downloads[0].type, 'text/csv;charset=utf-8');
  assert.equal(clicked[0], 'fynx-pip-moves.csv');
  const csv = await readCSV(downloads[0]);
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 8);
  assert.equal(rows[0], 'Move (pips),Selected move,Price distance,Modeled value (before costs),Account currency,Lots,Quote-to-account rate');
  assert.ok(rows.includes('25,Yes,0.0025,125.00,USD,0.5,1'));
  assert.ok(rows.includes('100,No,0.0100,500.00,USD,0.5,1'));
  assert.equal(doc.querySelector('a[download="fynx-pip-moves.csv"]'), null);
  get('lots').value = '0,25';
  get('lots').dispatchEvent(new w.Event('input'));
  button.click();
  assert.match(await readCSV(downloads[1]), /25,Yes,0\.0025,62\.50,USD,0\.25,1/);
  get('lots').value = '';
  get('lots').dispatchEvent(new w.Event('input'));
  button.click();
  assert.equal(downloads.length, 2);
  get('clearBtn').click();
  button.click();
  assert.equal(downloads.length, 2);
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.deepEqual(revoked, ['blob:fixture', 'blob:fixture']);
});

test('Enter calculates without losing the field, and Clear focuses the rate', () => {
  const dom = open();
  try {
    const doc = dom.window.document, lots = doc.getElementById('lots');
    lots.value = '0.5';
    lots.focus();
    lots.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true}));
    assert.equal(read(dom).your, '5.00 USD');
    assert.equal(doc.activeElement, lots);
    doc.getElementById('clearBtn').dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true, detail:1}));
    assert.equal(read(dom).shown, false);
    assert.equal(doc.activeElement, doc.getElementById('price'));
  } finally { dom.window.close(); }
});

test('activating Calculate keeps button focus and visible validation feedback', () => {
  const dom = open();
  try {
    const doc = dom.window.document, calc = doc.getElementById('calcBtn');
    doc.getElementById('lots').value = '0';
    calc.focus();
    calc.click();
    assert.equal(doc.activeElement, calc);
    assert.match(read(dom).error, /positive number of lots/);
  } finally { dom.window.close(); }
});

test('a background tap can still dismiss an input without blurring controls', () => {
  const dom = open();
  try {
    const doc = dom.window.document, lots = doc.getElementById('lots'), calc = doc.getElementById('calcBtn');
    const backgroundTap = () => doc.getElementById('tapDismiss').dispatchEvent(
      new dom.window.MouseEvent('click', {bubbles:true, detail:1}));
    lots.focus();
    backgroundTap();
    assert.equal(doc.activeElement, doc.body);
    calc.focus();
    backgroundTap();
    assert.equal(doc.activeElement, calc);
  } finally { dom.window.close(); }
});

function distanceFixture(t,locale='en-US') {
  const dom=open(locale); t.after(()=>dom.window.close());
  const get=id=>dom.window.document.getElementById(id);
  const edit=(id,value,type='input')=>{
    const field=get(id);
    assert.ok(field,id);
    field.value=value;
    field.dispatchEvent(new dom.window.Event(type,{bubbles:true}));
  };
  return {get,edit,result:()=>get('pipDistanceOut').textContent};
}

test('price distance shows a signed fractional move without changing the main calculation',t=>{
  const f=distanceFixture(t);
  f.edit('pipMove','25'); f.get('calcBtn').click();
  f.edit('pipDistanceStart','1.10000'); f.edit('pipDistanceEnd','1.10253');
  assert.equal(f.result(),'25.3 pips up.');
  f.edit('pipDistanceEnd','1.09990'); assert.equal(f.result(),'1 pip down.');
  f.edit('pipDistanceEnd','1.10000001'); assert.equal(f.result(),'0.0001 pips up.');
  f.edit('pipDistanceEnd','1.10000000'); assert.equal(f.result(),'0 pips: prices match.');
  assert.equal(f.get('pipMove').value,'25');
  assert.match(f.get('pipMoveTable').textContent,/125|250/);
});

test('price distance follows the selected pip size and accepts comma-locale decimals',t=>{
  const f=distanceFixture(t,'es-ES');
  f.edit('pipDistanceStart','150,000'); f.edit('pipDistanceEnd','149,728');
  f.edit('pipIncrement','0.01','change'); assert.equal(f.result(),'27,2 pips down.');
  f.edit('pipIncrement','0.0001','change'); assert.equal(f.result(),'2720 pips down.');
});

test('price distance clears invalid or incomplete output and does not keep stale pair inputs',t=>{
  const f=distanceFixture(t);
  f.edit('pipDistanceStart','150'); f.edit('pipDistanceEnd','151');
  for (const val of ['0','1e3','149,728','20 000','1.000000001','-1']) {
    f.edit('pipDistanceEnd',val); assert.match(f.result(),/plain positive prices/);
  }
  f.edit('pipDistanceEnd',''); assert.match(f.result(),/Enter both prices/);
  f.edit('pipDistanceEnd','151'); f.edit('pair','custom','change');
  assert.equal(f.get('pipDistanceStart').value,'');
  assert.equal(f.get('pipDistanceEnd').value,'');
  assert.match(f.result(),/Enter both prices/);
  f.edit('pipDistanceStart','1.2'); f.edit('pipDistanceEnd','1.3');
  f.get('clearBtn').click(); assert.match(f.result(),/Enter both prices/);
  assert.equal(f.get('pipDistanceStart').value,'');
  assert.equal(f.get('pipDistanceEnd').value,'');
});

test('Copy and Share fallback report actual clipboard success and clean up after failure', async t => {
  const dom = open(); t.after(() => dom.window.close());
  const {window:w} = dom, doc = w.document;
  doc.getElementById('calcBtn').click();
  const initialTextareas = doc.querySelectorAll('textarea').length;
  Object.defineProperty(w.navigator, 'share', {configurable: true, value: undefined});
  for (const mode of ['modern', 'legacy-success', 'legacy-false', 'legacy-throw', 'unavailable']) {
    for (const action of ['copyBtn', 'shareBtn']) {
      const calls = [];
      Object.defineProperty(w.navigator, 'clipboard', {configurable: true, value:
        mode === 'unavailable' ? undefined : {writeText: async text => {
          calls.push(['modern', text]);
          if (mode !== 'modern') throw Error('Clipboard permission denied');
        }}
      });
      doc.execCommand = mode === 'unavailable' ? undefined : command => {
        assert.equal(command, 'copy');
        calls.push(['legacy', doc.activeElement.value]);
        if (mode === 'legacy-throw') throw Error('Legacy clipboard blocked');
        return mode === 'legacy-success';
      };
      const button = doc.getElementById(action);
      button.focus();
      button.click();
      await new Promise(setImmediate);
      const succeeded = mode === 'modern' || mode === 'legacy-success';
      const expected = succeeded ? (action === 'shareBtn' ? 'Share not supported — copied' : 'Copied') : 'Copy failed';
      assert.equal(doc.getElementById('toast').textContent, expected, mode + ':' + action);
      assert.equal(doc.activeElement, button);
      assert.equal(doc.querySelectorAll('textarea').length, initialTextareas);
      assert.deepEqual(calls.map(call => call[0]), mode === 'modern' ? ['modern'] : mode === 'unavailable' ? [] : ['modern', 'legacy']);
      for (const [, text] of calls) {
        assert.match(text, /FYNX • Pip Calculator/);
        assert.match(text, /Pip value \(your lots\)/);
        assert.equal(text, calls[0][1]);
      }
    }
  }
});
