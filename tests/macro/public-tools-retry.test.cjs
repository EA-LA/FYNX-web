'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/macro-data.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

const cases = [
  ['rates', 'interest-rates', [
    { area: 'US', value: 4, observationDate: '2026-11-26' },
    { area: 'XM', value: 2, observationDate: '2026-11-26' }
  ], '4.00%'],
  ['indicators', 'economic-indicators-heatmap', [
    { country: 'USA', indicator: 'NY.GDP.MKTP.KD.ZG', value: 2.25, year: 2025 }
  ], '2.25%']
];

for (const [kind, page, rows, expectedFigure] of cases) {
  test(`${kind}: first failure stays visible through search and a retry keeps its control available`, async () => {
    const filename = path.join(root, 'tools', page + '.html');
    const dom = new JSDOM(fs.readFileSync(filename, 'utf8'), {
      url: 'https://test.invalid/tools/' + page + '.html', runScripts: 'outside-only'
    });
    try {
      const requests = [];
      const { document, Event } = dom.window;
      dom.window.AbortSignal.timeout = () => new dom.window.AbortController().signal;
      dom.window.fetch = url => new Promise(resolve => requests.push({ url, resolve }));
      dom.window.eval(source);
      assert.equal(requests.length, 1);
      assert.equal(new URL(requests[0].url).searchParams.get('kind'), kind);

      const search = document.querySelector('#macroSearch');
      const cards = document.querySelector('#macroRows');
      const status = document.querySelector('#macroStatus');
      const refresh = document.querySelector('#refreshData');
      requests[0].resolve({ ok: false });
      await flush();
      assert.equal(cards.textContent, 'Data unavailable');
      assert.equal(cards.getAttribute('aria-busy'), 'false');

      search.value = 'USD';
      search.dispatchEvent(new Event('input'));
      assert.equal(cards.textContent, 'Data unavailable');
      refresh.focus();
      refresh.click();
      assert.equal(document.activeElement, refresh);
      assert.equal(refresh.disabled, false);
      assert.equal(refresh.getAttribute('aria-disabled'), 'true');
      assert.equal(cards.getAttribute('aria-busy'), 'true');
      refresh.click();
      assert.equal(requests.length, 2);

      requests[1].resolve({ ok: true, json: async () => ({ rows, fetchedAt: '2026-11-26T16:00:00Z' }) });
      await flush();
      assert.equal(refresh.hasAttribute('aria-disabled'), false);
      assert.equal(cards.getAttribute('aria-busy'), 'false');
      assert.deepEqual([...cards.querySelectorAll('h2')].map(h => h.textContent), ['United States']);
      assert(cards.textContent.includes(expectedFigure));
      if (kind === 'rates') assert.equal(document.querySelector('#rateDifference').textContent, '2.000 percentage points');

      refresh.click();
      assert.equal(requests.length, 3);
      requests[2].resolve({ ok: false });
      await flush();
      assert.match(status.textContent, /^Refresh failed/);
      assert(cards.textContent.includes(expectedFigure));
      assert.equal(search.value, 'USD');
      assert.equal(refresh.hasAttribute('aria-disabled'), false);
      assert.equal(cards.getAttribute('aria-busy'), 'false');
    } finally {
      dom.window.close();
    }
  });
}

