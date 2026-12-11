'use strict';
// ATR Stop "Size This Stop" card (run 96), run against the real inline script.
// Expected values checked independently in Python with Decimal (floor to the size step).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const page = readFileSync(join(__dirname, '..', 'tools', 'atr-stop.html'), 'utf8');
const inline = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .find(source => source.includes('function updateSize('));
assert.ok(inline, 'The ATR stop script must exist');

function run({ pair = 'EUR/USD', side = 'buy', entry = '1.1000', atr = '0.0040', mult = '1.5', balance = '', riskPct = '1', after = {} } = {}) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/atr-stop.html', runScripts: 'outside-only' });
  dom.window.eval(readFileSync(join(__dirname, '..', 'assets/js/atr-multiples.js'), 'utf8'));
  dom.window.eval(inline);
  const doc = dom.window.document;
  const set = (id, v) => { const el = doc.getElementById(id); el.value = v; el.dispatchEvent(new dom.window.Event('input')); };
  doc.getElementById('pair').value = pair;
  doc.querySelector(`#sideSeg button[data-side="${side}"]`).click();
  [...doc.querySelectorAll('#multChips button')].find(b => b.textContent.startsWith(mult + 'x')).click();
  set('entry', entry); set('atrValue', atr); set('balance', balance); set('riskPct', riskPct);
  for (const [id, value] of Object.entries(after)) set(id, value);
  const text = id => doc.getElementById(id).textContent;
  const out = {
    risk: text('riskAmtOut'), size: text('sizeOut'), loss: text('lossOut'),
    targets: ['t1Out', 't2Out', 't3Out'].map(text),
    multSizes: [...doc.querySelectorAll('#multBody tr')].map(tr => tr.cells[4].textContent),
    shown: !doc.getElementById('sizeRows').hidden, error: text('sizeError'), note: text('sizeNote'),
  };
  dom.window.close();
  return out;
}

test('EUR/USD buy: 1% of $10,000 at a 60-pip ATR stop is 0.16 lots', () => {
  const r = run({ balance: '10000' });
  assert.equal(r.shown, true);
  assert.equal(r.risk, '$100.00 (1%)');
  assert.equal(r.size, '0.16 lots (16,000 units)');
  assert.equal(r.loss, '$96.00');
  assert.deepEqual(r.targets, ['1.10600', '1.11200', '1.11800']);
});

test('USD/JPY sell converts yen to dollars at the entry price', () => {
  const r = run({ pair: 'USD/JPY', side: 'sell', entry: '150.000', atr: '0.80', mult: '2.0', balance: '5,000', riskPct: '2%' });
  assert.equal(r.size, '0.09 lots (9,000 units)');
  assert.equal(r.loss, '$96.00');
  assert.deepEqual(r.targets, ['148.400', '146.800', '145.200']);
});

test('gold uses 100 oz lots and BTC sizes in coins', () => {
  assert.equal(run({ pair: 'XAU/USD', entry: '2400', atr: '25', balance: '10000' }).size, '0.02 lots (2 oz)');
  const btc = run({ pair: 'BTC/USD', side: 'sell', entry: '65000', atr: '1500', mult: '2.0', balance: '2000' });
  assert.equal(btc.size, '0.0066 BTC');
  assert.equal(btc.loss, '$19.80');
  assert.deepEqual(btc.targets, ['62000.00', '59000.00', '56000.00']);
});

test('risk below the smallest size says so; bad inputs explain; blank balance shows targets only', () => {
  const small = run({ balance: '500' });
  assert.equal(small.size, 'Below 0.01 lots');
  assert.equal(small.loss, '$6.00 at 0.01 lots');
  assert.match(small.note, /would lose more than your \$5\.00 risk/);
  assert.match(run({ balance: '-5' }).error, /balance above 0/);
  assert.match(run({ balance: '1000', riskPct: '0' }).error, /more than 0%/);
  const blank = run();
  assert.equal(blank.shown, false);
  assert.deepEqual(blank.targets, ['1.10600', '1.11200', '1.11800']);
  assert.match(blank.note, /Enter your balance/);
  const shortBelowZero = run({ side: 'sell', entry: '10', atr: '3', mult: '1.0' });
  assert.deepEqual(shortBelowZero.targets, ['7.00000', '4.00000', '1.00000']);
  assert.deepEqual(run({ side: 'sell', entry: '10', atr: '4', mult: '1.0' }).targets.slice(2), ['below 0']);
});

test('malformed risk and balance formats cannot inflate sizes in either card', () => {
  for (const [id, invalids] of [
    ['riskPct', ['1,5', '0,5', '1 0', '%', '$2', '1%2']],
    ['balance', ['1,5', '10,00', '1,,000', '1 0', '$', '5000%', '1$2']]
  ]) {
    for (const invalid of invalids) {
      // Start with valid results, then edit one input to ensure stale sizes are hidden.
      const r = run({ balance: '10000', riskPct: '1', after: { [id]: invalid } });
      assert.equal(r.shown, false, id + ': ' + invalid);
      assert.match(r.error, id === 'balance' ? /account balance/ : /Risk per trade/);
      assert.equal(r.multSizes.length, 5);
      assert.ok(r.multSizes.every(value => value === '—'));
      assert.deepEqual(r.targets, ['1.10600', '1.11200', '1.11800']);
    }
  }
  const valid = run({ balance: '$10,000', riskPct: '1.5%' });
  assert.equal(valid.shown, true);
  assert.equal(valid.risk, '$150.00 (1.5%)');
  assert.equal(valid.size, '0.25 lots (25,000 units)');
  assert.equal(valid.multSizes[1], '0.25 lots');
  const blank = run({ balance: '10000', after: { balance: '' } });
  assert.equal(blank.shown, false);
  assert.equal(blank.error, '');
  assert.ok(blank.multSizes.every(value => value === '—'));
});

test('ATR trade fields explain invalid values and clear the message on recovery', () => {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/atr-stop.html', runScripts: 'outside-only' });
  try {
    const {window} = dom;
    window.eval(inline);
    const get = id => window.document.getElementById(id);
    const set = (id, value) => {
      const field = get(id);
      field.value = value;
      field.dispatchEvent(new window.Event('input'));
    };
    const error = get('errorBox');
    assert.equal(error.getAttribute('role'), 'status');
    assert.equal(error.getAttribute('aria-atomic'), 'true');
    assert.equal(error.textContent, '');
    set('entry', '');
    set('period', '0');
    assert.match(error.textContent, /entry price above zero/i);
    assert.match(error.textContent, /ATR period above zero/i);
    assert.equal(get('entry').getAttribute('aria-invalid'), 'true');
    assert.equal(get('period').getAttribute('aria-invalid'), 'true');
    assert.equal(get('atrValue').getAttribute('aria-invalid'), null);
    assert.equal(get('stopOut').textContent, '—');
    set('entry', '1.1');
    set('period', '14');
    set('atrValue', '-1');
    assert.match(error.textContent, /ATR value above zero/i);
    assert.equal(get('atrValue').getAttribute('aria-invalid'), 'true');
    set('atrValue', '1');
    assert.match(error.textContent, /buy stop would be zero or below/i);
    assert.match(error.textContent, /lower ATR value or multiple/i);
    assert.equal(get('atrValue').getAttribute('aria-invalid'), null);
    window.document.querySelector('#sideSeg [data-side="sell"]').click();
    assert.equal(error.textContent, '');
    assert.equal(get('stopOut').textContent, '2.60000');
    for (const id of ['entry','atrValue','period']) assert.equal(get(id).getAttribute('aria-invalid'), null);
  } finally { dom.window.close(); }
});
