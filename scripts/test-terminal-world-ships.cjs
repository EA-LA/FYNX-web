'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/terminal/world.js'),'utf8');
async function fixture(configured=true){
 const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
 const doc=dom.window.document, host=doc.querySelector('main'), calls=[];
 const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
 const btn=(text,cls,fn,label)=>{const n=el('button',cls,text);n.type='button';n.addEventListener('click',fn);if(label)n.setAttribute('aria-label',label);return n;};
 const sd={version:1,status:configured?'ok':'not-configured',total:2,vessels:[],kinds:{cargo:2},waiting:0,typed:2,source:'Fixture',sampleSeconds:30,
  chokepoints:{'Example Passage':[[1,2],[3,4]]},counts:{'Example Passage':{ships:2,cargo:2},'Counts only':{ships:1,cargo:1}}};
 const T={S:{feeds:{}},el,btn,finite:Number.isFinite,ago:()=>'',setText(){},panel:()=>host,report(){},WDATA:'/sample/',
  getJSON:async url=>url.endsWith('ships.json')?sd:url.endsWith('countries-110m.json')?{objects:{}}:{},
  rowButton:(_style,fn,name)=>btn(name,'fallback',fn,name),
  PANELS:{},PANEL_DESC:{},LINK_LABEL:{},RENDER:{},EXTRA_GROUPS:[],DESK_DEFS:{economy:{slots:[]}},DESK_ORDER:[],KEYS:[['F12']],PAGE_NAMES:[]};
 dom.window.FynxGeo={feature:()=>({features:[]})};
 dom.window.eval(source);
 dom.window.FynxTerminalPlugins[0](T,{add(){}});
 Object.assign(T.S.world,{focusPoint:ll=>calls.push(['map',...ll]),chokeCard:n=>calls.push(['details',n])});
 await T.RENDER.ships();
 return {dom,host,calls};
}
test('ship row keeps table semantics and uses one native map button',async t=>{
 const {dom,host,calls}=await fixture();t.after(()=>dom.window.close());
 const row=host.querySelector('tr.pg-click');
 const button=row.querySelector('th[scope="row"] button');
 assert.ok(button);
 assert.equal(button.type,'button');
 assert.equal(button.getAttribute('aria-label'),'Show Example Passage on globe');
 assert.equal(row.hasAttribute('tabindex'),false);
 assert.equal(row.getAttribute('role'),null);
 assert.equal(row.querySelector('td').textContent,'2');
 button.focus();assert.equal(dom.window.document.activeElement,button);
 button.click();assert.deepEqual(calls,[['map',3,2],['details','Example Passage']]);
 row.querySelector('td').click();assert.equal(calls.length,4,'pointer row still works once');
 const missing=[...host.querySelectorAll('tr')].find(r=>r.textContent.includes('Counts only'));
 assert.ok(missing.querySelector('th[scope="row"]'));
 assert.equal(missing.querySelector('button'),null);
 missing.click();assert.equal(calls.length,4);
});
test('the existing not-configured fallback does not claim live traffic',async t=>{
 const {dom,host,calls}=await fixture(false);t.after(()=>dom.window.close());
 assert.match(host.textContent,/turns on when the free AISStream key/);
 assert.equal(host.querySelector('table'),null);
 host.querySelector('button').click();assert.deepEqual(calls,[['map',3,2]]);
});
