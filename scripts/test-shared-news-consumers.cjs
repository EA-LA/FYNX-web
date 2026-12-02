'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const NOW=Date.parse('2026-12-01T18:00:00.000Z');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const photo='https://images.example.com/exact-photo.jpg?width=1200&crop=wide';
function row(index,extra={}){
  const url='https://publisher.example.com/story-'+index;
  return {id:createHash('sha256').update(url).digest('hex'),title:'Canonical report '+index,source:'Publisher',category:'all',url,publishedAt:new Date(NOW-(index+1)*60000).toISOString(),summary:'Reported summary '+index,imageUrl:index%3===0?null:photo,imageWidth:index%3===0?null:1920,imageHeight:index%3===0?null:1080,edition:'us',rank:100-index,priorityScore:index,...extra};
}
function envelope(items,extra={}){return {schemaVersion:2,section:'today',edition:'us',category:'all',kind:'headlines',items,fetchedAt:new Date(NOW).toISOString(),stale:false,sources:[],...extra};}
function setup(t,{html='<!doctype html><body></body>',url='https://www.fynxfinanceworld.com/news.html',payload=envelope([row(0)]),officialPayload}={}){
  const dom=new JSDOM(html,{url,runScripts:'outside-only',virtualConsole:new VirtualConsole()});
  t.after(()=>{dom.window.dispatchEvent(new dom.window.Event('pagehide'));dom.window.close();});
  const w=dom.window,requests=[],images=[];let current=payload;
  w.Date.now=()=>NOW;w.setInterval=()=>0;
  w.FynxEdition={get:()=> 'us',editions:[{id:'us',label:'US'}]};
  w.fetch=async url=>{
    requests.push(String(url));
    const u=new URL(url,w.location.href);
    assert.equal(u.pathname,'/webMarketFeed','Canonical consumers must not call the independent preview service');
    const value=u.searchParams.get('kind')==='releases'?officialPayload||{edition:'us',category:'all',kind:'official-releases',items:[],sources:[],fetchedAt:null,stale:true}:current;
    return {ok:true,text:async()=>JSON.stringify(value)};
  };
  const create=w.document.createElement.bind(w.document);
  w.document.createElement=(tag,...rest)=>{
    const element=create(tag,...rest);
    if(tag.toLowerCase()==='img'){
      Object.defineProperties(element,{naturalWidth:{value:1920},naturalHeight:{value:1080}});
      images.push(element);
    }
    return element;
  };
  w.FYNXNewsReaderData={href:item=>'/news/article.html?id='+(item.articleId||item.id),prefetch:()=>{},remember:()=>{}};
  const run=name=>w.eval(read(name));
  run('assets/js/market-intelligence-data.js');
  return {w,doc:w.document,requests,images,run,setPayload:value=>{current=value;},load:()=>w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true}),loaded:()=>images.forEach(img=>img.dispatchEvent(new w.Event('load')))};
}
const fields=['id','title','source','category','url','publishedAt','imageUrl','imageWidth','imageHeight','summary'];
const project=item=>Object.fromEntries(fields.map(key=>[key,item[key]]));

test('canonical normalization and cache retain every exact field and server order despite contradictory legacy ranks',async t=>{
  const items=[row(1,{title:'  Report &amp; outlook — unchanged  ',source:' Publisher ',summary:'  Exact canonical summary &amp; punctuation.  '}),row(0)];
  const h=setup(t,{payload:envelope(items)}),result=await h.load();
  assert.deepEqual(Array.from(result.items,project),items.map(project));
  assert.deepEqual(Array.from(h.w.FYNXMarketIntelligenceData.getCachedHeadlines().items,project),items.map(project));
  const request=new URL(h.requests[0]);
  assert.equal(request.searchParams.get('section'),'today');assert.equal(request.searchParams.get('limit'),'50');
  assert.equal(result.schemaVersion,2);
});

test('one invalid canonical record or duplicate ID rejects the whole response instead of shifting the list',async t=>{
  const invalid=[{url:['https://publisher.example.com/array-url']},{title:''},{title:'x'.repeat(2001)},{source:'x'.repeat(181)},{category:'x'.repeat(101)},{summary:undefined},{summary:'x'.repeat(2501)},{imageUrl:undefined},{imageUrl:{}},{imageUrl:'http://images.example.com/a.jpg'},{imageUrl:'https://host.internal/a.jpg'},{imageWidth:undefined},{imageWidth:0},{imageHeight:20001},{imageCheckedAt:'bad-date'},{publishedAt:new Date(NOW-7*86400000).toISOString()}];
  for(const override of invalid){
    const h=setup(t,{payload:envelope([row(0),row(1,override)])});
    const result=await h.load();assert.equal(result.status,'unavailable',JSON.stringify(override));assert.equal(result.items.length,0);
  }
  const duplicate=setup(t,{payload:envelope([row(0),row(0)])});assert.equal((await duplicate.load()).status,'unavailable');
});

