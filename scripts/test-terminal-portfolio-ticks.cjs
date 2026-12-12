'use strict';
// Issue #1042: a live price batch (fynx:ticks) can change which holdings the portfolio analysis covers. Labels,
// coverage note, risk figures and amounts must stay one consistent snapshot on the dashboard panel and the PORT page.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../assets/js/terminal/portfolio.js'), 'utf8');
const tick = () => new Promise(r => setImmediate(r));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };

function element(_tag, className = '', text = '') {
  const node = {
    className, style: {}, children: [], dataset: {}, clientWidth: 390, textContent: text, isConnected: true, parent: null,
    classList: {set: new Set(), add(c) { this.set.add(c); }, remove(...c) { c.forEach(x => this.set.delete(x)); }},
    append(...kids) { for (const k of kids) if (k) { k.parent = node; node.children.push(k); } },
    replaceChildren(...kids) { node.children = []; node.append(...kids); },
    addEventListener() {}, setAttribute() {}, removeAttribute() {},
    contains(x) { for (let n = x; n; n = n.parent) if (n === node) return true; return false; },
    closest(sel) { for (let n = node; n; n = n.parent) if (sel === '#fx-page' && n.id === 'fx-page') return n; return null; },
    querySelectorAll(sel) { const m = /^\[data-tick="(.+)"\]$/.exec(sel); return all(node).filter(n => n !== node && m && n.dataset.tick === m[1]); }
  };
  return node;
}
const all = n => [n, ...n.children.flatMap(all)];
const texts = n => all(n).map(x => x.textContent).filter(Boolean);
const rows = n => Array.from({length: n}, (_, i) => ({date: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, close: 100 + i + (i % 3)}));

function setup(holdings, {page = false} = {}) {
  const histories = {SPY: 60}, gates = [];
  let gated = false;
  const panelHost = element('section'); panelHost.id = 'b-port';
  const pageRoot = element('div'); pageRoot.id = 'fx-page';
  const views = () => [panelHost, ...all(pageRoot)].filter(n => n.dataset.portCoverage !== undefined);
  const listeners = {};
  const document = {activeElement: null, body: {}, querySelectorAll: sel => (sel === '[data-port-coverage]' ? views() : [])};
  const window = {FynxTerminalPlugins: [], addEventListener: (t, fn) => { listeners[t] = fn; }};
  window.FynxTick = {
    mark: (b, key, value) => { b.dataset.tick = key; b.dataset.tickV = String(value); return b; },
    observe() {}, ingest: () => 'up', flashes: 0, flash() { this.flashes++; }
  };
  vm.runInNewContext(script, {window, document, innerWidth: 390, matchMedia: () => ({matches: false}), console, crypto: globalThis.crypto}, {timeout: 2000});
  const counts = {panel: 0, pageRefresh: 0};
  const T = {
    S: {focus: 'AAPL'}, el: element,
    btn: (label, cls, onClick) => { const b = element('button', cls, label); b.click = onClick; return b; },
    svg: () => element('svg'), store: {get: k => (k === 'portfolio' ? JSON.stringify(holdings) : null), set() {}},
    finite: Number.isFinite, signed: n => String(Math.round(n)), fmt: n => String(n), day: d => d, tone: () => '',
    shortOf: String, nameOf: String, digitsOf: () => 2, quoteFor: s => ({price: 200, previousClose: 198, symbol: s}),
    symHistory: async s => {
      const n = histories[s] ?? 0, result = n ? {rows: rows(n), currency: 'USD'} : null;
      if (!gated) return result;
      return new Promise(r => gates.push(() => r(result)));
    },
    compareChart: () => element('figure'), kv: () => element('div'), setSymbol() {}, openPage() {}, openFinder() {}, say() {}, report() {},
    panel: () => { panelHost.replaceChildren(); return panelHost; },
    PANEL_DESC: {}, PANELS: {}, RENDER: {}, EXTRA_GROUPS: [], PAGE_NAMES: []
  };
  const pages = {};
  const PG = {
    add: (k, _l, fn) => { pages[k] = fn; }, setHead() {}, section: () => element('section'), grid: () => element('div'),
    sourceNote: t => element('p', 'note', t), chips: () => element('div'), go: () => element('a'), pageTabs: () => element('div'),
    cards: list => { const c = element('div', 'cards'); for (const [k, v, , , t] of list) { const d = element('div'); d.append(element('span', '', k), t ? window.FynxTick.mark(element('b', '', v), t.key, t.value) : element('b', '', v)); c.append(d); } return c; },
    refresh: name => { if (name === 'port') { counts.pageRefresh++; return openPage(); } }, rerender() {}
  };
  window.FynxTerminalPlugins[0](T, PG);
  const render = T.RENDER.port;
  T.RENDER.port = (...a) => { counts.panel++; return render(...a); };
  const pageHost = element('main'); pageRoot.append(pageHost);
  const openPage = async () => { pageHost.replaceChildren(); return pages.port(pageHost, null, () => true); };
  return {
    histories, counts, panelHost, pageHost, document, TK: window.FynxTick,
    gate(on) { gated = on; }, release: () => { const g = gates.splice(0); g.forEach(f => f()); },
    releaseFirst: n => { const g = gates.splice(0, n); g.forEach(f => f()); },
    renderPanel: () => T.RENDER.port(), openPage: page ? openPage : null,
    ticks: () => listeners['fynx:ticks']()
  };
}
const holdings = [{symbol: 'AAPL', qty: 1}, {symbol: 'MSFT', qty: 2}];

