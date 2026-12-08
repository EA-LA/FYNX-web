'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'markets/index.html'), 'utf8');
const sections = ['currencies','crypto','indicators','patterns','volatility','correlation','cot','liquidity','historical-data'];

test('market directory exposes real, crawlable links to all nine implemented sections', () => {
  assert.match(html, /<nav class="market-grid" aria-label="Market research sections">/);
  assert.equal((html.match(/class="market-card"/g) || []).length, sections.length);
  for (const section of sections) {
    assert.match(html, new RegExp('<a class="market-card" href="/markets/' + section + '" data-market="' + section + '">'));
    const page = path.join(root, 'markets', section + '.html');
    assert.ok(fs.existsSync(page), section + ' must have a real destination');
    assert.match(fs.readFileSync(page, 'utf8'), /<h1[^>]*>[^<]+/i);
  }
});

test('each static card has readable text and responsive keyboard styling', () => {
  const cards = [...html.matchAll(/<a class="market-card"[^>]+>([\s\S]*?)<\/a>/g)];
  assert.equal(cards.length, sections.length);
  for (const [, body] of cards) {
    assert.match(body, /<strong>[^<]+<\/strong>/);
    assert.match(body, /<span>[^<]{20,}<\/span>/);
  }
  assert.match(html, /\.market-card:focus-visible/);
  assert.match(html, /@media\(max-width:600px\)/);
});

