'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
const {PLANS}=require('../backend/consumer-core.cjs');
async function load(options={}){
 const dom=new JSDOM(fs.readFileSync('pro.html','utf8'),{url:'https://www.fynxfinanceworld.com/pro.html'+(options.query||'')}),calls=[];let currentUrl=new URL(dom.window.location.href),ready,authChanged,statusCalls=0;
 const location={get href(){return currentUrl.href;},set href(value){currentUrl=new URL(value,currentUrl);},get search(){return currentUrl.search;},get searchParams(){return currentUrl.searchParams;},get hostname(){return currentUrl.hostname;}};
 dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
 if(options.newsDraft)dom.window.sessionStorage.setItem('fynx.news.researchDraft.v1',JSON.stringify(options.newsDraft));
 if(options.rememberedTool)dom.window.sessionStorage.setItem('fynxProCheckoutTool',options.rememberedTool);
 const auth={currentUser:options.user?{uid:'owner'}:null};
 const modules={
  '../../auth/firebase.js':{app:{},auth,authPersistenceReady:Promise.resolve()},
  'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js':{onAuthStateChanged:(_,fn)=>{authChanged=u=>{auth.currentUser=u;return fn(u);};ready=authChanged(auth.currentUser);}},
  'https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js':{getFunctions:()=>({}),httpsCallable:(_,name)=>{assert.equal(name,'consumerLiveWorkspace');return async data=>{
   calls.push(data);if(options.handler){const result=await options.handler(data);if(result!==undefined)return {data:result};}
   if(data.action==='status')return {data:{mode:'live',tier:options.statusTier?options.statusTier(++statusCalls):options.tier||null,hasBillingAccount:!!options.billing,billingUnavailable:!!options.unavailable,plans:PLANS}};
   if(data.action==='list')return {data:{items:[],limit:25}};
   return {data:{url:options.destination||'https://checkout.stripe.com/c/pay/qa'}};
  };}}
 };
 const context={...(options.now!==undefined?{Date:class extends Date{static now(){return options.now;}}}:{}),...(options.locale?{Intl:{NumberFormat:function(){return new Intl.NumberFormat(options.locale);}}}:{}),document:dom.window.document,window:dom.window,location,history:{replaceState:(_,__,url)=>{location.href=String(url);}},sessionStorage:dom.window.sessionStorage,URL,URLSearchParams,Blob,console,setTimeout:fn=>{queueMicrotask(fn);return 1;},matchMedia:()=>({matches:true}),loadModule:path=>Promise.resolve(modules[path.split(/[?#]/)[0]])};
 vm.runInNewContext(fs.readFileSync('assets/js/pro-catalog.js','utf8'),context);
 const source=fs.readFileSync('assets/js/pro-workspace.js','utf8').replace(/\bimport\(/g,'loadModule(');
 await vm.runInNewContext('(async()=>{'+source+'})()',context);await ready;
 return {document:dom.window.document,location,calls,changeUser:authChanged,setFirebaseUser:u=>{auth.currentUser=u;},close:()=>dom.window.close()};
}
test('all three membership buttons send guests to sign-in with the selected tool',async()=>{const h=await load({query:'?tool=risk'});assert.equal(h.document.querySelectorAll('[data-plan]').length,3);assert.equal(h.document.querySelectorAll('#productCards button').length,8);assert.doesNotMatch(h.document.body.textContent,/test plan|test mode|TEST CHECKOUT|no real charges/i);await h.document.querySelector('[data-plan="starter"]').onclick();assert.match(h.location.href,/auth\/login/);assert.match(h.location.search,/tool%3Drisk/);assert.equal(h.calls.length,0);h.close();});
test('member subscription sends selected tier and tool to live backend',async()=>{const h=await load({user:true,query:'?tool=portfolio'});await h.document.querySelector('[data-plan="plus"]').onclick();const request=h.calls.find(c=>c.action==='checkout');assert.equal(request.tier,'plus');assert.equal(request.tool,'portfolio');assert.equal(h.location.hostname,'checkout.stripe.com');h.close();});
test('paid membership renders access and payment management',async()=>{const h=await load({user:true,tier:'plus',billing:true});assert.match(h.document.getElementById('membershipTitle').textContent,/Plus membership/);assert.equal(h.document.getElementById('manageBilling').hidden,false);assert.match(h.document.getElementById('accessMessage').textContent,/Included/);h.close();});
test('failed payment retains billing management',async()=>{const h=await load({user:true,billing:true});assert.equal(h.document.getElementById('manageBilling').hidden,false);assert.match(h.document.getElementById('accessMessage').textContent,/monthly membership/);h.close();});
test('cancelled checkout explains the outcome and restores the chosen tool',async()=>{const h=await load({user:true,query:'?checkout=cancelled',rememberedTool:'simulation'});assert.equal(h.location.searchParams.get('tool'),'simulation');assert.match(h.document.getElementById('status').textContent,/without completing/);assert.equal(h.calls.filter(c=>c.action==='checkout').length,0);h.close();});
test('checkout return alone never grants access and offers a membership refresh',async()=>{const h=await load({user:true,billing:true,query:'?checkout=complete',statusTier:n=>n>4?'plus':null});assert.match(h.document.getElementById('status').textContent,/has not been confirmed/);assert.equal(h.calls.filter(c=>c.action==='status').length,4);assert.doesNotMatch(h.document.getElementById('membershipTitle').textContent,/Plus/);await h.document.getElementById('loadSaved').onclick();assert.match(h.document.getElementById('status').textContent,/Plus membership verified.*This tool is included/);assert.match(h.document.getElementById('status').textContent,/does not confirm a new checkout payment/);assert.match(h.document.getElementById('membershipTitle').textContent,/Plus membership/);h.close();});
test('temporary verification outage keeps payment recovery available and access locked',async()=>{const h=await load({user:true,billing:true,unavailable:true});assert.match(h.document.getElementById('membershipTitle').textContent,/unavailable/);assert.match(h.document.getElementById('status').textContent,/Manage subscription/);assert.equal(h.document.getElementById('manageBilling').hidden,false);assert.doesNotMatch(h.document.getElementById('accessMessage').textContent,/Included/);await h.document.getElementById('manageBilling').onclick();assert.equal(h.calls.at(-1).action,'portal');h.close();});
test('untrusted payment redirect is rejected',async()=>{const h=await load({user:true,destination:'https://checkout.stripe.com.attacker.invalid/pay'});await h.document.querySelector('[data-plan="starter"]').onclick();assert.equal(h.location.hostname,'www.fynxfinanceworld.com');assert.match(h.document.getElementById('status').textContent,/Invalid checkout destination/);h.close();});
test('late membership response cannot repopulate an account after sign-out',async()=>{let deferred=false,resolveStatus;const h=await load({user:true,tier:'plus',billing:true,handler:data=>{if(deferred&&data.action==='status')return new Promise(resolve=>{resolveStatus=resolve;});}});deferred=true;const pending=h.changeUser({uid:'other'});await Promise.resolve();await h.changeUser(null);resolveStatus({tier:'pro',hasBillingAccount:true,plans:PLANS});await pending;assert.equal(h.document.getElementById('membershipTitle').textContent,'Free to explore');assert.equal(h.document.getElementById('manageBilling').hidden,true);assert.doesNotMatch(h.document.getElementById('savedItems').textContent,/saved$/);h.close();});


test('checkout workspace offers an account-bound return to legacy and clean news research drafts',async()=>{
 for(const returnPath of ['/news.html','/news','/news/news.html','/news/news','/market-analysis.html','/market-analysis']){
 const draft={article:{title:'Research'},notes:'Private note',ownerUid:null,claimOnSignIn:true,createdAt:Date.now(),returnPath};
 const h=await load({user:true,query:'?tool=watchlist&from=news',newsDraft:draft});
 assert.match(h.document.getElementById('newsDraftReturn').textContent,/Return to your research note/);
 assert.equal(new URL(h.document.querySelector('#newsDraftReturn a').href).pathname,returnPath.replace(/\.html$/, ''));
 assert.equal(new URL(h.document.querySelector('#newsDraftReturn a').href).search,'?resumeResearch=1');
 assert.doesNotMatch(h.document.body.textContent,/Private note/);
 await h.changeUser({uid:'other'});assert.equal(h.document.getElementById('newsDraftReturn'),null);h.close();
 }
});
test('expired and cross-account drafts never appear in the payment workspace',async()=>{
 for(const draft of [{ownerUid:'other',createdAt:Date.now(),returnPath:'/news.html'},{ownerUid:'owner',createdAt:Date.now()-8000000,returnPath:'/news.html'},{ownerUid:'owner',createdAt:Date.now(),returnPath:'https://evil.invalid'}]){
  const h=await load({user:true,newsDraft:draft});assert.equal(h.document.getElementById('newsDraftReturn'),null);h.close();
 }
});

test('Pro analysis clears an old paid result when a numeric input changes',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>data.action==='run'?{result:{positionUnits:321}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.document.getElementById('result').textContent,/321/);
 const field=h.document.getElementById('tool-balance');
 field.value='25000';
 field.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 assert.match(h.document.getElementById('result').textContent,/Inputs changed/);
 assert.doesNotMatch(h.document.getElementById('result').textContent,/321/);
 assert.match(h.document.getElementById('status').textContent,/Run analysis again/);
 h.close();
});
test('Pro analysis rejects a late result when a field changes during a request',async()=>{
 let finish;
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>data.action==='run'?new Promise(resolve=>{finish=resolve;}):undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof finish,'function');
 const field=h.document.getElementById('tool-riskPct');
 field.value='2';
 field.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 finish({result:{positionUnits:999}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.doesNotMatch(h.document.getElementById('result').textContent,/999/);
 assert.match(h.document.getElementById('status').textContent,/changed while the analysis ran/);
 h.close();
});
test('paid research watchlist rejects over-limit notes without truncating the draft or sending a request',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=watchlist',handler:d=>['run','save'].includes(d.action)?{result:{symbols:d.input.symbols,notes:d.input.notes}}:undefined});
 try{
  const note=h.document.getElementById('tool-notes'),original='x'.repeat(2001);
  note.value=original;h.document.getElementById('workspaceName').value='Research';
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  assert.match(h.document.getElementById('status').textContent,/2,000 characters/);
  await h.document.getElementById('saveTool').onclick();
  assert.match(h.document.getElementById('status').textContent,/2,000 characters/);
  assert.equal(note.value,original);assert.equal(h.calls.filter(c=>['run','save'].includes(c.action)).length,0);
  note.value=original.slice(0,2000);
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  assert.equal(h.calls.find(c=>c.action==='run').input.notes,note.value);
  await h.document.getElementById('saveTool').onclick();assert.equal(h.calls.find(c=>c.action==='save').input.notes,note.value);
 }finally{h.close();}
});
test('Pro analysis invalidates old output when a checklist answer changes',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=review',handler:data=>data.action==='run'?{result:{completed:['Entry plan defined']}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.document.getElementById('result').textContent,/Entry plan defined/);
 const checkbox=h.document.getElementById('tool-plan');
 checkbox.checked=true;
 checkbox.dispatchEvent(new h.document.defaultView.Event('change',{bubbles:true}));
 assert.match(h.document.getElementById('result').textContent,/Inputs changed/);
 assert.doesNotMatch(h.document.getElementById('result').textContent,/Entry plan defined/);
 h.close();
});

test('paid saved workspaces can be searched by name or product without backend requests',async()=>{
 const items=[
  {id:'s1',name:'London EURUSD setup',product:'risk',input:{},result:{}},
  {id:'s2',name:'Bitcoin review',product:'review',input:{},result:{}},
  {id:'s3',name:'Weekly scan',product:'watchlist',input:{},result:{}}
 ];
 const h=await load({user:true,tier:'pro',handler:data=>data.action==='list'?{items,limit:500}:undefined});
 const search=h.document.getElementById('savedSearch');
 const entries=()=>[...h.document.querySelectorAll('#savedItems article')];
 const type=query=>{search.value=query;search.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));};
 assert.equal(h.document.getElementById('savedSearchControls').hidden,false);
 assert.equal(entries().length,3);
 type(' eurusd ');
 assert.deepEqual(entries().map(entry=>entry.hidden),[false,true,true]);
 assert.match(h.document.getElementById('savedSearchCount').textContent,/1 of 3/);
 type('RESEARCH WATCHLISTS');
 assert.deepEqual(entries().map(entry=>entry.hidden),[true,true,false],'product titles are searchable');
 type('not in any record');
 assert.ok(entries().every(entry=>entry.hidden));
 assert.match(h.document.getElementById('savedSearchCount').textContent,/0 of 3/);
 type('');
 assert.ok(entries().every(entry=>!entry.hidden));
 assert.equal(h.calls.filter(call=>call.action==='list').length,1,'filtering must stay client side');
 assert.equal(h.calls.filter(call=>call.action==='run'||call.action==='save').length,0);
 h.close();
});

test('Pro saved search survives deletion refresh but clears on account sign-out',async()=>{
 let items=[
  {id:'s1',name:'Portfolio review',product:'portfolio',input:{},result:{}},
  {id:'s2',name:'Risk review',product:'risk',input:{},result:{}}
 ];
 const h=await load({user:true,tier:'pro',handler:data=>{
  if(data.action==='list')return {items,limit:500};
  if(data.action==='delete'){items=items.filter(item=>item.id!==data.id);return {deleted:true};}
 }});
 const search=h.document.getElementById('savedSearch');
 search.value='portfolio';search.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 const portfolio=[...h.document.querySelectorAll('#savedItems article')].find(row=>!row.hidden);
 const [,remove,confirmDelete]=portfolio.querySelectorAll('button');
 remove.onclick();await confirmDelete.onclick();
 assert.equal(search.value,'portfolio','refresh should preserve the active filter for the same account');
 assert.equal(h.document.querySelectorAll('#savedItems article').length,1);
 assert.equal(h.document.querySelector('#savedItems article').hidden,true);
 assert.match(h.document.getElementById('savedSearchCount').textContent,/0 of 1/);
 await h.changeUser(null);
 assert.equal(h.document.getElementById('savedSearchControls').hidden,true);
 assert.equal(search.value,'','account-specific search must clear when a user signs out');
 assert.equal(h.document.querySelectorAll('#savedItems article').length,0);
 h.close();
});

test('saved Pro workspaces require explicit deletion confirmation',async()=>{
 let deleted=false;
 const item={id:'risk-saved-1',name:'Risk review',product:'risk',input:{balance:'10000'},result:{positionUnits:25}};
 const h=await load({user:true,tier:'starter',handler:data=>{
  if(data.action==='list')return {items:deleted?[]:[item],limit:25};
  if(data.action==='delete'){deleted=true;return {deleted:true};}
 }});
 const entry=h.document.querySelector('#savedItems article');
 const buttons=entry.querySelectorAll('button');
 assert.equal(buttons.length,4);
 const [,remove,confirmDelete,cancelDelete]=buttons;
 assert.equal(confirmDelete.hidden,true);
 remove.onclick();
 assert.equal(h.calls.filter(c=>c.action==='delete').length,0,'initial click must never delete');
 assert.equal(remove.disabled,true);
 assert.equal(confirmDelete.hidden,false);
 assert.equal(cancelDelete.hidden,false);
 assert.match(h.document.getElementById('status').textContent,/cannot be undone/);
 cancelDelete.onclick();
 assert.equal(remove.disabled,false);
 assert.equal(confirmDelete.hidden,true);
 assert.equal(cancelDelete.hidden,true);
 assert.equal(h.calls.filter(c=>c.action==='delete').length,0,'cancel must preserve data');
 remove.onclick();
 await confirmDelete.onclick();
 assert.equal(h.calls.filter(c=>c.action==='delete').length,1,'only explicit confirmation deletes');
 assert.match(h.document.getElementById('savedItems').textContent,/0 \/ 25 saved/);
 h.close();
});
test('opening a saved Pro workspace moves focus and view to the loaded analysis',async()=>{
 const item={id:'risk-open-focus',name:'Saved risk analysis',product:'risk',input:{balance:'12500',riskPct:'1'},result:{positionUnits:77}};
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:data=>data.action==='list'?{items:[item],limit:25}:undefined});
 const open=h.document.querySelector('#savedItems article button');
 open.focus();open.onclick();
 assert.equal(h.document.activeElement,h.document.getElementById('toolTitle'),'focus follows the opened analysis');
 assert.equal(h.document.getElementById('toolTitle').textContent,'Position risk planner');
 assert.equal(h.document.getElementById('tool-balance').value,'12500');
 assert.match(h.document.getElementById('result').textContent,/77/);
 assert.equal(h.document.querySelector('#productCards button[data-key="risk"]').getAttribute('aria-pressed'),'true');
 h.close();
});

test('confirmed saved Pro deletion returns focus to the saved-workspace heading',async()=>{
 let deleted=false;
 const item={id:'risk-delete-focus',name:'Delete me',product:'risk',input:{balance:'10000'},result:{positionUnits:10}};
 const h=await load({user:true,tier:'starter',handler:data=>{
  if(data.action==='list')return {items:deleted?[]:[item],limit:25};
  if(data.action==='delete'){deleted=true;return {deleted:true};}
 }});
 const [,remove,confirmDelete]=h.document.querySelector('#savedItems article').querySelectorAll('button');
 remove.onclick();await confirmDelete.onclick();
 assert.equal(deleted,true);
 assert.equal(h.document.activeElement,h.document.querySelector('.saved h2'),'focus survives the removed confirmation button');
 assert.match(h.document.getElementById('savedItems').textContent,/0 \/ 25 saved/);
 h.close();
});

test('a failed confirmed delete keeps the saved workspace visible',async()=>{
 const item={id:'risk-saved-2',name:'Saved analysis',product:'risk',input:{balance:'10000'},result:{positionUnits:30}};
 const h=await load({user:true,tier:'starter',handler:data=>{
  if(data.action==='list')return {items:[item],limit:25};
  if(data.action==='delete')throw Error('Deletion failed on server');
 }});
 const [,remove,confirmDelete]=h.document.querySelector('#savedItems article').querySelectorAll('button');
 remove.onclick();
 await confirmDelete.onclick();
 assert.match(h.document.getElementById('status').textContent,/Deletion failed on server/);
 assert.match(h.document.getElementById('savedItems').textContent,/Saved analysis/);
 assert.equal(h.calls.filter(c=>c.action==='delete').length,1);
 h.close();
});

test('pending Pro deletion remains protected and keyboard-operable after a failed request',async()=>{
 const item={id:'risk-saved-confirm-3',name:'Risk strategy',product:'risk',input:{balance:'10000'},result:{positionUnits:30}};
 const h=await load({user:true,tier:'starter',handler:data=>{
  if(data.action==='list')return {items:[item],limit:25};
  if(data.action==='delete')throw Error('Temporary delete outage');
 }});
 const [,remove,confirmDelete,cancelDelete]=h.document.querySelector('#savedItems article').querySelectorAll('button');
 remove.focus();
 remove.onclick();
 assert.equal(h.document.activeElement,confirmDelete,'focus should move off the disabled Delete button');
 await confirmDelete.onclick();
 assert.match(h.document.getElementById('status').textContent,/Temporary delete outage/);
 assert.equal(remove.disabled,true,'a failed request must not re-enable Delete while confirmation is visible');
 assert.equal(confirmDelete.hidden,false);
 assert.equal(cancelDelete.hidden,false);
 assert.match(h.document.getElementById('savedItems').textContent,/Risk strategy/);
 cancelDelete.onclick();
 assert.equal(remove.disabled,false);
 assert.equal(h.document.activeElement,remove,'Cancel should restore focus to Delete');
 assert.equal(h.calls.filter(c=>c.action==='delete').length,1);
 h.close();
});

test('Pro journal CSV URL is released when the customer switches tools',async()=>{
 const {resolveObjectURL}=require('node:buffer');
 const h=await load({user:true,tier:'starter',query:'?tool=export',handler:data=>data.action==='run'?{result:{csv:'date,pnl\\n2026-11-20,42',rows:1}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 const link=h.document.querySelector('#result a[download="fynx-journal.csv"]');
 assert.ok(link,'export should provide the existing download link');
 const download=link.href;
 assert.ok(resolveObjectURL(download),'temporary CSV should exist before changing tools');
 h.document.querySelector('#productCards button[data-key="risk"]').onclick();
 assert.equal(resolveObjectURL(download),undefined,'changing tools should release the previous export');
 assert.doesNotMatch(h.document.getElementById('result').textContent,/Download/);
 h.close();
});

test('Pro journal CSV URL is released when a member signs out',async()=>{
 const {resolveObjectURL}=require('node:buffer');
 const h=await load({user:true,tier:'starter',query:'?tool=export',handler:data=>data.action==='run'?{result:{csv:'date,pnl\\n2026-11-20,10',rows:1}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 const download=h.document.querySelector('#result a[download]').href;
 assert.ok(resolveObjectURL(download));
 await h.changeUser(null);
 assert.equal(resolveObjectURL(download),undefined,'sign-out should release the account CSV');
 assert.equal(h.document.querySelector('#result a[download]'),null);
 h.close();
});

test('Pro journal CSV URL is released when a new export replaces it or the page closes',async()=>{
 const {resolveObjectURL}=require('node:buffer');
 let count=0;
 const h=await load({user:true,tier:'starter',query:'?tool=export',handler:data=>data.action==='run'?{result:{csv:'record,pnl\\n'+(++count)+',20',rows:1}}:undefined});
 const run=async()=>{h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));return h.document.querySelector('#result a[download]').href;};
 const first=await run();
 assert.ok(resolveObjectURL(first));
 const second=await run();
 assert.notEqual(first,second);
 assert.equal(resolveObjectURL(first),undefined,'superseded export should be released');
 assert.ok(resolveObjectURL(second),'latest download remains available');
 h.document.defaultView.dispatchEvent(new h.document.defaultView.Event('pagehide'));
 assert.equal(resolveObjectURL(second),undefined,'leaving the page should release the latest CSV');
 assert.equal(h.document.querySelector('#result a[download]'),null,'back/forward cache must not restore a dead link');
 assert.match(h.document.getElementById('result').textContent,/Run analysis again/);
 h.close();
});


test('expired Pro CSV downloads explain recovery and return keyboard focus to Run analysis',async()=>{
 const {resolveObjectURL}=require('node:buffer');
 const h=await load({user:true,tier:'starter',query:'?tool=export',handler:data=>data.action==='run'?{result:{csv:'date,pnl\\n2026-11-20,42',rows:1}}:undefined});
 const run=async()=>{h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));return h.document.querySelector('#result a[download]');};
 const link=await run(),url=link.href;
 link.focus();
 link.addEventListener('click',event=>event.preventDefault());
 link.click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(resolveObjectURL(url),undefined);
 assert.equal(h.document.querySelector('#result a[download]'),null);
 assert.match(h.document.getElementById('result').textContent,/expired.*Run analysis again/);
 assert.equal(h.document.activeElement,h.document.getElementById('runTool'));
 const next=await run();
 assert.notEqual(next.href,url);
 assert.ok(resolveObjectURL(next.href));
 h.document.defaultView.dispatchEvent(new h.document.defaultView.Event('pagehide'));
 h.close();
});

test('unsaved Pro notes, checklist answers and risk inputs survive switching tools',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=review'});
 const notes=h.document.getElementById('tool-notes'),check=h.document.getElementById('tool-plan');
 notes.value='Review the downside before entry';notes.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 check.checked=true;check.dispatchEvent(new h.document.defaultView.Event('change',{bubbles:true}));
 h.document.querySelector('#productCards button[data-key="risk"]').onclick();
 const balance=h.document.getElementById('tool-balance');balance.value='27500';balance.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 h.document.querySelector('#productCards button[data-key="review"]').onclick();
 assert.equal(h.document.getElementById('tool-notes').value,'Review the downside before entry');
 assert.equal(h.document.getElementById('tool-plan').checked,true);
 h.document.querySelector('#productCards button[data-key="risk"]').onclick();
 assert.equal(h.document.getElementById('tool-balance').value,'27500');
 assert.equal(h.calls.filter(c=>c.action==='save'||c.action==='run').length,0,'switching tools must not submit or persist drafts');
 h.close();
});

test('unsaved Pro drafts are cleared on account change',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=review'});
 h.document.getElementById('tool-notes').value='Private trading note';
 h.document.querySelector('#productCards button[data-key="risk"]').onclick();
 await h.changeUser(null);
 await h.changeUser({uid:'different-account'});
 h.document.querySelector('#productCards button[data-key="review"]').onclick();
 assert.equal(h.document.getElementById('tool-notes').value,'','previous account drafts must not appear for a new account');
 h.close();
});

