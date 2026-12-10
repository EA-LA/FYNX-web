'use strict';
// [site-qa] run 118: Risk Management "Drawdown recovery table" (hand-worked examples).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { gainNeeded, lossesToReach, winsToRecover, rows, mixedRecovery, parseNumber } = require('../assets/js/drawdown-recovery.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('gain needed to get back: 10% -> 11.11%, 20% -> 25%, 50% -> 100%, 75% -> 300%', () => {
  near(gainNeeded(10), 100 / 9);
  near(gainNeeded(20), 25);
  near(gainNeeded(50), 100);
  near(gainNeeded(75), 300);
});

test('losses in a row at 1% risk compound on the balance left', () => {
  // 0.99^10 = 0.90438 (9.56% down, not yet 10%); 0.99^11 = 0.89534 -> 11
  assert.equal(lossesToReach(10, 1), 11);
  // 0.99^22 = 0.8016, 0.99^23 = 0.7936 -> 23 for 20%
  assert.equal(lossesToReach(20, 1), 23);
  // 0.98^11 = 0.8007, 0.98^12 = 0.7847 -> 12 at 2% risk
  assert.equal(lossesToReach(20, 2), 12);
  // exactly 50% at 50% risk takes one loss, not two
  assert.equal(lossesToReach(50, 50), 1);
});

test('wins to recover at risk x R per win', () => {
  // 1.02^5 = 1.10408 < 1.1111; 1.02^6 = 1.12616 -> 6 wins at 1% x 2R from a 10% drawdown
  assert.equal(winsToRecover(10, 1, 2), 6);
  // 20% down needs x1.25; 1.02^11 = 1.2434, 1.02^12 = 1.2682 -> 12
  assert.equal(winsToRecover(20, 1, 2), 12);
  // 50% down needs x2; 1.04^17 = 1.9479, 1.04^18 = 2.0258 -> 18 at 2% x 2R
  assert.equal(winsToRecover(50, 2, 2), 18);
});

test('rows: standard depths, your depth inserted and marked, balance columns', () => {
  const res = rows({ riskPct: 1, rr: 2, drawdown: 12, balance: 10000 });
  assert.deepEqual(res.rows.map((r) => r.drawdown), [5, 10, 12, 15, 20, 25, 30, 40, 50, 75]);
  const mine = res.rows.find((r) => r.yours);
  assert.equal(mine.drawdown, 12);
  near(mine.left, 8800, 1e-6); near(mine.needed, 1200, 1e-6);
  near(mine.gain, 12 / 88 * 100);
  // 0.99^12 = 0.8864, 0.99^13 = 0.8775 -> 13
  assert.equal(mine.losses, 13);
  // need x1.13636; 1.02^6 = 1.1262, 1.02^7 = 1.1487 -> 7
  assert.equal(mine.wins, 7);
  const same = rows({ riskPct: 1, rr: 2, drawdown: 20 });
  assert.equal(same.rows.length, 9);
  assert.equal(same.rows.filter((r) => r.yours).length, 1);
  assert.equal(same.rows[0].left, null);
});

test('invalid inputs give a message instead of a table', () => {
  assert.match(rows({ riskPct: 0, rr: 2 }).error, /risk per trade/);
  assert.match(rows({ riskPct: 25, rr: 2 }).error, /risk per trade/);
  assert.match(rows({ riskPct: 1, rr: NaN }).error, /reward-to-risk/);
  assert.match(rows({ riskPct: 1, rr: 2, drawdown: 100 }).error, /drawdown/);
  assert.match(rows({ riskPct: 1, rr: 2, balance: -5 }).error, /balance/);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('$10,000'), 10000);
  assert.equal(parseNumber('1.5%'), 1.5);
  assert.ok(Number.isNaN(parseNumber('abc')));
});

