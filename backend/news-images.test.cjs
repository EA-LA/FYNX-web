'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {createHash}=require('node:crypto');
const Images=require('./news-images.cjs');
const Reader=require('./news-reader.cjs');
const T=Images._test;
const NOW=Date.parse('2026-12-01T18:00:00Z');
const digest=value=>createHash('sha256').update(value).digest('hex');
const picture='https://cdn.publisher.example/photo.png';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9xkAAAAASUVORK5CYII=','base64');
function row(slug='story',extra={}){const url='https://publisher.example/'+slug;return {id:Reader.articleId(url),url,title:'Published headline '+slug,publishedAt:new Date(NOW-60000).toISOString(),source:'Publisher',reader:{image:null},...extra};}
function response(body,url,contentType='text/html',status=200){return {url,status,headers:{'content-type':contentType},body:Buffer.isBuffer(body)?body:Buffer.from(body)};}
function res(){return {code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(n){this.code=n;return this;},send(body){this.body=body;return this;},json(body){this.body=body;return this;}};}
function imageRequest(imageURL){const parsed=new URL(imageURL);return {method:'GET',query:Object.fromEntries(parsed.searchParams)};}
function storage(){const metadata=new Map(),mappings=new Map();return {metadata,mappings,reads:0,writes:0,async readMany(ids){this.reads++;return ids.map(id=>metadata.get(id)).filter(Boolean).map(value=>structuredClone(value));},async readMapping(id,v){return structuredClone(mappings.get(id+':'+v));},async writeMany(records){this.writes++;for(const record of records){metadata.set(record.id,structuredClone(record));if(record.imageURL)mappings.set(record.id+':'+record.imageHash,structuredClone(record));}}};}
function fixtureRequest(routes,calls=[]){return async (url,options)=>{calls.push({url,options});const value=routes[url];if(typeof value==='function')return value(options);if(value instanceof Error)throw value;if(!value)throw Object.assign(new Error('not found'),{code:'http_error'});return value;};}

test('public API has stable enrich, proxy handler and injectable factory',()=>{
  for(const key of ['enrich','imageHandler','createService'])assert.equal(typeof Images[key],'function');
});

test('feed image wins without requesting article HTML and preserves reader rights fields',async()=>{
  const source=row('feed',{feedPreview:{url:picture,width:1200,height:800},reader:{image:{license:'existing'}}}),calls=[];
  const service=Images.createService({storage:null,clock:()=>NOW,request:fixtureRequest({[picture]:response(png,picture,'image/png')},calls)});
  const [out]=await service.enrich([source],{now:NOW});
  assert.equal(out.imageOrigin,'feed');assert.equal(out.imageStatus,'available');assert.equal(out.imageError,null);
  assert.equal(out.imageWidth,1);assert.equal(out.imageHeight,1,'Actual dimensions take priority over metadata');
  assert.match(out.imageUrl,/^https:\/\/us-central1-fynx-c7a28\.cloudfunctions\.net\/webMarketFeed\?kind=image&id=/);
  assert.deepEqual(out.reader,source.reader);assert.equal(Object.hasOwn(out,'license'),false);
  assert.equal(out.id,source.id);assert.equal(out.title,source.title);assert.equal(calls.length,1);
});

test('missing RSS image resolves public Open Graph metadata for the API, including content-first attributes',async()=>{
  const source=row('og'),calls=[];
  const html=`<html><head><meta content="${picture}?a=1&amp;b=2" property="og:image"><meta property='og:image:width' content='1200'></head><body>Unretained article text.</body></html>`;
  const image=picture+'?a=1&b=2';
  const service=Images.createService({storage:null,request:fixtureRequest({[source.url]:response(html,source.url),[image]:response(png,image,'image/png')},calls)});
  const [out]=await service.enrich([source],{now:NOW});
  assert.equal(out.imageOrigin,'og');assert.equal(out.imageStatus,'available');assert.equal(out.reader.image,null);
  assert.deepEqual(calls.map(x=>x.url),[source.url,image]);assert(!JSON.stringify(out).includes('Unretained'));
});

