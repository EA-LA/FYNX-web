'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');
const source = readFileSync(join(__dirname, '../assets/js/terminal/orderflow.js'), 'utf8');

function boot() {
  const dom = new JSDOM('<main id="page"></main><div id="oflow"></div><div id="dom"></div><span id="n-oflow"></span><span id="n-dom"></span>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const {window: w} = dom, doc = w.document, pages = new Map(), state = new Map(), sockets = [], intervals = new Map();
  let serial = 0;
  w.setInterval = callback => { const id = ++serial; intervals.set(id, callback); return id; };
  w.clearInterval = id => intervals.delete(id);
  w.WebSocket = class {
    constructor() { this.readyState = 0; this.sent = []; sockets.push(this); }
    send(value) { this.sent.push(JSON.parse(value)); }
    close() { this.readyState = 3; this.onclose?.(); }
    open() { this.readyState = 1; this.onopen?.(); }
    emit(value) { this.onmessage?.({data: JSON.stringify(value)}); }
  };
  const el = (tag, cls = '', text = '') => { const n = doc.createElement(tag); n.className = cls; n.textContent = text; return n; };
  const panel = id => doc.getElementById(id);
  const T = {el, btn: label => el('button','',label), panel, setText(id, text) { panel(id).textContent = text; },
    store: state, finite: Number.isFinite, PANELS:{}, PANEL_DESC:{}, LINK_LABEL:{}, EXTRA_GROUPS:[], RENDER:{}, PAGE_NAMES:[]};
  w.eval(source);
  w.FynxTerminalPlugins[0](T, {add: (id, _label, fn) => pages.set(id, fn), setHead(){}});
  T.RENDER.oflow(); T.RENDER.dom(); pages.get('orderflow')(panel('page'));
  intervals.get(1)();
  const snapshot = (socket, symbol, bid) => socket.emit({channel:'book',type:'snapshot',data:[{symbol,bids:[{price:bid,qty:2}],asks:[{price:bid+1,qty:1}]}]});
  const pick = (scope, pair) => { const sel = doc.querySelector(scope+' select'); sel.value = pair; sel.dispatchEvent(new w.Event('change')); };
  return {w, doc, T, state, sockets, snapshot, pick, intervals};
}

test('changing pair clears old quotes in both views and keeps all pair labels aligned', () => {
  const {w, doc, sockets, pick, T, state} = boot();
  try {
    sockets[0].open();
    const values = [...doc.querySelectorAll('.of-kpis b,.fx-dom-top b')];
    assert.ok(values.length > 10);
    for (const n of values) { n.textContent = '50001'; n.dataset.tickDir = 'up'; n.classList.add('fx-tk-b'); }
    const visibleRow = doc.querySelector('.fx-dom-body .fx-dom-row');
    visibleRow.classList.add('bb');
    visibleRow.querySelector('.fx-dom-p').textContent = '50,000';
    doc.querySelector('.of-tape').textContent = 'Previous trade';
    doc.querySelector('.fx-of-tip').hidden = false;
    pick('#dom','ETH/USD');
    assert.equal(T.OrderFlow.state.pair,'ETH/USD');
    assert.equal(state.get('oflow-pair'),'ETH/USD');
    assert.deepEqual([...doc.querySelectorAll('select[aria-label="Crypto pair"]')].map(n=>n.value),['ETH/USD','ETH/USD','ETH/USD']);
    for (const id of ['n-oflow','n-dom']) assert.equal(doc.getElementById(id).textContent,'ETH/USD');
    assert.ok(values.every(n=>n.textContent==='—' && !n.dataset.tickDir && !n.classList.contains('fx-tk-b')));
    assert.equal(visibleRow.querySelector('.fx-dom-p').textContent,'');
    assert.ok(!visibleRow.classList.contains('bb'));
    assert.equal(doc.querySelector('.of-tape').textContent,'');
    assert.ok(doc.querySelector('.fx-of-tip').hidden);
    assert.equal(sockets.length,2);
    pick('#oflow','ETH/USD');
    assert.equal(sockets.length,2,'selecting the current pair does not reconnect');
  } finally { w.close(); }
});

test('late callbacks from the previous socket cannot replace the new pair or restart sampling', () => {
  const {w, sockets, pick, T, snapshot, intervals} = boot();
  try {
    const old = sockets[0];
    old.open(); snapshot(old,'BTC/USD',50000);
    assert.equal(T.OrderFlow.state.bids.get(50000),2);
    pick('#oflow','ETH/USD');
    const current = sockets[1];
    assert.equal(intervals.size,1,'previous sampler stopped');
    old.onerror();
    old.onopen();
    old.emit({method:'subscribe',success:false,error:'old socket'});
    snapshot(old,'ETH/USD',999);
    assert.equal(T.OrderFlow.state.status,'connecting');
    assert.equal(T.OrderFlow.state.bids.size,0);
    assert.equal(intervals.size,1);
    assert.equal(old.sent.length,2,'old socket did not resubscribe');
    current.open(); snapshot(current,'ETH/USD',3000);
    assert.equal(current.sent[0].params.symbol[0],'ETH/USD');
    assert.equal(T.OrderFlow.state.bids.get(3000),2);
    assert.equal(intervals.size,2,'one current sampler');
  } finally { w.close(); }
});
