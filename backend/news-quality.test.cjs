'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Images=require('./news-images.cjs'),Store=require('./news-feed-store.cjs'),ReaderStore=require('./news-reader-store.cjs'),Reader=require('./news-reader.cjs');
const api=require('./market-feed')._test,SymbolNews=require('./symbol-news')._test;
const now=Date.now(),HOUR=3600000;
const item=(name,age=2,extra={})=>({title:name,link:'https://publisher.example/'+name.replace(/\W/g,'-'),source:'Publisher',pubDate:new Date(now-age*HOUR).toISOString(),...extra});
const xml=items=>'<rss><channel>'+items.map(x=>'<item><title>'+x.title+'</title><link>'+x.link+'</link><pubDate>'+x.pubDate+'</pubDate></item>').join('')+'</channel></rss>';
async function isolated(job){const old={fetch:global.fetch,enrich:Images.enrich,cached:Images.cached,read:Store.read,write:Store.write,persist:ReaderStore.persistRows};api.cache.clear();SymbolNews.cache.clear();Images.enrich=async rows=>rows;Images.cached=async rows=>rows;Store.read=async()=>null;Store.write=async()=>{};ReaderStore.persistRows=async()=>{};try{return await job();}finally{global.fetch=old.fetch;Images.enrich=old.enrich;Images.cached=old.cached;Store.read=old.read;Store.write=old.write;ReaderStore.persistRows=old.persist;api.cache.clear();SymbolNews.cache.clear();}}

