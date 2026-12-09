'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../assets/js/terminal/portfolio.js'), 'utf8');
function element(_tag, className, text = '') {
  return {
    className,
    style: {},
    children: [],
    dataset: {},
    clientWidth: 390,
    textContent: text,
    append(...children) {this.children.push(...children);},
    replaceChildren(...children) {this.children = children;},
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    setAttribute() {},
    getBoundingClientRect() { return {left: 0, top: 0, width: 390, height: 440}; }
  };
}
function setup(initial = {}, {quoteFor = () => null} = {}) {
  const storage = {...initial};
  const plugins = [], pages = {}, buttons = [], drawn = [], comparisons = [];
  const context = {
    window: {FynxTerminalPlugins: plugins},
    innerWidth: 390,
    matchMedia: () => ({matches: false}),
    console
  };
  vm.runInNewContext(script, context, {timeout: 2000});
  const history = [0, 1, 2, 3, 4, 5].map((n) => ({
    date: '2026-11-' + String(n + 10).padStart(2, '0'),
    open: 100 + n, high: 101 + n, low: 99 + n, close: 100.5 + n, volume: 100
  }));
  const T = {
    S: {focus: 'AAPL'},
    el: element,
    btn: (label, _cls, onClick, name) => { const b = element(); b.label = label; b.name = name; b.click = onClick; buttons.push(b); return b; },
    svg: (tag, attrs) => {drawn.push({tag, attrs}); return element();},
    store: {get: key => storage[key] ?? null, set: (key, value) => {storage[key] = value;}},
    finite: Number.isFinite,
    signed: n => String(n),
    fmt: n => String(n),
    day: d => d,
    tone: () => '',
    shortOf: s => String(s),
    nameOf: s => String(s),
    quoteFor,
    digitsOf: () => 2,
    symHistory: async () => ({source: 'Test history', rows: history}),
    compareChart(series, options) {comparisons.push({series, options}); return element("figure", "comparison");},
    setSymbol() {},
    kv() {},
    openPage() {},
    openFinder({onPick}) {onPick({symbol: 'MSFT'});},
    say() {},
    report() {},
    PANEL_DESC: {}, PANELS: {}, RENDER: {}, EXTRA_GROUPS: [], PAGE_NAMES: []
  };
  const PG = {
    add: (key, _label, fn) => {pages[key] = fn;},
    setHead() {},
    section: element, cards: element, grid: element, sourceNote: element,
    chips: element,
    go: element,
    pageTabs: (options, _current, onPick) => {
      const host = element();
      for (const [value, label] of options) host.append(T.btn(label, '', () => onPick(value)));
      return host;
    }
  };
  plugins[0](T, PG);
  return {T, PG, pages, buttons, drawn, comparisons, storage};
}

test('non-array saved portfolio data never crashes the Terminal panel', () => {
  for (const value of ['{"old":true}', '"not-a-list"', '12', 'null', '{broken-json']) {
    const {T} = setup({portfolio: value});
    assert.deepEqual(Array.from(T.portfolioHoldings()), []);
  }
});
test('valid holdings survive while malformed saved entries are ignored', () => {
  const {T} = setup({portfolio: JSON.stringify([null, 123, {}, {symbol: 'AAPL', qty: 2}, {symbol: 'BAD', qty: -1}, {symbol: 'MSFT', qty: 3}])});
  assert.deepEqual(Array.from(T.portfolioHoldings(), h => [h.symbol, h.qty]), [['AAPL', 2], ['MSFT', 3]]);
});
test('old object-shaped drawing state does not break chart rendering', async () => {
  const {pages} = setup({'draw-AAPL': '{"legacy":1}'});
  await pages.chart(element(), 'AAPL', () => true);
});
test('null and incomplete trend/level entries do not break chart rendering', async () => {
  const {pages, drawn} = setup({'draw-AAPL': JSON.stringify([null, {type:'trend', a:null}, {type:'h', price:'invalid'}, {type:'h', price:103}])});
  await pages.chart(element(), 'AAPL', () => true);
  assert.ok(drawn.some(x => x.tag === 'line' && x.attrs?.stroke === '#ffb000'), 'A valid saved level should still render');
});
test('corrupt comparison list can switch mode and add a valid market', async () => {
  const h = setup({'cmp-list': '{"legacy":true}'});
  await h.pages.chart(element(), 'AAPL', () => true);
  const compare = h.buttons.find(b => b.label === 'Compare %');
  assert.ok(compare, 'Compare tab should be available');
  compare.click();
  const add = h.buttons.find(b => b.label === '+ Add market');
  assert.ok(add, 'Add-market recovery should remain available');
  add.click();
  assert.deepEqual(JSON.parse(h.storage['cmp-list']), ['SPY', 'MSFT']);
});
test('comparison list preserves valid strings but discards invalid saved elements', async () => {
  const h = setup({'cmp-list': JSON.stringify([null, 7, 'SPY', {}, 'MSFT'])});
  await h.pages.chart(element(), 'AAPL', () => true);
  h.buttons.find(b => b.label === 'Compare %').click();
  assert.ok(h.buttons.some(b => b.label === 'SPY ✕'));
  assert.ok(h.buttons.some(b => b.label === 'MSFT ✕'));
  assert.equal(h.buttons.some(b => b.label === '7 ✕'), false);
});


