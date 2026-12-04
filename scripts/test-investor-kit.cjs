/* Investor kit core: broker CSV import (Fidelity, Schwab, Robinhood, IBKR, holdings snapshots), Wealthfolio export,
 * time-weighted real return vs SPY on adjusted closes, and the morning brief's opinion filter and ranking. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const K = require('../assets/js/terminal/investor-kit-core.js');

test('numbers and dates in broker formats', () => {
  assert.equal(K.num('$1,234.50'), 1234.5); assert.equal(K.num('(12.30)'), -12.3); assert.equal(K.num('-$5'), -5); assert.equal(K.num('--'), null);
  assert.equal(K.day('01/05/2026 as of 01/02/2026'), '2026-01-05'); assert.equal(K.day('2026-01-05, 10:31:00'), '2026-01-05');
  assert.equal(K.day('20260105'), '2026-01-05'); assert.equal(K.day('1/5/26'), '2026-01-05'); assert.equal(K.day('Jan 5, 2026'), '2026-01-05'); assert.equal(K.day('02/30/2026'), null);
});

const fidelity = `Brokerage

Run Date,Action,Symbol,Description,Type,Quantity,Price ($),Commission ($),Fees ($),Amount ($),Settlement Date
01/02/2026,YOU BOUGHT APPLE INC (AAPL) (Cash),AAPL,APPLE INC,Cash,10,200,,0.02,-2000.02,01/05/2026
02/14/2026,DIVIDEND RECEIVED APPLE INC (AAPL) (Cash),AAPL,APPLE INC,Cash,,,,,2.60,
03/03/2026,"YOU SOLD MICROSOFT CORP (MSFT) (Cash)",MSFT,MICROSOFT CORP,Cash,-2,400,,,799.98,03/05/2026
12/20/2025,YOU BOUGHT MICROSOFT CORP (MSFT) (Cash),MSFT,MICROSOFT CORP,Cash,5,380,,,-1900,
01/15/2026,ELECTRONIC FUNDS TRANSFER RECEIVED (Cash),,No Description,Cash,,,,,5000,

"Date downloaded 12/03/2026"`;
test('Fidelity activity export: buys, sells, dividends and deposits; positions replayed at average cost', () => {
  const r = K.importBroker(fidelity);
  assert.equal(r.kind, 'activities');
  assert.deepEqual(r.activities.map(a => a.type), ['BUY', 'BUY', 'DEPOSIT', 'DIVIDEND', 'SELL']);
  const msft = r.holdings.find(h => h.symbol === 'MSFT'), aapl = r.holdings.find(h => h.symbol === 'AAPL');
  assert.equal(msft.quantity, 3); assert.equal(msft.costBasis, 1140); assert.equal(aapl.quantity, 10); assert.equal(aapl.costBasis, 2000.02);
  assert.deepEqual(K.dividendsBy(r.activities, 2026), {total: 2.6, by: {AAPL: 2.6}});
  const csv = K.wealthfolioCsv(r).trim().split('\n');
  assert.equal(csv[0], 'date,symbol,quantity,activityType,unitPrice,currency,fee,amount');
  assert.ok(csv.includes('2026-01-15,$CASH-USD,,DEPOSIT,,USD,0,5000'));
  assert.ok(csv.includes('2026-01-02,AAPL,10,BUY,200,USD,0.02,2000.02'));
});
test('Schwab and Robinhood activity wording', () => {
  const schwab = `"Transactions  for account XXXX-1234"\n"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"\n"03/02/2026 as of 02/27/2026","Reinvest Dividend","VTI","VANGUARD TOTAL","","","","$12.34"\n"03/02/2026","Reinvest Shares","VTI","VANGUARD TOTAL","0.05","$246.80","","-$12.34"\n"03/03/2026","Qualified Dividend","KO","COCA COLA","","","","$4.85"\n"03/04/2026","Sell","KO","COCA COLA","1","$70.00","$0.01","$69.99"\n"Transactions Total","","","","","","","$75.84"`;
  const s = K.importBroker(schwab);
  assert.deepEqual(s.activities.map(a => [a.type, a.symbol]), [['DIVIDEND', 'VTI'], ['BUY', 'VTI'], ['DIVIDEND', 'KO'], ['SELL', 'KO']]);
  const rh = `"Activity Date","Process Date","Settle Date","Instrument","Description","Trans Code","Quantity","Price","Amount"\n"1/6/2026","1/6/2026","1/7/2026","NVDA","NVIDIA","Buy","3","$140.00","($420.00)"\n"1/9/2026","1/9/2026","1/9/2026","","ACH Deposit","ACH","","","$1,000.00"\n"2/1/2026","2/1/2026","2/1/2026","NVDA","Cash Div: R/D 2026-01-20","CDIV","","","$0.03"`;
  const h = K.importBroker(rh);
  assert.deepEqual(h.activities.map(a => a.type), ['BUY', 'DEPOSIT', 'DIVIDEND']); assert.equal(h.activities[0].unitPrice, 140); assert.equal(h.activities[0].amount, 420);
});
test('holdings snapshot with cost basis; totals and money-market lines skipped; repeated symbols merged', () => {
  const pos = `Account Number,Account Name,Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total,Average Cost Basis\nZ1,Indiv,AAPL,APPLE INC,10,$230.00,$2300,$1500.00,$150.00\nZ1,Indiv,SPAXX**,MONEY MARKET,,,$420.11,,\nZ2,Roth,AAPL,APPLE INC,5,$230.00,$1150,$900.00,$180.00\nZ2,Roth,BRK.B,BERKSHIRE,2,$480,$960,,$400\n,,Account Total,,,,$4830.11,,`;
  const r = K.importBroker(pos);
  assert.equal(r.kind, 'holdings');
  assert.deepEqual(r.holdings, [{symbol: 'AAPL', quantity: 15, costBasis: 2400, currency: 'USD'}, {symbol: 'BRK-B', quantity: 2, costBasis: 800, currency: 'USD'}]);
  assert.match(K.wealthfolioCsv(r, {asOf: '2026-12-03'}), /2026-12-03,AAPL,15,BUY,160,USD,0,2400/);
  assert.throws(() => K.importBroker('hello,world\n1,2'), /No table/);
});

// Adjusted closes: base Dec 31 = 100 for both; A doubles by the end, SPY +10%.
const dates = ['2025-12-30', '2025-12-31', '2026-01-02', '2026-06-01', '2026-12-02'];
const closes = {dates, series: {A: [100, 100, 120, 150, 200], B: [50, 50, 50, 50, 50], SPY: [500, 500, 510, 530, 550], DEAD: [1, 1, null, null, null]}};
test('real return: constant holdings are value-weighted total return; benchmark and missing symbols reported', () => {
  const r = K.realReturn(closes, {from: '2026-01-01', holdings: [{symbol: 'A', quantity: 1}, {symbol: 'B', quantity: 2}, {symbol: 'DEAD', quantity: 5}]});
  assert.equal(r.base, '2025-12-31'); assert.ok(Math.abs(r.ret - 0.5) < 1e-12); assert.ok(Math.abs(r.bench - 0.1) < 1e-12); assert.ok(Math.abs(r.excess - 0.4) < 1e-12);
  assert.deepEqual(r.missing, ['DEAD']); assert.equal(r.contrib[0].symbol, 'A'); assert.equal(r.contrib[0].weight, 0.5);
});
test('real return: buying more mid-year is a flow, not a gain (time-weighted)', () => {
  const acts = [{date: '2025-06-01', symbol: 'A', type: 'BUY', quantity: 1}, {date: '2026-06-01', symbol: 'A', type: 'BUY', quantity: 9}];
  const r = K.realReturn(closes, {from: '2026-01-01', activities: acts});
  assert.ok(Math.abs(r.ret - 1) < 1e-12, 'A doubled; the big buy at 150 does not change the time-weighted return');
  assert.equal(r.netFlows, 9 * 150); assert.equal(r.endValue, 2000);
});
test('morning brief removes opinion, merges duplicates across holdings and ranks events first', () => {
  const now = Date.parse('2026-12-03T13:00:00Z'), h = x => new Date(now - x * 3600000).toISOString();
  const items = [
    {symbol: 'AAPL', title: 'Is Apple Stock a Buy Now?', publisher: 'The Motley Fool', url: 'https://a/1', publishedAt: h(1)},
    {symbol: 'AAPL', title: '3 Reasons to Buy Nvidia and Apple Forever', publisher: 'Yahoo Finance', url: 'https://a/2', publishedAt: h(1)},
    {symbol: 'AAPL', title: 'Apple and Nvidia sign chip supply deal', publisher: 'Reuters', url: 'https://a/3', publishedAt: h(5)},
    {symbol: 'NVDA', title: 'Apple and Nvidia sign chip supply deal', publisher: 'Reuters', url: 'https://a/3', publishedAt: h(5)},
    {symbol: 'NVDA', title: 'Nvidia shares drift in quiet trade', publisher: 'Barron’s', url: 'https://a/4', publishedAt: h(2)},
    {symbol: 'KO', title: 'Coca-Cola reports quarterly results, raises dividend', publisher: 'AP', url: 'https://a/5', publishedAt: h(10)},
    {symbol: 'KO', title: 'Old news', publisher: 'AP', url: 'https://a/6', publishedAt: h(200)},
    {symbol: 'KO', title: 'Bad link', publisher: 'AP', url: 'http://a/7', publishedAt: h(1)}];
  const b = K.morningBrief(items, {names: {AAPL: 'Apple Inc.', NVDA: 'NVIDIA Corporation', KO: 'Coca-Cola'}, now});
  assert.equal(b.droppedOpinion, 2); assert.equal(b.stale, 1);
  assert.deepEqual(b.top.map(x => x.url), ['https://a/3', 'https://a/5', 'https://a/4']);
  assert.deepEqual(b.top[0].symbols.sort(), ['AAPL', 'NVDA']);
});
