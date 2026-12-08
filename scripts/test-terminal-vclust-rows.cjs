'use strict';
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/terminal/quantlab-research.js'),'utf8');

async function mount(t,series){
 const dom=new JSDOM('<!doctype html><div id="tp-vclust"><div id="vol-body"></div></div>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const {window:w}=dom,{$,el}= {
  $:id=>w.document.getElementById(id),
  el:(tag,cls,text)=>{const node=w.document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;}
 };
 const calls=[],opens=[],stored=[];
 const host=$('vol-body');
 const T={
  $,el,finite:Number.isFinite,panel:()=>host,setText(){},
  empty:(_,message)=>{host.textContent=message;},report:(_,error)=>{throw error;},
  btn:(text,cls,click,label)=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',click);b.setAttribute('aria-label',label);return b;},
  store:{get(){return null;},set(...args){stored.push(args);}},
  openPage(...args){opens.push(args);},
  QuantLab:{loadCloses:async(syms,range)=>{calls.push([syms,range]);return {series};},
   quantile:(sorted,q)=>sorted[Math.floor(q*(sorted.length-1))]},
  PANELS:{},PANEL_DESC:{},LINK_LABEL:{},RENDER:{},EXTRA_GROUPS:[]
 };
 w.eval(source);w.FynxTerminalPlugins[0](T,null);
 await T.RENDER.vclust();
 return {host,calls,opens,stored,document:w.document};
}

test('compact Volatility Cluster rows expose buttons and keep the row shortcut without double-opening',async t=>{
 const m=(start,period)=>new Map(Array.from({length:145},(_,i)=>[
  new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),start*Math.exp(i/2000+Math.sin(i/period)/10)
 ]));
 const {host,calls,opens,stored,document}=await mount(t,new Map([['SPY',m(100,7)],['QQQ',m(110,9)]]));
 const buttons=[...host.querySelectorAll('table button')];
 assert.equal(buttons.length,2);
 assert.deepEqual(new Set(buttons.map(b=>b.textContent)),new Set(['S&P 500','Nasdaq 100']));
 const qqq=buttons.find(b=>b.textContent==='Nasdaq 100');
 assert.equal(qqq.getAttribute('aria-label'),'Open Nasdaq 100 in volatility clustering detector');
 assert.equal(qqq.type,'button');
 assert.equal(qqq.closest('tr').cells.length,5);
 qqq.focus();
 assert.equal(document.activeElement,qqq);
 qqq.click();
 assert.deepEqual(opens,[['vclust','QQQ']]);
 assert.deepEqual(stored,[['vclust-sym','QQQ']]);
 const spy=buttons.find(b=>b.textContent==='S&P 500');
 spy.closest('tr').cells[1].click();
 assert.deepEqual(opens,[['vclust','QQQ'],['vclust','SPY']]);
 assert.equal(calls.length,1);
 assert.equal(calls[0][1],'5y');
});

test('Volatility Cluster has no action when there is no usable history',async t=>{
 const {host,opens}=await mount(t,new Map());
 assert.match(host.textContent,/Price history is unavailable/);
 assert.equal(host.querySelector('button'),null);
 assert.deepEqual(opens,[]);
});
