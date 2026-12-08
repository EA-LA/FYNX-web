'use strict';
// [site-qa] run 115: Break-Even "Same trade, other spreads" table.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { spreadRows } = require('../assets/js/breakeven-spreads.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('EURUSD long, 1 lot, $10/pip, 1 pip spread, $7 commission (hand-worked)', () => {
  const rows = spreadRows({ type: 'buy', entry: 1.1, lot: 1, pipSize: 0.0001, pipValue: 10, commission: 7, spread: 1 });
  assert.deepEqual(rows.map((r) => r.spread), [0.2, 0.5, 1, 2, 3, 5, 10]);
  assert.deepEqual(rows.map((r) => r.yours), [false, false, true, false, false, false, false]);
  const expect = { 0.2: [9, 0.9, 1.10009, -8], 0.5: [12, 1.2, 1.10012, -5], 1: [17, 1.7, 1.10017, 0], 2: [27, 2.7, 1.10027, 10], 10: [107, 10.7, 1.10107, 90] };
  for (const r of rows) {
    if (!expect[r.spread]) continue;
    const [cost, pips, be, extra] = expect[r.spread];
    near(r.cost, cost); near(r.pips, pips); near(r.breakEven, be); near(r.extra, extra);
  }
});

test('your own spread is added once, in order, when it is not a preset', () => {
  const rows = spreadRows({ type: 'buy', entry: 1.1, lot: 1, pipSize: 0.0001, pipValue: 10, commission: 0, spread: 1.4 });
  assert.deepEqual(rows.map((r) => r.spread), [0.2, 0.5, 1, 1.4, 2, 3, 5, 10]);
  assert.equal(rows.filter((r) => r.yours).length, 1);
  near(rows[3].pips, 1.4);
});

test('USDJPY short, 2 lots, $6.67/pip, 1.5 pip spread, $14 commission', () => {
  const rows = spreadRows({ type: 'sell', entry: 150, lot: 2, pipSize: 0.01, pipValue: 6.67, commission: 14, spread: 1.5 });
  const three = rows.find((r) => r.spread === 3);
  // 3 x 6.67 x 2 = 40.02; + 14 = 54.02; / 13.34 = 4.04948 pips; 150 - 0.0404948 = 149.9595052
  near(three.cost, 54.02, 1e-9); near(three.pips, 54.02 / 13.34); near(three.breakEven, 150 - (54.02 / 13.34) * 0.01);
  near(three.extra, 1.5 * 13.34, 1e-9);
  assert.ok(three.breakEven < 150, 'short break-even is below entry');
});

test('invalid inputs give no rows; a short that would go below zero shows null', () => {
  assert.deepEqual(spreadRows({ type: 'buy', entry: 0, lot: 1, pipSize: 0.0001, pipValue: 10, commission: 7, spread: 1 }), []);
  assert.deepEqual(spreadRows({ type: 'buy', entry: 1.1, lot: 1, pipSize: 0.0001, pipValue: 10, commission: -1, spread: 1 }), []);
  assert.deepEqual(spreadRows({ type: 'buy', entry: 1.1, lot: 1, pipSize: 0.0001, pipValue: NaN, commission: 7, spread: 1 }), []);
  const rows = spreadRows({ type: 'sell', entry: 0.0005, lot: 1, pipSize: 0.0001, pipValue: 10, commission: 0, spread: 1 });
  assert.equal(rows.find((r) => r.spread === 10).breakEven, null);
});

