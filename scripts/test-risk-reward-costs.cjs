'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('tools/risk-reward.html');
const decimalInput = read('assets/js/calculator-decimal-input.js');
const decimal = read('assets/vendor/decimal.js');
const script = read('assets/js/risk-reward-costs.js');
const existing = Array.from(html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g), m => m[1])
  .find(code => code.includes('function calculate(){') && code.includes('const el = {'));
const outputs = ['netStopLoss', 'netTargetResult', 'netCostRatio', 'netCostBreakEven'];

function open(t, locale = "en-US", page = html) {
  const dom = new JSDOM(page, { runScripts: 'outside-only', url: 'https://www.fynxfinanceworld.com/tools/risk-reward.html' });
  t.after(() => dom.window.close());
  const el = id => dom.window.document.getElementById(id);
  assert.equal(el('compareRiskRewardCosts').disabled, true);
  Object.defineProperty(dom.window.navigator, "language", {value: locale});
  dom.window.eval(decimalInput);
  dom.window.eval(decimal);
  dom.window.eval(existing);
  dom.window.eval(script);
  assert.equal(el('compareRiskRewardCosts').disabled, false);
  const set = (id, value, event = 'input') => {
    el(id).value = value;
    el(id).dispatchEvent(new dom.window.Event(event, { bubbles: true }));
  };
  return {
    el,
    set,
    setup(entry = '100', stop = '98', target = '106', cost = '0.5') {
      Object.entries({ entry, sl: stop, tp: target, roundTripUnitCost: cost }).forEach(([id, value]) => set(id, value));
    },
    compare() {
      el('compareRiskRewardCosts').click();
      return outputs.map(id => el(id).textContent);
    }
  };
}

test('public page mounts the comparison after Decimal and does not change the gross calculator or share fields', t => {
  const p = open(t);
  const doc = p.el('riskRewardCosts').ownerDocument;
  const sources = Array.from(doc.scripts, s => s.getAttribute('src') || '');
  assert.ok(sources.findIndex(src => src.includes('/decimal.js')) <
    sources.findIndex(src => src === '/assets/js/risk-reward-costs.js?v=20261208-target'));
  assert.equal(sources.filter(src => src.includes('risk-reward-costs.js')).length, 1);
  p.setup();
  p.el('calcBtn').click();
  assert.equal(p.el('rrOut').textContent, '3.00');
  assert.equal(p.el('beOut').textContent, '25.0%');
  assert.deepEqual(p.compare(), ['2.50', '5.50', '3.00 : 1 before → 2.20 : 1 after', '25.00% before → 31.25% after']);
  assert.equal(p.el('rrOut').textContent, '3.00');
  assert.equal(p.el('shareScenarioBtn').dataset.scenarioFields, 'entry,sl,tp,winRate');
  assert.equal(p.el('roundTripUnitCost').name, '');
  assert.equal(doc.getElementById('resultsCard').contains(p.el('riskRewardCosts')), false);
  assert.doesNotMatch(script, /fetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|clipboard|navigator\.share/);
});

test('short setup with 0 cost is equivalent to the previous gross metrics', t => {
  const p = open(t);
  p.setup('100', '102', '94', '0');
  assert.deepEqual(p.compare(), ['2.00', '6.00', '3.00 : 1 before → 3.00 : 1 after', '25.00% before → 25.00% after']);
});

test('cost equal to reward is not confused with an impossible or profitable target', t => {
  const p = open(t);
  p.setup('1.10000', '1.09990', '1.10030', '.00030');
  assert.deepEqual(p.compare(), ['0.0004', '0.00', '3.00 : 1 before → No positive reward after costs', '25.00% before → 100.00% after']);
  assert.match(p.el('riskRewardCostStatus').textContent, /target only covers costs/);
  p.set('roundTripUnitCost', '.00031');
  assert.deepEqual(p.compare(), ['0.00041', '-0.00001', '3.00 : 1 before → No positive reward after costs', '25.00% before → Not possible after costs']);
});

test('tiny positive net reward does not display as zero or a literal 100% threshold', t => {
  const p = open(t);
  p.setup('1.10000', '1.00000', '1.20000', '0.099999999999');
  assert.deepEqual(p.compare(), ['0.199999999999', '0.000000000001', '1.00 : 1 before → less than 0.01 : 1 after', '50.00% before → just under 100% after']);
});

test('rejects invalid inputs without leaving stale data and Clear resets only the expected fields', t => {
  const p = open(t);
  p.setup();
  p.compare();
  assert.equal(p.el('riskRewardCostResults').hidden, false);
  p.set('tp', '97', 'change');
  assert.equal(p.el('riskRewardCostResults').hidden, true);
  assert.match(p.el('riskRewardCostStatus').textContent, /Inputs changed/);
  assert.deepEqual(p.compare(), ['', '', '', '']);
  assert.match(p.el('riskRewardCostStatus').textContent, /opposite sides/);
  p.setup();
  for (const bad of ['', '-1', '1e2', '0x11', '1,2,3', 'NaN', '1000000000001', '0.0000000000001']) {
    p.set('roundTripUnitCost', bad);
    assert.deepEqual(p.compare(), ['', '', '', '']);
    assert.match(p.el('riskRewardCostStatus').textContent, /Enter a cost/);
  }
  p.setup();
  p.compare();
  p.el('clearBtn').click();
  assert.equal(p.el('roundTripUnitCost').value, '0');
  assert.equal(p.el('riskRewardCostResults').hidden, true);
  assert.equal(p.el('riskRewardCostStatus').textContent, '');
  assert.equal(p.el('entry').value, '');
});

