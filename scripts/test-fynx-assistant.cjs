'use strict';
// FYNX Assistant: answers only from FYNX data, never gives buy/sell advice, and links only to FYNX pages.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.join(__dirname, '..');
function harness(ai) {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://www.fynxfinanceworld.com/calculator', runScripts: 'outside-only'});
  const w = dom.window;
  const index = JSON.parse(fs.readFileSync(path.join(root, 'assets/resource-index.json'), 'utf8'));
  const glossary = JSON.parse(fs.readFileSync(path.join(root, 'assets/data/forex_glossary.json'), 'utf8'));
  const quotes = {'GC=F': 2711.4, 'BTC-USD': 49657.34, 'NVDA': 142.1, 'EURUSD=X': 1.0831};
  w.fetch = async (url, opts) => {
    const u = new URL(url, 'https://www.fynxfinanceworld.com');
    const json = body => ({ok: true, status: 200, headers: {get: () => 'application/json'}, json: async () => body});
    if (u.pathname === '/assets/resource-index.json') return json(index);
    if (u.pathname === '/assets/data/forex_glossary.json') return json(glossary);
    if (u.pathname.endsWith('/fn/market.js') && u.searchParams.get('op') === 'quotes') return json({quotes: Object.fromEntries(u.searchParams.get('symbols').split(',').filter(s => quotes[s]).map(s => [s, {symbol: s, price: quotes[s], changePercent: 0.5, asOf: new Date().toISOString()}]))});
    if (u.pathname.endsWith('/fn/market.js')) return json({quotes: [], news: []});
    if (u.pathname.endsWith('/fn/assistant.js')) {
      if (!ai) return {ok: false, status: 503, json: async () => ({error: 'off'})};
      if (!opts || opts.method !== 'POST') return json({enabled: true});
      const sent = JSON.parse(opts.body); ai.sent.push(sent);
      return ai.fail ? {ok: false, status: 502, json: async () => ({})} : json({text: ai.text});
    }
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
  assert.match(html(await A.answer('contact support')), /\/contact(?:["'?&#]|$)/);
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

test('AI answers: open questions get an AI explanation with FYNX data as context; simple lookups stay instant', async () => {
  const ai = {sent: [], text: 'Gold often rises when the **dollar** weakens.\n- Lower real yields\n- Safe-haven demand <script>x</script>'};
  const A = harness(ai).FynxAssistant;
  const why = await A.answer('Why is gold up today?');
  assert.equal(why.ai, true);
  assert.match(why.text, /dollar/);
  assert.match(html(why), /GC=F|2,711/, 'keeps the FYNX price panel under the AI answer');
  const sent = ai.sent[0];
  assert.equal(sent.question, 'Why is gold up today?');
  assert.equal(sent.context.quotes[0].name, 'Gold');
  assert.match(sent.context.headlines[0].title, /Gold climbs/);
  const n = ai.sent.length;
  const price = await A.answer('Gold price and news');
  assert.ok(!price.ai, 'a plain price lookup does not wait for AI');
  assert.equal(ai.sent.length, n);
  const r = A.rich(ai.text);
  assert.match(r, /<strong>dollar<\/strong>/);
  assert.match(r, /<ul><li>Lower real yields<\/li>/);
  assert.doesNotMatch(r, /<script>/, 'AI text is escaped');
});

test('AI answers: unknown questions use AI when on, and fall back to FYNX data when AI is off or busy', async () => {
  const on = await harness({sent: [], text: 'A **covered call** means selling a call option on shares you own.'}).FynxAssistant.answer('zzqx plorb strategy for income');
  assert.equal(on.ai, true);
  assert.match(on.text, /covered call/);
  const busy = await harness({sent: [], fail: true}).FynxAssistant.answer('zzqx plorb');
  assert.match(busy.text, /couldn’t find that on FYNX/);
  const off = await harness().FynxAssistant.answer('Why do rate cuts move stocks?');
  assert.ok(!off.ai);
});

test('AI server: system rules forbid personal advice, context is passed in, inputs are bounded', () => {
  const fn = require('../fn/assistant.js');
  assert.match(fn.SYSTEM, /never|Do not tell anyone to buy, sell or hold/i);
  const m = fn.buildMessages({question: 'x'.repeat(900), history: Array.from({length: 10}, (_, i) => ({role: i % 2 ? 'assistant' : 'user', text: 'h' + i})), context: {quotes: [{name: 'Gold', price: 2711.4, changePct: 0.5}], headlines: [{title: 'Gold climbs', source: 'CNBC'}], page: 'Calculator'}});
  assert.equal(m[0].role, 'system');
  assert.equal(m.length, 1 + 6 + 1, 'last 6 history turns only');
  const last = m[m.length - 1].content;
  assert.match(last, /Quote: Gold 2711\.4 \(0\.50% today\)/);
  assert.match(last, /Headline: Gold climbs \(CNBC\)/);
  assert.ok(last.length < 900 + 400, 'question is capped at 500 characters');
  assert.equal(fn.buildMessages({question: '   '}), null);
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
      assert.match(html(a), /market-holidays(?:["'?&#]|$)/);
    }
  } finally { w.close(); }
});

test('resetting a pending question keeps its late answer out of the new chat and preserves the next draft', async () => {
  const w = harness();
  try {
    w.HTMLDialogElement.prototype.show = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    let release;
    const originalFetch = w.fetch;
    w.fetch = (url, opts) => String(url).includes('resource-index.json')
      ? new Promise(resolve => { release = () => resolve(originalFetch(url, opts)); }) : originalFetch(url, opts);
    const abandoned = w.FynxAssistant.ask('What is ATR?');
    const doc = w.document;
    doc.querySelector('.fa-new').click();
    const input = doc.querySelector('#fa-input');
    input.value = 'A new question';
    input.dispatchEvent(new w.Event('input'));
    release(); await abandoned;
    assert.equal(doc.querySelectorAll('.fa-body .fa-msg').length, 0);
    assert.equal(doc.querySelectorAll('.fa-welcome').length, 1);
    assert.equal(input.value, 'A new question');
    assert.equal(doc.querySelector('.fa-form button').disabled, false);
    doc.querySelector('.fa-close').click();
    assert.equal(doc.activeElement, doc.querySelector('.fa-launch'));
    assert.equal(JSON.parse(w.sessionStorage.getItem('fynx_assistant_log_v1')).length, 0);
  } finally { w.close(); }
});
