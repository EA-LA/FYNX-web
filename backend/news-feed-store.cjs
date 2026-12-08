'use strict';
// Public, bounded feed history. No full publisher bodies or account data.
const {createHash}=require('node:crypto');
const Reader=require('./news-reader.cjs');
const COLLECTION='fynxPublicNewsFeedSnapshots',DAY=86400000,MAX_ITEMS=300,MAX_BYTES=700000,TIMEOUT_MS=1200;
let override;
function database(){
  if(override!==undefined)return override;
  if(!process.env.K_SERVICE&&!process.env.FUNCTION_TARGET&&!process.env.FUNCTION_NAME&&!process.env.FIREBASE_CONFIG&&!process.env.FIRESTORE_EMULATOR_HOST)return null;
  const admin=require('firebase-admin');if(!admin.apps.length)admin.initializeApp();return admin.firestore();
}
async function bounded(operation){let timer;try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Feed storage timeout')),TIMEOUT_MS);})]);}finally{clearTimeout(timer);}}
function validKey(key){
  if(typeof key!=='string'||key.length>180)return false;
  const parts=key.split(':');
  if(parts[0]==='headlines'){
    const api=require('./market-feed')._test;
    return (parts.length===3||(parts.length===4&&parts[3]==='168'))&&Object.hasOwn(api.editions,parts[1])&&Object.hasOwn(api.queries,parts[2]);
  }
  if(parts[0]!=='symbol'||parts[1]!=='us'||parts.length!==4||!['24','168'].includes(parts[3]))return false;
  // Arbitrary user searches never allocate durable history documents.
  return Object.values(require('./symbol-news-aliases.json')).some(query=>createHash('sha256').update(query).digest('hex')===parts[2]);
}
const keyFor=key=>createHash('sha256').update(key).digest('hex');
function cleanItem(row,now){
  if(!row||typeof row!=='object')return null;
  const link=Reader.safeURL(row.link),published=Date.parse(row.pubDate),sourceFetchedAt=Date.parse(row.sourceFetchedAt);
  if(!link||!Number.isFinite(published)||published>now+300000||published<=now-7*DAY||typeof row.title!=='string'||!row.title.trim())return null;
  const item={title:Reader.plain(row.title,1200),link,pubDate:new Date(published).toISOString(),source:Reader.plain(row.source,160)||'Publisher',description:'',sourceCached:row.sourceCached===true,sourceId:Reader.plain(row.sourceId,80),via:row.via==='Google News'?'Google News':null,edition:Reader.plain(row.edition,24),category:Reader.plain(row.category,24),kind:row.kind==='analysis'?'analysis':'headline'};
  // Reuse the reader's already bounded extract; never archive raw RSS bodies.
  const brief=Reader.createBrief(row,{now});
  if(brief.coverageLevel!=='headline-only')item.description=[brief.summary,...(brief.keyPoints||[]).map(x=>x.text)].filter(Boolean).join(' ').split(/\s+/).slice(0,78).join(' ');
  if(typeof row.symbol==='string')item.symbol=row.symbol.slice(0,80);
  if(Number.isFinite(sourceFetchedAt)&&sourceFetchedAt<=now+300000)item.sourceFetchedAt=new Date(sourceFetchedAt).toISOString();
  if(['editorial','letter','guest-essay','briefing','obituary','opinion'].includes(row.editorialType))item.editorialType=row.editorialType;
  if(row.feedPreview&&typeof row.feedPreview.url==='string'&&row.feedPreview.url.length<=2048&&/^https?:\/\//.test(row.feedPreview.url))item.feedPreview={url:row.feedPreview.url,origin:'feed'};
  return item;
}
function normalize(key,data,now=Date.now()){
  if(!validKey(key)||!data||!Array.isArray(data.items)||!Array.isArray(data.sources))return null;
  const fetched=Date.parse(data.fetchedAt);if(!Number.isFinite(fetched)||fetched>now+300000||fetched<=now-7*DAY)return null;
  const [kind,edition,desk]=key.split(':'),category=kind==='symbol'?'stocks':desk;
  const seen=new Set(),items=data.items.filter(x=>x&&(!x.edition||x.edition===edition)&&(!x.category||x.category===category)).map(x=>cleanItem({...x,edition,category},now)).filter(Boolean).sort((a,b)=>Date.parse(b.pubDate)-Date.parse(a.pubDate)).filter(row=>{const id=Reader.articleId(row.link);if(seen.has(id))return false;seen.add(id);return true;}).slice(0,MAX_ITEMS);
  const sources=data.sources.slice(0,20).filter(x=>x&&typeof x.id==='string').map(x=>({id:Reader.plain(x.id,80),name:Reader.plain(x.name,160),website:Reader.safeURL(x.website),status:['fresh','cached','unavailable'].includes(x.status)?x.status:'unavailable',fetchedAt:Number.isFinite(Date.parse(x.fetchedAt))&&Date.parse(x.fetchedAt)<=now+300000?new Date(x.fetchedAt).toISOString():null,message:Reader.plain(x.message,180)}));
  const result={schemaVersion:1,key,items,sources,fetchedAt:new Date(fetched).toISOString(),stale:!!data.stale,windowHours:data.windowHours===168?168:24};
  while(Buffer.byteLength(JSON.stringify(result))>MAX_BYTES&&result.items.length)result.items.pop();
  return result;
}
async function read(key,now=Date.now()){
  if(!validKey(key))return null;const db=database();if(!db)return null;
  const doc=await bounded(db.collection(COLLECTION).doc(keyFor(key)).get());
  if(!doc.exists)return null;const value=doc.data();
  return value.schemaVersion===1&&value.key===key?normalize(key,value,now):null;
}
async function write(key,data,now=Date.now()){
  const record=normalize(key,data,now);if(!record)throw new Error('Invalid feed snapshot');
  const db=database();if(!db)return;
  // Merge in a transaction so a slower server instance cannot erase newer
  // observations or retained history written by another request.
  await bounded(db.runTransaction(async transaction=>{
    const ref=db.collection(COLLECTION).doc(keyFor(key)),old=await transaction.get(ref),prior=old.exists&&old.data().key===key&&old.data().schemaVersion===1?normalize(key,old.data(),now):null;
    const newest=prior&&Date.parse(prior.fetchedAt)>Date.parse(record.fetchedAt)?prior:record;
    const combined=normalize(key,{...newest,items:[...newest.items,...(newest===record?prior?.items||[]:record.items)]},now);
    transaction.set(ref,{...combined,expiresAt:new Date(now+7*DAY)});
  }));
}
module.exports={read,write,_test:{normalize,cleanItem,validKey,keyFor,COLLECTION,MAX_ITEMS,MAX_BYTES,setDatabase(value){override=value;}}};
