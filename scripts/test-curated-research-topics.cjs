'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),test=require('node:test'),{JSDOM}=require('jsdom');
const html=fs.readFileSync(process.env.CURATED_TEST_HTML||path.join(__dirname,'../tools/recent-topics-discussed.html'),'utf8');
const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(s=>s.includes("querySelectorAll('[data-save-topic]')"));
const expected=[
 ['How policy rates shape market expectations','interest-rates.html'],
 ['Currency policy and yen volatility','../markets/currencies.html'],
 ['Bitcoin demand and market participation','../markets/crypto.html'],
 ['Equity leadership and sector rotation','../news/heatmap.html'],
];
function fixture({seed,failRead=false}={}){
 const dom=new JSDOM(html,{url:'https://www.fynxfinanceworld.com/tools/recent-topics-discussed.html',runScripts:'outside-only'});
 const w=dom.window,doc=w.document,proto=w.Storage.prototype;
 if(seed)for(const [key,value] of Object.entries(seed))w.localStorage.setItem(key,value);
 if(failRead)proto.getItem=()=>{throw Error('Fixture cannot read');};
 w.eval(script);
 return {w,doc,proto,buttons:[...doc.querySelectorAll('[data-save-topic]')],close:()=>w.close()};
}
function name(doc,node){return node.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>doc.getElementById(id)?.textContent).join(' ');}
test('every Open and Save control is named by its visible label and own heading',()=>{
 const f=fixture();
 try{
  assert.equal(f.buttons.length,4);
  expected.forEach(([heading,href],i)=>{
   const button=f.buttons[i],card=button.closest('article'),link=card.querySelector('.links a');
   assert.equal(name(f.doc,button),'Save topic '+heading);
   assert.equal(name(f.doc,link),'Open topic '+heading);
   assert.equal(link.getAttribute('href'),href);
   assert.equal(link.querySelector('i').getAttribute('aria-hidden'),'true');
   assert.equal(button.getAttribute('aria-pressed'),'false');
   assert.equal(button.querySelector('[data-saved-mark]').hidden,true);
   assert.equal(card.querySelector('[role="status"]').textContent,'');
  });
 }finally{f.close();}
});
test('existing browser keys load and update independently without changing names or focus',()=>{
 const f=fixture({seed:{fynx_saved_topic_legacy_noop:'true','fynx_saved_topic-0':'true'}});
 try{
  const [first,second]=f.buttons,stored=f.w.localStorage, stable=name(f.doc,first);
  assert.equal(first.getAttribute('aria-pressed'),'true');assert.equal(second.getAttribute('aria-pressed'),'false');
  assert.equal(first.querySelector('[data-saved-mark]').hidden,false);
  second.click();first.focus();first.click();
  assert.equal(f.doc.activeElement,first);
  assert.equal(name(f.doc,first),stable);
  assert.equal(first.querySelector('[data-saved-mark]').hidden,true);
  assert.equal(stored.getItem('fynx_saved_topic-0'),'false');
  assert.equal(stored.getItem('fynx_saved_topic-1'),'true');
  assert.equal(stored.getItem('fynx_saved_topic_legacy_noop'),'true');
 }finally{f.close();}
});
test('failed writes announce status without changing the selected state, label, or focus',()=>{
 const f=fixture({seed:{'fynx_saved_topic-1':'true'},failRead:false});
 try{
  const storage=f.w.localStorage,set=f.proto.setItem;
  f.proto.setItem=function(key,value){if(/^fynx_saved_topic-[01]$/.test(key))throw Error('Fixture blocked');return set.call(this,key,value);};
  for(const [n,pressed] of [[0,'false'],[1,'true']]){
   const button=f.buttons[n],status=button.closest('article').querySelector('[role="status"]'),label=name(f.doc,button);
   button.focus();button.click();
   assert.equal(button.getAttribute('aria-pressed'),pressed);
   assert.equal(button.querySelector('[data-saved-mark]').hidden,pressed==='false');
   assert.equal(f.doc.activeElement,button);assert.equal(name(f.doc,button),label);
   assert.match(status.textContent,/could not update/i);
   assert.equal(storage.getItem('fynx_saved_topic-'+n),n===1?'true':null);
  }
  assert.equal(f.buttons[2].closest('article').querySelector('[role="status"]').textContent,'');
  f.proto.setItem=set;
  f.buttons[0].click();assert.equal(f.buttons[0].getAttribute('aria-pressed'),'true');
  assert.equal(f.buttons[0].closest('article').querySelector('[role="status"]').textContent,'');
 }finally{f.close();}
});
test('unreadable storage still leaves named links and controls usable',()=>{
 const f=fixture({failRead:true});
 try{
  assert.equal(name(f.doc,f.buttons[3]),'Save topic '+expected[3][0]);
  assert.equal(f.buttons[3].getAttribute('aria-pressed'),'false');
  f.buttons[3].click();
  assert.equal(f.buttons[3].getAttribute('aria-pressed'),'true');
 }finally{f.close();}
});
