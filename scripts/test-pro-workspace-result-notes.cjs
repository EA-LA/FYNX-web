'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { PLANS, run } = require('../backend/consumer-core.cjs');

async function withPaidResult(tool, exercise, tier = 'starter', fixture = {}) {
  const dom = new JSDOM(fs.readFileSync('pro.html', 'utf8'), {
    url: 'https://www.fynxfinanceworld.com/pro.html?tool=' + tool
  });
  const { window } = dom;
  try {
    const { document } = window;
    const style = document.createElement('style');
    style.textContent = fs.readFileSync('assets/css/pro-workspace.css', 'utf8');
    document.head.append(style);
    let ready, ran;
    const requests = [];
    const modules = {
      '../../auth/firebase.js': { app: {}, auth: {currentUser: {uid: 'synthetic-pro'}}, authPersistenceReady: Promise.resolve() },
      'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js': {
        onAuthStateChanged: (_, fn) => { ready = fn({ uid: 'synthetic-pro' }); }
      },
      'https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js': {
        getFunctions: () => ({}),
        httpsCallable: () => async req => {
          requests.push(req);
          if (req.action === 'status') return { data: { tier, plans: PLANS } };
          if (req.action === 'list') return { data: { items: fixture.list ? await fixture.list() : [], limit: 25 } };
          ran = req;
          const result = run(req.product, req.input, fixture.trades ?? [{ pl: 120, currency: 'USD' }, { pl: -40, currency: 'USD' }]);
          return { data: { result: fixture.result ? fixture.result(result) : result } };
        }
      }
    };
    const ctx = vm.createContext({
      window, document, location: window.location, history: window.history,
      URL, URLSearchParams, Blob, setTimeout: window.setTimeout.bind(window), sessionStorage: window.sessionStorage,
      matchMedia: () => ({matches:false}),
      loadModule: async path => modules[path.split(/[?#]/)[0]]
    });
    vm.runInContext(fs.readFileSync('assets/js/pro-catalog.js', 'utf8'), ctx);
    const app = fs.readFileSync('assets/js/pro-workspace.js', 'utf8').replace(/\bimport\(/g, 'loadModule(');
    await vm.runInContext('(async () => {' + app + '})()', ctx);
    await ready;
    assert.match(document.getElementById('accessMessage').textContent, /Included/);
    await exercise({window, document, lastRequest: () => ran, requests});
  } finally {
    window.close();
  }
}

test('paid Trade Review result preserves note line breaks and wraps long research references', async () => {
  await withPaidResult('review', async ({window, document, lastRequest}) => {
    const note = 'Event: CPI\n\n  Plan: reduce risk\nhttps://example.invalid/research/' + 'ABC'.repeat(70);
    const field = document.getElementById('tool-notes');
    field.value = note;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(lastRequest()?.product, 'review');
    const rendered = [...document.querySelectorAll('#workbench #result > p')]
      .find(p => p.textContent === note);
    assert.ok(rendered, 'the original reference remains in the result');
    assert.equal(window.getComputedStyle(rendered).whiteSpace, 'pre-wrap');
    assert.notEqual(window.getComputedStyle(document.querySelector('.intro')).whiteSpace, 'pre-wrap');
    assert.equal(window.getComputedStyle(rendered).overflowWrap, 'anywhere');
    assert.notEqual(window.getComputedStyle(document.querySelector('.intro')).overflowWrap, 'anywhere');
  });
});

test('paid Journal path details have a 44 px minimum target without changing other disclosures', async () => {
  await withPaidResult('analytics', async ({window, document}) => {
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    const inspector = document.querySelector('#workbench #result details.path-inspector > summary');
    assert.ok(inspector, 'Journal Intelligence result has the native path disclosure');
    assert.equal(window.getComputedStyle(inspector).minHeight, '44px');
    const other = [...document.querySelectorAll('summary')].find(el => !el.closest('#workbench'));
    assert.ok(other, 'unrelated disclosures remain outside the paid workbench');
    assert.notEqual(window.getComputedStyle(other).minHeight, '44px');
  });
});

test('paid Research Watchlist keeps long symbols visible without changing their news links', async () => {
  await withPaidResult('watchlist', async ({window, document, lastRequest}) => {
    const symbol = 'NASDAQ100WEEKLYCALL20261218USD';
    const field = document.getElementById('tool-symbols');
    field.value = symbol;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    const link = document.querySelector('#workbench #result > ul > li > a');
    assert.ok(link);
    assert.equal(lastRequest()?.product, 'watchlist');
    assert.ok(link.textContent.startsWith(symbol));
    assert.equal(link.getAttribute('href'), '/tools/symbol-news?q=' + symbol);
    assert.equal(window.getComputedStyle(link).overflowWrap, 'anywhere');
    link.focus();
    assert.equal(document.activeElement, link);
  });
});

test('paid Journal download stays one target and keeps its file name', async () => {
  await withPaidResult('export', async ({window, document, lastRequest}) => {
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    const link = document.querySelector('#workbench #result > a[download]');
    assert.ok(link);
    assert.equal(lastRequest()?.product, 'export');
    try {
      assert.equal(link.download, 'fynx-journal.csv');
      assert.equal(window.getComputedStyle(link).display, 'inline-block');
      assert.equal(window.getComputedStyle(link).maxWidth, '100%');
      link.focus();
      assert.equal(document.activeElement, link);
    } finally {
      URL.revokeObjectURL(link.href);
    }
  });
});

test('paid Portfolio Stress can wrap a long symbol without changing its numeric cells', async () => {
  await withPaidResult('portfolio', async ({window, document, lastRequest}) => {
    const symbol = 'NASDAQ100WEEKLYCALL20261218USD';
    const positions = document.getElementById('tool-positions');
    positions.value = symbol + ', 6000\nSPY, -2000';
    positions.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(lastRequest()?.product, 'portfolio');
    const table = document.querySelector('#workbench #result table');
    assert.equal(table.caption.textContent, 'Portfolio stress test results');
    const cells = [...table.tBodies[0].rows[0].cells];
    assert.deepEqual(cells.map(cell => cell.textContent), [symbol, (6000).toLocaleString(), '-300']);
    assert.equal(window.getComputedStyle(cells[0]).overflowWrap, 'anywhere');
    assert.notEqual(window.getComputedStyle(cells[1]).overflowWrap, 'anywhere');
    assert.notEqual(window.getComputedStyle(cells[2]).overflowWrap, 'anywhere');
  }, 'plus');
});

test('print isolates paid results and stale notices, but not unrun workspaces', async () => {
  await withPaidResult('risk', async ({window, document}) => {
    const styles = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]);
    const print = styles.find(rule => rule.media?.mediaText === 'print');
    assert.ok(print);
    const hide = [...print.cssRules].find(rule => rule.style?.display === 'none');
    assert.ok(hide);
    const hiddenInPrint = element => element.matches(hide.selectorText);
    const toolForm = document.getElementById('toolForm');
    const result = document.getElementById('result');
    const heading = document.getElementById('toolTitle');
    const saved = document.getElementById('savedItems').closest('.workbench > *');
    const header = document.querySelector('body > header');
    assert.equal(hiddenInPrint(toolForm), false);
    assert.equal(hiddenInPrint(header), false);
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(result.querySelector('.metric-grid'));
    for (const shown of [result, heading]) assert.equal(hiddenInPrint(shown), false);
    for (const hidden of [toolForm, saved, header, document.getElementById('toolGuide')])
      assert.equal(hiddenInPrint(hidden), true);
    assert.notEqual(window.getComputedStyle(toolForm).display, 'none', 'screen controls remain usable');
    const entry = document.getElementById('tool-entry');
    entry.value = '101';
    entry.dispatchEvent(new window.Event('input', { bubbles: true }));
    for (const hidden of [toolForm, saved, header, document.getElementById('toolGuide')])
      assert.equal(hiddenInPrint(hidden), true, 'edited result must not print account UI');
    assert.equal(hiddenInPrint(result), false);
    assert.equal(hiddenInPrint(heading), false);
    assert.equal(result.querySelector('.metric-grid'), null);
    const notice = result.querySelector('p.print-stale-result:only-child');
    assert.match(notice?.textContent || '', /Run this tool again/);
    assert.notEqual(window.getComputedStyle(toolForm).display, 'none', 'edited inputs remain usable on screen');
    entry.value = '102';
    entry.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(result.firstElementChild, notice, 'additional edits do not restore full-page printing');
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(result.querySelector('.metric-grid'));
    assert.equal(result.querySelector('.print-stale-result'), null);
    assert.equal(hiddenInPrint(toolForm), true);
  });
});

test('paid Portfolio Stress driver symbols wrap without hiding or changing contribution values', async () => {
  await withPaidResult('portfolio', async ({window, document}) => {
    const symbol = 'NASDAQ100WEEKLYCALL20261218USD';
    const positions = document.getElementById('tool-positions');
    positions.value = symbol + ', 6000\nSPY, -2000';
    positions.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.getElementById('runTool').click();
    await new Promise(resolve => setImmediate(resolve));
    const drivers = document.querySelector('#result details.portfolio-drivers');
    assert.ok(drivers);
    drivers.open = true;
    const [rowHeader, ...cells] = drivers.querySelector('tbody tr').cells;
    assert.equal(rowHeader.scope, 'row');
    assert.equal(rowHeader.textContent, symbol);
    assert.equal(window.getComputedStyle(rowHeader).overflowWrap, 'anywhere');
    assert.deepEqual(cells.map(cell => cell.textContent), ['Loss', '-300', '100.0%']);
    for (const cell of cells) assert.notEqual(window.getComputedStyle(cell).overflowWrap, 'anywhere');
  }, 'plus');
});

const fortyJournalTrades=Array.from({length:40},(_,i)=>({
 date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),currency:'USD',pl:i<20?-2:i<30?3:0
}));
test('paid Journal shows equal-sized realized outcomes with one analysis request',async()=>{
 await withPaidResult('analytics',async({document,requests})=>{
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  const title=document.getElementById('journal-trade-windows');
  assert.equal(title?.textContent,'Latest 20 trades vs. prior 20');
  const region=title.parentElement;
  assert.deepEqual([...region.querySelectorAll('time')].map(el=>el.dateTime),['2025-01-21','2025-02-09','2025-01-01','2025-01-20']);
  assert.match(region.textContent,/10 wins · 0 losses · 10 break-even/);
  assert.match(region.textContent,/Net realized P\/L: 30 USD/);
  assert.match(region.textContent,/Net realized P\/L: -40 USD/);
  assert.deepEqual(requests.map(req=>req.action),['status','list','run']);
 },'starter',{trades:fortyJournalTrades});
});
test('paid Journal only compares counts when money is not comparable',async()=>{
 await withPaidResult('analytics',async({document})=>{
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  const region=document.getElementById('journal-trade-windows').parentElement;
  assert.match(region.textContent,/10 wins · 0 losses · 10 break-even/);
  assert.match(region.textContent,/Net P\/L is unavailable/);
  assert.doesNotMatch(region.textContent,/Net realized P\/L:/);
 },'starter',{trades:fortyJournalTrades.map((trade,i)=>i===20?{...trade,currency:'EUR'}:trade)});
});
test('paid Journal stays compatible with older live results',async()=>{
 await withPaidResult('analytics',async({document})=>{
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(document.getElementById('journal-trade-windows'),null);
  assert.ok(document.querySelector('#result .metric-grid'));
 },'starter',{result:({journalTradeWindows,...result})=>result});
});

const savedRow=(id,name)=>({id,name,product:'analytics',createdAt:Date.UTC(2025,0,2),input:{},result:{trades:1}});
async function withDelayedSavedList(exercise){
 let calls=0,reply;
 const rows=[savedRow('saved-a','Weekly review'),savedRow('saved-b','Weekly review')];
 await withPaidResult('analytics',async ctx=>{
  const refresh=async()=>{
   ctx.document.getElementById('loadSaved').click();
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(typeof reply,'function');
  };
  const finish=async value=>{reply(value);await new Promise(resolve=>setImmediate(resolve));};
  await exercise({...ctx,rows,refresh,finish});
 },'starter',{list:async()=>calls++===0?rows:new Promise(resolve=>{reply=resolve;})});
}
test('paid workspace refresh retains keyboard focus during a pending list request',async()=>{
 await withDelayedSavedList(async({document,rows,refresh,finish,requests})=>{
  const button=document.getElementById('loadSaved');
  button.focus();
  await refresh();
  assert.equal(button.disabled,false);
  assert.equal(button.getAttribute('aria-disabled'),'true');
  assert.equal(document.activeElement,button);
  button.click();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.filter(request=>request.action==='list').length,2,'a second activation is blocked by the existing busy guard');
  await finish([rows[1],rows[0]]);
  assert.equal(button.hasAttribute('aria-disabled'),false);
  assert.equal(document.activeElement,button);
  assert.equal(document.querySelectorAll('#savedItems article').length,2);
 });
});
test('paid workspace refresh does not steal focus when another control is active',async()=>{
 await withDelayedSavedList(async({document,rows,refresh,finish})=>{
  const search=document.getElementById('savedSearch');
  search.focus();
  await refresh();
  assert.equal(document.getElementById('loadSaved').disabled,true);
  await finish(rows);
  assert.equal(document.activeElement,search);
 });
});

