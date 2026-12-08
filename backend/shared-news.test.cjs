'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Images=require('./news-images.cjs');
const originalEnrich=Images.enrich;
const api=require('./market-feed')._test;
const Reader=require('./news-reader.cjs');
const Store=require('./news-reader-store.cjs');

test('shared rows supply the same canonical identity, headline and UTC time in deterministic publication order',()=>{
  const date='2026-11-28T12:00:00-05:00';
  const rows=['z','a','b'].map((slug,i)=>({link:'https://publisher.example/'+slug,title:'Raw headline '+i,source:'Publisher',category:'all',pubDate:i===2?'2026-11-28T18:00:00Z':date,reader:{title:'Exact display headline '+i,source:'Exact source',summary:'A bounded excerpt.'}}));
  const output=api.canonicalRows(rows);
  assert.equal(output[0].title,'Exact display headline 2');
  assert.deepEqual(output.slice(1).map(x=>x.id),output.slice(1).map(x=>x.id).sort());
  for(const row of output){
    assert.equal(row.id,Reader.articleId(row.url));
    assert.equal(row.source,'Exact source');
    assert.match(row.publishedAt,/Z$/);
    for(const key of ['imageUrl','imageWidth','imageHeight'])assert.equal(row[key],null);
    assert.equal(row.summary,'A bounded excerpt.');
  }
});

test('RSS publisher preview is retained independently of the licensed reader artwork',()=>{
  const now=Date.parse('2026-11-28T18:00:00Z');
  const xml='<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><item><title>Exact story</title><link>https://publisher.example/story</link><pubDate>2026-11-28T17:00:00Z</pubDate><media:content url="http://images.publisher.example/story.jpg" type="image/jpeg" width="1200" height="800"/></item></channel></rss>';
  const row=api.parseFeed(xml,now)[0];
  assert.equal(row.image,undefined,'A feed preview must not invent a reuse license');
  assert.deepEqual(row.feedPreview,{url:'http://images.publisher.example/story.jpg',width:1200,height:800,origin:'feed'});
});

test('canonical URL and ID use the same tracking-free source for Google and publisher links',()=>{
  for(const link of ['https://news.google.com/rss/articles/abc?oc=5','https://publisher.example/story?utm_source=news&article=1']){
    const row=api.canonicalRows([{link,articleId:Reader.articleId(link),title:'Exact story',source:'Publisher',pubDate:new Date().toISOString()}])[0];
    assert.equal(row.url,Reader.safeURL(link));assert.equal(row.link,row.url);
    assert.equal(row.id,require('node:crypto').createHash('sha256').update(row.url).digest('hex'));
  }
});

test('API regression: an accessible source og:image must produce a non-null imageUrl',async()=>{
  const source='https://publisher.example/exact-story',photo='https://images.publisher.example/exact-story.png';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZz8AAAAASUVORK5CYII=','base64');
  const service=Images.createService({storage:null,request:async url=>{
    if(url===source)return {status:200,url,headers:{'content-type':'text/html'},body:Buffer.from('<head><meta property="og:image" content="'+photo+'"></head>')};
    assert.equal(url,photo);return {status:200,url,headers:{'content-type':'image/png'},body:png};
  }});
  const oldPersist=Store.persistRows;
  try{
    Store.persistRows=async()=>{};Images.enrich=service.enrich;
    const now=Date.now();
    const data=await api.envelope('headlines','us','all',{items:[{title:'Exact story',source:'Publisher',link:source,pubDate:new Date(now-60000).toISOString()}],fetchedAt:new Date(now).toISOString(),stale:false,sources:[]},now);
    assert.equal(data.schemaVersion,2);assert.equal(data.items.length,1);
    assert(data.items[0].imageUrl,'Regression: source has og:image but API dropped the photo');
    assert.equal(data.items[0].reader.schemaVersion,2,'Seeded reader caches must use the same canonical contract');
    assert.equal(data.items[0].reader.imageUrl,data.items[0].imageUrl,'Deep links must retain the card photo from the seeded reader');
    assert.equal(data.items[0].imageOrigin,'og');assert.equal(data.items[0].imageWidth,1);assert.equal(data.items[0].imageHeight,1);
    assert.equal(new URL(data.items[0].imageUrl).searchParams.get('id'),Reader.articleId(source));
  }finally{Images.enrich=originalEnrich;Store.persistRows=oldPersist;}
});

test('public endpoint rejects invalid section/limit and never exposes the original feed preview candidate',async()=>{
  const response=()=>({code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(n){this.code=n;return this;},json(body){this.body=body;return this;},send(body){this.body=body;return this;}});
  for(const query of [{section:'wrong'},{limit:'0'},{limit:'51'},{limit:['20']},{limit:'1.5'}]){
    const res=response();await api.handler({method:'GET',query},res);assert.equal(res.code,400);
  }
  const oldPersist=Store.persistRows;
  try{
    Store.persistRows=async()=>{};
    Images.enrich=async rows=>rows.map(x=>({...x,imageUrl:'https://images.publisher.example/'+x.id+'.jpg',imageWidth:1200,imageHeight:800}));
    const now=Date.now(), rows=Array.from({length:25},(_,i)=>({title:'Story '+i,link:'https://publisher.example/'+i,source:'Publisher',pubDate:new Date(now-i*60000).toISOString(),feedPreview:{url:'http://origin.example/'+i+'.jpg'}}));
    api.cache.set('headlines:us:all',{items:rows,fetchedAt:new Date(now).toISOString(),stale:false,sources:[]});
    const res=response();await api.handler({method:'GET',query:{section:'today',limit:'20'}},res);
    assert.equal(res.code,200);assert.equal(res.body.schemaVersion,2);assert.equal(res.body.items.length,20);
    assert.equal(res.body.items[0].title,'Story 0');
    for(const row of res.body.items){assert.equal(Object.hasOwn(row,'feedPreview'),false);assert(row.imageUrl);for(const key of ['id','title','source','category','url','publishedAt','imageUrl','imageWidth','imageHeight','summary'])assert(Object.hasOwn(row,key));}
  }finally{Images.enrich=originalEnrich;Store.persistRows=oldPersist;api.cache.clear();}
});