test('history windows retain exact dates and exclude older than selected window',()=>{
 const rows=[item('recent',2),item('yesterday',30),item('two days',60),item('this week',150),item('expired',169)];
 for(const [hours,count] of [[24,1],[48,2],[72,3],[168,4]])assert.equal(api.parseFeed(xml(rows),now,{windowHours:hours}).length,count);
 for(const value of ['0','025','024','169','7d',[],{},null])assert.throws(()=>api.historyWindow(value));
});
test('history index requests seven days and retains more than thirty stories',()=>isolated(async()=>{
 const rows=Array.from({length:90},(_,i)=>item('Market news unique '+i,i+1));const requests=[];
 global.fetch=async url=>{requests.push(url);return {ok:true,text:async()=>xml(rows)};};
 const data=await api.load('all','us',168);assert.equal(data.retentionHours,168);assert.equal(data.items.length,90);assert(requests.some(url=>url.includes('when%3A7d')));
 assert.equal(data.items.at(-1).publishedAt,rows.at(-1).pubDate);
 assert(data.items.every(x=>x.sourceFetchedAt&&x.sourceCached===false));
}));
test('narrower historical windows reuse the same seven-day request without refetch',()=>isolated(async()=>{
 let calls=0;global.fetch=async()=>{calls++;return {ok:true,text:async()=>xml([item('Stock update',30),item('Older market',60)])};};
 assert.equal((await api.load('all','us',168)).items.length,2);const before=calls;
 assert.equal((await api.load('all','us',48)).items.length,1);assert.equal(calls,before);
}));
test('cold instance uses a persisted snapshot when every provider fails',()=>isolated(async()=>{
 const fetchedAt=new Date(now-10*60000).toISOString();Store.read=async()=>({items:[item('Saved market',40,{sourceId:'cnbc',sourceFetchedAt:fetchedAt})],fetchedAt,sources:[{id:'cnbc',fetchedAt,status:'fresh'}],windowHours:168});
 global.fetch=async()=>{throw Error('offline');};const data=await api.load('all','us',168);
 assert.equal(data.items.length,1);assert.equal(data.stale,true);assert.equal(data.fetchedAt,fetchedAt);assert.equal(data.items[0].sourceCached,true);
}));
test('partial provider outage retains only real scoped history and original timestamps',()=>isolated(async()=>{
 const fetchedAt=new Date(now-10*60000).toISOString();api.cache.set('headlines:us:all:168',{items:[item('Prior markets',30,{sourceId:'google',sourceFetchedAt:fetchedAt})],fetchedAt,sources:[{id:'google',fetchedAt,status:'fresh'}]});
 global.fetch=async url=>{if(url.includes('news.google'))throw Error('offline');return {ok:true,text:async()=>xml([item('New markets')])};};
 const data=await api.load('all','us',168);assert.equal(data.items.length,2);assert.equal(data.stale,true);assert.equal(data.sources.find(x=>x.id==='google').status,'cached');assert.equal(data.items.find(x=>x.title==='Prior markets').sourceFetchedAt,fetchedAt);
}));
test('valid empty refresh does not erase still-retained history',()=>isolated(async()=>{
 api.cache.set('headlines:us:all:168',{items:[item('Prior markets',30)],fetchedAt:new Date(now-600000).toISOString(),sources:[]});
 global.fetch=async()=>({ok:true,text:async()=>'<rss><channel/></rss>'});
 const data=await api.load('all','us',168);assert.equal(data.items.length,1);assert.equal(data.items[0].sourceCached,true);
}));
test('optional reader-store and snapshot write outages do not hide public news',()=>isolated(async()=>{
 ReaderStore.persistRows=async()=>{throw Error('storage offline');};Store.write=async()=>{throw Error('storage offline');};global.fetch=async()=>({ok:true,text:async()=>xml([item('Current market')])});
 const data=await api.load();assert.equal(data.items.length,1);assert.equal(data.readerStorageStatus,'unavailable');assert.equal(data.feedStorageStatus,'unavailable');
}));
test('explicit editorial types never turn an opinion or political story into a Leader',()=>{
 assert.equal(api.editorialType({link:'https://www.economist.com/leaders/2026/12/02/story'}),'editorial');
 assert.equal(api.editorialType({link:'https://www.economist.com/by-invitation/story'}),'guest-essay');
 assert.equal(api.editorialType({category:'Opinion',link:'https://publisher.example/politics/story'}),'opinion');
 assert.equal(api.editorialType({title:'Government election debate',category:'Politics'}),undefined);
 assert.equal(api.editorialType({link:'https://economist.com.attacker.example/leaders/story'}),undefined);
});
test('snapshot validates age, source identity and bounded evidence without storing raw RSS bodies',()=>{
 const rows=[item('Recent',2,{description:'A real complete sentence. '.repeat(100)}),item('Expired',170),{...item('Unsafe'),link:'http://localhost/private'}];
 const saved=Store._test.normalize('headlines:us:all:168',{items:rows,sources:[],fetchedAt:new Date(now).toISOString(),windowHours:168},now);
 assert.equal(saved.items.length,1);assert(saved.items[0].description.split(/\s+/).length<=78);assert(!JSON.stringify(saved).includes('localhost'));assert.equal(Store._test.normalize('invalid',saved,now),null);
});
test('durable transaction retains history and cannot roll back a newer snapshot',async()=>{
 const docs=new Map();Store._test.setDatabase({collection:()=>({doc:id=>({id,get:async()=>({exists:docs.has(id),data:()=>docs.get(id)})})}),runTransaction:async job=>job({get:async ref=>({exists:docs.has(ref.id),data:()=>docs.get(ref.id)}),set:(ref,data)=>docs.set(ref.id,data)})});
 try{const key='headlines:us:all:168';await Store.write(key,{items:[item('New')],sources:[],fetchedAt:new Date(now).toISOString(),windowHours:168},now);await Store.write(key,{items:[item('Old',30)],sources:[],fetchedAt:new Date(now-600000).toISOString(),windowHours:168},now);const data=await Store.read(key,now);assert.equal(data.items.length,2);assert.equal(data.fetchedAt,new Date(now).toISOString());}finally{Store._test.setDatabase(undefined);}
});
test('bare cryptocurrencies and expanded company aliases match meaningful words',()=>{
 for(const [symbol,title] of [['BTC','Bitcoin climbs'],['ETH','Ethereum update'],['SOL','Solana funding'],['GOOGL','Alphabet earnings'],['AMD','Advanced Micro Devices earnings']])assert(SymbolNews.matchesQuery(title,SymbolNews.queryFor(symbol).query),symbol);
 assert(!SymbolNews.matchesQuery('Alsol exports','SOL'));assert(!SymbolNews.matchesQuery('Coincidence in science','COIN'));
});
test('symbol historical parse accepts genuine older coverage without changing date',()=>{const row=item('Bitcoin market',60);assert.equal(SymbolNews.parse(xml([row]),now).length,0);assert.equal(SymbolNews.parse(xml([row]),now,168)[0].pubDate,row.pubDate);});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZz8AAAAASUVORK5CYII=','base64');
const imageResponse=(url,body,type='text/html')=>({url,status:200,headers:{'content-type':type},body:Buffer.isBuffer(body)?body:Buffer.from(body)});
const imageRow=(name='picture')=>{const url='https://publisher.example/'+name;return {id:Reader.articleId(url),url,title:'Oil market'};};
test('working original image is never replaced by illustrative fallback',async()=>{
 let fallback=0;const row=imageRow(),picture='https://publisher.example/picture.png';const service=Images.createService({storage:null,request:async url=>url===row.url?imageResponse(url,'<meta property="og:image" content="'+picture+'">'):imageResponse(url,png,'image/png'),illustrations:{enabled:()=>true,resolve:async()=>{fallback++;return {};}}});
 const [out]=await service.enrich([row]);assert(out.imageUrl);assert.equal(out.imageKind,'publisher');assert.equal(fallback,0);
});
test('approved fallback uses direct CDN and rejects proxying Unsplash bytes',async()=>{
 const row=imageRow(),url='https://images.unsplash.com/photo-unit?ixid=unit';const service=Images.createService({storage:null,request:async target=>imageResponse(target,'<html></html>'),illustrations:{enabled:()=>true,resolve:async()=>({url,width:1600,height:900,photoID:'unit',kind:'illustrative',provider:'unsplash',credit:'Example',photographerURL:'https://unsplash.com/@example?utm_source=fynx&utm_medium=referral',providerURL:'https://unsplash.com/?utm_source=fynx&utm_medium=referral'})}});
 const [out]=await service.enrich([row]);assert.equal(out.imageUrl,url);assert.equal(out.imageKind,'illustrative');assert.equal(out.imageProvider,'unsplash');
 const res={code:200,set(){return this;},status(n){this.code=n;return this;},json(){return this;}};await service.imageHandler({method:'GET',query:{kind:'image',id:row.id,v:require('node:crypto').createHash('sha256').update(url).digest('hex')}},res);assert.equal(res.code,404);
});
test('shared image budget finishes queued history without caching a permanent miss',async()=>{
 let requests=0;const service=Images.createService({storage:null,metadataTimeoutMs:70,request:async()=>{requests++;return new Promise(()=>{});}});const rows=Array.from({length:24},(_,i)=>imageRow('pending'+i));const started=Date.now();const result=await service.enrich(rows,{maxRows:200,budgetMs:50});
 assert(Date.now()-started<500);assert(result.some(x=>x.imageError==='resolution_pending'));assert(requests<=8);
});