test('no placeholder text or obsolete section-only navigation remains', () => {
  assert.doesNotMatch(html, /Placeholder|Add your UI|Add your real content|Add the real dashboards/i);
  assert.doesNotMatch(html, /href="index\.html\?section=/);
  assert.match(html, /Market data can be delayed\./);
});

const inline = html.match(/<script data-market-redirect>([\s\S]*?)<\/script>/);
function redirect(query) {
  assert.ok(inline, 'legacy route script exists');
  const replaced = [];
  const links = sections.map(section => ({ dataset: { market: section }, href: 'https://www.fynxfinanceworld.com/markets/' + section }));
  const location = { search: query, replace: url => replaced.push(url) };
  vm.runInNewContext(inline[1], {
    URLSearchParams,
    location,
    document: { querySelectorAll: selector => {
      assert.equal(selector, 'a[data-market]');
      return links;
    } },
  });
  return replaced;
}

test('legacy ?section= routes replace the placeholder URL with their working page', () => {
  for (const section of sections) {
    assert.deepEqual(redirect('?section=' + section), ['https://www.fynxfinanceworld.com/markets/' + section]);
  }
  assert.deepEqual(redirect('?section=VIX'), []);
  assert.deepEqual(redirect('?section=CRYPTO'), ['https://www.fynxfinanceworld.com/markets/crypto']);
});

test('unknown and injection-shaped section queries never navigate', () => {
  for (const query of ['', '?section=', '?section=unknown', '?section=javascript%3Aalert(1)', '?section=..%2F..%2Fowner']) {
    assert.deepEqual(redirect(query), []);
  }
});

const historical = fs.readFileSync(path.join(root, 'markets/historical-data.html'), 'utf8');
function historicalHarness(initialAsset = 'EUR/USD', initialPeriod = '1 Week', supportsObserver = true, share = null) {
  const scripts = [], storage = {}, windowEvents = {}, timers = new Map(), observers = [];
  let nextTimer = 0, frame = null;
  class FakeObserver {
    constructor(callback) { this.callback = callback; this.active = false; observers.push(this); }
    observe() { this.active = true; }
    disconnect() { this.active = false; }
  }
  function node(props = {}) {
    const listeners = {}, attributes = new Map();
    return { ...props, attributes, addEventListener(type, callback) { listeners[type] = callback; },
      setAttribute(name, value) { attributes.set(name, value); }, removeAttribute(name) { attributes.delete(name); },
      fire(type) { return listeners[type](); } };
  }
  const els = {
    asset: node({ value: initialAsset }), period: node({ value: initialPeriod }),
    histResult: node(), histPending: node(), histApply: node(), themeLabel: node(), themeToggle: node(),
    histWidget: node({ querySelector(selector) { return selector === 'iframe' ? frame : { appendChild(script) { scripts.push(script); } }; } })
  };
  if(share){
    els.histShareBtn=node({disabled:true});
    els.histShareStatus=node();
    els.histShareURL=node({hidden:true,focus(){this.focused=true;},select(){this.selected=true;}});
  }
  Object.defineProperty(els.histWidget, 'innerHTML', { set() { frame = null; } });
  let activeElement = els.histShareBtn, documentFocused = true;
  const source = historical.match(/<script data-historical-chart>([\s\S]*?)<\/script>/);
  assert.ok(source, 'historical chart script is present');
  vm.runInNewContext(source[1], {
    MutationObserver: supportsObserver ? FakeObserver : undefined,
    URL, URLSearchParams,
    setTimeout(callback, delay) { assert.equal(delay, 15000); const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    document: { getElementById(id) { return els[id]; }, createElement() { return {}; }, body: { classList: { toggle() {} } },
      get activeElement() { return activeElement; }, hasFocus() { return documentFocused; } },
    window: { location:share?.location,navigator:{clipboard:share?.clipboard},
      FynxPreferences: { getItem(key) { return storage[key]; }, setItem(key,value) { storage[key] = value; } },
      addEventListener(type, callback) { windowEvents[type] = callback; } }
  });
  const latest = () => JSON.parse(scripts.at(-1).textContent);
  const expire = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } };
  const insertFrame = () => { frame = {}; for (const observer of observers) if (observer.active) observer.callback(); };
  return { els, scripts, latest, storage, windowEvents, timers, observers, expire, insertFrame,
    focusElement(element) { activeElement = element; }, blurDocument() { documentFocused = false; } };
}
test('historical chart starts with the restored valid controls and honest request status', () => {
  const { els, latest } = historicalHarness('Gold', '3 Months');
  assert.equal(latest().symbol, 'OANDA:XAUUSD');
  assert.equal(latest().range, '3M');
  assert.equal(els.histPending.hidden, true);
  assert.match(els.histResult.textContent, /Requested 3 Months view for Gold/);
  assert.match(historical, /id="histResult" role="status"/);
});
test('historical chart theme changes do not apply unsubmitted market and range selections', () => {
  const { els, scripts, latest, storage, windowEvents } = historicalHarness();
  els.asset.value = 'BTC/USD'; els.asset.fire('change');
  els.period.value = '1 Year'; els.period.fire('change');
  assert.equal(els.histPending.hidden, false);
  assert.equal(scripts.length, 1);
  els.themeToggle.fire('click');
  assert.equal(latest().theme, 'dark');
  assert.equal(latest().symbol, 'FX:EURUSD');
  assert.equal(latest().range, '5D');
  storage.fynx_theme = 'light'; windowEvents.storage({ key: 'fynx_theme' });
  assert.equal(latest().symbol, 'FX:EURUSD');
  assert.match(els.histResult.textContent, /EUR\/USD/);
  els.histApply.fire('click');
  assert.equal(latest().symbol, 'BITSTAMP:BTCUSD');
  assert.equal(latest().range, '12M');
  assert.equal(els.histPending.hidden, true);
});
test('historical chart ignores obsolete provider failures and enables a real retry', () => {
  const { els, scripts, latest } = historicalHarness();
  const first = scripts[0];
  els.asset.value = 'Gold'; els.asset.fire('change'); els.histApply.fire('click');
  first.onerror();
  assert.match(els.histResult.textContent, /^Requested.*Gold/);
  scripts.at(-1).onerror();
  assert.match(els.histResult.textContent, /Could not load.*Gold.*retry/);
  els.histApply.fire('click');
  assert.equal(latest().symbol, 'OANDA:XAUUSD');
  assert.match(els.histResult.textContent, /^Requested/);
});
test('historical chart ignores unknown configuration values rather than sending them to the provider', () => {
  const { els, scripts } = historicalHarness();
  els.asset.value = '__proto__'; els.asset.fire('change'); els.histApply.fire('click');
  assert.equal(scripts.length, 1);
  assert.equal(els.histPending.hidden, false);
});

