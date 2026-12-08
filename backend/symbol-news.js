'use strict';
const functions = require('firebase-functions/v1');
const {XMLParser,XMLValidator} = require('fast-xml-parser');
const aliases = require('./symbol-news-aliases.json');
const Reader = require('./news-reader.cjs');
const FeedStore=require('./news-feed-store.cjs');
const {createHash}=require('node:crypto');
const cache = new Map(),pending = new Map();
const DAY = 86400000,FRESH_MS = 300000,MAX_BYTES = 2000000;
function queryFor(raw) {
  const input = typeof raw === 'string' ? raw.trim() : '';
  if (!input || input.length > 80 || /^[a-z][a-z\d+.-]*:\/\//i.test(input) || /^\/\//.test(input) || !/^[\p{L}\p{N} .&/^:_-]+$/u.test(input)) throw new Error('Enter a symbol or company name (up to 80 characters).');
  const key = input.toUpperCase().replace(/^[A-Z]+:/,'').replace(/[/^]/g,'');
  return {input,query:aliases[key] || input,persistable:Object.hasOwn(aliases,key)};
}
function parse(xml,now = Date.now(),windowHours=24) {
  if (typeof xml !== 'string' || Buffer.byteLength(xml) > MAX_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error('Invalid publisher response');
  const data = new XMLParser({ignoreAttributes:false}).parse(xml);
  if (!data.rss || !Object.hasOwn(data.rss,'channel')) throw new Error('Invalid publisher response');
  const raw = data.rss.channel?.item,seen = new Set();
  return (Array.isArray(raw) ? raw : raw ? [raw] : []).flatMap(item => {
    const link = Reader.safeURL(item.link),title = Reader.plain(item.title,500);
    // Use the shared strict publication parser without importing its function
    // until runtime, after market-feed has completed module initialisation.
    const date = require('./market-feed')._test.publicationTime(item.pubDate);
    if (!title || !link || !Number.isFinite(date) || date > now + 300000 || now - date > windowHours*3600000 || seen.has(link)) return [];
    seen.add(link);
    const source = Reader.plain(item.source?.['#text'] || item.source || 'Publisher',160);
    return [{title,link,pubDate:new Date(date).toISOString(),author:source,source,description:'',via:'Google News'}];
  }).sort((a,b) => Date.parse(b.pubDate)-Date.parse(a.pubDate)).slice(0,100);
}
function matchesQuery(title,query){
  const words=String(title).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  return query.split(/\s+OR\s+/).some(term=>{
    const needed=term.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
    return needed.filter(word=>word!=='stock').every(word=>words.includes(word));
  });
}
async function search(raw,{windowHours=24}={}) {
  const hours=require('./market-feed')._test.historyWindow(windowHours),indexHours=hours>24?168:24;
  const {input,query,persistable}=queryFor(raw),key='symbol:us:'+createHash('sha256').update(query).digest('hex')+':'+indexHours;
  let old=cache.get(key);const now=Date.now();
  const present=data=>({...data,query:input,windowHours:hours,retentionHours:hours,items:data.items.filter(item=>now-Date.parse(item.pubDate)<=hours*3600000)});
  if(old&&now-Date.parse(old.fetchedAt)<FRESH_MS)return present(old);
  if(pending.has(key))return present(await pending.get(key));
  const task=(async()=>{
    if(!old&&persistable)try{old=await FeedStore.read(key);}catch{}
    if(old&&Date.now()-Date.parse(old.fetchedAt)<FRESH_MS)return old;
    try{
      const url='https://news.google.com/rss/search?'+new URLSearchParams({q:query+' when:'+(indexHours>24?'7d':'1d'),hl:'en-US',gl:'US',ceid:'US:en'});
      const response=await Reader.boundedFetch(url,{timeoutMs:4200,maxBytes:MAX_BYTES,accept:'application/rss+xml,application/xml'});
      const fetchedAt=new Date().toISOString();
      const current=parse(response.text,Date.now(),indexHours).filter(item=>matchesQuery(item.title,query)).map(item=>({...item,sourceId:'google',sourceFetchedAt:fetchedAt,sourceCached:false,edition:'us',category:'stocks',symbol:input}));
      const ids=new Set(current.map(x=>Reader.articleId(x.link))),history=(old?.items||[]).filter(x=>Date.now()-Date.parse(x.pubDate)<=indexHours*3600000&&!ids.has(Reader.articleId(x.link))).map(x=>({...x,sourceCached:true}));
      const result={query:input,items:[...current,...history].sort((a,b)=>Date.parse(b.pubDate)-Date.parse(a.pubDate)).slice(0,200),fetchedAt,stale:false,windowHours:indexHours,source:'Google News RSS',freshForMs:FRESH_MS,retentionHours:indexHours,sources:[{id:'google',name:'Google News aggregation',website:'https://news.google.com',status:'fresh',fetchedAt,message:'Updated from source'}]};
      cache.delete(key);cache.set(key,result);while(cache.size>64)cache.delete(cache.keys().next().value);
      try{if(persistable)await FeedStore.write(key,result);}catch{result.feedStorageStatus='unavailable';}return result;
    }catch(error){
      if(old?.items?.some(item=>Date.now()-Date.parse(item.pubDate)<=indexHours*3600000))return {...old,stale:true,items:old.items.map(item=>({...item,sourceCached:true})),sources:(old.sources||[]).map(source=>({...source,status:'cached',message:'Refresh unavailable; showing retained coverage'}))};
      throw error;
    }finally{pending.delete(key);}
  })();pending.set(key,task);return present(await task);
}
exports.webSymbolNews = functions.runWith({timeoutSeconds:20,memory:'256MB',maxInstances:3}).https.onRequest(async (req,res) => {
  res.set('Access-Control-Allow-Origin','*');res.set('X-Content-Type-Options','nosniff');
  if (req.method==='OPTIONS') {res.set('Access-Control-Allow-Methods','GET');return res.status(204).send('');}
  if (req.method!=='GET') return res.status(405).json({error:'Use GET'});
  try {queryFor(req.query.q);} catch(error) {return res.status(400).json({error:error.message});}
  try {
    const result=await search(req.query.q),remaining=Math.max(0,Math.floor((FRESH_MS-(Date.now()-Date.parse(result.fetchedAt)))/1000));
    res.set('Cache-Control',remaining ? 'public,max-age='+Math.min(60,remaining) : 'no-store');return res.json(result);
  } catch {res.set('Cache-Control','no-store');return res.status(503).json({error:'Publisher news is temporarily unavailable. Please retry.'});}
});
exports._test = {queryFor,parse,search,matchesQuery,cache,pending};