test('Open Graph wins over Twitter regardless of metadata order',async()=>{
  const source=row('priority'),twitter=picture+'?twitter';
  const html=`<head><meta name='twitter:image' content='${twitter}'><meta property='og:image' content='${picture}'></head>`;
  const calls=[],service=Images.createService({storage:null,request:fixtureRequest({[source.url]:response(html,source.url),[picture]:response(png,picture,'image/png')},calls)});
  assert.equal((await service.enrich([source],{now:NOW}))[0].imageOrigin,'og');assert.equal(calls.some(x=>x.url===twitter),false);
});

test('Twitter image is used when no OG image is present',async()=>{
  const source=row('twitter'),html=`<meta name=twitter:image content="${picture}">`;
  const service=Images.createService({storage:null,request:fixtureRequest({[source.url]:response(html,source.url),[picture]:response(png,picture,'image/png')})});
  assert.equal((await service.enrich([source],{now:NOW}))[0].imageOrigin,'twitter');
});

test('Google RSS links use the fixed FYNX publisher preview service while keeping canonical story identity',async()=>{
  const url='https://news.google.com/rss/articles/ABCDEFGHIJKLMNOPQRSTUVWX?hl=en-US',source={...row('google'),url,id:Reader.articleId(url)};
  const endpoint='https://fynxfinanceworld.vercel.app/fn/preview.js?'+new URLSearchParams({u:url}),publisherURL='https://publisher.example/resolved',calls=[];
  const service=Images.createService({storage:null,clock:()=>NOW,request:fixtureRequest({[endpoint]:response(JSON.stringify({previews:{[url]:{url:publisherURL,image:picture}}}),endpoint,'application/json'),[picture]:response(png,picture,'image/png')},calls)});
  const [out]=await service.enrich([source],{now:NOW});assert.equal(out.imageOrigin,'publisher-preview');assert.equal(out.id,source.id);assert.equal(out.url,url);assert.equal(out.reader.image,null);
  assert.deepEqual(calls.map(x=>x.url),[endpoint,picture]);const reply=res();await service.imageHandler(imageRequest(out.imageUrl),reply);assert.equal(reply.code,200);assert.equal(calls[2].options.headers.Referer,publisherURL);
});

test('Google preview failures and unsafe returned candidates cannot become image URLs',async()=>{
  const url='https://news.google.com/rss/articles/ABCDEFGHIJKLMNOPQRSTUVWX',source={...row('google-error'),url,id:Reader.articleId(url)};
  for(const preview of [{error:'Internal exception details'},{url:'https://publisher.example/resolved',image:'http://169.254.169.254/metadata'},{url:'http://127.0.0.1/private',image:picture}]){
    const calls=[],service=Images.createService({storage:null,request:async(target,options)=>{calls.push(target);return response(JSON.stringify({previews:{[url]:preview}}),target,'application/json');}});
    const [out]=await service.enrich([source],{now:NOW});assert.equal(out.imageUrl,null);assert(['preview_unavailable','unsafe_url'].includes(out.imageError));assert.equal(calls.length,1);assert(!JSON.stringify(out).includes('Internal exception'));
  }
});

test('known preview HTTP and decoder failures keep specific bounded public reason codes',async()=>{
  const url='https://news.google.com/rss/articles/ABCDEFGHIJKLMNOPQRSTUVWX',source={...row('google-reason'),url,id:Reader.articleId(url)};
  const cases=[['HTTP 403','preview_http_403'],['HTTP 429','preview_http_429'],['Google News decode HTTP 503','preview_google_http_503'],['Google News signature missing','preview_google_signature_missing'],['Google News link did not resolve','preview_decode_failed'],['The operation timed out','preview_timeout'],['Private stack trace /internal/file','preview_unavailable']];
  for(const [error,expected] of cases){const service=Images.createService({storage:null,request:async target=>response(JSON.stringify({previews:{[url]:{error}}}),target,'application/json')});const [out]=await service.enrich([source],{now:NOW});assert.equal(out.imageError,expected);assert(!JSON.stringify(out).includes('/internal/'));}
});

