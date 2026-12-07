'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '../assets/js/terminal/scanner.js'), 'utf8');
const snapshot = {
  generatedAt: '2026-11-19T12:00:00Z',
  sources: {stocks: 'Test scanner feed', etfs: 'Test ETF feed', crypto: 'Test crypto feed'},
  stocks: {asOf: '2026-11-19T12:00:00Z', rows: [
    ['FYNX', 'FYNX Example', 42, 2.5, 1000000, 2500000000, 'Technology', 'Software', 'US', 2024, ['ai']]
  ]},
  etfs: {rows: []}, crypto: {rows: []}, themes: [{id: 'ai', label: 'AI'}]
};

function fixture(savedState, savedScans = [], scannerFeed = snapshot, clock = Date, askName = () => null) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {url: 'https://www.fynxfinanceworld.com/terminal.html'});
  const doc = dom.window.document, raw = new Map();
  if (savedState !== undefined) raw.set('scan-state', JSON.stringify(savedState));
  raw.set('scan-saved', JSON.stringify(savedScans));
  const el = (tag, cls = '', label) => {
    const node = doc.createElement(tag); node.className = cls;
    if (label != null) node.textContent = String(label);
    return node;
  };
  const btn = (label, cls, action, accessibleName) => {
    const b = el('button', cls, label); b.type = 'button';
    if (accessibleName) b.setAttribute('aria-label', accessibleName);
    b.addEventListener('click', action); return b;
  };
  const pages = {};
  let currentView;
  const PG = {
    add: (key, title, render) => { pages[key] = render; },
    setHead: () => {}, rerender: () => {},
    pageState: name => name === 'scan' ? currentView : undefined,
    pageTabs: (tabs, active, onTab) => {
      const box = el('div');
      for (const [key, label] of tabs) {
        const tab = btn(label, '', () => onTab(key));
        tab.setAttribute('aria-pressed', String(key === active));
        box.append(tab);
      }
      return box;
    },
    chips: buttons => { const box = el('div'); buttons.forEach(b => box.append(b)); return box; },
    sourceNote: value => el('p', 'source', value)
  };
  const T = {
    S: {deskKey: 'stocks', mk: {quotes: {}}},
    el, btn, store: {get: k => raw.get(k) ?? null, set: (k, v) => raw.set(k, v)},
    signed: (n, dp, suffix) => n.toFixed(dp) + suffix,
    tone: () => '', fmt: n => String(n), finite: Number.isFinite,
    getJSON: async () => typeof scannerFeed === 'function' ? scannerFeed() : scannerFeed, report: () => {}, setSymbol: () => {},
    digitsOf: () => 2, rowButton: (cls, handler) => btn('Open', cls, handler),
    TDATA: '/terminal-data/', PAGE_NAMES: [], PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {},
    EXTRA_GROUPS: [], RENDER: {}, panel: () => {
      const host = el('section'); doc.body.append(host); return host;
    }
  };
  const context = {
    window: dom.window, document: doc,
    matchMedia: () => ({matches: false}), setTimeout, setInterval: () => 0,
    clearTimeout, prompt: askName, Blob, URL, Date:clock, console
  };
  vm.runInNewContext(script, context, {filename: 'scanner.js'});
  assert.equal(dom.window.FynxTerminalPlugins.length, 1);
  dom.window.FynxTerminalPlugins[0](T, PG);
  return {
    doc, pages, T, raw,
    renderPage: async (arg = null, view) => {
      currentView = view;
      const host = el('main'); doc.body.append(host);
      await pages.scan(host, arg, () => true); return host;
    }
  };
}

test('obsolete saved asset falls back to a real scanner tab instead of crashing', async () => {
  const {renderPage, T, doc} = fixture({asset: 'retired-asset', preset: 'unknown', f: {q: 'FYNX'}, sort: null});
  const host = await renderPage();
  assert.match(host.textContent, /market scanner|1 of 1 stocks match/i);
  await T.RENDER.scan();
  assert.match(doc.body.textContent, /FYNX/);
});

test('missing or corrupted filter and sort values cannot break the scanner page or panel', async () => {
  for (const state of [
    {asset: 'stocks', f: {q: [], cap: {}, priceMin: [], noLev: 'true'}, sort: null, limit: -10},
    {asset: 'stocks', preset: 99, f: null, sort: ['not-a-column', -1], limit: 1e9},
    'invalid stored shape'
  ]) {
    const {renderPage, T, doc} = fixture(state);
    const host = await renderPage();
    assert.match(host.textContent, /1 of 1 stocks match/);
    await T.RENDER.scan();
    assert.match(doc.body.textContent, /FYNX/);
  }
});

