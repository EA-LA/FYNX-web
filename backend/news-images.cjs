'use strict';

// Public publisher preview metadata, not a grant of image reuse rights. This
// module never changes reader.image, licenses, article text or attribution.
const {createHash} = require('node:crypto');
const dns = require('node:dns').promises;
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const Reader = require('./news-reader.cjs');
const Illustrations = require('./news-unsplash.cjs');

const SUCCESS_MS = 6 * 3600000, MISS_MS = 15 * 60000, MAPPING_MS = 7 * 86400000;
const METADATA_TIMEOUT_MS = 5000, IMAGE_TIMEOUT_MS = 6000, STORE_TIMEOUT_MS = 1800;
const MAX_ROWS = 50, MAX_ENTRIES = 1024, MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_BYTE_CACHE = 20 * 1024 * 1024, COLLECTION = 'fynxPublicNewsImages';
const PROXY_BASE = 'https://us-central1-fynx-c7a28.cloudfunctions.net/webMarketFeed';
const GOOGLE_PREVIEW_BASE = 'https://fynxfinanceworld.vercel.app/fn/preview.js';
const HASH = /^[a-f0-9]{64}$/;
const ERRORS = new Set(['invalid_source','no_image_metadata','preview_unavailable','unsafe_url','dns_failed','timeout','http_error','invalid_content_type','invalid_image','too_large','redirect_limit','invalid_encoding','network_error']);
const HTTP_ERRORS=new Set([400,401,403,404,408,410,429,500,502,503,504]);
for(const status of HTTP_ERRORS)for(const prefix of ['http_','preview_http_','preview_google_http_'])ERRORS.add(prefix+status);
for(const code of ['preview_google_signature_missing','preview_decode_failed','preview_timeout'])ERRORS.add(code);
const hash = value => createHash('sha256').update(value).digest('hex');
const dimension = value => Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= 20000 ? Number(value) : null;
const failure = code => Object.assign(new Error(code), {code});
const time = value => value instanceof Date ? value.getTime() : typeof value?.toMillis === 'function' ? value.toMillis() : Number(value);
function errorCode(error){return error.code==='http_error'&&HTTP_ERRORS.has(error.httpStatus)?'http_'+error.httpStatus:ERRORS.has(error.code)?error.code:'network_error';}
function previewError(message){
  const value=typeof message==='string'?message.slice(0,160):'';
  const status=value.match(/^(Google News decode )?HTTP ([45]\d{2})$/);
  if(status&&HTTP_ERRORS.has(Number(status[2])))return (status[1]?'preview_google_http_':'preview_http_')+status[2];
  if(value==='Google News signature missing')return 'preview_google_signature_missing';
  if(/timeout|timed out/i.test(value))return 'preview_timeout';
  if(value==='Google News link did not resolve'||value==='Unknown Google News link')return 'preview_decode_failed';
  return 'preview_unavailable';
}

function safeRemoteURL(value, base) {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, base), host = url.hostname.toLowerCase();
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port || !host.includes('.') || host.endsWith('.') || net.isIP(host.replace(/^\[|\]$/g,'')) || /\.(?:localhost|local|internal|home|invalid|test)$/.test(host)) return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
}

