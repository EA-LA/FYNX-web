'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { chromium }=require('playwright');
const root=path.resolve(__dirname,'..');
const origin='https://www.fynxfinanceworld.com';
const url='/markets/correlation.html';
const pairs=['EURUSD','GBPUSD','USDJPY','USDCHF','AUDUSD','USDCAD'];
const css=['/assets/site-design.css','/assets/funded-system.css','/assets/css/mobile-fixes.css','/assets/discovery.css','/assets/css/company-products.css'];
async function main(){
 const browser=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try{
  for(const [width,theme] of [[1365,'light'],[390,'light'],[320,'dark']]){
   const phone=width<500;
   const context=await browser.newContext({viewport:{width,height:850},isMobile:phone,hasTouch:phone,colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
   try {
    await context.addInitScript(theme=>{
      const apply=()=>{
        if(!document.documentElement||!document.body)return;
        document.documentElement.dataset.theme=theme;
        document.body.classList.toggle('dark-mode',theme==='dark');
      };
      document.addEventListener('DOMContentLoaded',apply);
    },theme);
    const page=await context.newPage();page.setDefaultTimeout(5000);
    let requests=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',route=>{
     const u=new URL(route.request().url()),p=u.pathname;
     const send=(body,contentType)=>route.fulfill({status:200,body,contentType});
     if(u.origin===origin&&[url,'/assets/js/market-analytics.js',...css].includes(p)){
      const file=p===url&&process.env.FYNX_MATRIX_BASELINE?'baseline.html':p.slice(1);
      return send(fs.readFileSync(path.join(root,file)),p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html');
     }
     if(u.hostname==='us-central1-fynx-c7a28.cloudfunctions.net'&&p==='/webMarketAnalytics'){
      requests++;assert.equal(u.searchParams.get('kind'),'correlation');
      return send(JSON.stringify({observations:Number(u.searchParams.get('window')),source:'ECB fixture',startDate:'2026-08-03',observationDate:'2026-11-24',fetchedAt:'2026-11-25T17:00:00Z',
       pairs,matrix:pairs.map((_,i)=>pairs.map((_,j)=>i===j?1:i===0&&j===1||i===1&&j===0?-0.52:0.31))}),'application/json');
     }
     return route.abort();
    });
    await page.goto(origin+url);
    const region=page.getByRole('region',{name:'Currency correlation matrix'});
    const table=region.getByRole('table',{name:'60 daily returns'});
    await table.waitFor();
    const label=table.getByRole('rowheader',{name:'EURUSD',exact:true});
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['Pair',...pairs]);
    assert.equal(await label.getAttribute('scope'),'row');
    const stats=()=>region.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right, scroll:el.scrollLeft,max:el.scrollWidth-el.clientWidth,viewport:document.documentElement.clientWidth}));
    const first=await stats();
    await region.focus();
    assert.equal(await region.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    if(phone){
     assert.ok(first.max>60);
     assert.ok(first.right<=first.viewport);
     await page.keyboard.press('ArrowRight');
     await page.waitForFunction(()=>document.querySelector('[data-analysis-output]').scrollLeft>0);
     await region.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
     const frame=await stats();
     const bounds=await label.boundingBox();
     assert.ok(Math.abs(frame.left-bounds.x)<3,'row label remains at the left of the scroll area');
     const last=table.getByRole('columnheader',{name:'USDCAD',exact:true});
     const lastBox=await last.boundingBox();assert.ok(lastBox.x+lastBox.width<=frame.right+2,'last column reachable');
     const style=await label.evaluate(el=>getComputedStyle(el).backgroundColor);
     assert.match(style,/^rgb\(/,'row label has an opaque background');
     assert.equal(style,theme==='dark'?'rgb(16, 18, 18)':'rgb(255, 255, 255)');
    }else assert.equal(first.max,0);
    assert.equal(await table.getByRole('row').nth(1).locator('td').nth(1).textContent(),'-0.52');
    await page.getByLabel('Daily observations').selectOption('30');
    await region.getByRole('table',{name:'30 daily returns'}).waitFor();
    assert.equal(requests,2);
    assert.deepEqual(errors,[]);
    console.log(width,theme,'matrix readable and window selection preserved');
   } finally { await context.close(); }
  }
 } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