test('invalid feed and failing OG candidate fall through to the Twitter image',async()=>{
  const source=row('fallback',{feedPreview:{url:'http://127.0.0.1/secret'}}),bad=picture+'?bad',calls=[];
  const html=`<meta property='og:image' content='${bad}'><meta name='twitter:image' content='${picture}'>`;
  const service=Images.createService({storage:null,request:fixtureRequest({[source.url]:response(html,source.url),[bad]:response('not an image',bad,'image/png'),[picture]:response(png,picture,'image/png')},calls)});
  const [out]=await service.enrich([source],{now:NOW});assert.equal(out.imageOrigin,'twitter');assert.equal(calls.some(x=>x.url.includes('127.0.0.1')),false);
});

test('relative metadata URLs resolve against final page URL; script and comment metadata are ignored',()=>{
  const html='<head><!-- <meta property="og:image" content="https://bad.example/a"> --><script><meta property="og:image" content="https://bad.example/b"></script><meta property="og:image" content="../image.png"><meta property="og:image:width" content="1200"></head><meta property="og:image" content="https://bad.example/body">';
  assert.deepEqual(T.extractCandidates(html,'https://publisher.example/articles/story'),[{url:'https://publisher.example/image.png',origin:'og',width:1200,height:null}]);
});

test('an absent image has explicit null fields and a nonfabricated reason',async()=>{
  const source=row('none'),service=Images.createService({storage:null,request:async url=>response('<head><title>No photograph</title></head>',url)});
  const [out]=await service.enrich([source],{now:NOW});
  for(const key of ['imageUrl','imageWidth','imageHeight','imageOrigin'])assert.equal(out[key],null);
  assert.equal(out.imageStatus,'unavailable');assert.equal(out.imageError,'no_image_metadata');assert.equal(out.imageCheckedAt,new Date(NOW).toISOString());
});

test('invalid identity never causes a network request',async()=>{
  let calls=0;const service=Images.createService({storage:null,request:async()=>{calls++;}});
  for(const input of [row('bad',{id:'a'.repeat(64)}),row('bad',{url:'http://publisher.example/bad'}),row('bad',{id:[]})])assert.equal((await service.enrich([input],{now:NOW}))[0].imageError,'invalid_source');
  assert.equal(calls,0);
});

test('successes cache six hours and misses fifteen minutes, with checked time preserved',async()=>{
  const good=row('cached',{feedPreview:{url:picture}}),bad=row('miss'),calls=[];
  const service=Images.createService({storage:null,request:fixtureRequest({[picture]:response(png,picture,'image/png'),[bad.url]:response('<head></head>',bad.url)},calls)});
  const first=await service.enrich([good,bad],{now:NOW});assert.equal(calls.length,2);
  assert.deepEqual(await service.enrich([good,bad],{now:NOW+T.MISS_MS-1}),first);assert.equal(calls.length,2);
  await service.enrich([good,bad],{now:NOW+T.MISS_MS});assert.equal(calls.length,3);
  await service.enrich([good],{now:NOW+T.SUCCESS_MS});assert.equal(calls.length,4);
});

test('overlapping metadata requests coalesce by canonical article id',async()=>{
  let calls=0,release;const wait=new Promise(resolve=>{release=resolve;});
  const source=row('coalesced',{feedPreview:{url:picture}}),service=Images.createService({storage:null,request:async url=>{calls++;await wait;return response(png,url,'image/png');}});
  const a=service.enrich([source],{now:NOW}),b=service.enrich([source],{now:NOW});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);release();assert.deepEqual(await a,await b);
});

