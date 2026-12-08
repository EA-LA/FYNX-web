'use strict';
// Local browser regression; run with Playwright Chromium or set FYNX_CHROMIUM_PATH.
const {chromium}=require('playwright'),{test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets=new Set(['/assets/site-design.css','/assets/css/mobile-fixes.css','/assets/css/api-calculator-pilot.css',
 '/assets/js/calculator-decimal-input.js','/assets/js/risk-reward-costs.js','/assets/vendor/decimal.js']);
for(const [width,enlarged,wideValues] of [[1365,false,false],[768,false,true],[390,false,true],[320,false,true],[320,true,true],[390,true,false]]) test(`risk/reward results fit at ${width}px (larger text: ${enlarged}; long prices: ${wideValues})`,async()=>{
 const browser=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH,args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!=='https://fixture.test')return r.abort();
   if(u.pathname==='/tools/risk-reward')return r.fulfill({contentType:'text/html',path:path.join(root,'tools/risk-reward.html')});
   if(assets.has(u.pathname))return r.fulfill({path:path.join(root,u.pathname)});
   return r.fulfill({status:404,body:''});
  });
  await page.goto('https://fixture.test/tools/risk-reward');
  if(enlarged)await page.addStyleTag({content:'#resultsBox .v, #resultsBox .rrBadge {font-size:28px !important} #resultsBox .k,#resultsBox small {font-size:18px !important}'});
  const values=wideValues?{entry:'987654320000000000000.00000001',sl:'987654310000000000000.00000001',tp:'987654350000000000000.00000001'}:{entry:'1.10000',sl:'1.09000',tp:'1.12000'};
  for(const [id,value] of Object.entries(values))await page.locator('#'+id).fill(value);
  await page.locator('#calcBtn').click();
  assert.equal(await page.locator('#rrOut').textContent(),wideValues?'3.00':'2.00');
  assert.equal(await page.locator('#entryOut').textContent(),Number(values.entry).toFixed(wideValues?8:5));
  const measures=await page.locator('#resultsBox :is(.kv,.rrHighlight)').evaluateAll(rows=>rows.map(row=>{
   const [label,value]=row.children,r=row.getBoundingClientRect(),a=label.getBoundingClientRect(),b=value.getBoundingClientRect();
   const boxEps=1;
   return {value:value.textContent,inside:b.right<=Math.min(r.right,innerWidth)+boxEps&&b.left>=r.left-boxEps,
    separate:a.right<=b.left+boxEps||a.bottom<=b.top+boxEps||b.bottom<=a.top+boxEps,
    textFits:value.scrollWidth<=value.clientWidth+boxEps&&label.scrollWidth<=label.clientWidth+boxEps,
    sameRow:Math.abs(a.top-b.top)<30};
  }));
  assert.deepEqual(measures.filter(x=>!x.inside||!x.separate||!x.textFits),[]);
  if(width===1365)assert.ok(measures.every(x=>x.sameRow),'ordinary desktop results stay side-by-side');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
