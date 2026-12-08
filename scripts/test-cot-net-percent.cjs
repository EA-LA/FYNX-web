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

async function comparisonFixture(t,{html=read('markets/cot.html'),initial=rankedFixture,offline=false}={}){
  const p=new JSDOM(html,{runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/markets/cot.html'});
  t.after(()=>p.window.close());
  const w=p.window,d=w.document,id=name=>d.getElementById(name),calls=[];
  let currentDate=date, current=initial, failed=offline;
  w.fetch=async url=>{
    const query=new URL(url).searchParams;
    calls.push(query);
    if(failed)throw Error('fixture offline');
    return {ok:true,json:async()=>query.get('$limit')==='1'?[{report_date_as_yyyy_mm_dd:currentDate}]:current};
  };
  const settled=async()=>{await tick();await tick();};
  const first=id('cotCompareFirst'),second=id('cotCompareSecond'),status=id('cotCompareStatus'),results=id('cotCompareResults');
  const choose=(picker,code)=>{picker.value=code;picker.dispatchEvent(new w.Event('change',{bubbles:true}));};
  const refresh=async()=>{id('cotRefresh').click();await settled();};
  w.eval(read('assets/js/cot-feed.js'));
  await settled();
  return {id,first,second,status,results,calls,choose,refresh,fail:value=>{failed=value;},replace:(rows,nextDate=date)=>{
    currentDate=nextDate;current=rows.map(row=>({...row,report_date_as_yyyy_mm_dd:nextDate}));
  }};
}

test('comparison uses same-report signed counts, shares and identities independently of table controls',async t=>{
  const r=await comparisonFixture(t);
  assert.equal(r.id('cotCompare').hidden,false);
  assert.match(r.status.textContent,/Choose two contracts/);
  r.choose(r.first,'000001');r.choose(r.second,'000003');
  assert.deepEqual([...r.results.querySelectorAll('h3')].map(n=>n.textContent),['A SMALL (000001)','C NEGATIVE (000003)']);
  const readMetrics=card=>[...card.querySelectorAll('dd')].map(n=>n.textContent);
  assert.deepEqual(readMetrics(r.results.children[0]),['+10 contracts · +50% of open interest','-3 contracts · -15% of open interest','20 contracts','11 long / 1 short · 91.67% long share','1 long / 4 short · 20% long share']);
  assert.deepEqual(readMetrics(r.results.children[1]),['-30 contracts · -30% of open interest','+30 contracts · +30% of open interest','100 contracts','2 long / 32 short · 5.88% long share','41 long / 11 short · 78.85% long share']);
  assert.match(r.status.textContent,/Report date: 2026-08-04/);
  assert.match(r.status.textContent,/Older report/);
  r.id('cotSavedOnly').click();
  assert.match(r.id('cotRows').textContent,/No saved contracts/);
  assert.equal(r.results.children.length,2);
  assert.equal(r.calls.length,2);
  r.choose(r.second,'000001');
  assert.equal(r.results.children.length,0);
  assert.match(r.status.textContent,/Choose two different contracts/);
  r.choose(r.second,'000004');
  assert.match(r.results.children[1].textContent,/Share not available \(zero open interest\)/);
  assert.doesNotMatch(r.results.children[1].textContent,/0%|NaN|Infinity/);
});

test('failed or invalid refresh retains one report; successful refresh drops ambiguous and missing selections',async t=>{
  const r=await comparisonFixture(t);
  r.choose(r.first,'000001');r.choose(r.second,'000003');
  r.first.focus();
  const previous=r.results.textContent;
  r.fail(true);await r.refresh();
  assert.equal(r.results.textContent,previous);
  assert.match(r.status.textContent,/previous verified report/);
  r.fail(false);
  r.replace([], '2026-08-11T00:00:00.000');
  await r.refresh();
  assert.equal(r.results.textContent,previous);
  assert.match(r.status.textContent,/2026-08-04.*Refresh failed/);
  const triple=[...rankedFixture,{...rankedFixture[2],market_and_exchange_names:'DUPLICATE'},rankedFixture[2]];
  r.replace(triple,'2026-08-11T00:00:00.000');await r.refresh();
  assert.equal(r.first.value,'000001');
  assert.equal(r.first.ownerDocument.activeElement,r.first,'refreshing choices does not move focus');
  assert.equal(r.second.value,'');
  assert.equal(r.second.querySelectorAll('option[value="000003"]').length,0);
  assert.equal(r.results.children.length,0);
  assert.match(r.status.textContent,/missing or ambiguous.*2026-08-11/);
  assert.doesNotMatch(r.status.textContent,/Refresh failed/);
  r.choose(r.second,'000002');
  r.replace(rankedFixture.filter(row=>row.cftc_contract_market_code!=='000001'),'2026-08-18T00:00:00.000');
  await r.refresh();
  assert.equal(r.first.value,'');
  assert.equal(r.second.value,'000002');
  assert.equal(r.results.children.length,0);
  assert.match(r.status.textContent,/missing or ambiguous.*2026-08-18/);
});

test('comparison remains hidden on initial failure and ignores incomplete cached markup',async t=>{
  const a=await comparisonFixture(t,{offline:true});
  assert.equal(a.id('cotCompare').hidden,true);
  a.fail(false);await a.refresh();
  assert.equal(a.id('cotCompare').hidden,false);
  const page=read('markets/cot.html');
  const older=page.replace(/<section id="cotCompare"[^]*?<\/section>/,'');
  const b=await comparisonFixture(t,{html:older});
  assert.equal(b.id('cotRows').rows.length,rankedFixture.length);
  assert.equal(b.id('cotExport').disabled,false);
  assert.equal(b.id('cotCompare'),null);
  const c=await comparisonFixture(t,{html:page.replace('id="cotCompareStatus"','id="omitted"')});
  assert.equal(c.id('cotCompare').hidden,true);
  assert.equal(c.id('cotRows').rows.length,rankedFixture.length);
});

test('fewer than two uniquely coded contracts does not affect the existing report',async t=>{
  const r=await comparisonFixture(t,{initial:[rankedFixture[0],{...rankedFixture[1],cftc_contract_market_code:''}]});
  assert.equal(r.id('cotRows').rows.length,2);
  assert.equal(r.id('cotExport').disabled,false);
  assert.equal(r.first.disabled,true);
  assert.equal(r.second.disabled,true);
  assert.match(r.status.textContent,/does not contain two unambiguous contract codes/);
});

test('directional composition distinguishes zero, one-sided and nearly one-sided reports without using open interest',async t=>{
  const rows=[
    {...rankedFixture[0],noncomm_positions_long_all:'0',noncomm_positions_short_all:'10',comm_positions_long_all:'10',comm_positions_short_all:'0'},
    {...rankedFixture[1],noncomm_positions_long_all:'1',noncomm_positions_short_all:'100000',comm_positions_long_all:'100000',comm_positions_short_all:'1',open_interest_all:'200000'},
    rankedFixture[3]
  ];
  const r=await comparisonFixture(t,{initial:rows});
  r.choose(r.first,'000001');r.choose(r.second,'000002');
  const mix=card=>[...card.querySelectorAll('dd')].slice(3).map(node=>node.textContent);
  assert.deepEqual(mix(r.results.children[0]),['0 long / 10 short · 0% long share','10 long / 0 short · 100% long share']);
  assert.deepEqual(mix(r.results.children[1]),['1 long / 100,000 short · <0.01% long share','100,000 long / 1 short · >99.99% long share']);
  r.choose(r.second,'000004');
  assert.deepEqual(mix(r.results.children[1]),Array(2).fill('0 long / 0 short · Long share not available (no directional positions)'));
  assert.match(r.id('cotCompareHelp').textContent,/excludes the separate non-commercial spreading column/);
  assert.equal(r.calls.length,2,'directional mix requires no additional requests');
  const before=r.results.textContent;
  r.fail(true);await r.refresh();
  assert.equal(r.results.textContent,before);
  assert.match(r.status.textContent,/previous verified report/);
});

test('direction filters raw non-commercial net, composes with search and saved, and exports the same rows',async t=>{
 const p=new JSDOM(read('markets/cot.html'),{runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/markets/cot'});
 const w=p.window,d=w.document,id=name=>d.getElementById(name),calls=[],csv=[];
 t.after(()=>w.close());
 w.fetch=async url=>{
  const q=new URL(url).searchParams;calls.push(q);
  return {ok:true,json:async()=>q.get('$limit')==='1'?[{report_date_as_yyyy_mm_dd:date}]:rankedFixture};
 };
 w.Blob=class{constructor(parts){this.body=parts.join('');}};
 w.URL.createObjectURL=blob=>{csv.push(blob.body);return 'blob:fixture';};
 w.URL.revokeObjectURL=()=>{};
 w.HTMLAnchorElement.prototype.click=function(){};
 w.eval(read('assets/js/cot-feed.js'));
 const direction=id('cotDirection');
 assert.equal(direction.disabled,true,'wait for a verified report');
 await tick();await tick();
 assert.equal(direction.disabled,false);
 const names=()=>[...id('cotRows').querySelectorAll('tr:has(button)')].map(r=>r.cells[0].textContent);
 const set=(name,value,type='change')=>{const el=id(name);el.value=value;el.dispatchEvent(new w.Event(type,{bubbles:true}));};
 const comparators=Array.from(id('cotCompareFirst').options,x=>x.value);
 direction.focus();
 set('cotDirection','long');
 assert.deepEqual(names(),['A SMALL','B LARGE','E TIED']);
 assert.equal(d.activeElement,direction);
 assert.equal(id('cotMatchStatus').textContent,'Showing 3 of 5 contracts.');
 set('cotDirection','short');
 assert.deepEqual(names(),['C NEGATIVE']);
 id('cotRows').querySelector('button').click();
 id('cotExport').click();
 assert.match(csv.at(-1),/"C NEGATIVE","000003","2","32","-30"/);
 assert.doesNotMatch(csv.at(-1),/B LARGE|D ZERO INTEREST/);
 assert.match(id('cotExportStatus').textContent,/Active filters applied/);
 set('cotDirection','flat');
 assert.deepEqual(names(),['D ZERO INTEREST']);
 id('cotNetPercent').click();
 assert.match(id('cotRows').textContent,/Not available/);
 assert.deepEqual(names(),['D ZERO INTEREST'],'classification depends on counts, not normalized values');
 id('cotSavedOnly').click();
 assert.deepEqual(names(),[]);
 assert.equal(id('cotExport').disabled,true);
 assert.match(id('cotRows').textContent,/current filters/);
 set('cotDirection','short');
 assert.deepEqual(names(),['C NEGATIVE']);
 set('cotSearch','000001','input');
 assert.deepEqual(names(),[]);
 set('cotSearch','','input');
 assert.deepEqual(names(),['C NEGATIVE']);
 assert.deepEqual(Array.from(id('cotCompareFirst').options,x=>x.value),comparators);
 assert.equal(calls.length,2,'no new feed requests');
});