test('metadata requests remain coalesced while their durable mapping write is pending',async()=>{
  const store=storage(),write=store.writeMany.bind(store);let release,writing,calls=0;
  const started=new Promise(resolve=>{writing=resolve;}),hold=new Promise(resolve=>{release=resolve;});
  store.writeMany=async records=>{writing();await hold;return write(records);};
  const source=row('write-coalesced',{feedPreview:{url:picture}}),service=Images.createService({storage:store,request:async url=>{calls++;return response(png,url,'image/png');}});
  const first=service.enrich([source],{now:NOW});await started;
  const second=service.enrich([source],{now:NOW});await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
  release();assert.deepEqual(await first,await second);assert.equal(calls,1);
});

test('enrichment concurrency never exceeds eight and extra rows are explicitly bounded',async()=>{
  let active=0,peak=0,calls=0;
  const service=Images.createService({storage:null,request:async url=>{calls++;active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,2));active--;return response(png,url,'image/png');}});
  const rows=Array.from({length:53},(_,i)=>row('batch-'+i,{feedPreview:{url:picture+'?'+i}})),out=await service.enrich(rows,{now:NOW});
  assert.equal(out.length,53);assert.equal(calls,50);assert.equal(peak,8);assert(out.slice(0,50).every(x=>x.imageStatus==='available'));assert(out.slice(50).every(x=>x.imageError==='batch_limit'));
});

test('one story deadline bounds a stalled metadata request and returns an honest timeout',async()=>{
  const service=Images.createService({storage:null,metadataTimeoutMs:15,request:()=>new Promise(()=>{})});
  const started=Date.now(),[out]=await service.enrich([row('stalled')],{now:NOW});
  assert.equal(out.imageError,'timeout');assert(Date.now()-started<1000);
});

test('cache records persist before URLs are issued and are reused by a cold service',async()=>{
  const store=storage(),source=row('durable',{feedPreview:{url:picture}}),calls=[];
  const request=fixtureRequest({[picture]:response(png,picture,'image/png')},calls);
  const first=Images.createService({storage:store,clock:()=>NOW,request});const [out]=await first.enrich([source],{now:NOW});
  assert.equal(store.writes,1);assert.equal(store.mappings.size,1);
  const cold=Images.createService({storage:store,clock:()=>NOW+1000,request});const [again]=await cold.enrich([source],{now:NOW+1000});assert.deepEqual(again,out);assert.equal(calls.length,1);
  const reply=res();await cold.imageHandler(imageRequest(out.imageUrl),reply);assert.equal(reply.code,200);assert(reply.body.equals(png));
});

test('a durable write failure never exposes an instance-only proxy URL',async()=>{
  const store=storage();store.writeMany=async()=>{throw Error('offline');};
  const source=row('write-failure',{feedPreview:{url:picture}}),service=Images.createService({storage:store,clock:()=>NOW,request:async url=>response(png,url,'image/png')});
  const [out]=await service.enrich([source],{now:NOW});assert.equal(out.imageUrl,null);assert.equal(out.imageError,'storage_unavailable');
  const reply=res();await service.imageHandler({method:'GET',query:{id:source.id,v:digest(picture)}},reply);assert.equal(reply.code,404);
});

test('negative durable cache is reused without requesting publisher metadata',async()=>{
  const store=storage(),source=row('negative');let calls=0;
  const request=async url=>{calls++;return response('<head></head>',url);};
  await Images.createService({storage:store,request}).enrich([source],{now:NOW});
  const [out]=await Images.createService({storage:store,request}).enrich([source],{now:NOW+100});assert.equal(out.imageError,'no_image_metadata');assert.equal(calls,1);
});

