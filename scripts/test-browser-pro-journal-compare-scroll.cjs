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
 const b=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try{
  for(const [width,tier,rootSize=16] of [[1365,'starter'],[390,'starter'],[320,'starter'],[390,null],
   [390,'starter',24],[320,'starter',24],[390,'starter',32],[320,'starter',32]]){
   const ctx=await b.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,locale:'en-US',serviceWorkers:'block'});
   try {
    await ctx.addInitScript(({width,rootSize})=>document.addEventListener('DOMContentLoaded',()=>{
     if(width===320)document.documentElement.dataset.theme='dark';
     document.documentElement.style.fontSize=rootSize+'px';
    }),{width,rootSize});
    const page=await ctx.newPage(),calls=[],errors=[];page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));

    await ctx.route('**/*', async route=>{
     const req=route.request(),url=new URL(req.url());
     if(url.origin!==ORIGIN)return route.abort();
     const p=url.pathname;
     const send=(body,contentType='application/json')=>route.fulfill({status:200,body,contentType});
     if(p==='/pro.html')return send(html,'text/html');
     if(p in modules)return send(modules[p],'text/javascript');
     if(p.endsWith('.css')&&fs.existsSync(path.join(root,p.slice(1))))return send(get(p.slice(1)),'text/css');
     if(p!=='/fixture-call')return route.abort();
     const msg=req.postDataJSON();calls.push(msg.action);
     if(msg.action==='status')return send(JSON.stringify({mode:'live',tier,plans:PLANS}));
     if(msg.action==='list')return send(JSON.stringify({items:[{id:'a',name:'Synthetic saved Journal',product:'analytics',input:{},result:{trades:1,netPL:100,winRate:100,journalCurrency:{unit:'USD'},profitFactor:2,payoffRatio:4}}],limit:25}));
     if(msg.action==='run')return send(JSON.stringify({result:{trades:4,netPL:rootSize===16?100000000000000000:190.5,winRate:50,journalCurrency:{unit:'USD'},profitFactor:3,payoffRatio:3}}));
     return route.fulfill({status:400});
    });
    await page.goto(ORIGIN+'/pro.html?tool=analytics#workbench');
    const snapshot=page.getByRole('heading',{name:'Saved Journal snapshot'});
    if(tier){
      const open=page.locator('#savedItems').getByRole('button',{name:/Open/});
      await open.click();
      await snapshot.waitFor();
      const compare=page.getByRole('button',{name:'Compare with current Journal'});
      if(width<500)await compare.tap();else{await compare.focus();await page.keyboard.press('Enter');}
      const table=page.getByRole('table',{name:'Saved vs. current recorded Journal results'});
      await table.waitFor();
      assert.deepEqual(await table.getByRole('row').filter({hasText:'Profit factor'}).locator('td').allTextContents(),['2×','3×','+1×']);
      assert.deepEqual(await table.getByRole('row').filter({hasText:'Payoff ratio'}).locator('td').allTextContents(),['4×','3×','-1×']);
      assert.equal(calls.filter(x=>x==='run').length,1);
      const region=page.getByRole('region',{name:'Saved vs. current recorded Journal results'});
      await compare.focus();
      await page.keyboard.press('Tab');
      assert.equal(await region.evaluate(el=>document.activeElement===el),true);
      const measurement=await region.evaluate(e=>({resultWidth:e.clientWidth,resultScroll:e.scrollWidth,tableWidth:e.querySelector('table').clientWidth,outline:getComputedStyle(e).outlineStyle,outer:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
      assert.equal(measurement.outer,measurement.viewport);
      assert.equal(measurement.outline,'solid');
      if(width<=600)assert.ok(measurement.resultScroll>measurement.resultWidth,'comparison scrolls at narrow widths');
      if(measurement.resultScroll>measurement.resultWidth){
       await page.keyboard.press('ArrowRight');
       await page.waitForFunction(()=>document.querySelector('#journal-snapshot-title ~ div [role=region]').scrollLeft>0);
       await region.evaluate(el=>el.scrollLeft=el.scrollWidth);
       const rect=await region.boundingBox();
       const label=await table.getByRole('rowheader',{name:'Net P/L',exact:true}).boundingBox();
       const deltaCell=table.getByRole('row').filter({hasText:'Net P/L'}).locator('td').last();
       if(rootSize>16)assert.equal(await deltaCell.textContent(),'+90.5 USD');
       const delta=await deltaCell.boundingBox();
       const labelBackground=await table.getByRole('rowheader',{name:'Net P/L',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor);
       assert.match(labelBackground,/^rgb\(/,'sticky label must cover scrolling text');
       assert.ok(Math.abs(rect.x-label.x)<2,'row label stays visible at final column');
       assert.ok(label.x+label.width<=delta.x+2 && delta.x+delta.width<=rect.x+rect.width+2,'the full final cell is readable next to the row label');
      }
    }else{
      await page.getByText(/Free account/, {exact:false}).first().waitFor();
      assert.equal(await snapshot.count(),0);
      await page.locator('#runTool').click();
      assert.equal(calls.filter(x=>x==='run').length,0);
      assert.equal(await page.getByRole('button',{name:'Compare with current Journal'}).count(),0);
    }
    console.log(width,tier,rootSize,'journal ratio comparison');
    assert.equal(calls.some(x=>x==='save'||x==='delete'),false);
    assert.deepEqual(errors,[]);
   } finally {await ctx.close();}
  }
 } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