test('shared image deadline stops queued requests even before the wall clock advances',async t=>{
 const fixed=Date.now();t.mock.method(Date,'now',()=>fixed);
 let requests=0,ready=false;const picture='https://publisher.example/recovered.png';
 const service=Images.createService({storage:null,metadataTimeoutMs:70,illustrations:{enabled:()=>false},request:async url=>{requests++;if(!ready)return new Promise(()=>{});return url===picture?imageResponse(url,png,'image/png'):imageResponse(url,'<meta property="og:image" content="'+picture+'">');}});
 const rows=Array.from({length:24},(_,i)=>imageRow('clock-pending'+i));
 const result=await service.enrich(rows,{maxRows:200,budgetMs:50});
 assert.equal(requests,8);assert.equal(result.length,24);assert(result.every(x=>x.imageError==='resolution_pending'));
 ready=true;const [recovered]=await service.enrich([rows[0]],{budgetMs:50});
 assert(recovered.imageUrl);assert.equal(requests,10);
});

test('broken proxy image invalidates the selected version so the next resolution can recover',async()=>{
 const row=imageRow('breaking'),first='https://publisher.example/first.png',second='https://publisher.example/second.png';let broken=false;
 const service=Images.createService({storage:null,request:async url=>{if(url===row.url)return imageResponse(url,'<meta property="og:image" content="'+(broken?second:first)+'">');if(broken&&url===first)throw Object.assign(Error('gone'),{code:'http_error',httpStatus:404});return imageResponse(url,png,'image/png');}});
 const [before]=await service.enrich([row]);broken=true;const res={code:200,set(){return this;},status(n){this.code=n;return this;},json(){return this;}};await service.imageHandler({method:'GET',query:Object.fromEntries(new URL(before.imageUrl).searchParams)},res);assert.equal(res.code,502);
 const [after]=await service.enrich([row]);assert(after.imageUrl);assert.notEqual(after.imageUrl,before.imageUrl);
});

