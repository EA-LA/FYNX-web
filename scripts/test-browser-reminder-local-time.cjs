'use strict';
// Run from the repository root: node --test scripts/test-browser-reminder-local-time.cjs
// Every browser request is intercepted; the two real form handlers share the same fixture time.
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs');
let chromium;
try {({chromium}=require('playwright'));} catch {({chromium}=require('playwright-core'));}
const origin='https://www.fynxfinanceworld.com', target=origin+'/tools/calendar-alerts.html';
const src=fs.readFileSync('tools/calendar-alerts.html','utf8');
const html=src.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,s=>s.includes('function addAlert(')||s.includes('/assets/js/cloud-reminders.js')?s:'');
const mod=fs.readFileSync('assets/js/cloud-reminders.js','utf8');
const client=`export const auth={currentUser:{uid:'fixture',emailVerified:true}};export async function cloudCall(name,data){window.reminderFixtureCalls.push({name,...data});return {reminders:[]};}`;
const auth=`export function onAuthStateChanged(auth,cb){cb(auth.currentUser);}`;
const all=[
 ['America/Boise',1365,'2027-03-14','02:30','does not exist','2027-03-14T09:30:00Z'],
 ['America/Boise',390,'2027-11-07','01:30','occurs twice','2027-11-07T07:30:00Z'],
 ['Australia/Lord_Howe',390,'2027-04-04','01:45','occurs twice','2027-04-03T14:45:00Z'],
 ['Australia/Lord_Howe',390,'2027-10-03','02:15','does not exist','2027-10-02T15:45:00Z'],
 ['America/Boise',1365,'2026-12-09','12:00',null,'2026-12-09T19:00:00Z'],
 ['Asia/Kathmandu',390,'2027-03-14','02:30',null,'2027-03-13T20:45:00Z'],
];
for(const [zone,width,date,at,problem,iso] of all)test(`reminder planner at ${zone} ${date} ${at} (${width}px)`,async()=>{
 const b=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH});
 try{
  const context=await b.newContext({timezoneId:zone,locale:'en-US',viewport:{width,height:850},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  try{
   const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
   await p.clock.setFixedTime(new Date('2026-12-09T01:00:00Z'));
   await context.routeWebSocket('**/*',s=>s.close());
   await context.addInitScript(()=>{window.reminderFixtureCalls=[];});
   await context.route('**/*',r=>{
    const u=new URL(r.request().url()), send=(body,contentType='text/javascript')=>r.fulfill({contentType,body});
    if(u.href===target)return send(html,'text/html');
    if(u.origin===origin&&u.pathname==='/assets/js/cloud-reminders.js')return send(mod);
    if(u.origin===origin&&u.pathname==='/assets/js/cloud-client.js')return send(client);
    if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-auth.js'))return send(auth);
    return r.abort();
   });
   await p.goto(target);await p.locator('#eventName').fill('Synthetic event');
   await p.locator('#eventDate').fill(date);await p.locator('#eventTime').fill(at);
   await p.locator('#reminderOffset').selectOption('15');
   await p.locator('#addAlertBtn').click();await p.locator('#cloudReminderConsent').check();
   const local=await p.evaluate(()=>JSON.parse(localStorage.getItem('fynx_calendar_alerts')||'[]'));
   await p.locator('#saveCloudReminder').click();
   await p.waitForFunction(()=>!!document.getElementById('cloudReminderStatus')?.textContent);
   const creates=await p.evaluate(()=>window.reminderFixtureCalls.filter(c=>c.action==='create'));
   if(problem){
    assert.match(await p.locator('#statusDesc').textContent(),new RegExp(problem));
    assert.equal(local.length,0);
    assert.equal(creates.length,0,'Invalid local time must not reach email create');
    assert.match(await p.locator('#cloudReminderStatus').textContent(),new RegExp(problem));
   }else{
    assert.equal(local[0]?.eventAt,Date.parse(iso));
    assert.equal(creates.length,1);assert.equal(creates[0].eventAt,Date.parse(iso));
    assert.equal(creates[0].reminderAt,Date.parse(iso)-15*60000);
    assert.equal(creates[0].emailConsent,true);
    assert.equal(creates[0].name,'Synthetic event');
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }finally{await b.close();}
});
