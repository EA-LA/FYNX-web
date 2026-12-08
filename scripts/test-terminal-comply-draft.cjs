'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const source=readFileSync(join(__dirname,'../assets/js/terminal/comply.js'),'utf8');

function boot(store){
 const {window:w}=new JSDOM('<main></main>',{runScripts:'outside-only'}),doc=w.document,host=doc.querySelector('main');
 const el=(tag,cls='',text='')=>{const n=doc.createElement(tag);n.className=cls;n.textContent=text;return n;};
 const btn=(label,cls,fn)=>{const n=el('button',cls,label);n.addEventListener('click',fn);return n;};
 const card=(heading,...children)=>{const n=el('section');n.append(el('h3','',heading),...children);return n;};
 let render;w.eval(source);
 w.FynxTerminalPlugins[0]({el,btn,store,finite:Number.isFinite,PAGE_NAMES:[],QuantLab:{kpis(){}},QuantResearch:{ui:{card,note:text=>el('p','',text)}}},
  {setHead(){},add(name,_label,r){if(name==='comply')render=r;}});
 render(host);
 const button=label=>[...host.querySelectorAll('button')].find(n=>n.textContent===label);
 const set=text=>{const ta=host.querySelector('textarea');ta.value=text;ta.dispatchEvent(new w.Event('input',{bubbles:true}));};
 return {w,doc,host,button,set};
}

test('editing hides the previous report and copy action until the new text is checked',()=>{
 const original='This investment is risk-free.';
 const store=new Map([['comply',JSON.stringify({text:original})]]);
 const h=boot(store);
 try {
  assert.ok(h.button('Copy cleaner draft'));
  h.set('This is a research note.');
  assert.equal(h.button('Copy cleaner draft'),undefined);
  assert.match(h.host.querySelector('[role=status]').textContent,/Text changed/);
  assert.equal(JSON.parse(store.get('comply')).text,original);
  h.button('Check compliance').click();
  assert.ok(h.button('Copy cleaner draft'));
  assert.match(h.host.textContent,/This is a research note/);
  assert.doesNotMatch(h.host.textContent,/risk-free/);
  assert.equal(JSON.parse(store.get('comply')).text,'This is a research note.');
 } finally {h.w.close();}
});

test('Clear removes the report, returns focus, and restores a blank form rather than the example',()=>{
 const store=new Map();
 const h=boot(store);
 try {
  h.button('Load example').click();
  assert.ok(h.button('Copy cleaner draft'));
  h.button('Clear').click();
  assert.equal(h.doc.activeElement,h.host.querySelector('textarea'));
  assert.equal(h.button('Check the draft again'),undefined);
  assert.match(h.host.querySelector('[role=status]').textContent,/Paste text/);
  assert.equal(JSON.parse(store.get('comply')).text,'');
 } finally {h.w.close();}
 const restored=boot(store);
 try{
  assert.equal(restored.host.querySelector('textarea').value,'');
  assert.equal(restored.button('Copy cleaner draft'),undefined);
 }finally{restored.w.close();}
});
