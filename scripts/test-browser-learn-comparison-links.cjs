'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
let chromium;
try {({chromium}=require('playwright'));} catch {({chromium}=require('playwright-core'));}
const origin='https://www.fynxfinanceworld.com';
const html=fs.readFileSync(path.join(__dirname,'../learn.html'),'utf8');
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH});});
after(async()=>{await browser?.close();});
async function boot(width,hash='',javaScriptEnabled=true){
 const phone=width<500, ctx=await browser.newContext({viewport:{width,height:830},isMobile:phone,hasTouch:phone,serviceWorkers:'block',javaScriptEnabled});
 const page=await ctx.newPage(), errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());if(u.origin===origin&&u.pathname==='/learn')return r.fulfill({contentType:'text/html',body:html});
  return r.abort();
 });
 await page.goto(origin+'/learn'+hash);
 return {ctx,page,errors};
}
test('Learning opens and focuses an existing comparison URL on desktop',async()=>{
 const {ctx,page,errors}=await boot(1365,'#compare-bond-yields');
 try{
  const d=page.locator('#compare-bond-yields'),summary=d.locator('summary');
  await page.waitForFunction(()=>document.getElementById('compare-bond-yields').open,null,{timeout:3000});
  assert.equal(await d.evaluate(n=>n.open),true,'addresses a comparison, not a closed header');
  assert.equal(await summary.evaluate(n=>document.activeElement===n),true);
  assert.equal(await page.locator('.learn-compare details[open]').count(),1);
  assert.ok(await summary.evaluate(n=>{const b=n.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight;}));
  assert.equal(await d.getByRole('link',{name:'Read the bond prices and yields lesson'}).isVisible(),true);
  await summary.press('Space');
  assert.equal(await d.evaluate(n=>n.open),false,'native keyboard disclosure still closes');
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
});
test('A new comparison hash restores Learning from Quizzes on a small phone',async()=>{
 const {ctx,page,errors}=await boot(320);
 try{
  const quiz=page.getByRole('tab',{name:'Quizzes'}), learn=page.getByRole('tab',{name:'Learning'});
  await quiz.tap(); assert.equal(await quiz.getAttribute('aria-selected'),'true');
  await page.evaluate(()=>{location.hash='#not-a-comparison';});
  await page.waitForURL(/#not-a-comparison$/);
  assert.equal(await quiz.getAttribute('aria-selected'),'true','other fragments do not change the route');
  await page.evaluate(()=>{location.hash='#compare-fund-pricing';});
  await page.waitForURL(/#compare-fund-pricing$/);
  await page.waitForFunction(()=>document.getElementById('compare-fund-pricing').open,null,{timeout:3000});
  assert.equal(await learn.getAttribute('aria-selected'),'true');
  const summary=page.locator('#compare-fund-pricing summary');
  assert.equal(await summary.evaluate(n=>document.activeElement===n),true);
  await page.evaluate(()=>{location.hash='#compare-concepts';});
  await page.waitForFunction(()=>document.activeElement?.id==='compare-concepts-title',null,{timeout:3000});
  assert.equal(await page.locator('#compare-fund-pricing').evaluate(n=>n.open),true,'section link does not reset manually open comparisons');
  await quiz.tap(); assert.equal(await page.getByRole('tabpanel',{name:'Quizzes'}).isVisible(),true);
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
});
test('No JavaScript: existing comparison can still be opened natively',async()=>{
 const {ctx,page}=await boot(390,'#compare-order-types',false);
 try{
  const comparison=page.locator('#compare-order-types');
  await comparison.locator('summary').tap();
  assert.equal(await comparison.evaluate(n=>n.open),true);
  assert.equal(await comparison.getByRole('link',{name:'Read the stock market structure lesson'}).isVisible(),true);
 }finally{await ctx.close();}
});