test('Firestore adapter transactionally writes current and immutable mappings across services',async()=>{
  const documents=new Map(),commits=[];
  const doc=id=>({id,async get(){return {exists:documents.has(id),data:()=>structuredClone(documents.get(id))};}});
  const database={
    collection(name){assert.equal(name,T.COLLECTION);return {doc,where(field,operator,before){assert.equal(field,'expiresAt');assert.equal(operator,'<=');return {limit(count){assert.equal(count,20);return {async get(){return {docs:[...documents].filter(([,value])=>value.expiresAt<=before).slice(0,count).map(([id])=>({ref:doc(id)}))};}};}};}};},
    async getAll(...refs){return Promise.all(refs.map(ref=>ref.get()));},
    async runTransaction(job){const operations=[],result=await job({get:ref=>ref.get(),set:(ref,value)=>operations.push(['set',ref.id,structuredClone(value)])});commits.push(operations);for(const [,id,value]of operations)documents.set(id,value);return result;},
    batch(){const operations=[];return {set(ref,value){operations.push(['set',ref.id,structuredClone(value)]);},delete(ref){operations.push(['delete',ref.id]);},async commit(){commits.push(operations);for(const [kind,id,value] of operations){if(kind==='set')documents.set(id,value);else documents.delete(id);}}};}
  };
  const store=T.createFirestoreStorage({enabled:true,database}),source=row('firestore',{feedPreview:{url:picture}}),request=async url=>response(png,url,'image/png');
  const [out]=await Images.createService({storage:store,clock:()=>NOW,request}).enrich([source],{now:NOW});
  assert.equal(commits[0].length,2);assert(documents.has(source.id));assert(documents.has(source.id+'_'+digest(picture)));
  assert.equal(documents.get(source.id).expiresAt.getTime(),NOW+T.MAPPING_MS);
  const cold=Images.createService({storage:T.createFirestoreStorage({enabled:true,database}),clock:()=>NOW+100,request}),reply=res();
  await cold.imageHandler(imageRequest(out.imageUrl),reply);assert.equal(reply.code,200);
  await store.cleanup(NOW+T.MAPPING_MS+1);assert.equal(documents.size,0);
  assert.equal(T.createFirestoreStorage({enabled:false}),null,'Local tests never require Firebase credentials');
});

test('old versioned image mappings survive a new photo selection and cold process for seven days',async()=>{
  const store=storage(),source=row('versioned',{feedPreview:{url:picture}}),next=picture+'?new';let now=NOW;
  const request=async url=>response(png,url,'image/png');
  const service=Images.createService({storage:store,clock:()=>now,request});
  const [old]=await service.enrich([source],{now});now+=T.SUCCESS_MS+1;
  const [fresh]=await service.enrich([{...source,feedPreview:{url:next}}],{now});assert.notEqual(old.imageUrl,fresh.imageUrl);assert.equal(store.mappings.size,2);
  const oldReply=res();await service.imageHandler(imageRequest(old.imageUrl),oldReply);assert.equal(oldReply.code,200);
  assert.equal((await service.enrich([source],{now}))[0].imageUrl,fresh.imageUrl,'Serving an older issued mapping must not roll back the latest photo cache');
  now=NOW+T.MAPPING_MS-1;
  const cold=Images.createService({storage:store,clock:()=>now,request}),reply=res();await cold.imageHandler(imageRequest(old.imageUrl),reply);assert.equal(reply.code,200);
  now=NOW+T.MAPPING_MS;const expired=res();await cold.imageHandler(imageRequest(old.imageUrl),expired);assert.equal(expired.code,404);
});

test('proxy rejects unknown or malformed mappings without outbound requests',async()=>{
  let calls=0;const service=Images.createService({storage:null,clock:()=>NOW,request:async()=>{calls++;}}),source=row('unknown');
  for(const query of [{id:source.id,v:'a'.repeat(64)},{id:source.id},{id:[source.id],v:'a'.repeat(64)},{id:source.id,v:'a'.repeat(64),url:'http://127.0.0.1/'},{id:'../x',v:'a'.repeat(64)}]){
    const reply=res();await service.imageHandler({method:'GET',query},reply);assert([400,404].includes(reply.code));
  }assert.equal(calls,0);
});