test('paid scenario results expose a caption, column headers, and body rows for assistive technology',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=scenarios',handler:data=>data.action==='run'?{result:{scenarios:[{case:'Downside',pnl:-200},{case:'Upside',pnl:400}]}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 const table=h.document.querySelector('#result table');
 assert.ok(table,'scenario calculation should produce a results table');
 assert.equal(table.querySelector('caption')?.textContent,'Scenario comparison results');
 assert.deepEqual([...table.querySelectorAll('thead th')].map(th=>th.scope),['col','col']);
 assert.equal(table.querySelectorAll('tbody tr').length,2);
 assert.match(table.querySelector('tbody').textContent,/Downside/);
 h.close();
});

test('paid journal analytics rows are presented as a labelled data table',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:data=>data.action==='run'?{result:{rows:[{date:'2026-11-20',pnl:100}]}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 const table=h.document.querySelector('#result table');
 assert.ok(table,'journal analytics should render its returned rows');
 assert.equal(table.querySelector('caption')?.textContent,'Journal analysis results');
 assert.equal(table.querySelector('thead th')?.getAttribute('scope'),'col');
 assert.equal(table.querySelector('tbody tr td')?.textContent,'2026-11-20');
 h.close();
});

test('saved results from higher tiers remain listed but cannot be opened on a lower plan',async()=>{
 const old={id:'saved-plus',name:'Private stress test',product:'portfolio',input:{balance:'10000'},result:{grossExposure:987654}};
 let tier='pro';
 const h=await load({user:true,query:'?tool=risk',handler:data=>{
  if(data.action==='status')return {tier,plans:PLANS,hasBillingAccount:true};
  if(data.action==='list')return {items:[old],limit:PLANS[tier].saved};
 }});
 const first=h.document.querySelector('#savedItems article button');
 assert.equal(first.disabled,false,'Professional members can open a saved Plus analysis');
 tier='starter';
 await h.document.getElementById('loadSaved').onclick();
 const entry=h.document.querySelector('#savedItems article'),[open,remove]=entry.querySelectorAll('button');
 assert.equal(open.disabled,true,'downgraded members cannot open a higher-tier result');
 assert.match(entry.textContent,/Plus membership required/);
 assert.equal(remove.disabled,false,'downgraded customers may still delete their own record');
 open.onclick();
 assert.equal(h.document.getElementById('toolTitle').textContent,'Position risk planner');
 assert.doesNotMatch(h.document.getElementById('result').textContent,/987,654|987654/);
 assert.match(h.document.getElementById('status').textContent,/Upgrade to Plus/);
 assert.equal(h.calls.filter(c=>c.action==='run'||c.action==='save'||c.action==='delete').length,0);
 h.close();
});

test('legacy saved Pro tools cannot replace the active analysis',async()=>{
 const legacy={id:'old-1',name:'Archived model',product:'retired-product',input:{},result:{positionUnits:999}};
 const h=await load({user:true,tier:'pro',query:'?tool=risk',handler:data=>data.action==='list'?{items:[legacy],limit:500}:undefined});
 const entry=h.document.querySelector('#savedItems article');
 const [open,remove]=entry.querySelectorAll('button');
 assert.equal(open.disabled,true,'unsupported saved tool must not be opened');
 assert.match(entry.textContent,/no longer available/);
 assert.equal(remove.disabled,false,'legacy records must remain deletable');
 open.onclick();
 assert.equal(h.document.getElementById('toolTitle').textContent,'Position risk planner');
 assert.doesNotMatch(h.document.getElementById('result').textContent,/999/);
 assert.equal(h.calls.filter(c=>c.action==='delete'||c.action==='run').length,0);
 h.close();
});


test('membership refresh removes previously rendered paid results after access is revoked',async()=>{
 let tier='starter';
 const h=await load({user:true,query:'?tool=risk',handler:data=>{
  if(data.action==='status')return {tier,plans:PLANS,hasBillingAccount:true};
  if(data.action==='run')return {result:{positionUnits:987654}};
 }});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.document.getElementById('result').textContent,/987,654|987654/);
 tier=null;
 await h.document.getElementById('loadSaved').onclick();
 assert.doesNotMatch(h.document.getElementById('result').textContent,/987,654|987654/);
 assert.match(h.document.getElementById('result').textContent,/Membership access changed/);
 assert.doesNotMatch(h.document.getElementById('accessMessage').textContent,/Included in your membership/);
 h.close();
});

test('Pro risk sizing retains six-decimal position units without changing money precision',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>data.action==='run'?{result:{riskBudget:12.34567,units:0.000125,lossAtStop:12.34567}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 const cards=[...h.document.querySelectorAll('#result .metric')];
 const valueFor=label=>cards.find(card=>card.querySelector('small').textContent===label)?.querySelector('strong').textContent;
 assert.equal(valueFor('Units'),'0.000125','a nonzero 6-decimal position must not display as zero');
 assert.equal(valueFor('Risk Budget'),'12.346','other monetary results keep current 3-decimal formatting');
 h.close();
});
test('Pro scenario tables retain six-decimal units and existing other column precision',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=scenarios',handler:data=>data.action==='run'?{result:{scenarios:[{riskMultiplier:1,units:0.000003,profitAtTarget:9.876543}]}}:undefined});
 h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual([...h.document.querySelectorAll('#result tbody tr td')].map(el=>el.textContent),['1','0.000003','9.877']);
 h.close();
});


test('Pro risk results distinguish small nonzero money and ratios from actual zero',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>data.action==='run'?{result:{riskBudget:0.0001,units:0.000125,lossAtStop:0,profitAtTarget:1e-12,rewardRisk:0.00001}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  const cards=[...h.document.querySelectorAll('#result .metric')];
  const valueFor=label=>cards.find(card=>card.querySelector('small').textContent===label)?.querySelector('strong').textContent;
  assert.equal(valueFor('Risk Budget'),'0.0001');
  assert.equal(valueFor('Units'),'0.000125');
  assert.equal(valueFor('Loss At Stop'),'0');
  assert.equal(valueFor('Profit At Target'),'1E-12');
  assert.equal(valueFor('Reward Risk'),'0.00001');
 }finally{h.close();}
});
test('Pro portfolio result rows retain the sign of small nonzero losses',async()=>{
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:data=>data.action==='run'?{result:{rows:[{symbol:'SMALL',value:0.001,scenarioPL:-0.00001},{symbol:'FLAT',value:0,scenarioPL:0}]}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  const rows=[...h.document.querySelectorAll('#result > .table-wrap tbody tr')];
  assert.deepEqual(rows.map(row=>[...row.cells].map(cell=>cell.textContent)),[['SMALL','0.001','-0.00001'],['FLAT','0','0']]);
 }finally{h.close();}
});

test('Pro save retries an uncertain response with the same idempotency request',async()=>{
 let attempts=0;
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>{
  if(data.action==='save'){
   if(++attempts===1)throw Error('Connection interrupted after server commit');
   return {saved:true,id:'request-'+data.requestId,result:{positionUnits:42}};
  }
 }});
 h.document.getElementById('workspaceName').value='London risk plan';
 await h.document.getElementById('saveTool').onclick();
 assert.match(h.document.getElementById('status').textContent,/Connection interrupted/);
 await h.document.getElementById('saveTool').onclick();
 const requests=h.calls.filter(c=>c.action==='save');
 assert.equal(requests.length,2);
 assert.match(requests[0].requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
 assert.equal(requests[0].requestId,requests[1].requestId,'retry must not create a second saved record');
 assert.equal(requests[0].accountUid,'owner','backend must reject a save made with another signed-in identity');
 assert.match(h.document.getElementById('status').textContent,/Workspace saved to your account/);
 h.close();
});

test('Pro save creates fresh request IDs after edited inputs and names',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>{
  if(data.action==='save')throw Error('Save timed out');
 }});
 const name=h.document.getElementById('workspaceName');name.value='London risk';
 await h.document.getElementById('saveTool').onclick();
 name.value='New York risk';name.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 await h.document.getElementById('saveTool').onclick();
 const balance=h.document.getElementById('tool-balance');balance.value='15000';balance.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
 await h.document.getElementById('saveTool').onclick();
 const ids=h.calls.filter(c=>c.action==='save').map(c=>c.requestId);
 assert.equal(ids.length,3);
 assert.equal(new Set(ids).size,3,'new payloads must not reuse an earlier save request');
 h.close();
});

test('two explicitly successful Pro saves can still create separate saved records',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>
  data.action==='save'?{saved:true,id:'request-'+data.requestId,result:{positionUnits:1}}:undefined
 });
 h.document.getElementById('workspaceName').value='Risk plan';
 await h.document.getElementById('saveTool').onclick();
 await h.document.getElementById('saveTool').onclick();
 const ids=h.calls.filter(c=>c.action==='save').map(c=>c.requestId);
 assert.equal(ids.length,2);
 assert.notEqual(ids[0],ids[1],'a successful save clears the retry token');
 h.close();
});

test('Professional simulation constrains trades per path to whole numbers without restricting other numeric fields',async()=>{
 const h=await load({user:true,tier:'pro',query:'?tool=simulation'});
 try{
  const field=h.document.getElementById('tool-trades');
  assert.equal(field.min,'1');assert.equal(field.max,'500');assert.equal(field.step,'1');
  for(const value of ['1','100','500']){field.value=value;assert.equal(field.checkValidity(),true);}
  for(const value of ['0','10.5','501']){field.value=value;assert.equal(field.checkValidity(),false);}
  assert.equal(h.document.getElementById('tool-riskPct').step,'any');
 }finally{h.close();}
});

test('failed Pro membership refresh clears stale access and results, then allows recovery',async()=>{
 let unavailable=false;
 const saved={id:'saved-risk',name:'Private risk model',product:'risk',input:{balance:'10000'},result:{units:987654}};
 const h=await load({user:true,query:'?tool=risk',handler:data=>{
  if(data.action==='status'){
   if(unavailable)throw Error('Network unavailable');
   return {tier:'starter',plans:PLANS,hasBillingAccount:true};
  }
  if(data.action==='list')return {items:[saved],limit:25};
  if(data.action==='run')return {result:{units:987654}};
 }});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(h.document.getElementById('result').textContent,/987,654|987654/);
  assert.match(h.document.getElementById('savedItems').textContent,/Private risk model/);
  unavailable=true;
  await h.document.getElementById('loadSaved').onclick();
  assert.match(h.document.getElementById('membershipTitle').textContent,/unavailable/);
  assert.doesNotMatch(h.document.getElementById('accessMessage').textContent,/Included/);
  assert.doesNotMatch(h.document.getElementById('result').textContent,/987,654|987654/);
  assert.match(h.document.getElementById('result').textContent,/Refresh membership/);
  assert.doesNotMatch(h.document.getElementById('savedItems').textContent,/Private risk model/);
  assert.equal(h.document.getElementById('savedSearchControls').hidden,true);
  assert.equal(h.document.getElementById('manageBilling').hidden,false);
  assert.match(h.document.getElementById('status').textContent,/Manage subscription/);
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.calls.filter(c=>c.action==='run').length,1);
  unavailable=false;
  await h.document.getElementById('loadSaved').onclick();
  assert.match(h.document.getElementById('accessMessage').textContent,/Included/);
  assert.match(h.document.getElementById('savedItems').textContent,/Private risk model/);
  assert.equal(h.document.getElementById('tool-balance').value,'10000');
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.calls.filter(c=>c.action==='run').length,2);
  assert.match(h.document.getElementById('result').textContent,/987,654|987654/);
 }finally{h.close();}
});
test('initial Pro verification failure does not advertise an unknown billing account',async()=>{
 const h=await load({user:true,handler:data=>{if(data.action==='status')throw Error('Network unavailable');}});
 try{
  assert.match(h.document.getElementById('membershipTitle').textContent,/unavailable/);
  assert.match(h.document.getElementById('status').textContent,/Refresh to try again/);
  assert.doesNotMatch(h.document.getElementById('status').textContent,/Manage subscription/);
  assert.doesNotMatch(h.document.getElementById('membershipText').textContent,/Manage subscription/);
  assert.equal(h.document.getElementById('manageBilling').hidden,true);
  assert.equal(h.calls.filter(c=>c.action==='list').length,0);
 }finally{h.close();}
});

test('paid Journal path inspector explains first loss, recovery and account currency',async()=>{
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>d.action==='run'?{result:{curve:[-20,10,5,15],journalCurrency:{unit:'USD'}}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const details=h.document.querySelector('.path-inspector');assert.ok(details);assert.equal(details.open,false);
  assert.match(details.textContent,/not account equity/);
  const rows=[...details.querySelectorAll('tbody tr')].map(r=>[...r.children].map(c=>c.textContent));
  assert.deepEqual(rows,[['Trade 1','-20','-20','20'],['Trade 2','10','30','0'],['Trade 3','5','-5','5'],['Trade 4','15','10','0']]);
  assert.equal(details.querySelectorAll('thead th[scope="col"]').length,4);
  await h.changeUser(null);assert.equal(h.document.querySelector('.path-inspector'),null);
 }finally{h.close();}
});
test('paid simulation inspector includes starting equity and expires with changed inputs',async()=>{
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result:{curve:[10000,9900,10100]}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const details=h.document.querySelector('.path-inspector');assert.match(details.textContent,/not the distribution/);
  const rows=[...details.querySelectorAll('tbody tr')].map(r=>[...r.children].map(c=>c.textContent));
  assert.deepEqual(rows,[['Start','10,000','—','0'],['Trade 1','9,900','-100','100'],['Trade 2','10,100','200','0']]);
  h.document.getElementById('tool-balance').dispatchEvent(new h.document.defaultView.Event('input'));
  assert.equal(h.document.querySelector('.path-inspector'),null);
 }finally{h.close();}
});
test('empty or invalid paths produce no inspector, and guest analysis remains blocked',async()=>{
 for(const curve of [[],[1,NaN]]){
  const h=await load({user:true,tier:'starter',handler:d=>d.action==='run'?{result:{curve,journalCurrency:{unit:'USD'}}}:undefined});
  try{h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));assert.equal(h.document.querySelector('.path-inspector'),null);assert.equal(h.document.querySelector('#result svg'),null);}finally{h.close();}
 }
 const h=await load();try{h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));assert.equal(h.calls.filter(c=>c.action==='run').length,0);assert.equal(h.document.querySelector('.path-inspector'),null);}finally{h.close();}
});
test('saved paid analytics opens with a fresh inspector and switching tools removes it',async()=>{
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items:[{id:'path',name:'Saved path',product:'analytics',input:{},result:{curve:[0,0]}}],limit:25}:undefined});
 try{
  h.document.querySelector('#savedItems article button').click();
  assert.equal(h.document.querySelectorAll('.path-inspector tbody tr').length,2);
  assert.match(h.document.querySelector('.path-inspector').textContent,/Trade 2/);
  h.document.querySelector('#productCards [data-key="risk"]').click();assert.equal(h.document.querySelector('.path-inspector'),null);
 }finally{h.close();}
});

test('failed saved-list refresh after a Pro downgrade removes stale records and restores current access on retry',async()=>{
 let tier='pro',fail=false;
 const item={id:'old-plus',name:'Private portfolio',product:'portfolio',input:{balance:'10000'},result:{grossExposure:987654}};
 const h=await load({user:true,handler:data=>{
  if(data.action==='status')return {tier,plans:PLANS,hasBillingAccount:true};
  if(data.action==='list'){
   if(fail)throw Error('List unavailable');
   return {items:[tier==='starter'?{id:item.id,name:item.name,product:item.product,locked:true}:item],limit:PLANS[tier].saved};
  }
 }});
 try{
  const search=h.document.getElementById('savedSearch');
  search.value='portfolio';search.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
  assert.equal(h.document.querySelector('#savedItems article button').disabled,false);
  tier='starter';fail=true;
  await h.document.getElementById('loadSaved').onclick();
  assert.equal(h.document.querySelectorAll('#savedItems article').length,0);
  assert.equal(h.document.getElementById('savedSearchControls').hidden,true);
  assert.equal(h.document.getElementById('savedSearchCount').textContent,'');
  assert.match(h.document.getElementById('status').textContent,/could not be refreshed/);
  assert.match(h.document.getElementById('membershipTitle').textContent,/Essential/);
  assert.equal(h.document.getElementById('manageBilling').hidden,false);
  fail=false;
  await h.document.getElementById('loadSaved').onclick();
  const [open,remove]=h.document.querySelector('#savedItems article').querySelectorAll('button');
  assert.equal(open.disabled,true);
  assert.equal(remove.disabled,false);
  assert.equal(search.value,'portfolio');
  assert.equal(h.document.getElementById('savedSearchControls').hidden,false);
 }finally{h.close();}
});

test('confirmed Pro save stays successful when the saved-list refresh fails',async()=>{
 let fail=false,items=[];
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>{
  if(data.action==='save'){
   items.push({id:data.requestId,name:data.name,product:data.product,input:data.input,result:{units:42}});
   fail=true;return {saved:true,id:data.requestId,result:{units:42}};
  }
  if(data.action==='list'){
   if(fail)throw Error('List unavailable');
   return {items,limit:25};
  }
 }});
 try{
  h.document.getElementById('workspaceName').value='Confirmed risk plan';
  await h.document.getElementById('saveTool').onclick();
  assert.match(h.document.getElementById('status').textContent,/Workspace saved to your account.*could not be refreshed/);
  assert.match(h.document.getElementById('result').textContent,/42/);
  assert.equal(h.document.querySelectorAll('#savedItems article').length,0);
  fail=false;await h.document.getElementById('loadSaved').onclick();
  assert.match(h.document.getElementById('savedItems').textContent,/Confirmed risk plan/);
  assert.equal(h.calls.filter(c=>c.action==='save').length,1);
 }finally{h.close();}
});

test('confirmed Pro deletion reports success even if the list refresh fails',async()=>{
 let fail=false,items=[{id:'delete-once',name:'Old risk plan',product:'risk',input:{},result:{units:42}}];
 const h=await load({user:true,tier:'starter',handler:data=>{
  if(data.action==='list'){
   if(fail)throw Error('List unavailable');
   return {items,limit:25};
  }
  if(data.action==='delete'){items=[];fail=true;return {deleted:true};}
 }});
 try{
  const [,remove,confirmDelete]=h.document.querySelector('#savedItems article').querySelectorAll('button');
  remove.onclick();await confirmDelete.onclick();
  assert.match(h.document.getElementById('status').textContent,/Workspace deleted.*could not be refreshed/);
  assert.equal(h.document.querySelectorAll('#savedItems article').length,0);
  assert.equal(h.document.activeElement,h.document.querySelector('.saved h2'));
  fail=false;await h.document.getElementById('loadSaved').onclick();
  assert.match(h.document.getElementById('savedItems').textContent,/0 \/ 25 saved/);
  assert.equal(h.calls.filter(c=>c.action==='delete').length,1);
 }finally{h.close();}
});

test('checkout return does not claim a new payment or unlock an out-of-plan tool',async()=>{
 const h=await load({user:true,tier:'starter',billing:true,query:'?checkout=complete&tool=simulation'});
 try{
  const message=h.document.getElementById('status').textContent;
  assert.match(message,/Essential membership verified/);
  assert.match(message,/Professional or higher is required for this tool/i);
  assert.match(message,/does not confirm a new checkout payment/);
  assert.doesNotMatch(message,/Payment confirmed|tools are unlocked/i);
  assert.doesNotMatch(h.document.getElementById('accessMessage').textContent,/Included/);
  assert.equal(h.calls.filter(c=>c.action==='checkout').length,0);
 }finally{h.close();}
});
test('checkout return distinguishes verified Apple access from a new web payment',async()=>{
 const h=await load({user:true,query:'?checkout=complete',handler:data=>data.action==='status'?{tier:'pro',accessProvider:'apple',plans:PLANS}:undefined});
 try{
  assert.match(h.document.getElementById('status').textContent,/App Store membership verified.*does not confirm a new checkout payment/);
  assert.match(h.document.getElementById('accessMessage').textContent,/Included/);
 }finally{h.close();}
});
test('signed-out checkout return asks for the checkout account instead of implying payment verification',async()=>{
 const h=await load({query:'?checkout=complete'});
 try{
  assert.match(h.document.getElementById('status').textContent,/Sign in with the account used at checkout/);
  assert.equal(h.calls.length,0);
 }finally{h.close();}
});