test('complete → partial coverage redraws the dashboard labels and coverage note together', async () => {
  const t = setup(holdings); t.histories.AAPL = 60; t.histories.MSFT = 60;
  await t.renderPanel();
  assert.ok(texts(t.panelHost).includes('VALUE')); assert.ok(!texts(t.panelHost).some(x => /Partial coverage/.test(x)));
  t.histories.MSFT = 5;
  await t.ticks(); await settle();
  assert.equal(t.counts.panel, 2, 'stale view is redrawn, not patched');
  assert.ok(texts(t.panelHost).includes('COVERED VALUE'));
  assert.ok(texts(t.panelHost).some(x => /Partial coverage: risk and value use 1 of 2 holdings.*MSFT/.test(x)));
  const value = t.panelHost.querySelectorAll('[data-tick="port:value"]')[0];
  assert.equal(value.textContent, '$200', 'covered value matches the covered holdings only');
});

test('partial → complete coverage drops the partial labels', async () => {
  const t = setup(holdings); t.histories.AAPL = 60; t.histories.MSFT = 5;
  await t.renderPanel();
  assert.ok(texts(t.panelHost).includes('COVERED VALUE'));
  t.histories.MSFT = 60;
  await t.ticks(); await settle();
  assert.ok(texts(t.panelHost).includes('VALUE'));
  assert.ok(!texts(t.panelHost).some(x => /COVERED|Partial coverage/.test(x)));
  assert.equal(t.panelHost.querySelectorAll('[data-tick="port:value"]')[0].textContent, '$600');
});

test('all holdings excluded replaces old amounts instead of leaving them on screen', async () => {
  const t = setup(holdings); t.histories.AAPL = 60; t.histories.MSFT = 60;
  await t.renderPanel();
  t.histories.AAPL = 0; t.histories.MSFT = 0;
  await t.ticks(); await settle();
  assert.equal(t.panelHost.querySelectorAll('[data-tick="port:value"]').length, 0);
  assert.ok(texts(t.panelHost).some(x => /not available/.test(x)));
  // ...and recovers when history comes back.
  t.histories.AAPL = 60; t.histories.MSFT = 60;
  await t.ticks(); await settle();
  assert.ok(texts(t.panelHost).includes('VALUE'));
});

test('unchanged coverage patches amounts in place without a redraw', async () => {
  const t = setup(holdings); t.histories.AAPL = 60; t.histories.MSFT = 60;
  await t.renderPanel();
  const before = t.panelHost.children.slice();
  await t.ticks(); await settle();
  assert.equal(t.counts.panel, 1);
  assert.deepEqual(t.panelHost.children, before);
  assert.ok(t.TK.flashes > 0);
});

test('an older, delayed tick analysis never overwrites a newer one', async () => {
  const t = setup(holdings); t.histories.AAPL = 60; t.histories.MSFT = 60;
  await t.renderPanel();
  t.gate(true);
  const first = t.ticks(); await tick();             // analysis #1 waits on 3 histories (AAPL, MSFT, SPY)
  t.histories.MSFT = 5;
  const second = t.ticks(); await tick();            // analysis #2 sees MSFT excluded
  t.gate(false);
  // Resolve the newer analysis first, then the older one.
  const pending = t.release; pending(); await second; await first; await settle();
  assert.ok(texts(t.panelHost).includes('COVERED VALUE'), 'newest coverage wins');
  assert.ok(!texts(t.panelHost).includes('VALUE'));
});

test('out-of-order dashboard renders keep the newest result', async () => {
  const t = setup(holdings); t.histories.AAPL = 60; t.histories.MSFT = 60;
  t.gate(true);
  const slow = t.renderPanel(); await tick();
  t.gate(false); t.histories.MSFT = 5;
  await t.renderPanel();
  t.release(); await slow; await settle();
  assert.ok(texts(t.panelHost).includes('COVERED VALUE'));
});

test('full PORT page redraws on a coverage change, but keeps a focused editor and marks figures out of date', async () => {
  const t = setup(holdings, {page: true}); t.histories.AAPL = 60; t.histories.MSFT = 60;
  await t.openPage();
  t.histories.MSFT = 5;
  await t.ticks(); await settle();
  assert.equal(t.counts.pageRefresh, 1);
  assert.ok(texts(t.pageHost).includes('COVERED VALUE'));

  // Someone is typing in a quantity input on the page: do not redraw under them.
  const qty = all(t.pageHost).find(n => n.className === 'pg-qty') || t.pageHost.children[0];
  t.document.activeElement = qty;
  t.histories.MSFT = 60;
  await t.ticks(); await settle();
  assert.equal(t.counts.pageRefresh, 1, 'no redraw while editing');
  assert.ok(texts(t.pageHost).some(x => /out of date/.test(x)));
  assert.ok(!texts(t.pageHost).includes('COVERED VALUE'), 'stale partial labels are removed');
  assert.ok(all(t.pageHost).includes(qty), 'focused holdings editor stays in place');
});