test('well-formed custom filters and sort remain active across a reload', async () => {
  const {renderPage, raw} = fixture({asset: 'stocks', preset: 'custom', f: {q: 'FYNX', priceMin: 40}, sort: ['chg', -1], limit: 100});
  const host = await renderPage();
  assert.match(host.textContent, /1 of 1 stocks match/);
  assert.match(host.querySelector('.sc-sort').textContent, /SYMBOL/);
  assert.deepEqual(JSON.parse(raw.get('scan-state')).sort, ['chg', -1]);
});

test('a non-array saved-scan collection is ignored without destroying stored data', async () => {
  const {renderPage, raw} = fixture(null, {unexpected: 'legacy storage'});
  const original = raw.get('scan-saved');
  const host = await renderPage();
  assert.match(host.textContent, /1 of 1 stocks match/);
  assert.equal(raw.get('scan-saved'), original);
});

test('text headers sort the rendered rows in both directions, using displayed labels and putting missing values last', async () => {
  const stocks = {rows: [
    ['A1', 'Zulu Company', 42, 3, 1000000, 850000000, 'Technology', 'Zinc', 'US', 2024, ['a-id']],
    ['B2', 'alpha Company', 52, 1, 1000000, 850000000, 'Industrials', 'aluminium', 'US', 2024, ['z-id']],
    ['B10', 'Beta Company', 12, 2, 1000000, 850000000, 'Other', null, 'US', 2024, []]
  ]};
  const feed = {...snapshot, stocks, themes: [{id: 'a-id', label: 'Zenith'}, {id: 'z-id', label: 'Arctic'}]};
  const {renderPage, raw, T} = fixture(undefined, [], feed);
  let host = await renderPage();
  const ordered = () => [...host.querySelectorAll('.sc-sym')].map(cell => cell.textContent);
  const header = name => host.querySelector(`[aria-label="Sort by ${name}"]`);
  assert.deepEqual(ordered(), ['A1', 'B10', 'B2'], 'initial numeric sort is unchanged');
  async function sort(name, direction, expected) {
    header(name).click();
    host = await renderPage();
    assert.equal(header(name).closest('th').getAttribute('aria-sort'), direction);
    assert.deepEqual(ordered(), expected);
  }
  await sort('name', 'ascending', ['B2', 'B10', 'A1']);
  await sort('name', 'descending', ['A1', 'B10', 'B2']);
  await sort('industry', 'ascending', ['B2', 'A1', 'B10']);
  await sort('industry', 'descending', ['A1', 'B2', 'B10']);
  await sort('themes', 'ascending', ['B2', 'A1', 'B10']);
  await sort('themes', 'descending', ['A1', 'B2', 'B10']);
  await sort('symbol', 'ascending', ['A1', 'B2', 'B10']);
  await sort('symbol', 'descending', ['B10', 'B2', 'A1']);
  assert.deepEqual(JSON.parse(raw.get('scan-state')).sort, ['sym', -1]);
  const resultPane = await (async () => { await T.RENDER.scan(); return host.ownerDocument.querySelector('section:last-of-type'); })();
  assert.deepEqual([...resultPane.querySelectorAll('button b')].map(e => e.textContent), ['B10', 'B2', 'A1']);
  await sort('price', 'descending', ['B2', 'A1', 'B10']);
});

test('cross-asset group text sorts without changing magnitude-based presets', async () => {
  const {renderPage, T} = fixture({asset: 'markets', preset: 'unusual', f: {}, sort: ['z', -2]});
  const history = Array.from({length: 32}, (_, i) => ['2026-11-19', 100 + i]);
  T.quoteFor = () => null;
  T.S.mk.quotes = {
    FX1: {symbol: 'FX1', name: 'Currency example', group: 'FX majors', price: 130, changePercent: -6, vol20: 1, history},
    RATE1: {symbol: 'RATE1', name: 'Rate example', group: 'US Yields', price: 130, changePercent: 2, vol20: 1, history},
    EN1: {symbol: 'EN1', name: 'Energy example', group: 'Energy futures', price: 130, changePercent: 4, vol20: 1, history}
  };
  let host = await renderPage();
  const ordered = () => [...host.querySelectorAll('.sc-sym')].map(cell => cell.textContent);
  assert.deepEqual(ordered(), ['FX1', 'EN1', 'RATE1'], 'negative largest magnitude still ranks first');
  host.querySelector('[aria-label="Sort by group"]').click();
  host = await renderPage();
  assert.deepEqual(ordered(), ['EN1', 'FX1', 'RATE1']);
});