// Reject special-use and transition ranges as well as private networks. IPv6
// is deliberately limited to ordinary global unicast, without mapped IPv4.
function isPublicAddress(address) {
  if (net.isIP(address) === 4) {
    const [a,b,c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (net.isIP(address) !== 6 || address.includes('.') || address.includes('%')) return false;
  const halves = address.toLowerCase().split('::'), left = halves[0] ? halves[0].split(':') : [], right = halves[1] ? halves[1].split(':') : [];
  const words = halves.length === 2 ? [...left, ...Array(8-left.length-right.length).fill('0'), ...right] : left;
  const [a,b] = words.map(x=>parseInt(x,16));
  return a >= 0x2000 && a <= 0x3fff && a !== 0x2002 && !(a === 0x2001 && (b < 0x200 || b === 0xdb8)) && !(a === 0x3fff && b < 0x1000);
}

async function deadline(operation, milliseconds, code = 'timeout', onTimeout) {
  let timer;
  try { return await Promise.race([operation, new Promise((_,reject)=>{ timer=setTimeout(()=>{if(onTimeout)onTimeout();reject(failure(code));}, Math.max(1,milliseconds)); })]); }
  finally { clearTimeout(timer); }
}

// DNS is checked on every redirect and pinned in the socket lookup callback.
// A separate preflight followed by fetch(url) would permit DNS rebinding.
function createTransport({lookup = dns.lookup.bind(dns), requestHTTP = http.request, requestHTTPS = https.request} = {}) {
  return async function request(value, {timeoutMs = METADATA_TIMEOUT_MS, maxBytes = 300000, prefix = false, headers = {}} = {}) {
    const end = Date.now() + timeoutMs;
    let target = value;
    for (let hop = 0; hop <= 3; hop++) {
      const href = safeRemoteURL(target);
      if (!href) throw failure('unsafe_url');
      const url = new URL(href);
      let answers;
      try { answers = await deadline(lookup(url.hostname, {all:true,verbatim:true}), end-Date.now()); }
      catch (error) { throw failure(error.code === 'timeout' ? 'timeout' : 'dns_failed'); }
      if (!Array.isArray(answers) || !answers.length || answers.some(x=>!isPublicAddress(x.address) || net.isIP(x.address)!==x.family)) throw failure('unsafe_url');
      if (Date.now() >= end) throw failure('timeout');
      const pinned = answers[0];
      const result = await new Promise((resolve,reject)=>{
        let settled = false, timer, req;
        const finish = (error, result) => { if (settled) return; settled=true;clearTimeout(timer);error?reject(error):resolve(result); };
        const transport = url.protocol === 'https:' ? requestHTTPS : requestHTTP;
        try {
          req = transport(url, {
            method:'GET', agent:false,
            // Never forward browser cookies, authorization or arbitrary headers.
            headers:{'User-Agent':'Mozilla/5.0 (compatible; FYNXPreview/1.0; +https://www.fynxfinanceworld.com/)', 'Accept-Encoding':'identity', ...headers},
            lookup(_hostname, options, callback) {
              if (typeof options === 'function') { callback=options;options={}; }
              if (options?.all) callback(null,[pinned]); else callback(null,pinned.address,pinned.family);
            }
          }, res=>{
            const status = res.statusCode || 0, responseHeaders = res.headers;
            if ([301,302,303,307,308].includes(status)) {
              finish(null,{status,headers:responseHeaders,body:Buffer.alloc(0),url:href}); res.destroy();return;
            }
            if (status !== 200 && status !== 206) { finish(Object.assign(failure('http_error'),{httpStatus:status}));res.destroy();return; }
            if (responseHeaders['content-encoding'] && responseHeaders['content-encoding'] !== 'identity') { finish(failure('invalid_encoding'));res.destroy();return; }
            if (!prefix && Number(responseHeaders['content-length']) > maxBytes) { finish(failure('too_large'));res.destroy();return; }
            const chunks=[];let size=0;
            res.on('data',chunk=>{
              if (settled) return;
              const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
              if (size+buffer.length > maxBytes && !prefix) { finish(failure('too_large'));res.destroy();return; }
              chunks.push(buffer.subarray(0,maxBytes-size));size+=Math.min(buffer.length,maxBytes-size);
              if (prefix && size === maxBytes) { finish(null,{status,headers:responseHeaders,body:Buffer.concat(chunks,size),url:href});res.destroy(); }
            });
            res.on('end',()=>finish(null,{status,headers:responseHeaders,body:Buffer.concat(chunks,size),url:href}));
            res.on('error',()=>finish(failure('network_error')));
            res.on('aborted',()=>finish(failure('network_error')));
          });
          req.on('error',()=>finish(failure('network_error')));
          timer=setTimeout(()=>{finish(failure('timeout'));req.destroy();},Math.max(1,end-Date.now()));
          req.end();
        } catch { finish(failure('network_error'));req?.destroy(); }
      });
      if (![301,302,303,307,308].includes(result.status)) return result;
      if (hop === 3) throw failure('redirect_limit');
      target = safeRemoteURL(result.headers.location, href);
      if (!target) throw failure('unsafe_url');
    }
    throw failure('redirect_limit');
  };
}

function decode(value) {
  return String(value || '').replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, entity=>{
    const named={'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>'};
    if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
    const n = entity[2]?.toLowerCase() === 'x' ? parseInt(entity.slice(3,-1),16) : parseInt(entity.slice(2,-1),10);
    return n > 31 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  });
}

function extractCandidates(html, pageURL) {
  // Only the public head metadata is examined; scripts and article bodies are
  // neither parsed nor retained. Attribute ordering and quote style may vary.
  const head=String(html).slice(0,300000).split(/<\/head\s*>/i)[0].replace(/<!--[\s\S]*?-->/g,'').replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
  const og=[],twitter=[];
  let current;
  for (const match of head.matchAll(/<meta\b([^>]{0,8192})>/gi)) {
    const attributes={};
    for(const attr of match[1].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) attributes[attr[1].toLowerCase()]=decode(attr[2]??attr[3]??attr[4]);
    const key=(attributes.property||attributes.name||'').toLowerCase(),content=attributes.content;
    if (['og:image','og:image:url','og:image:secure_url'].includes(key)) {
      const url=safeRemoteURL(content,pageURL);if(url){current={url,origin:'og',width:null,height:null};og.push(current);}
    } else if (key === 'og:image:width' && current) current.width=dimension(content);
    else if (key === 'og:image:height' && current) current.height=dimension(content);
    else if (['twitter:image','twitter:image:src'].includes(key)) {
      const url=safeRemoteURL(content,pageURL);if(url)twitter.push({url,origin:'twitter',width:null,height:null});
    }
  }
  const seen=new Set();
  return [...og,...twitter].filter(candidate=>{if(seen.has(candidate.url))return false;seen.add(candidate.url);return true;}).slice(0,4);
}

function imageInfo(body, contentType) {
  const type=String(contentType||'').split(';')[0].trim().toLowerCase();
  let mime=null,width=null,height=null;
  if(body.length>=24 && body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && body.toString('ascii',12,16)==='IHDR') {mime='image/png';width=body.readUInt32BE(16);height=body.readUInt32BE(20);}
  else if(body.length>=12 && body[0]===255 && body[1]===216 && body[2]===255) {
    mime='image/jpeg';let offset=2;
    while(offset+4<body.length) {
      if(body[offset]!==255)break;const marker=body[offset+1];if(marker===255){offset++;continue;}
      if(marker===0xda||marker===0xd9)break;
      if(marker===0x01||(marker>=0xd0&&marker<=0xd7)){offset+=2;continue;}
      const size=body.readUInt16BE(offset+2);if(size<2||offset+size+2>body.length)break;
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&size>=7){height=body.readUInt16BE(offset+5);width=body.readUInt16BE(offset+7);break;}offset+=size+2;
    }
  } else if(body.length>=30 && body.toString('ascii',0,4)==='RIFF' && body.toString('ascii',8,12)==='WEBP') {
    mime='image/webp';const kind=body.toString('ascii',12,16);
    if(kind==='VP8X'){width=1+body.readUIntLE(24,3);height=1+body.readUIntLE(27,3);}
    else if(kind==='VP8 '&&body[23]===0x9d&&body[24]===0x01&&body[25]===0x2a){width=body.readUInt16LE(26)&0x3fff;height=body.readUInt16LE(28)&0x3fff;}
    else if(kind==='VP8L'&&body[20]===0x2f){const bits=body.readUInt32LE(21);width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;}
  }
  if(!mime)throw failure('invalid_image');
  if(type!==mime && !(mime==='image/jpeg'&&type==='image/jpg'))throw failure('invalid_content_type');
  if((width!==null&&!dimension(width))||(height!==null&&!dimension(height))||(width&&height&&width*height>40000000))throw failure('invalid_image');
  return {mime,width:dimension(width),height:dimension(height)};
}

