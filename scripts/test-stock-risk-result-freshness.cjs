'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

for (const route of ['tools/stock.html', 'tools/profit-loss.html']) {
  test(route, async suite => {
    const page = readFileSync(join(__dirname, '..', route), 'utf8');
    const controller = [...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
      .map(match => match[1])
      .find(script => script.includes('function calculateStock()'));
    assert.ok(controller, 'Tests must execute the real Stock Calculator controller');

    function element(value = '') {
      const listeners = new Map();
      return {
        value,
        textContent: '',
        style: { display: '' },
        addEventListener(type, handler) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(handler);
        },
        fire(type, properties = {}) {
          for (const handler of listeners.get(type) || []) {
            handler({ type, ...properties });
          }
        }
      };
    }

    function boot() {
      const defaults = {
        accountSize: '10000', riskPercent: '1', entryPrice: '150.25', stopLoss: '145'
      };
      const elements = Object.fromEntries(
        [...Object.keys(defaults), 'calculateBtn', 'clearBtn', 'emptyState',
          'resultList', 'riskAmountValue', 'riskPerShareValue', 'sharesValue',
          'capitalNeededValue', 'maxLossValue', 'notesValue']
          .map(id => [id, element(defaults[id] || '')])
      );
      elements.emptyState.textContent =
        'Enter values and tap Calculate to see risk amount, share size, capital needed, and trade details.';

      const document = {
        getElementById(id) {
          assert.ok(elements[id], 'Unexpected DOM lookup: ' + id);
          return elements[id];
        },
        body: { classList: { add() {}, remove() {} } }
      };
      const window = {
        FynxPreferences: { getItem() { return null; } },
        addEventListener() {}
      };
      runInNewContext(controller, { document, window }, {
        filename: route, timeout: 1500
      });
      return {
        elements,
        calculate() { elements.calculateBtn.fire('click'); },
        clear() { elements.clearBtn.fire('click'); },
        edit(id, value, event = 'input') {
          elements[id].value = String(value);
          elements[id].fire(event);
        }
      };
    }

    await suite.test('baseline stock position sizing stays unchanged', () => {
      const f = boot();
      f.calculate();
      assert.equal(f.elements.riskAmountValue.textContent, '$100.00');
      assert.equal(f.elements.riskPerShareValue.textContent, '$5.25');
      assert.equal(f.elements.sharesValue.textContent, '19 shares');
      assert.equal(f.elements.capitalNeededValue.textContent, '$2,854.75');
      assert.equal(f.elements.maxLossValue.textContent, '$99.75');
      assert.equal(f.elements.resultList.style.display, 'grid');
    });

    for (const [id, value] of [
      ['accountSize', '20000'], ['riskPercent', '2'],
      ['entryPrice', '160'], ['stopLoss', '140']
    ]) {
      await suite.test('editing ' + id + ' hides and clears prior financial results', () => {
        const f = boot();
        f.calculate();
        f.edit(id, value);
        assert.equal(f.elements.resultList.style.display, 'none');
        assert.equal(f.elements.emptyState.style.display, 'block');
        assert.match(f.elements.emptyState.textContent, /Inputs changed.*Calculate/);
        assert.equal(f.elements.sharesValue.textContent, '0 shares');
        assert.equal(f.elements.maxLossValue.textContent, '$0.00');
        f.calculate();
        assert.equal(f.elements.resultList.style.display, 'grid');
        assert.notEqual(f.elements.maxLossValue.textContent, '$99.75');
      });
    }

    await suite.test('change events also invalidate previous estimates', () => {
      const f = boot();
      f.calculate();
      f.edit('stopLoss', '140', 'change');
      assert.equal(f.elements.resultList.style.display, 'none');
      assert.match(f.elements.emptyState.textContent, /Inputs changed/);
    });

    await suite.test('editing fields before first calculation preserves initial guidance', () => {
      const f = boot();
      f.edit('entryPrice', '160');
      assert.match(f.elements.emptyState.textContent, /Enter values and tap Calculate/);
      assert.doesNotMatch(f.elements.emptyState.textContent, /Inputs changed/);
    });

    await suite.test('editing to correct a failed calculation removes stale validation errors', () => {
      const f = boot();
      f.edit('stopLoss', '0');
      f.calculate();
      assert.match(f.elements.emptyState.textContent, /valid positive numbers/);
      f.edit('stopLoss', '145');
      assert.doesNotMatch(f.elements.emptyState.textContent, /valid positive numbers/);
      f.calculate();
      assert.equal(f.elements.sharesValue.textContent, '19 shares');
    });

    await suite.test('Clear returns the form and result to their initial state', () => {
      const f = boot();
      f.calculate();
      f.clear();
      for (const id of ['accountSize', 'riskPercent', 'entryPrice', 'stopLoss']) {
        assert.equal(f.elements[id].value, '');
      }
      assert.equal(f.elements.resultList.style.display, 'none');
      assert.match(f.elements.emptyState.textContent, /Enter values and tap Calculate/);
      f.edit('entryPrice', '155');
      assert.match(f.elements.emptyState.textContent, /Enter values and tap Calculate/);
    });

    await suite.test('Enter still recalculates the current risk estimate after an edit', () => {
      const f = boot();
      f.calculate();
      f.edit('accountSize', '20000');
      f.elements.accountSize.fire('keydown', { key: 'Enter' });
      assert.equal(f.elements.resultList.style.display, 'grid');
      assert.equal(f.elements.sharesValue.textContent, '38 shares');
    });

    await suite.test('status regions announce guidance and results without changing scenario links', () => {
      assert.match(page, /id="emptyState"[^>]*role="status" aria-live="polite" aria-atomic="true"/);
      assert.match(page, /id="resultList"[^>]*role="status" aria-live="polite" aria-atomic="true"/);
      assert.match(page, /data-scenario-fields="accountSize,riskPercent,entryPrice,stopLoss"/);
      assert.match(page, /data-scenario-run="calculateBtn"/);
    });

    for (const [name, values, shares, loss] of [
      ['long exact decimal boundary', ['200', '1', '100.2', '100'], '10 shares', '$2.00'],
      ['short exact decimal boundary', ['200', '1', '100', '100.2'], '10 shares', '$2.00'],
      ['just outside the risk budget', ['199.999999999999', '1', '100.2', '100'], '9 shares', '$1.80'],
      ['scientific notation', ['2e2', '1e0', '1.002e2', '1e2'], '10 shares', '$2.00'],
      ['fractional risk percent', ['800', '.25', '100.2', '100'], '10 shares', '$2.00'],
      ['small decimal values', ['0.3', '100', '.2', '.1'], '3 shares', '$0.30']
    ]) {
      await suite.test(name, () => {
        const f = boot();
        ['accountSize', 'riskPercent', 'entryPrice', 'stopLoss'].forEach((id, i) => f.edit(id, values[i]));
        f.calculate();
        assert.equal(f.elements.sharesValue.textContent, shares);
        assert.equal(f.elements.maxLossValue.textContent, loss);
      });
    }

    await suite.test('an unrepresentably large share count is not displayed as a financial result', () => {
      const f = boot();
      f.edit('accountSize', '1e30');
      f.calculate();
      assert.equal(f.elements.resultList.style.display, 'none');
      assert.match(f.elements.emptyState.textContent, /too large/);
    });

    await suite.test('the native change following Enter does not clear the fresh result', () => {
      const f = boot();
      f.edit('stopLoss', '140');
      f.elements.stopLoss.fire('keydown', { key: 'Enter' });
      f.elements.stopLoss.fire('change');
      assert.equal(f.elements.resultList.style.display, 'grid');
      assert.equal(f.elements.sharesValue.textContent, '9 shares');
    });

    await suite.test('canonical live report preserves the fraction and sizes 20,000 shares', () => {
      const f = boot();
      ['accountSize', 'riskPercent', 'entryPrice', 'stopLoss'].forEach((id, i) =>
        f.edit(id, ['1000', '1', '0.0015', '0.001'][i]));
      f.calculate();
      assert.equal(f.elements.riskPerShareValue.textContent, '$0.0005');
      assert.equal(f.elements.sharesValue.textContent, '20000 shares');
      assert.equal(f.elements.maxLossValue.textContent, '$10.00');
    });

    for (const [direction, entry, stop, displayedRisk, shares, maxLoss] of [
      ['long sub-cent', '0.1005', '0.1000', '$0.0005', '2000 shares', '$1.00'],
      ['short sub-cent', '0.1000', '0.1005', '$0.0005', '2000 shares', '$1.00'],
      ['one cent', '0.11', '0.1', '$0.01', '100 shares', '$1.00'],
      ['below eight decimal places', '0.100000001', '0.1', '< $0.00000001', '1000000000 shares', '$1.00']
    ]) {
      await suite.test(direction + ' displays positive per-share risk without changing sizing', () => {
        const f = boot();
        ['accountSize', 'riskPercent', 'entryPrice', 'stopLoss'].forEach((id, i) =>
          f.edit(id, ['1000', '0.1', entry, stop][i]));
        f.calculate();
        assert.equal(f.elements.riskPerShareValue.textContent, displayedRisk);
        assert.equal(f.elements.sharesValue.textContent, shares);
        assert.equal(f.elements.maxLossValue.textContent, maxLoss);
        assert.equal(f.elements.resultList.style.display, 'grid');
      });
    }
  });
}
