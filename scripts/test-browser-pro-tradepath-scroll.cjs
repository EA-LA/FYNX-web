'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PLANS}=require('../backend/consumer-core.cjs');
const ORIGIN='https://www.fynxfinanceworld.com';
const root=path.resolve(__dirname,'..');
const get=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=get('pro.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/\/assets\/js\/pro-(catalog|workspace)\.js/.test(tag)?tag:'');
const modules={
 '/auth/firebase.js':"export const app={};export const auth={currentUser:{uid:'synthetic'}};export const authPersistenceReady=Promise.resolve();",
 '/fixture-auth.js':"export const onAuthStateChanged=(auth, cb)=>{queueMicrotask(()=>cb(auth.currentUser));return ()=>{};};",
 '/fixture-functions.js':"export const getFunctions=()=>({});export const httpsCallable=()=>async payload=>{const r=await fetch('/fixture-call',{method:'POST',body:JSON.stringify(payload)});if(!r.ok)throw Error('Synthetic Journal temporarily unavailable');return {data:await r.json()};};",
 '/assets/js/pro-catalog.js':get('assets/js/pro-catalog.js'),
 '/assets/js/pro-workspace.js':get('assets/js/pro-workspace.js').replace(/https:\/\/www\.gstatic\.com\/firebasejs\/10\.12\.5\/firebase-(auth|functions)\.js/g,'/fixture-$1.js')
};
(async()=>{
 const browser=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try{
  for(const [width,size,tool,tier] of [[320,16,'analytics','starter'],[390,32,'simulation','pro'],[1365,16,'simulation','pro'],[390,16,'analytics',null]]){
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<600,isMobile:width<600,locale:'en-US',serviceWorkers:'block'});
   try{
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.addInitScript(n=>document.addEventListener('DOMContentLoaded',()=>{
     document.documentElement.style.fontSize=n+'px';
     if(n===32)document.documentElement.dataset.theme='dark';
    }),size);
    const calls=[];
    await context.route('**/*',async route=>{
     const req=route.request(),url=new URL(req.url()),p=url.pathname;
     if(url.origin!==ORIGIN)return route.abort();
     const send=(body,contentType='application/json')=>route.fulfill({status:200,body,contentType});
     if(p==='/pro.html')return send(html,'text/html');
     if(p in modules)return send(modules[p],'text/javascript');
     if(p.endsWith('.css')&&fs.existsSync(path.join(root,p.slice(1))))return send(get(p.slice(1)),'text/css');
     if(p!=='/fixture-call')return route.abort();
     const {action}=req.postDataJSON();calls.push(action);
     if(action==='status')return send(JSON.stringify({mode:'live',tier,plans:PLANS}));
     if(action==='list')return send(JSON.stringify({items:[],limit:25}));
     if(action==='run')return send(JSON.stringify({result:tool==='analytics'
      ? {trades:3,netPL:-40,winRate:33.3,journalCurrency:{unit:'USD'},curve:[10,-20,-40]}
      : {curve:[10000,10100,9900],trades:2}}));
     return route.fulfill({status:400});
    });
    const page=await context.newPage();page.setDefaultTimeout(6500);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(ORIGIN+'/pro.html?tool='+tool+'#workbench');
    const run=page.locator('#runTool'), disclosure=page.locator('#result .path-inspector summary');
    if(!tier){
     await page.getByText(/Free account/).first().waitFor();
     assert.equal(await disclosure.count(),0);
     assert.equal(calls.filter(a=>a==='run').length,0);
     continue;
    }
    await run.click();
    await disclosure.focus();await page.keyboard.press('Enter');
    const region=page.getByRole('region',{name:tool==='analytics'?'Realized P/L path details':'Illustrative equity path details'});
    await region.waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await region.evaluate(e=>e===document.activeElement),true);
    const last=region.getByRole('row').last();
    assert.equal(await last.getByRole('rowheader').textContent(),tool==='analytics'?'Trade 3':'Trade 2');
    const delta=last.locator('td').last();
    assert.equal(await delta.textContent(),tool==='analytics'?'50':'200');
    const diag=await region.evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,body:document.documentElement.scrollWidth,view:document.documentElement.clientWidth}));
    assert.equal(diag.body,diag.view,'page does not scroll horizontally');
    if(width<500){
     assert.ok(diag.scroll>diag.client,'table scrolls independently');
     await page.keyboard.press('ArrowRight');
     await page.waitForFunction(e=>e.scrollLeft>0,await region.elementHandle());
     await region.evaluate(e=>e.scrollLeft=e.scrollWidth);
     const [vp,step,value]=await Promise.all([region.boundingBox(),last.getByRole('rowheader').boundingBox(),delta.boundingBox()]);
     assert.ok(Math.abs(step.x-vp.x)<=2,`step scrolled out of view (region ${vp.x}, step ${step.x})`);
     assert.ok(step.x+step.width<=value.x+2&&value.x+value.width<=vp.x+vp.width+2,'entire final value lives beside the trade label');
     assert.ok(Number.parseInt(await region.evaluate(e=>getComputedStyle(e).outlineOffset),10)<0,'keyboard outline is visible inside the scroll region');
    }
    assert.equal(calls.filter(a=>a==='run').length,1);
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
  console.log('4 paid/free Workbench trade path browser cases passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
