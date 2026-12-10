'use strict';
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({chromium} = require('playwright')); } catch { ({chromium} = require('playwright-core')); }
const root = path.resolve(__dirname, '..');
const site = 'https://www.fynxfinanceworld.com';
const endpoint = 'https://us-central1-fynx-c7a28.cloudfunctions.net';
const indicator = 'NY.GDP.MKTP.KD.ZG';
const rows = [{country:'USA',indicator,year:2025,value:3.1},
  {country:'GBR',indicator,year:2025,value:0.7},{country:'AUS',indicator,year:2024,value:2.4}];
const documentPath = '/tools/economic-indicators-heatmap';
const types = {'.css':'text/css','.html':'text/html','.js':'text/javascript'};
let browser;
before(async () => {browser = await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH || undefined});});
after(async () => {await browser?.close();});

async function boot(width, unavailable=false, javaScriptEnabled=true) {
  const ctx = await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,
    serviceWorkers:'block',acceptDownloads:true,javaScriptEnabled});
  const page = await ctx.newPage(), requests = [];
  page.setDefaultTimeout(5000);
  await ctx.route('**/*', async route => {
    const req=route.request(), url = new URL(req.url());
    if(req.method()!=='GET') return route.abort();
    if(url.origin===endpoint&&url.pathname==='/webMacroData'){
      requests.push(url.searchParams.get('kind'));
      return route.fulfill({status:unavailable?503:200,json:{rows,cacheStatus:'fresh',fetchedAt:'2026-12-06T01:00:00Z'},
        headers:{'access-control-allow-origin':'*'}});
    }
    if(url.origin!==site) return route.abort();
    const f = url.pathname === documentPath ? 'tools/economic-indicators-heatmap.html' : url.pathname.slice(1);
    const file = path.join(root, f), type = types[path.extname(f)];
    if(type&&fs.existsSync(file)) return route.fulfill({path:file,contentType:type});
    return route.abort();
  });
  await page.goto(site + documentPath);
  return {ctx,page,requests};
}
for (const width of [1365, 320]) {
  test('same-year comparison is reachable through its jump link at '+width, async () => {
    const {ctx,page,requests} = await boot(width);
    try {
      await page.locator('#macroStatus').getByText(/Retrieved /).waitFor();
      const jump=page.getByRole('link',{name:'Jump to same-year comparison'});
      const heading=page.getByRole('heading',{name:'Compare economies in the same year'});
      await jump.waitFor();
      await page.getByRole('button',{name:'Check data'}).focus();
      await page.keyboard.press('Tab');
      assert.equal(await jump.evaluate(e=>document.activeElement===e),true);
      if (width===320) {
        await page.addStyleTag({content:'.macro-year-jump{font-size:200%!important}'});
        assert.ok(await jump.evaluate(e=>e.getBoundingClientRect().height>=44&&e.scrollWidth<=e.clientWidth+1));
        await jump.tap();
      } else await page.keyboard.press('Enter');
      assert.equal(new URL(page.url()).hash,'#macroYearCompareTitle');
      assert.equal(await heading.evaluate(e=>document.activeElement===e),true);
      assert.ok(await heading.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}));
      await page.keyboard.press('Tab');
      assert.equal(await page.getByLabel('Indicator',{exact:true}).evaluate(e=>document.activeElement===e),true);
      await page.getByLabel('Available observation year').selectOption('2025');
      const table=page.getByRole('table',{name:/Real GDP growth.*2025/});
      assert.deepEqual(await table.getByRole('rowheader').allTextContents(),['United States','United Kingdom']);
      const download=page.waitForEvent('download');
      await page.getByRole('button',{name:'Download comparison CSV'}).click();
      const file=await download;
      assert.equal(file.suggestedFilename(),'fynx-indicators-ny.gdp.mktp.kd.zg-2025.csv');
      const csv=fs.readFileSync(await file.path(),'utf8');
      assert.match(csv,/United States,NY\.GDP\.MKTP\.KD\.ZG,2025,3\.1,/);
      assert.doesNotMatch(csv,/Australia/);
      assert.deepEqual(requests,['indicators']);
    } finally {await ctx.close();}
  });
}
test('jump remains hidden when comparison data never loads, including with JavaScript disabled', async () => {
  for (const enabled of [true,false]){
    const {ctx,page,requests}=await boot(390,true,enabled);
    try{
      if(enabled) await page.locator('#macroStatus').getByText(/Published data is temporarily unavailable/).waitFor();
      assert.equal(await page.getByRole('link',{name:'Jump to same-year comparison'}).count(),0);
      assert.equal(await page.getByRole('heading',{name:'Compare economies in the same year'}).count(),0);
      assert.equal(requests.length,enabled?1:0);
    }finally{await ctx.close();}
  }
});