test('a warm feed returns completed metadata without repeating deferred image work',()=>isolated(async()=>{
 let calls=0;Images.enrich=async rows=>{calls++;return rows.map(row=>({...row,imageUrl:null,imageError:'resolution_pending'}));};global.fetch=async()=>({ok:true,text:async()=>xml([item('Current stocks')])});
 await api.load('all','us',168);await api.load('all','us',168);assert.equal(calls,1);
}));
test('image-only preview reuses exact canonical image without fetching a second selection',async()=>{
 const row=imageRow('known'),picture='https://publisher.example/known.png';let calls=0;const service=Images.createService({storage:null,request:async url=>{calls++;return url===row.url?imageResponse(url,'<meta property="og:image" content="'+picture+'">'):imageResponse(url,png,'image/png');}});
 const [original]=await service.enrich([row]);const before=calls;const preview=await service.preview(row);assert.equal(preview.imageUrl,original.imageUrl);assert.equal(preview.id,row.id);assert.equal(preview.url,row.url);assert.equal(calls,before);assert.equal(preview.title,undefined);assert.equal(preview.publishedAt,undefined);
});
test('older approved publisher source can renew only photo metadata, without expired excerpts',async()=>{
 const url='https://www.cnbc.com/2020/01/01/old-saved-report.html',picture='https://images.publisher.example/old.png';const service=Images.createService({storage:null,request:async target=>target===url?imageResponse(target,'<meta property="og:image" content="'+picture+'">'):imageResponse(target,png,'image/png')});
 const result=await service.preview({id:Reader.articleId(url),url});assert(result.imageUrl);assert.equal(result.summary,undefined);assert.equal(result.publishedAt,undefined);assert.equal(result.sourceUrl,undefined);assert(Date.parse(result.imageCheckedAt)>now-1000);
});
test('image-only preview rejects unknown publishers and mismatched IDs without outbound work',async()=>{
 let calls=0;const service=Images.createService({storage:null,request:async()=>{calls++;throw Error('must not fetch');}});const row=imageRow('not-approved');await assert.rejects(service.preview(row),error=>error.status===404);await assert.rejects(service.preview({...row,id:'0'.repeat(64)}),error=>error.status===400);assert.equal(calls,0);
});
test('a client-reported image failure cannot replace a working original',async()=>{
 const row=imageRow('valid'),picture='https://publisher.example/valid.png';let fallback=0;const service=Images.createService({storage:null,request:async target=>target===row.url?imageResponse(target,'<meta property="og:image" content="'+picture+'">'):imageResponse(target,png,'image/png'),illustrations:{enabled:()=>true,resolve:async()=>{fallback++;return {};}}});
 const [original]=await service.enrich([row]);const preview=await service.preview({...row,imageFailed:original.imageUrl});assert.equal(preview.imageUrl,original.imageUrl);assert.equal(fallback,0);
});

test('RSS generic image media type preserves actual publisher image candidate for byte validation',()=>{
 const body='<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><item><title>Stablecoin payments</title><link>https://www.coindesk.com/markets/story</link><pubDate>'+new Date(now).toUTCString()+'</pubDate><media:content url="https://cdn.sanity.io/images/publisher/photo.jpg?fm=jpg" type="image/*" medium="image"/></item></channel></rss>';
 const [row]=api.parseFeed(body,now);assert.equal(row.feedPreview.url,'https://cdn.sanity.io/images/publisher/photo.jpg?fm=jpg');assert.equal(row.image,undefined,'A feed preview still does not invent a reuse license');
});

test('arbitrary symbol searches and unknown feed scopes cannot allocate durable history',()=>{
 assert.equal(Store._test.validKey('headlines:invented:all'),false);assert.equal(Store._test.validKey('headlines:us:invented'),false);assert.equal(Store._test.validKey('symbol:us:'+'0'.repeat(64)+':168'),false);
 const symbol=SymbolNews.queryFor('BTC');assert.equal(symbol.persistable,true);assert.equal(SymbolNews.queryFor('A made up company').persistable,false);assert.equal(Store._test.validKey('symbol:us:'+require('node:crypto').createHash('sha256').update(symbol.query).digest('hex')+':168'),true);
});

