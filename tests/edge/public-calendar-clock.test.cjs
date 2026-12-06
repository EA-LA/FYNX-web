'use strict';
const {readFileSync}=require('node:fs'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const DAY=86400000, now=Date.parse('2026-12-04T20:00:00Z');
const e=(name,time,options={})=>({name,time:typeof time==='number'?new Date(time).toISOString():time,currency:'USD',impact:'high',timing:'scheduled',source:'Fixture source',...options});
const market=(symbol,next24h,restOfWeek)=>({symbol,events:{available:true,eventIn24h:true,next24h,restOfWeek}});
const view=import('data:text/javascript;base64,'+readFileSync(path.join(__dirname,'../../assets/js/edge/render.js')).toString('base64'));

test('published events expire, regroup on the rolling window and do not duplicate',async()=>{
 const old=e('Archived CPI',now-1), atNow=e('Exactly now',now), soon=e('Future payrolls',now+2), boundary=e('Exactly 24 hours',now+DAY);
 const more=e('Later medium release',now+2*DAY,{impact:'medium'});
 const invalid=e('Invalid date','not a date'), tentative=e('Tentative date',now+10,{timing:'tentative'});
 const m=market('EURUSD',[old,atNow,soon,invalid],[soon,boundary,more,tentative]), other=market('GBPUSD',[soon],[]);
 const snapshot={publicResearch:true,nextEvent:old,brief:'Strongest historical score: 80. Weakest score: 1; Next high-impact release: Archived CPI (USD) at yesterday.'};
 const {publicCalendar,eventRisk,events}=await view;
 const projected=publicCalendar(snapshot,[m,other],'UTC',now);
 assert.equal(projected.nextEvent,soon);
 assert.equal(projected.transition,now+1);
 assert.deepEqual(projected.markets[0].events.next24h,[soon]);
 assert.deepEqual(projected.markets[0].events.restOfWeek,[boundary,more]);
 assert.match(projected.brief,/^Strongest historical score: 80\. Weakest score: 1\. Next high-impact release: Future payrolls/);
 assert.doesNotMatch(projected.brief,/Archived CPI/);
 const html=events(projected.markets,'UTC',true);
 assert.equal((html.match(/Future payrolls/g)||[]).length,1);
 assert.match(html,/Fixture source/);
 assert.doesNotMatch(html,/Archived CPI|Exactly now|Invalid date|Tentative date/);
 assert.match(eventRisk(projected.markets[0]),/Event in 24h/);
 assert.deepEqual(publicCalendar(snapshot,[m],'UTC',now+1).markets[0].events.next24h,[soon,boundary]);
 assert.deepEqual(publicCalendar(snapshot,[m],'UTC',now+2).markets[0].events.next24h,[boundary]);
 assert.equal(m.events.next24h.length,4,'do not mutate the source');
});

test('an exhausted public snapshot is not represented as a clear calendar',async()=>{
 const old=e('Archived CPI',now),m=market('EURUSD',[old],[]);
 const {publicCalendar,eventRisk,events,eventTile}=await view;
 const snapshot={publicResearch:true,nextEvent:old,brief:'Historical fit was 80. Next high-impact release: Archived CPI (USD) at yesterday.'};
 const projected=publicCalendar(snapshot,[m],'UTC',now);
 assert.equal(projected.nextEvent,null);
 assert.equal(projected.transition,Infinity);
 assert.equal(projected.brief,'Historical fit was 80.');
 assert.doesNotMatch(eventRisk(projected.markets[0]),/Clear 24h|Archived CPI/);
 assert.match(eventRisk(projected.markets[0]),/Not verified/);
 assert.match(events(projected.markets,'UTC',true),/href="\/calendar\.html"/);
 assert.doesNotMatch(eventTile(null,'UTC',true),/data-countdown/);
 assert.equal(publicCalendar({...snapshot,publicResearch:false},[m],'UTC',now),null);
 assert.match(eventRisk(m),/Archived CPI/,'leave private view behavior unchanged');
});

test('all checked-in Edge routes and the release builder pin the same public event version',()=>{
 const root=path.resolve(__dirname,'../..');
 const {ASSET_VERSIONS,rewriteReferences}=require('../../scripts/build-release-assets.cjs');
 const app='assets/js/edge/app.js',render='assets/js/edge/render.js';
 const assets=new Set([app,render]);
 assert.equal(ASSET_VERSIONS[app],ASSET_VERSIONS[render]);
 const {readdirSync}=require('node:fs');
 const routes=['edge-radar/index.html',...readdirSync(path.join(root,'edge-radar'),{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>'edge-radar/'+e.name+'/index.html')];
 assert.equal(routes.length,18);
 for(const file of [...routes,app]){
  const src=readFileSync(path.join(root,file),'utf8');
  assert.equal(rewriteReferences(src,file,assets),src,file+' differs from built pins');
 }
});

test('public fit explains snapshot event risk without presenting old releases as upcoming today',async()=>{
 const {fitBreakdown}=await view;
 const old='At least one upcoming release lacks historical move coverage.';
 const fit={strategyId:'ex',strategyName:'Example',score:80,label:'fit',why:'Frozen model explanation.',
  parts:[{id:'events',label:'Event risk',min:-20,max:0,points:null,reason:old},{id:'regime',label:'Regime',min:0,max:20,points:10,reason:'Preserved rationale.'}],
  reasons:[old,'No qualifying samples.']};
 const m={fits:[fit]};
 const privateBefore=fitBreakdown(m,fit,'ex');
 const html=fitBreakdown(m,fit,'ex','2026-11-23T15:14:35.475Z');
 assert.match(html,/Research snapshot · 2026-11-23 UTC/);
 assert.match(html,/Event risk below is from that snapshot, not today’s calendar/);
 assert.match(html,/The snapshot included a scheduled release without historical move coverage/);
 assert.doesNotMatch(html,/one upcoming release/);
 assert.match(html,/Preserved rationale/);
 assert.match(html,/No qualifying samples/);
 assert.match(html,/80\.0 \/ 100/);
 assert.equal(fit.parts[0].reason,old);
 assert.equal(fit.reasons[0],old);
 assert.equal(fitBreakdown(m,fit,'ex'),privateBefore);
 assert.match(privateBefore,/one upcoming release/);
 assert.doesNotMatch(privateBefore,/Research snapshot/);
});
