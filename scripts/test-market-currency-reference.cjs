'use strict';
const assert=require('node:assert/strict'), {test}=require('node:test'), fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.resolve(__dirname,'../'+(process.env.CURRENCY_BASELINE?'main-currencies.html':'markets/currencies.html')),'utf8');
const rate={base:'EUR',quote:'USD',date:'2026-06-26',rate:1.2};
const noRate=/^Reference rate unavailable.*No sample rate is substituted\.$/;
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function open(t,payload){
 const d=new JSDOM(html,{url:'https://www.fynxfinanceworld.com/markets/currencies',runScripts:'outside-only'});
 t.after(()=>d.window.close());
 const w=d.window, get=id=>w.document.getElementById(id), calls=[];
 Object.defineProperty(w.AbortSignal,'timeout',{value:()=>new w.AbortController().signal,configurable:true});
 const fetchResponse=async (body)=>({ok:true,json:async()=>await body});
 w.fetch=async url=>{calls.push(url);return fetchResponse(calls.length===1?payload:rate);};
 w.eval([...w.document.scripts].find(s=>s.textContent.includes('async function convertFx()')).textContent);
 await flush();
 return {w,get,calls,out:()=>get('fxResult').textContent};
}

test('accepts a matching rate on an actual non-future observation date',async t=>{
 const app=await open(t,rate);
 assert.match(app.out(),/1,000 EUR ≈ 1,200 USD · Rate 1.2 · Observation 2026-06-26/);
 assert.deepEqual(app.calls,['https://api.frankfurter.dev/v2/providers/ecb/rate/eur/usd']);
});
for(const [name,change] of Object.entries({
 'reversed pair':{base:'USD',quote:'EUR'},
 'wrong quote only':{quote:'JPY'},
 'non-ASCII currency code':{quote:'UſD'},
 'missing identifiers':{base:undefined,quote:undefined},
 'invalid day':{date:'2026-02-30'},
 'date with timestamp':{date:'2026-06-26T00:00:00Z'},
 'future day':{date:'2099-12-31'},
 'invalid rate':{rate:'1.2'}
})){
 test('withholds a numeric result for '+name,async t=>{
  const app=await open(t,{...rate,...change});
  assert.match(app.out(),noRate);
  assert.doesNotMatch(app.out(),/≈/);
 });
}
test('accepts case-insensitive ASCII currency identifiers, including a valid leap day',async t=>{
 const app=await open(t,{...rate,base:'eur',quote:'usd',date:'2024-02-29'});
 assert.match(app.out(),/1,200 USD.*Observation 2024-02-29/);
});
test('an invalid response still allows retry; blank and zero amounts remain distinct',async t=>{
 const app=await open(t,{...rate,quote:'JPY'});
 assert.match(app.out(),noRate);
 app.get('amount').value='';await app.w.convertFx();
 assert.match(app.out(),/^Enter a valid/);
 assert.equal(app.calls.length,1);
 app.get('amount').value='0';await app.w.convertFx();
 assert.match(app.out(),/^0 EUR ≈ 0 USD/);
 assert.equal(app.calls.length,2);
});
test('a late old-pair response cannot clear or overwrite the new valid conversion',async t=>{
 let settle;
 const late=new Promise(r=>{settle=r;});
 const app=await open(t,late);
 app.w.fetch=async url=>{
  app.calls.push(url);
  return {ok:true,json:async()=>({base:'USD',quote:'JPY',rate:145,date:'2026-06-25'})};
 };
 app.get('pair').value='USDJPY';
 app.get('pair').dispatchEvent(new app.w.Event('change'));
 await flush();
 assert.match(app.out(),/^1,000 USD ≈ 145,000 JPY/);
 settle({...rate,base:'CHF'});await flush();
 assert.match(app.out(),/^1,000 USD ≈ 145,000 JPY/);
 assert.equal(app.calls.at(-1),'https://api.frankfurter.dev/v2/providers/ecb/rate/usd/jpy');
});