test('HTTP preview route returns only exact-identity metadata and rejects unbounded selectors',async()=>{
 const previous=Images.preview;const url='https://www.cnbc.com/2020/old-saved-story.html',id=Reader.articleId(url),picture='https://images.publisher.example/saved.png';const service=Images.createService({storage:null,request:async target=>target===url?imageResponse(target,'<meta property="og:image" content="'+picture+'">'):imageResponse(target,png,'image/png')});Images.preview=service.preview;
 const response=()=>({code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(n){this.code=n;return this;},json(body){this.body=body;return this;}});
 try{const res=response();await api.handler({method:'GET',query:{kind:'preview',id,url}},res);assert.equal(res.code,200);assert.equal(res.body.id,id);assert.equal(res.body.url,url);assert(res.body.imageUrl);assert.equal(res.body.title,undefined);assert.equal(res.body.publishedAt,undefined);assert.equal(res.headers['Cache-Control'],'no-store');
 for(const query of [{kind:'preview',id:'0'.repeat(64),url},{kind:'preview',id,url:'http://localhost/private'},{kind:'headlines',windowHours:'168',limit:'201'},{kind:'headlines',windowHours:'025'}]){const bad=response();await api.handler({method:'GET',query},bad);assert.equal(bad.code,400);}}
 finally{Images.preview=previous;}
});

test('disabled deployment does not require an uncreated Unsplash secret',()=>{
 assert.equal(api.runtimeOptions({}).secrets,undefined);assert.equal(api.runtimeOptions({FYNX_UNSPLASH_APPROVED_USE:'true'}).secrets,undefined);
 assert.deepEqual(api.runtimeOptions({FYNX_UNSPLASH_APPROVED_USE:'true',FYNX_UNSPLASH_PRODUCTION_APPROVED:'true'}).secrets,['UNSPLASH_ACCESS_KEY']);
});
test('withdrawn approval also disables previously cached illustrative metadata',async()=>{
 let approved=true;const row=imageRow('withdrawn'),service=Images.createService({storage:null,request:async target=>imageResponse(target,'<html></html>'),illustrations:{enabled:()=>approved,resolve:async()=>({url:'https://images.unsplash.com/photo-unit?ixid=unit',width:1600,height:900,photoID:'unit',kind:'illustrative',provider:'unsplash',credit:'Example',photographerURL:'https://unsplash.com/@example?utm_source=fynx&utm_medium=referral',providerURL:'https://unsplash.com/?utm_source=fynx&utm_medium=referral'})}});
 assert.equal((await service.enrich([row]))[0].imageProvider,'unsplash');approved=false;const [result]=await service.enrich([row]);assert.equal(result.imageUrl,null);assert.equal(result.imageProvider,null);
});

test('warm envelope observes preview repair and updates nested reader without re-enrichment',()=>isolated(async()=>{
 const source='https://www.cnbc.com/2026/12/02/cache-repair.html',picture='https://images.publisher.example/repaired.png';let pageCalls=0,enrichCalls=0;
 const service=Images.createService({storage:null,request:async url=>{pageCalls++;return url===source?imageResponse(url,'<meta property="og:image" content="'+picture+'">'):imageResponse(url,png,'image/png');}});
 Images.enrich=async rows=>{enrichCalls++;return rows.map(row=>({...row,imageUrl:null,imageWidth:null,imageHeight:null,imageError:'resolution_pending',imageCheckedAt:new Date().toISOString()}));};Images.cached=service.cached;
 global.fetch=async()=>({ok:true,text:async()=>xml([item('Pending story',2,{link:source})])});
 const first=await api.load('all','us',168);assert.equal(first.items[0].imageUrl,null);
 const preview=await service.preview({id:Reader.articleId(source),url:source});const before=pageCalls;
 const second=await api.load('all','us',168);assert.equal(second.items[0].imageUrl,preview.imageUrl);assert.equal(second.items[0].reader.imageUrl,preview.imageUrl);assert.equal(second.items[0].reader.imageError,null);assert.equal(second.fetchedAt,first.fetchedAt);assert.equal(pageCalls,before);assert.equal(enrichCalls,1);
}));
test('metadata-only overlay observes a different instance durable selection without publisher requests',async()=>{
 const stored=new Map(),storage={readMany:async ids=>ids.map(id=>stored.get(id)).filter(Boolean),writeMany:async rows=>{for(const row of rows)stored.set(row.id,row);}};
 const row=imageRow('other-instance'),picture='https://publisher.example/cross-instance.png';const writer=Images.createService({storage,request:async url=>url===row.url?imageResponse(url,'<meta property="og:image" content="'+picture+'">'):imageResponse(url,png,'image/png')});const [issued]=await writer.enrich([row]);
 const reader=Images.createService({storage,request:async()=>{throw Error('Overlay must not fetch publishers');}});const [overlaid]=await reader.cached([{...row,imageUrl:null,imageCheckedAt:new Date(Date.now()+1).toISOString()}]);assert.equal(overlaid.imageUrl,issued.imageUrl);
 stored.set(row.id,{...stored.get(row.id),invalidated:true});const [invalidated]=await reader.cached([overlaid]);assert.equal(invalidated.imageUrl,null);assert.equal(invalidated.imageError,'resolution_pending');
});

