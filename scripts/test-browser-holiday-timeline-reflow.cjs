'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const origin='https://www.fynxfinanceworld.com', slug='/tools/market-holidays';
const read=file=>fs.readFileSync(path.join(root,file.slice(file.startsWith('/')?1:0)));
for(const [width,columns,enlarged] of [[1365,7,false],[390,2,false],[320,2,true]])test('Market Holidays timeline layout '+width,async()=>{
 const phone=width<500;
 const browser=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH});
 try {
  const page=await browser.newPage({viewport:{width,height:920},isMobile:phone,hasTouch:phone,timezoneId:'America/Boise',serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install({time:new Date('2026-11-24T16:00:00Z')});
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if([slug,slug+'.html'].includes(u.pathname))return r.fulfill({body:read(process.env.HOLIDAY_BASE?'exact-base.html':slug+'.html'),contentType:'text/html'});
   if(/^\/assets\/js\/(exchange-holidays|holiday-calendar-export)\.js$/.test(u.pathname))return r.fulfill({body:read(u.pathname),contentType:'text/javascript'});
   return r.abort();
  });
  await page.goto(origin+slug+(enlarged?'.html':''));
  await page.locator('#yearSel').selectOption('2026');
  const view=page.locator('#viewTimeline');
  if(phone)await view.tap();else await view.press('Enter');
  const next=page.getByRole('button',{name:'Next month',exact:true});
  for(let i=0;i<10;i++)await next.press('Enter');
  assert.equal(await page.locator('#timelineTitle').innerText(),'November 2026');
  assert.equal(await next.evaluate(el=>el===document.activeElement),true);
  if(enlarged)await page.addStyleTag({content:'html{font-size:150%}'});
  const grid=page.locator('#timelineGrid');
  const dates=await grid.locator('.dayCell').count();
  assert.equal(dates,30,'no dates removed');
  assert.equal(await grid.evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),columns);
  const thx=grid.locator('.dayCell').nth(25),early=grid.locator('.dayCell').nth(26);
  assert.match(await thx.innerText(),/Thanksgiving.*\nMarket Closed/s);
  assert.match(await early.innerText(),/Early Close/);
  for(const loc of [grid,thx,early]){
   const dims=await loc.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
   if(phone)assert.ok(dims.width>=100, JSON.stringify(dims));
   assert.ok(dims.scroll<=dims.width+1, JSON.stringify(dims));
  }
  if(phone){
   const caption=await thx.locator('.dayName').first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize));
   assert.ok(caption>=12, 'holiday title is readable without relying on hover');
  }
  await page.getByLabel('Schedule type').selectOption('early');
  assert.equal(await thx.locator('.dayMarketStatus').count(),0);
  assert.deepEqual(await early.locator('.dayMarketStatus').allTextContents(),['Early Close']);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

for(const [width,mode] of [[1365,'dark'],[390,'light'],[320,'dark']])test('Market Holidays filter labels and targets '+width+' '+mode,async()=>{
 const browser=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH});
 try {
  const page=await browser.newPage({viewport:{width,height:850},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin||r.request().method()!=='GET')return r.abort();
   if(u.pathname===slug)return r.fulfill({body:read(process.env.HOLIDAY_BASE?'exact-base.html':slug+'.html'),contentType:'text/html'});
   if(/^\/assets\/(funded-system|site-design|discovery)\.css$/.test(u.pathname))return r.fulfill({body:read(u.pathname),contentType:'text/css'});
   if(/^\/assets\/js\/(exchange-holidays|holiday-calendar-export)\.js$/.test(u.pathname))return r.fulfill({body:read(u.pathname),contentType:'text/javascript'});
   return r.abort();
  });
  await page.goto(origin+slug);
  await page.locator('body').evaluate((el,dark)=>el.classList.toggle('dark-mode',dark),mode==='dark');
  if(width===320)await page.addStyleTag({content:'html{font-size:150%}'});
  for(const [id,label] of [['regionSel','Region'],['marketSel','Market Type'],['holidayStatusSel','Schedule type'],['yearSel','Year']]){
   const field=page.locator('#'+id);
   assert.equal(await field.evaluate(el=>el.labels?.[0]?.textContent),label,id+' has a linked visible label');
  }
  assert.equal(await page.getByRole('combobox',{name:'Market Type',exact:true}).count(),1);
  if(width<500)for(const id of ['regionSel','marketSel','holidayStatusSel','yearSel','impactBtn','viewTimeline']){
   const field=page.locator('#'+id);
   assert.ok((await field.boundingBox()).height>=44,id+' has a larger touch target');
  }
  await page.locator('#regionSel').focus();
  for(const id of ['regionSel','marketSel','holidayStatusSel','yearSel']){
   const field=page.locator('#'+id);
   const style=await field.evaluate(el=>{
    const s=getComputedStyle(el);
    return [document.activeElement===el,el.matches(':focus-visible'),s.outlineStyle,s.outlineWidth,s.outlineOffset];
   });
   assert.deepEqual(style,[true,true,'solid','2px','3px'],id+' keeps the existing keyboard outline');
   await page.keyboard.press('Tab');
  }
  assert.equal(await page.locator('#impactBtn').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#impactBtn').getAttribute('aria-pressed'),'true');
  await page.getByLabel('Schedule type').selectOption('early');
  assert.equal(await page.getByLabel('Schedule type').inputValue(),'early');
 }finally{await browser.close();}
});