test('an explicit scanner command seeds a visit once; sort, filter, and asset changes survive redraw', async () => {
  const feed = {...snapshot, crypto:{rows:[
    ['zulu','ZZZ','Zulu Coin',1,0,10,10,1e8,1e7,1,-1,[]],
    ['alpha','AAA','Alpha Coin',2,0,9,10,1e8,1e7,2,-2,[]]
  ]}, etfs:{rows:[['SPY','Synthetic ETF',250,2,5,[]]]}};
  const {doc, raw, renderPage} = fixture({asset:'stocks', preset:'gainers', f:{}, sort:['chg',-1]}, [], feed);
  const visit = {};
  let host = await renderPage('CRYPTO', visit);
  const symbols = node => [...node.querySelectorAll('.sc-sym')].map(cell => cell.textContent);
  const redraw = async () => { host = await renderPage('CRYPTO', visit); };
  assert.deepEqual(symbols(host), ['ZZZ','AAA']);
  // A background redraw also keeps the initial explicit asset, without writing a preset.
  await redraw();
  assert.deepEqual(symbols(host), ['ZZZ','AAA']);
  assert.equal(JSON.parse(raw.get('scan-state')).asset, 'stocks');

  host.querySelector('[aria-label="Sort by name"]').click();
  await redraw();
  assert.deepEqual(symbols(host), ['AAA','ZZZ']);
  const search = host.querySelector('input[type=search]');
  search.value = 'Zulu';
  search.dispatchEvent(new doc.defaultView.Event('change'));
  await redraw();
  assert.deepEqual(symbols(host), ['ZZZ']);

  [...host.querySelectorAll('button')].find(button => button.textContent === 'ETFs').click();
  await redraw();
  assert.deepEqual(symbols(host), ['SPY']);
  assert.equal(JSON.parse(raw.get('scan-state')).asset, 'etfs');
  const newVisit = await renderPage('CRYPTO', {});
  assert.deepEqual(symbols(newVisit), ['ZZZ','AAA'], 'a new command still applies its initial preset');
});

test('size filters require a reported market cap, but missing caps stay visible without that filter', async () => {
  const stock = (s, cap) => [s, s + ' Corp', 4, 6, 5000000, cap, 'Technology', 'Software', 'US', 2026, []];
  const feed = {...snapshot, stocks:{rows:[
    stock('KNOWN', 12000000), stock('NOCAP', null), stock('EMPTY', 0), stock('BOUNDARY', 50000000)
  ]}};
  const state = {asset:'stocks', preset:'custom', f:{}, sort:['sym',1]};
  const {renderPage, T} = fixture(state, [], feed);
  const visit = {};
  const symbols = node => [...node.querySelectorAll('.sc-sym')].map(cell => cell.textContent);
  let host = await renderPage(null, visit);
  assert.deepEqual(symbols(host), ['BOUNDARY','EMPTY','KNOWN','NOCAP']);
  const choose = async cap => {
    const input = host.querySelector('option[value="nano"]').parentElement;
    input.value = cap;
    input.dispatchEvent(new host.ownerDocument.defaultView.Event('change'));
    host = await renderPage(null, visit);
  };
  await choose('nano');
  assert.deepEqual(symbols(host), ['KNOWN']);
  await T.RENDER.scan();
  assert.deepEqual([...host.ownerDocument.querySelectorAll('section:last-of-type button b')].map(n => n.textContent), ['KNOWN']);
  await choose('micro');
  assert.deepEqual(symbols(host), ['BOUNDARY'], 'the $50M boundary remains micro');
  await choose('');
  assert.deepEqual(symbols(host), ['BOUNDARY','EMPTY','KNOWN','NOCAP']);
});