test('proxy serves verified raster bytes with CORS, nosniff and bounded caching; coalesces downloads',async()=>{
  const source=row('proxy',{feedPreview:{url:picture}}),calls=[];let block=false,release;
  const wait=new Promise(resolve=>{release=resolve;});
  const service=Images.createService({storage:null,clock:()=>NOW,request:async (url,options)=>{calls.push(options);if(block)await wait;return response(png,url,'image/png');}});
  const [out]=await service.enrich([source],{now:NOW});block=true;
  const a=res(),b=res(),one=service.imageHandler(imageRequest(out.imageUrl),a),two=service.imageHandler(imageRequest(out.imageUrl),b);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,2);release();await Promise.all([one,two]);
  for(const reply of [a,b]){assert.equal(reply.code,200);assert.equal(reply.headers['Content-Type'],'image/png');assert.equal(reply.headers['X-Content-Type-Options'],'nosniff');assert.equal(reply.headers['Access-Control-Allow-Origin'],'*');assert.equal(reply.headers['Cache-Control'],'public, max-age=3600');assert.equal(reply.headers.Location,undefined);}
  const cached=res();await service.imageHandler(imageRequest(out.imageUrl),cached);assert.equal(calls.length,2);
  assert.equal(calls[1].maxBytes,T.MAX_IMAGE_BYTES);assert.equal(calls[1].headers.Referer,source.url);
});

test('proxy refuses upstream HTML, partial content, and unavailable storage without cacheable errors',async()=>{
  const store=storage(),source=row('proxy-error',{feedPreview:{url:picture}});let mode='valid';
  const service=Images.createService({storage:store,clock:()=>NOW,request:async url=>mode==='valid'?response(png,url,'image/png'):mode==='partial'?response(png,url,'image/png',206):response('<html>login</html>',url,'text/html')});
  const [out]=await service.enrich([source],{now:NOW});
  for(const setting of ['html','partial']){mode=setting;const reply=res();await service.imageHandler(imageRequest(out.imageUrl),reply);assert.equal(reply.code,502);assert.equal(reply.headers['Cache-Control'],'no-store');}
  store.readMapping=async()=>{throw Error('offline');};const cold=Images.createService({storage:store,clock:()=>NOW}),reply=res();await cold.imageHandler(imageRequest(out.imageUrl),reply);assert.equal(reply.code,503);
});

test('tampered persisted URLs, identities, hashes, expiry and dimensions cannot issue proxy requests',async()=>{
  const store=storage(),source=row('tampered',{feedPreview:{url:picture}});
  const [out]=await Images.createService({storage:store,request:async url=>response(png,url,'image/png')}).enrich([source],{now:NOW});
  const original=store.metadata.get(source.id),query=imageRequest(out.imageUrl),key=source.id+':'+digest(picture);let calls=0;
  const mutations=[{imageURL:'http://127.0.0.1/admin'},{sourceURL:'https://publisher.example/different'},{imageHash:'f'.repeat(64)},{mappingUntil:NOW+T.MAPPING_MS+1},{checkedAt:NOW+400000},{width:'200'},{id:row('other').id,sourceURL:row('other').url}];
  for(const changed of mutations){store.mappings.set(key,{...original,...changed});const service=Images.createService({storage:store,clock:()=>NOW,request:async()=>{calls++;}}),reply=res();await service.imageHandler(query,reply);assert.equal(reply.code,404);}
  assert.equal(calls,0);
});

test('proxy supports OPTIONS and rejects POST',async()=>{
  const service=Images.createService({storage:null});for(const [method,status] of [['OPTIONS',204],['POST',405]]){const reply=res();await service.imageHandler({method,query:{}},reply);assert.equal(reply.code,status);}
});

test('HTTP source images and hotlink protection are served only through the HTTPS proxy',async()=>{
  const upstream='http://cdn.publisher.example/photo.png',source=row('hotlink',{feedPreview:{url:upstream}}),calls=[];
  const service=Images.createService({storage:null,clock:()=>NOW,request:async(url,options)=>{calls.push(options);if(!options.headers.Referer)throw Object.assign(Error('forbidden'),{code:'http_error'});return response(png,url,'image/png');}});
  const [out]=await service.enrich([source],{now:NOW});assert.equal(out.imageStatus,'available');assert(out.imageUrl.startsWith('https://'));assert.equal(out.imageUrl.includes('cdn.publisher'),false);assert.equal(calls.length,2);
  const reply=res();await service.imageHandler(imageRequest(out.imageUrl),reply);assert.equal(reply.code,200);
});

