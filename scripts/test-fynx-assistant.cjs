'use strict';
// FYNX Assistant: answers only from FYNX data, never gives buy/sell advice, and links only to FYNX pages.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.join(__dirname, '..');
function harness() {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://www.fynxfinanceworld.com/calculator.html', runScripts: 'outside-only'});
  const w = dom.window;
  const index = JSON.parse(fs.readFileSync(path.join(root, 'assets/resource-index.json'), 'utf8'));
  const glossary = JSON.parse(fs.readFileSync(path.join(root, 'assets/data/forex_glossary.json'), 'utf8'));
  const quotes = {'GC=F': 2711.4, 'BTC-USD': 49657.34, 'NVDA': 142.1, 'EURUSD=X': 1.0831};
  w.fetch = async url => {
    const u = new URL(url, 'https://www.fynxfinanceworld.com');
    const json = body => ({ok: true, status: 200, headers: {get: () => 'application/json'}, json: async () => body});
    if (u.pathname === '/assets/resource-index.json') return json(index);
    if (u.pathname === '/assets/data/forex_glossary.json') return json(glossary);
    if (u.pathname.endsWith('/fn/market.js') && u.searchParams.get('op') === 'quotes') return json({quotes: Object.fromEntries(u.searchParams.get('symbols').split(',').filter(s => quotes[s]).map(s => [s, {symbol: s, price: quotes[s], changePercent: 0.5, asOf: new Date().toISOString()}]))});
    if (u.pathname.endsWith('/fn/market.js')) return json({quotes: [], news: []});
    throw new Error('offline');
  };
  w.FYNXMarketIntelligenceData = {getCachedHeadlines: () => ({items: [{title: 'Gold climbs as the dollar slips', source: 'CNBC', publishedAt: new Date().toISOString()}]}), loadHeadlines: async () => ({items: []})};
  w.FynxTV = {cached: () => ({items: []}), load: async () => null};
  w.FynxCalendar = {load: async () => ({list: [{currency: 'USD', impact: 'high', title: 'CPI m/m', time: new Date(Date.now() + 864e5).toISOString(), forecast: '0.3%'}]})};
  w.eval(fs.readFileSync(path.join(root, 'assets/js/fynx-assistant.js'), 'utf8'));
  return w;
}
const html = a => a.blocks.join('');
test('recognises markets by name, pair and ticker, and ignores economic acronyms', () => {
  const A = harness().FynxAssistant;
  assert.deepEqual([...A.findMarkets('gold price')].map(m => m.symbol), ['GC=F']);
  assert.deepEqual([...A.findMarkets('EUR/USD today')].map(m => m.symbol), ['EURUSD=X']);
  assert.deepEqual([...A.findMarkets('how is NVDA doing')].map(m => m.symbol), ['NVDA']);
  assert.equal(A.findMarkets('When is the next CPI?').length, 0);
});
test('market questions show the FYNX price, FYNX headlines and only FYNX links', async () => {
  const a = await harness().FynxAssistant.answer('Gold price and news');
  assert.match(a.text, /Gold/); assert.match(html(a), /2,711\.40/); assert.match(html(a), /Gold climbs as the dollar slips/);
  assert.doesNotMatch(html(a), /href="https?:/, 'no links leave FYNX');
});
test('buy or sell questions get information, never advice', async () => {
  const a = await harness().FynxAssistant.answer('Should I buy bitcoin now?');
  assert.match(a.text, /doesn’t give buy, sell or hold advice/); assert.match(html(a), /49,657\.34/);
  assert.doesNotMatch(a.text, /\byou should (buy|sell)\b/i);
});
test('definitions, calendar, page search and site help come from FYNX content', async () => {
  const A = harness().FynxAssistant;
  assert.match((await A.answer('What is ATR?')).text, /Average True Range/);
  assert.match(html(await A.answer('When is the next CPI?')), /CPI m\/m/);
  assert.match(html(await A.answer('Where is the position size calculator?')), /Position Size/i);
  assert.match(html(await A.answer('contact support')), /\/contact\.html/);
  assert.match((await A.answer('zzqx plorb')).text, /couldn’t find that on FYNX/);
});

test('knowledge retries transient failures and reuses successful concurrent requests', async () => {
  for (const mode of ['network', 'http', 'parse']) {
    const w = harness(), A = w.FynxAssistant, originalFetch = w.fetch;
    const calls = new Map();
    w.fetch = async (...args) => {
      const url = String(args[0]);
      if (!url.includes('resource-index.json') && !url.includes('forex_glossary.json')) return originalFetch(...args);
      const n = (calls.get(url) || 0) + 1;
      calls.set(url, n);
      if (n === 1) {
        if (mode === 'network') throw new Error('offline');
        if (mode === 'http') return {ok: false, status: 503};
        return {ok: true, json: async () => { throw new Error('invalid JSON'); }};
      }
      return originalFetch(...args);
    };
    assert.doesNotMatch((await A.answer('What is atr?')).text, /Average True Range/, mode);
    const [definition, pages] = await Promise.all([
      A.answer('What is atr?'),
      A.answer('Where is the position size calculator?')
    ]);
    assert.match(definition.text, /Average True Range/, mode);
    assert.match(html(pages), /Position Size/i, mode);
    assert.match((await A.answer('What is atr?')).text, /Average True Range/, mode);
    assert.deepEqual([...calls.values()], [2, 2], mode);
    w.close();
  }
});

test('market hours distinguish indicative windows from verified exchange status', async () => {
  const w = harness();
  try {
    for (const at of ['2026-12-25T15:00:00Z', '2026-11-27T19:00:00Z', '2026-12-04T15:00:00Z', '2026-12-05T15:00:00Z']) {
      const RealDate = w.Date;
      w.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [at])); } };
      const a = await w.FynxAssistant.answer('market hours');
      w.Date = RealDate;
      assert.match(a.text, /does not verify live exchange status/);
      assert.doesNotMatch(a.text, /open now|closed now/);
      assert.match(html(a), /Indicative forex session windows/);
      assert.match(html(a), /In window|Outside window/);
      assert.match(html(a), /market-holidays\.html/);
    }
  } finally { w.close(); }
});
