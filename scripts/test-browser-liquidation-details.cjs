'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'), target='https://www.fynxfinanceworld.com/tools/liquidation-guard.html';
const html=fs.readFileSync(path.join(root,'tools','liquidation-guard.html'),'utf8')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,m=>m.startsWith('<script>')&&m.includes('function calculateGuard(')?m:'');
(async()=>{
 const browser=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try {
  for(const [width,font] of [[1365,16],[390,16],[320,32]]){
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block'});
   try {
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',r=>{
     const url=new URL(r.request().url()), relative=url.pathname.slice(1);
     if(url.href===target)return r.fulfill({contentType:'text/html',body:html});
     if(url.origin===new URL(target).origin&&/^assets\/[\w/.-]+\.css$/.test(relative)&&fs.existsSync(path.join(root,relative)))return r.fulfill({contentType:'text/css',path:path.join(root,relative)});
     return r.abort();
    });
    await context.addInitScript(size=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.fontSize=size+'px'),font);
    const page=await context.newPage(),errors=[];page.setDefaultTimeout(3500);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(target);
    const wide=page.locator('#detailsBody').locator('xpath=../..');
    assert.equal(await wide.getAttribute('role'),'region');
    assert.equal(await wide.getAttribute('aria-labelledby'),'guardDetailsTitle');
    const region=page.getByRole('region',{name:'Calculation details'});
    const row=region.getByRole('rowheader',{name:'Estimated Liquidation Price'}).locator('xpath=..');
    assert.equal(await row.count(),1);
    const meaning=row.getByRole('cell').last();
    assert.match(await meaning.textContent(),/Approximate forced-exit/);
    const geometry=()=>region.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,x:e.scrollLeft}));
    if(width<500){
     assert.ok((await geometry()).scroll>(await geometry()).width);
     await page.waitForFunction(()=>document.querySelector('#guardDetails').tabIndex===0);
     assert.equal(await page.locator('#guardDetailsHelp').isVisible(),true);
     await region.evaluate(e=>{e.focus();e.scrollLeft=0});
     await page.keyboard.press('ArrowRight');
     await page.waitForFunction(()=>document.querySelector('#guardDetails').scrollLeft>0);
     await region.evaluate(e=>e.scrollLeft=e.scrollWidth);
     const [h,r,m]=await Promise.all([row.getByRole('rowheader').boundingBox(),region.boundingBox(),meaning.boundingBox()]);
     assert.ok(Math.abs(h.x-r.x)<=3,'metric stays visible at the right edge');
     assert.ok(m.x+m.width<r.x+r.width+2&&h.x+h.width<=m.x+2,'meaning remains readable beside the metric');
     assert.equal(await region.evaluate(e=>e===document.activeElement),true);
    } else {
     assert.equal(await region.getAttribute('tabindex'),null);
     assert.equal(await page.locator('#guardDetailsHelp').isHidden(),true);
    }
    const value=row.getByRole('cell').first();
    const before=await value.textContent();
    await page.locator('#entryPrice').fill('101');
    await page.locator('#calculateBtn').click();
    assert.notEqual(await value.textContent(),before);
    assert.deepEqual(errors,[]);
    console.log(width,font,'passed');
   } finally {await context.close();}
  }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