test('invalid refresh retains the complete dated cache and a valid empty snapshot clears prior stories',async t=>{
  const h=setup(t,{payload:envelope([row(0),row(1)])});await h.load();
  h.setPayload(envelope([row(2),row(3,{summary:null})]));
  const saved=await h.load();assert.equal(saved.status,'cached');assert.deepEqual(Array.from(saved.items,item=>item.id),[row(0).id,row(1).id]);
  h.setPayload(envelope([]));const empty=await h.load();assert.equal(empty.status,'fresh');assert.equal(empty.items.length,0);
});

test('canonical images use the exact shared URL for every card, even repeated photos, and null never starts preview lookup',t=>{
  const h=setup(t);h.run('assets/js/newsroom-media.js');
  const api=h.w.FYNXNewsroomMedia;
  const first=api.cardImage(row(1)),second=api.cardImage(row(2)),thumb=api.thumb(row(4));
  const absent=api.createFigure('markets',{story:row(0,{image:{url:'https://other.example/old.jpg'}})});
  h.doc.body.append(first,second,thumb,absent);h.loaded();
  assert.deepEqual(h.images.map(img=>img.getAttribute('src')),[photo,photo,photo]);
  assert.equal(h.doc.querySelectorAll('img').length,3);assert.equal(absent.querySelector('img'),null);
  assert.equal(h.requests.length,0);assert.equal(absent.querySelector('.fx-cardimg-wait'),null);
  const lead=api.canonicalFigure(row(1));h.doc.body.append(lead);h.loaded();
  assert(lead.querySelector('.fx-cardimg-figure[data-story-image="publisher"]'));
  assert.equal(h.w.getComputedStyle(lead.querySelector('img')).position,'static');
});

test('failed canonical image leaves its source placeholder and never substitutes another image',t=>{
  const h=setup(t);h.run('assets/js/newsroom-media.js');
  const card=h.w.FYNXNewsroomMedia.cardImage(row(1));h.doc.body.append(card);
  h.images[0].dispatchEvent(new h.w.Event('error'));
  assert.equal(card.querySelector('img'),null);assert.match(card.textContent,/Publisher/);assert.equal(card.classList.contains('fx-cardimg-wait'),false);assert.equal(h.requests.length,0);
});

test('actual landing primary Latest grid renders the first twenty canonical IDs and keeps a separate first-story workspace preview',async t=>{
  const items=Array.from({length:24},(_,i)=>row(i));
  const html=read('index.html');
  const h=setup(t,{html,url:'https://www.fynxfinanceworld.com/',payload:envelope(items)});
  let fallbackCalls=0;h.w.FynxTerminalData={instruments:[],loadBriefing:async()=>{fallbackCalls++;return envelope([row(99)]);},loadQuotes:async()=>({quotes:{}})};
  h.run('assets/js/newsroom-media.js');h.run('assets/js/terminal-landing-live.js');await tick();await tick();h.loaded();
  const rendered=[...h.doc.querySelectorAll('#landingHeadlineGrid .fw-headline')];
  assert.deepEqual(rendered.map(node=>node.dataset.articleId),items.slice(0,20).map(item=>item.id));
  assert.equal(h.doc.querySelectorAll('.fw-live-story').length,1);assert.equal(h.doc.querySelector('.fw-live-story').dataset.articleId,items[0].id);assert.equal(h.doc.querySelectorAll('.fw-headline').length,20);assert.equal(fallbackCalls,0);
  assert.deepEqual(h.images.map(img=>img.getAttribute('src')),items.slice(0,20).filter(item=>item.imageUrl).map(item=>item.imageUrl));
});

test('both News entry routes render first twenty IDs unchanged and keep search and pagination usable',async t=>{
  const items=Array.from({length:24},(_,i)=>row(i));
  for(const route of ['news.html','news/news.html']){
    const h=setup(t,{html:read(route),url:'https://www.fynxfinanceworld.com/'+route,payload:envelope(items)});
    h.run('assets/js/newsroom-media.js');h.run('assets/js/news-intelligence.js');await tick();await tick();h.loaded();
    const ids=()=>[...h.doc.querySelectorAll('.fn-story')].map(node=>node.dataset.articleId);
    assert.deepEqual(ids(),items.slice(0,20).map(item=>item.id),route);
    h.doc.querySelector('[data-news-more]').click();assert.deepEqual(ids(),items.map(item=>item.id));
    const search=h.doc.querySelector('[data-news-search]');search.value='Canonical report 23';search.dispatchEvent(new h.w.Event('input',{bubbles:true}));assert.deepEqual(ids(),[items[23].id]);
    assert(h.requests.every(value=>new URL(value).pathname==='/webMarketFeed'));
  }
});

