'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

function runCases(source, assert) {
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.textContent = ''; this.handlers = {}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(name, fn) { this.handlers[name] = fn; }
  }
  const nodes = Object.fromEntries(['hdRails','hdAccount','hdCurrency','hdDailyPct','hdTradePct','hdEntry','hdStop','hdRiskOut','hdSizeOut'].map(id => [id, new Node(id)]));
  const doc = {readyState:'complete', getElementById:id => nodes[id] || null, createElement:tag => new Node(tag), addEventListener() {}};
  const saved = {risk:{account:'10000',currency:'USD',dailyPct:'2',tradePct:'0.5'},size:{entry:'100',stop:'98'}};
  const win = {document:doc, localStorage:{getItem:key => key === 'fynx.homeDesk.v1' ? JSON.stringify(saved) : null,setItem() {}},addEventListener() {}};
  // Exercise the actual dashboard script and input listeners without network or timers.
  const noop = () => {};
  new Function('window','setTimeout','setInterval','clearTimeout','clearInterval','fetch','AbortController','URLSearchParams',source)(win,noop,noop,noop,noop,() => new Promise(() => {}),class { abort() {} },class {});
  const rows = () => Object.fromEntries((nodes.hdSizeOut.children.find(n => n.tagName === 'dl')?.children || []).map(n => n.children.map(c => c.textContent)));
  const note = () => nodes.hdSizeOut.children.find(n => n.tagName === 'p')?.textContent || '';
  const set = (id,value) => { nodes[id].value = value; nodes[id].handlers.input(); };
  const percent = x => x.toLocaleString(undefined,{style:'percent',maximumFractionDigits:2});
  const money = x => x.toLocaleString(undefined,{style:'currency',currency:'USD',maximumFractionDigits:2});
  const units = x => x.toLocaleString(undefined,{maximumFractionDigits:4}) + ' units';
  assert.equal(rows()['Stop distance'],percent(0.02));
  assert.equal(rows()['Position / balance'],percent(0.25));
  assert.equal(rows()['Position size'],units(25));
  assert.equal(rows()['Position value'],money(2500));
  assert.equal(rows()['Risk if stopped'],money(50));
  assert.equal(rows().Side,'Long');
  assert.match(note(),/not a margin or buying-power check/);
  set('hdStop','101');
  assert.equal(rows().Side,'Short');
  assert.equal(rows()['Stop distance'],percent(0.01));
  assert.equal(rows()['Position / balance'],percent(0.5));
  set('hdStop','99.9');
  assert.equal(rows()['Position / balance'],percent(5));
  set('hdAccount','20000');
  assert.equal(rows()['Position / balance'],percent(5));
  set('hdStop','99.999');
  assert.equal(rows()['Stop distance'],'<' + percent(0.0001));
  set('hdStop','100');
  assert.equal(Object.keys(rows()).length,0);
  assert.match(note(),/must be different/);
  set('hdStop','');
  assert.equal(Object.keys(rows()).length,0);
  set('hdStop','98');
  assert.equal(rows()['Stop distance'],percent(0.02));
  assert.equal(rows()['Position / balance'],percent(0.25));
  set('hdEntry','1000'); set('hdStop','600');
  assert.equal(rows()['Position size'],units(0.25));
  assert.equal(rows()['Stop distance'],percent(0.4));
  assert.equal(rows()['Position / balance'],percent(0.0125));
  set('hdCurrency','JPY');
  assert.equal(rows()['Stop distance'],percent(0.4));
  assert.equal(rows()['Position / balance'],percent(0.0125));
  set('hdStop','-1');
  assert.equal(Object.keys(rows()).length,0);
}

test('home quick sizing shows stop distance and balance exposure, updates on input and clears invalid results', () => {
  runCases(readFileSync(join(__dirname,'../assets/js/home-desk.js'),'utf8'), assert);
});