test('paid Journal chart includes zero and the first trade even for a single gain or loss',async()=>{
 for(const [curve,expected,range] of [
  [[-20],'10,20 590,150','range -20 to 0'],
  [[20],'10,150 590,20','range 0 to 20'],
  [[-20,-10],'10,20 300,150 590,85','range -20 to 0']
 ]){
  const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>d.action==='run'?{result:{curve,journalCurrency:{unit:'USD'}}}:undefined});
  try{
   h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
   const area=h.document.getElementById('result');
   assert.match(area.querySelector('svg').getAttribute('aria-label'),/starting at zero/);
   assert.equal(area.querySelector('polyline').getAttribute('points'),expected);
   assert.ok(area.textContent.includes(range));
   assert.equal(area.querySelectorAll('.path-inspector tbody tr').length,curve.length);
  }finally{h.close();}
 }
});
test('paid simulation chart retains its starting equity without adding a zero point',async()=>{
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result:{curve:[100,80,120]}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const area=h.document.getElementById('result');
  assert.equal(area.querySelector('polyline').getAttribute('points'),'10,85 300,150 590,20');
  assert.ok(area.textContent.includes('range 80 to 120'));
 }finally{h.close();}
});
test('paid portfolio stress rows have a portfolio-specific accessible caption',async()=>{
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result:{rows:[{symbol:'AAPL',value:100,scenarioPL:-5}]}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  assert.equal(h.document.querySelector('#result table caption').textContent,'Portfolio stress test results');
 }finally{h.close();}
});

test('paid Portfolio Stress groups repeated symbols and ranks losses separately from gains',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result:run(d.product,d.input)}:undefined});
 try{
  const $=id=>h.document.getElementById(id);
  $('tool-shock').value='-10';
  $('tool-positions').value='AAPL, 6000\n aapl, -1000\nMSFT, 3000\nSPY, -2000\nQQQ, -1000\nflat, 5\nFLAT, -5';
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const details=h.document.querySelector('.portfolio-drivers');assert.ok(details);assert.equal(details.open,false);
  assert.match(details.textContent,/Gross losses across losing symbols: 800 · Gains across gaining symbols: 300/);
  assert.match(details.textContent,/1 symbol has no net change/);
  const rows=[...details.querySelectorAll('tbody tr')].map(r=>[...r.children].map(c=>c.textContent));
  assert.deepEqual(rows,[['AAPL','Loss','-500','62.5%'],['MSFT','Loss','-300','37.5%'],['SPY','Gain','200','66.7%'],['QQQ','Gain','100','33.3%']]);
  assert.equal($('result').querySelector('.table-wrap').querySelectorAll('tbody tr').length,7);
  assert.match($('result').querySelector('.metric-grid').textContent,/Scenario P\/L-500/);
  $('tool-shock').value='0';$('tool-shock').dispatchEvent(new h.document.defaultView.Event('input'));
  assert.equal(h.document.querySelector('.portfolio-drivers'),null);
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const flat=h.document.querySelector('.portfolio-drivers');
  assert.match(flat.textContent,/No symbol gains or loses value/);
  assert.match(flat.textContent,/5 symbols have no net change/);
  assert.equal(flat.querySelector('table'),null);
 }finally{h.close();}
});


test('paid Portfolio Stress isolates a grouped symbol without running or saving again',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result:run(d.product,d.input)}:undefined});
 try{
  const $=id=>h.document.getElementById(id);
  $('tool-balance').value='10000';$('tool-shock').value='-5';
  $('tool-positions').value='AAPL, 8000\naapl, -2000\nSPY, -6000\nFLAT, 100\nflat, -100';
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const details=h.document.querySelector('.portfolio-drivers'),select=details.querySelector('select'),preview=details.querySelector('.portfolio-symbol-preview [role="status"]');
  assert.ok(select);assert.deepEqual([...select.options].map(option=>option.value),['','AAPL','SPY']);
  assert.equal(preview.textContent,'');const calls=h.calls.length;
  for(const [symbol,output] of [['AAPL',/AAPL only.*5%.*P\/L: -300.*equity: 9,700/],['SPY',/SPY only.*P\/L: \+300.*equity: 10,300/]]){
   select.value=symbol;select.dispatchEvent(new h.document.defaultView.Event('change'));
   assert.match(preview.textContent,output);
   assert.match(preview.textContent,/All symbols: P\/L: 0.*equity: 10,000/);
  }
  select.value='';select.dispatchEvent(new h.document.defaultView.Event('change'));assert.equal(preview.textContent,'');
  assert.equal(h.calls.length,calls);
  $('tool-shock').value='0';$('tool-shock').dispatchEvent(new h.document.defaultView.Event('input'));
  assert.equal(h.document.querySelector('.portfolio-symbol-preview'),null);
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  assert.equal(h.document.querySelector('.portfolio-symbol-preview'),null);
 }finally{h.close();}
});

test('saved Pro symbol previews use their own matching shock and equity, not form defaults',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:600,shock:25,positions:[{symbol:'SHORT',value:-3000}]};
 const result=run('portfolio',input);
 for(const [tier,fixtureInput,show] of [['pro',input,true],['starter',input,false],['pro',{...input,shock:10},false],['pro',{positions:input.positions},false]]){
  const item={id:'fixture-shock',product:'portfolio',name:'Stored shock',input:fixtureInput,result};
  const h=await load({user:true,tier,handler:d=>d.action==='list'?{items:[item],limit:25}:undefined});
  try{
   h.document.querySelector('#savedItems article button').click();
   const section=h.document.querySelector('.portfolio-symbol-preview');
   if(!show){assert.equal(section,null);continue;}
   const select=section.querySelector('select');select.value='SHORT';select.dispatchEvent(new h.document.defaultView.Event('change'));
   assert.match(section.textContent,/Saved result.*not a liquidation threshold.*SHORT only.*25%.*P\/L: -750.*equity: -150/);
   assert.equal(h.calls.some(c=>c.action==='run'||c.action==='save'),false);
  }finally{h.close();}
 }
});

test('paid Portfolio Stress preserves genuine small symbol drivers and removes false fractional residuals',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result:run(d.product,d.input)}:undefined});
 try{
  const $=id=>h.document.getElementById(id);
  $('tool-shock').value='100';
  $('tool-positions').value='GAIN, 1000000000\ngain, 0.00000001\nGAIN, -1000000000\nLOSS, -1000000000\nloss, -0.00000001\nLOSS, 1000000000\nFLAT, 0.1\nflat, 0.2\nFLAT, -0.1\nFLAT, -0.2';
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const details=h.document.querySelector('.portfolio-drivers');assert.ok(details);
  const rows=[...details.querySelectorAll('tbody tr')].map(r=>[...r.children].map(c=>c.textContent));
  assert.deepEqual(rows,[['LOSS','Loss','-1e-8','100.0%'],['GAIN','Gain','1e-8','100.0%']]);
  assert.match(details.textContent,/1 symbol has no net change/);
 }finally{h.close();}
});

test('portfolio breakdown works when opening an entitled saved result, but is absent when locked',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:10000,shock:10,positions:[{symbol:'ONE',value:1500},{symbol:'TWO',value:500}]};
 const item={id:'fixture-portfolio',product:'portfolio',name:'Paid portfolio fixture',input,result:run('portfolio',input)};
 for(const tier of ['plus','starter']){
  const h=await load({user:true,tier,handler:d=>d.action==='list'?{items:[item],limit:25}:undefined});
  try{
   const open=h.document.querySelector('#savedItems article button');
   assert.equal(open.disabled,tier==='starter');
   open.click();
   const details=h.document.querySelector('.portfolio-drivers');
   if(tier==='plus'){
    assert.match(details.textContent,/Gross losses across losing symbols: 0 · Gains across gaining symbols: 200/);
    assert.match(details.textContent,/ONEGain15075.0%/);
    await h.changeUser(null);assert.equal(h.document.querySelector('.portfolio-drivers'),null);
   }else assert.equal(details,null);
  }finally{h.close();}
 }
});

test('Professional compares fresh runs against a page-only baseline and can replace or clear it',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result:run(d.product,d.input)}:undefined});
 const $=id=>h.document.getElementById(id);
 const panel=()=>h.document.querySelector('.simulation-compare');
 const submit=async()=>{$('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
 const edit=(key,value)=>{const e=$('tool-'+key);e.value=String(value);e.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));};
 try{
  await submit();
  let pin=panel().querySelector('button');
  assert.equal(pin.textContent,'Pin as baseline');assert.equal(pin.type,'button');
  pin.click();assert.equal(panel().querySelector('table'),null);
  assert.match(h.document.activeElement.textContent,/Clear baseline/);
  assert.equal(h.calls.filter(d=>d.action==='run').length,1);
  edit('riskPct',2);assert.equal(panel(),null);
  await submit();
  const rows=[...panel().querySelectorAll('tbody tr')].map(tr=>[...tr.children].map(td=>td.textContent));
  assert.equal(rows.length,9);
  assert.equal(panel().querySelector('.table-wrap').tabIndex,0);
  assert.match(rows[0][0],/Median ending equity/);
  assert.match(rows[0][3],/^\+5,201/);
  assert.equal(rows[1][3],'+10.3 pp');
  assert.equal(rows[2][3],'0 pp');
  assert.match(rows[5][0],/Reached 10% drawdown.*last modeled trade/);
  assert.match(panel().textContent,/1% risk\/trade/);assert.match(panel().textContent,/2% risk\/trade/);
  assert.doesNotMatch(panel().textContent,/Starting equity or trade count differs/);
  edit('trades',50);await submit();
  assert.match(panel().textContent,/Starting equity or trade count differs/);
  panel().querySelector('button').click();assert.equal(panel().querySelector('table'),null);
  [...panel().querySelectorAll('button')].find(e=>e.textContent==='Clear baseline').click();
  assert.equal(panel().querySelector('button').textContent,'Pin as baseline');
 }finally{h.close();}
});

test('saved Simulation baseline is explicit and clears on access loss or account change',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:10000,riskPct:1,winRate:45,rewardRisk:2,trades:100};
 const item={id:'old-sim',name:'Saved simulator',product:'simulation',input,result:run('simulation',input)};
 let tier='pro';
 const h=await load({user:true,query:'?tool=simulation',statusTier:()=>tier,handler:d=>{
  if(d.action==='run')return {result:run(d.product,d.input)};
  if(d.action==='list')return {items:[item],limit:25};
 }});
 const panel=()=>h.document.querySelector('.simulation-compare');
 const submit=async()=>{h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
 try{
  h.document.querySelector('#savedItems article button').click();
  const pin=panel()?.querySelector('button');
  assert.equal(pin?.textContent,'Pin saved result as baseline');
  assert.equal(panel().querySelector('table'),null,'opening a saved simulation does not implicitly pin it');
  pin.click();assert.match(h.document.activeElement.textContent,/Clear baseline/);
  assert.equal(h.calls.filter(d=>['run','save'].includes(d.action)).length,0);
  tier='plus';await h.document.getElementById('loadSaved').onclick();
  assert.equal(panel(),null);await submit();assert.equal(h.calls.filter(d=>d.action==='run').length,0);
  tier='pro';await h.document.getElementById('loadSaved').onclick();await submit();
  assert.equal(panel().querySelector('button').textContent,'Pin as baseline');
  h.document.querySelector('#savedItems article button').click();panel().querySelector('button').click();
  await h.changeUser({uid:'different-fixture-account'});await submit();
  assert.equal(panel().querySelector('button').textContent,'Pin as baseline');
 }finally{h.close();}
});

for(const action of ['checkout','portal']){
 const openBilling=h=>action==='checkout'?h.document.querySelector('[data-plan="plus"]').onclick():h.document.getElementById('manageBilling').onclick();
 const storedTool=h=>h.document.defaultView.sessionStorage.getItem('fynxProCheckoutTool');
 test('Pro '+action+' rejects an account mismatch before calling the backend',async()=>{
  const h=await load({user:true,billing:true,query:'?tool=risk'});
  try{
   h.setFirebaseUser({uid:'other'});
   await openBilling(h);
   assert.equal(h.calls.filter(c=>c.action===action).length,0);
   assert.equal(h.location.hostname,'www.fynxfinanceworld.com');
   assert.equal(storedTool(h),null);
  }finally{h.close();}
 });
 test('Pro '+action+' rejects late responses across account transitions',async()=>{
  for(const next of [null,{uid:'other'}])for(const notify of [false,true]){
   let finish;
   const h=await load({user:true,billing:true,query:'?tool=risk',handler:d=>d.action===action?new Promise(resolve=>{finish=resolve;}):undefined});
   try{
    const pending=openBilling(h);
    assert.equal(h.calls.find(c=>c.action===action).accountUid,'owner');
    assert.equal(typeof finish,'function');
    if(notify)await h.changeUser(next);else h.setFirebaseUser(next);
    finish({url:'https://billing.stripe.com/p/session'});
    await pending;
    assert.equal(h.location.hostname,'www.fynxfinanceworld.com');
    assert.equal(storedTool(h),null);
   }finally{h.close();}
  }
 });
 test('Pro '+action+' rejects a session from before sign-out and re-sign-in',async()=>{
  let finish;
  const h=await load({user:true,billing:true,handler:d=>d.action===action?new Promise(resolve=>{finish=resolve;}):undefined});
  try{
   const pending=openBilling(h);
   await h.changeUser(null);await h.changeUser({uid:'owner'});
   finish({url:'https://billing.stripe.com/p/session'});
   await pending;
   assert.equal(h.location.hostname,'www.fynxfinanceworld.com');
   assert.equal(storedTool(h),null);
  }finally{h.close();}
 });
 test('Pro '+action+' preserves a verified same-account redirect and rejects untrusted hosts',async()=>{
  for(const valid of [true,false]){
   const destination=valid?'https://'+(action==='checkout'?'checkout':'billing')+'.stripe.com/p/session':'https://billing.stripe.com.invalid/p/session';
   const h=await load({user:true,billing:true,query:'?tool=risk',destination});
   try{
    await openBilling(h);
    const request=h.calls.find(c=>c.action===action);
    assert.equal(request.accountUid,'owner');
    assert.equal(request.tool,'risk');
    if(action==='checkout')assert.equal(request.tier,'plus');
    assert.equal(h.location.hostname,valid?(action==='checkout'?'checkout':'billing')+'.stripe.com':'www.fynxfinanceworld.com');
    assert.equal(storedTool(h),valid&&action==='checkout'?'risk':null);
   }finally{h.close();}
  }
 });
}

test('paid saved-workspace tool filter combines with text search, survives refresh, and resets across accounts',async()=>{
 const items=[
  {id:'r',product:'risk',name:'London Risk Plan',input:{},result:{}},
  {id:'p',product:'portfolio',name:'London Stress Plan',input:{},result:{}},
  {id:'w',product:'watchlist',name:'New York Watchlist',input:{},result:{}},
  {id:'old',product:'legacy-tool',name:'Old London Plan',input:{},result:{}}
 ];
 const h=await load({user:true,tier:'plus',handler:d=>d.action==='list'?{items,limit:100}:undefined});
 const $=id=>h.document.getElementById(id),filter=$('savedToolFilter');
 const set=(el,value,event)=>{el.value=value;el.dispatchEvent(new h.document.defaultView.Event(event,{bubbles:true}));};
 const visible=()=>[...$('savedItems').querySelectorAll('article:not([hidden])')].map(el=>el.querySelector('strong').textContent);
 try{
  assert.equal(filter.value,'');
  assert.equal(filter.querySelector('option[value="export"]'),null);
  assert.equal(visible().length,4);
  const calls=h.calls.length;
  set(filter,'portfolio','change');assert.deepEqual(visible(),['London Stress Plan']);
  set($('savedSearch'),'risk','input');assert.deepEqual(visible(),[]);
  assert.match($('savedSearchCount').textContent,/0 of 4/);
  set($('savedSearch'),'london','input');assert.deepEqual(visible(),['London Stress Plan']);
  assert.equal(h.calls.length,calls,'filtering does not call the service');
  await $('loadSaved').onclick();
  assert.equal(filter.value,'portfolio');assert.deepEqual(visible(),['London Stress Plan']);
  await h.changeUser({uid:'other'});assert.equal(filter.value,'');assert.equal($('savedSearch').value,'');assert.equal(visible().length,4);
  await h.changeUser(null);
  assert.equal($('savedSearchControls').hidden,true);assert.equal(visible().length,0);
 }finally{h.close();}
});

test('paid workspace operations bind status, list, run, save and delete to the displayed account',async()=>{
 const item={id:'account-fixture',product:'risk',name:'Account fixture',input:{},result:{}};
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>{
  if(d.action==='list')return {items:[item],limit:25};
  if(d.action==='run'||d.action==='save')return {result:{units:5}};
  if(d.action==='delete')return {deleted:true};
 }});
 const $=id=>h.document.getElementById(id);
 try{
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  await $('saveTool').onclick();
  const buttons=[...$('savedItems').querySelectorAll('article button')];
  buttons.find(b=>b.textContent==='Delete').click();
  await buttons.find(b=>b.textContent==='Confirm delete').onclick();
  for(const action of ['status','list','run','save','delete']){
   const calls=h.calls.filter(d=>d.action===action);
   assert.ok(calls.length,action);
   assert.ok(calls.every(d=>d.accountUid==='owner'),action);
  }
 }finally{h.close();}
});

test('paid workspace rejects requests and saved record opening during an unobserved account switch',async()=>{
 const item={id:'account-fixture',product:'risk',name:'Private fixture',input:{},result:{units:987654}};
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>d.action==='list'?{items:[item],limit:25}:undefined});
 const $=id=>h.document.getElementById(id);
 try{
  const buttons=[...$('savedItems').querySelectorAll('article button')];
  buttons.find(b=>b.textContent==='Delete').click();
  const count=h.calls.length;
  h.setFirebaseUser({uid:'other'});
  buttons.find(b=>b.textContent==='Open').click();
  assert.doesNotMatch($('result').textContent,/987,654|987654/);
  await buttons.find(b=>b.textContent==='Confirm delete').onclick();
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  await $('saveTool').onclick();
  await $('loadSaved').onclick();
  assert.equal(h.calls.length,count,'no stale-account request is sent');
 }finally{h.close();}
});

test('late paid analysis and list responses are discarded before Firebase notifies the page',async()=>{
 for(const action of ['run','list']){
  let finish,defer=false;
  const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>{
   if(defer&&d.action===action)return new Promise(resolve=>{finish=resolve;});
  }});
  const $=id=>h.document.getElementById(id);
  try{
   defer=true;
   const pending=action==='run'?$('toolForm').onsubmit({preventDefault(){}}):$('loadSaved').onclick();
   await new Promise(r=>setImmediate(r));
   assert.equal(typeof finish,'function');
   h.setFirebaseUser(null);
   finish(action==='run'?{result:{units:987654}}:{items:[{id:'old',name:'Private delayed fixture',product:'risk',input:{},result:{}}],limit:25});
   await pending;await new Promise(r=>setImmediate(r));
   assert.doesNotMatch($('result').textContent,/987,654|987654/);
   assert.doesNotMatch($('savedItems').textContent,/Private delayed fixture/);
   assert.match($('status').textContent,/Account changed|could not be refreshed/);
  }finally{h.close();}
 }
});

test('saved Journal analysis labels its snapshot and explicitly compares without replacing it',async()=>{
 const saved={id:'snapshot',name:'November review',product:'analytics',createdAt:Date.UTC(2026,10,7,16),input:{},result:{trades:1,netPL:100,winRate:100,journalCurrency:{unit:'USD'}}};
 let current={trades:2,netPL:60,winRate:50,journalCurrency:{unit:'USD'}},fail=false;
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:data=>{
  if(data.action==='list')return {items:[saved],limit:25};
  if(data.action==='run'){if(fail)throw Error('Journal temporarily unavailable');return {result:current};}
 }});
 try{
  const doc=h.document, result=doc.getElementById('result'), open=doc.querySelector('#savedItems article button');
  open.onclick();
  assert.equal(h.calls.filter(x=>x.action==='run').length,0,'opening a snapshot is not a refresh');
  assert.equal(result.querySelector('time').dateTime,'2026-11-07T16:00:00.000Z');
  assert.match(result.textContent,/Saved Journal snapshot/);
  const compare=result.querySelector('[aria-labelledby="journal-snapshot-title"] button');
  await compare.onclick();
  assert.equal(h.calls.filter(x=>x.action==='run'&&x.product==='analytics').length,1);
  const rows=()=>[...result.querySelectorAll('section table tbody tr')].map(row=>[...row.cells].map(cell=>cell.textContent));
  assert.deepEqual(rows(),[['Trades with valid realized P/L','1','2','+1'],['Net P/L','100 USD','60 USD','-40 USD'],['Win rate','100%','50%','-50 pp'],['Avg. realized P/L per trade','—','—','—'],['Profit factor','—','—','—'],['Payoff ratio','—','—','—']]);
  assert.equal(result.querySelectorAll('section table tbody th[scope=row]').length,6);
  assert.match(result.querySelector(':scope > .metric-grid').textContent,/Net P\/L100/);
  assert.equal(doc.getElementById('workspaceName').value,saved.name);
  assert.equal(h.calls.filter(x=>['save','delete'].includes(x.action)).length,0);
  assert.equal(saved.result.netPL,100);
  current={trades:0,netPL:0,winRate:0};
  await compare.onclick();
  assert.deepEqual(rows()[2],['Win rate','100%','—','—'],'no trades is not a meaningful 0% win rate');
  fail=true;
  await compare.onclick();
  assert.equal(result.querySelector('section table'),null);
  assert.match(doc.getElementById('status').textContent,/Journal temporarily unavailable/);
  assert.match(result.querySelector(':scope > .metric-grid').textContent,/Net P\/L100/);
 }finally{h.close();}
});

