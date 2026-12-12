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
function setup(t,{html='<!doctype html><body></body>',url='https://www.fynxfinanceworld.com/news.html',payload=envelope([row(0)]),officialPayload,previewResponse,proxyFails=false}={}){
  const dom=new JSDOM(html,{url,runScripts:'outside-only',virtualConsole:new VirtualConsole()});
  t.after(()=>{dom.window.dispatchEvent(new dom.window.Event('pagehide'));dom.window.close();});
  const w=dom.window,requests=[],images=[];let current=payload;
  w.Date.now=()=>NOW;w.setInterval=()=>0;
  w.FynxEdition={get:()=> 'us',editions:[{id:'us',label:'US'}]};
  w.fetch=async url=>{
    requests.push(String(url));
    const u=new URL(url,w.location.href);
    const proxy=u.origin==='https://fynxfinanceworld.vercel.app'&&u.pathname==='/fn/feed.js';
    assert(proxy||(u.origin==='https://us-central1-fynx-c7a28.cloudfunctions.net'&&u.pathname==='/webMarketFeed'),'Canonical consumers must use the shared feed or its proxy, never an independent preview service');
    if(proxy){assert.equal(u.searchParams.get('kind'),'news');if(proxyFails)throw new Error('Fixture proxy unavailable');}
    const releases=proxy?u.searchParams.get('releases')==='1':u.searchParams.get('kind')==='releases';
    const value=u.searchParams.get('kind')==='preview'?(typeof previewResponse==='function'?await previewResponse(u):previewResponse||null):releases?officialPayload||{edition:'us',category:'all',kind:'official-releases',items:[],sources:[],fetchedAt:null,stale:true}:current;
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
const story=h=>h.images.filter(img=>!img.dataset.contextPhoto);
const fields=['id','title','source','category','url','publishedAt','imageUrl','imageWidth','imageHeight','summary'];
const project=item=>Object.fromEntries(fields.map(key=>[key,item[key]]));

test('canonical normalization and cache retain every exact field and server order despite contradictory legacy ranks',async t=>{
  const items=[row(1,{title:'  Report &amp; outlook — unchanged  ',source:' Publisher ',summary:'  Exact canonical summary &amp; punctuation.  '}),row(0)];
  const h=setup(t,{payload:envelope(items)}),result=await h.load();
  assert.deepEqual(Array.from(result.items,project),items.map(project));
  assert.deepEqual(Array.from(h.w.FYNXMarketIntelligenceData.getCachedHeadlines().items,project),items.map(project));
  const request=new URL(h.requests[0]);
  assert.equal(request.origin,'https://fynxfinanceworld.vercel.app');assert.equal(request.pathname,'/fn/feed.js');
  assert.equal(request.searchParams.get('kind'),'news');assert.equal(request.searchParams.get('edition'),'us');assert.equal(request.searchParams.get('category'),'all');
  assert.equal(h.requests.length,1,'A valid canonical proxy response needs no second source request');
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

test('canonical images use the exact shared URL for every card, even repeated photos, and null shows a credited context photo without preview lookup',t=>{
  const h=setup(t);h.run('assets/js/newsroom-media.js');
  const api=h.w.FYNXNewsroomMedia;
  const first=api.cardImage(row(1)),second=api.cardImage(row(2)),thumb=api.thumb(row(4));
  const absent=api.createFigure('markets',{story:row(0,{image:{url:'https://other.example/old.jpg'}})});
  const absentThumb=api.thumb(row(0));
  h.doc.body.append(first,second,thumb,absent,absentThumb);h.loaded();
  assert.deepEqual(story(h).map(img=>img.getAttribute('src')),[photo,photo,photo]);
  assert.equal(h.doc.querySelectorAll('img:not([data-context-photo])').length,3);assert.equal(absent.querySelector('img:not([data-context-photo])'),null);
  assert(absent.querySelector('img[data-context-photo]'),'A story without a photo still shows a credited context photo');assert.match(absent.querySelector('.fx-context-credit').textContent,/Context photo/);
  assert.equal(h.requests.length,0);assert.equal(absent.querySelector('.fx-cardimg-wait'),null);
  assert(absentThumb.querySelector('img[data-context-photo]'));assert.equal(absentThumb.classList.contains('fx-thumb-wait'),false);
  const lead=api.canonicalFigure(row(1));h.doc.body.append(lead);h.loaded();
  assert(lead.querySelector('.fx-cardimg-figure[data-story-image="publisher"]'));
  assert.equal(h.w.getComputedStyle(lead.querySelector('img')).position,'absolute');
});

test('legacy context fallback retains credit, loads without hover and removes its tile only after a real load',t=>{
  const h=setup(t);h.w.fetch=undefined;h.run('assets/js/newsroom-media.js');
  const {imageUrl,imageWidth,imageHeight,...legacy}=row(0);
  const card=h.w.FYNXNewsroomMedia.cardImage(legacy),thumb=h.w.FYNXNewsroomMedia.thumb(legacy);
  h.doc.body.append(card,thumb);
  const img=card.querySelector('img');assert(img);assert.equal(img.loading,'eager');
  assert.equal(card.dataset.storyImage,'context');assert(card.querySelector('.fx-cardimg-tile'));
  assert.match(card.querySelector('.fx-context-credit').textContent,/Context photo .*CC BY/);
  assert(thumb.querySelector('img'),'Legacy thumbnail keeps its licensed fallback');
  img.dispatchEvent(new h.w.Event('load'));
  assert.equal(card.querySelector('.fx-cardimg-tile'),null);assert.equal(card.dataset.photoLoaded,'1');
  const failed=h.w.FYNXNewsroomMedia.cardImage(legacy);h.doc.body.append(failed);
  failed.querySelector('img').dispatchEvent(new h.w.Event('error'));
  assert.equal(failed.querySelector('img'),null);assert(failed.querySelector('.fx-cardimg-tile'));
  assert.equal(failed.querySelector('.fx-context-credit'),null);assert.equal(failed.dataset.storyImage,undefined);
});

test('failed canonical image requests only the shared selection and retains placeholder on failure',async t=>{
  const h=setup(t);h.run('assets/js/newsroom-media.js');
  const card=h.w.FYNXNewsroomMedia.cardImage(row(1));h.doc.body.append(card);
  h.images[0].dispatchEvent(new h.w.Event('error'));await tick();await tick();
  assert.equal(card.querySelector('img:not([data-context-photo])'),null);assert(card.querySelector('img[data-context-photo]'));assert.equal(card.classList.contains('fx-cardimg-wait'),false);assert.equal(h.requests.length,1);const request=new URL(h.requests[0]);assert.equal(request.searchParams.get('kind'),'preview');assert.equal(request.searchParams.get('imageFailed'),photo);
});

test('actual landing primary Latest grid renders the first nine canonical IDs and keeps a separate first-story workspace preview',async t=>{
  const items=Array.from({length:24},(_,i)=>row(i));
  const html=read('index.html');
  const h=setup(t,{html,url:'https://www.fynxfinanceworld.com/',payload:envelope(items)});
  let fallbackCalls=0;h.w.FynxTerminalData={instruments:[],loadBriefing:async()=>{fallbackCalls++;return envelope([row(99)]);},loadQuotes:async()=>({quotes:{}})};
  h.run('assets/js/newsroom-media.js');h.run('assets/js/terminal-landing-live.js');await tick();await tick();h.loaded();
  const rendered=[...h.doc.querySelectorAll('#landingHeadlineGrid .fw-headline')];
  assert.deepEqual(rendered.map(node=>node.dataset.articleId),items.slice(0,9).map(item=>item.id));
  assert.equal(h.doc.querySelectorAll('.fw-live-story').length,1);assert.equal(h.doc.querySelector('.fw-live-story').dataset.articleId,items[0].id);assert.equal(h.doc.querySelectorAll('.fw-headline').length,9);assert.equal(fallbackCalls,0);
  assert.deepEqual(story(h).map(img=>img.getAttribute('src')),items.slice(0,9).filter(item=>item.imageUrl).map(item=>item.imageUrl));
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
    assert(h.requests.every(value=>{const u=new URL(value);return u.pathname==='/fn/feed.js'||u.pathname==='/webMarketFeed';}));
  }
});

test('topic lead preserves canonical order and explicit null defeats a legacy licensed image',async t=>{
  const h=setup(t,{html:read('news/markets.html'),payload:envelope([row(0),row(1)],{category:'stocks'})});
  h.run('assets/js/newsroom-media.js');h.run('assets/js/newsroom-page.js');await tick();await tick();
  const lead=h.doc.querySelector('.newsroom-story-lead');assert.equal(lead.dataset.articleId,row(0).id);assert.equal(lead.querySelector('img:not([data-context-photo])'),null);
  assert.equal(h.doc.querySelector('.newsroom-story-secondary').dataset.articleId,row(1).id);
});

test('release generator preserves scoped shared-news versions without rewriting unrelated files',()=>{
  const release=require('./build-release-assets.cjs');
  for(const asset of release.SHARED_NEWS_ASSETS){
    const version=release.SCOPED_ASSET_VERSIONS[asset]||release.SHARED_NEWS_VERSION;
    assert.equal(release.ASSET_VERSIONS[asset],version);
    const input='<script src="/'+asset+'?v=old"></script><script src="/unrelated.js?v=keep"></script>';
    const output=release.rewriteReferences(input,'news.html',new Set(release.SHARED_NEWS_ASSETS));
    assert(output.includes(asset+'?v='+version));assert(output.includes('/unrelated.js?v=keep'));
  }
});


test('canonical headline fallback allows cold image enrichment while explicit short test timeouts remain injectable',async t=>{
  const h=setup(t,{proxyFails:true}),timeouts=[],original=h.w.setTimeout.bind(h.w);
  h.w.setTimeout=(fn,ms,...args)=>{timeouts.push(ms);return original(fn,ms,...args);};
  await h.w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true,timeoutMs:6500});
  await h.w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true,timeoutMs:100});
  await h.w.FYNXMarketIntelligenceData.loadOfficialReleases({force:true,timeoutMs:6500});
  assert.deepEqual(timeouts,[9000,55000,100,100,6500,6500]);
  const cloud=new URL(h.requests[1]);assert.equal(cloud.pathname,'/webMarketFeed');
  assert.equal(cloud.searchParams.get('section'),'today');assert.equal(cloud.searchParams.get('limit'),'50');
});