async function deferredChart() {
  const h = setup(), host = element(), pending = [];
  const history = h.T.symHistory;
  h.T.symHistory = (symbol, range) => symbol === 'SPY' && range === '5y'
    ? new Promise(resolve => pending.push(async () => resolve(await history(symbol, range))))
    : history(symbol, range);
  await h.pages.chart(host, 'AAPL', () => true);
  return {h, pending, pick: label => h.buttons.findLast(b => b.label === label).click(),
    chart: host.children.find(n => n.className === 'pg-chart'), note: host.children.find(n => n.className === 'pg-note')};
}
const settleChart = async release => {await release(); await new Promise(resolve => setImmediate(resolve));};

test('Price remains the only chart after a comparison request finishes late', async () => {
  const {h,chart,note,pending,pick} = await deferredChart();
  pick('Compare %');
  assert.equal(pending.length,1);
  pick('Price');
  const price = chart.children[0];
  await settleChart(pending[0]);
  assert.equal(h.comparisons.length,0);
  assert.strictEqual(chart.children[0],price);
  assert.equal(chart.children.length,2,'price graphic and readout only');
  assert.match(note.textContent,/sessions.*change/);
});

test('only the newest comparison can populate the chart after a range change', async () => {
  const {h,chart,note,pending,pick} = await deferredChart();
  pick('Compare %');
  pick('1M');
  assert.equal(pending.length,2);
  await settleChart(pending[1]);
  assert.equal(h.comparisons.length,1);
  assert.equal(h.comparisons[0].options.sessions,21);
  const current = chart.children[0];
  await settleChart(pending[0]);
  assert.equal(h.comparisons.length,1);
  assert.deepEqual(chart.children,[current]);
  assert.match(note.textContent,/Each line starts/);
});

test('changing a chart market uses in-Terminal navigation without queuing a close', async () => {
  const h = setup(), calls = [];
  // Observe the plugin boundary: closing now would queue a history traversal after the new chart opens.
  h.PG.closeAll = () => calls.push(['close']);
  h.T.openPage = (page, symbol) => calls.push(['open', page, symbol]);
  await h.pages.chart(element(), 'AAPL', () => true);
  h.buttons.find(b => b.label.startsWith('Change market')).click();
  assert.deepEqual(calls, [['open', 'chart', 'MSFT']]);
});


