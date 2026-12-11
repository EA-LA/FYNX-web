/* FYNX Market Memory: event history parsing and the statistics engine. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const E = require('../backend/market-memory/events.cjs');
const M = require('../assets/js/market-memory-core.js');
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test('FOMC statements are read from the Fed calendar links only (minutes, notes and bad dates ignored)', () => {
  const html = `<a href="/newsevents/pressreleases/monetary20251210a.htm">Statement</a>
    <a href="/newsevents/pressreleases/monetary20251210a1.htm">Implementation Note</a>
    <a href="/monetarypolicy/fomcminutes20251210.htm">Minutes</a>
    <a href="https://www.federalreserve.gov/newsevents/pressreleases/monetary20200315a.htm">Statement</a>
    <a href="/newsevents/pressreleases/monetary20251210a.htm">dup</a>
    <a href="/newsevents/pressreleases/monetary20250231a.htm">bad date</a>`;
  const rows = E.parseFomcStatements(html, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm');
  assert.deepEqual(rows.map(r => r.date), ['2020-03-15', '2025-12-10']);
  assert.equal(rows[1].statementURL, 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20251210a.htm');
});

test('decision outcome comes from the published target range, not typed in', () => {
  const target = E.parseFredCsv('observation_date,DFEDTARU\n2025-12-08,4.00\n2025-12-09,4.00\n2025-12-10,4.00\n2025-12-11,3.75\n2025-12-12,3.75\n2026-01-27,3.75\n2026-01-28,3.75\n2026-01-29,3.75\n2026-02-02,.\n');
  const out = E.classify([{date: '2025-12-10'}, {date: '2026-01-28'}, {date: '2030-01-01'}], target);
  assert.deepEqual(out.map(o => [o.decision, o.changeBp]), [['cut', -25], ['hold', 0], ['unknown', null]]);
  assert.throws(() => E.parseFredCsv('date;value\n'));
});

test('statement and release times follow New York daylight saving', () => {
  assert.equal(E.statementTimeUTC('2025-12-10'), '2025-12-10T19:00:00.000Z');
  assert.equal(E.statementTimeUTC('2025-07-30'), '2025-07-30T18:00:00.000Z');
  assert.equal(E.nyTimeUTC('2026-03-12', 8, 30), '2026-03-12T12:30:00.000Z');
});

test('an incomplete calendar parse is rejected instead of published', () => {
  const full = []; for (let y = 2016; y < 2026; y++) for (let k = 0; k < 8; k++) full.push({date: `${y}-0${k + 1}-15`});
  assert.doesNotThrow(() => E.checkCompleteness(full, 2026));
  assert.throws(() => E.checkCompleteness(full.filter(d => !d.date.startsWith('2019-03')), 2026), /2019/);
});

test('the fetch path builds decisions from every calendar page and keeps old rows when the Fed is unreachable', async () => {
  const pages = {};
  for (let y = 2016; y <= 2020; y++) pages[E.FED_PAGES(y)] = Array.from({length: 8}, (_, k) => `/newsevents/pressreleases/monetary${y}${String(k + 1).padStart(2, '0')}15a.htm /monetarypolicy/fomcminutes${y}${String(k + 1).padStart(2, '0')}15.htm`).join(' ');
  pages[E.FED_PAGES(2021)] = Array.from({length: 5}, (_, i) => Array.from({length: 8}, (_, k) => `/newsevents/pressreleases/monetary${2021 + i}${String(k + 1).padStart(2, '0')}15a.htm`).join(' ')).join(' ');
  pages[E.FRED_TARGET] = 'observation_date,DFEDTARU\n2016-01-01,0.50\n2026-01-01,0.50\n';
  const now = Date.parse('2026-12-11T00:00:00Z');
  const doc = await E.fomc(null, {now, fetcher: async url => { if (!(url in pages)) throw new Error('404 ' + url); return pages[url]; }});
  assert.equal(doc.count, 80); assert.equal(doc.events[0].date, '2016-01-15'); assert.equal(doc.outcomeStatus, 'available');
  assert.ok(doc.events.every(e => e.calendarURL.startsWith('https://www.federalreserve.gov/')));
  const kept = await E.buildEvents({previous: {fomc: doc}, calendar: null, releaseDays: [], now, fetcher: async () => { throw new Error('offline'); }});
  assert.equal(kept.fomc.events.length, 80); assert.equal(kept.fomc.status, 'delayed'); assert.match(kept.notes[0], /Keeping 80/);
});

test('the release archive only grows, fills in actual values later and ignores low-importance rows', () => {
  const cal = t => ({source: 'Forex Factory weekly calendar', all: [
    {id: 'a', stableEventID: 'S1', time: '2026-12-10T13:30:00.000Z', title: 'CPI m/m', currency: 'USD', impact: 'high', forecast: '0.3%', previous: '0.2%', ...(t ? {actual: '0.4%'} : {})},
    {id: 'b', time: '2026-12-10T10:00:00.000Z', title: 'Minor', currency: 'EUR', impact: 'low'}]});
  const first = E.archiveReleases([], cal(false), '2026-12-09T00:00:00Z');
  assert.equal(first.length, 1); assert.equal(first[0].actual, null);
  const second = E.archiveReleases([...first, {id: 'OLD', time: '2026-11-01T00:00:00.000Z', title: 'Old row', currency: 'GBP', impact: 'high'}], cal(true), '2026-12-11T00:00:00Z');
  assert.equal(second.length, 2, 'older rows are never dropped');
  const cpi = second.find(r => r.id === 'S1');
  assert.equal(cpi.actual, '0.4%'); assert.equal(cpi.firstSeenAt, '2026-12-09T00:00:00Z');
});

/* ---- engine ---- */
function bars(closes, start = '2024-01-01') {
  return closes.map((c, i) => ({time: new Date(Date.parse(start) + i * 86400000).toISOString(), open: c, high: c * 1.01, low: c * 0.99, close: c}));
}