test('legacy Journal snapshot dates stay unknown and late comparison does not cross a tool switch',async()=>{
 let release;
 const h=await load({user:true,tier:'starter',handler:data=>{
  if(data.action==='list')return {items:[{id:'old',name:'Legacy',product:'analytics',input:{},result:{trades:1,netPL:50}}],limit:25};
  if(data.action==='run')return new Promise(resolve=>{release=resolve;});
 }});
 try{
  const doc=h.document, result=doc.getElementById('result');
  doc.querySelector('#savedItems article button').onclick();
  assert.match(result.textContent,/Save date unavailable/);
  assert.equal(result.querySelector('time'),null);
  const pending=result.querySelector('section button').onclick();
  assert.equal(typeof release,'function');
  doc.querySelector('#productCards [data-key="risk"]').onclick();
  release({result:{trades:2,netPL:999}});
  await pending;
  assert.doesNotMatch(result.textContent,/999|saved Journal snapshot|recorded Journal results/i);
  assert.match(doc.getElementById('toolTitle').textContent,/Position risk planner/);
  assert.doesNotMatch(doc.getElementById('status').textContent,/comparison ready/i);
 }finally{h.close();}
});

test('paid result tables are named keyboard-focusable scroll regions',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const cases=[
  ['analytics','starter',['Realized P/L path details','Journal analysis results']],
  ['scenarios','starter',['Scenario comparison results']],
  ['portfolio','plus',['Portfolio stress test results','Symbol contributions to this price shock']],
  ['simulation','pro',['Illustrative equity path details']]
 ];
 for(const [tool,tier,labels] of cases){
  const h=await load({user:true,tier,query:'?tool='+tool,handler:d=>{
   if(d.action!=='run')return;
   const result=run(d.product,d.input,[{pl:120,currency:'USD'},{pl:-40,currency:'USD'}]);
   if(tool==='analytics')result.rows=[{session:'London',trades:2,netPL:80}];
   return {result};
  }});
  try{
   const doc=h.document;
   doc.getElementById('toolForm').onsubmit({preventDefault(){}});
   await new Promise(r=>setImmediate(r));
   const wraps=[...doc.querySelectorAll('#result .table-wrap')];
   assert.deepEqual(wraps.map(w=>w.getAttribute('aria-label')),labels,tool);
   for(const w of wraps){
    const disclosure=w.closest('details');if(disclosure)disclosure.open=true;
    assert.equal(w.tabIndex,0,tool);
    assert.equal(w.getAttribute('role'),'region',tool);
    assert.equal(w.querySelector('caption').textContent,w.getAttribute('aria-label'));
    w.focus();assert.equal(doc.activeElement,w,tool);
   }
  }finally{h.close();}
 }
});

test('saved Journal comparison exposes its own named keyboard-scroll region',async()=>{
 const saved={id:'keyboard-snapshot',name:'Saved review',product:'analytics',input:{},result:{trades:1,netPL:100,winRate:100}};
 const h=await load({user:true,tier:'starter',handler:d=>{
  if(d.action==='list')return {items:[saved],limit:25};
  if(d.action==='run')return {result:{trades:2,netPL:60,winRate:50}};
 }});
 try{
  const doc=h.document;
  doc.querySelector('#savedItems article button').click();
  await doc.querySelector('[aria-labelledby="journal-snapshot-title"] button').onclick();
  const wrap=doc.querySelector('#result section .table-wrap');
  assert.ok(wrap);
  assert.equal(wrap.tabIndex,0);
  assert.equal(wrap.getAttribute('role'),'region');
  assert.equal(wrap.getAttribute('aria-label'),'Saved vs. current recorded Journal results');
  assert.equal(wrap.querySelector('caption').textContent,wrap.getAttribute('aria-label'));
  wrap.focus();assert.equal(doc.activeElement,wrap);
 }finally{h.close();}
});

test('paid Journal displays the recorded dates and valid trade numbers for the maximum drawdown period',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const history=[{date:'2026-11-02',pl:100},{date:'2026-11-03',pl:'invalid'},{date:'2026-11-08',pl:-60},{date:'2026-11-21',pl:60}];
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>d.action==='run'?{result:run('analytics',{},history.map(row=>({...row,currency:'USD'})))}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const section=h.document.querySelector('[aria-labelledby="journal-drawdown-period"]');
  assert.deepEqual([...section.querySelectorAll('time')].map(e=>e.dateTime),['2026-11-02','2026-11-08','2026-11-21']);
  assert.match(section.textContent,/Peak: Trade 1.*Trough: Trade 2.*First recovery: Trade 3/);
  assert.match(section.textContent,/recorded day is not an execution time/);
  assert.match(h.document.querySelector('#result .metric-grid').textContent,/Max Drawdown60/);
  assert.doesNotMatch(h.document.querySelector('#result .metric-grid').textContent,/Max Drawdown Period/);
  await h.changeUser(null);
  assert.equal(h.document.querySelector('#journal-drawdown-period'),null);
 }finally{h.close();}
});

test('paid Journal drawdown marks the baseline, missing date, no recovery and no drawdown, and leaves old snapshots untouched',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 let history=[{pl:-10,date:'2026-02-30'}];
 const legacy={id:'legacy',name:'Old Journal',product:'analytics',input:{},result:{trades:1,maxDrawdown:5,curve:[-5]}};
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='run')return {result:run('analytics',{},history.map(row=>({...row,currency:'USD'})))};
  if(d.action==='list')return {items:[legacy],limit:25};
 }});
 try{
  const rerun=async()=>{h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  const section=()=>h.document.querySelector('[aria-labelledby="journal-drawdown-period"]');
  await rerun();
  assert.match(section().textContent,/Starting P\/L of zero.*Trade 1 · Recorded date unavailable.*Not recovered in the included trades/);
  assert.equal(section().querySelector('time'),null);
  history=[{date:'2026-11-01',pl:5}];await rerun();
  assert.match(section().textContent,/No drawdown in the included trades/);
  assert.doesNotMatch(h.document.querySelector('#result .metric-grid').textContent,/Max Drawdown Period/);
  history=[];await rerun();
  assert.match(section().textContent,/No valid realized trades to measure/);
  const before=h.calls.length;
  h.document.querySelector('#savedItems article button').click();
  assert.equal(section(),null);
  assert.match(h.document.querySelector('#result .metric-grid').textContent,/Max Drawdown5/);
  assert.equal(h.calls.length,before);
 }finally{h.close();}
});

test('paid Journal export needs confirmed bounds before making a filtered download available',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 let old=true;
 const rows=[{date:'2026-10-31',symbol:'OUT'},{date:'2026-11-30',symbol:'IN'}];
 const h=await load({user:true,tier:'starter',query:'?tool=export',handler:req=>req.action==='run'?{result:run('export',old?{}:req.input,rows)}:undefined});
 try{
  const doc=h.document, field=id=>doc.getElementById('tool-'+id), state=doc.getElementById('status');
  const submit=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  const set=(id,value)=>{const i=field(id);i.value=value;i.dispatchEvent(new doc.defaultView.Event('input'));};
  const link=()=>doc.querySelector('#result a[download]');
  assert.equal(field('startDate').parentElement.hidden,false);
  assert.equal(field('startDate').required,false);
  set('startDate','2026-11-01');set('endDate','2026-11-30');await submit();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.find(c=>c.action==='run').input)),{startDate:'2026-11-01',endDate:'2026-11-30'});
  assert.match(state.textContent,/could not be confirmed/);
  assert.equal(link(),null);
  old=false;await submit();
  assert.match(doc.getElementById('result').textContent,/2026-11-01 through 2026-11-30/);
  assert.match(link().textContent,/Download 1 journal entries/);
  set('startDate','2026-12-01');
  assert.equal(link(),null);
  const before=h.calls.length;await submit();
  assert.equal(h.calls.length,before);
  assert.match(state.textContent,/on or before end date/);
  set('endDate','');await submit();
  assert.match(doc.getElementById('result').textContent,/No Journal entries match/);
  assert.equal(link(),null);
  set('startDate','');old=true;await submit();
  assert.deepEqual(Object.keys(h.calls.at(-1).input),[]);
  assert.match(link().textContent,/Download 2 journal entries/);
 }finally{h.close();}
});

test('an unpaid Journal visitor does not see the date controls or send an export request',async()=>{
 const h=await load({user:true,query:'?tool=export'});
 try{
  assert.equal(h.document.getElementById('tool-startDate').parentElement.hidden,true);
  assert.equal(h.document.getElementById('tool-endDate').parentElement.hidden,true);
  assert.equal(h.document.getElementById('exportDateHelp').hidden,true);
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  assert.equal(h.calls.some(c=>c.action==='run'),false);
  assert.equal(h.document.querySelector('#result a[download]'),null);
 }finally{h.close();}
});

test('paid Journal comparison never subtracts unmatched or unverified currencies',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const old={id:'old',product:'analytics',name:'Old snapshot',input:{},result:{trades:2,netPL:60,winRate:50,curve:[100,60],notice:'Based on recorded realized P/L, in account currency.'}};
 const usd={...old,id:'usd',name:'USD snapshot',result:run('analytics',{},[{pl:100,currency:'USD'},{pl:-40,currency:'USD'}])};
 let current=run('analytics',{},[{pl:200,currency:'JPY'}]);
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:[old,usd],limit:25};
  if(d.action==='run')return {result:current};
 }});
 try{
  const doc=h.document;
  const open=[...doc.querySelectorAll('#savedItems article button')].filter(b=>b.textContent==='Open');
  const area=doc.getElementById('result');
  const compare=async()=>{await area.querySelector('[aria-labelledby="journal-snapshot-title"] button').onclick();return [...area.querySelectorAll('section table tbody tr')].map(tr=>[...tr.cells].map(c=>c.textContent));};
  open[0].onclick();
  assert.match(area.textContent,/Historical result. Its currency was not verified/);
  assert.ok(area.querySelector('svg'),'original saved path remains readable');
  assert.deepEqual((await compare())[1],['Net P/L','60 (historical currency unverified)','200 JPY','—']);
  open[1].onclick();
  assert.deepEqual((await compare())[1],['Net P/L','60 USD','200 JPY','—']);
  current=run('analytics',{},[{pl:200,currency:'JPY'},{pl:100,currency:'USD'},{pl:null,currency:'USD'}]);
  const rows=await compare();
  assert.deepEqual(rows[1],['Net P/L','60 USD','—','—']);
  assert.match(area.textContent,/Current Journal: Monetary totals.*Records with invalid realized P\/L were omitted/);
  doc.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(r=>setImmediate(r));
  assert.equal(area.querySelector('svg'),null);
  assert.equal(area.querySelector('#journal-drawdown-period'),null);
  assert.match(area.textContent,/Counts, win rates and streaks/);
  current=old.result;
  doc.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(r=>setImmediate(r));
  assert.equal(area.querySelector('svg'),null,'older callable data is not mislabelled in a new analysis');
  assert.match(area.textContent,/currency for this run could not be verified/);
  assert.equal(h.calls.some(d=>['save','delete'].includes(d.action)),false);
 }finally{h.close();}
});

test('paid saved workspace actions identify their own record for assistive technology',async()=>{
 const items=[
  {id:'a',name:'London setup',product:'risk',input:{},result:{}},
  {id:'b',name:'Weekly stress',product:'portfolio',locked:true},
  {id:'c',name:'',product:'legacy'}
 ];
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const rows=[...h.document.querySelectorAll('#savedItems article')];
  assert.equal(rows.length,3);
  const contexts=['London setup (Position risk planner)','Weekly stress (Portfolio stress test)','Untitled workspace (legacy)'];
  for(let i=0;i<rows.length;i++){
   const buttons=[...rows[i].querySelectorAll('button')];
   assert.deepEqual(buttons.map(b=>b.textContent),['Open','Delete','Confirm delete','Cancel']);
   assert.deepEqual(buttons.map(b=>b.getAttribute('aria-label')),['Open ','Delete ','Confirm delete ','Cancel deletion of '].map(a=>a+contexts[i]));
   assert.equal(buttons[0].disabled,i!==0);
   assert.equal(buttons[2].hidden,true);
   assert.equal(buttons[3].hidden,true);
  }
  const [,remove,confirm,cancel]=rows[0].querySelectorAll('button');
  remove.click();
  assert.equal(h.document.activeElement,confirm);
  assert.equal(confirm.hidden,false);
  assert.equal(cancel.hidden,false);
  cancel.click();
  assert.equal(h.document.activeElement,remove);
  assert.equal(confirm.hidden,true);
  assert.equal(cancel.hidden,true);
  assert.equal(h.calls.filter(d=>d.action==='delete').length,0);
 }finally{h.close();}
});

test('paid simulation comparison preserves small signed changes instead of displaying zero',async()=>{
 const tiny=0.0001220703125;
 let result={endingEquityMedian:tiny,drawdownP90:2*tiny,lossFrequency:0};
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result}:undefined});
 try{
  const doc=h.document;
  const submit=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  await submit();
  doc.querySelector('.simulation-compare button').click();
  result={endingEquityMedian:2*tiny,drawdownP90:tiny,lossFrequency:0};
  await submit();
  const changes=[...doc.querySelectorAll('.simulation-compare tbody tr')].slice(0,3).map(row=>row.cells[3].textContent);
  assert.deepEqual(changes,['+0.000122','-0.000122 pp','0 pp']);
 }finally{h.close();}
});

test('paid saved Journal comparison preserves tiny currency amounts and signed changes',async()=>{
 const tiny=0.0001220703125;
 const saved={id:'tiny-snapshot',name:'Small result',product:'analytics',input:{},result:{trades:1,netPL:tiny,winRate:100,journalCurrency:{unit:'USD'}}};
 let current={...saved.result,netPL:2*tiny};
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:[saved],limit:25};
  if(d.action==='run')return {result:current};
 }});
 try{
  const doc=h.document;
  doc.querySelector('#savedItems article button').click();
  const compare=doc.querySelector('[aria-labelledby="journal-snapshot-title"] button');
  const row=()=>[...doc.querySelectorAll('#result section tbody tr')[1].cells].map(c=>c.textContent);
  await compare.onclick();
  assert.deepEqual(row(),['Net P/L','0.000122 USD','0.000244 USD','+0.000122 USD']);
  current={...current,netPL:0};
  await compare.onclick();
  assert.deepEqual(row(),['Net P/L','0.000122 USD','0 USD','-0.000122 USD']);
  current={...current,journalCurrency:{unit:'JPY'}};
  await compare.onclick();
  assert.equal(row()[3],'—');
  assert.equal(h.calls.some(d=>['save','delete'].includes(d.action)),false);
 }finally{h.close();}
});

test('paid workspace duplicate action names keep stable ordinals through filtering and confirmation',async()=>{
 const items=[
  {id:'a',name:'Monday plan',product:'review',input:{notes:'First review'},result:{}},
  {id:'b',name:'Monday plan',product:'review',input:{notes:'Second review'},result:{}},
  {id:'c',name:'Monday plan',product:'simulation',locked:true,input:{},result:{}}
 ];
 const h=await load({user:true,tier:'starter',query:'?tool=review',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,rows=[...doc.querySelectorAll('#savedItems article')];
  const buttons=rows.map(row=>[...row.querySelectorAll('button')]);
  for(const [i,btns] of buttons.entries()){
   assert.deepEqual(btns.map(b=>b.textContent),['Open','Delete','Confirm delete','Cancel']);
   const context=i===2?'Monday plan (Drawdown simulator)':'Monday plan (Trading process review) ('+(i+1)+' of 2)';
   assert.deepEqual(btns.map(b=>b.getAttribute('aria-label')),['Open ','Delete ','Confirm delete ','Cancel deletion of '].map(action=>action+context));
  }
  const filter=doc.getElementById('savedToolFilter');
  filter.value='review';filter.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
  const search=doc.getElementById('savedSearch');
  search.value='Monday';search.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
  assert.deepEqual(rows.map(row=>row.hidden),[false,false,true]);
  const [open,remove,confirm,cancel]=buttons[1];
  assert.match(open.getAttribute('aria-label'),/\(2 of 2\)$/);
  remove.click();
  assert.equal(doc.activeElement,confirm);
  assert.match(doc.activeElement.getAttribute('aria-label'),/^Confirm delete .*\(2 of 2\)$/);
  assert.equal(buttons[0][2].hidden,true);
  cancel.click();
  assert.equal(doc.activeElement,remove);
  open.click();
  assert.equal(doc.getElementById('tool-notes').value,'Second review');
  assert.equal(doc.activeElement.id,'toolTitle');
  assert.deepEqual(h.calls.map(d=>d.action),['status','list']);
 }finally{h.close();}
});

test('a pending paid run does not lock the next account or unlock its in-flight run',async()=>{
 const pending=new Map();
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>{
  if(d.action==='run')return new Promise(resolve=>pending.set(d.accountUid,resolve));
 }});
 try{
  const doc=h.document,run=doc.getElementById('runTool');
  const submit=()=>doc.getElementById('toolForm').onsubmit({preventDefault(){}});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  submit();await tick();
  assert.equal(run.disabled,true);
  assert.equal(typeof pending.get('owner'),'function');
  await h.changeUser({uid:'next-account'});
  assert.equal(run.disabled,false,'new account must not wait for an old request');
  submit();await tick();
  assert.equal(typeof pending.get('next-account'),'function');
  assert.equal(run.disabled,true);
  pending.get('owner')({result:{positionUnits:777}});await tick();
  assert.equal(run.disabled,true,'old completion cannot unlock the current operation');
  assert.doesNotMatch(doc.getElementById('result').textContent,/777/);
  assert.equal(doc.getElementById('status').textContent,'Working…');
  submit();await tick();
  assert.equal(h.calls.filter(d=>d.action==='run').length,2,'current account still prevents overlapping runs');
  pending.get('next-account')({result:{positionUnits:321}});await tick();
  assert.equal(run.disabled,false);
  assert.match(doc.getElementById('result').textContent,/321/);
  assert.equal(doc.getElementById('status').textContent,'Analysis complete.');
 }finally{for(const finish of pending.values())finish({result:{}});h.close();}
});

test('sign-out releases an old paid operation without publishing its error',async()=>{
 let fail;
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>{
  if(d.action==='run')return new Promise((_,reject)=>{fail=reject;});
 }});
 try{
  const doc=h.document,run=doc.getElementById('runTool');
  doc.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run.disabled,true);
  await h.changeUser(null);
  assert.equal(run.disabled,false);
  assert.equal(doc.getElementById('membershipTitle').textContent,'Free to explore');
  fail(Error('Old account request failed'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run.disabled,false);
  assert.doesNotMatch(doc.getElementById('status').textContent,/Old account request failed|Account changed/);
  assert.doesNotMatch(doc.getElementById('accessMessage').textContent,/Included/);
 }finally{if(fail)fail(Error('cleanup'));h.close();}
});

test('explicit checkout return tool takes precedence over an older remembered tool',async()=>{
 for(const outcome of ['cancelled','complete']){
  const h=await load({user:true,tier:'starter',query:'?checkout='+outcome+'&tool=simulation',rememberedTool:'risk'});
  try{
   assert.equal(h.location.searchParams.get('tool'),'simulation');
   assert.equal(h.document.querySelector('#productCards button[data-key="simulation"]').getAttribute('aria-pressed'),'true');
   assert.doesNotMatch(h.document.getElementById('accessMessage').textContent,/Included/);
   assert.equal(h.calls.filter(c=>c.action==='checkout').length,0);
  }finally{h.close();}
 }
});
test('legacy checkout fallback does not override a later explicit tool on history navigation',async()=>{
 const h=await load({user:true,tier:'starter',query:'?checkout=cancelled',rememberedTool:'simulation'});
 try{
  assert.equal(h.location.searchParams.get('tool'),'simulation');
  h.document.querySelector('#productCards button[data-key="risk"]').click();
  assert.equal(h.location.searchParams.get('tool'),'risk');
  h.document.defaultView.dispatchEvent(new h.document.defaultView.Event('popstate'));
  assert.equal(h.location.searchParams.get('tool'),'risk');
  assert.equal(h.document.querySelector('#productCards button[data-key="risk"]').getAttribute('aria-pressed'),'true');
  assert.match(h.document.getElementById('accessMessage').textContent,/Included/);
  assert.equal(h.calls.filter(c=>c.action==='checkout').length,0);
 }finally{h.close();}
});

test('paid Journal distinguishes an empty sample from real zero win rate and expectancy',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const empty=run('analytics',{},[]);
 const invalid=run('analytics',{},[{pl:null,currency:'USD'}]);
 const breakEven=run('analytics',{},[{pl:0,currency:'USD'}]);
 const loss=run('analytics',{},[{pl:-10,currency:'USD'}]);
 const mixed=run('analytics',{},[{pl:10,currency:'USD'},{pl:-10,currency:'USD'}]);
 const win=run('analytics',{},[{pl:10,currency:'USD'}]);
 let current=empty;
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:[{id:'empty',name:'Empty sample',product:'analytics',input:{},result:empty},{id:'mixed',name:'Mixed sample',product:'analytics',input:{},result:mixed}],limit:25};
  if(d.action==='run')return {result:current};
 }});
 try{
  const doc=h.document;
  const metric=label=>[...doc.querySelectorAll('#result .metric')].find(card=>card.querySelector('small').textContent===label)?.querySelector('strong').textContent;
  const check=(win,expectancy,trades)=>{
   assert.equal(metric('Win Rate'),win);
   assert.equal(metric('Expectancy'),expectancy);
   assert.equal(metric('Trades'),trades);
  };
  for(const [sample,expectedWinRate,expectancy,trades] of [[empty,'—','—','0'],[invalid,'—','—','0'],[breakEven,'0%','0','1'],[loss,'0%','-10','1'],[mixed,'50%','0','2'],[win,'100%','10','1']]){
   current=sample;
   doc.getElementById('toolForm').onsubmit({preventDefault(){}});
   await new Promise(resolve=>setImmediate(resolve));
   check(expectedWinRate,expectancy,trades);
  }
  doc.querySelector('#savedItems article button').onclick();
  check('—','—','0');
  assert.match(doc.getElementById('result').textContent,/No trades have valid realized P\/L/);
  [...doc.querySelectorAll('#savedItems article')].find(row=>row.querySelector('strong').textContent==='Mixed sample').querySelector('button').onclick();
  check('50%','0','2');
  assert.equal(h.calls.some(d=>['save','delete'].includes(d.action)),false);
 }finally{h.close();}
});