test('healthy shared-feed proxy uses bounded budgets without starting redundant source fetches',async t=>{
  const h=setup(t),timeouts=[],original=h.w.setTimeout.bind(h.w);
  h.w.setTimeout=(fn,ms,...args)=>{timeouts.push(ms);return original(fn,ms,...args);};
  await h.w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true,timeoutMs:6500});
  await h.w.FYNXMarketIntelligenceData.loadHeadlines('all',{force:true,timeoutMs:100});
  await h.w.FYNXMarketIntelligenceData.loadOfficialReleases({force:true,timeoutMs:6500});
  assert.deepEqual(timeouts,[9000,100,6500]);
  assert.equal(h.requests.length,3);assert(h.requests.every(url=>new URL(url).pathname==='/fn/feed.js'));
  assert.equal(new URL(h.requests[2]).searchParams.get('releases'),'1');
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

const backendIllustration=JSON.parse(read('backend/fixtures/news-illustrative-contract.json')).items[0];
const illustrative=Object.fromEntries(['imageUrl','imageKind','imageProvider','imageCredit','imagePhotographerURL','imageProviderURL'].map(key=>[key,backendIllustration[key]]));
test('illustrative metadata survives feed cache and supplies visible photographer/provider links',async t=>{
 const story=row(1,illustrative),h=setup(t,{payload:envelope([story])});const data=await h.load();
 for(const key of Object.keys(illustrative))assert.equal(data.items[0][key],illustrative[key]);
 h.run('assets/js/newsroom-media.js');const figure=h.w.FYNXNewsroomMedia.canonicalFigure(data.items[0]);h.doc.body.append(figure);h.loaded();
 const caption=figure.querySelector('.newsroom-illustrative-credit');assert.match(caption.textContent,/Illustrative photography/);assert.equal(caption.querySelectorAll('a').length,2);assert.equal(caption.querySelector('a').href,illustrative.imagePhotographerURL);assert.equal(figure.querySelector('img').src,illustrative.imageUrl);
});
test('illustrative metadata with foreign attribution or missing credit is rejected',async t=>{
 for(const bad of [{imagePhotographerURL:'https://attacker.example/@example'},{imageCredit:''},{imageUrl:'https://images.unsplash.com/photo-no-reference'}]){
  const h=setup(t,{payload:envelope([row(1,{...illustrative,...bad})])});const value=await h.load();assert.equal(value.items.length,0);assert.equal(value.status,'unavailable');
 }
});
test('landing illustrative credits sit outside article links and remain keyboard accessible',async t=>{
 const h=setup(t,{html:read('index.html'),url:'https://www.fynxfinanceworld.com/',payload:envelope([row(1,illustrative)])});h.w.FynxTerminalData={instruments:[],loadQuotes:async()=>({quotes:{}})};h.run('assets/js/newsroom-media.js');h.run('assets/js/terminal-landing-live.js');await tick();await tick();h.loaded();
 const caption=h.doc.querySelector('#landingHeadlineGrid .newsroom-illustrative-credit');assert(caption);assert.equal(caption.closest('a'),null);assert.equal(caption.querySelector('a').tabIndex,0);assert.equal(caption.closest('[aria-hidden="true"]'),null);
});