test('the base is the close before the event day; the 24h window is the event day close (no look-ahead)', () => {
  const s = M.series(bars([100, 101, 102, 110, 111, 112, 113, 114, 115, 116, 117, 118]));
  const m = M.measure(s, '2024-01-04', {days: 0});
  assert.equal(m.base, 102); assert.equal(m.close, 110); near(m.pct, (110 / 102 - 1) * 100);
  const w = M.measure(s, '2024-01-04', {days: 7});
  assert.equal(w.to, '2024-01-11'); assert.equal(w.close, 117);
  assert.equal(M.measure(s, '2024-01-10', {days: 7}), null, 'a window that has not finished is not measured');
});

test('weekends: a Saturday event is measured on the next trading bar', () => {
  // 2024-01-05 is a Friday; drop Saturday/Sunday bars.
  const raw = bars([100, 101, 102, 103, 104, 0, 0, 105, 106, 107]).filter((b, i) => i !== 5 && i !== 6);
  const s = M.series(raw);
  const m = M.measure(s, '2024-01-06', {days: 0});
  assert.equal(m.from, '2024-01-05'); assert.equal(m.to, '2024-01-08');
});

test('study: intraday windows are reported unavailable, small samples flagged, stats match hand calculation', () => {
  const closes = []; let p = 100; for (let i = 0; i < 400; i++) { p *= i % 2 ? 1.001 : 0.999; closes.push(+p.toFixed(6)); }
  // Make 10 event days move +2% on the day.
  const b = bars(closes);
  const events = [];
  for (let k = 0; k < 10; k++) { const i = 50 + k * 30; b[i].close = b[i - 1].close * 1.02; b[i].high = b[i].close * 1.01; events.push({date: b[i].time.slice(0, 10)}); }
  const r = M.study(b, events, {horizons: ['1m', '1d', '7d']});
  assert.equal(r.horizons[0].status, 'needs-intraday');
  const d = r.horizons.find(h => h.id === '1d');
  assert.equal(d.status, 'ok'); assert.equal(d.event.n, 10); assert.equal(d.event.up, 10);
  near(d.event.median, 2, 1e-9);
  assert.ok(d.sizeRatio > 10, 'event days move far more than ordinary days');
  assert.ok(d.test.p < 0.001);
  assert.ok(d.baseline.n > 300 && d.baseline.n < 400, 'baseline excludes event days');
  const small = M.study(b, events.slice(0, 3), {horizons: ['1d']});
  assert.equal(small.horizons[0].status, 'small-sample');
  assert.match(M.sentence(small.horizons[0], 'Gold', 'Fed decision'), /too small a sample/);
});

test('statistics: Wilson interval and Student-t p-values match reference values', () => {
  const w = M.wilson(7, 10); near(w.lo, 0.3968, 1e-4); near(w.hi, 0.8922, 1e-4);
  near(M.tTwoSided(2.228, 10), 0.05, 2e-4);     // t(0.975, 10) = 2.228
  near(M.tTwoSided(1.96, 1e6), 0.05, 2e-4);
  assert.equal(M.study(bars([1, 2, 3]), []).status, 'insufficient-history');
});

test('invalid bars are dropped, duplicates collapsed', () => {
  const s = M.series([{time: '2024-01-02', open: 1, high: 2, low: 0.5, close: 1.5}, {time: '2024-01-02T00:00:00Z', open: 1, high: 2, low: 0.5, close: 1.6}, {time: '2024-01-03', open: -1, high: 2, low: 0.5, close: 1}, {time: '2024-01-04', open: 1, high: 0.9, low: 0.5, close: 1}]);
  assert.equal(s.length, 1);
});