test('historical chart reports a silent missing frame and recovers when it arrives late', () => {
  const h = historicalHarness();
  h.expire();
  assert.match(h.els.histResult.textContent, /has not appeared yet.*retry/);
  assert.equal(h.timers.size, 0);
  h.insertFrame();
  assert.match(h.els.histResult.textContent, /Chart frame opened.*data may be delayed.*blank/);
  assert.equal(h.observers.filter(o => o.active).length, 0);
});
test('historical chart frame arrival cancels the timeout without claiming verified prices', () => {
  const h = historicalHarness();
  h.insertFrame();
  assert.equal(h.timers.size, 0);
  assert.match(h.els.histResult.textContent, /Chart frame opened.*data may be delayed/);
  h.expire();
  assert.doesNotMatch(h.els.histResult.textContent, /has not appeared/);
});
test('historical chart superseded timers and observers cannot overwrite a new selection', () => {
  const h = historicalHarness();
  const oldTimer = [...h.timers.values()][0], oldObserver = h.observers[0];
  h.els.asset.value = 'Gold'; h.els.asset.fire('change'); h.els.histApply.fire('click');
  assert.equal(h.timers.size, 1);
  assert.equal(oldObserver.active, false);
  oldTimer(); oldObserver.callback();
  assert.match(h.els.histResult.textContent, /^Requested.*Gold/);
  h.scripts.at(-1).onerror();
  assert.equal(h.timers.size, 0);
  assert.equal(h.observers.filter(o => o.active).length, 0);
  assert.match(h.els.histResult.textContent, /Could not load.*Gold/);
});
test('historical chart checks for a frame at the deadline without MutationObserver', () => {
  const missing = historicalHarness('Gold', '1 Week', false);
  missing.expire();
  assert.match(missing.els.histResult.textContent, /has not appeared yet/);
  const present = historicalHarness('Gold', '1 Week', false);
  present.insertFrame(); present.expire();
  assert.match(present.els.histResult.textContent, /Chart frame opened.*Gold/);
});

const indicators = fs.readFileSync(path.join(root, 'markets/indicators.html'), 'utf8');
function indicatorHarness({ observer = true, market = "FX:EURUSD" } = {}) {
  const source = [...indicators.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, s]) => s.includes('embed-widget-technical-analysis.js'));
  assert.ok(source, 'indicator embed script exists');
  let latest, theme, timerId = 0;
  const timers = new Map(), requests = [], watches = [];
  function node(props = {}) {
    const handlers = new Map(), attrs = new Map();
    return Object.assign({
      addEventListener(type, h) { handlers.set(type, h); },
      setAttribute(k, v) { attrs.set(k, v); },
      getAttribute(k) { return attrs.get(k); },
      fire(type) { handlers.get(type)?.(); },
    }, props);
  }
  const wrap = {
    set innerHTML(_) {
      latest = { frame:false,
        querySelector(selector) { return selector === 'iframe' && this.frame; },
        appendChild(script) { requests.push({script, container:this}); } };
    },
    querySelector() { return latest; }
  };
  const els = {techWidget:wrap, techWidgetReload:node(), techWidgetStatus:node(), techMarket:node({value:market}), techHistoryLink:node({hidden:true,removeAttribute(k){delete this[k];}}), themeToggle:node(), themeLabel:node()};
  class Observer {
    constructor(callback) { this.callback = callback; watches.push(this); }
    observe(container, options) { assert.ok(options.subtree); this.container = container; this.active = true; }
    disconnect() { this.active = false; }
  }
  vm.runInNewContext(source[1], {
    window:{FynxPreferences:{getItem:()=>theme, setItem:(k,v)=>{theme=v;}},addEventListener(){}},
    document: {getElementById:id=>els[id], createElement:()=>({}), body:{classList:{toggle(){}}}},
    setTimeout(fn,delay){assert.equal(delay,15000);timers.set(++timerId,fn);return timerId;},
    clearTimeout(id){timers.delete(id);},
    MutationObserver:observer ? Observer : undefined
  });
  const insertFrame = (which = -1) => {
    const {container} = requests.at(which); container.frame = true;
    for (const watch of watches.filter(x => x.active && x.container === container)) watch.callback();
  };
  const expire = () => { for (const [id,fn] of [...timers]) { timers.delete(id);fn(); } };
  return {els, requests, watches, timers, expire, insertFrame};
}

test('the free Indicators overview exposes an accessible loading/failure message and stable retry control', () => {
  assert.match(indicators, /id="techWidgetStatus" role="status"/);
  assert.match(indicators, /id="techWidgetReload" type="button"/);
  const {els,requests,insertFrame} = indicatorHarness();
  assert.match(els.techWidgetStatus.textContent, /Opening/);
  assert.equal(els.techWidgetReload.getAttribute('aria-disabled'),'true');
  els.techWidgetReload.fire('click');
  assert.equal(requests.length,1);
  requests[0].script.onerror();
  assert.match(els.techWidgetStatus.textContent, /Could not load.*indicator reference/);
  assert.equal(els.techWidgetReload.getAttribute('aria-disabled'),'false');
  assert.equal(els.techWidget.hidden,true);
  els.techWidgetReload.fire('click');
  assert.equal(requests.length,2);
  assert.equal(els.techWidget.hidden,false);
  assert.equal(JSON.parse(requests[1].script.innerHTML).symbol,'FX:EURUSD');
  insertFrame();
  assert.match(els.techWidgetStatus.textContent,/Widget opened for EUR\/USD.*delayed or unavailable/);
  assert.equal(els.techWidgetReload.getAttribute('aria-disabled'),'false');
});

