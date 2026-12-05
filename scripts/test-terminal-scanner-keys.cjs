'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {JSDOM} = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/terminal/scanner.js'),'utf8');

async function fixture({compare = true} = {}) {
  const dom = new JSDOM('<main></main>', {url:'https://www.fynxfinanceworld.com/terminal.html#scan',runScripts:'outside-only'});
  const window = dom.window, doc = window.document, calls = [];
  window.matchMedia = () => ({matches:true});
  const el = (tag, cls, text) => { const n=doc.createElement(tag); if(cls)n.className=cls; if(text!=null)n.textContent=text; return n; };
  const btn = (name, css, click, label) => {
    const n=el('button',css,name); n.type='button'; n.addEventListener('click',click); if(label)n.setAttribute('aria-label',label); return n;
  };
  const live = {deskKey:'all'}, data = {generatedAt:'2026-12-04T19:00:00Z', stocks:{rows:[['AAPL','Apple Inc.',200,2,200000,4e12,'Technology','Hardware','US',1980,[]]]}};
  const T = {S:live, el, btn, signed:n=>String(n), fmt:n=>String(n), tone:()=>'', finite:Number.isFinite,
    store:{get:()=>null,set(){}}, TDATA:'/', getJSON:async()=>data, report(){},
    PAGE_NAMES:[], PANELS:{}, PANEL_DESC:{}, LINK_LABEL:{}, RENDER:{}, EXTRA_GROUPS:[],
    setSymbol:m=>calls.push(['focus',m.symbol]), ...(compare?{addCompare:m=>calls.push(['compare',m.symbol])}:{})};
  let render;
  const PG = {add:(name,title,fn)=>{if(name==='scan')render=fn;}, pageState:()=>({}), setHead(){}, pageTabs:()=>el('div'),
    chips:()=>el('div'), sourceNote:()=>el('small')};
  window.eval(source);
  window.FynxTerminalPlugins[0](T,PG);
  await render(doc.querySelector('main'),null,()=>true);
  const row=doc.querySelector('.sc-table .pg-click');
  assert.equal(row.getAttribute('aria-label'),'Open AAPL Apple Inc.');
  const key=(key,flags={})=>row.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...flags}));
  const mouse=flags=>row.dispatchEvent(new window.MouseEvent('click',{bubbles:true,...flags}));
  return {dom,row,calls,key,mouse};
}
test('Scanner treats keyboard modifier activation like modifier-click', async()=>{
  const {dom,key,calls,mouse}=await fixture();
  try{
    assert.equal(key('Enter',{shiftKey:true}),false);
    assert.equal(key('Enter',{ctrlKey:true}),false);
    assert.equal(key(' ',{metaKey:true}),false);
    mouse({shiftKey:true});
    assert.deepEqual(calls,Array.from({length:4},()=>['compare','AAPL']));
  }finally{dom.window.close();}
});
test('plain Enter / Space and pointer still focus; held keys do not activate twice', async()=>{
  const {dom,key,calls,mouse}=await fixture();
  try{
    assert.equal(key('Enter'),false);
    assert.equal(key('Enter',{repeat:true}),false);
    assert.equal(key(' '),false);
    assert.equal(key(' ',{shiftKey:true,repeat:true}),false);
    assert.equal(key('ArrowRight'),true);
    mouse({});
    assert.deepEqual(calls,Array.from({length:3},()=>['focus','AAPL']));
  }finally{dom.window.close();}
});
test('Scanner still focuses when compare support is not present', async()=>{
  const {dom,key,calls}=await fixture({compare:false});
  try{ key('Enter',{shiftKey:true}); assert.deepEqual(calls,[['focus','AAPL']]); }
  finally{dom.window.close();}
});