test('Professional save keeps the current simulation comparison and its submitted assumptions',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>{
  if(d.action==='run'||d.action==='save')return {result:run(d.product,d.input)};
 }});
 const $=id=>h.document.getElementById(id),panel=()=>h.document.querySelector('.simulation-compare');
 try{
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  panel().querySelector('button').click();
  $('tool-riskPct').value='2';
  $('tool-riskPct').dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
  $('workspaceName').value='Alternative risk scenario';
  await $('saveTool').onclick();
  assert.ok(panel(),'saving must not remove the simulation comparison');
  assert.match(panel().textContent,/1% risk\/trade/);
  assert.match(panel().textContent,/2% risk\/trade/);
  assert.equal(panel().querySelectorAll('tbody tr').length,9);
  assert.ok([...panel().querySelectorAll('tbody tr')].some(row=>row.textContent.includes('Reached 10% drawdown')));
  assert.match($('status').textContent,/Workspace saved/);
  assert.equal(h.calls.filter(d=>d.action==='run').length,1);
  assert.equal(h.calls.filter(d=>d.action==='save').length,1);
 }finally{h.close();}
});

test('Professional save does not restore a stale simulation comparison after inputs change',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 let finish;
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>{
  if(d.action==='save')return new Promise(resolve=>{finish=()=>resolve({result:run(d.product,d.input)});});
 }});
 const $=id=>h.document.getElementById(id);
 try{
  $('workspaceName').value='Previous assumptions';
  const pending=$('saveTool').onclick();
  assert.equal(typeof finish,'function');
  $('tool-riskPct').value='3';
  $('tool-riskPct').dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
  finish();await pending;
  assert.equal(h.document.querySelector('.simulation-compare'),null);
  assert.match($('status').textContent,/Workspace saved with the submitted inputs/);
 }finally{h.close();}
});

test('manual paid membership refresh supersedes an older same-account verification',async()=>{
 let phase=false,resolveOld,statusCount=0;
 const h=await load({user:true,tier:'plus',handler:data=>{
  if(!phase||data.action!=='status')return;
  if(++statusCount===1)return new Promise(resolve=>{resolveOld=resolve;});
  return {tier:null,plans:PLANS,hasBillingAccount:true};
 }});
 try{
  phase=true;
  const background=h.changeUser({uid:'other'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof resolveOld,'function');
  await h.document.getElementById('loadSaved').onclick();
  assert.match(h.document.getElementById('membershipTitle').textContent,/Free account/);
  resolveOld({tier:'plus',plans:PLANS,hasBillingAccount:true});
  await background;
  assert.match(h.document.getElementById('membershipTitle').textContent,/Free account/);
  assert.doesNotMatch(h.document.getElementById('accessMessage').textContent,/Included/);
  assert.equal(h.document.getElementById('savedSearchControls').hidden,true);
  assert.match(h.document.getElementById('status').textContent,/refreshed/);
 }finally{h.close();}
});

for(const newTier of [null,'plus'])test('manual paid refresh discards a stale saved list when the new tier is '+newTier,async()=>{
 let phase=false,resolveOld,statusCount=0,listCount=0;
 const h=await load({user:true,tier:'plus',handler:data=>{
  if(!phase)return;
  if(data.action==='status')return {tier:++statusCount===1?'plus':newTier,plans:PLANS};
  if(data.action==='list'){
   if(++listCount===1)return new Promise(resolve=>{resolveOld=resolve;});
   return {items:[{id:'fresh',name:'Current workspace',product:'risk'}],limit:100};
  }
 }});
 try{
  phase=true;
  const background=h.changeUser({uid:'other'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof resolveOld,'function');
  await h.document.getElementById('loadSaved').onclick();
  resolveOld({items:[{id:'stale',name:'Old workspace',product:'risk'}],limit:100});
  await background;
  const saved=h.document.getElementById('savedItems');
  assert.doesNotMatch(saved.textContent,/Old workspace/);
  assert.equal(h.document.getElementById('savedSearchControls').hidden,!newTier);
  if(newTier)assert.match(saved.textContent,/Current workspace/);
  else assert.equal(saved.querySelector('article'),null);
  assert.match(h.document.getElementById('status').textContent,/refreshed/);
 }finally{h.close();}
});

test('paid saved watchlist comparison uses only distinct eligible saved results from the current account',async()=>{
 const watch=(id,name,symbols,extra={})=>({id,name,product:'watchlist',input:{symbols:['DRAFT'],notes:'input notes are private'},result:{symbols,notes:'result notes are private'},...extra});
 const items=[
  watch('one','FX research',[' eurusd ','AAPL','aapl','USDJPY']),
  watch('two','FX research',['EURUSD','MSFT','AAPL']),
  watch('three','Second snapshot',['EURUSD','AAPL','USDJPY']),
  watch('duplicate-id','Duplicate record',['MSFT'],{id:'one'}),
  watch('locked','Locked',['SECRET'],{locked:true}),
  watch('malformed','Malformed',['SEND',123]),
  watch('empty','Empty',[]),
  watch('legacy','Legacy',['DRAFT'],{result:{}}),
  {id:'other',name:'Different tool',product:'review',result:{symbols:['OTHER']}}
 ];
 const h=await load({user:true,tier:'starter',query:'?tool=watchlist',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const panel=h.document.querySelector('.saved-watchlist-compare');
  assert.ok(panel);
  assert.equal(panel.querySelector('summary').textContent,'Compare saved watchlists');
  const [first,second]=panel.querySelectorAll('select');
  assert.deepEqual([...first.options].map(o=>o.value),['','one','two','three']);
  assert.match(first.options[1].textContent,/1 of 2/);
  assert.match(first.options[2].textContent,/2 of 2/);
  assert.equal(h.document.querySelectorAll('#savedItems article').length,items.length);
  const before=h.calls.length;
  const choose=(control,value)=>{control.value=value;control.dispatchEvent(new h.document.defaultView.Event('change'));};
  const groups=()=>[...panel.querySelectorAll('.saved-watchlist-results section')].map(group=>[group.querySelector('h4').textContent,[...group.querySelectorAll('li')].map(li=>li.textContent)]);
  choose(first,'one');choose(second,'two');
  assert.deepEqual(groups(),[['Shared (2)',['AAPL','EURUSD']],['Only in first (1)',['USDJPY']],['Only in second (1)',['MSFT']]]);
  assert.match(panel.querySelector('[role="status"]').textContent,/Shared: 2/);
  choose(first,'two');assert.deepEqual(groups(),[]);
  choose(second,'one');
  assert.deepEqual(groups(),[['Shared (2)',['AAPL','EURUSD']],['Only in first (1)',['MSFT']],['Only in second (1)',['USDJPY']]]);
  choose(first,'three');assert.equal(panel.querySelectorAll('.saved-watchlist-results section p').length,2);
  assert.doesNotMatch(panel.textContent,/DRAFT|private|SECRET|Duplicate record/);
  h.setFirebaseUser({uid:'switched-before-observer'});
  choose(first,'two');
  assert.equal(h.document.querySelector('.saved-watchlist-compare'),null);
  assert.equal(h.calls.length,before);
 }finally{h.close();}
});

test('no comparison panel for guest, unpaid or only one usable saved watchlist',async()=>{
 const items=[{id:'one',name:'A list',product:'watchlist',result:{symbols:['AAPL']}},{id:'two',name:'Missing results',product:'watchlist',input:{symbols:['EURUSD']}}];
 for(const options of [{},{user:true},{user:true,tier:'starter'}]){
  const h=await load({...options,handler:d=>d.action==='list'?{items,limit:25}:undefined});
  try{
   assert.equal(h.document.querySelector('.saved-watchlist-compare'),null);
   assert.equal(h.calls.some(d=>d.action==='list'),options.tier==='starter');
  }finally{h.close();}
 }
});

test('paid saved workspaces sort locally without changing filters, actions, or comparison ordinals',async()=>{
 const watch=(id,name,day)=>({id,name,product:'watchlist',createdAt:day,input:{symbols:['AAPL']},result:{symbols:['AAPL']}});
 const items=[
  watch('newest','Watch 10',Date.UTC(2026,11,3,8)),
  watch('duplicate-a','Watch 2',Date.UTC(2026,11,2,8)),
  {id:'risk',name:'A risk plan',product:'risk',createdAt:Date.UTC(2026,11,1,8),input:{},result:{}},
  watch('duplicate-b','Watch 2',Date.UTC(2026,11,1,8)),
  {id:'locked',name:'Z locked',product:'portfolio',createdAt:1e30,locked:true},
  watch('legacy','Legacy watch','2026-01-01')
 ];
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,$=id=>doc.getElementById(id),sort=$('savedSort'),rows=()=>[...$('savedItems').querySelectorAll('article')];
  const names=(r=rows())=>r.map(row=>row.querySelector('strong').textContent);
  const change=control=>control.dispatchEvent(new doc.defaultView.Event('change'));
  const order=value=>{sort.value=value;change(sort);};
  const opts=()=>[...doc.querySelectorAll('.saved-watchlist-compare select:first-of-type option')].slice(0,5).map(option=>option.textContent);
  assert.equal(sort.value,'newest');
  assert.deepEqual(names(),['Watch 10','Watch 2','A risk plan','Watch 2','Z locked','Legacy watch']);
  assert.equal(rows()[0].querySelector('time').dateTime,'2026-12-03T08:00:00.000Z');
  assert.match(rows()[0].querySelector('time').textContent,/ UTC$/);
  assert.match(rows()[4].querySelector('.saved-workspace-date').textContent,/unavailable/);
  assert.equal(rows()[5].querySelector('time'),null);
  const priorCalls=h.calls.length,labels=opts(),opening=rows()[1].querySelector('button').getAttribute('aria-label');
  order('oldest');assert.deepEqual(names(),['A risk plan','Watch 2','Watch 2','Watch 10','Z locked','Legacy watch']);
  order('name');assert.deepEqual(names(),['A risk plan','Legacy watch','Watch 2','Watch 2','Watch 10','Z locked']);
  assert.deepEqual(opts(),labels);
  assert.equal(rows()[2].querySelector('button').getAttribute('aria-label'),opening);
  $('savedToolFilter').value='watchlist';change($('savedToolFilter'));
  $('savedSearch').value='watch';$('savedSearch').dispatchEvent(new doc.defaultView.Event('input'));
  order('newest');assert.deepEqual(names(rows().filter(row=>!row.hidden)),['Watch 10','Watch 2','Watch 2','Legacy watch']);
  assert.match($('savedSearchCount').textContent,/4 of 6/);
  h.setFirebaseUser({uid:'switching'});order('name');
  assert.equal(names()[0],'Watch 10');assert.equal(h.calls.length,priorCalls);
  await h.changeUser(null);assert.equal(sort.value,'newest');assert.equal($('savedSearchControls').hidden,true);assert.equal(rows().length,0);
 }finally{h.close();}
});

test('keyboard-focused paid workspace Save stays available for retry without duplicate submissions',async()=>{
 let rejectSave;
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>{
  if(data.action==='save'&&!rejectSave)return new Promise((_,reject)=>{rejectSave=reject;});
  if(data.action==='save')return {result:{positionUnits:42}};
 }});
 try{
  const d=h.document, save=d.getElementById('saveTool'), name=d.getElementById('workspaceName');
  const saves=()=>h.calls.filter(x=>x.action==='save');
  name.value='Synthetic keyboard risk'; save.focus();
  const pending=save.onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(save.disabled,false);
  assert.equal(save.getAttribute('aria-disabled'),'true');
  assert.equal(d.getElementById('runTool').disabled,true);
  assert.equal(d.activeElement,save);
  await save.onclick();
  assert.equal(saves().length,1);
  rejectSave(Error('Temporary lost response'));await pending;
  assert.equal(d.activeElement,save);
  assert.equal(save.hasAttribute('aria-disabled'),false);
  assert.match(d.getElementById('status').textContent,/Temporary lost response/);
  const retry=save.onclick();name.focus();await retry;
  assert.equal(d.activeElement,name);
  assert.equal(saves().length,2);
  assert.equal(saves()[0].requestId,saves()[1].requestId);
  assert.match(d.getElementById('status').textContent,/Workspace saved to your account/);
 }finally{h.close();}
});

test('paid Trade Review downloads an account-bound checklist without notes or extra operations',async()=>{
 const {resolveObjectURL}=require('node:buffer'),{run}=require('../backend/consumer-core.cjs');
 const saved=run('review',{plan:true,risk:true,notes:'private saved notes'});
 const items=[
  {id:'good',name:'Private workspace name',product:'review',input:{plan:true,risk:true},result:saved},
  {id:'old',name:'Incomplete legacy record',product:'review',input:{},result:{completed:['plan'],missing:[]}}
 ];
 const h=await load({user:true,tier:'starter',query:'?tool=review',handler:d=>d.action==='list'?{items,limit:25}:d.action==='run'?{result:run('review',d.input)}:undefined});
 const get=()=>[...h.document.querySelectorAll('#result button')].find(e=>e.textContent==='Download checklist (.txt)');
 const wait=()=>new Promise(resolve=>setImmediate(resolve)),downloads=[];
 const capture=e=>{if(e.target.download){e.preventDefault();downloads.push([e.target.download,resolveObjectURL(e.target.href)]);}};
 h.document.body.addEventListener('click',capture);
 try{
  h.document.querySelector('#tool-notes').value='private current note';
  h.document.querySelector('#tool-plan').checked=true;
  h.document.querySelector('#toolForm').onsubmit({preventDefault(){}});
  await wait();
  const button=get();assert.ok(button);
  const before=h.calls.length;
  button.click();
  assert.equal(downloads.length,1);
  assert.equal(downloads[0][0],'fynx-trading-process-checklist.txt');
  assert.equal(await downloads[0][1].text(),[
   'FYNX Pro - Trading Process Review','Current checklist result','Checklist: 1 of 5 complete','',
   'Complete: Entry plan defined','Not checked: Risk budget checked','Not checked: Scheduled events checked',
   'Not checked: Execution followed the plan','Not checked: Outcome and lesson recorded','',
   'Personal notes and workspace name are not included.','Self-assessment of your trading process, not a performance rating.',''
  ].join('\n'));
  h.document.querySelector('#tool-notes').dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
  button.click();assert.equal(get(),undefined);assert.equal(downloads.length,1);
  const open=h.document.querySelectorAll('#savedItems article button[aria-label^="Open "]');
  open[0].click();get().click();
  assert.match(await downloads[1][1].text(),/Saved checklist result\nChecklist: 2 of 5 complete/);
  assert.doesNotMatch(await downloads[1][1].text(),/private saved notes|Private workspace name/);
  open[1].click();assert.equal(get(),undefined);
  open[0].click();h.setFirebaseUser({uid:'new-before-observer'});get().click();
  assert.equal(downloads.length,2);
  assert.equal(h.calls.length,before);
 }finally{h.close();}
 const denied=await load({user:true,query:'?tool=review'});
 try{
  denied.document.querySelector('#toolForm').onsubmit({preventDefault(){}});await wait();
  assert.equal(denied.document.querySelector('#result button'),null);
  assert.equal(denied.calls.some(c=>c.action==='run'||c.action==='list'),false);
 }finally{denied.close();}
});

for(const stage of ['save','refresh','refresh and edit inputs','failed refresh'])test('paid Save acknowledges only the submitted workspace name during '+stage,async()=>{
 let reply,refresh,listCalls=0;
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:data=>{
  if(data.action==='save')return new Promise(resolve=>{reply=resolve;});
  if(data.action==='list'&&listCalls++)return new Promise((resolve,reject)=>{refresh={resolve,reject};});
 }});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  const d=h.document,name=d.getElementById('workspaceName'),$=id=>d.getElementById(id);
  name.value='Submitted name';
  const saving=$('saveTool').onclick();
  await tick();
  assert.equal(h.calls.find(data=>data.action==='save').name,'Submitted name');
  if(stage==='save')name.value='Changed while saving';
  reply({result:{units:5}});await tick();
  assert.equal(typeof refresh?.resolve,'function');
  if(stage!=='save')name.value='Changed while refreshing';
  if(stage==='refresh and edit inputs'){
   $('tool-balance').value='12345';
   $('tool-balance').dispatchEvent(new d.defaultView.Event('input',{bubbles:true}));
  }
  if(stage==='failed refresh')refresh.reject(Error('Synthetic refresh failure'));
  else refresh.resolve({items:[],limit:25});
  await saving;
  assert.match($('status').textContent,/Workspace saved.*submitted name.*current name is not saved/i);
  if(stage==='refresh and edit inputs')assert.match($('status').textContent,/Run the current inputs again/);
  if(stage==='failed refresh')assert.match($('status').textContent,/could not be refreshed/);
  assert.match(name.value,/^Changed while/);
  assert.equal(h.calls.filter(data=>data.action==='save').length,1);
 }finally{h.close();}
});

test('paid scenario comparison shows actual signed differences from 1× and resets for new inputs',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'starter',query:'?tool=scenarios',handler:d=>{
  if(d.action!=='run')return;
  const result=run('scenarios',d.input);
  result.scenarios=result.scenarios.map(r=>r.riskMultiplier===1.5?{...r,lossAtStop:null}:r);
  return {result};
 }});
 const doc=h.document,$=id=>doc.getElementById(id),panel=()=>doc.querySelector('.scenario-delta');
 const submit=async()=>{$('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));};
 const change=(select,value)=>{select.value=value;select.dispatchEvent(new doc.defaultView.Event('change'));};
 const values=()=>[...panel().querySelectorAll('.metric strong')].map(x=>x.textContent);
 try{
  assert.equal(panel(),null);
  await submit();
  const first=panel(),select=first.querySelector('select'),before=h.calls.length;
  assert.equal(select.value,'');assert.deepEqual(values(),[]);
  assert.equal(select.querySelector('option[value="1.5"]').disabled,true);
  assert.match(select.querySelector('option[value="1.5"]').textContent,/unavailable/);
  change(select,'0.5');assert.deepEqual(values(),['-25','-50','-100']);
  change(select,'2');assert.deepEqual(values(),['+50','+100','+200']);
  assert.equal(h.calls.length,before);
  $('tool-riskPct').value='100';$('tool-riskPct').dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
  assert.equal(panel(),null);await submit();
  assert.notEqual(panel(),first);assert.equal(panel().querySelector('select').value,'');assert.deepEqual(values(),[]);
  change(panel().querySelector('select'),'2');assert.deepEqual(values(),['0 (no change)','0 (no change)','0 (no change)']);
  assert.match($('result').textContent,/capped at 100%/);
  h.setFirebaseUser({uid:'other-before-observer'});
  change(panel().querySelector('select'),'0.5');assert.equal(panel(),null);
  assert.equal(h.calls.filter(c=>c.action==='run').length,2);
 }finally{h.close();}
});

test('paid scenario comparison keeps tiny modeled changes nonzero and provides no panel without a finite reference',async()=>{
 const rows=[{riskMultiplier:1,units:0,lossAtStop:0,profitAtTarget:0},{riskMultiplier:2,units:0.000001,lossAtStop:0.000000000003,profitAtTarget:0.0000008}];
 for(const mode of ['valid','duplicate','malformed','unpaid']){
  const scenarios=mode==='duplicate'?[...rows,rows[0]]:mode==='malformed'?[{...rows[0],units:null},rows[1]]:rows;
  const h=await load({user:true,tier:mode==='unpaid'?null:'starter',query:'?tool=scenarios',handler:d=>d.action==='run'?{result:{scenarios}}:undefined});
  try{
   h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));
   const panel=h.document.querySelector('.scenario-delta');
   if(mode!=='valid'){assert.equal(panel,null);continue;}
   const select=panel.querySelector('select');select.value='2';select.dispatchEvent(new h.document.defaultView.Event('change'));
   const values=[...panel.querySelectorAll('.metric strong')].map(x=>x.textContent);
   assert.deepEqual(values,['+0.000001','+3E-12','+8E-7']);
  }finally{h.close();}
 }
});


test('Professional simulation renders each ending outcome frequency as a percentage',async()=>{
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result:{lossFrequency:25.4,profitFrequency:27.6,breakEvenFrequency:47}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const metrics=Object.fromEntries([...h.document.querySelectorAll('#result .metric')].map(card=>[card.querySelector('small').textContent,card.querySelector('strong').textContent]));
  assert.equal(metrics['Loss Frequency'],(25.4).toLocaleString()+'%');
  assert.equal(metrics['Profit Frequency'],(27.6).toLocaleString()+'%');
  assert.equal(metrics['Break Even Frequency'],'47%');
 }finally{h.close();}
});

test('paid Journal export explains an empty unfiltered journal without offering a header-only download',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 let entries=[{date:'2026-11-18',symbol:'EURUSD',pl:3,currency:'USD'}];
 const h=await load({user:true,tier:'starter',query:'?tool=export',handler:data=>data.action==='run'?{result:run('export',data.input,entries)}:undefined});
 try{
  const doc=h.document,result=doc.getElementById('result'),form=doc.getElementById('toolForm');
  const submit=async()=>{form.onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  // The earlier genuine export below must be replaced by the latest empty response.
  await submit();assert.ok(result.querySelector('a[download]'));
  entries=[];await submit();
  assert.match(result.textContent,/No Journal entries are available to export\. Add or sync a trade/);
  assert.equal(result.querySelector('a[download]'),null);
  assert.equal(h.calls.filter(data=>data.action==='run').length,2);
 }finally{h.close();}
});

test('paid Risk Planner rounds down in exact decimal position units without changing the risk result',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>d.action==='run'?{result:run('risk',d.input)}:undefined});
 const doc=h.document,$=id=>doc.getElementById(id),panel=()=>doc.querySelector('.risk-increment-preview');
 const submit=async()=>{$('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
 const input=(element,value)=>{element.value=value;element.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));};
 const values=()=>[...panel().querySelectorAll('.metric strong')].map(x=>x.textContent);
 try{
  assert.equal(panel(),null);await submit();
  const original=panel(),field=original.querySelector('input'),before=h.calls.length;
  const resultValues=()=>[...$('result').querySelectorAll(':scope > .metric-grid strong')].map(x=>x.textContent);
  const originalValues=resultValues();
  for(const [step,expected] of [['0.3',['49.8','99.6','199.2']],['.25',['50','100','200']],['100',['0','0','0']]]){
   input(field,step);assert.deepEqual(values(),expected);assert.deepEqual(resultValues(),originalValues);
  }
  assert.match(original.querySelector('[role="status"]').textContent,/No position fits/);
  for(const bad of ['0','1e3','-1','1,5','0.0000001','NaN','0.1.2']){
   input(field,bad);assert.deepEqual(values(),[]);assert.equal(field.getAttribute('aria-invalid'),'true');
  }
  input(field,'0.000001');assert.deepEqual(values(),['50','100','200']);
  assert.equal(h.calls.length,before);
  input($('tool-riskPct'),'2');assert.equal(panel(),null);await submit();
  assert.equal(panel().querySelector('input').value,'');
  h.setFirebaseUser({uid:'other-before-observer'});input(panel().querySelector('input'),'2');
  assert.equal(panel(),null);assert.equal(h.calls.filter(c=>c.action==='run').length,2);
 }finally{h.close();}
});

