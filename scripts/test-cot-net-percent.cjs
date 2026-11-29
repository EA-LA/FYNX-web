'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const date = '2026-08-04T00:00:00.000';
const fixture = [
  ['EURO FX', '099741', '100','30','20','80','200'],
  ['NO OPEN INTEREST', '000001','0','0','0','0','0'],
  ['TINY NET', '000002','100','99','50','51','20000']
].map(([market_and_exchange_names,cftc_contract_market_code,noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all,open_interest_all])=>({
  market_and_exchange_names,cftc_contract_market_code,report_date_as_yyyy_mm_dd:date,
  noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all,open_interest_all
}));
const originalHeadings = ['Non-commercial net','Commercial net'];

test('normalized view uses the verified count snapshot, preserves filters, focus and raw CSV', async t=>{
  const p = new JSDOM(read('markets/cot.html'), { runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/markets/cot.html' });
  t.after(()=>p.window.close());
  const w=p.window, d=w.document, id=name=>d.getElementById(name);
  const calls=[],csv=[];
  let fail=false;
  w.fetch=async url=>{
    const params=new URL(url).searchParams;
    calls.push(Object.fromEntries(params));
    if(fail)throw Error('fixture outage');
    return {ok:true,json:async()=>params.get('$limit')==='1'?[{report_date_as_yyyy_mm_dd:date}]:fixture};
  };
  w.Blob=class { constructor(parts){this.body=parts.join('');} };
  w.URL.createObjectURL=blob=>{csv.push(blob.body);return 'blob:fixture'};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){};

  w.eval(read('assets/js/cot-feed.js'));
  await tick();await tick();
  const checkbox=id('cotNetPercent');
  const row=(index=0)=>id('cotRows').rows[index];
  const cells=(index=0)=>[...row(index).cells].slice(1,3).map(cell=>cell.textContent);
  const headings=()=>[id('cotNoncommercialHeading').textContent,id('cotCommercialHeading').textContent];
  const original=cells();
  const rowButton=row().querySelector('button');
  const expected=(n)=>new Intl.NumberFormat(undefined,{style:'percent',signDisplay:'exceptZero',maximumFractionDigits:2}).format(n);
  assert.deepEqual(headings(),originalHeadings);
  assert.deepEqual(original,['+70','-60']);
  id('cotExport').click();
  checkbox.focus();
  checkbox.click();
  assert.equal(d.activeElement,checkbox);
  assert.equal(row().querySelector('button'),rowButton,'normalization leaves the existing row and controls in place');
  assert.deepEqual(headings(),originalHeadings.map(h=>h+' (% of open interest)'));
  assert.deepEqual(cells(),[expected(.35),expected(-.3)]);
  assert.deepEqual(cells(1),['Not available','Not available']);
  assert.deepEqual(cells(2),['Net long <0.01%','Net short <0.01%']);
  assert.equal(calls.length,2,'normalization does not request data');
  id('cotExport').click();
  assert.equal(csv[1],csv[0],'CSV retains the raw counts in either view');
  rowButton.click();
  id('cotSavedOnly').click();
  assert.equal(id('cotRows').rows.length,1);
  assert.deepEqual(cells(),[expected(.35),expected(-.3)]);
  id('cotSearch').value='000002';
  id('cotSearch').dispatchEvent(new w.Event('input'));
  assert.equal(id('cotExport').disabled,true);
  id('cotSavedOnly').click();
  assert.deepEqual(cells(),['Net long <0.01%','Net short <0.01%']);
  assert.equal(calls.length,2);
  fail=true;
  id('cotRefresh').click();
  await tick();await tick();
  assert.match(id('cotStatus').textContent,/previous observations retained/);
  assert.deepEqual(cells(),['Net long <0.01%','Net short <0.01%']);
  id('cotSearch').value='EURO';
  id('cotSearch').dispatchEvent(new w.Event('input'));
  checkbox.click();
  assert.deepEqual(headings(),originalHeadings);
  assert.deepEqual(cells(),original);
});

const rankedFixture = [
  ['A SMALL', '000001','11','1','1','4','20'],
  ['B LARGE', '000002','110','10','10','5','1000'],
  ['C NEGATIVE', '000003','2','32','41','11','100'],
  ['D ZERO INTEREST', '000004','0','0','0','0','0'],
  ['E TIED', '000005','12','2','1','3','20'],
].map(([market_and_exchange_names,cftc_contract_market_code,noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all,open_interest_all])=>({
  market_and_exchange_names,cftc_contract_market_code,report_date_as_yyyy_mm_dd:date,
  noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all,open_interest_all
}));

test('sorting uses signed count or normalized net, holds ties, and keeps missing shares last', async t=>{
  const p=new JSDOM(read('markets/cot.html'),{runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/markets/cot.html'});
  const w=p.window,d=w.document,id=name=>d.getElementById(name),calls=[],csv=[];
  t.after(()=>w.close());
  w.fetch=async url=>{
    const query=new URL(url).searchParams;
    calls.push(query);
    return {ok:true,json:async()=>query.get('$limit')==='1'?[{report_date_as_yyyy_mm_dd:date}]:rankedFixture};
  };
  w.Blob=class{constructor(parts){this.body=parts.join('');}};
  w.URL.createObjectURL=blob=>{csv.push(blob.body);return 'blob:fixture';};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){};
  w.eval(read('assets/js/cot-feed.js'));
  await tick();await tick();

  const menu=id('cotSort'),net=id('cotNetPercent');
  const names=()=>[...id('cotRows').rows].map(row=>row.cells[0].textContent);
  const order=value=>{menu.value=value;menu.dispatchEvent(new w.Event('change',{bubbles:true}));};
  const headings=()=>[...d.querySelectorAll('th[aria-sort]')];
  const original=rankedFixture.map(row=>row.market_and_exchange_names);
  assert.equal(menu.disabled,false);
  assert.deepEqual(names(),original);
  id('cotExport').click();

  menu.focus();
  order('noncommercial-desc');
  assert.deepEqual(names(),['B LARGE','A SMALL','E TIED','D ZERO INTEREST','C NEGATIVE']);
  assert.equal(d.activeElement,menu);
  assert.deepEqual(headings().map(el=>el.id),['cotNoncommercialHeading']);
  assert.equal(headings()[0].getAttribute('aria-sort'),'descending');
  net.click();
  assert.deepEqual(names(),['A SMALL','E TIED','B LARGE','C NEGATIVE','D ZERO INTEREST']);
  order('noncommercial-asc');
  assert.deepEqual(names(),['C NEGATIVE','B LARGE','A SMALL','E TIED','D ZERO INTEREST']);
  order('commercial-desc');
  assert.equal(names()[0],'C NEGATIVE');
  assert.deepEqual(headings().map(el=>el.id),['cotCommercialHeading']);
  order('interest-desc');
  assert.deepEqual(names(),['B LARGE','C NEGATIVE','A SMALL','E TIED','D ZERO INTEREST']);
  assert.deepEqual(headings().map(el=>el.id),['cotInterestHeading']);
  id('cotExport').click();
  assert.equal(csv[0],csv[1],'CSV retains report order and raw counts');
  assert.equal(calls.length,2,'sorting and switching units use the fetched report');

  id('cotRows').rows[0].querySelector('button').click();
  id('cotSavedOnly').click();
  assert.deepEqual(names(),['B LARGE']);
  id('cotSavedOnly').click();
  id('cotSearch').value='000003';
  id('cotSearch').dispatchEvent(new w.Event('input'));
  assert.deepEqual(names(),['C NEGATIVE']);
  id('cotSearch').value='';
  id('cotSearch').dispatchEvent(new w.Event('input'));
  order('report');
  assert.deepEqual(names(),original);
  assert.equal(headings().length,0);
});

test('old report markup still renders and normalizes with the current asset', async t=>{
  const p=new JSDOM(read('markets/cot.html'),{runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/markets/cot.html'});
  const w=p.window,d=w.document;
  t.after(()=>w.close());
  d.querySelector('.cot-sort').remove();
  d.getElementById('cotInterestHeading').removeAttribute('id');
  w.fetch=async url=>({ok:true,json:async()=>new URL(url).searchParams.get('$limit')==='1'?[{report_date_as_yyyy_mm_dd:date}]:rankedFixture});
  w.eval(read('assets/js/cot-feed.js'));
  await tick();await tick();
  assert.equal(d.getElementById('cotRows').rows.length,rankedFixture.length);
  d.getElementById('cotNetPercent').click();
  assert.match(d.getElementById('cotNoncommercialHeading').textContent,/% of open interest/);
  assert.match(d.getElementById('cotRows').rows[0].cells[1].textContent,/50%/);
});
