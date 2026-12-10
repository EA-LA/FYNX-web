'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'), target='https://www.fynxfinanceworld.com/tools/debt-payoff.html';
const html=fs.readFileSync(path.join(root,'tools','debt-payoff.html'),'utf8')
 .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,s=>s.includes('function calculatePayoff()')?s:'');
(async()=>{
 const browser=await chromium.launch(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{});
 try{for(const width of [1365,1024,901,390,320]){
  const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,locale:'en-US',serviceWorkers:'block',acceptDownloads:true});
  try{
   await ctx.routeWebSocket('**/*',s=>s.close());
   await ctx.route('**/*',r=>{
    const u=new URL(r.request().url()),relative=u.pathname.slice(1);
    if(u.href===target)return r.fulfill({body:html,contentType:'text/html'});
    if(u.origin===new URL(target).origin&&/^assets\/[\w/.-]+\.css$/.test(relative)&&fs.existsSync(path.join(root,relative)))return r.fulfill({contentType:'text/css',path:path.join(root,relative)});
    return r.abort();
   });
   const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(4000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(target);
   for(const [id,value] of Object.entries({loanAmount:'1250',interestRate:'0',monthlyPayment:'100'}))await page.locator('#'+id).fill(value);
   const calculate=page.locator('#calculateBtn');
   if(width<500)await calculate.tap();else await calculate.press('Enter');
   const details=page.getByText('Year-by-year payoff breakdown',{exact:true});
   assert.equal(await details.evaluate(e=>e.parentElement.open),false);
   if(width<500)await details.tap();else await details.press('Enter');
   const table=page.getByRole('table',{name:'Yearly payoff breakdown'});
   assert.deepEqual(await table.locator('tbody tr').evaluateAll(rr=>rr.map(r=>Array.from(r.cells,c=>c.textContent))),[
    ['Year 1 · months 1–12','$1,200.00','$1,200.00','$0.00','$50.00'],
    ['Year 2 · month 13','$50.00','$50.00','$0.00','$0.00']
   ]);
   const region=page.getByRole('region',{name:'Yearly payoff breakdown'});
   if(width<500){
    await region.focus();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.querySelector('#payoffYears .table-wrap').scrollLeft>0);
    assert.ok(await region.evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
   }
   const exportMonthly=async()=>{
    const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/download.*csv/i}).click()]);
    return fs.readFileSync(await file.path(),'utf8');
   };
   const csv=await exportMonthly(),rows=csv.trim().split(/\r?\n/);
   assert.equal(rows.length,14);assert.equal(rows[13],'13,50.00,0.00,50.00,50.00,0.00');
   await details.click();assert.equal(await exportMonthly(),csv);
   await page.locator('#monthlyPayment').fill('110');
   assert.equal(await details.isHidden(),true);
   assert.equal(await page.locator('#payoffYearsBody tr').count(),0);
   // Large, valid payoff amounts must remain readable at normal and enlarged root text sizes.
   for(const [id,value] of Object.entries({loanAmount:'12345678.90',interestRate:'0',monthlyPayment:'12345678.90'}))await page.locator('#'+id).fill(value);
   if(width<500)await calculate.tap();else await calculate.press('Enter');
   assert.equal(await page.locator('#totalPaidValue').textContent(),'$12,345,678.90');
   for(const fontSize of [16,32]){
    await page.evaluate(size=>{document.documentElement.style.fontSize=size+'px'},fontSize);
    const overflow=await page.locator('.results-grid .metric').evaluateAll(cards=>cards.flatMap(card=>{
     const bounds=card.getBoundingClientRect();
     return Array.from(card.children).filter(el=>{
      const range=document.createRange();range.selectNodeContents(el);
      return Array.from(range.getClientRects()).some(rect=>rect.left<bounds.left-1||rect.right>bounds.right+1);
     }).map(el=>el.id||el.textContent);
    }));
    assert.deepEqual(overflow,[],`Payoff result text overflow at ${width}px / ${fontSize}px root`);
   }
   assert.deepEqual(errors,[]);console.log(width,'passed');
  }finally{await ctx.close();}
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
