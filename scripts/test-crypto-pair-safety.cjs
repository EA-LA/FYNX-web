'use strict';
// Exercise the real inline crypto calculator against a DOM; no live market feed is used.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const page = readFileSync(join(__dirname, '..', 'tools', 'crypto.html'), 'utf8');
const inline = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .find(source => source.includes('function calculateCryptoTrade()'));

assert.ok(inline, 'The actual crypto calculator script must exist');

function calculate(overrides = {}, badFields = []) {
  const dom = new JSDOM(page, {
    url: 'https://www.fynxfinanceworld.com/tools/crypto.html',
    runScripts: 'outside-only',
  });
  dom.window.eval(inline);
  const doc = dom.window.document;
  const values = {
    coin: 'BTC / USDT', capital: '1000', entryPrice: '100',
    exitPrice: '110', feePercent: '0', tradeType: 'long',
    ...overrides,
  };
  for (const [id, value] of Object.entries(values)) {
    assert.ok(doc.getElementById(id), 'Missing field: ' + id);
    doc.getElementById(id).value = value;
  }
  // JSDOM cannot type an incomplete native number (e.g. 1e); model its validity state.
  for (const id of badFields) {
    const field = doc.getElementById(id);
    field.value = '';
    Object.defineProperty(field, 'validity', { configurable: true, value: { badInput: true } });
  }
  doc.getElementById('calculateBtn').click();
  return dom;
}

test('ordinary pair displays with unchanged long-trade result', () => {
  const dom = calculate();
  const doc = dom.window.document;
  assert.match(doc.getElementById('resultArea').textContent, /Pair:\s*BTC \/ USDT/);
  assert.match(doc.querySelector('.big-result').textContent, /Net Profit:\s*\$100\.00/);
  assert.match(doc.getElementById('resultArea').textContent, /ROI:\s*10\.00%/);
  dom.window.close();
});

test('user-entered IMG markup is displayed literally, never as an image', () => {
  const attack = '<img src=x onerror="window.fynxInjected=true">';
  const dom = calculate({ coin: attack });
  const doc = dom.window.document;
  assert.equal(doc.querySelector('#resultArea img'), null);
  assert.match(doc.getElementById('resultArea').textContent, /<img src=x onerror=/);
  assert.equal(dom.window.fynxInjected, undefined);
  dom.window.close();
});

test('user-entered SVG markup never creates active DOM nodes', () => {
  const dom = calculate({ coin: '<svg onload=alert(1)></svg>' });
  assert.equal(dom.window.document.querySelector('#resultArea svg'), null);
  assert.match(dom.window.document.getElementById('resultArea').textContent, /<svg onload=/);
  dom.window.close();
});

test('ampersands, angles, and quotes retain their text meaning', () => {
  const raw = 'ETH & "AVAX" <spot> - it\'s a test';
  const dom = calculate({ coin: raw });
  const doc = dom.window.document;
  const pair = [...doc.querySelectorAll('#resultArea .result-line')]
    .find(row => row.textContent.startsWith('Pair:'));
  assert.ok(pair);
  assert.equal(pair.textContent, 'Pair: ' + raw);
  assert.match(pair.innerHTML, /&amp;/);
  assert.match(pair.innerHTML, /&lt;spot&gt;/);
  assert.equal(pair.querySelector('spot'), null);
  dom.window.close();
});

test('normal short-trade result remains unchanged', () => {
  const dom = calculate({ tradeType: 'short', exitPrice: '90' });
  assert.match(dom.window.document.querySelector('.big-result').textContent, /Net Profit:\s*\$100\.00/);
  dom.window.close();
});

test('invalid numeric values show the existing validation message', () => {
  const dom = calculate({ capital: 'invalid', coin: '<img src=x>' });
  const doc = dom.window.document;
  assert.match(doc.getElementById('resultArea').textContent, /Please fill in all numeric fields/);
  assert.equal(doc.querySelector('#resultArea img'), null);
  dom.window.close();
});

test('Clear restores blank state and deletes input', () => {
  const dom = calculate({ coin: 'SOL/USDT' });
  const doc = dom.window.document;
  doc.getElementById('clearBtn').click();
  assert.equal(doc.getElementById('coin').value, '');
  assert.equal(doc.getElementById('resultArea').textContent.trim(),
    'Your crypto trade result will appear here.');
  dom.window.close();
});