function runAlertCases(source, assert) {
  const marker = "  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();";
  assert.ok(source.includes(marker));
  const instrumented = source.replace(marker, '  root.alertTest = {setAlert, quotes};\n' + marker);
  const saved = {watch:['AAPL'], alerts:{AAPL:{level:120,direction:'above',hitAt:null}}};
  const win = {document:{readyState:'complete', getElementById:() => null}, localStorage:{getItem:() => JSON.stringify(saved)}};
  new Function('window',instrumented)(win);
  const {setAlert,quotes} = win.alertTest;
  quotes.data.AAPL = {price:100};
  for (const raw of ['abc','1,5','12oops','1 0','0','-1','Infinity','1e3','1.2.3','1,23.45']) {
    assert.match(setAlert('AAPL',raw), /valid positive alert price/);
    assert.equal(win.FynxHomeDesk.state.alerts.AAPL.level,120);
  }
  assert.match(setAlert('AAPL','1,234.50'), /Alert set/);
  assert.equal(win.FynxHomeDesk.state.alerts.AAPL.level,1234.5);
  assert.match(setAlert('AAPL','.5'), /Alert set/);
  assert.equal(win.FynxHomeDesk.state.alerts.AAPL.direction,'below');
  assert.equal(win.FynxHomeDesk.state.alerts.AAPL.level,0.5);
  assert.match(setAlert('AAPL','  '), /Alert removed/);
  assert.equal(win.FynxHomeDesk.state.alerts.AAPL,undefined);
}

test('home price alerts preserve existing alerts on invalid edits and clear only on empty input', () => {
  runAlertCases(readFileSync(join(__dirname,'../assets/js/home-desk.js'),'utf8'), assert);
});

function runRiskBudgetCases(source, assert) {
  const marker = "  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();";
  assert.ok(source.includes(marker));
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.textContent = ''; this.style = {}; this.attrs = {}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(key, value) { this.attrs[key] = value; }
  }
  const out = new Node('div');
  const saved = {risk:{account:'10000',currency:'USD',dailyPct:'2',tradePct:'0.5'}};
  const win = {document:{readyState:'complete',getElementById:id => id === 'hdRiskOut' ? out : null,createElement:tag => new Node(tag)},localStorage:{getItem:() => JSON.stringify(saved)}};
  new Function('window',source.replace(marker,'  root.riskTest = {drawRisk, journal, localDay, state};\n' + marker))(win);
  const {drawRisk,journal,localDay,state} = win.riskTest;
  const render = (pl,currency = 'USD',extra = []) => {
    journal.state = 'synced';
    journal.trades = [{date:localDay(),pl,currency},...extra];
    drawRisk();
    return {verdict:out.children.find(n => n.className?.startsWith('hd-verdict')),meter:out.children.find(n => n.attrs.role === 'meter'),note:out.children.find(n => n.className === 'hd-note')};
  };
  const money = (x,currency = 'USD') => x.toLocaleString(undefined,{style:'currency',currency,maximumFractionDigits:currency === 'JPY' ? 0 : 2});
  let result = render(-250);
  assert.equal(result.verdict.textContent,`Daily limit exceeded by ${money(50)}. Your plan says stop for today.`);
  assert.equal(result.meter.attrs['aria-valuenow'],'100');
  assert.equal(result.meter.attrs['aria-valuetext'],result.verdict.textContent);
  assert.match(result.verdict.className,/is-stop/);
  result = render(-200);
  assert.equal(result.verdict.textContent,'Daily limit reached. Your plan says stop for today.');
  assert.equal(result.meter.attrs['aria-valuetext'],undefined);
  result = render(-150);
  assert.match(result.verdict.textContent,/left today/);
  assert.equal(result.meter.attrs['aria-valuenow'],'75');
  result = render(50);
  assert.equal(result.meter.attrs['aria-valuenow'],'0');
  assert.match(result.verdict.textContent,/left today/);
  result = render(-200.001);
  assert.match(result.verdict.textContent,/exceeded by a small amount/);
  result = render(-250,'USD',[{date:localDay(),pl:-300,currency:'EUR'}]);
  assert.match(result.note.textContent,/another currency not counted/);
  assert.equal(result.verdict.textContent,`Daily limit exceeded by ${money(50)}. Your plan says stop for today.`);
  state.risk.currency = 'JPY';
  result = render(-250,'JPY');
  assert.equal(result.verdict.textContent,`Daily limit exceeded by ${money(50,'JPY')}. Your plan says stop for today.`);
  journal.state = 'unavailable'; drawRisk();
  assert.ok(!out.children.some(n => n.attrs.role === 'meter'));
  assert.match(out.children.find(n => n.className === 'hd-note').textContent,/unavailable/);
}

test('home daily risk plan displays the amount above the loss limit and keeps the meter accessible', () => {
  runRiskBudgetCases(readFileSync(join(__dirname,'../assets/js/home-desk.js'),'utf8'), assert);
});