test('top-300 crypto preset includes rank 300, but not missing, zero, or rank 301', async () => {
  const coin = (s, rank) => [s.toLowerCase(), s, s + ' Coin', 0.3, 0, 2, 0, 8000000, 5000000, rank, -3, []];
  const feed = {...snapshot, crypto:{rows:[coin('AT300',300), coin('OUTSIDE',301), coin('UNRANKED',null), coin('ZERO',0)]}};
  const {renderPage} = fixture(undefined, [], feed);
  const visit = {}, symbols = node => [...node.querySelectorAll('.sc-sym')].map(cell => cell.textContent);
  let host = await renderPage('CRYPTO', visit);
  assert.deepEqual(symbols(host), ['AT300','OUTSIDE','UNRANKED','ZERO']);
  [...host.querySelectorAll('button')].find(b => b.textContent === 'Under $1 (top 300)').click();
  host = await renderPage('CRYPTO', visit);
  assert.deepEqual(symbols(host), ['AT300']);
});

test('Near all-time high requires a reported distance and retains the inclusive boundary', async () => {
  const coin = (s, ath) => [s.toLowerCase(), s, s + ' Coin', 0.3, 0, 2, 0, 8e6, 5e6, 8, ath, []];
  const feed = {...snapshot, crypto:{rows:[coin('RECENTHIGH',0),coin('EXACT',-15),coin('OUTSIDE',-15.01),coin('UNKNOWN',null)]}};
  const {renderPage, T} = fixture(undefined, [], feed);
  const visit = {}, symbols = node => [...node.querySelectorAll('.sc-sym')].map(cell => cell.textContent);
  let host = await renderPage('CRYPTO', visit);
  assert.deepEqual(symbols(host), ['RECENTHIGH','EXACT','OUTSIDE','UNKNOWN'], 'unfiltered rows stay available');
  [...host.querySelectorAll('button')].find(b => b.textContent === 'Near all-time high').click();
  host = await renderPage('CRYPTO', visit);
  assert.deepEqual(symbols(host), ['RECENTHIGH','EXACT'], 'genuine zero and -15% qualify, null does not');
  await T.RENDER.scan();
  assert.deepEqual([...host.ownerDocument.querySelectorAll('section:last-of-type button b')].map(n => n.textContent), ['RECENTHIGH','EXACT']);
});

test('active daily change bounds compare only reported values, including a genuine zero', async () => {
  const stock = (s, chg) => [s, s + ' Corp', 4, chg, 5e6, 2e8, 'Technology', 'Software', 'US', 2026, []];
  const coin = (s, chg) => [s.toLowerCase(), s, s + ' Coin', 0.3, 9, chg, 17, 8e6, 5e6, 8, -11, []];
  const samples = [['FLAT',0], ['NEG',-1], ['POS',1], ['UNKNOWN',null]];
  const feed = {...snapshot, stocks:{rows:samples.map(args=>stock(...args))}, crypto:{rows:samples.map(args=>coin(...args))}};
  for (const asset of ['stocks','crypto']) {
    for (const [f, expected] of [
      [{}, ['FLAT','NEG','POS','UNKNOWN']],
      [{chgMax:0}, ['FLAT','NEG']],
      [{chgMin:0}, ['FLAT','POS']],
      [{chgMax:'0', chgMin:'0'}, ['FLAT']]
    ]) {
      const {renderPage} = fixture({asset, preset:'custom', f, sort:['sym',1]}, [], feed);
      const host = await renderPage();
      assert.deepEqual([...host.querySelectorAll('.sc-sym')].map(cell => cell.textContent), expected, `${asset} ${JSON.stringify(f)}`);
    }
  }
});

