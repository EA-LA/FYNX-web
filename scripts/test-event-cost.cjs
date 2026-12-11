// News-Event Risk Control lesson box (site-qa run 146). Expected values worked by hand:
// pips lost per lot: normal = stop + spread; holding through = stop + spread/2 + release spread/2 + slippage;
// trading the release = stop + release spread + slippage. Size within budget = floor(budget / (pips x pip value) / step) x step.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const E = require('../assets/js/event-cost.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const example = { budget: 200, pipValue: 10, stop: 20, spread: 1, eventSpread: 6, slippage: 8, step: 0.01, lots: null, maxSpread: 3 };

test('example plan: 0.95 lots normally, 0.63 holding through, 0.58 trading the release', () => {
  const r = E.analyse(example);
  assert.deepEqual(r.rows.map((x) => x.pips), [21, 31.5, 34]);
  assert.deepEqual(r.rows.map((x) => x.perLot), [210, 315, 340]);
  close(r.normalFit, 0.95);
  close(r.lots, 0.95);
  assert.equal(r.lotsFromBudget, true);
  assert.deepEqual(r.rows.map((x) => x.loss), [199.5, 299.25, 323]);
  assert.deepEqual(r.rows.map((x) => x.fit), [0.95, 0.63, 0.58]);
  close(r.rows[1].over, 99.25);
  assert.ok(r.rows[0].over < 0);
  assert.equal(r.noTrade, true);
  close(r.holdCut, 1 - 0.63 / 0.95, 1e-8);
});

test('wider stop and fixed size presets', () => {
  const w = E.analyse({ ...example, stop: 50, maxSpread: null });
  assert.deepEqual(w.rows.map((x) => x.fit), [0.39, 0.32, 0.31]);
  assert.equal(w.noTrade, null);
  const f = E.analyse({ budget: 500, pipValue: 10, stop: 25, spread: 0.8, eventSpread: 5, slippage: 5, step: 0.01, lots: 1, maxSpread: null });
  assert.deepEqual(f.rows.map((x) => x.pips), [25.8, 32.9, 35]);
  assert.deepEqual(f.rows.map((x) => x.loss), [258, 329, 350]);
  assert.deepEqual(f.rows.map((x) => x.fit), [1.93, 1.51, 1.42]);
  assert.equal(f.lotsFromBudget, false);
  assert.ok(f.rows.every((x) => x.over < 0));
});

test('mini-lot steps and an exact fit at the budget', () => {
  const m = E.analyse({ budget: 300, pipValue: 10, stop: 15, spread: 1.2, eventSpread: 8, slippage: 10, step: 0.1, lots: null, maxSpread: 4 });
  assert.deepEqual(m.rows.map((x) => x.fit), [1.8, 1, 0.9]);
  assert.equal(m.noTrade, true);
  const exact = E.analyse({ ...example, budget: 210, eventSpread: 1, slippage: 0, maxSpread: 1 });
  close(exact.normalFit, 1);
  assert.equal(exact.noTrade, false); // equal to the limit is not wider
  assert.deepEqual(exact.rows.map((x) => x.pips), [21, 21, 21]);
  const tiny = E.analyse({ ...example, budget: 1 });
  assert.equal(tiny.normalFit, 0);
  assert.equal(tiny.holdCut, null);
});

test('validation', () => {
  assert.match(E.analyse({ ...example, budget: 0 }).error, /loss budget/);
  assert.match(E.analyse({ ...example, eventSpread: 0.5 }).error, /narrower/);
  assert.match(E.analyse({ ...example, stop: NaN }).error, /stop distance/);
  assert.match(E.analyse({ ...example, step: 0.05 }).error, /step/);
  assert.match(E.analyse({ ...example, lots: 0 }).error, /size/);
  assert.equal(E.parseNumber('1,000.5'), 1000.5);
  assert.ok(Number.isNaN(E.parseNumber('-3')));
  assert.equal(E.parseOptional('  '), null);
});