test('URLs reject credentials, local names, raw IPs, nonstandard ports and non-web schemes',()=>{
  for(const url of ['file:///etc/passwd','data:image/png,abc','https://a:b@publisher.example/a','http://127.1/a','http://2130706433/','https://[::1]/','https://metadata.google.internal/','https://device.local/','https://publisher.example:444/a','https://publisher.example./a','https://publisher.example/a\n'])assert.equal(T.safeRemoteURL(url),null,url);
  assert.equal(T.safeRemoteURL('http://cdn.publisher.example/a?x=1#fragment'),'http://cdn.publisher.example/a?x=1');
});

test('private, reserved, transition and metadata IP ranges are rejected, including IPv6',()=>{
  for(const address of ['0.0.0.0','10.1.2.3','100.64.0.1','127.0.0.1','169.254.169.254','172.31.1.2','192.168.1.1','192.0.0.170','192.0.2.1','192.88.99.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255','::','::1','::ffff:8.8.8.8','fc00::1','fe80::1','2001:db8::1','2001::1','2002:0808:0808::','3fff::1','not-an-ip'])assert.equal(T.isPublicAddress(address),false,address);
  for(const address of ['8.8.8.8','1.1.1.1','93.184.216.34','2606:4700:4700::1111','2001:4860:4860::8888'])assert.equal(T.isPublicAddress(address),true,address);
});

// This transport double exercises the actual DNS/redirect/streaming code. It
// never connects to the network or requires an available local TCP port.
function wire(routes,seen=[]){return (url,options,callback)=>{
  seen.push({url:url.href,options});const req=new EventEmitter();req.destroy=()=>{};
  req.end=()=>queueMicrotask(()=>{const config=routes[url.href]||{},stream=new PassThrough();stream.statusCode=config.status||200;stream.headers=config.headers||{'content-type':'image/png'};callback(stream);if(!stream.destroyed){for(const part of config.parts||[png])stream.write(part);stream.end();}});
  return req;
};}

test('real transport pins the validated DNS address in the socket lookup and keeps the TLS hostname',async()=>{
  const seen=[],url='https://cdn.publisher.example/a',request=T.createTransport({lookup:async()=>[{address:'93.184.216.34',family:4}],requestHTTPS:wire({[url]:{}},seen)});
  const output=await request(url);assert(output.body.equals(png));assert.equal(seen[0].url,url);assert.equal(seen[0].options.agent,false);
  await new Promise((resolve,reject)=>seen[0].options.lookup('cdn.publisher.example',{},(error,address,family)=>{try{assert.equal(error,null);assert.equal(address,'93.184.216.34');assert.equal(family,4);resolve();}catch(e){reject(e);}}));
  await new Promise((resolve,reject)=>seen[0].options.lookup('cdn.publisher.example',{all:true},(error,answers)=>{try{assert.equal(error,null);assert.deepEqual(answers,[{address:'93.184.216.34',family:4}]);resolve();}catch(e){reject(e);}}));
});

test('transport rejects mixed DNS answers before opening any socket',async()=>{
  let calls=0;const request=T.createTransport({lookup:async()=>[{address:'93.184.216.34',family:4},{address:'10.0.0.1',family:4}],requestHTTPS:()=>{calls++;}});
  await assert.rejects(request('https://publisher.example/a'),{code:'unsafe_url'});assert.equal(calls,0);
});

test('redirects validate both destination URL and fresh DNS before connecting',async()=>{
  const first='https://publisher.example/image',second='https://cdn.publisher.example/photo',seen=[],lookups=[];
  const request=T.createTransport({lookup:async host=>{lookups.push(host);return [{address:host.startsWith('cdn.')?'169.254.169.254':'93.184.216.34',family:4}];},requestHTTPS:wire({[first]:{status:302,headers:{location:second}}},seen)});
  await assert.rejects(request(first),{code:'unsafe_url'});assert.deepEqual(lookups,['publisher.example','cdn.publisher.example']);assert.equal(seen.length,1);
  const ipRedirect=T.createTransport({lookup:async()=>[{address:'93.184.216.34',family:4}],requestHTTPS:wire({[first]:{status:302,headers:{location:'http://127.0.0.1/admin'}}})});
  await assert.rejects(ipRedirect(first),{code:'unsafe_url'});
});