test('Scanner and heatmap waiters share refresh, preserve source dates, and recover without rewinding', async () => {
  const t0 = Date.parse(snapshot.generatedAt), at = minutes => new Date(t0+minutes*60000).toISOString();
  let now = t0, requests = 0, finish;
  const clock = class extends Date { static now() { return now; } };
  const etf = {asOf:at(-120),rows:[['HOLD','Fixture ETF',101,2,3,[]]]};
  const initial = {...snapshot,sources:{...snapshot.sources,etfs:'Original ETF source'},etfs:etf};
  const newer = {...initial,generatedAt:at(6),etfs:{...etf,stale:true}};
  const {T,renderPage} = fixture(undefined,[],()=>{requests++;return new Promise((resolve,reject)=>finish={resolve,reject});},clock);

  const first = T.loadScanner();
  assert.equal(T.loadScanner(),first,'simultaneous first loads share the request');
  finish.resolve(initial);
  assert.equal(await first,initial);
  now = t0+4*60000;
  assert.equal(await T.loadScanner(),initial);
  assert.equal(requests,1);

  now = t0+6*60000;
  const refresh = T.loadScanner(), coalesced = T.loadScanner();
  assert.equal(requests,2);
  assert.equal(refresh,coalesced,'expired consumers share the refresh');
  finish.resolve(newer);
  const current = await refresh;
  assert.equal(current.generatedAt,at(6));
  assert.equal(current.etfs.asOf,at(-120));
  assert.equal(current.etfs.stale,true);

  now = t0+12*60000;
  const failing = T.loadScanner();
  finish.reject(new Error('Fixture outage'));
  assert.equal(await failing,current,'keep the last loaded snapshot on failure');
  const saved = await renderPage('ETFS');
  assert.match(saved.querySelector('.source').textContent,/Original ETF source .*\(last saved copy\).*Refresh unavailable/);
  assert.equal(requests,3,'no extra retry during the backoff');

  now = t0+13*60000;
  const backwards = T.loadScanner();
  finish.resolve(initial);
  assert.equal(await backwards,current,'an older whole file never replaces a newer one');
  now = t0+14*60000;
  const recovery = T.loadScanner();
  finish.resolve({...newer,generatedAt:at(14),sources:{...initial.sources,etfs:'Unexpected replacement'},etfs:{asOf:at(-180),rows:[]}});
  const result = await recovery;
  assert.equal(result.generatedAt,at(14));
  assert.deepEqual(result.etfs.rows,etf.rows,'a valid newer file can still contain an older asset group');
  assert.equal(result.etfs.asOf,etf.asOf);
  assert.equal(result.etfs.stale,true);
  assert.equal(result.sources.etfs,'Original ETF source');
  assert.doesNotMatch((await renderPage('ETFS')).querySelector('.source').textContent,/Refresh unavailable/);
  now = t0+20*60000;
  const unstamped = T.loadScanner();
  finish.resolve({...newer,generatedAt:at(20),etfs:{rows:[]}});
  assert.equal((await unstamped).etfs.asOf,etf.asOf,'envelope time cannot replace a missing group date');
});

test('a cold partial snapshot keeps asset tabs navigable and distinguishes unavailable from no matches', async () => {
  const {renderPage} = fixture(undefined,[],{...snapshot,stocks:undefined});
  const host = await renderPage('STOCKS');
  assert.match(host.textContent,/Scanner data for this asset group is not available/);
  assert.ok([...host.querySelectorAll('button')].some(b=>b.textContent==='ETFs'));
  assert.doesNotMatch(host.textContent,/No market matches/);
});

test('blank or canceled save names leave the current scan and saved collection unchanged', async () => {
  for (const response of [null, '', '   ']) {
    const state = {asset:'stocks', preset:'custom', f:{q:'FYNX'}, sort:['chg',-1], limit:100};
    const {renderPage, raw} = fixture(state, [], snapshot, Date, () => response);
    const host = await renderPage(), before = [...raw.entries()];
    [...host.querySelectorAll('button')].find(b => b.textContent === 'Save scan').click();
    assert.deepEqual([...raw.entries()], before);
  }
});

test('a long saved scan name updates its stored name only once and only in the current asset tab', async () => {
  const prefix = '1234567890'.repeat(4);
  const old = {asset:'stocks', name:prefix, f:{q:'OLD'}, sort:['chg',-1]};
  const other = {...old, asset:'etfs'};
  const state = {asset:'stocks', preset:'custom', f:{q:'FYNX'}, sort:['chg',-1], limit:100};
  const {renderPage,raw} = fixture(state, [old, other], snapshot, Date, () => '  ' + prefix + 'suffix ');
  const view = {}, start = await renderPage(null, view);
  [...start.querySelectorAll('button')].find(b => b.textContent === 'Save scan').click();
  const rows = JSON.parse(raw.get('scan-saved'));
  assert.deepEqual(rows, [{...old,f:{q:'FYNX'}},other]);
  const end = await renderPage(null, view);
  assert.equal(end.querySelectorAll('.sc-saved').length, 1);
  assert.equal(end.querySelector('.sc-saved').getAttribute('aria-label'),'Saved scan '+prefix);
  assert.equal(end.querySelector('.sc-saved').classList.contains('on'), true);
});
