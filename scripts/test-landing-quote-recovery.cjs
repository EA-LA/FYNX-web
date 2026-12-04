'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');

const code=fs.readFileSync(path.join(__dirname,'..','assets/js/terminal-landing-live.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

async function setup(items=[]){
  const dom=new JSDOM(`<!doctype html><html><body>
    <section id="landingLiveNews"></section>
    <p id="landingNewsStatus"></p>
    <section id="landingHeadlineGrid"></section>
    <p id="landingHeadlineStatus"></p>
    <table>${html.match(/<tbody id="landingQuoteRows">[\s\S]*?<\/tbody>/)[0]}</table>
    <p id="landingQuoteStatus">Checking sources…</p>
  </body></html>`,{url:'https://www.fynxfinanceworld.com/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window, requests=[];
  w.setInterval=()=>0;
  w.FynxEdition={get:()=> 'us',editions:[{id:'us',label:'US'}]};
  w.FynxTerminalData={
    instruments:[{symbol:'EURUSD=X',shortName:'EUR/USD',name:'Euro / US Dollar'}],
    loadBriefing:async()=>({items,message:'Verified stories.'}),
    loadQuotes:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))
  };
  w.eval(code);
  await tick();
  await tick();
  assert.equal(requests.length,1,'Expected the initial quote request');
  return {dom,w,requests,refresh:async()=>{
    w.document.dispatchEvent(new w.Event('visibilitychange'));
    await tick();
    assert.ok(requests.length>=1,'Expected a subsequent quote refresh');
  }};
}
const sample={
  stale:false,
  quotes:{'EURUSD=X':{symbol:'EURUSD=X',price:1.0831,sourceURL:'https://example.com/eurusd',source:'Exchange reference',currency:'USD',asOf:'2026-11-23T15:00:00Z',changePercent:0.12,basis:'Previous close'}}
};

test('the landing quote table ships real instrument rows instead of a loading placeholder',()=>{
  const rows=html.match(/<tbody id="landingQuoteRows">([\s\S]*?)<\/tbody>/)[1];
  assert.doesNotMatch(rows,/Checking|Loading/i);
  assert.equal((rows.match(/<tr data-fynx-static>/g)||[]).length,5);
  assert.match(rows,/S&amp;P 500 ETF|S&P 500 ETF/);
});

test('first quote request failure keeps the instrument rows and never says unavailable',async()=>{
  const a=await setup();
  try{
    a.requests.shift().reject(new Error('Network unavailable'));
    await tick();
    const rows=a.w.document.getElementById('landingQuoteRows');
    const status=a.w.document.getElementById('landingQuoteStatus');
    assert.doesNotMatch(rows.textContent,/Checking|unavailable/i);
    assert.equal(rows.querySelectorAll('tr[data-fynx-static]').length,5);
    assert.doesNotMatch(status.textContent,/unavailable/i);
    assert.match(status.textContent,/refresh automatically/i);
  }finally{a.dom.window.close();}
});

test('later failed refresh keeps dated quotes visible, explicitly marks them as potentially stale, and recovers',async()=>{
  const a=await setup();
  try{
    a.requests.shift().resolve(sample);
    await tick();
    const rows=a.w.document.getElementById('landingQuoteRows');
    const status=a.w.document.getElementById('landingQuoteStatus');
    const verified=rows.textContent;
    assert.match(verified,/1\.0831/);
    assert.match(status.textContent,/Global indicative instruments/);

    await a.refresh();
    a.requests.shift().reject(new Error('Timeout'));
    await tick();
    assert.equal(rows.textContent,verified,'Verified last quotes must not disappear on a failed refresh');
    assert.match(status.textContent,/Previously loaded quote values remain visible and may be out of date/i);
    assert.match(status.textContent,/source timestamps/i);

    await a.refresh();
    a.requests.shift().resolve({...sample,quotes:{'EURUSD=X':{...sample.quotes['EURUSD=X'],price:1.0842}}});
    await tick();
    assert.match(rows.textContent,/1\.0842/);
    assert.doesNotMatch(status.textContent,/refresh failed/i);
  }finally{a.dom.window.close();}
});

test('an empty verified-source snapshot keeps the instrument rows and never erases prior dated quotes',async()=>{
  const a=await setup();
  try{
    const rows=a.w.document.getElementById('landingQuoteRows');
    const status=a.w.document.getElementById('landingQuoteStatus');
    a.requests.shift().resolve({quotes:{},status:'unavailable'});
    await tick();
    assert.equal(rows.querySelectorAll('tr[data-fynx-static]').length,5);
    assert.doesNotMatch(rows.textContent+status.textContent,/unavailable/i);

    await a.refresh();
    a.requests.shift().resolve(sample);
    await tick();
    const prior=rows.textContent;
    assert.match(prior,/1\.0831/);

    await a.refresh();
    a.requests.shift().resolve({quotes:{},status:'unavailable'});
    await tick();
    assert.equal(rows.textContent,prior);
    assert.match(status.textContent,/may be out of date/i);
  }finally{a.dom.window.close();}
});

test('the landing page loads the versioned live quote script',()=>{
  const {ASSET_VERSIONS}=require('./build-release-assets.cjs');
  const expected=ASSET_VERSIONS['assets/js/terminal-landing-live.js'];
  assert.ok(typeof expected==='string' && expected.length>0,'Release manifest must specify the live quote script version');
  const dom=new JSDOM(html);
  try{
    const scripts=[...dom.window.document.querySelectorAll('script[src]')].filter(script=>script.getAttribute('src').split('?')[0]==='/assets/js/terminal-landing-live.js');
    assert.equal(scripts.length,1,'Load exactly one live quote script');
    assert.equal(scripts[0].getAttribute('src'),'/assets/js/terminal-landing-live.js?v='+expected);
  }finally{dom.window.close();}
});

test('landing news orders unsorted source stories and retains the newest duplicate within the chosen edition',async()=>{
  const now=Date.now();
  const item=(id,h,edition='us',title=id)=>({url:'https://example.com/'+id,title,source:'Example publisher',publishedAt:new Date(now-h*3600000).toISOString(),edition});
  const items=[item('Older',12),item('duplicate-old',10,'us','Same story'),item('Newest',1),item('duplicate-new',2,'us','Same story'),item('Foreign',0.5,'uk'),item('Yesterday',30)];
  const a=await setup(items);
  try{
    const titles=[...a.w.document.querySelectorAll('#landingHeadlineGrid h3')].map(el=>el.textContent);
    assert.deepEqual(titles,['Newest','Same story','Older','Yesterday','Foreign']);
    assert.deepEqual([...a.w.document.querySelectorAll('#landingLiveNews h4')].map(el=>el.textContent),['Newest']);
    assert.equal(a.w.document.querySelectorAll('#landingHeadlineGrid time')[1].dateTime,items[3].publishedAt);
    assert.equal(items[0].title,'Older','The source array must not be reordered in place');
  }finally{a.dom.window.close();}
});
