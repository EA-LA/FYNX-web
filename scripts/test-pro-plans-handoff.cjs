'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.PRO_PLANS_SOURCE || 'assets/js/pro-plans.js','utf8');
const paid = (uid='a', tier='plus') => ({uid,signedIn:true,verified:true,tier,name:tier==='pro'?'Professional':'Plus'});
const guest = {uid:null,signedIn:false,verified:true,tier:'guest',name:'Guest'};
const tick = () => new Promise(resolve=>setImmediate(resolve));
function start({initial=paid(), refresh, search='?checkout=complete'}={}) {
 let listener, calls=0;
 const redirects=[], now={hidden:true,children:[],replaceChildren(){this.children=[];},append(...parts){this.children.push(...parts);}};
 const emit = s => listener(s);
 const P={onChange(fn){listener=fn;},ready:()=>Promise.resolve(initial),meter:()=>({limit:60,left:20}),refresh:async()=>{calls++;return refresh?refresh(calls,emit):paid();}};
 vm.runInNewContext(source,{window:{FYNXPlan:P},document:{getElementById:()=>now,createElement:()=>({})},location:{search,replace:url=>redirects.push(url)},URLSearchParams,setTimeout:fn=>{queueMicrotask(fn);return 1;}});
 return {emit,redirects,now,calls:()=>calls};
}
test('verified same-account membership redirects using the actual tier',async()=>{
 const h=start({initial:{...paid(),verified:false},refresh:(n,emit)=>{const s=paid('a','pro');emit(s);return s;}});await tick();assert.deepEqual(h.redirects,['/welcome?plan=pro']);assert.equal(h.calls(),1);
});
test('unverified paid hint never redirects and polling remains bounded',async()=>{
 const h=start({refresh:()=>({...paid(),verified:false})});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),8);
});
test('account change during refresh cancels handoff',async()=>{
 const h=start({refresh:(n,emit)=>{emit(paid('b','pro'));return paid('b','pro');}});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),1);
});
test('sign out and back in to the same UID invalidates old handoff',async()=>{
 const h=start({refresh:(n,emit)=>{emit(guest);emit(paid());return paid();}});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),1);
});
test('refresh returning another UID without an event cannot redirect',async()=>{
 const h=start({refresh:()=>paid('b')});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),1);
});
test('newer sign-out event takes precedence over the ready snapshot',async()=>{
 const h=start();h.emit(guest);await tick();assert.equal(h.now.hidden,true);assert.equal(h.calls(),0);assert.deepEqual(h.redirects,[]);
});
test('ordinary visits and canceled checkouts do not poll or redirect',async()=>{
 for(const search of ['', '?checkout=cancelled']){const h=start({search});await tick();assert.equal(h.calls(),0);assert.deepEqual(h.redirects,[]);assert.equal(h.now.hidden,false);}
});
test('persistent refresh failures leave customer on Pro page after the existing retry budget',async()=>{
 const h=start({refresh:()=>{throw Error('unavailable');}});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),8);
});
test('temporary refresh rejection can recover to a verified paid membership',async()=>{
 const h=start({initial:{...paid(),verified:false},refresh:(n,emit)=>{if(n===1)throw Error('unavailable');const s=paid('a','pro');emit(s);return s;}});
 await tick();assert.deepEqual(h.redirects,['/welcome?plan=pro']);assert.equal(h.calls(),2);
});
test('account changes during a rejected refresh cancel the old checkout retry',async()=>{
 for(const changes of [[paid('b','pro')],[guest,paid()]]){
  const h=start({refresh:(n,emit)=>{changes.forEach(emit);throw Error('unavailable');}});
  await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),1);
 }
});
test('newer account event updates banner but cannot inherit an old checkout return',async()=>{
 const h=start();h.emit(paid('b','pro'));await tick();assert.equal(h.now.children[1].textContent,'Professional plan');assert.equal(h.calls(),0);assert.deepEqual(h.redirects,[]);
});

test('a newer same-account unverified event prevents stale paid handoff',async()=>{
 const h=start({refresh:(n,emit)=>{emit({...paid(),verified:false});return paid();}});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),8);
});
test('a newer same-account tier change prevents a stale tier handoff',async()=>{
 const h=start({refresh:(n,emit)=>{emit(paid('a','pro'));return paid();}});await tick();assert.deepEqual(h.redirects,[]);assert.equal(h.calls(),8);
});
test('unverified membership shows a pending message, not a plan or allowance',async()=>{
 const h=start({initial:{...paid(),tier:'free',name:'Free',verified:false},search:''});await tick();assert.equal(h.now.hidden,false);assert.deepEqual(h.now.children,['Membership verification pending. Reload this page to retry.']);
 h.emit(paid());assert.equal(h.now.children[1].textContent,'Plus plan');assert.match(h.now.children[2],/20 of 60/);
 h.emit({...paid(),verified:false});assert.deepEqual(h.now.children,['Membership verification pending. Reload this page to retry.']);
});