test('decimal comma uses the same values in the gross and after-cost results', t => {
  const p=open(t, 'es-ES');
  p.setup('1,20','1,1','1,30','0,01');
  p.el('calcBtn').click();
  assert.equal(p.el('entry').value,'1,20');
  assert.equal(p.el('rrOut').textContent,'1.00');
  assert.equal(p.el('beOut').textContent,'50.0%');
  assert.deepEqual(p.compare(),['0.11','0.09','1.00 : 1 before → 0.82 : 1 after','50.00% before → 55.00% after']);
  p.set('sl','1,1,0');
  p.el('calcBtn').click();
  assert.equal(p.el('rrOut').textContent,'—');
  assert.equal(p.el('riskRewardCostResults').hidden,true);
});

test('modeled average uses existing win rate and shows a positive gross outcome turning negative after cost', t => {
  const p=open(t);
  p.setup();
  p.compare();
  assert.equal(p.el('netCostExpectancyRow').hidden,true);
  p.set('winRate','30%');
  assert.equal(p.el('riskRewardCostResults').hidden,true);
  p.compare();
  assert.equal(p.el('netCostExpectancyRow').hidden,false);
  assert.equal(p.el('netCostExpectancy').textContent,'+0.40 before → -0.10 after costs at a 30% win rate.');
  p.set('winRate','31.25');
  p.compare();
  assert.equal(p.el('netCostExpectancy').textContent,'+0.50 before → 0.00 after costs at a 31.25% win rate.');
  p.set('winRate','31.250000000001');
  p.compare();
  assert.match(p.el('netCostExpectancy').textContent,/→ \+0\.00000000000008 after/);
  p.set('winRate','');
  p.compare();
  assert.equal(p.el('netCostExpectancyRow').hidden,true);
  assert.equal(p.el('netCostExpectancy').textContent,'');
});

test('invalid optional win rates still leave the core cost comparison usable; blank cost is not zero', t => {
  const p=open(t);
  p.setup('100','102','94','0');
  p.set('winRate','30');
  p.compare();
  assert.equal(p.el('netCostExpectancy').textContent,'+0.40 before → +0.40 after costs at a 30% win rate.');
  for(const bad of ['0','100','100.1','-1','1e2','30%%']){
    p.set('winRate',bad);p.compare();
    assert.match(p.el('netCostExpectancy').textContent,/Not calculated/);
    assert.equal(p.el('netCostRatio').textContent,'3.00 : 1 before → 3.00 : 1 after');
  }
  p.set('winRate','30');
  p.set('roundTripUnitCost','');
  assert.deepEqual(p.compare(),['','','','']);
  assert.equal(p.el('netCostExpectancyRow').hidden,true);
  p.set('roundTripUnitCost','0');
  p.compare();
  p.el('clearBtn').click();
  assert.equal(p.el('netCostExpectancy').textContent,'');
  assert.equal(p.el('winRate').value,'');
});

test('decimal comma works and older markup remains compatible with the updated script', t => {
  const p=open(t,'es-ES');
  p.setup('100','98','106','0,50');
  p.set('winRate','30,5 %');p.compare();
  assert.equal(p.el('netCostExpectancy').textContent,'+0.44 before → -0.06 after costs at a 30.5% win rate.');
  const old=open(t,'en-US',html.replace(/<div id="netCostExpectancyRow"[^]*?<\/div>/,''));
  old.setup();old.set('winRate','30%');
  assert.equal(old.compare()[3],'25.00% before → 31.25% after');
  assert.equal(old.el('netCostExpectancy'),null);
});

test('modeled break-even target inverts the cost equation and rounds outward for either side', t => {
  const p = open(t);
  p.setup(); p.set('winRate','30%'); p.compare();
  assert.match(p.el('netCostTarget').textContent, /^106[.]333333333334 or higher/);
  const long = p.el('netCostTarget').textContent.split(' ')[0];
  p.set('tp', long); p.compare();
  assert.doesNotMatch(p.el('netCostExpectancy').textContent.split(' → ')[1], /^-/);
  p.setup('100','102','94','0.50'); p.compare();
  assert.match(p.el('netCostTarget').textContent, /^93[.]666666666666 or lower/);
  const short = p.el('netCostTarget').textContent.split(' ')[0];
  p.set('tp', short); p.compare();
  assert.doesNotMatch(p.el('netCostExpectancy').textContent.split(' → ')[1], /^-/);
  p.set('winRate','31.25'); p.compare();
  assert.match(p.el('netCostTarget').textContent, /^94[.]00 or lower/);
});
test('no unsupported targets and no stale output after editing, clearing or invalidating the win rate', t => {
  const p = open(t);
  const checkHidden = () => {
    assert.equal(p.el('netCostTargetRow').hidden,true);
    assert.equal(p.el('netCostTarget').textContent,'');
  };
  p.setup('10','20','5','0');p.set('winRate','50');p.compare();
  assert.match(p.el('netCostTarget').textContent,/No qualifying short/);
  p.set('winRate','51');checkHidden();p.compare();
  assert.match(p.el('netCostTarget').textContent,/^0[.]392156862745 or lower/);
  p.setup('999999999999','999999999998','1000000000000','0');p.set('winRate','25');p.compare();
  assert.match(p.el('netCostTarget').textContent,/No qualifying long/);
  p.set('winRate','0');p.compare();checkHidden();
  p.set('winRate','');p.compare();checkHidden();
  p.setup();p.set('winRate','30');p.compare();p.el('clearBtn').click();checkHidden();
});
