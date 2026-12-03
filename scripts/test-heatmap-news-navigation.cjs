'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');

const root = path.join(__dirname, '..');
const moduleSource = readFileSync(path.join(root, 'assets/js/research/markets.js'), 'utf8')
  .replace(/^import .*;\s*$/gm, '')
  .replace('export async function refreshHeatmap', 'async function refreshHeatmap');
const escapeHTML = value => String(value).replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));

function workspace(fetch) {
  const dom = new JSDOM(`<!doctype html><html><body>
    <form id="heat-search"><input id="heat-search-input" type="search"><div id="heat-search-results" role="listbox" hidden></div></form>
    <div id="heatmap-output"></div><div id="watchlist-controls"></div><div id="watch-chips"></div>
    <div id="heatmap-groups"></div><button id="refresh-heatmap"></button>
    <select id="heatmap-sort"><option value="symbol">Symbol</option></select>
    <select id="watch-symbol"></select><form id="watch-form"></form>
  </body></html>`, {url:'https://www.fynxfinanceworld.com/tools/research-heatmap.html'});
  const catalog = [
    {symbol:'AAPL',name:'Apple',group:'Stocks'},
    {symbol:'MSFT',name:'Microsoft',group:'Stocks'},
    {symbol:'BTC-USD',name:'Bitcoin',group:'Crypto'},
    {symbol:'XAU/USD',name:'Gold / USD',group:'FX'}
  ];
  const quoteCache = {
    AAPL: {price:201.25, changePercent:1.2, currency:'USD', asOf:'2026-11-10',
      source:'Yahoo Finance', basis:'Previous close', sourceURL:'https://finance.yahoo.com/quote/AAPL/'},
    'BTC-USD': {price:82000,changePercent:-2.5,currency:'USD',asOf:'2026-11-10',
      source:'Coinbase',basis:'Rolling 24h',sourceURL:'https://exchange.coinbase.com/trade/BTC-USD'}
  };
  const C = {catalog, symbolMap:Object.fromEntries(catalog.map(item=>[item.symbol,item])),
    finite:Number.isFinite, usableQuote:q=>Number.isFinite(q?.price)};
  const $ = selector => dom.window.document.querySelector(selector);
  const store = {state:{watchlist:['AAPL','BTC-USD']},key:'test',addEventListener(){}};
  const context = vm.createContext({
    C,$,escape:escapeHTML,number:value=>String(value),
    percent:value=>Number(value).toFixed(1)+'%',time:value=>value,
    ageLabel:()=> 'Previous session',errorHTML:()=>'',loading:()=>'',empty:()=>'',toast:()=>{},
    options:()=>{},quotes:async()=>({errors:{}}),quoteCache,store,
    location:dom.window.location, URL, URLSearchParams, AbortSignal, encodeURIComponent, fetch
  });
  vm.runInContext(moduleSource, context, {timeout:1000});
  const render=()=>vm.runInContext('render()',context,{timeout:1000});
  return {dom,quoteCache,render,context};
}
function tile(document, symbol) {
  return [...document.querySelectorAll('.heat-tile')].find(el =>
    el.querySelector('.heat-symbol')?.textContent.trim()===symbol);
}