function createFirestoreStorage(options = {}) {
  const enabled=options.enabled??!!(process.env.K_SERVICE||process.env.FUNCTION_TARGET||process.env.FUNCTION_NAME||process.env.FIREBASE_CONFIG||process.env.FIRESTORE_EMULATOR_HOST);
  if(!enabled)return null;
  let lastCleanup=0;
  function database(){if(options.database)return options.database;const admin=require('firebase-admin');if(!admin.apps.length)admin.initializeApp();return admin.firestore();}
  return {
    async readMany(ids){if(!ids.length)return [];const db=database();const docs=await deadline(db.getAll(...ids.map(id=>db.collection(COLLECTION).doc(id))),STORE_TIMEOUT_MS);return docs.filter(doc=>doc.exists).map(doc=>doc.data());},
    async readMapping(id,version){const doc=await deadline(database().collection(COLLECTION).doc(id+'_'+version).get(),STORE_TIMEOUT_MS);return doc.exists?doc.data():null;},
    async writeMany(records){
      if(!records.length)return [];const db=database();
      return deadline(db.runTransaction(async tx=>{
        const entries=records.map(record=>({record,latest:db.collection(COLLECTION).doc(record.id),mapping:record.imageURL?db.collection(COLLECTION).doc(record.id+'_'+record.imageHash):null}));
        // Read every document before writing, as required by Firestore transactions.
        const saved=await Promise.all(entries.map(async entry=>({latest:await tx.get(entry.latest),mapping:entry.mapping?await tx.get(entry.mapping):null})));
        const newer=(old,next)=>Number.isFinite(old?.checkedAt)&&(old.checkedAt>next.checkedAt||(old.checkedAt===next.checkedAt&&(old.invalidated||!!old.imageURL&&!next.imageURL)));
        return entries.map((entry,i)=>{
          const data={...entry.record,expiresAt:new Date(entry.record.mappingUntil)},current=saved[i].latest.exists?saved[i].latest.data():null;
          const selected=newer(current,data)?current:data;if(selected===data)tx.set(entry.latest,data);
          if(entry.mapping){const mapping=saved[i].mapping.exists?saved[i].mapping.data():null;if(!newer(mapping,data))tx.set(entry.mapping,data);}
          return selected;
        });
      }),STORE_TIMEOUT_MS);
    },
    async invalidate(id,version){const db=database();await deadline(db.runTransaction(async tx=>{const refs=[db.collection(COLLECTION).doc(id),db.collection(COLLECTION).doc(id+'_'+version)];const docs=await Promise.all(refs.map(ref=>tx.get(ref)));docs.forEach((doc,i)=>{if(doc.exists&&doc.data().imageHash===version)tx.update(refs[i],{invalidated:true});});}),STORE_TIMEOUT_MS);},
    async cleanup(now){if(now-lastCleanup<1800000)return;lastCleanup=now;try{await deadline((async()=>{const db=database(),expired=await db.collection(COLLECTION).where('expiresAt','<=',new Date(now)).limit(20).get();if(!expired.docs.length)return;const batch=db.batch();for(const doc of expired.docs)batch.delete(doc.ref);await batch.commit();})(),350);}catch{/* Expiry checks remain enforced independently of cleanup. */}}
  };
}