test('300 random plans match an independent integer calculation', () => {
  let seed = 146;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 300; k++) {
    // Work in tenths of a pip and whole cents so the reference is exact.
    const stopT = 10 + Math.floor(rnd() * 990), s0T = Math.floor(rnd() * 30), s1T = s0T + Math.floor(rnd() * 150), gT = Math.floor(rnd() * 200);
    const pvC = 100 + Math.floor(rnd() * 1900), budgetC = 1000 + Math.floor(rnd() * 500000);
    const step = E.STEPS[Math.floor(rnd() * 3)];
    const stepMilli = Math.round(step * 100); // in 0.01 lots
    const input = { budget: budgetC / 100, pipValue: pvC / 100, stop: stopT / 10, spread: s0T / 10, eventSpread: s1T / 10, slippage: gT / 10, step, lots: null, maxSpread: null };
    const r = E.analyse(input);
    assert.equal(r.error, undefined);
    // pips in twentieths so that half spreads stay whole.
    const pips20 = [2 * (stopT + s0T), 2 * stopT + s0T + s1T + 2 * gT, 2 * (stopT + s1T + gT)];
    pips20.forEach((p, i) => {
      close(r.rows[i].pips, p / 20);
      // loss per 0.01 lot in units of cents/2000: p/20 pips * pvC cents * 0.01
      // budget in the same units: budgetC * 2000. Count of 0.01 lots that fit, then whole steps.
      const per001 = p * pvC; // = 2000 x cents per 0.01 lot
      const count = Math.floor((budgetC * 2000) / (per001 * stepMilli));
      close(r.rows[i].fit, (count * stepMilli) / 100);
    });
  }
});

test('lesson page carries the box and its script', () => {
  const html = readFileSync(join(__dirname, '..', 'learn/lessons/forex/news-event-risk-control.html'), 'utf8');
  assert.match(html, /id="ecBox"/);
  assert.match(html, /\/assets\/js\/event-cost\.js\?v=/);
  assert.match(html, /href="#ecBox"/);
  assert.doesNotMatch(html, /history\.(replace|push)State/);
});


test('the lesson generator retains both event-cost and release-time practice in order', () => {
  const { JSDOM } = require('jsdom');
  const route = '/learn/lessons/forex/news-event-risk-control.html';
  const registrySource = readFileSync(join(__dirname, '..', 'content/lesson-tools.cjs'), 'utf8');
  const keys = [...registrySource.matchAll(/^  '(\/learn\/lessons\/[^']+)': \{/gm)].map(m => m[1]);
  assert.equal(keys.length, new Set(keys).size, 'Duplicate lesson keys must not silently replace an existing practice');
  const tool = require('../content/lesson-tools.cjs')[route];
  const blocks = [tool, ...(tool.extra || [])];
  assert.deepEqual(blocks.map(block => block.toc), [['ecBox', 'Try the numbers'], ['check-release-time', 'Check a release time']]);
  const dom = new JSDOM(blocks.map(block => block.html).join(''), { url: 'https://www.fynxfinanceworld.com' + route });
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll('#ecBox').length, 1);
  assert.equal(doc.querySelectorAll('#check-release-time').length, 1);
  assert.equal(doc.getElementById('ecBox').nextElementSibling, doc.getElementById('check-release-time'));
  for (const [id] of blocks.map(block => block.toc)) assert(doc.getElementById(id), 'Every practice link needs generated content');
  assert.match(doc.getElementById('check-release-time').textContent, /missing or tentative, confirm it with the official source/);
  assert.equal(doc.querySelector('#check-release-time a').getAttribute('href'), '/tools/economic-calendar.html');
  assert.match(tool.head, /event-cost\.js\?v=/);
  dom.window.close();
  const page = new JSDOM(readFileSync(join(__dirname, '..', route), 'utf8'));
  const output = page.window.document;
  assert.equal(output.getElementById('ecBox').previousElementSibling.id, 'example');
  assert.equal(output.getElementById('ecBox').nextElementSibling.id, 'check-release-time');
  assert.equal(output.getElementById('check-release-time').nextElementSibling.id, 'practice');
  for (const [id, label] of blocks.map(block => block.toc)) assert.equal(output.querySelector('.lesson-toc a[href="#' + id + '"]').textContent, label);
  page.window.close();
});