test('home quick sizing flags stop risk above the daily or complete recorded remaining loss budget', () => {
  const source = readFileSync(join(__dirname,'../assets/js/home-desk.js'),'utf8');
  const marker = "  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();";
  assert.ok(source.includes(marker));
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.textContent = ''; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
  }
  const out = new Node('div');
  const saved = {risk:{account:'10000',currency:'USD',dailyPct:'2',tradePct:'0.5'},size:{entry:'100',stop:'98'}};
  const win = {document:{readyState:'complete',getElementById:id => id === 'hdSizeOut' ? out : null,createElement:tag => new Node(tag)},localStorage:{getItem:() => JSON.stringify(saved)}};
  new Function('window',source.replace(marker,'  root.sizeTest = {drawSize, journal, localDay, state};\n' + marker))(win);
  const {drawSize,journal,localDay,state} = win.sizeTest;
  const row = (pl,currency='USD') => ({date:localDay(),pl,currency});
  const render = (status,trades=[]) => {
    journal.state=status; journal.trades=trades; drawSize();
    return out.children.filter(n => n.tagName === 'p').map(n => n.textContent).join(' ');
  };
  const money = x => x.toLocaleString(undefined,{style:'currency',currency:'USD',maximumFractionDigits:2});
  assert.ok(!render('synced',[row(-150)]).includes('exceeds'));
  assert.ok(!render('synced',[row(50)]).includes('exceeds'));
  assert.ok(render('synced',[row(-175)]).includes('remaining daily loss budget of '+money(25)));
  assert.ok(render('synced',[row(-250)]).includes('remaining daily loss budget of '+money(0)));
  assert.match(render('synced',[row(-175)]),/Open positions, fees and slippage are not included/);
  assert.ok(!render('synced',[row(-175),row(-1,'EUR')]).includes('exceeds'));
  assert.ok(!render('synced',[row(-175),row(null)]).includes('exceeds'));
  assert.ok(!render('unavailable',[row(-175)]).includes('exceeds'));
  assert.ok(!render('signed-out',[row(-175)]).includes('exceeds'));
  state.risk.tradePct='3';
  assert.ok(render('signed-out').includes('daily loss limit of '+money(200)));
  state.size.stop='300';
  assert.ok(!render('signed-out').includes('exceeds')); // actual whole-unit risk is exactly 200
  state.risk.dailyPct='';
  assert.ok(!render('synced',[row(-175)]).includes('exceeds'));
  state.risk.dailyPct='2'; state.size.stop='100';
  assert.ok(!render('synced',[row(-175)]).includes('exceeds'));
});

test('home indicative FX sessions use real local dates at month, year and DST boundaries', () => {
  const html = readFileSync(join(__dirname, '../home.html'), 'utf8');
  const start = html.indexOf('const SESSIONS =');
  const end = html.indexOf('    function setSessionUI', start);
  assert.ok(start >= 0 && end > start);
  const {SESSIONS, computeSession, zonedParts} = new Function(
    html.slice(start, end) + ';return {SESSIONS, computeSession, zonedParts};'
  )();
  const cases = [
    ['Sydney','2026-12-31T00:00:00Z','2026-12-30T21:00:00Z','2026-12-31T06:00:00Z'],
    ['Asia','2026-12-31T02:00:00Z','2026-12-31T00:00:00Z','2026-12-31T09:00:00Z'],
    ['Sydney','2026-07-31T00:00:00Z','2026-07-30T22:00:00Z','2026-07-31T07:00:00Z'],
    ['Sydney','2026-07-31T07:00:00Z','2026-08-02T22:00:00Z','2026-08-03T07:00:00Z'],
    ['Asia','2026-09-30T09:00:00Z','2026-10-01T00:00:00Z','2026-10-01T09:00:00Z'],
    ['NewYork','2026-03-08T04:30:00Z','2026-03-09T12:00:00Z','2026-03-09T21:00:00Z'],
    ['NewYork','2026-11-01T03:30:00Z','2026-11-02T13:00:00Z','2026-11-02T22:00:00Z'],
    ['London','2026-03-27T17:00:00Z','2026-03-30T07:00:00Z','2026-03-30T16:00:00Z'],
    ['Sydney','2026-10-03T13:30:00Z','2026-10-04T21:00:00Z','2026-10-05T06:00:00Z'],
    ['Asia','2026-12-08T00:00:00Z','2026-12-08T00:00:00Z','2026-12-08T09:00:00Z']
  ];
  for (const [key, now, open, close] of cases) {
    const session = computeSession(SESSIONS[key], new Date(now));
    assert.equal(session.openAt.getTime(), Date.parse(open), key + ' open at ' + now);
    assert.equal(session.closeAt.getTime(), Date.parse(close), key + ' close at ' + now);
    assert.equal(session.closeAt - session.openAt, 9 * 3600000);
  }
  assert.equal(zonedParts(new Date('2026-12-08T00:00:00Z'), 'Europe/London').hour, 0);
});