test('priced tiles have separate internal news and attributed external quote links', () => {
  const {dom,render}=workspace();render();
  const card=tile(dom.window.document,'AAPL');
  assert.ok(card);
  const links=[...card.querySelectorAll('a')];
  assert.equal(links.length,2);
  assert.equal(new URL(links[0].href).pathname,'/tools/symbol-news.html');
  assert.equal(new URL(links[0].href).searchParams.get('q'),'AAPL');
  assert.equal(links[1].href,'https://finance.yahoo.com/quote/AAPL/');
  assert.equal(links[1].target,'_blank');
  assert.match(links[1].rel,/noopener/);
  assert.match(links[1].rel,/noreferrer/);
  assert.ok(links.every(a=>a.hasAttribute('aria-label')));
  assert.equal(card.querySelector('a a'),null);
  assert.match(card.textContent,/Previous close/);
});
test('unavailable quotes still lead to contextual news without a misleading price source',()=>{
  const {dom,render}=workspace();render();
  const card=tile(dom.window.document,'MSFT');
  assert.match(card.textContent,/Quote unavailable/);
  assert.equal(card.querySelectorAll('a').length,1);
  assert.equal(new URL(card.querySelector('a').href).searchParams.get('q'),'MSFT');
});
test('crypto and special-character FX symbols survive the navigation round trip',()=>{
  const {dom,render,context}=workspace();
  vm.runInContext("group='Crypto'",context);render();
  assert.equal(new URL(tile(dom.window.document,'BTC-USD').querySelector('a').href).searchParams.get('q'),'BTC-USD');
  vm.runInContext("group='FX'",context);render();
  assert.equal(new URL(tile(dom.window.document,'XAU/USD').querySelector('a').href).searchParams.get('q'),'XAU/USD');
});
test('unsafe or malformed source URLs are not rendered as clickable links',()=>{
  const {dom,quoteCache,render}=workspace();
  quoteCache.AAPL.sourceURL='javascript:alert(1)';render();
  assert.equal(tile(dom.window.document,'AAPL').querySelectorAll('a').length,1);
  quoteCache.AAPL.sourceURL='not-a-url';render();
  assert.equal(tile(dom.window.document,'AAPL').querySelectorAll('a').length,1);
});
test('the receiving Symbol News page reads the same q parameter',()=>{
  const reader=readFileSync(path.join(root,'tools/symbol-news.html'),'utf8');
  assert.match(reader,/new URLSearchParams\(location\.search\)\.get\("q"\)/);
});
test('mobile actions remain available as 44px keyboard-focusable targets',()=>{
  const styles=readFileSync(path.join(root,'assets/research-desk.css'),'utf8');
  assert.match(styles,/\.heat-actions a\s*\{[^}]*min-height:44px/);
  assert.match(styles,/\.heat-actions a:focus-visible\s*\{/);
  assert.match(styles,/@media\(max-width:520px\)\{\.heat-actions a/);
});

test('Research heatmap only exposes matches or errors for the most recently submitted, unedited query', async()=>{
  const pending=[];
  const {dom}=workspace(url=>new Promise(resolve=>pending.push({url:new URL(url),resolve})));
  try {
    const doc=dom.window.document, form=doc.getElementById('heat-search');
    const input=doc.getElementById('heat-search-input'), box=doc.getElementById('heat-search-results');
    const pick=()=>box.querySelector('[data-heat-pick]')?.dataset.heatPick;
    const edit=q=>{input.value=q;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
    const submit=q=>{edit(q);form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));};
    const settle=async(q,body)=>{const at=pending.findIndex(item=>item.url.searchParams.get('q')===q);assert.ok(at>=0,q);
      pending.splice(at,1)[0].resolve({ok:!body.error,json:async()=>body});
      await new Promise(resolve=>setImmediate(resolve));
    };
    const response=q=>({quotes:[{symbol:q,name:'Fixture '+q}]});
    // Same-query resubmissions also need distinct revisions, not just a value check.
    submit('AAPL');submit('MSFT');
    await settle('MSFT',response('MSFT'));await settle('AAPL',response('AAPL'));
    assert.equal(pick(),'MSFT');
    submit('OLD');submit('NEW');
    await settle('NEW',response('NEW'));await settle('OLD',{error:'Outdated failure'});
    assert.equal(pick(),'NEW');assert.doesNotMatch(box.textContent,/Outdated failure/);
    submit('SAME');submit('SAME');
    const old=pending.shift();
    await settle('SAME',response('RECENT'));
    old.resolve({ok:true,json:async()=>response('OUTDATED')});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(pick(),'RECENT');
    for(const next of ['', 'unsubmitted edit']){
      submit('PENDING');edit(next);await settle('PENDING',response('PENDING'));
      assert.equal(box.hidden,true);
      assert.equal(pick(),undefined);
    }
    submit('CURRENT');await settle('CURRENT',{error:'Current failure'});
    assert.equal(box.hidden,false);assert.match(box.textContent,/Current failure/);
    submit('NONE');await settle('NONE',{quotes:[]});
    assert.equal(box.hidden,false);assert.match(box.textContent,/No market matches/);
  } finally {dom.window.close();}
});

test('Every public Research Desk route loads the cache-pinned app and search module',()=>{
 const {ASSET_VERSIONS,ASSETS,rewriteReferences}=require('./build-release-assets.cjs');
 const entry='assets/js/research/app.js', market='assets/js/research/markets.js';
 const pins=new Set([entry,market]);
 assert(ASSETS.includes(market));
 assert.equal(ASSET_VERSIONS[market],ASSET_VERSIONS[entry]);
 const files=['tools/research-desk.html',...require('../content/research-pages.cjs').map(([,slug])=>'tools/'+slug+'.html')];
 for(const file of [...files,entry]){
  const source=readFileSync(path.join(root,file),'utf8');
  const asset=file===entry?'./markets.js':'/'+entry;
  assert(source.includes(asset+'?v='+ASSET_VERSIONS[file===entry?market:entry]),file);
  assert.equal(rewriteReferences(source,file,pins),source,file);
 }
});
