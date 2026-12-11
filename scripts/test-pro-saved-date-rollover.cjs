'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');

const filename=path.join(__dirname,'../assets/js/pro-workspace.js');
const source=fs.readFileSync(filename,'utf8');
const filter=source.slice(source.indexOf('let savedDateTimer;'),source.indexOf('function sortSavedWorkspaces('));
const DAY=86400000;
function fixture(days='7'){
 const start=Date.UTC(2026,11,10), controls={savedSearch:{value:''},savedToolFilter:{value:''},savedAgeFilter:{value:days},savedSearchCount:{textContent:''}};
 let now=start, id=0;const pending=new Map(), document={activeElement:null};
 const entry=(name,savedAt)=>({name,hidden:false,dataset:{search:name.toLowerCase(),product:'watchlist',...(savedAt==null?{}:{savedAt:String(savedAt)})},contains(el){return el?.row===this;}});
 const rows=[entry('Yesterday',start-DAY),entry('Seven',start-7*DAY),entry('Thirty',start-30*DAY+60000),entry('No date',null),entry('Soon',start+30000)];
 controls.savedItems={querySelectorAll:()=>rows};
 const window={setTimeout(fn,delay){pending.set(++id,{fn,at:now+delay});return id;},clearTimeout(key){pending.delete(key);}};
 const run=vm.runInNewContext(filter+'\n({filterSaved,cancelSavedDateTimer})',{$:x=>controls[x],Date:{now:()=>now},window,document});
 function advance(ms){const stop=now+ms;let safety=0;while(pending.size){assert.ok(++safety<20,'timer must advance rather than rescheduling immediately');const [id,t]=[...pending].sort((a,b)=>a[1].at-b[1].at)[0];if(t.at>stop)break;pending.delete(id);now=t.at;t.fn();}now=stop;}
 return {controls,rows,document,pending,...run,advance,shown:()=>rows.filter(r=>!r.hidden).map(r=>r.name)};
}
test('date cutoffs update at the first millisecond outside their selected window',()=>{
 const f=fixture();f.filterSaved();
 assert.deepEqual(f.shown(),['Yesterday','Seven']);f.advance(1);assert.deepEqual(f.shown(),['Yesterday']);
 f.advance(29999);assert.deepEqual(f.shown(),['Yesterday','Soon']);
 f.controls.savedAgeFilter.value='30';f.filterSaved();assert.deepEqual(f.shown(),['Yesterday','Seven','Thirty','Soon']);
 f.advance(30001);assert.deepEqual(f.shown(),['Yesterday','Seven','Soon']);
});
test('passive expiration preserves focus until it leaves the row',()=>{
 const f=fixture();f.filterSaved();const action={row:f.rows[1]};f.document.activeElement=action;
 f.advance(1);assert.deepEqual(f.shown(),['Yesterday','Seven']);assert.equal(f.document.activeElement,action);
 f.document.activeElement=null;f.filterSaved('passive');assert.deepEqual(f.shown(),['Yesterday']);
 assert.match(f.controls.savedSearchCount.textContent,/^1 of 5/);
});
test('reselection cancels obsolete work and an undated filter schedules nothing',()=>{
 const f=fixture();f.filterSaved();assert.equal(f.pending.size,1);
 f.controls.savedAgeFilter.value='undated';f.filterSaved();assert.equal(f.pending.size,0);assert.deepEqual(f.shown(),['No date']);
 f.controls.savedAgeFilter.value='7';f.filterSaved();assert.equal(f.pending.size,1);
 f.cancelSavedDateTimer();assert.equal(f.pending.size,0);
});