test('safe relative redirects work and loops stop after three redirects',async()=>{
  const first='https://publisher.example/a',second='https://publisher.example/b',lookup=async()=>[{address:'93.184.216.34',family:4}];
  const request=T.createTransport({lookup,requestHTTPS:wire({[first]:{status:302,headers:{location:'/b'}},[second]:{}})});
  assert.equal((await request(first)).url,second);
  const seen=[],loop=T.createTransport({lookup,requestHTTPS:wire({[first]:{status:302,headers:{location:'/a'}}},seen)});
  await assert.rejects(loop(first),{code:'redirect_limit'});assert.equal(seen.length,4);
});

test('transport enforces content length, streaming byte limit, timeout and compression limits',async()=>{
  const url='https://publisher.example/a',lookup=async()=>[{address:'93.184.216.34',family:4}];
  for(const config of [{headers:{'content-length':'5000'}},{parts:[Buffer.alloc(12),Buffer.alloc(12)]}]){
    const request=T.createTransport({lookup,requestHTTPS:wire({[url]:config})});await assert.rejects(request(url,{maxBytes:20}),{code:'too_large'});
  }
  const compressed=T.createTransport({lookup,requestHTTPS:wire({[url]:{headers:{'content-encoding':'gzip'}}})});await assert.rejects(compressed(url),{code:'invalid_encoding'});
  const stalled=T.createTransport({lookup:()=>new Promise(()=>{})});await assert.rejects(stalled(url,{timeoutMs:10}),{code:'timeout'});
  const prefix=T.createTransport({lookup,requestHTTPS:wire({[url]:{parts:[Buffer.alloc(30)]}})});assert.equal((await prefix(url,{maxBytes:20,prefix:true})).body.length,20);
});

test('image signature and advertised MIME must agree; SVG, HTML and unsupported AVIF are rejected',()=>{
  assert.deepEqual(T.imageInfo(png,'image/png; charset=binary'),{mime:'image/png',width:1,height:1});
  assert.throws(()=>T.imageInfo(png,'text/html'),{code:'invalid_content_type'});
  for(const [body,type] of [['<svg><script>bad()</script></svg>','image/svg+xml'],['<html>denied</html>','image/jpeg'],['not an image','image/png']])assert.throws(()=>T.imageInfo(Buffer.from(body),type),{code:'invalid_image'});
  const avif=Buffer.alloc(24);avif.write('ftyp',4);avif.write('avif',8);assert.throws(()=>T.imageInfo(avif,'image/avif'),{code:'invalid_image'});
  const huge=Buffer.from(png);huge.writeUInt32BE(20000,16);huge.writeUInt32BE(20000,20);assert.throws(()=>T.imageInfo(huge,'image/png'),{code:'invalid_image'});
});

test('JPEG and WebP header dimensions are extracted without trusting feed claims',()=>{
  const jpeg=Buffer.from([0xff,0xd8,0xff,0xc0,0,17,8,0x04,0x38,0x07,0x80,3,1,0x11,0,2,0x11,0,3,0x11,0,0xff,0xd9]);
  assert.deepEqual(T.imageInfo(jpeg,'image/jpeg'),{mime:'image/jpeg',width:1920,height:1080});
  const webp=Buffer.alloc(30);webp.write('RIFF');webp.write('WEBP',8);webp.write('VP8X',12);webp.writeUIntLE(1919,24,3);webp.writeUIntLE(1079,27,3);
  assert.deepEqual(T.imageInfo(webp,'image/webp'),{mime:'image/webp',width:1920,height:1080});
});
