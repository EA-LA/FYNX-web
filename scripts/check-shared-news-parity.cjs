'use strict';
// Compare one captured response through both production adapters, so a refresh
// between two requests cannot masquerade as a client mismatch.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const [input,nativeFile,output]=process.argv.slice(2);
if(!input||!nativeFile||!output)throw new Error('Usage: node scripts/check-shared-news-parity.cjs response.json native-rows.json report.json');
const response=JSON.parse(fs.readFileSync(input,'utf8'));
const native=JSON.parse(fs.readFileSync(nativeFile,'utf8'));
const keys=['id','title','source','category','url','publishedAt','imageUrl','imageWidth','imageHeight','summary'];
const canonical=row=>Object.fromEntries(keys.map(key=>[key,row[key]??null]));
(async()=>{
 const requests=[],cache=new Map();
 const context={URL,URLSearchParams,AbortController,Date,console,setTimeout,clearTimeout,
  location:{hostname:'www.fynxfinanceworld.com'},localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
  fetch:async url=>{requests.push(String(url));return {ok:true,status:200,text:async()=>JSON.stringify(response),json:async()=>JSON.parse(JSON.stringify(response))};}};
 context.window=context;
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../assets/js/market-intelligence-data.js'),'utf8'),context);
 const value=await context.FYNXMarketIntelligenceData.loadHeadlines(response.category||'all',{edition:response.edition||'us',force:true});
 const web=JSON.parse(JSON.stringify(value.items.slice(0,20).map(canonical)));
 const expected=response.items.slice(0,20).map(canonical);
 assert.equal(response.schemaVersion,2,'Endpoint must serve the canonical contract');
 assert(expected.length>0,'Cannot claim parity from an empty feed');
 assert.deepEqual(web,expected,'Website changes canonical stories/order/fields');
 assert.deepEqual(native,expected,'Native decoder or image policy changes canonical stories/order/fields');
 const missing=response.items.map((row,index)=>({position:index+1,id:row.id,title:row.title,source:row.source,url:row.url,reason:row.imageError||row.imageStatus||'unspecified'})).filter((_,i)=>response.items[i].imageUrl===null);
 assert(missing.every(x=>x.reason!=='unspecified'),'Every missing image needs a reason');
 const report={checkedAt:new Date().toISOString(),environment:'Captured shared response passed through production website and native adapters',fetchedAt:response.fetchedAt,totalStories:response.items.length,comparedStories:expected.length,requestedComparisonCount:20,allCanonicalFieldsIdentical:true,fields:keys,websiteRequests:requests,missingImageCount:missing.length,missingImages:missing,first20:expected};
 fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({compared:expected.length,total:response.items.length,missingImages:missing.length,allCanonicalFieldsIdentical:true}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