test('Risk Planner unit preview does not truncate an exact multiple or guess unavailable sizes',async()=>{
 for(const [mode,result] of [['exact',{units:0.3,lossAtStop:0.6,profitAtTarget:1.2}],['zero',{units:0,lossAtStop:0,profitAtTarget:0}],['unrepresentable',{units:1e15,lossAtStop:2e15,profitAtTarget:3e15}],['malformed',{units:1,lossAtStop:null,profitAtTarget:1}],['unpaid',{units:0.3,lossAtStop:0.6,profitAtTarget:1.2}]]){
  const h=await load({user:true,tier:mode==='unpaid'?null:'starter',query:'?tool=risk',handler:d=>d.action==='run'?{result}:undefined});
  try{
   const doc=h.document;doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
   const panel=doc.querySelector('.risk-increment-preview');
   if(!['exact','zero'].includes(mode)){assert.equal(panel,null);continue;}
   const field=panel.querySelector('input');field.value='0.1';field.dispatchEvent(new doc.defaultView.Event('input'));
   assert.deepEqual([...panel.querySelectorAll('.metric strong')].map(x=>x.textContent),mode==='exact'?['0.3','0.6','1.2']:['0','0','0']);
  }finally{h.close();}
 }
});

test('paid Risk Planner identifies equity percentages and notional multiples in current and saved results',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const saved={id:'small-risk',name:'Small risk',product:'risk',input:{},result:{lossAtStopPctOfEquity:0,profitAtTargetPctOfEquity:0.0000123,entryNotionalToEquity:0.0001,lossAtStop:0,units:0}};
 const h=await load({user:true,tier:'starter',query:'?tool=risk',handler:d=>d.action==='run'?{result:run('risk',d.input)}:d.action==='list'?{items:[saved],limit:25}:undefined});
 try{
  const doc=h.document,metrics=()=>Object.fromEntries([...doc.querySelectorAll('#result > .metric-grid > .metric')].map(card=>[card.querySelector('small').textContent,card.querySelector('strong').textContent]));
  doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  assert.equal(metrics()['Loss At Stop Pct Of Equity'],'1%');
  assert.equal(metrics()['Profit At Target Pct Of Equity'],'2%');
  assert.equal(metrics()['Entry Notional To Equity'],(0.5).toLocaleString()+'×');
  assert.equal(metrics()['Units'],'50');
  assert.equal(metrics()['Loss At Stop'],'100');
  doc.querySelector('#savedItems article button').click();
  assert.equal(metrics()['Loss At Stop Pct Of Equity'],'0%');
  assert.equal(metrics()['Profit At Target Pct Of Equity'],(0.0000123).toLocaleString(undefined,{maximumSignificantDigits:3,notation:'standard'})+'%');
  assert.equal(metrics()['Entry Notional To Equity'],(0.0001).toLocaleString(undefined,{maximumSignificantDigits:3,notation:'standard'})+'×');
  assert.equal(metrics()['Loss At Stop'],'0');
 }finally{h.close();}
});

test('paid result formatter preserves percentage units at small magnitudes and never displays nonfinite numbers',async()=>{
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result:{lossFrequency:0.000000123,profitFrequency:Infinity,breakEvenFrequency:NaN}}:undefined});
 try{
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const metrics=Object.fromEntries([...h.document.querySelectorAll('#result .metric')].map(card=>[card.querySelector('small').textContent,card.querySelector('strong').textContent]));
  assert.equal(metrics['Loss Frequency'],(0.000000123).toLocaleString(undefined,{maximumSignificantDigits:3,notation:'scientific'})+'%');
  assert.equal(metrics['Profit Frequency'],'—');
  assert.equal(metrics['Break Even Frequency'],'—');
 }finally{h.close();}
});

test('Professional P90 drawdown has percentage units in results and comparison',async()=>{
 let result={endingEquityMedian:10000,drawdownP90:12.5,lossFrequency:20,medianMaximumDrawdown:'5%'};
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result}:undefined});
 try{
  const doc=h.document;
  const submit=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  const metrics=()=>Object.fromEntries([...doc.querySelectorAll('#result .metric')].map(card=>[card.querySelector('small').textContent,card.querySelector('strong').textContent]));
  await submit();
  assert.equal(metrics()['Drawdown P90'],(12.5).toLocaleString()+'%');
  assert.equal(metrics()['Median Maximum Drawdown'],'5%');
  doc.querySelector('.simulation-compare button').click();
  result={...result,drawdownP90:10};
  await submit();
  assert.equal(metrics()['Drawdown P90'],'10%');
  const row=[...doc.querySelectorAll('.simulation-compare tbody tr')][1];
  assert.deepEqual([...row.cells].slice(1).map(cell=>cell.textContent),[(12.5).toLocaleString()+'%','10%',(-2.5).toLocaleString()+' pp']);
 }finally{h.close();}
});

test('Plus portfolio stress labels gross leverage as a multiple, including zero',async()=>{
 let result={grossLeverage:1.2,scenarioPL:-300};
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result}:undefined});
 try{
  const doc=h.document;
  const submit=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  const metrics=()=>Object.fromEntries([...doc.querySelectorAll('#result .metric')].map(card=>[card.querySelector('small').textContent,card.querySelector('strong').textContent]));
  await submit();
  assert.equal(metrics()['Gross Leverage'],(1.2).toLocaleString()+'×');
  assert.equal(metrics()['Scenario P/L'],(-300).toLocaleString());
  result={...result,grossLeverage:0};
  await submit();
  assert.equal(metrics()['Gross Leverage'],'0×');
 }finally{h.close();}
});

test('paid saved watchlist symbol search is exact, local, and never falls back to private input or locked results',async()=>{
 const watch=(id,name,symbols,extra={})=>({id,name,product:'watchlist',input:{symbols:['AAPL'],notes:'private fixture input'},result:{symbols,notes:'private fixture result'},...extra});
 const items=[
  watch('match','Watch first',[' aapL ','BRK.B']),
  watch('short','Watch second',['AAP','BRK']),
  watch('other','Watch second',['MSFT']),
  watch('locked','Locked result',['AAPL'],{locked:true}),
  watch('bad','Broken result',[345,'AAPL']),
  watch('old','Older input only',undefined,{result:{}}),
  {id:'nonwatch',name:'Risk workspace',product:'risk',result:{symbols:['AAPL']}}
 ];
 const h=await load({user:true,tier:'starter',query:'?tool=watchlist',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const d=h.document, search=d.getElementById('savedSearch'), tool=d.getElementById('savedToolFilter'),sort=d.getElementById('savedSort');
  assert.match(d.getElementById(search.getAttribute('aria-describedby')).textContent,/symbol:AAPL/);
  const type=value=>{search.value=value;search.dispatchEvent(new d.defaultView.Event('input'));};
  const select=(el,value)=>{el.value=value;el.dispatchEvent(new d.defaultView.Event('change'));};
  const shown=()=>[...d.querySelectorAll('#savedItems article:not([hidden]) strong')].map(el=>el.textContent);
  const before=h.calls.slice();
  type('sYmBoL: aApL ');assert.deepEqual(shown(),['Watch first']);
  type('symbol:BRK.B');assert.deepEqual(shown(),['Watch first']);
  type('symbol:BRK');assert.deepEqual(shown(),['Watch second']);
  type('symbol:AP');assert.deepEqual(shown(),[]);
  type('symbol:');assert.deepEqual(shown(),[]);assert.match(d.getElementById('savedSearchCount').textContent,/Enter a complete symbol/);
  type('watch second');assert.deepEqual(shown(),['Watch second','Watch second']);
  type('symbol:AAPL');select(tool,'risk');assert.deepEqual(shown(),[]);
  select(tool,'watchlist');assert.deepEqual(shown(),['Watch first']);
  select(sort,'name');assert.deepEqual(shown(),['Watch first']);
  select(tool,'');type('risk workspace');assert.deepEqual(shown(),['Risk workspace']);
  type('symbol:AAPL');h.setFirebaseUser({uid:'switch-fixture-before-observer'});type('symbol:AAPL');assert.deepEqual(shown(),[]);
  assert.deepEqual(h.calls,before);
 }finally{h.close();}
});

test('guest and signed-in free accounts do not load a saved symbol index or see its hint',async()=>{
 for(const user of [false,true]){
  const h=await load({user,query:'?tool=watchlist'});
  try{
   const d=h.document;
   assert.equal(d.getElementById('savedSymbolSearchHint').closest('#savedSearchControls').hidden,true);
   assert.equal(h.calls.some(d=>d.action==='list'),false);
   assert.equal(d.querySelector('#savedItems article'),null);
  }finally{h.close();}
 }
});

test('paid Journal withholds explicitly unverified saved money and outlier metrics consistently',async()=>{
 const mixed={id:'mixed',product:'analytics',name:'Mixed currency snapshot',input:{},result:{trades:2,netPL:98765,winRate:50,netWithoutLargestWin:87654,largestWinShareOfGrossWins:'93.7%',curve:[98765],journalCurrency:{unit:null,recorded:['USD','JPY']}}};
 const malformed={...mixed,id:'malformed',name:'Malformed currency snapshot',result:{...mixed.result,journalCurrency:{unit:['USD']}}};
 const legacy={...mixed,id:'legacy',name:'Legacy snapshot',result:{trades:1,netPL:60,winRate:100}};
 let current={trades:1,netPL:123,winRate:100,journalCurrency:{unit:'USD'}};
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:[mixed,malformed,legacy],limit:25};
  if(d.action==='run')return {result:current};
 }});
 try{
  const area=h.document.getElementById('result'),open=[...h.document.querySelectorAll('#savedItems article button')].filter(b=>b.textContent==='Open');
  const compare=async()=>{await area.querySelector('[aria-labelledby="journal-snapshot-title"] button').onclick();return [...area.querySelectorAll('section table tbody tr')].map(tr=>[...tr.cells].map(c=>c.textContent));};
  for(const button of open.slice(0,2)){
   button.onclick();
   assert.doesNotMatch(area.textContent,/98,?765|87,?654|93\.7%/);
   assert.equal(area.querySelector('svg'),null);
   assert.deepEqual((await compare())[1],['Net P/L','—','123 USD','—']);
   assert.deepEqual((await compare())[2],['Win rate','50%','100%','+50 pp']);
  }
  open[2].onclick();
  assert.deepEqual((await compare())[1],['Net P/L','60 (historical currency unverified)','123 USD','—']);
  current={...current,journalCurrency:{unit:['USD']}};
  assert.deepEqual((await compare())[1],['Net P/L','60 (historical currency unverified)','—','—']);
  assert.equal(h.calls.some(d=>['save','delete'].includes(d.action)),false);
 }finally{h.close();}
});
test('paid Journal snapshot omits a monetary change that overflows the numerical range',async()=>{
 const saved={id:'huge',product:'analytics',name:'Large snapshot',input:{},result:{trades:1,netPL:-1e308,winRate:0,journalCurrency:{unit:'USD'}}};
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:[saved],limit:25};
  if(d.action==='run')return {result:{trades:1,netPL:1e308,winRate:100,journalCurrency:{unit:'USD'}}};
 }});
 try{
  const doc=h.document,area=doc.getElementById('result');
  doc.querySelector('#savedItems article button').onclick();
  await area.querySelector('[aria-labelledby="journal-snapshot-title"] button').onclick();
  const rows=[...area.querySelectorAll('section table tbody tr')].map(tr=>[...tr.cells].map(c=>c.textContent));
  assert.equal(rows[1][3],'—');
  assert.equal(rows[2][3],'+100 pp');
 }finally{h.close();}
});

test('paid watchlist comparisons copy only the complete unique symbol set, not saved names or notes',async()=>{
 const watch=(id,symbols)=>({id,name:'Private '+id,product:'watchlist',result:{symbols,notes:'Private research'}});
 const items=[watch('a',[' aapl ','BRK.B','AAPL']),watch('b',['EURUSD','BRK.B']),watch('c',['SPY'])];
 const h=await load({user:true,tier:'starter',query:'?tool=watchlist',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,w=doc.defaultView,writes=[];
  Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:async value=>{writes.push(value);}}});
  const panel=doc.querySelector('.saved-watchlist-compare'),[first,second]=panel.querySelectorAll('select');
  const change=(e,value)=>{e.value=value;e.dispatchEvent(new w.Event('change'));};
  const button=()=>[...panel.querySelectorAll('button')].find(b=>b.textContent==='Copy combined symbols');
  assert.equal(button(),undefined);
  change(first,'a');change(second,'b');
  const prior=h.calls.length;
  const stale=button();assert.ok(stale);
  await stale.onclick();
  assert.deepEqual(writes,['AAPL, BRK.B, EURUSD']);
  assert.match(panel.textContent,/Copied 3 symbols/);
  assert.equal(panel.querySelector('textarea').closest('label').hidden,true);
  change(second,'c');
  await stale.onclick();
  assert.equal(writes.length,1,'a detached pair cannot be copied');
  h.setFirebaseUser({uid:'different-before-auth-observer'});
  await button().onclick();
  assert.equal(writes.length,1,'cannot copy after identity changed');
  assert.equal(h.calls.length,prior,'copy invokes no account or usage callable');
 }finally{h.close();}
});

test('paid watchlist copy offers a complete manual fallback without truncating the combined set',async()=>{
 const watched=(id,count,base)=>({id,name:'Fixture list',product:'watchlist',result:{symbols:Array.from({length:count},(_,i)=>base+i)}});
 const items=[watched('a',30,'A'),watched('b',2,'B'),{id:'c',name:'Legacy',product:'watchlist',result:{symbols:['UNSAFE,SEPARATOR']}}];
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,w=doc.defaultView;
  Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied');}}});
  const panel=doc.querySelector('.saved-watchlist-compare'),[first,second]=panel.querySelectorAll('select');
  const change=(e,value)=>{e.value=value;e.dispatchEvent(new w.Event('change'));};
  change(first,'a');change(second,'b');
  const button=panel.querySelector('button');assert.ok(button,'combined copy is offered');
  assert.match(panel.textContent,/32 unique symbols/);
  assert.match(panel.textContent,/up to 30/);
  await button.onclick();
  const field=panel.querySelector('textarea');
  assert.equal(field.closest('label').hidden,false);
  assert.equal(field.readOnly,true);
  assert.equal(field.value.split(', ').length,32);
  assert.ok(field.value.endsWith('B0, B1'));
  assert.match(panel.textContent,/Copy unavailable/);
  change(second,'c');
  assert.equal(panel.querySelector('button'),null);
  assert.equal(panel.querySelector('textarea'),null);
  assert.match(panel.textContent,/separator/);
  change(second,'a');
  assert.equal(panel.querySelector('textarea'),null);
 }finally{h.close();}
});

test('late clipboard rejection cannot reveal an old watchlist pair after selection changes',async()=>{
 const items=['A','B','C'].map(symbol=>({id:symbol,name:symbol,product:'watchlist',result:{symbols:[symbol]}}));
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,w=doc.defaultView;let reject;
  Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise((_,r)=>{reject=r;})}});
  const panel=doc.querySelector('.saved-watchlist-compare'),[first,second]=panel.querySelectorAll('select');
  const change=(e,value)=>{e.value=value;e.dispatchEvent(new w.Event('change'));};
  change(first,'A');change(second,'B');
  const copy=panel.querySelector('button');assert.ok(copy);
  const pending=copy.onclick();
  change(second,'C');
  reject(Error('denied'));await pending;
  assert.equal(panel.querySelector('textarea').closest('label').hidden,true);
  assert.equal(panel.querySelector('textarea').value,'');
  assert.doesNotMatch(panel.textContent,/Copy unavailable/);
 }finally{h.close();}
});

test('paid Journal compare stays keyboard-focused while pending without duplicating calls or stealing focus',async()=>{
 const saved={id:'snapshot',name:'Saved review',product:'analytics',input:{},result:{trades:1,netPL:100,winRate:100,journalCurrency:{unit:'USD'}}};
 let resolve,reject;
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:data=>{
  if(data.action==='list')return {items:[saved],limit:25};
  if(data.action==='run')return new Promise((ok,no)=>{resolve=ok;reject=no;});
 }});
 try{
  const doc=h.document, status=doc.getElementById('status'), name=doc.getElementById('workspaceName');
  doc.querySelector('#savedItems article button').onclick();
  const compare=doc.querySelector('[aria-labelledby="journal-snapshot-title"] button');
  compare.focus();
  const first=compare.onclick();
  assert.equal(compare.disabled,false);
  assert.equal(compare.getAttribute('aria-disabled'),'true');
  assert.equal(doc.activeElement,compare);
  await compare.onclick();
  assert.equal(h.calls.filter(c=>c.action==='run').length,1);
  resolve({result:{trades:2,netPL:60,winRate:50,journalCurrency:{unit:'USD'}}});
  await first;
  assert.equal(compare.hasAttribute('aria-disabled'),false);
  assert.equal(doc.activeElement,compare);
  assert.match(status.textContent,/comparison ready/i);
  const second=compare.onclick();
  assert.equal(compare.getAttribute('aria-disabled'),'true');
  name.focus();
  reject(Error('Journal temporarily unavailable'));
  await second;
  assert.equal(compare.hasAttribute('aria-disabled'),false);
  assert.equal(doc.activeElement,name);
  assert.match(status.textContent,/Journal temporarily unavailable/);
  compare.focus();
  const third=compare.onclick();
  await h.changeUser({uid:'different-account'});
  resolve({result:{trades:7,netPL:123456,winRate:50}});
  await third;
  assert.equal(compare.isConnected,false);
  assert.doesNotMatch(doc.getElementById('result').textContent,/123456|saved Journal snapshot/i);
  assert.doesNotMatch(status.textContent,/comparison ready/i);
  assert.equal(h.calls.filter(c=>c.action==='run').length,3);
  assert.equal(h.calls.filter(c=>['save','delete'].includes(c.action)).length,0);
 }finally{h.close();}
});

test('paid Journal compares average realized P/L only for finite, nonempty samples with verified units', async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const sample=(n,value,currency)=>run('analytics',{},Array.from({length:n},()=>({pl:value,currency})));
 const snapshot=(id,result)=>({id,name:id,product:'analytics',input:{},result});
 const saved=[snapshot('USD',sample(10,10,'USD')),snapshot('Legacy',{trades:10,netPL:100,expectancy:10}),snapshot('Empty',{trades:0,netPL:0,expectancy:0,journalCurrency:{unit:'USD'}})];
 let current=sample(40,5,'USD');
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:saved,limit:25};
  if(d.action==='run')return {result:current};
 }});
 try{
  const doc=h.document;
  const open=[...doc.querySelectorAll('#savedItems article button')].filter(b=>b.textContent==='Open');
  const compare=async()=>{
   await doc.querySelector('[aria-labelledby="journal-snapshot-title"] button').onclick();
   const row=[...doc.querySelectorAll('#result td')].find(cell=>cell.parentElement.firstElementChild.textContent==='Avg. realized P/L per trade')?.parentElement;
   assert.ok(row);
   assert.equal(row.firstElementChild.scope,'row');
   return [...row.cells].slice(1).map(c=>c.textContent);
  };
  open[0].onclick();
  assert.deepEqual(await compare(),['10 USD','5 USD','-5 USD']);
  current=sample(1,0,'USD');
  assert.deepEqual(await compare(),['10 USD','0 USD','-10 USD']);
  current=sample(1,15,'JPY');
  assert.deepEqual(await compare(),['10 USD','15 JPY','—']);
  current={trades:0,expectancy:0,journalCurrency:{unit:'USD'}};
  assert.deepEqual(await compare(),['10 USD','—','—']);
  current={trades:1,expectancy:Infinity,journalCurrency:{unit:'USD'}};
  assert.deepEqual(await compare(),['10 USD','—','—']);
  current={trades:1,expectancy:5};
  assert.deepEqual(await compare(),['10 USD','—','—']);
  current=sample(1,-5,'USD');
  open[1].onclick();
  assert.deepEqual(await compare(),['—','-5 USD','—']);
  open[2].onclick();
  assert.deepEqual(await compare(),['—','-5 USD','—']);
  assert.equal(h.calls.filter(x=>x.action==='run').length,8);
  assert.equal(h.calls.some(x=>['save','delete'].includes(x.action)),false);
  assert.equal(saved[0].result.expectancy,10);
 }finally{h.close();}
});

test('paid Portfolio Stress can reverse a chosen modeled loss without another calculation request',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 let positions=[{symbol:'LONG',value:6000},{symbol:'SHORT',value:-1000}];
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result:run('portfolio',{balance:10000,shock:-5,positions})}:undefined});
 try{
  const $=id=>h.document.getElementById(id), tick=()=>new Promise(r=>setImmediate(r));
  const calc=async()=>{$('toolForm').onsubmit({preventDefault(){}});await tick();return $('result').querySelector('.portfolio-loss-target');};
  const enter=(panel,value)=>{const input=panel.querySelector('input');input.value=value;input.oninput();return panel.querySelector('[role=status]').textContent;};
  let panel=await calc();assert.ok(panel);assert.equal(panel.open,false);
  assert.match(enter(panel,'250.00'),/fall of 5%.*250\.00/);
  assert.match(enter(panel,'5000'),/fall of 100%/);
  assert.match(enter(panel,'5000.01'),/outside the supported/);
  assert.match(enter(panel,'-5'),/positive loss amount/);
  assert.equal(panel.querySelector('input').getAttribute('aria-invalid'),'true');
  assert.equal(enter(panel,''),'');
  assert.equal(panel.querySelector('input').getAttribute('aria-invalid'),null);
  assert.equal(h.calls.filter(d=>d.action==='run').length,1);
  positions=[{symbol:'SHORT',value:-6250}];panel=await calc();
  assert.match(enter(panel,'125'),/rise of 2%.*125\.00/);
  assert.match(enter(panel,'.01'),/less than 0.001%/);
  positions=[{symbol:'ONE',value:100},{symbol:'TWO',value:-100}];panel=await calc();
  assert.match(enter(panel,'0.01'),/zero net exposure/);
  $('tool-shock').value='1';$('tool-shock').dispatchEvent(new h.document.defaultView.Event('input'));
  assert.equal($('result').querySelector('.portfolio-loss-target'),null);
  assert.equal(h.calls.filter(d=>d.action==='run').length,3);
  assert.equal(h.calls.some(d=>d.action==='save'),false);
 }finally{h.close();}
});

