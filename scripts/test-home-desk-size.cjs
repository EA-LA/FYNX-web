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