test('topic lead preserves canonical order and explicit null defeats a legacy licensed image',async t=>{
  const h=setup(t,{html:read('news/markets.html'),payload:envelope([row(0),row(1)],{category:'stocks'})});
  h.run('assets/js/newsroom-media.js');h.run('assets/js/newsroom-page.js');await tick();await tick();
  const lead=h.doc.querySelector('.newsroom-story-lead');assert.equal(lead.dataset.articleId,row(0).id);assert.equal(lead.querySelector('img'),null);
  assert.equal(h.doc.querySelector('.newsroom-story-secondary').dataset.articleId,row(1).id);
});

test('release generator preserves scoped shared-news versions without rewriting unrelated files',()=>{
  const release=require('./build-release-assets.cjs');
  for(const asset of release.SHARED_NEWS_ASSETS){
    assert.equal(release.ASSET_VERSIONS[asset],release.SHARED_NEWS_VERSION);
    const input='<script src="/'+asset+'?v=old"></script><script src="/unrelated.js?v=keep"></script>';
    const output=release.rewriteReferences(input,'news.html',new Set(release.SHARED_NEWS_ASSETS));
    assert(output.includes(asset+'?v='+release.SHARED_NEWS_VERSION));assert(output.includes('/unrelated.js?v=keep'));
  }
});


test('canonical headline requests allow cold image enrichment while explicit short test timeouts remain injectable',async t=>{
  const h=setup(t),timeouts=[],original=h.w.setTimeout.bind(h.w);
  h.w.setTimeout=(fn,ms,...args)=>{timeouts.push(ms);return original(fn,ms,...args);};
  await h.w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true,timeoutMs:6500});
  await h.w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true,timeoutMs:100});
  await h.w.FYNXMarketIntelligenceData.loadOfficialReleases({force:true,timeoutMs:6500});
  assert.deepEqual(timeouts,[55000,100,6500]);
});

test('alternate Home preserves the canonical first twenty, repeated headlines, and exact fields without official-feed mixing',async t=>{
  const {createTerminalData,normalizeBriefing}=require('../assets/js/terminal-market-data.js');
  const items=Array.from({length:24},(_,i)=>row(i,i===1?{title:row(0).title}:{}));
  const h=setup(t,{html:read('home.html'),url:'https://www.fynxfinanceworld.com/home.html',payload:envelope(items)});
  const shared=await h.load();
  const briefing=normalizeBriefing(shared,{status:'fresh',fetchedAt:new Date(NOW).toISOString(),items:[row(99)]},NOW);
  assert.equal(briefing.schemaVersion,2);assert.equal(briefing.releaseCount,0);
  assert.deepEqual(Array.from(briefing.items,project),items.map(project));
  const data=createTerminalData({location:h.w.location,FYNXMarketIntelligenceData:h.w.FYNXMarketIntelligenceData},{now:()=>NOW});
  h.w.FynxTerminalData={...data,instruments:[],loadQuotes:async()=>({quotes:{}}),loadHistory:async()=>({bars:[],message:'History unavailable in this fixture.'})};
  h.run('assets/js/newsroom-media.js');h.run('assets/js/terminal-home.js');await tick();await tick();h.loaded();
  const rendered=[...h.doc.querySelectorAll('#homeLeadStory[data-article-id],#homeSecondaryStories article,#homeLatestStories article')];
  assert.deepEqual(rendered.map(node=>node.dataset.articleId),items.slice(0,20).map(item=>item.id));
});


test('canonical official releases retain their thirty-day publication window independently of headlines',async t=>{
  const item=row(0,{sourceId:'fed',source:'Federal Reserve',url:'https://www.federalreserve.gov/newsevents/pressreleases/example.htm',publishedAt:new Date(NOW-10*86400000).toISOString()});
  item.id=createHash('sha256').update(item.url).digest('hex');
  const officialPayload=envelope([item],{kind:'official-releases',sources:[{id:'fed',name:'Federal Reserve',status:'fresh',fetchedAt:new Date(NOW).toISOString()}]});
  const h=setup(t,{officialPayload});
  const result=await h.w.FYNXMarketIntelligenceData.loadOfficialReleases({force:true});
  assert.equal(result.status,'fresh');assert.equal(result.items.length,1);assert.equal(result.items[0].publishedAt,item.publishedAt);
});