test('average path: offset 0 is the event day, the base is the prior close, ordinary days excluded', () => {
  const closes = Array.from({length: 120}, (_, i) => 100 + i * 0); const b = bars(closes);
  b[60].close = 103; b[60].high = 104; for (let i = 61; i < 120; i++) { b[i].close = 103; b[i].open = 103; b[i].high = 104; b[i].low = 102; }
  const p = M.path(b, [b[60].time.slice(0, 10)], {before: 2, after: 5});
  assert.equal(p.events, 1);
  assert.deepEqual(p.event.map(r => r.k), [-2, -1, 0, 1, 2, 3, 4, 5]);
  near(p.event.find(r => r.k === -1).mean, 0); near(p.event.find(r => r.k === 0).mean, 3);
});

test('release values and surprises are parsed in their own units', () => {
  assert.equal(M.parseValue('215K'), 215000); assert.equal(M.parseValue('-1.2M'), -1200000); assert.equal(M.parseValue('0.4%'), 0.4); assert.equal(M.parseValue('<0.1%'), 0.1);
  assert.equal(M.parseValue('n/a'), null); assert.equal(M.parseValue(null), null);
  assert.equal(M.surprise({actual: '0.4%', forecast: '0.3%'}), 'above'); assert.equal(M.surprise({actual: '200K', forecast: '210K'}), 'below');
  assert.equal(M.surprise({actual: '0.3%', forecast: '0.3%'}), 'inline'); assert.equal(M.surprise({actual: '0.3%'}), null);
});

test('statements without minutes and without a rate change are "other", not decisions', () => {
  const minutes = E.parseFomcMinutes('<a href="/monetarypolicy/fomcminutes20191030.htm">x</a> fomcminutes20200315.htm fomcminutes20251210.htm');
  assert.equal(E.statementKind({date: '2019-10-30', changeBp: -25}, minutes), 'meeting');
  assert.equal(E.statementKind({date: '2019-10-11', changeBp: 0}, minutes), 'other');
  assert.equal(E.statementKind({date: '2020-03-03', changeBp: -50}, minutes), 'unscheduled');
  assert.equal(E.statementKind({date: '2026-01-28', changeBp: 0}, minutes), 'meeting', 'minutes not out yet');
});

test('Terminal Market Memory matches actual markets and discloses proxies and missing archives', () => {
  const route = new Map(), seen = [];
  const window = {FynxMarketMemoryUI: {
    MARKETS:[['EURUSD','EUR/USD'],['USDJPY','USD/JPY'],['XAUUSD','Gold'],['SPX500','US 500 CFD'],['NAS100','US Tech 100 CFD'],['US30','US 30 CFD'],['BTCUSD','Bitcoin']],
    mount(_host,options){seen.push(options);}
  }};
  const {readFileSync} = require('node:fs'), {join} = require('node:path');
  new Function('window',readFileSync(join(__dirname,'../assets/js/terminal/market-memory.js'),'utf8'))(window);
  const T={S:{}, el:(_tag,_class,text)=>text||{}, PAGE_NAMES:[], shortOf:s => ({'^DJI':'INDU','^NDX':'NDX','JPY=X':'USDJPY'}[s] || s.replace(/=F$|-USD$|=X$/g,''))};
  window.FynxTerminalPlugins[0](T,{add:(name,_label,render)=>route.set(name,render)});
  for (const [symbol, market, note] of [
    [null,undefined,null],['EURUSD=X','EURUSD',null],['JPY=X','USDJPY',null],['XAUUSD','XAUUSD',null],
    ['BTC-USD','BTCUSD',null],['US30','US30',null],['^DJI','US30',/US 30 CFD as a proxy for \^DJI/],
    ['SPY','SPX500',/US 500 CFD as a proxy for SPY/],['ES=F','SPX500',/as a proxy for ES=F/],
    ['^NDX','NAS100',/US Tech 100 CFD/],['AAPL',undefined,/No archived prices for AAPL/],
    ['ES',undefined,/No archived prices for ES/],
    ['GC=F',undefined,/No archived prices for GC=F/],['GOLD',undefined,/No archived prices for GOLD/],
    ['EURUSD-X',undefined,/No archived prices for EURUSD-X/]
  ]) {
    T.S.sym=symbol?{symbol}:null;
    const appended=[];
    route.get(note?'mm':'memory')({append(...children){appended.push(...children);}});
    assert.deepEqual(seen.at(-1),market?{variant:'terminal',market}:{variant:'terminal'},String(symbol));
    if(note) assert.match(appended[1],note);
    else assert.equal(appended.length,2,String(symbol));
  }
});