test('price readout uses SVG chart coordinates rather than the letterboxed CSS box', async () => {
  const h = setup(), host = element();
  await h.pages.chart(host, 'AAPL', () => true);
  const graph = host.children.find(n => n.className === 'pg-chart');
  const [svg, readout] = graph.children;
  // Pointer in viewport px = 100px left gutter + half the SVG coordinate.
  svg.getScreenCTM = () => ({inverse: () => ({x: x => 2 * (x - 100), y: y => 2 * y})});
  svg.createSVGPoint = () => ({matrixTransform(m) { return {x: m.x(this.x), y: m.y(this.y)}; }});
  const firstCandleX = 8 + (640 - 8 - 70) / 6 / 2;
  svg.listeners.pointermove({clientX: 100 + firstCandleX / 2, clientY: 100});
  assert.match(readout.textContent, /^2026-11-10 · O 100 /);
  svg.getScreenCTM = () => null;
  svg.listeners.pointermove({clientX: 999, clientY: 0});
  assert.match(readout.textContent, /^2026-11-10 · O 100 /, 'missing transform should not change the readout');
});


test('Portfolio risk rows provide a labeled button without firing twice', async () => {
  const input = JSON.stringify([{symbol:'AAPL', qty: 2}]);
  const h = setup({portfolio:input}), selected = [], host = element('main');
  h.T.symHistory = async () => ({rows: Array.from({length:45}, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10),
    close: 100 + i / 2 + Math.sin(i)
  }))});
  h.T.setSymbol = m => selected.push(m.symbol);
  await h.pages.port(host, null, () => true);
  const button = h.buttons.find(b => b.name === 'Select AAPL in Terminal');
  assert.equal(button?.label, 'AAPL');
  const descendants = n => [n, ...(n?.children || []).flatMap(descendants)];
  const row = descendants(host).find(n => n?.className === 'pg-click');
  let bubble = true;
  button.click({stopPropagation() {bubble = false;}});
  if (bubble) row.listeners.click();
  assert.deepEqual(selected, ['AAPL']);
  row.listeners.click();
  assert.deepEqual(selected, ['AAPL','AAPL']);
  assert.equal(h.storage.portfolio, input);
});

test('Terminal New Listings provides a native named symbol action and keeps row pointer selection', async () => {
  const h = setup(), selected = [];
  h.T.WDATA = '/fixture/';
  const listing = {symbol: 'BFLR', name: 'Synthetic listing', type: 'EQUITY', exchange: 'NMS', firstSeen: '2026-11-23'};
  const {firstSeen: _firstSeen, ...market} = listing;
  const requests = [];
  h.T.getJSON = async url => {
    requests.push(url);
    return {count: 1, generatedAt: '2026-11-24', source: 'Fixture', newListings: [listing]};
  };
  h.T.setSymbol = item => selected.push({...item});
  const host = element();
  await h.pages.listings(host, null, () => true);
  assert.deepEqual(requests, ['/fixture/symbols.json']);
  const button = h.buttons.find(b => b.name === 'Select BFLR in Terminal');
  assert.ok(button, 'Listing must have a named keyboard action');
  assert.equal(button.label, 'BFLR');
  const row = host.children[1].children[0].children[1];
  assert.equal(row.tabIndex, -1, 'Only the symbol button is a tab stop');
  assert.equal(row.children[1].scope, 'row');
  assert.equal(row.children[1].children[0], button);
  let stopped = 0;
  button.click({stopPropagation() { stopped++; }});
  assert.equal(stopped, 1, 'Button click must not also activate the row');
  assert.deepEqual(selected, [market]);
  row.listeners.click();
  assert.deepEqual(selected, [market, market]);
});

test('Terminal New Listings renders no symbol actions after navigation or with an empty directory', async () => {
  const h = setup();
  h.T.getJSON = async () => ({count: 100, generatedAt: '2026-11-24', source: 'Fixture', newListings: []});
  const gone = element(), empty = element();
  await h.pages.listings(gone, null, () => false);
  assert.equal(gone.children.length, 1, 'Only the prior loading node; does not render off-page');
  await h.pages.listings(empty, null, () => true);
  assert.equal(h.buttons.length, 0);
  assert.equal(empty.children[2].children[0].children.length, 1, 'Header only');
});