test('page wires the widget with 16px fields', () => {
  const html = readFileSync(join(__dirname, '..', 'risk-management.html'), 'utf8');
  for (const id of ['ddrBox', 'ddrRisk', 'ddrRR', 'ddrDepth', 'ddrBalance', 'ddrBody', 'ddrStatus', 'ddrNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /\/assets\/js\/drawdown-recovery\.js\?v=/);
  assert.match(html, /\.ddr-fields input\{[^}]*font-size:16px/);
});

test('custom drawdown is not rounded before calculating recovery or matching a standard row', () => {
  for (const depth of [0.1, 4.99, 12.34, 20.01, 98.95, 99]) {
    const res = rows({ riskPct: 1, rr: 2, drawdown: depth, balance: 10000 });
    const mine = res.rows.find(r => r.yours);
    assert.equal(mine.drawdown, depth);
    assert.equal(res.rows.filter(r => r.yours).length, 1);
    near(mine.gain, depth / (100 - depth) * 100);
    near(mine.left, 10000 * (1 - depth / 100), 1e-6);
    near(mine.needed, 10000 * depth / 100, 1e-6);
    assert.ok(Math.pow(0.99, mine.losses) <= 1 - depth / 100 + 1e-12);
    assert.ok(Math.pow(0.99, mine.losses - 1) > 1 - depth / 100);
    assert.ok(Math.pow(1.02, mine.wins) >= 1 / (1 - depth / 100) - 1e-12);
    assert.ok(Math.pow(1.02, mine.wins - 1) < 1 / (1 - depth / 100));
  }
  const closeToStandard = rows({ riskPct: 1, rr: 2, drawdown: 20.01 });
  assert.equal(closeToStandard.rows.find(r => r.drawdown === 20).yours, false);
});

test('ambiguous numbers and wrong units are rejected rather than concatenated', () => {
  for (const [unit, invalid] of [
    ['%', ['1,5%', '0,5', '1 0', '$1', '%', '1%2']],
    ['R', ['1,5', '1 0', '2%', '$2']],
    ['USD', ['1,5', '10,00', '1,,000', '1 0', '$', '5%', '1$2']]
  ]) {
    for (const text of invalid) assert.ok(Number.isNaN(parseNumber(text, unit)), unit + ': ' + text);
  }
  assert.equal(parseNumber('1.5%', '%'), 1.5);
  assert.equal(parseNumber('.5', 'R'), 0.5);
  assert.equal(parseNumber(' $10,000.50 ', 'USD'), 10000.5);
  assert.equal(parseNumber('  ', 'USD'), null);
  assert.ok(rows({riskPct: parseNumber('1,5%', '%'), rr: 2}).error);
  assert.ok(rows({riskPct: 1, rr: 2, balance: parseNumber('$', 'USD')}).error);
  const html = readFileSync(join(__dirname, '..', 'risk-management.html'), 'utf8');
  for (const id of ['ddrRisk', 'ddrRR', 'ddrDepth', 'ddrBalance']) assert.ok(html.includes('id="' + id + '" aria-describedby="ddrFormat"'));
  assert.ok(html.includes('id="ddrFormat"'));
});

test('optional starting balance shows loss and remaining balance for every drawdown', () => {
  const { JSDOM } = require('jsdom');
  const root = join(__dirname, '..');
  const html = readFileSync(join(root, 'risk-management.html'), 'utf8');
  const { window } = new JSDOM(html, { runScripts: 'outside-only' });
  try {
    const doc = window.document;
    const get = id => doc.getElementById(id);
    window.eval(readFileSync(join(root, 'assets/js/drawdown-recovery.js'), 'utf8'));
    if (doc.readyState === 'loading') doc.dispatchEvent(new window.Event('DOMContentLoaded'));
    const set = (id, value) => {
      get(id).value = value;
      get(id).dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const rows = () => [...get('ddrBody').querySelectorAll('tr')];
    const amounts = row => [...row.cells].slice(1, 3).map(cell => cell.textContent);
    const headers = () => [get('ddrBalHead').hidden, get('ddrLossHead').hidden];
    assert.deepEqual(headers(), [true, true]);
    assert.ok(rows().every(row => row.cells.length === 4));
    set('ddrBalance', '10000');
    assert.deepEqual(headers(), [false, false]);
    assert.ok(rows().every(row => row.cells.length === 6));
    assert.deepEqual(amounts(rows()[0]), ['$9,500', '$500.00']);
    assert.deepEqual(amounts(rows().find(row => row.cells[0].textContent === '50%')), ['$5,000', '$5,000']);
    set('ddrDepth', '12');
    assert.deepEqual(amounts(rows().find(row => row.classList.contains('ddr-yours'))), ['$8,800', '$1,200']);
    set('ddrBalance', '2000');
    assert.deepEqual(amounts(rows().find(row => row.classList.contains('ddr-yours'))), ['$1,760', '$240.00']);
    set('ddrBalance', 'invalid');
    assert.deepEqual(headers(), [true, true]);
    assert.equal(rows().length, 0);
    assert.equal(get('ddrStatus').hidden, false);
    set('ddrBalance', '');
    assert.equal(get('ddrStatus').hidden, true);
    assert.deepEqual(headers(), [true, true]);
    assert.ok(rows().every(row => row.cells.length === 4));
    const scroll = doc.querySelector('.ddr-scroll');
    assert.equal(scroll.tabIndex, 0);
    assert.equal(scroll.getAttribute('aria-label'), 'Drawdown recovery results');
  } finally {
    window.close();
  }
});

test('drawdown note distinguishes crossing a threshold from recovery at that exact depth', () => {
  const { JSDOM } = require('jsdom');
  const root = join(__dirname, '..');
  const { window } = new JSDOM(readFileSync(join(root, 'risk-management.html'), 'utf8'), { runScripts: 'outside-only' });
  try {
    const doc = window.document;
    for (const [id, value] of [['ddrRisk', '20'], ['ddrRR', '0.1'], ['ddrDepth', '5'], ['ddrBalance', '10000']]) doc.getElementById(id).value = value;
    window.eval(readFileSync(join(root, 'assets/js/drawdown-recovery.js'), 'utf8'));
    if (doc.readyState === 'loading') doc.dispatchEvent(new window.Event('DOMContentLoaded'));
    const note = doc.getElementById('ddrNote');
    assert.match(note.textContent, /1 consecutive loss reaches or exceeds a 5% drawdown/);
    assert.match(note.textContent, /From exactly 5% down/);
    assert.match(note.textContent, /3 consecutive wins/);
    assert.match(note.textContent, /At that drawdown, on \$10,000 that is \$500\.00 lost and \$9,500 left/);
    doc.getElementById('ddrRisk').value = '1';
    doc.getElementById('ddrRisk').dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.match(note.textContent, /6 consecutive losses reach or exceed a 5% drawdown/);
    assert.match(doc.querySelector('.ddr-table thead').textContent, /Losses to reach/);
    assert.match(doc.querySelector('.ddr-table thead').textContent, /Wins from depth/);
  } finally { window.close(); }
});


test('mixed recovery compounds each trade off remaining equity rather than the prior peak', () => {
  const base = {riskPct: 10, rr: 2, drawdown: 20};
  const result = mixedRecovery({...base, wins: 2, losses: 1});
  near(result.ratio, 1.0368);
  near(result.gapPct, 3.68);
  near(mixedRecovery({...base, wins: 0, losses: 0}).gapPct, -20);
  const exact = mixedRecovery({riskPct: 5, rr: 5, drawdown: 20, wins: 1, losses: 0});
  near(exact.gapPct, 0);
});

test('mixed recovery rejects unavailable assumptions and unsupported counts', () => {
  const input = {riskPct: 1, rr: 2, drawdown: 20, wins: 2, losses: 1};
  for (const invalid of [{wins:101}, {wins:1.2}, {losses:-1}, {drawdown:100}, {drawdown:null}, {rr:0}])
    assert.equal(mixedRecovery({...input,...invalid}), null);
  assert.ok(Number.isFinite(mixedRecovery({...input,riskPct:20,rr:20,wins:100,losses:100}).ratio));
});

test('mixed recovery uses the custom drawdown, explains broken assumptions and leaves the table intact', () => {
  const { JSDOM } = require('jsdom');
  const root = join(__dirname, '..');
  const dom = new JSDOM(readFileSync(join(root,'risk-management.html'),'utf8'), {runScripts:'outside-only'});
  const {window} = dom, doc = window.document, get = id => doc.getElementById(id);
  const set = (id,value) => {const e=get(id); e.value=value; e.dispatchEvent(new window.Event('input',{bubbles:true}));};
  try {
    window.eval(readFileSync(join(root,'assets/js/drawdown-recovery.js'),'utf8'));
    doc.dispatchEvent(new window.Event('DOMContentLoaded'));
    const result = get('ddrMixResult');
    assert.equal(result.textContent,'');
    set('ddrRisk','10');set('ddrBalance','10000');set('ddrMixWins','2');set('ddrMixLosses','1');
    assert.match(result.textContent,/20% below.*3\.68% above.*\$10,368\.00/);
    const first=get('ddrBody').firstElementChild;
    set('ddrMixWins','1');
    assert.equal(get('ddrBody').firstElementChild,first,'count edits must not rebuild the recovery table');
    assert.match(result.textContent,/1 win and 1 loss.*13\.60% below.*\$8,640\.00/);
    set('ddrDepth','10');assert.match(result.textContent,/Starting 10% below the peak/);
    set('ddrMixWins','1000');assert.match(result.textContent,/whole numbers from 0 to 100/);
    set('ddrRisk','invalid');assert.match(result.textContent,/Correct the recovery-table inputs/);
    set('ddrMixWins','');set('ddrMixLosses','');assert.equal(result.textContent,'');
  } finally { window.close(); }
});


test('recovery CSV exports validated assumptions, exact custom depth and optional dollar amounts', () => {
  const { recoveryCSV } = require('../assets/js/drawdown-recovery.js');
  const base = { riskPct: 1, rr: 2, drawdown: 12 };
  const lines = recoveryCSV(base).trim().split('\r\n');
  assert.equal(lines.length, 11);
  assert.equal(lines[0], 'Drawdown (%),Your drawdown,Gain to recover (%),Consecutive losses to reach,Consecutive wins from depth,Risk per trade (%),Reward-to-risk (R)');
  assert.ok(lines.includes('12,Yes,13.636364,13,7,1,2'));
  assert.ok(!lines[0].includes('USD'));
  const funded = recoveryCSV({...base, balance: 10000}).trim().split('\r\n');
  assert.match(funded[0], /Starting balance \(USD\),Balance left \(USD\),Amount lost \(USD\)$/);
  assert.ok(funded.includes('12,Yes,13.636364,13,7,1,2,10000.00,8800.00,1200.00'));
  assert.ok(recoveryCSV({...base,drawdown:20.01}).includes('20.01,Yes,'));
  assert.equal(recoveryCSV({...base, riskPct: NaN}), null);
  assert.equal(recoveryCSV({...base, balance: -1}), null);
});

test('recovery download updates with table inputs and removes stale results on validation failure', () => {
  const { JSDOM } = require('jsdom');
  const root = join(__dirname, '..');
  const dom = new JSDOM(readFileSync(join(root,'risk-management.html'),'utf8'), {runScripts:'outside-only'});
  const {window} = dom, doc = window.document, get = id => doc.getElementById(id);
  const link = get('ddrExport');
  const set = (id,value) => {const field=get(id); field.value=value; field.dispatchEvent(new window.Event('input',{bubbles:true}));};
  const csv = () => decodeURIComponent(link.getAttribute('href').split(',').slice(1).join(','));
  try {
    assert.equal(link.hidden, true);
    window.eval(readFileSync(join(root,'assets/js/drawdown-recovery.js'),'utf8'));
    if (doc.readyState === 'loading') doc.dispatchEvent(new window.Event('DOMContentLoaded'));
    assert.equal(link.hidden, false);
    assert.equal(link.download, 'fynx-drawdown-recovery.csv');
    assert.ok(!csv().includes('USD'));
    set('ddrDepth','12'); set('ddrBalance','10000');
    assert.match(csv(), /12,Yes,13\.636364,13,7,1,2,10000\.00,8800\.00,1200\.00/);
    set('ddrMixWins','4');
    assert.match(csv(), /12,Yes,13\.636364,13,7,1,2,10000\.00,8800\.00,1200\.00/);
    set('ddrRisk','invalid');
    assert.equal(link.hidden,true);
    assert.equal(link.hasAttribute('href'),false);
    set('ddrRisk','2'); set('ddrBalance','');
    assert.equal(link.hidden,false);
    assert.ok(!csv().includes('USD'));
    assert.match(csv(), /12,Yes,[^\r\n]+,2,2\r\n/);
  } finally { window.close(); }
});

test('minimum wins include compounded losses and preserve exact recovery boundaries', () => {
  const base = {riskPct:10, rr:2, drawdown:20};
  const {winsNeededWithLosses} = require('../assets/js/drawdown-recovery.js');
  assert.equal(winsNeededWithLosses(base,0),2);
  assert.equal(winsNeededWithLosses(base,1),2);
  assert.equal(winsNeededWithLosses(base,2),3);
  assert.ok(mixedRecovery({...base,wins:2,losses:2}).gapPct < 0);
  assert.ok(mixedRecovery({...base,wins:3,losses:2}).gapPct > 0);
  assert.equal(winsNeededWithLosses({riskPct:5,rr:5,drawdown:20},0),1);
  assert.equal(winsNeededWithLosses({riskPct:5,rr:5,drawdown:20.00001},0),2);
  assert.ok(winsNeededWithLosses({riskPct:.1,rr:.1,drawdown:99},100)>100);
  for (const loss of [101,-1,1.5,null,Infinity]) assert.equal(winsNeededWithLosses(base,loss),null);
  assert.equal(winsNeededWithLosses({...base,drawdown:null},0),null);
});

test('the extra wins estimate follows entered losses without changing the recovery table or CSV', () => {
  const {JSDOM}=require('jsdom');
  const root=join(__dirname,'..');
  const {window}=new JSDOM(readFileSync(join(root,'risk-management.html'),'utf8'),{runScripts:'outside-only'});
  const doc=window.document,get=id=>doc.getElementById(id);
  const set=(id,value)=>{const field=get(id);field.value=value;field.dispatchEvent(new window.Event('input',{bubbles:true}));};
  try{
    window.eval(readFileSync(join(root,'assets/js/drawdown-recovery.js'),'utf8'));
    doc.dispatchEvent(new window.Event('DOMContentLoaded'));
    set('ddrRisk','10');set('ddrRR','2');set('ddrMixWins','2');
    const first=get('ddrBody').firstElementChild, csv=get('ddrExport').href, result=get('ddrMixResult');
    assert.doesNotMatch(result.textContent,/at least/);
    set('ddrMixLosses','2');
    assert.match(result.textContent,/With 2 losses, the model needs at least 3 wins in total/);
    assert.equal(get('ddrBody').firstElementChild,first);
    assert.equal(get('ddrExport').href,csv);
    set('ddrMixLosses','0');assert.match(result.textContent,/With 0 losses, the model needs at least 2 wins/);
    set('ddrMixLosses','100');set('ddrRisk','0.1');set('ddrRR','0.1');set('ddrDepth','99');
    assert.match(result.textContent,/above the 100-win input limit/);
    set('ddrMixLosses','101');assert.match(result.textContent,/whole numbers/);assert.doesNotMatch(result.textContent,/at least/);
    set('ddrMixLosses','2');set('ddrRisk','0');assert.doesNotMatch(result.textContent,/at least/);
  } finally{window.close();}
});