test('paid saved Portfolio copies keep a loss preview local and do not expose it to locked accounts',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:10000,shock:10,positions:[{symbol:'SHORT',value:-2000}]};
 const item={id:'loss-preview',product:'portfolio',name:'Saved short',input,result:run('portfolio',input)};
 for(const tier of ['plus','starter']){
  const h=await load({user:true,tier,handler:d=>d.action==='list'?{items:[item],limit:25}:undefined});
  try{
   const button=h.document.querySelector('#savedItems article button');button.click();
   const panel=h.document.querySelector('.portfolio-loss-target');
   if(tier==='starter'){assert.equal(panel,null);continue;}
   assert.match(panel.textContent,/Based on this saved result/);
   const field=panel.querySelector('input');field.value='200';field.oninput();
   assert.match(panel.textContent,/rise of 10%.*200\.00/);
   await h.changeUser(null);assert.equal(panel.isConnected,false);
   field.value='500';field.oninput();assert.equal(panel.querySelector('[role=status]').textContent,'');
   assert.equal(h.calls.some(d=>d.action==='run'||d.action==='save'),false);
  }finally{h.close();}
 }
});

const usd={unit:'USD'},jpy={unit:'JPY'};
const sample={trades:4,winningTrades:2,losingTrades:2,breakEvenTrades:0,netPL:80,winRate:50,profitFactor:2,payoffRatio:2,journalCurrency:usd};
const compareResult={
 both:{...sample,profitFactor:3,payoffRatio:1.5},
 noLoss:{...sample,winningTrades:4,losingTrades:0,profitFactor:null,payoffRatio:null},
 lossesOnly:{...sample,winningTrades:0,losingTrades:4,profitFactor:0,payoffRatio:null},
 otherCurrency:{...sample,profitFactor:3,payoffRatio:1.5,journalCurrency:jpy}
};
const ratioRows=document=>[...document.querySelectorAll('#journal-snapshot-title ~ div tbody tr')].filter(tr=>/^(Profit factor|Payoff ratio)$/.test(tr.cells[0].textContent))
 .map(row=>[...row.cells].map(cell=>cell.textContent));
async function open(t,{tier='starter',saved=sample,current=compareResult.both}={}){
 const h=await load({user:true,tier,handler:data=>data.action==='list'?{items:[{name:'Synthetic Journal',product:'analytics',input:{},result:saved}],limit:25}:data.action==='run'?{result:current}:undefined});
 t.after(h.close);
 const open=h.document.querySelector('#savedItems article button');
 open?.click();
 const compare=[...h.document.querySelectorAll('button')].find(b=>b.textContent==='Compare with current Journal');
 return {...h,open,compare};
}
test('saved vs current Journal compares both ratios and does not save or recalculate twice',async t=>{
 const h=await open(t);
 await h.compare.onclick();
 assert.deepEqual(ratioRows(h.document),[['Profit factor','2×','3×','+1×'],['Payoff ratio','2×','1.5×','-0.5×']]);
 assert.deepEqual(h.calls.map(x=>x.action),['status','list','run']);
 await h.changeUser(null);
 assert.equal(ratioRows(h.document).length,0);
});
test('one-sided and older Journal results never infer a missing ratio',async t=>{
 for(const [current,expected] of [[compareResult.noLoss,['—','—']],[compareResult.lossesOnly,['0×','—']]]){
  const h=await open(t,{saved:{...sample,profitFactor:undefined,payoffRatio:undefined},current});
  await h.compare.onclick();
  assert.deepEqual(ratioRows(h.document),[['Profit factor','—',expected[0],'—'],['Payoff ratio','—',expected[1],'—']]);
 }
});
test('ratio deltas require one matching recorded currency; mixed results show no values',async t=>{
 for(const [saved,before] of [[sample,'2×'],[{...sample,journalCurrency:{unit:null}},'—']]){
  const h=await open(t,{saved,current:compareResult.otherCurrency});
  await h.compare.onclick();
  assert.deepEqual(ratioRows(h.document),[['Profit factor',before,'3×','—'],['Payoff ratio',before,'1.5×','—']]);
 }
});
test('no active plan cannot open a Journal snapshot or run a comparison',async t=>{
 const h=await open(t,{tier:null});
 assert.equal(h.compare,undefined);
 assert.equal(ratioRows(h.document).length,0);
 assert.deepEqual(h.calls.map(x=>x.action),['status']);
});

test('paid watchlist comparison copies only the selected symbol group, without private metadata or calls',async()=>{
 const record=(id,symbols)=>({id,name:'Private '+id,product:'watchlist',result:{symbols,notes:'private notes'}});
 const items=[record('first',['USDJPY','SPY',' spy ','AAPL']),record('second',['SPY','MSFT','EURUSD']),record('same',['AAPL','SPY','USDJPY'])];
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,w=doc.defaultView,writes=[];
  Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:async value=>{writes.push(value);}}});
  const panel=doc.querySelector('.saved-watchlist-compare'),[first,second]=panel.querySelectorAll('select');
  const change=(e,value)=>{e.value=value;e.dispatchEvent(new w.Event('change'));};
  change(first,'first');change(second,'second');
  const group=panel.querySelectorAll('select')[2],copy=panel.querySelector('button'),before=h.calls.length;
  assert.ok(group);
  for(const [i,label] of [[3,'symbols only in second watchlist'],[2,'symbols only in first watchlist'],[1,'shared symbols'],[0,'combined symbols']]){
   change(group,String(i));assert.equal(copy.textContent,'Copy '+label);await copy.onclick();
  }
  assert.deepEqual(writes,['EURUSD, MSFT','AAPL, USDJPY','SPY','AAPL, EURUSD, MSFT, SPY, USDJPY']);
  change(second,'same');
  const equal=panel.querySelectorAll('select')[2];
  assert.equal(equal.options[2].disabled,true);assert.equal(equal.options[3].disabled,true);
  assert.equal(h.calls.length,before);
 }finally{h.close();}
});

test('switching the copy group clears its fallback and suppresses late clipboard rejection',async()=>{
 const items=[{id:'a',name:'First',product:'watchlist',result:{symbols:['AAPL','SPY']}},{id:'b',name:'Second',product:'watchlist',result:{symbols:['SPY','MSFT']}}];
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,w=doc.defaultView;let reject;
  Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise((_,r)=>{reject=r;})}});
  const panel=doc.querySelector('.saved-watchlist-compare'),[first,second]=panel.querySelectorAll('select');
  const change=(e,value)=>{e.value=value;e.dispatchEvent(new w.Event('change'));};
  change(first,'a');change(second,'b');
  const group=panel.querySelectorAll('select')[2],copy=panel.querySelector('button'),field=panel.querySelector('textarea');
  change(group,'3');const old=copy.onclick();change(group,'1');reject(Error('denied'));await old;
  assert.equal(field.closest('label').hidden,true);
  const current=copy.onclick();reject(Error('denied'));await current;
  assert.equal(field.closest('label').hidden,false);assert.equal(field.value,'SPY');
  change(group,'2');assert.equal(field.value,'');assert.equal(field.closest('label').hidden,true);
 }finally{h.close();}
});


test('Professional simulation compares lower and upper ending balances without inventing missing percentiles',async()=>{
 let result={endingEquityMedian:10000,drawdownP90:15,lossFrequency:40,endingEquityP10:0,endingEquityP90:Infinity};
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result}:undefined});
 try{
  const doc=h.document;
  const submit=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  await submit();doc.querySelector('.simulation-compare button').click();
  result={...result,endingEquityP10:3500,endingEquityP90:24000};
  const inputsBefore=h.calls.length;
  await submit();
  const rows=[...doc.querySelectorAll('.simulation-compare tbody tr')].map(row=>[...row.cells].map(cell=>cell.textContent));
  assert.deepEqual(rows.filter(([label])=>/^(Lower|Upper) ending equity/.test(label)),[
   ['Lower ending equity (P10, account currency)','0','3,500','+3,500'],
   ['Upper ending equity (P90, account currency)','—','24,000','—']
  ]);
  assert.match(doc.querySelector('.simulation-compare').textContent,/middle 80% of simulated ending balances/);
  assert.deepEqual(h.calls.slice(inputsBefore).map(call=>call.action),['run']);
 }finally{h.close();}
});

const reviewKeys=['plan','risk','event','execution','review'];
const savedReview=(id,time,missing=[],extra={})=>({
 id,name:'Sensitive '+id,product:'review',createdAt:time,input:{notes:'Private review '+id},
 result:{completed:reviewKeys.filter(k=>!missing.includes(k)),missing,notes:'Private result '+id},...extra
});

test('paid saved-review patterns count only newest five usable unique reviews and retain ties',async()=>{
 const items=[
  savedReview('older',1,['review']),
  savedReview('a',12,['event','risk']),
  savedReview('b',11,['event','risk']),
  savedReview('c',10,['execution']),
  savedReview('d',9),savedReview('e',8),
  savedReview('a',7,['review']),
  savedReview('bad',19,[],{result:{completed:['plan','plan','risk'],missing:['event','execution']}}),
  savedReview('undated',null,['review']),
  savedReview('locked',20,['review'],{locked:true}),
  savedReview('other',21,['review'],{product:'watchlist'}),
  savedReview('no-id',22,['review'],{id:''})
 ];
 const h=await load({user:true,tier:'starter',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const doc=h.document,panel=doc.querySelector('[data-saved-review-summary]');
  assert.ok(panel);assert.equal(panel.open,false);
  assert.match(panel.textContent,/newest 5 complete saved checklists/i);
  const counts=[...panel.querySelectorAll('li')].map(li=>li.textContent);
  assert.deepEqual(counts,[
   'Entry plan defined: unchecked in 0 of 5','Risk budget checked: unchecked in 2 of 5',
   'Scheduled events checked: unchecked in 2 of 5','Execution followed the plan: unchecked in 1 of 5',
   'Outcome and lesson recorded: unchecked in 0 of 5'
  ]);
  assert.match(panel.textContent,/Most often unchecked: Risk budget checked; Scheduled events checked\./);
  assert.match(panel.textContent,/self-assessment.*not a performance rating/i);
  assert.doesNotMatch(panel.textContent,/Sensitive|Private review|Private result/);
  panel.open=true;
  assert.deepEqual(h.calls.map(c=>c.action),['status','list']);
  await h.changeUser(null);
  assert.equal(doc.querySelector('[data-saved-review-summary]'),null);
 }finally{h.close();}
});

test('paid review summary needs two complete entries and disappears on access loss before list recovery',async()=>{
 const items=[savedReview('a',12),savedReview('b',11)];
 for(const [tier,count,expected] of [[null,2,false],['starter',1,false],['starter',2,true]]){
  const h=await load({user:true,statusTier:n=>n===1?tier:null,
   handler:d=>d.action==='list'?{items:items.slice(0,count),limit:25}:undefined});
  try{
   const doc=h.document,panel=()=>doc.querySelector('[data-saved-review-summary]');
   assert.equal(!!panel(),expected);
   if(expected)assert.match(panel().textContent,/No steps were unchecked/i);
   await doc.getElementById('loadSaved').onclick();
   assert.equal(panel(),null);
   assert.equal(h.calls.filter(c=>c.action==='list').length,tier?1:0);
  }finally{h.close();}
 }
});

test('same-account review refresh preserves the current disclosure state and its focus only',async()=>{
 const initial=[savedReview('a',12),savedReview('b',11)];
 const updated=[initial[0],savedReview('c',13,['risk'])];
 let release,listCalls=0;
 const h=await load({user:true,tier:'starter',handler:d=>{
  if(d.action!=='list')return;
  if(++listCalls===1)return {items:initial,limit:25};
  return new Promise(resolve=>{release=resolve;});
 }});
 try{
  const doc=h.document, panel=()=>doc.querySelector('[data-saved-review-summary]');
  const refresh=async (items,change)=>{
   release=null;
   const pending=doc.getElementById('loadSaved').onclick();
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(typeof release,'function');
   change();
   release({items,limit:25});
   await pending;
  };
  panel().open=true;
  await refresh(updated,()=>panel().querySelector('summary').focus());
  assert.equal(panel().open,true);
  assert.equal(doc.activeElement,panel().querySelector('summary'));
  assert.match(panel().textContent,/Risk budget checked: unchecked in 1 of 2/);
  const search=doc.getElementById('savedSearch');
  await refresh(updated,()=>{panel().open=false;search.focus();});
  assert.equal(panel().open,false,'honor closing the disclosure while the refresh is pending');
  assert.equal(doc.activeElement,search,'do not pull focus away from search');
  await refresh(updated.slice(0,1),()=>{panel().open=true;panel().querySelector('summary').focus();});
  assert.equal(panel(),null,'do not leave the previous summary visible');
  await refresh(updated,()=>{});
  assert.equal(panel().open,false,'a newly available summary starts closed');
  assert.deepEqual(h.calls.map(c=>c.action),Array(5).fill(['status','list']).flat());
 }finally{h.close();}
});

test('Professional compares unrecovered first 10% drawdowns over all paths at the same horizon',async()=>{
 const metric={endingEquityMedian:10000,drawdownP90:15,lossFrequency:40};
 let result={...metric,firstTenPercentDrawdownCounts:{total:500,crossed:495,recovered:449}};
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result}:undefined});
 try{
  const doc=h.document, form=doc.getElementById('toolForm'), trades=doc.getElementById('tool-trades');
  const submit=async()=>{form.onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));};
  const cells=()=>[...doc.querySelectorAll('.simulation-compare tbody tr')].find(row=>row.cells[0].textContent.includes('had not recovered'))?.cells;
  const read=()=>cells()?[...cells()].map(cell=>cell.textContent).slice(1):null;
  await submit();doc.querySelector('.simulation-compare button').click();
  result={...metric,firstTenPercentDrawdownCounts:{total:500,crossed:482,recovered:466}};
  const before=h.calls.length;
  await submit();
  assert.deepEqual(read(),['9.2% (46 of 500)','3.2% (16 of 500)','-6 pp']);
  assert.match(doc.querySelector('.simulation-compare').textContent,/all simulated paths.*peak.*first.*even if/i);
  assert.deepEqual(h.calls.slice(before).map(c=>c.action),['run']);
  trades.value='160';trades.dispatchEvent(new doc.defaultView.Event('input'));
  result={...metric,firstTenPercentDrawdownCounts:{total:500,crossed:500,recovered:491}};
  await submit();
  assert.deepEqual(read(),['9.2% (46 of 500)','1.8% (9 of 500)','—']);
  assert.match(doc.querySelector('.simulation-compare').textContent,/unrecovered.*same number of trades/i);
  result={...metric,firstTenPercentDrawdownCounts:{total:500,crossed:0,recovered:0}};
  await submit();
  assert.deepEqual(read(),['9.2% (46 of 500)','0% (0 of 500)','—']);
  for(const count of [undefined,{total:500,crossed:2,recovered:3},{total:0,crossed:0,recovered:0},{total:500,crossed:1.5,recovered:1}]){
   result={...metric,firstTenPercentDrawdownCounts:count};
   await submit();
   assert.deepEqual(read(),['9.2% (46 of 500)','—','—']);
  }
  await h.changeUser(null);
  assert.equal(doc.querySelector('.simulation-compare'),null);
 }finally{h.close();}
});

test('same-account saved watchlist refresh preserves eligible choices and current focus without keeping old results',async()=>{
 const watch=(id,symbol)=>({id,name:'Synthetic '+id,product:'watchlist',result:{symbols:[symbol]}});
 let items=[watch('a','AAA'),watch('b','BBB'),watch('c','CCC')], pendingList, delay=false;
 const h=await load({user:true,tier:'starter',query:'?tool=watchlist',handler:d=>{
  if(d.action!=='list')return;
  return delay?new Promise(resolve=>{pendingList=resolve;}):{items,limit:25};
 }});
 try{
  const doc=h.document,panel=()=>doc.querySelector('.saved-watchlist-compare'),fields=()=>panel().querySelectorAll(':scope > label > select');
  const choose=(field,id)=>{field.value=id;field.dispatchEvent(new doc.defaultView.Event('change'));};
  const refresh=async (next, whilePending)=>{
   delay=true;pendingList=null;
   const request=doc.getElementById('loadSaved').onclick();
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(typeof pendingList,'function');
   whilePending?.();
   items=next;pendingList({items,limit:25});
   await request;delay=false;
  };
  panel().open=true;
  choose(fields()[0],'a');choose(fields()[1],'b');
  await refresh([watch('b','REPLACED'),watch('a','AAA'),watch('c','NEW')],()=>{
   choose(fields()[1],'c');
   fields()[1].focus();
  });
  assert.equal(panel().open,true);
  assert.deepEqual([...fields()].map(e=>e.value),['a','c']);
  assert.equal(doc.activeElement,fields()[1]);
  assert.match(panel().querySelector('.saved-watchlist-results').textContent,/AAA.*NEW/);
  assert.doesNotMatch(panel().querySelector('.saved-watchlist-results').textContent,/BBB|CCC|REPLACED/);
  const search=doc.getElementById('savedSearch');
  await refresh([items[0],items[1],{...items[2],locked:true}],()=>{
   panel().open=false;search.focus();
  });
  assert.equal(panel().open,false);
  assert.equal(doc.activeElement,search);
  assert.deepEqual([...fields()].map(e=>e.value),['a','']);
  assert.equal(panel().querySelectorAll('.saved-watchlist-results li').length,0);
  await h.changeUser({uid:'another-synthetic-account'});
  assert.equal(panel().open,false);
  assert.deepEqual([...fields()].map(e=>e.value),['','']);
  assert.deepEqual(h.calls.map(d=>d.action),Array(4).fill(['status','list']).flat());
 }finally{h.close();}
});

test('paid watchlist refresh retains the chosen copy scope for the same ordered pair',async()=>{
 const watch=(id,...symbols)=>({id,name:'Synthetic '+id,product:'watchlist',result:{symbols}});
 const a=watch('a','AAA','ONE','TWO'),b=watch('b','BBB','ONE'),c=watch('c','CCC','TWO');
 let items=[a,b,c],resolveList,delay=false;
 const h=await load({user:true,tier:'starter',query:'?tool=watchlist',handler:d=>{
  if(d.action==='list')return delay?new Promise(resolve=>{resolveList=resolve;}):{items,limit:25};
 }});
 try{
  const doc=h.document,w=doc.defaultView,writes=[];
  let rejectCopy;
  Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:text=>{writes.push(text);return new Promise((_,reject)=>{rejectCopy=reject;});}}});
  const panel=()=>doc.querySelector('[data-saved-watchlist-compare]');
  const selects=()=>panel().querySelectorAll('select'),scope=()=>selects()[2],copy=()=>panel().querySelector('button');
  const change=(el,value)=>{el.value=value;el.dispatchEvent(new w.Event('change'));};
  const refresh=async(next,moveFocus)=>{
   delay=true;resolveList=null;
   const request=doc.getElementById('loadSaved').onclick();
   await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof resolveList,'function');
   moveFocus?.();items=next;resolveList({items,limit:25});await request;delay=false;
  };
  panel().open=true;change(selects()[0],'a');change(selects()[1],'b');change(scope(),'1');
  scope().focus();
  const pendingCopy=copy().onclick();assert.deepEqual(writes,['ONE']);
  await refresh([watch('b','NEW','TWO'),a,c]);
  assert.equal(scope().value,'1');assert.equal(doc.activeElement,scope());assert.equal(copy().disabled,false);
  assert.match(copy().textContent,/Copy shared symbols/);
  rejectCopy(Error('Clipboard unavailable'));await pendingCopy;
  assert.equal(panel().querySelector('textarea').closest('label').hidden,true);
  assert.equal(panel().querySelector('textarea').closest('label').style.display,'none');
  assert.equal(panel().querySelector('textarea').value,'');
  assert.deepEqual(writes,['ONE']);
  await refresh([a,watch('b','NEW'),c],()=>scope().focus());
  assert.equal(scope().value,'1');assert.equal(doc.activeElement,scope());assert.equal(copy().disabled,true);
  assert.match(panel().textContent,/No symbols in this group/);
  await copy().onclick();assert.deepEqual(writes,['ONE']);
  const search=doc.getElementById('savedSearch');
  await refresh([a,watch('b','OTHER'),c],()=>search.focus());
  assert.equal(doc.activeElement,search);assert.equal(scope().value,'1');
  change(selects()[1],'c');assert.equal(scope().value,'0');assert.equal(copy().disabled,false);
  change(scope(),'1');await refresh([a,b,c],()=>{change(selects()[1],'b');selects()[1].focus();});
  assert.equal(doc.activeElement,selects()[1]);
  assert.equal(scope().value,'0');
  await h.changeUser({uid:'another-synthetic-account'});
  assert.deepEqual([...selects()].map(e=>e.value),['','']);
  assert.deepEqual(h.calls.map(d=>d.action),Array(6).fill(['status','list']).flat());
 }finally{h.close();}
});

test('paid scenario cost preview is local, distinguishes zero and blank, and allows a negative net target',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'starter',query:'?tool=scenarios',handler:d=>
  d.action==='run'?{result:run('scenarios',d.input)}:undefined});
 const doc=h.document,$=id=>doc.getElementById(id);
 try{
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const panel=doc.querySelector('.scenario-cost-preview'),input=panel.querySelector('input');
  const row=()=>[...panel.querySelectorAll('tbody tr:nth-child(2) td')].map(e=>e.textContent);
  const cost=value=>{input.value=value;input.dispatchEvent(new doc.defaultView.Event('input'));};
  const requests=h.calls.length;
  assert.deepEqual(row(),[]);
  cost('0');assert.deepEqual(row(),['0','100','200']);
  cost('.000001');assert.deepEqual(row(),['0.00005','100.00005','199.99995']);
  cost('5');assert.deepEqual(row(),['250','350','-50']);
  for(const invalid of ['-1','1,05','1e2','0.0000001']){
   cost(invalid);assert.deepEqual(row(),[]);assert.equal(input.getAttribute('aria-invalid'),'true');
  }
  cost('');assert.deepEqual(row(),[]);assert.equal(input.getAttribute('aria-invalid'),null);
  assert.equal(h.calls.length,requests);
  $('tool-riskPct').value='2';$('tool-riskPct').dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
  assert.equal(doc.querySelector('.scenario-cost-preview'),null);
 }finally{h.close();}
});