test('page: table appears with the result and hides when inputs change', async () => {
  const { JSDOM } = require('jsdom');
  const html = readFileSync(join(__dirname, '..', 'tools', 'breakeven.html'), 'utf8');
  assert.ok(html.includes('/assets/js/breakeven-spreads.js'), 'page loads the module');
  const inline = html.match(/<script>\s*(function clearResults\([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only' });
  const { window } = dom;
  window.eval(inline);
  window.eval(readFileSync(join(__dirname, '..', 'assets', 'js', 'breakeven-spreads.js'), 'utf8'));
  const doc = window.document;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  assert.equal(doc.getElementById('beSpreads').hidden, true);
  window.calc();
  await tick();
  assert.equal(doc.getElementById('beSpreads').hidden, false);
  const rows = [...doc.querySelectorAll('#beSpreadsBody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
  assert.deepEqual(rows[2], ['1 (yours)', '1.70', '1.10017', '$17.00', '—']);
  assert.deepEqual(rows[6], ['10', '10.70', '1.10107', '$107.00', '+$90.00']);
  assert.deepEqual(rows[0], ['0.2', '0.90', '1.10009', '$9.00', '−$8.00']);
  const spread = doc.getElementById('spread');
  spread.value = '2';
  spread.dispatchEvent(new window.Event('input'));
  await tick();
  assert.equal(doc.getElementById('beSpreads').hidden, true);
  assert.equal(doc.querySelectorAll('#beSpreadsBody tr').length, 0);
  window.calc();
  await tick();
  assert.equal(doc.querySelector('#beSpreadsBody .be-row th').textContent, '2 (yours)');
});

test('comparison rejects derived overflow and underflow instead of emitting nonfinite rows', () => {
  const base = { type: 'buy', entry: 1.1, lot: 1, pipSize: 0.0001, pipValue: 10, commission: 7, spread: 1 };
  for (const changes of [
    { lot: 1e308 },
    { lot: 1e-300, pipValue: 1e-300 },
    { lot: 1e307, spread: 0, commission: 0 }
  ]) assert.deepEqual(spreadRows({ ...base, ...changes }), []);
});

test('page rejects nonfinite results and does not quote P&L for impossible exits', async () => {
  const { JSDOM } = require('jsdom');
  const html = readFileSync(join(__dirname, '..', 'tools', 'breakeven.html'), 'utf8');
  const inline = html.match(/<script>\s*(function clearResults\([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const doc = window.document;
    window.eval(inline);
    window.eval(readFileSync(join(__dirname, '..', 'assets', 'js', 'breakeven-spreads.js'), 'utf8'));
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const set = changes => {
      window.resetCalc();
      for (const [id, value] of Object.entries(changes)) doc.getElementById(id).value = value;
    };
    for (const changes of [
      { lot: '1e308' },
      { lot: '1e-300', pipValue: '1e-300' },
      { spread: '1e308' },
      { lot: '1e-300', pipValue: '1', commission: '1e300' }
    ]) {
      window.resetCalc();
      window.calc();
      await tick();
      assert.equal(doc.getElementById('beSpreads').hidden, false);
      set(changes);
      window.calc();
      await tick();
      assert.match(doc.getElementById('calculationStatus').textContent, /outside the supported calculation range/);
      assert.equal(doc.getElementById('be').textContent, '—');
      assert.equal(doc.getElementById('beMoves').hidden, true);
      assert.equal(doc.getElementById('beSpreads').hidden, true);
      assert.equal(doc.getElementById('beSpreadsBody').children.length, 0);
    }
    set({ entry: '0.001' });
    window.calc();
    const row = [...doc.querySelectorAll('#beMovesBody tr')].find(tr => tr.cells[0].textContent === '−20 pips');
    assert.ok(row);
    assert.equal(row.cells[1].textContent, 'below 0');
    assert.equal(row.cells[2].textContent, '—');
    assert.equal(row.cells[2].className, '');
  } finally {
    dom.window.close();
  }
});


test('custom exit estimates net profit or loss for the current valid trade only', () => {
  const { JSDOM } = require('jsdom');
  const html = readFileSync(join(__dirname, '..', 'tools', 'breakeven.html'), 'utf8');
  const inline = html.match(/<script>\s*(function clearResults\([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const get = id => window.document.getElementById(id);
    window.eval(inline);
    const input = get('customExit');
    const result = get('customExitResult');
    const enter = value => {
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
      return result.textContent;
    };
    assert.equal(get('beMoves').hidden, true);
    assert.match(enter('1.101'), /Enter an exit price/);
    window.calc();
    assert.equal(get('beMoves').hidden, false);
    assert.match(result.textContent, /\+\$83\.00 \(profit\)/);
    assert.match(result.textContent, /Price move: 10 pips in your favor/);
    assert.match(enter('1.1001'), /−\$7\.00 \(loss\).*Price move: 1 pip in your favor/);
    assert.match(enter('1.1'), /Price move: 0 pips \(unchanged\)/);
    assert.match(enter('1.1000001'), /Price move: less than 0.01 pips in your favor/);
    assert.match(enter('1.099'), /−\$117\.00 \(loss\)/);
    assert.match(result.textContent, /Price move: 10 pips against your trade/);
    assert.match(enter('1.10017'), /\$0\.00 \(break-even at cent precision\)/);
    assert.match(enter('0'), /positive, finite/);
    assert.match(enter('-1'), /positive, finite/);
    assert.match(enter(''), /Enter an exit price/);
    assert.match(enter('1e308'), /outside the supported calculation range/);
    enter('1.101');
    get('type').value = 'sell';
    get('type').dispatchEvent(new window.Event('change'));
    assert.equal(get('beMoves').hidden, true);
    assert.match(result.textContent, /Enter an exit price/);
    window.calc();
    assert.match(result.textContent, /−\$117\.00 \(loss\)/);
    assert.match(enter('1.099'), /\+\$83\.00 \(profit\)/);
    assert.match(result.textContent, /Price move: 10 pips in your favor/);
    get('pipSize').value = '0.01';
    get('entry').value = '150';
    get('pipValue').value = '6.67';
    window.calc();
    assert.match(enter('149.9'), /\+\$53\.03 \(profit\)/);
    assert.match(result.textContent, /Price move: 10 pips in your favor/);
    get('lot').value = '0';
    window.calc();
    assert.equal(get('beMoves').hidden, true);
    assert.match(result.textContent, /Enter an exit price/);
    window.resetCalc();
    assert.equal(input.value, '');
    assert.equal(get('beMoves').hidden, true);
    assert.match(result.textContent, /Enter an exit price/);
    assert.equal(input.getAttribute('aria-describedby'), 'customExitHelp');
    assert.equal(result.getAttribute('role'), 'status');
    assert.equal(get('shareScenarioBtn').dataset.scenarioFields.includes('customExit'), false);
  } finally {
    dom.window.close();
  }
});


test('comparison keeps the exact entered spread and distinct nearby presets', () => {
  const base = { type: 'buy', entry: 1.1, lot: 10000, pipSize: 0.0001, pipValue: 10, commission: 7 };
  for (const spread of [0.1234567, 0.0000004, 0.9999999, 1, 0, 1.0000000001]) {
    const rows = spreadRows({ ...base, spread });
    const own = rows.find(r => r.yours);
    assert.equal(rows.filter(r => r.yours).length, 1);
    assert.equal(own.spread, spread);
    assert.equal(own.cost, spread * 100000 + 7);
    assert.equal(own.extra, 0);
    assert.equal(rows.length, [0.2, 0.5, 1, 2, 3, 5, 10].includes(spread) ? 7 : 8);
    near(rows.find(r => r.spread === 2).extra, 200000 - spread * 100000, 1e-8);
  }
});

test('page comparison shows the exact spread label and matches the main cost', async () => {
  const { JSDOM } = require('jsdom');
  const html = readFileSync(join(__dirname, '..', 'tools', 'breakeven.html'), 'utf8');
  const inline = html.match(/<script>\s*(function clearResults\([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const doc = window.document;
    window.eval(inline);
    window.eval(readFileSync(join(__dirname, '..', 'assets', 'js', 'breakeven-spreads.js'), 'utf8'));
    doc.getElementById('lot').value = '1000';
    doc.getElementById('spread').value = '0.01234567';
    window.calc();
    await new Promise(resolve => setTimeout(resolve, 0));
    const own = doc.querySelector('#beSpreadsBody .be-row');
    assert.equal(own.cells[0].textContent, '0.01234567 (yours)');
    assert.equal(own.cells[3].textContent, '$130.46');
    assert.equal(doc.getElementById('cost').innerText, '$130.46');
  } finally {
    dom.window.close();
  }
});


test('page exposes current spread and commission costs and clears stale breakdowns', () => {
  const { JSDOM } = require('jsdom');
  const html = readFileSync(join(__dirname, '..', 'tools', 'breakeven.html'), 'utf8');
  const inline = html.match(/<script>\s*(function clearResults\([\s\S]*?)<\/script>/)[1];
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const get = id => window.document.getElementById(id);
    window.eval(inline);
    const hidden = () => {
      assert.equal(get('beCostDetail').hidden, true);
      assert.equal(get('beCostNote').hidden, true);
      assert.equal(get('beSpreadCost').textContent, '—');
      assert.equal(get('beCommissionCost').textContent, '—');
    };
    const visible = (spread, commission, total) => {
      assert.equal(get('beCostDetail').hidden, false);
      assert.equal(get('beCostNote').hidden, false);
      assert.equal(get('beSpreadCost').textContent, spread);
      assert.equal(get('beCommissionCost').textContent, commission);
      assert.equal(get('cost').innerText, total);
    };
    hidden();
    window.calc();
    visible('$10.00', '$7.00', '$17.00');
    get('lot').value = '2';
    get('lot').dispatchEvent(new window.Event('input'));
    hidden();
    window.calc();
    visible('$20.00', '$7.00', '$27.00');
    get('type').value = 'sell';
    get('entry').value = '150';
    get('pipSize').value = '0.01';
    get('pipValue').value = '6.67';
    get('spread').value = '1.5';
    window.calc();
    visible('$20.01', '$7.00', '$27.01');
    get('spread').value = '0';
    get('commission').value = '0';
    window.calc();
    visible('$0.00', '$0.00', '$0.00');
    get('lot').value = '0';
    window.calc();
    hidden();
    window.resetCalc();
    hidden();
  } finally {
    dom.window.close();
  }
});