test('late older negative metadata cannot erase a newer durable photo or shorten version lifetime',async()=>{
 const docs=new Map(),ref=id=>({id});const database={collection:()=>({doc:ref}),runTransaction:async job=>job({get:async r=>({exists:docs.has(r.id),data:()=>docs.get(r.id)}),set:(r,value)=>docs.set(r.id,value)})};
 const store=Images._test.createFirestoreStorage({enabled:true,database}),id='a'.repeat(64),hash='b'.repeat(64),positive={id,imageHash:hash,imageURL:'https://publisher.example/photo.jpg',checkedAt:200,mappingUntil:700,error:null},negative={id,imageHash:null,imageURL:null,checkedAt:100,mappingUntil:150,error:'timeout'};
 await store.writeMany([positive]);const [retained]=await store.writeMany([negative]);assert.equal(retained.imageURL,positive.imageURL);assert.equal(docs.get(id).checkedAt,200);
 await store.writeMany([{...positive,checkedAt:50,mappingUntil:90}]);assert.equal(docs.get(id+'_'+hash).mappingUntil,700);
 await store.writeMany([{...negative,checkedAt:200}]);assert.equal(docs.get(id).imageURL,positive.imageURL,'Positive selection wins a same-timestamp negative race');
 docs.set(id,{...positive,invalidated:true});docs.set(id+'_'+hash,{...positive,invalidated:true});
 await store.writeMany([positive]);assert.equal(docs.get(id).invalidated,true);assert.equal(docs.get(id+'_'+hash).invalidated,true,'A same-timestamp stale write cannot revive an invalidated version');
});

test('enrichment returns the newer durable winner when an older missing-image request commits last',async()=>{
 const row=imageRow('committed-winner'),picture='https://publisher.example/winner.png';let winner;
 const firstStore={readMany:async()=>[],writeMany:async records=>{[winner]=records;return records;}};
 const first=Images.createService({storage:firstStore,request:async url=>url===row.url?imageResponse(url,'<meta property="og:image" content="'+picture+'">'):imageResponse(url,png,'image/png')});
 const [issued]=await first.enrich([row],{now});assert(issued.imageUrl);
 let staleWrite;const lateStore={readMany:async()=>[],writeMany:async records=>{[staleWrite]=records;return [winner];}};
 const late=Images.createService({storage:lateStore,request:async url=>imageResponse(url,'<html>No publisher photo.</html>')});
 const [result]=await late.enrich([row],{now:now-100});
 assert.equal(staleWrite.imageURL,null);assert(staleWrite.checkedAt<winner.checkedAt);
 assert.equal(result.imageUrl,issued.imageUrl);assert.equal(result.imageError,null);assert.equal(result.imageCheckedAt,issued.imageCheckedAt);
 const [cached]=await late.cached([result]);assert.equal(cached.imageUrl,issued.imageUrl);
});

test('a durable invalidation winner cannot issue the older successful candidate or retain it in memory',async()=>{
 const row=imageRow('invalidation-winner'),picture='https://publisher.example/invalidated.png';let invalidate=false;
 const storage={readMany:async()=>[],writeMany:async records=>records.map(record=>invalidate?{...record,invalidated:true}:record)};
 const service=Images.createService({storage,request:async url=>url===row.url?imageResponse(url,'<meta property="og:image" content="'+picture+'">'):imageResponse(url,png,'image/png')});
 const [first]=await service.enrich([row],{now});assert(first.imageUrl);
 invalidate=true;const later=now+Images._test.SUCCESS_MS+1;
 const [result]=await service.enrich([row],{now:later});assert.equal(result.imageUrl,null);assert.equal(result.imageError,'resolution_pending');
 const [cached]=await service.cached([result],{now:later});assert.equal(cached.imageUrl,null);
});