test('paid trade-window CSV exports the reviewed summary with no new analysis, and old controls cannot replay it',async()=>{
 await withPaidResult('analytics',async({window,document,requests})=>{
  const downloads=[];
  window.HTMLAnchorElement.prototype.click=function(){downloads.push([this.getAttribute('href'),this.download]);};
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  const button=[...document.querySelectorAll('#result button')].find(x=>x.textContent==='Download trade-window summary (.csv)');
  assert.ok(button,'a valid paid summary offers the export');
  button.click();
  assert.equal(downloads.length,1);
  const [url,name]=downloads[0];
  assert.equal(name,'fynx-journal-trade-windows.csv');
  try{
   assert.equal(await (await fetch(url)).text(),[
    'Window,First recorded date,Last recorded date,Wins,Losses,Break-even,Net realized P/L,Currency',
    'Latest 20 trades,2025-01-21,2025-02-09,10,0,10,30,USD',
    'Previous 20 trades,2025-01-01,2025-01-20,0,20,0,-40,USD',''
   ].join('\r\n'));
  }finally{URL.revokeObjectURL(url);}
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  button.click();
  assert.equal(downloads.length,1,'an old result cannot be downloaded after rerunning');
  assert.deepEqual(requests.map(r=>r.action),['status','list','run','run']);
 },'starter',{trades:fortyJournalTrades});
});