test('a script that loads without mounting an iframe times out, but a late frame clears the warning', () => {
  const {els,requests,watches,timers,expire,insertFrame} = indicatorHarness();
  requests[0].script.onload();
  assert.match(els.techWidgetStatus.textContent, /Opening/);
  expire();
  assert.match(els.techWidgetStatus.textContent, /has not appeared/);
  assert.equal(els.techWidgetReload.getAttribute('aria-disabled'),'false');
  insertFrame();
  assert.match(els.techWidgetStatus.textContent,/Widget opened for EUR\/USD.*delayed or unavailable/);
  assert.equal(watches.filter(x=>x.active).length,0);
  assert.equal(timers.size,0);
});

test('an outdated theme render cannot bury a new embed with a late error or iframe', () => {
  const {els,requests,watches,timers,insertFrame} = indicatorHarness();
  const oldTimer=[...timers.values()][0], oldObserver=watches[0];
  els.themeToggle.fire('click');
  assert.equal(JSON.parse(requests[1].script.innerHTML).colorTheme,'dark');
  requests[0].script.onerror(); insertFrame(0); oldObserver.callback(); oldTimer();
  assert.match(els.techWidgetStatus.textContent,/Opening/);
  assert.equal(els.techWidget.hidden,false);
  assert.equal(watches.filter(x=>x.active).length,1);
  insertFrame();
  assert.match(els.techWidgetStatus.textContent,/Widget opened for EUR\/USD.*delayed or unavailable/);
});

test('older browsers can detect a mounted frame without MutationObserver', () => {
  const {els,insertFrame,expire} = indicatorHarness({observer:false});
  insertFrame();
  expire();
  assert.match(els.techWidgetStatus.textContent,/Widget opened for EUR\/USD.*delayed or unavailable/);
  assert.equal(els.techWidgetReload.getAttribute('aria-disabled'),'false');
});

test('Indicators can request eight allowlisted markets and announces the selected market without claiming live ratings', () => {
  const h = indicatorHarness();
  const options = [...indicators.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)];
  assert.equal(options.length,8);
  assert.match(indicators,/<label for="techMarket">Market<\/label>/);
  assert.match(indicators,/id="techMarket" aria-describedby="techMarketHelp"/);
  for (const [_,symbol,label] of options) {
    h.els.techMarket.value=symbol;
    h.els.techMarket.fire('change');
    assert.equal(JSON.parse(h.requests.at(-1).script.innerHTML).symbol,symbol);
    assert.ok(h.els.techWidgetStatus.textContent.includes(label.replace('&amp;','&')));
    h.insertFrame();
    assert.match(h.els.techWidgetStatus.textContent,/delayed or unavailable/);
  }
});

test('Indicators retains the selected market on theme changes and retry, ignoring obsolete requests', () => {
  const h=indicatorHarness();
  const original=h.requests[0].script, oldTimer=[...h.timers.values()][0], oldObserver=h.watches[0];
  h.els.techMarket.value='OANDA:XAUUSD';h.els.techMarket.fire('change');
  original.onerror();oldTimer();oldObserver.callback();h.insertFrame(0);
  assert.match(h.els.techWidgetStatus.textContent,/Opening.*Gold/);
  h.els.themeToggle.fire('click');
  assert.equal(JSON.parse(h.requests.at(-1).script.innerHTML).symbol,'OANDA:XAUUSD');
  assert.equal(JSON.parse(h.requests.at(-1).script.innerHTML).colorTheme,'dark');
  h.requests.at(-1).script.onerror();
  assert.match(h.els.techWidgetStatus.textContent,/Could not load.*Gold/);
  h.els.techWidgetReload.fire('click');
  assert.equal(JSON.parse(h.requests.at(-1).script.innerHTML).symbol,'OANDA:XAUUSD');
  h.insertFrame();
  assert.match(h.els.techWidgetStatus.textContent,/Widget opened for Gold/);
});