test('pending canonical cards coalesce exact shared preview and preserve returned identity metadata',async t=>{
 const pending=row(0,{imageError:'resolution_pending'}),selected={...pending,imageUrl:photo,imageWidth:1920,imageHeight:1080,imageCheckedAt:new Date(NOW).toISOString(),imageStatus:'available',imageError:null,imageKind:'publisher'};
 const h=setup(t,{payload:envelope([pending]),previewResponse:selected});const loaded=await h.load();assert.equal(loaded.items[0].imageError,'resolution_pending');h.requests.length=0;h.run('assets/js/newsroom-media.js');
 const first=h.w.FYNXNewsroomMedia.cardImage({...pending}),second=h.w.FYNXNewsroomMedia.thumb({...pending});h.doc.body.append(first,second);await tick();await tick();h.loaded();
 assert.equal(h.requests.length,1);const request=new URL(h.requests[0]);assert.equal(request.searchParams.get('id'),pending.id);assert.equal(request.searchParams.get('url'),pending.url);assert.equal(request.searchParams.has('imageFailed'),false);assert.equal(h.doc.querySelectorAll('img').length,2);
});
test('shared preview rejects identity changes and bounds page requests to thirty per five minutes',async t=>{
 const h=setup(t,{previewResponse:u=>({...row(1),id:u.searchParams.get('id'),url:'https://unrelated.example/story',imageCheckedAt:new Date(NOW).toISOString()})});h.run('assets/js/newsroom-media.js');
 for(let i=0;i<35;i++)h.doc.body.append(h.w.FYNXNewsroomMedia.cardImage(row(i,{imageUrl:null,imageWidth:null,imageHeight:null,imageError:'resolution_pending'})));
 for(let i=0;i<20;i++)await tick();h.loaded();assert.equal(h.requests.length,30);assert.equal(story(h).length,0);assert.equal(h.doc.querySelectorAll('.fx-cardimg-wait').length,0);
});
test('repaired illustrative card updates visible attribution without changing the article title',async t=>{
 const fixture=JSON.parse(read('backend/fixtures/news-illustrative-contract.json')).items[0];const pending={...fixture,imageUrl:null,imageWidth:null,imageHeight:null,imageKind:null,imageProvider:null,imageCredit:null,imageError:'resolution_pending'};
 const h=setup(t,{previewResponse:{...fixture,imageCheckedAt:new Date(NOW).toISOString()}});h.run('assets/js/newsroom-media.js');const figure=h.w.FYNXNewsroomMedia.canonicalFigure(pending);h.doc.body.append(figure);await tick();await tick();h.loaded();
 assert.equal(figure.querySelectorAll('img').length,1);assert.match(figure.textContent,/Illustrative photography/);assert.equal(figure.querySelector('.newsroom-illustrative-credit').hidden,false);assert.equal(figure.querySelectorAll('.newsroom-illustrative-credit a').length,2);assert.equal(pending.title,fixture.title);
});