test('chart drawing tools ignore the price axis, volume pane and secondary buttons', async () => {
  const h = setup(), host = element();
  await h.pages.chart(host, 'AAPL', () => true);
  const graph = host.children.find(n => n.className === 'pg-chart'), [svg] = graph.children;
  svg.getScreenCTM = () => ({inverse: () => ({})});
  svg.createSVGPoint = () => ({matrixTransform() { return {x: this.x, y: this.y}; }});
  const evt = (clientX, clientY, button = 0) => ({clientX, clientY, button, pointerType:'mouse', pointerId:1});
  const saved = () => JSON.parse(h.storage['draw-AAPL'] || '[]');
  h.buttons.find(b => b.label === 'Level').click();
  for (const e of [evt(200,380),evt(45,8),evt(600,120),evt(200,120,2)]) svg.listeners.pointerdown(e);
  assert.deepEqual(saved(), []);
  svg.listeners.pointerdown(evt(150,100));
  assert.equal(saved()[0].type, 'h');
  h.buttons.findLast(b => b.label === 'Trend line').click();
  svg.listeners.pointerdown(evt(125,130));
  svg.listeners.pointermove(evt(380,360));
  svg.listeners.pointerup(evt(380,360));
  assert.equal(saved().length, 1, 'a drag ending in the volume pane cannot save a trend');
  svg.listeners.pointerdown(evt(125,130));
  svg.listeners.pointermove(evt(380,200));
  svg.listeners.pointerup(evt(380,200));
  assert.deepEqual(saved().map(d => d.type), ['h','trend']);
});

function coverageFixture(counts) {
  const env = setup({portfolio: JSON.stringify(Object.keys(counts).map(symbol => ({symbol, qty: 2})))}, {quoteFor: symbol => ({price: symbol === 'AAPL' ? 100 : 200, previousClose: 90})});
  const rows = Array.from({length: 60}, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, i + 1)).toISOString().slice(0, 10),
    close: 80 + i * .4 + Math.sin(i)
  }));
  const panel = element();
  panel.isConnected = true;
  env.T.panel = () => panel;
  env.T.symHistory = async symbol => {
    const count = symbol === 'SPY' ? 60 : counts[symbol];
    return count ? {rows: rows.slice(-count), currency: 'USD'} : null;
  };
  env.PG.cards = cards => {
    const el = element();
    el.append(...cards.map(([key, value]) => element('div', '', key + ' ' + value)));
    return el;
  };
  env.PG.sourceNote = text => element('p', '', text);
  return {...env, panel};
}
const descendantText = el => [el.textContent, ...el.children.filter(x => x?.children).flatMap(descendantText)];
test('portfolio page and panel label partial value and name missing and short-history holdings', async () => {
  const {T, pages, panel, storage} = coverageFixture({AAPL: 31, MSFT: 30, META: 0});
  const before = storage.portfolio;
  const page = element();
  await pages.port(page, null, () => true);
  await T.RENDER.port();
  for (const host of [page, panel]) {
    const text = descendantText(host).join(' ');
    assert.match(text, /Partial coverage: risk and value use 1 of 3 holdings/);
    assert.match(text, /Not included \(insufficient daily history\): MSFT, META/);
    assert.match(text, /COVERED VALUE \$200/);
    assert.match(text, /COVERED TODAY 20/);
  }
  assert.equal(storage.portfolio, before, 'The three holdings remain saved unchanged');
});
test('portfolio retains full labels and value when all holdings have enough history', async () => {
  const {T, pages, panel} = coverageFixture({AAPL: 60, MSFT: 31});
  const page = element();
  await pages.port(page, null, () => true);
  await T.RENDER.port();
  for (const host of [page, panel]) {
    const text = descendantText(host).join(' ');
    assert.doesNotMatch(text, /Partial coverage|COVERED VALUE/);
    assert.match(text, /VALUE \$600/);
  }
});
test('no coverage keeps the unavailable state without showing a zero total', async () => {
  const {T, pages, panel} = coverageFixture({MSFT: 30, META: 0});
  const page = element();
  await pages.port(page, null, () => true);
  await T.RENDER.port();
  for (const host of [page, panel]) {
    const text = descendantText(host).join(' ');
    assert.match(text, /Price history is not available for these holdings/);
    assert.doesNotMatch(text, /VALUE \$|Partial coverage/);
  }
});
