'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const source=readFileSync(join(__dirname,'../assets/js/terminal/prime.js'),'utf8');

async function boot(closes,range='2y'){
 const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document,host=d.querySelector('main'),pages=new Map(),requests=[];
 const el=(tag,cls='',text='')=>{const n=d.createElement(tag);n.className=cls;n.textContent=text;return n;};
 const svg=(tag,attrs)=>{const n=d.createElementNS('http://www.w3.org/2000/svg',tag);Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));return n;};
 const rows=closes.map((close,i)=>({close,date:new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10),high:100,low:100}));
 const T={S:{},el,svg,btn:text=>el('button','',text),signed:(x,n,s='')=>x.toFixed(n)+s,tone:()=>'',fmt:String,finite:Number.isFinite,store:new Map([['vstat-range',JSON.stringify(range)]]),
  PANELS:{},PANEL_DESC:{},LINK_LABEL:{},RENDER:{},EXTRA_GROUPS:[],PAGE_NAMES:[],nameOf:s=>s,shortOf:s=>s,digitsOf:()=>2,resolve:s=>s,
  symHistory:(sym,r)=>{requests.push([sym,r]);return {rows};}};
 const PG={add:(id,_title,render)=>pages.set(id,render),setHead(){},chips:()=>el('div'),pageTabs:()=>el('div'),cards:()=>el('div'),section:(title,cls)=>{const n=el('section',cls);n.append(el('h2','',title));return n;},grid:()=>el('div'),sourceNote:t=>el('p','',t)};
 w.eval(source);w.FynxTerminalPlugins[0](T,PG);
 await pages.get('vstat')(host,'SYNTH',()=>true);
 const input=host.querySelector('#vstat-move-threshold'),status=host.querySelector('.pg-vstat-frequency [role=status]');
 const set=v=>{input.value=v;input.dispatchEvent(new w.Event('input'));return status.textContent;};
 return {w,host,input,status,set,requests};
}

test('VSTAT counts inclusive positive and negative moves without bridging or imputing invalid closes',async()=>{
 // Each block contributes exactly +2% and -2% pairs, not the moves across invalid rows.
 const closes=Array.from({length:14},()=>[100,102,0,100,98,null]).flat();
 const {w,input,status,set,requests}=await boot(closes);
 try {
  assert.ok(input);
  assert.equal(input.labels[0].textContent,'Move threshold (%)');
  assert.equal(status.textContent,'Up: 14 of 28 (50%) · Down: 14 of 28 (50%) · Either direction: 28 of 28 (100%)');
  assert.match(set('2.01'), /Either direction: 0 of 28 \(0%\)/);
  for(const bad of ['', '0', '-2', '1001']) assert.match(set(bad),/Enter a threshold/);
  assert.deepEqual(requests,[['SYNTH','2y']]);
 }finally{w.close();}
});

test('VSTAT uses selected-range observations and handles insufficient history',async()=>{
 const {w,status,requests}=await boot(Array.from({length:45},(_,i)=>100+i%2),'5y');
 try{
  assert.match(status.textContent,/Either direction: 0 of 44/);
  assert.deepEqual(requests,[['SYNTH','5y']]);
 }finally{w.close();}
 const thin=await boot([100,102,100]);
 try{
  assert.equal(thin.input,null);
  assert.match(thin.host.textContent,/Not enough price history/);
 }finally{thin.w.close();}
});