function validRecord(record, now) {
  if(!record||record.invalidated===true||record.version!==1||!HASH.test(record.id)||Reader.articleId(record.sourceURL)!==record.id||record.sourceURL!==Reader.safeURL(record.sourceURL))return false;
  if(!record.refererURL||Reader.safeURL(record.refererURL)!==record.refererURL)return false;
  if(record.width!==dimension(record.width)||record.height!==dimension(record.height))return false;
  if(!Number.isFinite(record.checkedAt)||record.checkedAt>now+300000||!Number.isFinite(record.cacheUntil)||!Number.isFinite(record.mappingUntil)||record.mappingUntil<=now||record.mappingUntil>record.checkedAt+MAPPING_MS)return false;
  if(record.imageURL===null)return record.origin===null&&record.imageHash===null&&ERRORS.has(record.error)&&record.cacheUntil===record.checkedAt+MISS_MS&&record.mappingUntil===record.cacheUntil;
  return safeRemoteURL(record.imageURL)===record.imageURL&&HASH.test(record.imageHash)&&hash(record.imageURL)===record.imageHash&&['feed','og','twitter','publisher-preview','unsplash'].includes(record.origin)&&record.error===null&&record.cacheUntil===record.checkedAt+SUCCESS_MS&&record.width===dimension(record.width)&&record.height===dimension(record.height)&&
    (record.origin!=='unsplash'||(Illustrations._test.photoURL(record.imageURL)&&record.kind==='illustrative'&&record.provider==='unsplash'&&typeof record.credit==='string'&&record.credit.length>0&&record.credit.length<=180&&/^[A-Za-z0-9_-]{1,80}$/.test(record.photoID||'')&&Illustrations._test.attributionURL(record.photographerURL)===record.photographerURL&&Illustrations._test.attributionURL(record.providerURL)===record.providerURL));
}

