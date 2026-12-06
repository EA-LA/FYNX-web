'use strict';
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
function cases(source) {
  const assert=(v,msg)=>{if(!v)throw Error(msg);};
  const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
  const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  function fixture(){
    let change, sub;
    const auth={currentUser:null}, sync={uid:null,records:()=>[{symbols:["OLD"]}]};
    const windows={FynxAlertsCore:{followedFrom:r=>r.flatMap(x=>x.symbols)},dispatchEvent(){}};
    const listens=[], snapshots=[], items=[], writes=[], boots={}, reads={}, writeDelays={}, mutations=[];
    const deps={auth,sync,subscribe:f=>{sub=f},save:async()=>{},accountData:(key)=>key==="newsWatchlists"?{symbols:["OLD"]}:{researchAlerts:{rules:[{enabled:true,symbol:"OLD"}]}},connected:Promise.resolve(),bootstrapAccount:u=>boots[u.uid]?.promise??Promise.resolve(),listenNotifications:(uid,cb)=>{const l={uid,cb,closed:false};listens.push(l);return()=>{l.closed=true;};},markNotificationRead:uid=>mutations.push(['read',uid]),markAllNotificationsRead:uid=>mutations.push(['all',uid]),addNotification:uid=>mutations.push(['emit',uid]),getNotificationPreferences:uid=>reads[uid]?.promise??Promise.resolve({marketAlerts:uid==="A",identity:uid}),saveNotificationPreferences:(uid,next)=>{writes.push({uid,next});return writeDelays[uid]?.promise??Promise.resolve()},requestBrowserNotificationPermission:()=>{},onAuthStateChanged:(a,cb)=>{change=cb},window:windows,Event:function(){}};
    const js=source.replace(/^import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];[ \t]*$/gm,"");
    new Function(...Object.keys(deps),js)(...Object.values(deps));
    const bridge=windows.FynxNotifyBridge;
    bridge.onAccount(s=>snapshots.push(s));bridge.onNotifications(x=>items.push(x));
    return {bridge,auth,sync,listens,snapshots,items,writes,boots,reads,writeDelays,mutations,go(uid){auth.currentUser=uid?{uid}:null;return change(auth.currentUser)},sub:()=>sub(),last:()=>snapshots.at(-1)};
  }
  return [
    ["late bootstrap cannot install a second listener for another account",async()=>{const f=fixture();f.boots.A=deferred();const a=f.go("A");await f.go("B");f.boots.A.resolve();await a;assert(f.listens.length===1&&f.listens[0].uid==="B","late A bootstrap installed a listener");}],
    ["late preferences and queued old snapshots cannot populate new account",async()=>{const f=fixture();f.reads.A=deferred();const a=f.go("A");await settle();const old=f.listens[0];await f.go("B");old.cb([{id:"old"}]);f.reads.A.resolve({identity:"A"});await a;assert(f.last().prefs?.identity==="B","A preferences replaced B");assert(!f.items.flat().some(x=>x.id==="old"),"old listener emitted");}],
    ["stale shared account rules and watchlist are not exposed",async()=>{const f=fixture();f.sync.uid="A";await f.go("A");f.boots.B=deferred();const b=f.go("B");f.sub();const safe=f.last().rules.length===0&&f.last().followed.length===0&&f.bridge.terminalList().length===0;f.boots.B.resolve();await b;assert(safe,"previous account shared records were exposed");}],
    ["preference read completing after switch cannot initiate old account write",async()=>{const f=fixture();await f.go("A");f.reads.A=deferred();const saving=f.bridge.savePrefs({marketAlerts:false}).catch(()=>{});await f.go("B");f.reads.A.resolve({identity:"A"});await saving;assert(f.writes.length===0,"stale preference read started a write");assert(f.last().prefs?.identity==="B","stale save repainted B");}],
    ["in-flight write completion does not publish into new account",async()=>{const f=fixture();await f.go("A");f.writeDelays.A=deferred();const saving=f.bridge.savePrefs({marketAlerts:false}).catch(()=>{});await settle();assert(f.writes.length===1,"expected original write");await f.go("B");f.writeDelays.A.resolve();await saving;assert(f.last().prefs?.identity==="B","old write repainted B");}],
    ["mutations cannot target new auth UID before the account callback",async()=>{const f=fixture();await f.go("A");await f.bridge.emit({});assert(f.mutations.length===1&&f.mutations[0][1]==="A","normal emit did not work");f.auth.currentUser={uid:"B"};await Promise.allSettled([f.bridge.emit({}),f.bridge.markRead("x"),f.bridge.markAllRead(["x"])]);assert(f.mutations.length===1,"mutation targeted the new account");}],
    ["same-account successful preference save still publishes confirmed value",async()=>{const f=fixture();await f.go("A");await f.bridge.savePrefs({marketAlerts:false});assert(f.writes.length===1&&f.last().prefs?.marketAlerts===false,"confirmed save missing");}]
  ];
}
const source = fs.readFileSync(path.join(__dirname, '../assets/js/terminal/notify-bridge.js'), 'utf8');
for (const [name, run] of cases(source)) test(name, run);
