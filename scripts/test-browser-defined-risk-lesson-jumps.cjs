'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const origin='https://www.fynxfinanceworld.com';
const lesson='/learn/lessons/options/defined-risk-strategies';
const assets=new Set([
 '/assets/funded-system.css','/assets/site-design.css','/assets/discovery.css','/assets/css/lesson-tool.css',
 '/assets/css/company-products.css','/assets/js/site-theme-init.js','/assets/js/vertical-spread.js','/assets/js/discovery.js'
]);
const targets=[
 ['Understand the combined position','section-1','region','Understand the combined position'],
 ['Check the cash flows and leg handling','section-2','region','Check the cash flows and leg handling'],
 ['Worked example','example','region','Put the idea into numbers'],
 ['Try the numbers','vsBox','form','Vertical spread payoff at expiration'],
 ['Practice','practice','region','Try it in your research']
];
(async()=>{
 const browser=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try{
  for(const [width,js] of [[1365,true],[390,true],[320,false]]){
   const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,javaScriptEnabled:js,reducedMotion:'reduce',serviceWorkers:'block'});
   try{
    await ctx.routeWebSocket('**/*',socket=>socket.close());
    await ctx.route('**/*',route=>{
     const u=new URL(route.request().url());
     if(u.origin!==origin)return route.abort();
     if(u.pathname===lesson)return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(root,lesson+'.html'))});
     if(!assets.has(u.pathname))return route.abort();
     return route.fulfill({contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(root,u.pathname))});
    });
    const page=await ctx.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
    const u=origin+lesson;
    await page.goto(u);
    const toc=page.getByRole('navigation',{name:'On this page'});
    for(const [label,id,role,name] of targets){
     const link=toc.getByRole('link',{name:label,exact:true});
     if(width===390)await link.tap();
     else{await link.focus();await page.keyboard.press('Enter');}
     assert.equal(new URL(page.url()).hash,'#'+id);
     const target=page.locator('#'+id);
     assert.equal(await target.getByRole('heading',{name,exact:true}).count(),1);
     if(id==='vsBox'){
      assert.equal(await page.evaluate(()=>document.activeElement.id),id,`keyboard or touch focus: ${label}, ${width}px`);
      assert.equal(await page.getByRole(role,{name,exact:true}).count(),1);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Lesson example');
      if(js){
       const result=page.locator('#vsResult');
       assert.match(await result.textContent(),/102/);
       await page.getByRole('button',{name:'Bull put credit'}).click();
       assert.match(await result.textContent(),/98\.52/);
      }
     }
    }
    await page.goto(u+'#vsBox');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'vsBox');
    assert.deepEqual(errors,[]);
    console.log(width,js?'JavaScript':'no JavaScript','lesson jumps passed');
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