test('editing a crypto scenario removes the prior result until it is recalculated', () => {
  // Mix input and change events: mobile/select controls do not all commit the same way.
  for (const [id, value, event] of [
    ['coin', 'ETH / USDT', 'input'],
    ['capital', '1500', 'input'],
    ['entryPrice', '101', 'input'],
    ['exitPrice', '90', 'input'],
    ['feePercent', '0.2', 'change'],
    ['tradeType', 'short', 'change'],
    ['targetProfit', '75', 'input'],
    ['stopPrice', '92', 'input'],
  ]) {
    const dom = calculate({ targetProfit: '50', stopPrice: '95' });
    try {
      const { window } = dom;
      const doc = window.document;
      const result = doc.getElementById('resultArea');
      const field = doc.getElementById(id);
      assert.match(result.textContent, /Net Profit:\s*\$100\.00/);
      assert.ok(doc.getElementById('moveTable'));
      assert.ok(doc.getElementById('planCheck'));
      field.focus();
      field.value = value;
      field.dispatchEvent(new window.Event(event, { bubbles: true }));
      assert.match(result.textContent, /Inputs changed.*Calculate/i, id + ' marks the result as pending');
      assert.equal(doc.querySelector('.big-result'), null, id + ' removes the old profit/loss');
      assert.equal(doc.getElementById('moveTable'), null, id + ' removes the old price table');
      assert.equal(doc.getElementById('planCheck'), null, id + ' removes the old plan check');
      assert.equal(doc.activeElement, field, id + ' keeps focus on the edited control');
      if (id === 'exitPrice') {
        field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        assert.match(result.textContent, /Net Loss:\s*\$100\.00/, 'Enter calculates using the edited exit');
      }
      if (id === 'tradeType') {
        doc.getElementById('calculateBtn').click();
        assert.match(result.textContent, /Net Loss:\s*\$100\.00/, 'button calculates using the new direction');
      }
    } finally {
      dom.window.close();
    }
  }
});

test('initial edits do not claim an old result, and Clear resets pending text', () => {
  const dom = calculate();
  try {
    const { window } = dom;
    const doc = window.document;
    const entry = doc.getElementById('entryPrice');
    const clear = doc.getElementById('clearBtn');
    const result = doc.getElementById('resultArea');
    const edit = value => {
      entry.value = value;
      entry.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    edit('99');
    assert.match(result.textContent, /Inputs changed/);
    clear.click();
    edit('95');
    assert.equal(result.textContent, 'Your crypto trade result will appear here.');
  } finally {
    dom.window.close();
  }
});

test('native change after Enter keeps the calculation for unchanged committed values', () => {
  const dom = calculate({ targetProfit: '50', stopPrice: '95' });
  try {
    const { window } = dom;
    const doc = window.document;
    const exit = doc.getElementById('exitPrice');
    const result = doc.getElementById('resultArea');
    exit.focus();
    exit.value = '120';
    exit.dispatchEvent(new window.Event('input', { bubbles: true }));
    exit.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.match(result.textContent, /Net Profit:\s*\$200\.00/);
    exit.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(result.textContent, /Net Profit:\s*\$200\.00/);
    assert.ok(doc.getElementById('moveTable'));
    assert.ok(doc.getElementById('planCheck'));

    exit.value = '90';
    exit.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(result.textContent, /Inputs changed/);
    assert.equal(doc.getElementById('moveTable'), null);
    assert.equal(doc.getElementById('planCheck'), null);
  } finally {
    dom.window.close();
  }
});

test('incomplete fee is not silently treated as zero; correction recovers', () => {
  const dom = calculate({}, ['feePercent']);
  try {
    const doc = dom.window.document;
    assert.match(doc.getElementById('resultArea').textContent, /Please fill in all numeric fields/);
    assert.equal(doc.getElementById('moveTable'), null);
    const fee = doc.getElementById('feePercent');
    delete fee.validity;
    fee.value = '0.1';
    doc.getElementById('calculateBtn').click();
    assert.match(doc.querySelector('.big-result').textContent, /Net Profit:\s*\$97\.90/);
    fee.value = '';
    doc.getElementById('calculateBtn').click();
    assert.match(doc.querySelector('.big-result').textContent, /Net Profit:\s*\$100\.00/);
  } finally { dom.window.close(); }
});

test('incomplete optional plan fields show warnings without hiding valid plan rows', () => {
  for (const [badFields, values, messages, validRow] of [
    [['targetProfit'], { stopPrice: '95' }, ['Target profit'], 'Loss at stop'],
    [['stopPrice'], { targetProfit: '50' }, ['Stop price'], 'Exit price for'],
    [['targetProfit', 'stopPrice'], {}, ['Target profit', 'Stop price'], null],
  ]) {
    const dom = calculate(values, badFields);
    try {
      const doc = dom.window.document;
      const plan = doc.getElementById('planCheck');
      assert.ok(plan);
      for (const message of messages) {
        assert.ok([...plan.querySelectorAll('.plan-warn')].some(n => n.textContent.startsWith(message)));
      }
      if (validRow) assert.ok([...plan.querySelectorAll('dt')].some(n => n.textContent.startsWith(validRow)));
      else assert.equal(plan.querySelector('dl'), null);
      assert.ok(doc.getElementById('moveTable'), 'valid core calculation stays available');
    } finally { dom.window.close(); }
  }
});

test('truly blank optional plan fields still leave the plan hidden', () => {
  const dom = calculate();
  try {
    assert.equal(dom.window.document.getElementById('planCheck'), null);
  } finally { dom.window.close(); }
});