test('paid scenario cost preview uses the browser decimal separator without interpreting groups',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'starter',locale:'es-ES',query:'?tool=scenarios',handler:d=>
  d.action==='run'?{result:run('scenarios',d.input)}:undefined});
 const doc=h.document;
 try{
  doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const panel=doc.querySelector('.scenario-cost-preview'),input=panel.querySelector('input');
  const set=value=>{input.value=value;input.dispatchEvent(new doc.defaultView.Event('input'));};
  const row=()=>[...panel.querySelectorAll('tbody tr:nth-child(2) td')].map(e=>e.textContent);
  const initialCalls=h.calls.length;
  assert.match(panel.textContent,/0,05/);
  set('0,05');assert.deepEqual(row(),['2.5','102.5','197.5']);
  set(',1');assert.deepEqual(row(),['5','105','195']);
  for(const invalid of ['1.000','1.000,50','1,000,000','1 000','0,0000001','1e-2']){
   set(invalid);assert.equal(input.getAttribute('aria-invalid'),'true');assert.deepEqual(row(),[]);
  }
  set('0');assert.equal(input.getAttribute('aria-invalid'),null);assert.deepEqual(row(),['0','100','200']);
  assert.equal(h.calls.length,initialCalls);
 }finally{h.close();}
});

test('saved-workspace date filter combines with search and tool, and resets at account change',async()=>{
 const now=Date.UTC(2026,11,8,20),day=86400000;
 const watch=(id,name,createdAt,symbols=['AAPL'])=>({id,name,product:'watchlist',createdAt,input:{symbols},result:{symbols}});
 const items=[
   watch('recent','Core recent',now-day),
   watch('boundary','Core seven days',now-7*day),
   watch('past','Core older',now-7*day-1),
   watch('future','Core future',now+day),
   watch('legacy','Core undated','2026-12-07'),
   watch('other','Different symbol',now-2*day,['MSFT']),
   {id:'risk',name:'Core risk',product:'risk',createdAt:now-2*day,input:{},result:{}}
 ];
 const h=await load({user:true,tier:'starter',now,handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const d=h.document,$=id=>d.getElementById(id),age=$('savedAgeFilter');
  const set=(id,value,event='change')=>{$(id).value=value;$(id).dispatchEvent(new d.defaultView.Event(event));};
  const visible=()=>[...$('savedItems').querySelectorAll('article:not([hidden]) strong')].map(e=>e.textContent);
  assert.equal(visible().length,7);
  const before=h.calls.length;
  age.focus();set('savedAgeFilter','7');
  assert.equal(d.activeElement,age);assert.deepEqual(visible(),['Core recent','Core seven days','Different symbol','Core risk']);
  set('savedToolFilter','watchlist');set('savedSearch','symbol:AAPL','input');
  assert.deepEqual(visible(),['Core recent','Core seven days']);
  set('savedAgeFilter','30');assert.deepEqual(visible(),['Core recent','Core seven days','Core older']);
  set('savedAgeFilter','undated');assert.deepEqual(visible(),['Core undated']);
  assert.match($('savedSearchCount').textContent,/1 of 7/);
  set('savedAgeFilter','');assert.deepEqual(visible(),['Core recent','Core seven days','Core older','Core future','Core undated']);
  assert.equal(h.calls.length,before);
  set('savedAgeFilter','7');await h.changeUser(null);
  assert.equal(age.value,'');assert.ok($('savedSearchControls').hidden);assert.deepEqual(visible(),[]);
 }finally{h.close();}
});


test('saved Simulation uses stored results, keeps a true zero and shows missing legacy metrics as unavailable',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:3000,riskPct:1,winRate:'0',rewardRisk:2,trades:100};
 const item={id:'old-sim-zero',name:'Older scenario',product:'simulation',input,result:{endingEquityMedian:1777,drawdownP90:0,lossFrequency:0}};
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='list'?{items:[item],limit:25}:d.action==='run'?{result:run(d.product,d.input)}:undefined});
 try{
  const panel=()=>h.document.querySelector('.simulation-compare');
  h.document.querySelector('#savedItems article button').click();
  assert.equal(panel()?.querySelector('button').textContent,'Pin saved result as baseline');
  panel().querySelector('button').click();
  assert.match(panel().textContent,/Saved baseline: Older scenario/);
  const field=h.document.getElementById('tool-riskPct');field.value='2';field.dispatchEvent(new h.document.defaultView.Event('input',{bubbles:true}));
  h.document.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));
  assert.match(panel().textContent,/Baseline.*0% win rate/);
  const rows=[...panel().querySelectorAll('tbody tr')].map(tr=>[...tr.children].map(td=>td.textContent));
  assert.equal(rows[0][1],'1,777','the saved result is used instead of recomputing');
  assert.equal(rows[1][1],'0%');assert.equal(rows[2][1],'0%');
  assert.equal(rows.find(row=>row[0].includes('(P10,'))[1],'—');
  assert.equal(rows.find(row=>row[0].includes('(P10,'))[3],'—');
  assert.deepEqual(h.calls.map(d=>d.action),['status','list','run']);
 }finally{h.close();}
});

test('incomplete saved simulations stay readable but cannot become a baseline',async()=>{
 const input={balance:3000,riskPct:1,winRate:0,rewardRisk:2,trades:100};
 const result={endingEquityMedian:1777,drawdownP90:0,lossFrequency:0};
 const items=[
  ['blank', {...input,winRate:' '},result],
  ['null', {...input,winRate:null},result],
  ['underflow', {...input,winRate:'1e-999'},result],
  ['not finite',input,{...result,drawdownP90:Infinity}],
  ['out of range',{...input,trades:501},result],
  ['invalid metric',input,{...result,lossFrequency:-1}],
 ].map(([name,input,result],i)=>({id:'incomplete-'+i,name,product:'simulation',input,result}));
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const open=[...h.document.querySelectorAll('#savedItems article button')].filter(button=>button.textContent==='Open');
  assert.equal(open.length,items.length);
  for(const button of open){
   button.click();
   assert.match(h.document.getElementById('result').textContent,/1,777/);
   assert.match(h.document.getElementById('result').textContent,/does not have enough comparable data to pin/);
   assert.equal(h.document.querySelector('.simulation-compare button'),null);
  }
  assert.deepEqual(h.calls.map(d=>d.action),['status','list']);
 }finally{h.close();}
});

test('editing a pinned Pro simulation keeps its name and Clear available without stale metrics or a request',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:10000,riskPct:1,winRate:45,rewardRisk:2,trades:100};
 const item={id:'named',name:'DecemberScenario'.repeat(6),product:'simulation',input,result:run('simulation',input)};
 const h=await load({user:true,query:'?tool=simulation',tier:'pro',handler:d=>{
  if(d.action==='list')return {items:[item],limit:25};
  if(d.action==='run')return {result:run(d.product,d.input)};
 }});
 const doc=h.document,root=doc.getElementById('result'),risk=doc.getElementById('tool-riskPct');
 try {
  doc.querySelector('#savedItems article button').click();
  doc.querySelector('.simulation-compare button').click();
  const calls=h.calls.length;
  const edit=(value)=>{const inputField=doc.getElementById('tool-riskPct');inputField.focus();inputField.value=value;inputField.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));};
  edit('2');
  assert.equal(doc.activeElement.id,risk.id);
  assert.match(root.textContent,/Inputs changed/);
  const pending=root.querySelector('.simulation-baseline-pending');
  assert.ok(pending?.textContent.includes(item.name));
  assert.equal(root.querySelector('.metric-grid,table'),null);
  edit('3');
  assert.equal(root.querySelector('.simulation-baseline-pending'),pending);
  const clear=pending.querySelector('button');
  assert.equal(clear.textContent,'Clear baseline');
  clear.click();
  assert.equal(root.querySelector('.simulation-baseline-pending'),null);
  assert.equal(doc.activeElement,doc.getElementById('runTool'));
  assert.equal(h.calls.length,calls);
  doc.getElementById('toolForm').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(root.querySelector('.simulation-compare table'),null);
  assert.equal(h.calls.filter(d=>d.action==='run').length,1);
 }finally{h.close();}
});

test('the editing-state baseline label disappears if current Pro access is lost',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:10000,riskPct:1,winRate:45,rewardRisk:2,trades:100};
 const item={id:'named',name:'Saved simulation',product:'simulation',input,result:run('simulation',input)};
 let tier='pro';
 const h=await load({user:true,query:'?tool=simulation',statusTier:()=>tier,handler:d=>{
  if(d.action==='list')return {items:[item],limit:25};
 }});
 const doc=h.document;
 try {
  doc.querySelector('#savedItems article button').click();
  doc.querySelector('.simulation-compare button').click();
  const field=doc.getElementById('tool-riskPct');
  field.value='2';field.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
  assert.ok(doc.querySelector('.simulation-baseline-pending'));
  tier='plus';await doc.getElementById('loadSaved').onclick();
  assert.equal(doc.querySelector('.simulation-baseline-pending'),null);
  assert.doesNotMatch(doc.getElementById('result').textContent,/Saved simulation/);
  assert.equal(h.calls.filter(d=>['run','save'].includes(d.action)).length,0);
 }finally{h.close();}
});

const windowDate=day=>Date.UTC(2026,0,day);
const reviewWindows=()=>[
 savedReview('r1',windowDate(1),['risk','execution']),
 savedReview('r2',windowDate(2),['risk','event','execution']),
 savedReview('r3',windowDate(3),['event']),
 savedReview('r4',windowDate(4),['risk']),
 savedReview('r5',windowDate(5),['event']),
 savedReview('r6',windowDate(6))
];

test('paid review compares two dated groups of three without exposing notes or adding a call',async()=>{
 const items=[
  ...reviewWindows().reverse(),savedReview('extra',windowDate(7),['execution'],{locked:true}),
  savedReview('future',Date.now()+86400000,['event']),
  savedReview('other',windowDate(12),['execution'],{product:'watchlist'}),
  savedReview('duplicate',windowDate(10)),savedReview('duplicate',windowDate(11)),
  savedReview('malformed',windowDate(9),[],{result:{completed:[],missing:[]}})
 ];
 const h=await load({user:true,statusTier:n=>n===1?'starter':null,
  handler:d=>d.action==='list'?{items,limit:25}:undefined});
 try{
  const selector='[data-saved-review-comparison]',doc=h.document;
  const panel=doc.querySelector('[data-saved-review-summary]');
  assert.equal(panel.open,false);panel.open=true;
  const compare=doc.querySelector(selector);
  assert.ok(compare);
  assert.match(compare.textContent,/Latest 3 saves/);
  assert.deepEqual([...compare.querySelectorAll('time')].map(t=>t.dateTime),[1,3,4,6].map(day=>new Date(windowDate(day)).toISOString()));
  assert.match(compare.textContent,/Risk budget checked: 2 of 3 unchecked before; 1 of 3 unchecked/);
  assert.match(compare.textContent,/Scheduled events checked: 2 of 3 unchecked before; 1 of 3 unchecked/);
  assert.match(compare.textContent,/Execution followed the plan: 2 of 3 unchecked before; 0 of 3 unchecked/);
  assert.match(compare.textContent,/Outcome and lesson recorded: 0 of 3 unchecked before; 0 of 3 unchecked/);
  assert.doesNotMatch(compare.textContent,/Sensitive|Private/);
  assert.deepEqual(h.calls.map(c=>c.action),['status','list']);
  await doc.getElementById('loadSaved').onclick();
  assert.equal(doc.querySelector(selector),null);
  assert.deepEqual(h.calls.map(c=>c.action),['status','list','status']);
 }finally{h.close();}
});

test('paid review windows require six unique comparable saves and reject ties across either boundary',async()=>{
 const items=reviewWindows(), extra=savedReview('extra',windowDate(1));
 const cases=[
  ['fewer than six',items.slice(0,5),false],
  ['duplicate id',[...items,{...items[5]}],false],
  ['tie between groups',items.map((item,i)=>i===3?{...item,createdAt:windowDate(3)}:item),false],
  ['tie at cutoff',[...items,extra],false],
  ['tie within a group',items.map((item,i)=>i===5?{...item,createdAt:windowDate(5)}:item),true],
  ['no paid access',items,false,null]
 ];
 for(const [label,saved,expected,tier='starter'] of cases){
  const h=await load({user:true,tier,handler:d=>d.action==='list'?{items:saved,limit:25}:undefined});
  try{
   assert.equal(!!h.document.querySelector('[data-saved-review-comparison]'),expected,label);
   if(tier)assert.ok(h.document.querySelector('[data-saved-review-summary]'),label+' keeps the existing summary');
  }finally{h.close();}
 }
});

test('Professional Simulator compares median returns relative to each starting balance',async()=>{
 let median=11000;
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'
  ?{result:{endingEquityMedian:median,drawdownP90:10,lossFrequency:12}}:undefined});
 try{
  const doc=h.document;
  const submit=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));};
  const field=(key,value)=>{
   const el=doc.getElementById('tool-'+key);el.value=String(value);
   el.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
  };
  const row=()=>[...doc.querySelectorAll('.simulation-compare tr')]
   .find(el=>el.cells[0]?.textContent==='Median return from starting equity');
  const values=()=>[...(row()?.cells||[])].slice(1).map(el=>el.textContent);
  field('balance',10000);field('trades',100);
  await submit();
  doc.querySelector('.simulation-compare button').click();
  field('balance',20000);median=22000;
  await submit();
  assert.deepEqual(values(),['+10.00% over 100 trades','+10.00% over 100 trades','0.00 pp']);
  assert.equal(row().cells[0].scope,'row');
  median=21600;await submit();
  assert.deepEqual(values(),['+10.00% over 100 trades','+8.00% over 100 trades','-2.00 pp']);
  median=21999.999999;await submit();
  assert.equal(values()[2],'0.00 pp','tiny negative delta must not print a negative zero');
  field('trades',120);await submit();
  assert.deepEqual(values(),['+10.00% over 100 trades','+10.00% over 120 trades','—']);
  assert.match(doc.querySelector('.simulation-compare').textContent,/Median return difference is shown only when both simulations use the same number of trades/);
  median=0;await submit();
  assert.equal(values()[1],'-100.00% over 120 trades','a valid zero balance is a complete loss, not missing data');
  assert.deepEqual(h.calls.map(c=>c.action),['status','list','run','run','run','run','run','run']);
 }finally{h.close();}
});

test('Professional Simulator compares lower and upper ending returns without rerunning a saved baseline',async()=>{
 const input={balance:10000,riskPct:1,winRate:45,rewardRisk:2,trades:100};
 const base={endingEquityP10:8000,endingEquityMedian:10000,endingEquityP90:12000,drawdownP90:10,lossFrequency:40};
 const item={id:'saved-fixture',product:'simulation',name:'Offline baseline',input,result:base};
 let current={...base,endingEquityP10:16000,endingEquityMedian:20000,endingEquityP90:24000};
 const h=await load({user:true,tier:'pro',query:'?tool=simulation',handler:d=>d.action==='run'?{result:current}:d.action==='list'?{items:[item],limit:500}:undefined});
 try{
  const doc=h.document,field=(k,v)=>{const el=doc.getElementById('tool-'+k);el.value=String(v);el.dispatchEvent(new doc.defaultView.Event('input'));};
  const run=async()=>{doc.getElementById('toolForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));};
  const read=name=>[...doc.querySelectorAll('.simulation-compare tbody tr')].find(r=>r.cells[0].textContent===name);
  const tails=()=>['Lower ending return (P10)','Upper ending return (P90)'].map(key=>{const row=read(key);assert.equal(row?.cells[0].scope,'row');return [...row.cells].slice(1).map(cell=>cell.textContent);});
  doc.querySelector('#savedItems article button').click();
  doc.querySelector('.simulation-compare button').click();
  assert.deepEqual(h.calls.map(d=>d.action),['status','list']);
  field('balance',20000);await run();
  assert.deepEqual(tails(),[['-20.00% over 100 trades','-20.00% over 100 trades','0.00 pp'],['+20.00% over 100 trades','+20.00% over 100 trades','0.00 pp']]);
  current={...current,endingEquityP10:0,endingEquityP90:23000};await run();
  assert.deepEqual(tails().map(r=>r.slice(1)),[['-100.00% over 100 trades','-80.00 pp'],['+15.00% over 100 trades','-5.00 pp']]);
  field('trades',120);await run();
  assert.deepEqual(tails().map(r=>r[2]),['—','—']);
  current={...current,endingEquityP10:21000,endingEquityP90:undefined};await run();
  assert.deepEqual(tails().map(r=>r.slice(1)),[['—','—'],['—','—']]);
  assert.deepEqual(h.calls.map(d=>d.action),['status','list','run','run','run','run']);
 }finally{h.close();}
});

test('saved Pro Journal comparison shows maximum drawdown only in verified recorded units',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const resultFor=(currency,values)=>run('analytics',{},values.map(pl=>({pl,currency})));
 const usd=resultFor('USD',[100,-40,5]), recovered=resultFor('USD',[50,-10,15]);
 const saved={id:'drawdown-snapshot',name:'Drawdown snapshot',product:'analytics',input:{},result:usd};
 const legacy={...saved,id:'legacy',name:'Legacy snapshot',result:{...usd,journalCurrency:undefined}};
 let current=recovered;
 const h=await load({user:true,tier:'starter',query:'?tool=analytics',handler:d=>{
  if(d.action==='list')return {items:[saved,legacy],limit:25};
  if(d.action==='run')return {result:current};
 }});
 try{
  const doc=h.document,area=doc.getElementById('result');
  const open=[...doc.querySelectorAll('#savedItems article button')].filter(b=>b.textContent==='Open');
  const compare=async()=>{await area.querySelector('[aria-labelledby="journal-snapshot-title"] button').onclick();
   const row=[...area.querySelectorAll('section table tbody tr')].find(row=>row.cells[0].textContent==='Maximum realized drawdown');
   assert.ok(row,'comparison should include the already-computed drawdown');
   return [...row.cells].map(c=>c.textContent);
  };
  open[0].click();
  const calls=h.calls.filter(c=>c.action==='run').length;
  assert.deepEqual((await compare()).slice(1),['40 USD','10 USD','-30 USD']);
  assert.match(area.textContent,/peak-to-trough drop in cumulative realized P\/L/);
  assert.equal(h.calls.filter(c=>c.action==='run').length,calls+1);
  current=resultFor('USD',[10,5,0]);
  assert.deepEqual((await compare()).slice(1),['40 USD','0 USD','-40 USD']);
  current=resultFor('JPY',[200,-50]);
  assert.deepEqual((await compare()).slice(1),['40 USD','50 JPY','—']);
  current=resultFor('USD',[]);
  assert.deepEqual((await compare()).slice(1),['40 USD','—','—']);
  current={...recovered,maxDrawdown:-5};
  assert.deepEqual((await compare()).slice(1),['40 USD','—','—']);
  current=recovered;
  open[1].click();
  assert.deepEqual((await compare()).slice(1),['—','10 USD','—']);
  assert.equal(saved.result.maxDrawdown,40);
  assert.equal(h.calls.some(d=>['save','delete'].includes(d.action)),false);
 }finally{h.close();}
});

test('Pro stress can hold a symbol flat without losing small offsetting exposure or changing the run',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const h=await load({user:true,tier:'plus',query:'?tool=portfolio',handler:d=>d.action==='run'?{result:run(d.product,d.input)}:undefined});
 try{
  const $=id=>h.document.getElementById(id);
  $('tool-balance').value='10000';$('tool-shock').value='10';
  $('tool-positions').value='AAPL, 1000000000\naapl, -10\nLARGE, 1000000000\nSMALL, .000001\nOFFSET, -1000000000';
  $('toolForm').onsubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));
  const control=h.document.querySelector('.portfolio-symbol-preview select'),out=h.document.querySelector('.portfolio-symbol-preview [role="status"]'),calls=h.calls.length;
  const overall=$('result').querySelector('table').textContent;
  control.value='AAPL';control.dispatchEvent(new h.document.defaultView.Event('change'));
  assert.match(out.textContent,/All except AAPL move \(\+10%\): P\/L: \+1E-7; modeled equity: 10,000/);
  assert.equal($('result').querySelector('table').textContent,overall);
  assert.equal(h.calls.length,calls);
  control.value='';control.dispatchEvent(new h.document.defaultView.Event('change'));
  assert.equal(out.textContent,'');
 }finally{h.close();}
});

test('Pro stress holds all rows of a selected symbol flat in a saved hedged result',async()=>{
 const {run}=require('../backend/consumer-core.cjs');
 const input={balance:10000,shock:-5,positions:[{symbol:'AAPL',value:8000},{symbol:'aapl',value:-2000},{symbol:'SPY',value:-6000}]};
 const item={id:'held-flat',product:'portfolio',name:'Hedged sample',input,result:run('portfolio',input)};
 for(const tier of ['plus','starter']){
  const h=await load({user:true,tier,handler:d=>d.action==='list'?{items:[item],limit:25}:undefined});
  try{
   h.document.querySelector('#savedItems article button').click();
   const control=h.document.querySelector('.portfolio-symbol-preview select');
   if(tier==='starter'){assert.equal(control,null);continue;}
   const calls=h.calls.length,out=h.document.querySelector('.portfolio-symbol-preview [role="status"]');
   for(const [symbol,pl] of [['AAPL',/\+300/],['SPY',/-300/]]){
    control.value=symbol;control.dispatchEvent(new h.document.defaultView.Event('change'));
    const line=[...out.querySelectorAll('span')].at(-1).textContent;
    assert.ok(line.includes('All except '+symbol+' move'));
    assert.match(line,pl);
   }
   assert.equal(h.calls.length,calls);
  }finally{h.close();}
 }
});
