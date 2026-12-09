'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const test = require('node:test'), assert = require('node:assert/strict');
const app = fs.readFileSync(path.join(__dirname,'../assets/js/terminal/app.js'),'utf8');
const block = app.slice(app.indexOf('  /* --- TOOLS: calculators'), app.indexOf('  function renderJournal(host)'));
assert.match(block, /function calculator\(/);
const now = Date.parse('2026-12-09T08:00:00Z');
const iso = delta => new Date(now + delta).toISOString();
const q = (price, delta = 0, extra = {}) => ({price,asOf:iso(delta),source:'Fixture quote',...extra});

function fixture({snapshot={},live={},symbol={},pair='USDJPY',compact=false}={}){
 let clock=now;
 function el(tag,className='',text=''){
  const listeners={};
  return {tag,className,text,children:[],value:'',isConnected:true,
   append(...items){this.children.push(...items);},
   replaceChildren(...items){this.children=items;},
   addEventListener(name,fn){listeners[name]=fn;},
   fire(name){listeners[name]?.({preventDefault(){}});}};
 }
 const state={quotes:live,symQuotes:symbol,edge:{markets:[{symbol:'USDJPY',state:{close:{value:158.937}}}]}};
 const ctx={el,document:{createElement:el},S:state,M:{PAIRS:['EURUSD','USDJPY','EURJPY','EURGBP'].map(id=>({id}))},
  EDGE:{EURUSD:[null,.0001,5],USDJPY:[null,.01,3],EURJPY:[null,.01,3],EURGBP:[null,.0001,5],XAUUSD:[null,.1,2]},
  EDGE_TO_FX:{EURUSD:'EURUSD=X',USDJPY:'JPY=X',EURJPY:'EURJPY=X',EURGBP:'EURGBP=X',GBPUSD:'GBPUSD=X'},
  finite:Number.isFinite, MKQ:()=>snapshot, fmt:(v,d)=>v.toFixed(d),
  Date:class extends Date { static now(){return clock;} },
  quoteFor:id=>live[id]||snapshot[id]||null};
  vm.createContext(ctx);
  vm.runInContext(block,ctx);
  const host=el('div');
  ctx.calculator(host,'fx',{compact,preset:{pair}});
  const [form,out]=host.children;
  const cards=()=>Object.fromEntries(out.children.filter(x=>x.tag==='div').map(x=>x.children.map(y=>y.text)));
  const notes=()=>out.children.filter(x=>x.tag==='p').map(x=>x.text).join(' ');
  return {form,out,cards,notes,live,snapshot,symbol,now:t=>{clock=t;},refresh:()=>ctx.refreshFxCalcResults()};
}

test('FX rejects old, future, incomplete, nonpositive, stale, and daily-close quotes',()=>{
 for(const quote of [
  q(158.937,-31*60000), q(152,1000), {price:151}, {price:151,asOf:'2026-12-09'},
  q(0), q(-2), q(149,0,{stale:true}), q(149,0,{dailyClose:true}),
 ]){
  const f=fixture({snapshot:{'JPY=X':quote}});
  assert.equal(f.cards().LOTS,undefined);
  assert.match(f.notes(),/USD\/JPY conversion unavailable/);
 }
});

test('FX preserves USD arithmetic while withholding unobserved notional',()=>{
 for(const pair of ['EURUSD','XAUUSD']){
  const f=fixture({pair,snapshot:{[pair]:q(1.5,-86400000)}});
  assert.equal(f.cards().RISK,'$100.00');
  assert.equal(f.cards().LOTS,'0.50');
  assert.equal(f.cards().NOTIONAL,'—');
  assert.match(f.notes(),/Estimated notional unavailable/);
 }
});

test('FX keeps direct and inverse conversion mathematically correct and identifies the source',()=>{
 const f=fixture({live:{'JPY=X':q(150,-5000,{source:'Fixture relay',delayed:false})},snapshot:{'JPY=X':q(158.937,-86400000)}});
 assert.equal(f.cards().LOTS,'0.75');
 assert.match(f.notes(),/Fixture relay · 2026-12-09 07:59:55 UTC/);
 assert.doesNotMatch(f.notes(),/delayed/);
 const inv=fixture({pair:'EURGBP',snapshot:{'EURGBP=X':q(.85), 'GBPUSD=X':q(1.2)}});
 assert.equal(inv.cards().LOTS,'0.41');
 assert.equal(inv.cards().NOTIONAL,'$41,820');
 assert.match(inv.notes(),/GBPUSD conversion.*Fixture quote · delayed/);
});

test('current FX form recomputes from each observation and never carries a result past expiry',()=>{
 const f=fixture({compact:true});
 assert.equal(f.cards().LOTS,undefined);
 f.live['JPY=X']=q(150,-30*60000);
 f.refresh();
 assert.equal(f.cards().LOTS,'0.75','exact 30-minute boundary');
 assert.equal(f.cards().NOTIONAL,undefined,'compact layout unchanged');
 const stop=f.form.children[3].children[1];
 assert.equal(stop.value,20);
 f.now(now+1);f.refresh();
 assert.equal(f.cards().LOTS,undefined);
 f.symbol['JPY=X']=q(140);
 f.refresh();
 assert.equal(f.cards().LOTS,'0.70');
 assert.equal(stop.value,20);
});
