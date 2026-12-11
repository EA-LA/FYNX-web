'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const assert = require('node:assert/strict');
// Fake Firebase responses and a minimal DOM keep race ordering deterministic.
async function regression(source) {
  function assert(condition, label) { if (!condition) throw Error(label); }
  function deferred() { let resolve, reject; const promise = new Promise((a,b)=>{resolve=a;reject=b;}); return {promise,resolve,reject}; }
  function fixture() {
    const reads=[], writes=[], events=[];
    let day='2026-12-04', change, tick, totals={bull:3,bear:3};
    class Node {
      constructor(tag) { this.tag=tag; this.children=[]; this.attributes={}; this.style={}; this.handlers={}; this.textContent=''; }
      append(...children) { this.children.push(...children); }
      replaceChildren() { this.children=[]; }
      setAttribute(key,value) { this.attributes[key]=value; }
      addEventListener(key,fn) { this.handlers[key]=fn; }
    }
    const host=new Node('section');
    const document={getElementById:()=>host,createElement:tag=>new Node(tag),createTextNode:s=>s,dispatchEvent:e=>events.push(e.detail),hidden:false};
    const deps={
      document, auth:{},app:{},onAuthStateChanged:(_,fn)=>{change=fn;},
      getFirestore:()=>({}), collection:(_, ...parts)=>parts, doc:(...parts)=>parts.flat(),
      getDoc:ref=>{const d=deferred(); reads.push({...d,ref});return d.promise;},
      setDoc:(ref,data)=>{const d=deferred();writes.push({...d,ref,data});return d.promise;},
      serverTimestamp:()=>null,query:(...args)=>args,where:(...args)=>args,
      getCountFromServer:async q=>({data:()=>({count:totals[q[1][2]]})}),
      Intl:{DateTimeFormat:class {format(){return day;}}},
      CustomEvent:class {constructor(_,init){this.detail=init.detail;}},
      setInterval:fn=>{tick=fn;}
    };
    new Function(...Object.keys(deps),source.replace(/^import .*;\s*$/gm,''))(...Object.values(deps));
    const flatten=n=>typeof n==='string' ? [] : [n,...n.children.flatMap(flatten)];
    return {reads,writes,events,setTotals:(bull,bear)=>{totals={bull,bear};}, signIn:uid=>change(uid?{uid}:null),tick:()=>tick(),setDay:d=>{day=d;},
      pressed:()=>flatten(host).filter(n=>n.attributes['aria-pressed']==='true').map(n=>n.textContent),
      buttons:()=>flatten(host).filter(n=>n.attributes['aria-pressed']!==undefined),
      text:()=>flatten(host).map(n=>n.textContent).join(' '),
      click:()=>flatten(host).find(n=>n.textContent==='Higher ▲').handlers.click(),
      tap:label=>flatten(host).find(n=>n.textContent===label).handlers.click(),
      find:pred=>flatten(host).find(pred),
      resolveRead:(i,side)=>reads[i].resolve({exists:()=>!!side,data:()=>({side})})};
  }
  const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  async function ready() { const f=fixture(); f.signIn('A'); f.resolveRead(0,'bull'); await flush(); return f; }
  const cases=[
    ['zero totals cannot imply a 100 percent lower split',async()=>{
      const f=fixture(); f.setTotals(0,0); f.signIn('A'); f.resolveRead(0,'bull'); await flush();
      assert(f.pressed()[0]==='Higher ▲','own vote must remain visible');
      assert(!f.text().includes('100%'),'fabricated split');
      assert(f.text().includes('temporarily unavailable'),'missing pending totals message');
      assert(f.events.at(-1).available===false,'inconsistent aggregate published');
      f.setTotals(1,0);f.tick();f.resolveRead(1,'bull');await flush();
      assert(f.text().includes('Higher 100%'),'valid split did not recover');
      assert(f.events.at(-1).total===1,'valid aggregate did not recover');
    }],
    ['aggregate excluding own side is not published',async()=>{
      const f=fixture(); f.setTotals(15,0); f.signIn('A'); f.resolveRead(0,'bear'); await flush();
      assert(f.pressed()[0]==='Lower ▼','own vote missing');
      assert(!f.text().includes('Higher 100%'),'misleading split');
      assert(f.events.at(-1).available===false,'inconsistent aggregate sent to mood index');
    }],
    ['zero totals without own vote remain a valid empty state',async()=>{
      const f=fixture(); f.setTotals(0,0);f.signIn('A');f.resolveRead(0,null);await flush();
      assert(f.text().includes('Be the first to vote today'),'empty state lost');
      assert(f.events.at(-1).available===true && f.events.at(-1).total===0,'legitimate zero aggregate suppressed');
    }],
    ['account transition clears previous selection',async()=>{
      const f=await ready(); assert(f.pressed().length===1,'initial selection');
      f.signIn('B'); assert(f.pressed().length===0,'old account selection leaked');
      assert(f.events.at(-1).available===false,'old poll event remains available');
      f.resolveRead(1,'bear'); await flush(); assert(f.pressed()[0]==='Lower ▼','new selection missing');
    }],
    ['late failed save cannot restore signed-out controls',async()=>{
      const f=await ready(); const save=f.click(); f.signIn(null); f.writes[0].reject(Error('offline')); await save;
      assert(f.buttons().length===0,'signed-out vote controls restored');assert(f.events.at(-1).available===false,'signed-out event');
    }],
    ['late successful save cannot refresh another account',async()=>{
      const f=await ready();const save=f.click();f.signIn('B');f.writes[0].resolve();await flush();
      assert(f.reads.length===2,'old save triggered another account read');
      f.resolveRead(1,'bear');await save;await flush();assert(f.pressed()[0]==='Lower ▼','new account result lost');
    }],
    ['periodic refresh does not interrupt an active save',async()=>{
      const f=await ready();const save=f.click();f.tick();assert(f.reads.length===1,'poll interrupted save');
      assert(f.buttons().every(b=>b.disabled),'buttons enabled while saving');
      f.writes[0].resolve();await flush();assert(f.reads.length===2,'save did not refresh');
      f.resolveRead(1,'bull');await save;await flush();assert(f.pressed()[0]==='Higher ▲','saved selection lost');
    }],
    ['stale previous-day button refreshes instead of writing',async()=>{
      const f=await ready();f.setDay('2026-12-05');const action=f.click();
      assert(f.writes.length===0,'wrote against stale day UI');assert(f.pressed().length===0,'old day selection remains');
      assert(f.events.at(-1).available===false,'old day aggregate remains');
      f.resolveRead(1,null);await action;await flush();assert(f.buttons().every(b=>!b.disabled),'new day unavailable');
    }],
    ['read completing after midnight reloads current day',async()=>{
      const f=fixture();f.signIn('A');f.setDay('2026-12-05');f.resolveRead(0,'bull');await flush();
      assert(f.reads.length===2,'old day read accepted');assert(f.pressed().length===0,'old day selection published');
      f.resolveRead(1,null);await flush();assert(f.buttons().every(b=>!b.disabled),'current day not loaded');
    }],
    ['out-of-order account reads do not overwrite active account',async()=>{
      const f=fixture();f.signIn('A');f.signIn('B');f.resolveRead(1,'bear');await flush();f.resolveRead(0,'bull');await flush();
      assert(f.pressed()[0]==='Lower ▼','stale account read accepted');
    }],
    ['box shows S&P 500, BTC and XAU/USD and reads only the selected market',async()=>{
      const f=await ready();const tabs=()=>f.buttons().length; void tabs;
      assert(f.text().includes('S&P 500')&&f.text().includes('BTC')&&f.text().includes('XAU/USD'),'headline markets missing');
      assert(f.reads.length===1&&!f.reads[0].ref.includes('markets'),'S&P must keep its original path');
      const before=f.events.length;f.tap('BTC');assert(f.reads.length===2,'BTC not loaded');
      assert(f.reads[1].ref.join('/')==='communityVotes/2026-12-04/markets/btc/votes/A','wrong BTC path '+f.reads[1].ref.join('/'));
      assert(f.text().includes('Where will Bitcoin close today?'),'BTC question missing');
      f.resolveRead(1,'bear');await flush();assert(f.pressed()[0]==='Lower ▼','BTC selection missing');
      assert(f.events.length===before,'BTC vote must not feed the S&P Mood Index');
      const save=f.click();assert(f.writes[0].ref.join('/')==='communityVotes/2026-12-04/markets/btc/votes/A','BTC write path');f.writes[0].resolve();await flush();f.resolveRead(2,'bull');await save;await flush();
      assert(f.pressed()[0]==='Higher ▲','BTC changed vote missing');
    }],
    ['search finds another market and votes on it',async()=>{
      const f=await ready();f.tap('＋ Market');const input=f.find(n=>n.tag==='input');assert(input,'search input missing');
      input.value='eurusd';input.handlers.input();const hit=f.find(n=>n.attributes.role==='option'&&n.children[0]&&n.children[0].textContent==='EUR/USD');assert(hit,'EUR/USD not found');
      hit.handlers.click();assert(f.reads.at(-1).ref.join('/').endsWith('markets/eurusd/votes/A'),'EUR/USD not loaded');
      assert(f.text().includes('Where will EUR/USD close today?'),'EUR/USD question missing');
      assert(f.text().includes('EUR/USD')&&f.text().includes('BTC'),'picked market chip missing');
    }],
    ['current-account failed save remains retryable',async()=>{
      const f=await ready();const save=f.click();f.writes[0].reject(Error('offline'));await save;
      assert(f.buttons().every(b=>!b.disabled),'current account cannot retry');assert(f.text().includes('could not be saved'),'error message missing');
    }]
  ];
  const results=[];
  for(const [name,fn] of cases){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e)});}}
  return results;
}
test('home community poll session and day races', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/home-poll.js'), 'utf8');
  const results = await regression(source);
  for (const result of results) assert.ok(result.pass, result.name + ': ' + (result.error || ''));
});