function createService(options = {}) {
  const request=options.request||createTransport(), storage=options.storage===undefined?createFirestoreStorage():options.storage;
  const clock=options.clock||Date.now, metadataTimeoutMs=options.metadataTimeoutMs||METADATA_TIMEOUT_MS, illustrations=options.illustrations||Illustrations;
  const cache=new Map(), mappings=new Map(), pending=new Map(), bytes=new Map(), imagePending=new Map();
  const permittedRecord=(record,now)=>validRecord(record,now)&&(record.origin!=='unsplash'||illustrations.enabled());
  let active=0,byteSize=0;const queue=[];
  async function limited(job){if(active>=8)await new Promise(resolve=>queue.push(resolve));else active++;try{return await job();}finally{const next=queue.shift();if(next)next();else active--;}}
  function remember(record){const previous=cache.get(record.id);if(!previous||previous.checkedAt<=record.checkedAt){cache.delete(record.id);cache.set(record.id,record);}while(cache.size>MAX_ENTRIES)cache.delete(cache.keys().next().value);if(record.imageURL){const key=record.id+':'+record.imageHash;mappings.delete(key);mappings.set(key,record);while(mappings.size>MAX_ENTRIES)mappings.delete(mappings.keys().next().value);}}
  const proxyURL=record=>PROXY_BASE+'?'+new URLSearchParams({kind:'image',id:record.id,v:record.imageHash});
  function unavailable(row,error,now){return {...row,imageKind:null,imageProvider:null,imageCredit:null,imagePhotographerURL:null,imageProviderURL:null,imageUrl:null,imageWidth:null,imageHeight:null,imageOrigin:null,imageStatus:'unavailable',imageError:error,imageCheckedAt:new Date(now).toISOString()};}
  function publicRow(row,record){return {...row,imageKind:record.imageURL?(record.origin==='unsplash'?'illustrative':'publisher'):null,imageProvider:record.origin==='unsplash'?'unsplash':null,imageCredit:record.credit||null,imagePhotographerURL:record.photographerURL||null,imageProviderURL:record.providerURL||null,imageUrl:record.imageURL?(record.origin==='unsplash'?record.imageURL:proxyURL(record)):null,imageWidth:record.width,imageHeight:record.height,imageOrigin:record.origin,imageStatus:record.imageURL?'available':'unavailable',imageError:record.error,imageCheckedAt:new Date(record.checkedAt).toISOString()};}
  async function inspect(row,now,budget){
    const sourceURL=Reader.safeURL(row.url),end=Math.min(budget.end,Date.now()+metadataTimeoutMs);
    const base={version:1,id:row.id,sourceURL,refererURL:sourceURL,checkedAt:now,width:null,height:null,imageURL:null,imageHash:null,origin:null,error:'no_image_metadata',cacheUntil:now+MISS_MS,mappingUntil:now+MISS_MS};
    const fetch=(url,config)=>{const remaining=end-Date.now();if(budget.expired||remaining<=0)throw failure('timeout');return deadline(request(url,{...config,timeoutMs:remaining}),remaining,'timeout',end===budget.end?()=>{budget.expired=true;}:undefined);};
    const attempt=async candidate=>{
      if(!safeRemoteURL(candidate.url))throw failure('unsafe_url');
      let response;
      const config={maxBytes:131072,prefix:true,headers:{Accept:'image/webp,image/png,image/jpeg',Range:'bytes=0-131071'}};
      const refererURL=Reader.safeURL(candidate.publisherURL)||sourceURL;
      try{response=await fetch(candidate.url,config);}catch(error){if(error.code!=='http_error')throw error;response=await fetch(candidate.url,{...config,headers:{...config.headers,Referer:refererURL}});}
      const info=imageInfo(response.body,response.headers['content-type']),imageURL=safeRemoteURL(response.url||candidate.url);
      if(!imageURL)throw failure('unsafe_url');
      return {...base,imageURL,refererURL,imageHash:hash(imageURL),origin:candidate.origin,width:info.width||dimension(candidate.width),height:info.height||dimension(candidate.height),error:null,cacheUntil:now+SUCCESS_MS,mappingUntil:now+MAPPING_MS};
    };
    if(row.feedPreview?.url){try{return await attempt({...row.feedPreview,origin:'feed'});}catch(error){base.error=errorCode(error);}}
    try{
      if(new URL(sourceURL).hostname==='news.google.com'){
        // This existing, fixed FYNX service resolves Google's interstitial to
        // publisher share metadata. The canonical story identity stays Google;
        // neither a caller nor the resolver can choose a proxy destination
        // without passing the same DNS, raster signature and size checks.
        const endpoint=GOOGLE_PREVIEW_BASE+'?'+new URLSearchParams({u:sourceURL});
        const result=await fetch(endpoint,{maxBytes:64000,headers:{Accept:'application/json'}});
        if(!/^application\/json(?:;|$)/i.test(result.headers['content-type']||''))throw failure('invalid_content_type');
        let preview;try{preview=JSON.parse(result.body.toString('utf8')).previews?.[sourceURL];}catch{throw failure('preview_unavailable');}
        if(!preview||preview.error)throw failure(previewError(preview?.error));
        if(!preview.image)return base;
        if(!Reader.safeURL(preview.url)||new URL(preview.url).hostname==='news.google.com')throw failure('preview_unavailable');
        return await attempt({url:preview.image,publisherURL:preview.url,origin:'publisher-preview'});
      }
      const page=await fetch(sourceURL,{maxBytes:300000,prefix:true,headers:{Accept:'text/html,application/xhtml+xml'}});
      if(!/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(page.headers['content-type']||''))throw failure('invalid_content_type');
      const candidates=extractCandidates(page.body.toString('utf8'),page.url||sourceURL);
      for(const candidate of candidates){try{return await attempt(candidate);}catch(error){base.error=errorCode(error);}}
    }catch(error){base.error=errorCode(error);}
    return base;
  }

  async function enrich(rows,{now=clock(),maxRows=MAX_ROWS,budgetMs=6000}={}) {
    if(!Array.isArray(rows))return [];
    now=time(now);if(!Number.isFinite(now))now=clock();
    const count=Math.min(200,Math.max(1,Number(maxRows)||MAX_ROWS)),budgetEnd=Date.now()+Math.max(50,Math.min(12000,budgetMs));
    // Timer expiry must close admission even when the wall clock has not yet
    // reached the deadline (timer granularity or a clock adjustment).
    const budget={end:budgetEnd,expired:false};
    const selected=rows.slice(0,count),valid=selected.filter(row=>row&&HASH.test(row.id)&&Reader.articleId(row.url)===row.id);
    const ids=[...new Set(valid.map(row=>row.id))].filter(id=>!permittedRecord(cache.get(id),now)||cache.get(id).cacheUntil<=now);
    if(storage&&ids.length){try{const saved=await deadline(storage.readMany(ids),STORE_TIMEOUT_MS);for(const record of saved){if(ids.includes(record.id)&&permittedRecord(record,now)&&(record.cacheUntil>now||record.imageURL))remember(record);}}catch{/* Retry public metadata; a later write must succeed before issuing URLs. */}}
    const output=await Promise.all(selected.map(async row=>{
      if(!row||!HASH.test(row.id)||Reader.articleId(row.url)!==row.id)return {row,error:'invalid_source'};
      const old=cache.get(row.id);if(permittedRecord(old,now)&&old.cacheUntil>now)return {row,record:old,retained:true};
      if(!pending.has(row.id))pending.set(row.id,limited(async()=>{
        if(budget.expired||Date.now()>=budgetEnd)return null;
        let record=await inspect(row,now,budget);
        if(!record.imageURL&&record.error==='timeout'&&(budget.expired||Date.now()>=budgetEnd))return null;
        // Retain still-issued publisher artwork through a transient metadata outage.
        if(!record.imageURL&&old?.imageURL&&old.origin!=='unsplash'&&validRecord(old,now)&&/timeout|network|dns|429|50[234]/.test(record.error))return old;
        if(!record.imageURL&&illustrations.enabled()&&!budget.expired&&Date.now()<budgetEnd){
          const photo=await deadline(illustrations.resolve(row,{previous:old,timeoutMs:budgetEnd-Date.now()}),budgetEnd-Date.now(),'timeout',()=>{budget.expired=true;}).catch(()=>null);
          if(photo?.url)record={...record,imageURL:photo.url,imageHash:hash(photo.url),origin:'unsplash',width:dimension(photo.width),height:dimension(photo.height),error:null,cacheUntil:now+SUCCESS_MS,mappingUntil:now+MAPPING_MS,kind:photo.kind,provider:photo.provider,credit:photo.credit,photographerURL:photo.photographerURL,providerURL:photo.providerURL,photoID:photo.photoID};
        }
        return record;
      }));
      const task=pending.get(row.id);
      const record=await task;return {row,record,task,retained:record===old,error:record?null:'resolution_pending'};
    }));
    const changed=[...new Map(output.filter(x=>x.record&&!x.retained).map(x=>[x.record.id,x.record])).values()];
    let persisted=true;
    if(storage&&changed.length){try{
      const committed=await deadline(storage.writeMany(changed),STORE_TIMEOUT_MS);
      // A slower cold request may lose to a newer preview selection. Return the
      // transaction's winning metadata instead of reviving its stale miss.
      if(Array.isArray(committed))for(const record of committed){
        const index=changed.findIndex(x=>x.id===record.id&&x.sourceURL===record.sourceURL);if(index<0)continue;
        if(permittedRecord(record,now)){changed[index]=record;for(const item of output)if(item.record?.id===record.id)item.record=record;}
        else {
          // An invalidation may win the transaction too. Never return or cache
          // the older successful candidate after the durable store rejected it.
          changed.splice(index,1);const old=cache.get(record.id);if(old&&old.checkedAt<=record.checkedAt)cache.delete(record.id);
          const key=record.id+':'+record.imageHash;mappings.delete(key);const oldBytes=bytes.get(key);if(oldBytes){byteSize-=oldBytes.body.length;bytes.delete(key);}
          for(const item of output)if(item.record?.id===record.id){item.record=null;item.error='resolution_pending';}
        }
      }
    }catch{persisted=false;}}
    if(persisted){for(const record of changed)remember(record);if(storage?.cleanup)await deadline(Promise.resolve(storage.cleanup(now)),400).catch(()=>{});}
    // Keep the resolved metadata promise until its durable write finishes, so
    // a second request during Firestore latency does not fetch it again.
    for(const item of output)if(item.task&&pending.get(item.row.id)===item.task)pending.delete(item.row.id);
    return [...output.map(x=>x.error?unavailable(x.row,x.error,now):!x.retained&&!persisted?unavailable(x.row,'storage_unavailable',now):publicRow(x.row,x.record)),...rows.slice(count).map(row=>unavailable(row,'batch_limit',now))];
  }

  // Refresh only issued metadata. No publisher page, image, or illustration API
  // request runs here. The durable batch also observes repairs by another instance.
  async function cached(rows,{now=clock()}={}) {
    if(!Array.isArray(rows))return [];
    const invalidated=new Set();
    const valid=rows.filter(row=>row&&HASH.test(row.id||'')&&Reader.articleId(row.url)===row.id),ids=[...new Set(valid.map(row=>row.id))].slice(0,200);
    if(storage&&ids.length)try{
      const saved=await deadline(storage.readMany(ids),STORE_TIMEOUT_MS);
      for(const record of saved){
        if(!ids.includes(record.id))continue;
        if(record.invalidated){invalidated.add(proxyURL(record));if(cache.get(record.id)?.imageHash===record.imageHash)cache.delete(record.id);}
        else if(permittedRecord(record,now))remember(record);
      }
    }catch{/* Keep the last valid selection during a metadata-store outage. */}
    return rows.map(row=>{
      const record=cache.get(row.id);
      if(record?.sourceURL===row.url&&permittedRecord(record,now)&&(!row.imageUrl||record.checkedAt>=(Date.parse(row.imageCheckedAt)||0)))return publicRow(row,record);
      if(invalidated.has(row.imageUrl)||(row.imageKind==='illustrative'&&!illustrations.enabled()))return unavailable(row,'resolution_pending',now);
      return row;
    });
  }

  async function repair(row,failedURL){
    if(typeof failedURL!=='string'||failedURL.length>4096)return false;
    const now=clock();let record=cache.get(row.id);
    if(!validRecord(record,now)&&storage)try{record=(await deadline(storage.readMany([row.id]),STORE_TIMEOUT_MS)).find(x=>x.id===row.id);}catch{}
    if(!permittedRecord(record,now)||record.sourceURL!==row.url||publicRow(row,record).imageUrl!==failedURL)return false;
    try{
      const response=await request(record.imageURL,{timeoutMs:2500,maxBytes:131072,prefix:true,headers:{Accept:'image/webp,image/png,image/jpeg',Referer:record.refererURL}});
      imageInfo(response.body,response.headers['content-type']);return false;
    }catch(error){
      // Client-side network errors are not permission to replace a valid photo.
      if(!/^(?:http_(?:400|403|404|410)|invalid_image|invalid_content_type|too_large)$/.test(errorCode(error)))return false;
      cache.delete(row.id);mappings.delete(row.id+':'+record.imageHash);
      if(storage?.invalidate)try{await deadline(storage.invalidate(row.id,record.imageHash),STORE_TIMEOUT_MS);}catch{}
      return true;
    }
  }
  async function preview({id,url,imageFailed}){
    const sourceURL=Reader.safeURL(url);
    if(!sourceURL||sourceURL!==url||!HASH.test(id||'')||Reader.articleId(sourceURL)!==id)throw Object.assign(new Error('Invalid preview identity'),{status:400});
    let known=cache.get(id);
    if(!known&&storage)try{known=(await deadline(storage.readMany([id]),STORE_TIMEOUT_MS)).find(x=>x.id===id);}catch{}
    const previouslyIssued=known?.version===1&&known.id===id&&known.sourceURL===sourceURL;
    const parsed=new URL(sourceURL),google=parsed.hostname==='news.google.com'&&/^\/(?:rss\/)?articles\/[A-Za-z0-9_-]+$/.test(parsed.pathname);
    if(!previouslyIssued&&!Reader.approvedPageURL({url:sourceURL})&&!google)throw Object.assign(new Error('Preview source is not approved'),{status:404});
    if(validRecord(known,clock()))remember(known);
    const row={id,url:sourceURL};if(imageFailed)await repair(row,imageFailed);
    const [resolved]=await enrich([row]);
    const fields=['id','url','imageUrl','imageWidth','imageHeight','imageCheckedAt','imageStatus','imageError','imageOrigin','imageKind','imageProvider','imageCredit','imagePhotographerURL','imageProviderURL'];
    return Object.fromEntries(fields.map(key=>[key,resolved[key]??null]));
  }

  function keepBytes(key,value){const old=bytes.get(key);if(old)byteSize-=old.body.length;bytes.delete(key);bytes.set(key,value);byteSize+=value.body.length;while(byteSize>MAX_BYTE_CACHE||bytes.size>32){const first=bytes.keys().next().value;byteSize-=bytes.get(first).body.length;bytes.delete(first);}}
  async function imageHandler(req,res){
    const set=(key,value)=>res.set(key,value);
    set('Access-Control-Allow-Origin','*');set('X-Content-Type-Options','nosniff');set('Cache-Control','no-store');
    if(req.method==='OPTIONS'){set('Access-Control-Allow-Methods','GET');return res.status(204).send('');}
    if(req.method!=='GET')return res.status(405).json({error:'Use GET'});
    const {id,v,...rest}=req.query||{};
    if(typeof id!=='string'||typeof v!=='string'||!HASH.test(id)||!HASH.test(v)||Object.keys(rest).some(key=>key!=='kind'))return res.status(400).json({error:'Invalid image identifier'});
    const now=clock();let record=mappings.get(id+':'+v);
    if(!validRecord(record,now)||record.imageHash!==v){
      if(storage){try{record=await deadline(storage.readMapping(id,v),STORE_TIMEOUT_MS);}catch{return res.status(503).json({error:'Image temporarily unavailable'});}}
    }
    if(!validRecord(record,now)||record.id!==id||!record.imageURL||record.imageHash!==v||record.origin==='unsplash')return res.status(404).json({error:'Image unavailable'});
    remember(record);
    const key=id+':'+v;
    try{
      let result=bytes.get(key);
      if(!result||result.until<=now){
        if(!imagePending.has(key)){
          // The same global concurrency bound also protects proxy requests.
          const task=limited(async()=>{
            const response=await request(record.imageURL,{timeoutMs:IMAGE_TIMEOUT_MS,maxBytes:MAX_IMAGE_BYTES,headers:{Accept:'image/webp,image/png,image/jpeg',Referer:record.refererURL}});
            // A partial upstream response cannot be served as a complete image.
            if(response.status!==200)throw failure('invalid_image');
            const info=imageInfo(response.body,response.headers['content-type']);
            const value={body:response.body,mime:info.mime,until:Math.min(record.mappingUntil,clock()+SUCCESS_MS)};keepBytes(key,value);return value;
          }).finally(()=>imagePending.delete(key));imagePending.set(key,task);
        }
        result=await imagePending.get(key);
      }
      set('Content-Type',result.mime);set('Content-Length',String(result.body.length));set('Content-Security-Policy',"default-src 'none'; sandbox");
      set('Cache-Control','public, max-age='+Math.max(0,Math.min(3600,Math.floor((Math.min(result.until,record.mappingUntil)-now)/1000))));
      return res.status(200).send(result.body);
    }catch(error){
      // Stable image failures must not pin every client to the same broken URL
      // for six hours. Invalidate only this version, never a newer selection.
      if(/^(?:http_(?:400|403|404|410)|invalid_image|invalid_content_type|too_large)$/.test(errorCode(error))){
        const latest=cache.get(id);if(latest?.imageHash===v)cache.delete(id);mappings.delete(key);
        const oldBytes=bytes.get(key);if(oldBytes){byteSize-=oldBytes.body.length;bytes.delete(key);}
        if(storage?.invalidate)try{await deadline(storage.invalidate(id,v),STORE_TIMEOUT_MS);}catch{}
      }
      return res.status(502).json({error:'Publisher image temporarily unavailable'});
    }
  }
  return {enrich,cached,imageHandler,repair,preview};
}

const service=createService();
module.exports={...service,createService,_test:{safeRemoteURL,isPublicAddress,createTransport,extractCandidates,imageInfo,validRecord,createFirestoreStorage,SUCCESS_MS,MISS_MS,MAPPING_MS,COLLECTION,MAX_IMAGE_BYTES}};