const gdp='NY.GDP.MKTP.KD.ZG', cpi='FP.CPI.TOTL.ZG';
const indicator=(country,value,year,metric=gdp)=>({country,indicator:metric,value,year});
const mixed=[
  indicator('USA',2.3,'2025'),indicator('CAN',0,2025),indicator('JPN',-1e-9,'2025'),
  indicator('AUS',6,'2024'),indicator('AUS',7,'2025'),indicator('AUS',8,'2025'),
  indicator('NZL',null,'2025'),indicator('NZL',4,'2024'),indicator('GBR',99,undefined),
  indicator('CHE',5,'2024'),indicator('EMU',1.4,'2024',cpi)
];
async function indicatorApp(t,transform=x=>x,failFirst=false){
  const file=path.join(root,'tools/economic-indicators-heatmap.html');
  const dom=new JSDOM(transform(fs.readFileSync(file,'utf8')),{url:'https://test.invalid',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,id=name=>d.getElementById(name);
  w.AbortSignal.timeout=()=>new w.AbortController().signal;
  let data=mixed,fail=failFirst,stale=false,requests=0;
  w.fetch=async ()=>{
    requests++;
    return fail?{ok:false}:{ok:true,json:async()=>({rows:data,fetchedAt:'2026-11-26T16:00:00Z',cacheStatus:stale?'stale':'fresh'})};
  };
  const change=(idValue,value)=>{const el=id(idValue);el.value=value;el.dispatchEvent(new w.Event('change'));};
  const refresh=async()=>{id('refreshData').click();await flush();};
  w.eval(source);await flush();
  return {w,id,change,refresh,get requests(){return requests;},replace(rows,cacheStale=false){data=rows;fail=false;stale=cacheStale;},fail(){fail=true;}};
}

test('available years compare latest only, preserve signed finite observations, leave search cards independent',async t=>{
  const app=await indicatorApp(t);
  const {id,change}=app;
  const status=id('macroCompareStatus'),table=id('macroCompareTable'),year=id('macroCompareYear');
  assert.equal(year.value,'');
  assert.equal(table.hidden,true);
  assert.deepEqual([...year.options].map(o=>o.value),['','2025','2024']);
  change('macroCompareYear','2025');
  assert.equal(id('macroCompareCaption').textContent,'Real GDP growth · 2025 · highest value first');
  const tableRows=()=>[...id('macroCompareRows').rows].map(r=>[...r.cells].map(c=>c.textContent));
  assert.deepEqual(tableRows(),[['United States','2.3%'],['Canada','0%'],['Japan','-1e-9%']]);
  assert.match(status.textContent,/3 of 8.*2025/);
  change('macroCompareYear','2024');
  assert.deepEqual(tableRows(),[['Switzerland','5%']]);
  change('macroCompareMetric',cpi);
  assert.equal(table.hidden,true);
  assert.equal(year.value,'');
  change('macroCompareYear','2024');
  assert.deepEqual(tableRows(),[['Euro area','1.4%']]);
  assert.equal(app.requests,1);
  assert.equal(id('macroRows').querySelectorAll('article').length,8);
});

test('comparison retains honestly labeled rows during failures and clears a year unavailable after refresh',async t=>{
  const app=await indicatorApp(t);
  const {id,change}=app;
  const status=id('macroCompareStatus'),table=id('macroCompareTable'),year=id('macroCompareYear');
  change('macroCompareYear','2025');
  const before=table.textContent;
  app.fail();await app.refresh();
  assert.equal(table.textContent,before);
  assert.match(status.textContent,/previously retrieved/);
  app.replace(mixed,true);await app.refresh();
  assert.equal(year.value,'2025');
  assert.match(status.textContent,/previously retrieved/);
  app.replace([indicator('USA',0,'2024')]);await app.refresh();
  assert.equal(year.value,'');
  assert.equal(table.hidden,true);
  assert.equal(id('macroCompareRows').childElementCount,0);
  assert.match(status.textContent,/selected year is no longer available/);
  assert.doesNotMatch(status.textContent,/previously retrieved/);
  change('macroCompareYear','2024');
  assert.equal(table.hidden,false);
  assert.match(table.textContent,/United States0%/);
  assert.equal(app.requests,4);
});

test('first-load failure or older markup leaves the original indicator cards and fetch flow intact',async t=>{
  const app=await indicatorApp(t,x=>x,true);
  assert.equal(app.id('macroYearCompare').hidden,true);
  assert.match(app.id('macroStatus').textContent,/temporarily unavailable/);
  app.replace(mixed);await app.refresh();
  assert.equal(app.id('macroYearCompare').hidden,false);
  const old=await indicatorApp(t,x=>x.replace(/<section class="macro-section macro-year-compare"[^]*?<\/section>/,''));
  assert.equal(old.id('macroYearCompare'),null);
  assert.equal(old.id('macroRows').querySelectorAll('article').length,8);
  assert.equal(old.requests,1);
});

test('indicator cards and comparisons agree on latest unambiguous numerical observations', async t=>{
  const app=await indicatorApp(t);
  app.replace([
    indicator('USA',7,'2024'),indicator('USA',2.3,'2025'),indicator('USA',2.3,2025),
    indicator('CAN',0,'2025'),indicator('CAN',42,'9999'),
    indicator('AUS',6,'2024'),indicator('AUS',7,'2025'),indicator('AUS',8,2025),
    indicator('NZL',4,'2024'),indicator('NZL',null,'2025'),
    indicator('GBR',99,undefined),indicator('JPN',-0.75,2025),
    indicator('CHE',null,2025,cpi),indicator('EMU',1.4,2025,cpi)
  ]);
  await app.refresh();
  const rows=app.id('macroRows');
  const figure=(name,index=0)=>[...rows.querySelectorAll('article')]
    .find(card=>card.querySelector('h2').textContent===name).querySelectorAll('dd')[index].textContent;
  assert.equal(figure('United States'),'2.30%Year 2025');
  assert.equal(figure('Canada'),'0.00%Year 2025');
  assert.equal(figure('Japan'),'-0.75%Year 2025');
  for(const name of ['Australia','New Zealand','United Kingdom'])assert.equal(figure(name),'UnavailableNo usable observation');
  app.change('macroCompareYear','2025');
  assert.deepEqual([...app.id('macroCompareRows').rows].map(row=>row.cells[0].textContent),['United States','Canada','Japan']);
  assert.equal(figure('Euro area',1),'1.40%Year 2025');
  assert.equal(figure('Switzerland',1),'UnavailableNo usable observation');
  const search=app.id('macroSearch');search.value='CAD';search.dispatchEvent(new search.ownerDocument.defaultView.Event('input'));
  assert.equal(rows.querySelectorAll('article').length,1);
  assert.equal(figure('Canada'),'0.00%Year 2025');
  assert.equal(app.id('macroCompareRows').rows.length,3);
  assert.equal(app.requests,2);
});

test('CSV exports the selected year and indicator, exact signed values, and snapshot provenance with no new request', async t=>{
  const app=await indicatorApp(t), {w,id,change}=app, files=[], names=[];
  w.Blob=Blob;
  w.URL.createObjectURL=blob=>(files.push(blob),'blob:fixture');
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){names.push(this.download);};
  const button=id('macroCompareDownload');
  assert.equal(button.disabled,true);
  button.click();assert.equal(files.length,0);
  change('macroCompareYear','2025');
  assert.equal(button.disabled,false);
  button.click();
  assert.equal(names[0],'fynx-indicators-ny.gdp.mktp.kd.zg-2025.csv');
  assert.equal(await files[0].text(),[
    'Economy,Indicator code,Observation year,Value (%),Source,Snapshot retrieved (UTC),Snapshot status',
    'United States,NY.GDP.MKTP.KD.ZG,2025,2.3,World Bank WDI,2026-11-26T16:00:00.000Z,Latest retrieved',
    'Canada,NY.GDP.MKTP.KD.ZG,2025,0,World Bank WDI,2026-11-26T16:00:00.000Z,Latest retrieved',
    'Japan,NY.GDP.MKTP.KD.ZG,2025,-1e-9,World Bank WDI,2026-11-26T16:00:00.000Z,Latest retrieved',''
  ].join('\r\n'));
  assert.equal(app.requests,1);
  assert.match(id('macroCompareDownloadStatus').textContent,/CSV requested/);

  app.fail();await app.refresh();button.click();
  assert.match(await files[1].text(),/Previously retrieved/);
  change('macroCompareMetric',cpi);
  assert.equal(id('macroCompareDownloadStatus').textContent,'');
  assert.equal(button.disabled,true);
  change('macroCompareYear','2024');button.click();
  assert.match(await files[2].text(),/Euro area,FP.CPI.TOTL.ZG,2024,1.4,/);
  assert.doesNotMatch(await files[2].text(),/United States/);
  app.replace([indicator('EMU',3,'2025',cpi)]);await app.refresh();
  assert.equal(button.disabled,true);
  button.click();assert.equal(files.length,3);
  change('macroCompareYear','2025');
  w.URL.createObjectURL=()=>{throw Error('Fixture download blocked');};
  button.click();
  assert.match(id('macroCompareDownloadStatus').textContent,/could not start/);
});