test('trade-window CSV leaves amounts and currency blank when windows are incomparable',async()=>{
 await withPaidResult('analytics',async({window,document})=>{
  let url;
  window.HTMLAnchorElement.prototype.click=function(){url=this.href;};
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  const button=[...document.querySelectorAll('#result button')].find(x=>x.textContent==='Download trade-window summary (.csv)');
  assert.ok(button);
  button.click();
  try{
   const rows=(await (await fetch(url)).text()).trimEnd().split('\r\n');
   assert.equal(rows[1],'Latest 20 trades,2025-01-21,2025-02-09,10,0,10,,');
   assert.equal(rows[2],'Previous 20 trades,2025-01-01,2025-01-20,0,20,0,,');
  }finally{URL.revokeObjectURL(url);}
 },'starter',{trades:fortyJournalTrades.map((trade,i)=>i===20?{...trade,currency:'EUR'}:trade)});
});

test('paid trade-window CSV is absent when the comparison cannot be verified',async()=>{
 await withPaidResult('analytics',async({document})=>{
  document.getElementById('runTool').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(document.getElementById('result').textContent,/needs 40 trades/);
  assert.doesNotMatch(document.getElementById('result').textContent,/Download trade-window summary/);
 });
});

test('paid Simulator reports the zero-expectancy win rate and margin for current and saved assumptions', async () => {
  const input={balance:10000,riskPct:1,winRate:40,rewardRisk:1.5,trades:50};
  const saved={id:'fixture-break-even',name:'Saved scenario',product:'simulation',input,
    result:run('simulation',input),createdAt:1764800000000};
  await withPaidResult('simulation', async ({window,document,requests}) => {
    const settle=()=>new Promise(resolve=>setImmediate(resolve));
    const benchmark=()=>document.querySelector('.simulation-win-rate');
    const change=(key,value)=>{
      const field=document.getElementById('tool-'+key);field.value=String(value);
      field.dispatchEvent(new window.Event('input',{bubbles:true}));
    };
    const runCurrent=async()=>{document.getElementById('runTool').click();await settle();};
    document.getElementById('workbench').scrollIntoView=()=>{};
    const open=[...document.querySelectorAll('#savedItems button')].find(b=>b.getAttribute('aria-label')?.startsWith('Open Saved scenario'));
    assert.ok(open,'the saved fixture is available');
    open.click();
    assert.match(benchmark()?.textContent,/Saved result: 40% assumed vs 40% break-even; at break-even\./);
    assert.deepEqual(requests.map(r=>r.action),['status','list']);
    [...document.querySelectorAll('.simulation-compare button')].find(b=>b.textContent==='Pin saved result as baseline').click();
    change('winRate',40);
    change('rewardRisk',2);
    assert.equal(benchmark(),null,'editing inputs removes the old number');
    await runCurrent();
    assert.match(benchmark().textContent,/Latest run: 40% assumed vs 33\.33% break-even; 6\.67 percentage points above\./);
    assert.match(benchmark().textContent,/Baseline: 40% assumed vs 40% break-even; at break-even\./);
    assert.match(benchmark().textContent,/excludes fees and slippage/);
    assert.match(benchmark().textContent,/not the chance of a profitable account/);
    change('winRate',0);
    await runCurrent();
    assert.match(benchmark().textContent,/0% assumed vs 33\.33% break-even; 33\.33 percentage points below/);
    change('winRate',100);
    await runCurrent();
    assert.match(benchmark().textContent,/100% assumed vs 33\.33% break-even; 66\.67 percentage points above/);
    change('winRate',33.3334);
    await runCurrent();
    assert.match(benchmark().textContent,/less than 0\.01 percentage points above/);
    assert.deepEqual(requests.map(r=>r.action),['status','list','run','run','run','run']);
  }, 'pro', {list:()=>[saved]});
});
