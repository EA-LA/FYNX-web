'use strict';
// Local fixture-only browser acceptance. No publisher, account or provider calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const {createServer} = require('./serve-static-preview.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'output/playwright/reader-revision');
const id = 'a'.repeat(64), now = Date.parse('2026-11-02T18:00:00Z');
const original = {
  id, title:'Fixture company reports quarterly results', source:'Fixture Publisher',
  sourceUrl:'https://publisher.example/news/quarterly-results',
  publishedAt:new Date(now-3600000).toISOString(), preparedAt:new Date(now-60000).toISOString(),
  updatedAt:new Date(now-60000).toISOString(), edition:'us', category:'finance',
  coverageLevel:'source-text', coverageNote:'Fixture source text was reviewed.',
  summary:'The fixture company reported higher quarterly revenue.',
  keyPoints:[{text:'Revenue rose in the reported quarter.', evidence:'Quarterly revenue increased from the previous year.'}],
  numbers:[], context:[], questions:[], terms:[], related:[], sources:[],
  method:'source-backed-extractive', isCurrent:true
};
(async()=>{
  const server = createServer({root});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:'+server.address().port;
  const browser = await chromium.launch({headless:true,...(process.env.FYNX_CHROMIUM_PATH?{executablePath:process.env.FYNX_CHROMIUM_PATH}:{channel:'chrome'})});
  const results=[];
  fs.mkdirSync(output,{recursive:true});
  try {
    for(const width of [1440,390]){
      const context=await browser.newContext({viewport:{width,height:900}}),errors=[];
      await context.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!==base)return route.abort();
        // Exercise the actual reader and layout, with deterministic data and no
        // unrelated account/bootstrap scripts or remote service requests.
        if(url.pathname.endsWith('.js')&&url.pathname!=='/assets/js/news-reader.js')return route.fulfill({contentType:'application/javascript',body:''});
        return route.continue();
      });
      await context.addInitScript(({now,original})=>{
        window.readerFixture={now,next:original,calls:[],intervals:[],failure:false};
        Date.now=()=>window.readerFixture.now;
        window.setInterval=(fn,ms)=>{window.readerFixture.intervals.push({fn,ms});return window.readerFixture.intervals.length;};
        window.clearInterval=()=>{};
        window.FynxEdition={get:()=> 'us',editions:[{id:'us',label:'US'}]};
        window.FYNXNewsReaderData={getCachedArticle:()=>null,loadArticle:async options=>{
          const f=window.readerFixture;f.calls.push(options);
          if(f.failure)throw Error('Fixture source unavailable');return f.next;
        }};
      },{now,original});
      const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
      const response=await page.goto(base+'/news/article'+(width===1440?'.html':'')+'?id='+id+'&edition=us&category=finance',{waitUntil:'load'});
      assert.equal(response.status(),200);
      assert.equal(new URL(page.url()).pathname,'/news/article');
      assert.equal(new URL(page.url()).searchParams.get('id'),id);
      await page.locator('[data-reader-title]').filter({hasText:original.title}).waitFor();
      const detail=page.locator('[data-reader-points] summary'),refresh=page.locator('[data-reader-refresh]');
      await detail.click();
      await page.evaluate(()=>{
        const f=window.readerFixture;f.detail=document.querySelector('[data-reader-points] summary');
        f.summary=document.querySelector('[data-reader-summary]');f.summaryText=f.summary.textContent;
      });
      const assertReading=async(focused=true)=>{
        const state=await page.evaluate(()=>{
          const f=window.readerFixture;return {
            sameDetail:document.querySelector('[data-reader-points] summary')===f.detail,
            sameSummary:document.querySelector('[data-reader-summary]')===f.summary,
            sameText:f.summary.textContent===f.summaryText,open:f.detail.parentElement.open,
            focused:document.activeElement===f.detail
          };
        });
        for(const key of ['sameDetail','sameSummary','sameText','open'])assert.equal(state[key],true,key);
        if(focused)assert.equal(state.focused,true,'Reader focus is preserved');
      };
      await page.evaluate(()=>{
        const f=window.readerFixture;f.next={...f.next,summary:'An interim source revision.'};
        f.intervals.find(x=>x.ms===300000).fn();
      });
      await refresh.filter({hasText:'Read updated brief'}).waitFor();await assertReading();
      await page.evaluate(original=>{
        const f=window.readerFixture;f.next=original;f.now+=300001;
        document.dispatchEvent(new Event('visibilitychange'));
      },original);
      await refresh.filter({hasText:'Check for updates'}).waitFor({state:'attached'});await assertReading();
      assert.equal(await refresh.isVisible(),false,'Unchanged briefs retain the existing automatic-refresh presentation');
      assert.doesNotMatch(await page.locator('[data-reader-status]').textContent(),/updated brief is available/);
      await page.screenshot({path:path.join(output,'withdrawn-'+width+'.png'),fullPage:true});
      const calls=await page.evaluate(()=>window.readerFixture.calls.length);
      // The shared presentation hides manual refresh when there is no revision;
      // exercise its existing handler without changing that site-wide policy.
      await refresh.dispatchEvent('click');await page.waitForFunction(count=>window.readerFixture.calls.length>count,calls);
      assert.equal(await page.evaluate(()=>window.readerFixture.calls.at(-1).force),true);await assertReading(false);
      await page.evaluate(()=>{const f=window.readerFixture;f.failure=true;f.intervals.find(x=>x.ms===300000).fn();});
      await page.locator('[data-reader-status]').filter({hasText:'could not be refreshed'}).waitFor();await assertReading(false);
      assert.match(await refresh.textContent(),/Check for updates/);
      await page.evaluate(()=>{const f=window.readerFixture;f.failure=false;f.next={...f.next,summary:'A later verified source correction.'};f.intervals.find(x=>x.ms===300000).fn();});
      await refresh.filter({hasText:'Read updated brief'}).waitFor();await assertReading(false);
      await refresh.click();await page.locator('[data-reader-summary]').filter({hasText:'A later verified source correction.'}).waitFor();
      assert.match(await refresh.textContent(),/Check for updates/);
      assert.deepEqual(errors,[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow');
      results.push({width,legacyBookmark:width===1440,withdrawal:true,readingStatePreserved:true,forcedRefresh:true,failedRefresh:true,laterCorrection:true,consoleErrors:errors});
      await context.close();
    }
    fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2)+'\n');
    console.log('Reader revision browser acceptance passed at desktop and mobile widths.');
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
