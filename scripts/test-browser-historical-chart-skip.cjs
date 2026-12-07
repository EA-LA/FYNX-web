'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://www.fynxfinanceworld.com';
const html=fs.readFileSync(path.join(root,'markets/historical-data.html'),'utf8');
const executablePath=process.env.FYNX_CHROMIUM_PATH||['/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>fs.existsSync(p));
let browser;
before(async()=>{browser=await chromium.launch(executablePath?{executablePath}:{});});
after(async()=>{await browser?.close();});
for(const [width,js,routePath] of [[1365,true,'/markets/historical-data'],[390,true,'/markets/historical-data'],[320,false,'/markets/historical-data.html']]){
 test(`skip embedded chart at ${width}px, JavaScript ${js?'on':'off'}`,async()=>{
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,javaScriptEnabled:js,serviceWorkers:'block'});
  try{
   const page=await ctx.newPage(),requests=[],errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await ctx.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.hostname==='s3.tradingview.com'){
     requests.push(u.pathname);
     return route.fulfill({contentType:'text/javascript',body:`const f=document.createElement('iframe'); f.srcdoc='<button>Fixture chart control</button>'; f.title='Fixture chart'; document.currentScript.parentNode.append(f);`});
    }
    if(u.origin!==origin)return route.abort();
    if(u.pathname===routePath)return route.fulfill({body:html,contentType:'text/html'});
    const file=path.join(root,u.pathname);
    if(u.pathname.startsWith('/assets/')&&(u.pathname.endsWith('.css')||u.pathname.endsWith('/tradingview-fit.js'))&&fs.existsSync(file))
     return route.fulfill({body:fs.readFileSync(file),contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript'});
    return route.abort();
   });
   await page.goto(origin+routePath+(js?'?market=btcusd&period=1m':''));
   const chart=page.getByRole('region',{name:'Historical Chart'});
   const jump=chart.getByRole('link',{name:'Skip chart to related research'});
   if(js){
    await chart.locator('iframe').waitFor();
    assert.match(await page.locator('#histResult').innerText(),/1 Month view for BTC\/USD/);
   }
   if(width===390)await jump.tap();else {await jump.focus();await page.keyboard.press('Enter');}
   assert.equal(new URL(page.url()).hash,'#histRelated');
   const target=page.getByRole('group',{name:'Related market research'});
   assert.equal(await target.evaluate(el=>el===document.activeElement),true);
   const withinViewport=await target.evaluate(el=>{
    const y=el.querySelector('h2').getBoundingClientRect().top;
    const header=document.querySelector('header').getBoundingClientRect();
    return y>=Math.max(0,header.bottom)-2&&y<innerHeight;
   });
   assert.ok(withinViewport,'target heading is visible below the sticky header');
   await page.keyboard.press('Tab');
   assert.match(await page.locator(':focus').innerText(),/CFTC Commitments of Traders/);
   assert.equal(requests.length,js?1:0,'skip does not reload the embed');
   if(js){
    await page.getByLabel('Market',{exact:true}).selectOption('Gold');
    await page.getByRole('button',{name:'Show chart'}).click();
    await page.waitForFunction(()=>document.getElementById('histResult').textContent.includes('1 Month view for Gold'));
    assert.equal(requests.length,2,'applied market still reloads the embed');
    assert.equal(await jump.isVisible(),true);
   }
   assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
 });
}
