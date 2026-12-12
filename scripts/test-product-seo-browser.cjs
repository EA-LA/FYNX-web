'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core'),{products}=require('../content/product-seo.cjs'),{canonicalPath}=require('./url-routing.cjs');
const base=process.env.FYNX_TEST_URL||'http://127.0.0.1:8787',out=path.resolve(__dirname,'../output/playwright/product-seo');
(async()=>{
 fs.mkdirSync(out,{recursive:true});const browser=await chromium.launch({headless:true,...(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{channel:'chrome'})});
 const context=await browser.newContext();await context.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base||(u.hostname==='www.gstatic.com'&&u.pathname.startsWith('/firebasejs/'))?r.continue():r.abort();});
 const results=[],errors=[],queue=[...products.flatMap(p=>[390,1440].map(width=>({p,width})))];
 try{
  await Promise.all(Array.from({length:4},async()=>{const page=await context.newPage();page.on('pageerror',e=>errors.push({url:page.url(),message:e.message}));
   while(queue.length){const {p,width}=queue.shift();await page.setViewportSize({width,height:900});const route=canonicalPath(p.file),response=await page.goto(base+route,{waitUntil:'load',timeout:30000});assert.equal(response.status(),200,route);await page.waitForTimeout(100);
    assert.equal(await page.title(),p.title,route+' runtime title');assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.fynxfinanceworld.com'+route,route+' runtime canonical');assert.equal(await page.locator('[data-product-seo]').count(),1,route);const guide=page.locator('[data-product-seo]');assert(await guide.isVisible(),route+' guide must be visible');
    const bounds=await guide.boundingBox();assert(bounds.width>100&&bounds.x>=-1&&bounds.x+bounds.width<=width+1,route+' guide overflow at '+width);
    const fold=guide.locator('details.pp-guide');if(await fold.count()){await fold.locator(':scope > summary').click();assert(await fold.evaluate(d=>d.open),route+' guide panel opens');}const faq=guide.locator('details:not(.pp-guide)').first();await faq.locator(':scope > summary').click();assert(await faq.locator(':scope > p').first().isVisible(),route+' FAQ');
    assert.equal(await page.locator('meta[property="og:image"]').getAttribute('content'),'https://www.fynxfinanceworld.com/assets/social/products/'+p.id+'.png',route);
    results.push({route,width,title:await page.title(),guideBounds:bounds});
    if(['financial-terminal.html','tools/position-size.html','news/personalized-financial-news.html','tools/trading-account-analytics.html','intelligence/index.html'].includes(p.file)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(out,p.id+'-'+width+'.png')});}
   }await page.close();}));
  const page=await context.newPage();await page.goto(base+'/tools/company-financials',{waitUntil:'load'});await page.locator('#desk-nav a[href="/tools/research-heatmap"]').click();await page.waitForURL('**/tools/research-heatmap');await page.waitForTimeout(150);
  assert.equal(await page.locator('[data-product-seo]').getAttribute('data-product-seo'),'tools-research-heatmap');assert((await page.locator('meta[property="og:image"]').getAttribute('content')).endsWith('/tools-research-heatmap.png'));assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.fynxfinanceworld.com/tools/research-heatmap');
  await page.goBack({waitUntil:'load'});await page.waitForTimeout(150);assert.equal(await page.locator('[data-product-seo]').getAttribute('data-product-seo'),'tools-company-financials');assert((await page.locator('meta[name="twitter:image"]').getAttribute('content')).endsWith('/tools-company-financials.png'));
  assert.deepEqual(errors,[],'Uncaught browser errors');fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({passed:true,checks:results.length,researchHistory:true,externalServices:'Public Firebase SDK allowed; other external requests blocked',errors,results},null,2));console.log(`Product browser QA passed: ${results.length} desktop/mobile product pages, usable FAQs, runtime metadata/cards and research navigation/back.`);
 }catch(e){fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify({error:e.stack,completed:results.length,errors},null,2));throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
