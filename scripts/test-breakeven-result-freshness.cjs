'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const page = readFileSync(join(__dirname, '..', 'tools', 'breakeven.html'), 'utf8');
const inlineController = page.match(/<script>\s*(function clearResults\([\s\S]*?)<\/script>/);
assert.ok(inlineController, 'Run the real inline break-even controller, not a reimplementation');

function fixture() {
  const defaults = {
    type: 'buy', entry: '1.1000', lot: '1', spread: '1', commission: '7', pipSize: '0.0001', pipValue: '10'
  };
  const elements = {};
  const makeNode = (tag) => {
    const node = {
      tag, children: [], className: '', hidden: false,
      appendChild(child) { this.children.push(child); return child; }
    };
    Object.defineProperty(node, 'textContent', {
      get() { return this._text ?? this.children.map((c) => c.textContent).join('|'); },
      set(value) { this._text = value === '' ? undefined : value; if (value === '') this.children = []; }
    });
    return node;
  };
  for (const id of [...Object.keys(defaults), 'be', 'cost', 'pips', 'beCostDetail', 'beCostNote', 'beSpreadCost', 'beCommissionCost', 'statusBox', 'calculationStatus', 'beMoves', 'beMovesBody', 'customExit', 'customExitResult', 'targetProfit', 'targetProfitResult', 'alternateCommission', 'alternateCommissionResult']) {
    const handlers = { input: [], change: [] };
    if (id === 'beMoves' || id === 'beMovesBody') { elements[id] = makeNode('div'); continue; }
    const el = {
      value: defaults[id] ?? '',
      validity: { badInput: false },
      textContent: '—',
      innerHTML: '',
      addEventListener(name, fn) { (handlers[name] ??= []).push(fn); },
      fire(name) { for (const fn of handlers[name] ?? []) fn({ type: name }); }
    };
    Object.defineProperty(el, 'innerText', {
      get() { return this.textContent; },
      set(value) { this.textContent = value; }
    });
    elements[id] = el;
  }
  const window = {};
  const context = {
    document: {
      createElement(tag) { return makeNode(tag); },
      getElementById(id) {
        assert.ok(elements[id], 'Unexpected DOM dependency: ' + id);
        return elements[id];
      }
    },
    window,
    Decimal: require('../assets/vendor/decimal.js'),
    alert() { throw new Error('Blocking alerts are not allowed for input validation'); }
  };
  runInNewContext(inlineController[1], context, { filename: 'tools/breakeven.html' });
  return {
    elements,
    context,
    edit(id, value, event = 'input') {
      elements[id].value = String(value);
      elements[id].fire(event);
    },
    result() { return elements.be.textContent; }
  };
}

test('status explains how to recalculate and announces changes accessibly', () => {
  assert.match(page, /id="calculationStatus"[^>]*role="status" aria-live="polite"/);
  const f = fixture();
  f.context.calc();
  assert.equal(f.elements.calculationStatus.textContent, 'Calculated using the current inputs.');
  f.edit('entry', '1.2000');
  assert.match(f.elements.calculationStatus.textContent, /Calculate again/);
});

test('unmodified long setup returns the existing validated model values', () => {
  const f = fixture();
  f.context.calc();
  assert.equal(f.result(), '1.10017');
  assert.equal(f.elements.cost.textContent, '$17.00');
  assert.equal(f.elements.pips.textContent, '1.70 pips');
  assert.match(f.elements.statusBox.innerHTML, /Efficient Trade/);
});

for (const id of ['entry', 'lot', 'spread', 'commission']) {
  test('editing ' + id + ' invalidates every previously calculated result', () => {
    const f = fixture();
    f.context.calc();
    assert.notEqual(f.result(), '—');
    f.edit(id, id === 'entry' ? '1.21' : '2');
    for (const output of ['be', 'cost', 'pips']) {
      assert.equal(f.elements[output].textContent, '—');
    }
    assert.equal(f.elements.statusBox.textContent, 'Status: —');
    assert.match(f.elements.calculationStatus.textContent, /Calculate again/);
  });
}

test('switching to short invalidates results on change and recalculates', () => {
  const f = fixture();
  f.context.calc();
  f.edit('type', 'sell', 'change');
  assert.equal(f.result(), '—');
  f.context.calc();
  assert.equal(f.result(), '1.09983');
  assert.equal(f.elements.calculationStatus.textContent, 'Calculated using the current inputs.');
});

test('invalid input never leaves the prior valid quote on screen', () => {
  const f = fixture();
  f.context.calc();
  f.edit('lot', '0');
  f.context.calc();
  assert.equal(f.result(), '—');
  assert.match(f.elements.calculationStatus.textContent, /positive entry price and lot size/);
});

test('nonpositive short break-even clears output without a blocking alert', () => {
  const f = fixture();
  f.edit('type', 'sell', 'change');
  f.edit('entry', '0.0001');
  f.edit('spread', '100');
  f.context.calc();
  assert.equal(f.result(), '—');
  assert.match(f.elements.calculationStatus.textContent, /must be positive/);
});

test('Reset restores long direction, defaults, and an uncalculated state', () => {
  const f = fixture();
  f.edit('type', 'sell');
  f.context.calc();
  f.context.resetCalc();
  assert.equal(f.elements.type.value, 'buy');
  assert.equal(f.elements.entry.value, '1.1000');
  assert.equal(f.elements.lot.value, '1');
  assert.equal(f.elements.spread.value, '1');
  assert.equal(f.elements.commission.value, '7');
  assert.equal(f.result(), '—');
  assert.match(f.elements.calculationStatus.textContent, /Inputs reset/);
});

test('shared-scenario restoration and opt-in API hooks are still present', () => {
  const f = fixture();
  assert.match(page, /data-scenario-fields="type,entry,lot,spread,commission,pipSize,pipValue"/);
  assert.match(page, /data-scenario-run="calculateBtn"/);
  assert.equal(typeof f.context.window.fynxRiskPilot, 'function');
});

test('JPY pairs use a 0.01 pip and the entered pip value (run 93)', () => {
  // USDJPY 150.000, 1 lot, 1.5 pip spread, $8 commission, pip value 1000/150 = $6.6667 per lot.
  // Independent check (Python): pips needed = 1.5 + 8/6.6667 = 2.70; long BE = 150 + 2.70 x 0.01 = 150.027.
  const f = fixture();
  f.edit('entry', '150.000');
  f.edit('pipSize', '0.01', 'change');
  f.edit('pipValue', String(1000 / 150));
  f.edit('spread', '1.5');
  f.edit('commission', '8');
  f.context.calc();
  assert.equal(f.result(), '150.027');
  assert.equal(f.elements.pips.textContent, '2.70 pips');
  assert.equal(f.elements.cost.textContent, '$18.00');
  f.edit('type', 'sell', 'change');
  f.context.calc();
  assert.equal(f.result(), '149.973');
});

test('net result table: moves after costs, break-even row, cleared on edit', () => {
  const f = fixture();
  f.context.calc();
  const body = f.elements.beMovesBody;
  assert.equal(f.elements.beMoves.hidden, false);
  const rows = body.children.map((tr) => tr.children.map((td) => td.textContent));
  // Default: $10/pip, total cost $17. -20 pips: -$217; +10: +$83; +50: +$483.
  assert.deepEqual(rows[0], ['−20 pips', '1.09800', '−$217.00']);
  assert.deepEqual(rows.find((r) => r[0].startsWith('Break-even')), ['Break-even', '1.10017', '$0.00']);
  assert.deepEqual(rows.find((r) => r[0].startsWith('+10')), ['+10 pips', '1.10100', '+$83.00']);
  assert.deepEqual(rows.at(-1), ['+50 pips', '1.10500', '+$483.00']);
  f.edit('lot', '10');
  f.context.calc();
  assert.deepEqual(f.elements.beMovesBody.children.at(-1).children.map((td) => td.textContent), ['+50 pips', '1.10500', '+$4,893']);
  f.edit('pipValue', '5');
  assert.equal(f.elements.beMoves.hidden, true);
  assert.equal(body.children.length, 0);
});

test('nonpositive pip value is rejected without stale results', () => {
  const f = fixture();
  f.context.calc();
  f.edit('pipValue', '0');
  f.context.calc();
  assert.equal(f.result(), '—');
  assert.match(f.elements.calculationStatus.textContent, /positive pip value/);
});

test('custom exit uses current calculated inputs and clears on edit, invalid calculation and reset', () => {
  const f = fixture();
  const result = () => f.elements.customExitResult.textContent;
  f.edit('customExit', '1.101');
  assert.match(result(), /Enter an exit price/);
  f.context.calc();
  assert.match(result(), /\+\$83\.00 \(profit\)/);
  f.edit('customExit', '1.099');
  assert.match(result(), /−\$117\.00 \(loss\)/);
  f.edit('type', 'sell', 'change');
  assert.match(result(), /Enter an exit price/);
  assert.equal(f.elements.beMoves.hidden, true);
  f.context.calc();
  assert.match(result(), /\+\$83\.00 \(profit\)/);
  f.edit('lot', '0');
  f.context.calc();
  assert.match(result(), /Enter an exit price/);
  f.context.resetCalc();
  assert.equal(f.elements.customExit.value, '');
  assert.match(result(), /Enter an exit price/);
});

test('custom exit rejects malformed, nonpositive and overflowing input without stale profit', () => {
  const f = fixture();
  f.context.calc();
  f.edit('customExit', '1.101');
  assert.match(f.elements.customExitResult.textContent, /profit/);
  f.elements.customExit.validity.badInput = true;
  f.edit('customExit', '');
  assert.match(f.elements.customExitResult.textContent, /positive, finite/);
  f.elements.customExit.validity.badInput = false;
  f.edit('customExit', '0');
  assert.match(f.elements.customExitResult.textContent, /positive, finite/);
  f.edit('customExit', '1e308');
  assert.match(f.elements.customExitResult.textContent, /outside the supported calculation range/);
  f.edit('customExit', '');
  assert.match(f.elements.customExitResult.textContent, /Enter an exit price/);
});

test('profit target includes costs and position size for long and short trades', () => {
  const f = fixture();
  f.context.calc();
  f.edit('targetProfit', '100');
  assert.match(f.elements.targetProfitResult.textContent, /1\.10117 \(11\.7 favorable pips/);
  f.edit('type', 'sell', 'change');
  assert.match(f.elements.targetProfitResult.textContent, /Enter a profit target/);
  f.context.calc();
  assert.match(f.elements.targetProfitResult.textContent, /1\.09883 \(11\.7 favorable pips/);
  f.edit('lot', '2');
  f.context.calc();
  assert.match(f.elements.targetProfitResult.textContent, /1\.09937 \(6\.35 favorable pips/);
});

test('profit target uses JPY precision, validates input, and clears on reset', () => {
  const f = fixture();
  f.edit('entry', '150');
  f.edit('pipSize', '0.01');
  f.edit('pipValue', '5');
  f.context.calc();
  f.edit('targetProfit', '100');
  assert.match(f.elements.targetProfitResult.textContent, /150\.224 \(22\.4 favorable pips/);
  for (const invalid of ['0', '-1', 'Infinity']) {
    f.edit('targetProfit', invalid);
    assert.match(f.elements.targetProfitResult.textContent, /positive, finite/);
  }
  f.elements.targetProfit.validity.badInput = true;
  f.edit('targetProfit', '');
  assert.match(f.elements.targetProfitResult.textContent, /positive, finite/);
  f.elements.targetProfit.validity.badInput = false;
  f.edit('targetProfit', '');
  assert.match(f.elements.targetProfitResult.textContent, /Enter a profit target/);
  f.edit('type', 'sell');
  f.context.calc();
  f.edit('targetProfit', '1000000');
  assert.match(f.elements.targetProfitResult.textContent, /supported positive price range/);
  f.context.resetCalc();
  assert.equal(f.elements.targetProfit.value, '');
  assert.match(f.elements.targetProfitResult.textContent, /Enter a profit target/);
  assert.match(page, /id="targetProfitResult" role="status" aria-live="polite"/);
});

test('custom exit shows the largest modeled spread and room for an ordinary long', () => {
  const f = fixture();
  f.context.calc();
  f.edit('customExit','1.101');
  assert.match(f.elements.customExitResult.textContent, /\+\$83\.00 \(profit\)/);
  assert.match(f.elements.customExitResult.textContent, /Maximum spread to break even: 9\.3 pips/);
  assert.match(f.elements.customExitResult.textContent, /8\.3 pips below that limit/);
  f.edit('spread','10');
  assert.doesNotMatch(f.elements.customExitResult.textContent, /Maximum spread/);
  f.context.calc();
  assert.match(f.elements.customExitResult.textContent, /0\.7 pips above that limit/);
});

test('short JPY exit uses trade direction, lot size and pip value', () => {
  const f = fixture();
  for (const [id,value] of Object.entries({type:'sell',entry:'150',pipSize:'0.01',lot:'2',pipValue:'6.5',commission:'2.6'})) f.edit(id,value);
  f.context.calc();
  f.edit('customExit','149.95');
  assert.match(f.elements.customExitResult.textContent,/Maximum spread to break even: 4\.8 pips/);
  assert.match(f.elements.customExitResult.textContent,/3\.8 pips below that limit/);
  f.edit('customExit','150.05');
  assert.match(f.elements.customExitResult.textContent,/Even with zero spread, this exit would not break even/);
});

test('decimal thresholds distinguish exact zero, a tied spread and a tiny nonzero difference', () => {
  const f = fixture();
  f.context.calc();
  f.edit('customExit','1.10007');
  assert.match(f.elements.customExitResult.textContent,/Maximum spread to break even: 0 pips/);
  f.edit('customExit','1.10017');
  assert.match(f.elements.customExitResult.textContent,/Your entered spread is at that limit/);
  f.edit('customExit','1.100170001');
  assert.match(f.elements.customExitResult.textContent,/less than 0\.0001 pips below that limit/);
  f.edit('customExit','1.100169999');
  assert.match(f.elements.customExitResult.textContent,/less than 0\.0001 pips above that limit/);
  f.context.resetCalc();
  assert.doesNotMatch(f.elements.customExitResult.textContent,/Maximum spread/);
});

test('alternate commission compares one modeled fee without changing the original calculation', () => {
  const f = fixture();
  f.context.calc();
  f.edit('alternateCommission', '4');
  assert.match(f.elements.alternateCommissionResult.textContent, /Alternate cost: \$14\.00 · 1\.40 pips to break even at 1\.10014\. \$3\.00 less/);
  assert.equal(f.elements.commission.value, '7');
  assert.equal(f.result(), '1.10017');
  f.edit('alternateCommission', '7');
  assert.match(f.elements.alternateCommissionResult.textContent, /Same modeled cost/);
  f.edit('alternateCommission', '7.01');
  assert.match(f.elements.alternateCommissionResult.textContent, /\$0\.01 more/);
  f.edit('alternateCommission', '7.001');
  assert.match(f.elements.alternateCommissionResult.textContent, /Less than \$0\.01 more/);
});

test('alternate commission follows the short side, shows zero fees and rejects invalid exits', () => {
  const f = fixture();
  for (const [id,value] of Object.entries({type:'sell',entry:'150',pipSize:'0.01',lot:'2',pipValue:'6.5',commission:'2.6'})) f.edit(id,value);
  f.context.calc();
  f.edit('alternateCommission', '0');
  assert.match(f.elements.alternateCommissionResult.textContent, /Alternate cost: \$13\.00 · 1\.00 pips to break even at 149\.990/);
  f.edit('alternateCommission', '200000');
  assert.match(f.elements.alternateCommissionResult.textContent, /does not produce a valid positive/);
  f.edit('alternateCommission', '-1');
  assert.match(f.elements.alternateCommissionResult.textContent, /Enter a nonnegative/);
});

test('alternate commission never uses stale trade data and resets with the form', () => {
  const f = fixture();
  f.context.calc(); f.edit('alternateCommission', '4');
  f.edit('spread', '2');
  assert.equal(f.elements.beMoves.hidden, true);
  assert.doesNotMatch(f.elements.alternateCommissionResult.textContent, /Alternate cost/);
  f.context.calc();
  assert.match(f.elements.alternateCommissionResult.textContent, /Alternate cost: \$24\.00/);
  f.context.resetCalc();
  assert.equal(f.elements.alternateCommission.value, '');
  assert.doesNotMatch(f.elements.alternateCommissionResult.textContent, /Alternate cost/);
});