test('Indicators restores valid browser-selected markets and rejects unknown or repeated selections', () => {
  const h=indicatorHarness({market:'BITSTAMP:ETHUSD'});
  assert.equal(JSON.parse(h.requests[0].script.innerHTML).symbol,'BITSTAMP:ETHUSD');
  for(const value of ['__proto__','javascript:alert(1)','BITSTAMP:ETHUSD','']){
    h.els.techMarket.value=value;h.els.techMarket.fire('change');
    assert.equal(h.requests.length,1);
    assert.equal(h.els.techMarket.value,'BITSTAMP:ETHUSD');
  }
  const invalid=indicatorHarness({market:'unknown'});
  assert.equal(invalid.els.techMarket.value,'FX:EURUSD');
  assert.equal(JSON.parse(invalid.requests[0].script.innerHTML).symbol,'FX:EURUSD');
});

const currencies = fs.readFileSync(path.join(root, 'markets/currencies.html'), 'utf8');

test('Currencies market-pair snapshot associates all five rows with their four column headings', () => {
  assert.match(currencies, /<h2 [^>]*id="major-pairs-title">Major Pairs Snapshot<\/h2>/);
  const table = currencies.match(/<table class="fx-pairs" aria-labelledby="major-pairs-title">([\s\S]*?)<\/table>/)?.[1];
  assert.ok(table, 'Use a native data table with an accessible name');
  const headers = [...table.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(([, value]) => value);
  assert.deepEqual(headers, ['Pair', 'Type', 'Session', 'Status']);
  const rows = [...table.matchAll(/<tr><th scope="row">([^<]+)<\/th>((?:<td>.*?<\/td>){3})<\/tr>/g)];
  assert.deepEqual(rows.map(([,pair,cells]) =>
    [pair,...[...cells.matchAll(/<td>(.*?)<\/td>/g)].map(([,cell]) => cell.replace(/<[^>]+>/g, ''))]), [
    ['EUR/USD', 'Major', 'London / NY', 'Most traded'],
    ['GBP/USD', 'Major', 'London / NY', 'Volatile'],
    ['USD/JPY', 'Major', 'Tokyo / NY', 'Fast session flow'],
    ['AUD/USD', 'Major', 'Sydney / NY', 'Commodity linked'],
    ['USD/CHF', 'Major', 'London / NY', 'Risk-off flow'],
  ]);
});


function conversionHarness({amount = '12.34', rate = 1.09} = {}) {
  function control(value) {
    const listeners = {};
    return {value, textContent:'', addEventListener(type, fn) { listeners[type] = fn; },
      fire(type, event) { return listeners[type]?.(event); }};
  }
  const els = {amount:control(amount), pair:control('EURUSD'), fxResult:control(), fxConvertForm:control()};
  const start = currencies.indexOf('    const THEME_KEY =');
  const end = currencies.indexOf('    function renderWidget()', start);
  assert.ok(start >= 0 && end > start, 'Find the converter wiring, not the third-party quote widget');
  const requests = [];
  const reference = (value = rate) => ({base:'EUR', quote:'USD', rate:value, date:'2026-11-26'});
  let complete;
  const ctx = vm.createContext({
    document:{getElementById:id=>els[id]}, AbortSignal,
    fetch(url) {
      requests.push(url);
      return Promise.resolve({ok:true, json:() => complete || Promise.resolve(reference())});
    }
  });
  vm.runInContext(currencies.slice(start,end),ctx);
  return {els, requests, reference, convert:()=>vm.runInContext('convertFx()',ctx), delay:()=>new Promise(resolve=>{
    complete = new Promise(finish=>resolve(finish));
  })};
}

test('Currencies converter submits natively from the amount field without reloading', async () => {
  const h = conversionHarness();
  assert.match(currencies, /<form [^>]*id="fxConvertForm"[^>]*>[\s\S]*<input [^>]*step="any"[^>]*id="amount"[\s\S]*<button [^>]*type="submit"[^>]*>Calculate<\/button>\s*<\/form>/);
  let prevented=false;
  await h.els.fxConvertForm.fire('submit',{preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.match(h.els.fxResult.textContent,/12\.34 EUR ≈ 13\.45 USD/);
  assert.deepEqual(h.requests,['https://api.frankfurter.dev/v2/providers/ecb/rate/eur/usd']);
});

test('Currencies distinguishes a tiny positive conversion from an actual zero', async () => {
  const h = conversionHarness({amount:'0.0001'});
  await h.convert();
  assert.match(h.els.fxResult.textContent,/^0\.0001 EUR ≈ <0\.01 USD · Rate 1\.09 · Observation 2026-11-26$/);
  h.els.amount.value='0';
  await h.convert();
  assert.match(h.els.fxResult.textContent,/^0 EUR ≈ 0 USD/);
  h.els.amount.value='0.007';
  await h.convert();
  assert.match(h.els.fxResult.textContent,/^0\.007 EUR ≈ 0\.01 USD/);
});

test('Currencies handles overflow and does not render results after the input changes', async () => {
  const h = conversionHarness({amount:'1e308',rate:2});
  await h.convert();
  assert.match(h.els.fxResult.textContent,/too large to convert/i);
  const release = await h.delay();
  h.els.amount.value='100';
  const request=h.convert();
  h.els.amount.value='12';
  h.els.amount.fire('input');
  release(h.reference(1.09));
  await request;
  assert.equal(h.els.fxResult.textContent,'Press Calculate to convert this amount.');
});


const historyURL = suffix => new URL('https://www.fynxfinanceworld.com/markets/historical-data.html' + suffix);

test('a valid chart view link overrides restored controls before the first widget request', () => {
  const h=historicalHarness('EUR/USD','1 Week',true,{location:historyURL('?market=gold&period=3m')});
  assert.equal(h.els.asset.value,'Gold');
  assert.equal(h.els.period.value,'3 Months');
  assert.equal(h.latest().symbol,'OANDA:XAUUSD');
  assert.equal(h.latest().range,'3M');
  assert.equal(h.scripts.length,1);
  assert.equal(h.els.histPending.hidden,true);
});

test('incomplete, duplicate or non-allowlisted parameters never alter the chart configuration', () => {
  for(const query of ['?market=gold','?market=gold&period=7y','?market=gold&period=3m&period=1y',
    '?market=gold&market=btcusd&period=3m','?market=PROVIDER%3AANY&period=3m']){
    const h=historicalHarness('S&P 500','1 Year',true,{location:historyURL(query)});
    assert.equal(h.latest().symbol,'FOREXCOM:SPXUSD');
    assert.equal(h.latest().range,'12M');
    assert.equal(h.scripts.length,1);
  }
});

test('chart links copy the applied view only, excluding unsubmitted choices and all incoming extras', async () => {
  const writes=[];
  const h=historicalHarness('EUR/USD','1 Week',true,{
    location:historyURL('?market=gold&period=3m&private=fixture#view'),
    clipboard:{writeText:async text=>writes.push(text)}
  });
  const {els}=h;
  els.asset.value='BTC/USD';
  els.asset.fire('change');
  await els.histShareBtn.fire('click');
  assert.deepEqual(writes,[historyURL('?market=gold&period=3m').href]);
  assert.match(els.histShareStatus.textContent,/Link copied: 3 Months view for Gold/);
  assert.equal(els.histShareURL.hidden,true);
  assert.equal(els.histPending.hidden,false);
  assert.equal(h.scripts.length,1);
  els.histApply.fire('click');
  await els.histShareBtn.fire('click');
  assert.equal(writes[1],historyURL('?market=btcusd&period=3m').href);
});

test('clipboard denial reveals a selected safe URL; another applied view clears it', async () => {
  const h=historicalHarness('BTC/USD','1 Year',true,{
    location:historyURL('?unused=fixture#view'),
    clipboard:{writeText:async()=>{throw Error('denied');}}
  });
  const {els}=h;
  await els.histShareBtn.fire('click');
  assert.equal(els.histShareURL.hidden,false);
  assert.equal(els.histShareURL.value,historyURL('?market=btcusd&period=1y').href);
  assert.equal(els.histShareURL.focused,true);
  assert.equal(els.histShareURL.selected,true);
  assert.match(els.histShareStatus.textContent,/Copy the selected link manually/);
  els.asset.value='Gold';els.histApply.fire('click');
  assert.equal(els.histShareURL.value,'');
  assert.equal(els.histShareURL.hidden,true);
  assert.equal(els.histShareStatus.textContent,'');
});

test('a pending clipboard attempt cannot overwrite feedback after a chart change', async () => {
  let rejectCopy,calls=0;
  const h=historicalHarness('BTC/USD','1 Year',true,{
    location:historyURL(''),
    clipboard:{writeText(){calls++;return new Promise((_,reject)=>{rejectCopy=reject;});}}
  });
  const {els}=h;
  const pending=els.histShareBtn.fire('click');
  assert.equal(els.histShareBtn.disabled,false,'the copy action keeps browser keyboard focus');
  assert.equal(els.histShareBtn.attributes.get('aria-disabled'),'true');
  els.asset.value='Gold';els.histApply.fire('click');
  await els.histShareBtn.fire('click');
  assert.equal(calls,1);
  rejectCopy(Error('late denial'));
  await pending;
  assert.equal(els.histShareURL.hidden,true);
  assert.equal(els.histShareStatus.textContent,'');
  assert.equal(els.histShareBtn.attributes.has('aria-disabled'),false);
});

test('late clipboard denial leaves a usable fallback without taking focus from another control or an inactive document', async () => {
  for (const moveFocus of [
    (h, els) => h.focusElement(els.period),
    h => h.blurDocument()
  ]) {
    let rejectCopy;
    const h=historicalHarness('BTC/USD','1 Year',true,{
      location:historyURL(''),
      clipboard:{writeText(){return new Promise((_,reject)=>{rejectCopy=reject;});}}
    });
    const {els}=h;
    const pending=els.histShareBtn.fire('click');
    moveFocus(h, els);
    rejectCopy(Error('late denial'));
    await pending;
    assert.equal(els.histShareURL.hidden,false);
    assert.equal(els.histShareURL.value,historyURL('?market=btcusd&period=1y').href);
    assert.notEqual(els.histShareURL.focused,true);
    assert.notEqual(els.histShareURL.selected,true);
    assert.match(els.histShareStatus.textContent,/Copy the link below manually/);
    assert.equal(els.histShareBtn.attributes.has('aria-disabled'),false);
    assert.equal(h.scripts.length,1);
  }
});

const cryptoMarket = fs.readFileSync(path.join(root, 'markets/crypto.html'), 'utf8');
function cryptoWidgetHarness(withObserver = true) {
  const ids = ['cryptoScreener', 'btcChart', 'ethChart'];
  const elements = {}, scripts = [], observers = [], timers = new Map();
  const newStatus = () => ({ textContent: '' });
  let theme = null, nextTimer = 0;
  for (const id of ids) {
    const wrap = {
      querySelector() { return this.host; },
      set innerHTML(markup) {
        if (this.host) this.host.parentElement = null;
        this.host = {
          parentElement: this, markup, frame: false,
          appendChild(script) { scripts.push({ id, script, host: this }); },
          querySelector() { return this.frame ? {} : null; }
        };
      }
    };
    elements[id] = wrap;
    elements[id + 'Status'] = newStatus();
  }
  elements.themeLabel = newStatus();
  const events = {};
  elements.themeToggle = { addEventListener(type, fn) { events[type] = fn; } };
  class FakeObserver {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(host) { this.host = host; this.active = true; }
    disconnect() { this.active = false; }
  }
  const source = [...cryptoMarket.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(script => script.includes('function renderWidgets()'));
  assert.ok(source);
  vm.runInNewContext(source, {
    document: { body: { classList: { toggle() {} } }, createElement() { return {}; }, getElementById: id => elements[id] },
    window: { FynxPreferences: { getItem: () => theme, setItem: (_, value) => { theme = value; } }, addEventListener() {} },
    MutationObserver: withObserver ? FakeObserver : undefined,
    setTimeout(callback, delay) { assert.equal(delay,15000); const id = ++nextTimer; timers.set(id,callback); return id; },
    clearTimeout(id) { timers.delete(id); }
  });
  const text = id => elements[id + 'Status'].textContent;
  function addFrame(entry) {
    entry.host.frame = true;
    for (const observer of observers) if (observer.active && observer.host === entry.host) observer.callback();
  }
  function expire() {
    for (const [id,callback] of [...timers]) { timers.delete(id); callback(); }
  }
  return { ids, scripts, text, timers, observers, addFrame, expire, changeTheme: () => events.click() };
}

test('Crypto market widgets retain their symbols and report independent accessible loading and failure states', () => {
  const h = cryptoWidgetHarness();
  for (const id of h.ids) assert.match(cryptoMarket, new RegExp('id="' + id + 'Status" role="status" aria-atomic="true"'));
  assert.deepEqual(h.scripts.map(({id}) => id), h.ids);
  assert.deepEqual(h.scripts.map(({script}) => new URL(script.src).pathname.split('/').at(-1)),
    ['embed-widget-market-quotes.js', 'embed-widget-advanced-chart.js', 'embed-widget-advanced-chart.js']);
  assert.equal(JSON.parse(h.scripts[0].script.textContent).symbolsGroups[0].symbols.length, 6);
  assert.deepEqual(h.scripts.slice(1).map(({script}) => JSON.parse(script.textContent).symbol),
    ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT']);
  assert.match(h.text('ethChart'), /Opening the ETH chart/);
  h.scripts[0].script.onerror();
  h.addFrame(h.scripts[1]);
  h.scripts[2].script.onload(); // Script loaded, but the embed has not opened.
  assert.match(h.text('cryptoScreener'), /Could not open the crypto quotes/);
  assert.match(h.text('btcChart'), /frame opened.*may be delayed/);
  assert.equal(h.timers.size, 1);
  h.expire();
  assert.match(h.text('ethChart'), /has not opened/);
  h.addFrame(h.scripts[2]);
  assert.match(h.text('ethChart'), /frame opened/);
  assert.equal(h.scripts.length,3);
});

test('old Crypto market iframe callbacks cannot alter a newer theme render', () => {
  const h = cryptoWidgetHarness();
  const oldError = h.scripts[2].script.onerror;
  const oldObserve = h.observers[2].callback;
  const oldExpiry = [...h.timers.values()][2];
  h.changeTheme();
  assert.equal(h.scripts.length, 6);
  assert.equal(h.timers.size, 3, 'old view timers cleared');
  assert.equal(JSON.parse(h.scripts[5].script.textContent).theme, 'dark');
  h.addFrame(h.scripts[2]);
  oldObserve(); oldError(); oldExpiry();
  assert.match(h.text('ethChart'), /Opening the ETH chart/);
  h.addFrame(h.scripts[5]);
  assert.match(h.text('ethChart'), /frame opened/);
});

test('Crypto market can confirm an iframe at the deadline without MutationObserver', () => {
  const h = cryptoWidgetHarness(false);
  h.addFrame(h.scripts[1]);
  h.expire();
  assert.match(h.text('btcChart'), /frame opened/);
  assert.match(h.text('ethChart'), /has not opened/);
});


test('Indicators handoff opens a one-month chart for all eight exact provider symbols', () => {
  const h=indicatorHarness();
  assert.match(indicators, /<a class="btn" id="techHistoryLink" href="historical-data" hidden>/);
  const expected=[
    ['FX:EURUSD','eurusd','EUR/USD'],['FX:GBPUSD','gbpusd','GBP/USD'],
    ['FX:USDJPY','usdjpy','USD/JPY'],['OANDA:XAUUSD','gold','Gold'],
    ['BITSTAMP:BTCUSD','btcusd','BTC/USD'],['BITSTAMP:ETHUSD','ethusd','ETH/USD'],
    ['FOREXCOM:SPXUSD','sp500','S&P 500'],['NASDAQ:AAPL','aapl','Apple (AAPL)']
  ];
  for(const [symbol,id,label] of expected){
    h.els.techMarket.value=symbol; h.els.techMarket.fire('change');
    const link=h.els.techHistoryLink;
    assert.equal(link.hidden,false);
    assert.equal(link.href,'historical-data?market='+id+'&period=1m');
    assert.ok(link.textContent.includes(label));
    const dest=historicalHarness('EUR/USD','1 Week',true,{location:historyURL('?market='+id+'&period=1m')});
    assert.equal(dest.els.asset.value,label);
    assert.equal(dest.latest().symbol,symbol);
    assert.equal(dest.latest().range,'1M');
    assert.ok(historical.includes('<option>'+label+'</option>'));
  }
});

test('Indicators handoff retains a correct link on invalid input, theme changes and provider failure', () => {
  const h=indicatorHarness({market:'NASDAQ:AAPL'});
  const link=h.els.techHistoryLink;
  const expected='historical-data?market=aapl&period=1m';
  assert.equal(link.href,expected);
  h.els.techMarket.value='javascript:alert(1)';h.els.techMarket.fire('change');
  assert.equal(link.href,expected);
  h.els.themeToggle.fire('click');
  assert.equal(link.href,expected);
  h.requests.at(-1).script.onerror();
  assert.equal(link.href,expected);
  h.els.techWidgetReload.fire('click');
  assert.equal(link.href,expected);
});
