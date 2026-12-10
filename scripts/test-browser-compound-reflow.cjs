'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://compound.test';
const html=fs.readFileSync(path.join(root,'tools/compound.html'),'utf8')
 .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>tag.includes('function calculateCompound()')||tag.includes('/assets/js/compound-fee-comparison.js')?tag:'');
(async()=>{
 const browser=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try{
  for(const width of [1365, 980, 390, 320]){
   const ctx=await browser.newContext({viewport:{width,height:920},hasTouch:width===390,serviceWorkers:'block'});
   try{
    await ctx.routeWebSocket('**/*',s=>s.close());
    await ctx.route('**/*',r=>{
     const u=new URL(r.request().url()),relative=u.pathname.slice(1);
     if(u.origin!==origin)return r.abort();
     if(u.pathname==='/tools/compound')return r.fulfill({body:html,contentType:'text/html'});
     if((/^assets\/[\w/.-]+\.css$/.test(relative)||relative==='assets/js/compound-fee-comparison.js')&&fs.existsSync(path.join(root,relative)))return r.fulfill({path:path.join(root,relative)});
     return r.abort();
    });
    const page=await ctx.newPage();page.setDefaultTimeout(4000);
    await page.goto(origin+'/tools/compound');
    const input=async params=>{for(const [id,value] of Object.entries(params))await page.locator('#'+id).fill(value);};
    const calc=page.locator('#calculateBtn');
    const calculate=()=>width===390?calc.tap():calc.press('Enter');
    await input({startingBalance:'123456789.12',monthlyDeposit:'0',annualRate:'0',years:'1'});
    await calculate();
    assert.equal(await page.locator('#endingBalance').textContent(),'$123,456,789.12');
    await page.locator('#alternateReturnRate').fill('10');
    assert.match(await page.locator('#alternateReturnResult').textContent(),/higher|more|above/i);
    const download=async()=>{
     const [f]=await Promise.all([page.waitForEvent('download'),page.locator('#downloadCompoundCsv').click()]);
     return fs.readFileSync(await f.path(),'utf8');
    };
    const csv=await download();
    assert.match(csv,/1,123456789\.12,0\.00,0\.00,123456789\.12,Flat/);
    if(width===1365)assert.equal(await page.locator(".results-grid").evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length),2);
    const boundsCheck=await page.evaluate(async()=>{
      const fail=[];
      for(const size of [16,32]){
       document.documentElement.style.fontSize=size+'px';
       await new Promise(requestAnimationFrame);
       for(const el of document.querySelectorAll('.results-grid .metric > *, #alternateReturnResult, #summaryText')){
        const b=(el.closest('.metric,.goal-box,.panel')||el).getBoundingClientRect();
        const range=document.createRange();range.selectNodeContents(el);
        if([...range.getClientRects()].some(r=>r.left<b.left-1||r.right>b.right+1||r.right>innerWidth+1))fail.push([size,el.id||el.className]);
       }
      }
      return fail;
    });
    assert.deepEqual(boundsCheck,[], 'Projection details must fit their cards at width '+width);
    assert.equal(await download(),csv);
    const table=page.getByRole('region',{name:'Yearly projection schedule'});
    assert.equal(await table.getAttribute('tabindex'),'0');
    if(width<500){
     await table.focus();await page.keyboard.press('ArrowRight');
     await page.waitForFunction(()=>document.querySelector('.table-wrap').scrollLeft>0);
    }
    console.log('PASS',width);
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
