'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const {calculate} = require('../assets/js/stock-average-entry.js');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const buy = (quantity, price) => ({quantity,price});
const first = buy('10','20'), second = buy('5','25');

test('uses weighted cost rather than a simple average, optionally including fees',()=>{
  assert.deepEqual(calculate([first,second],''),{
    shares:'15',paid:'325.00',paidBelowCent:false,average:'21.666667'
  });
  assert.deepEqual(calculate([first,second],'1.50'),{
    shares:'15',paid:'326.50',paidBelowCent:false,average:'21.766667'
  });
});

test('a third purchase and localized fractional buys stay exact',()=>{
  assert.deepEqual(calculate([buy('1,25','20,00'),buy('2,50','30,00'),buy('0,25','40,00')],'0,50','es-ES'),{
    shares:'4',paid:'110.50',paidBelowCent:false,average:'27.625000'
  });
  assert.deepEqual(calculate([first,second,buy('','')],'0'),calculate([first,second],''));
  assert.deepEqual(calculate([buy('0.000001','0.000001'),buy('0.000001','0.000001')],'0'),{
    shares:'0.000002',paid:'0.00',paidBelowCent:true,average:'0.000001'
  });
});

test('an incomplete lot, nonpositive amounts, excessive precision or invalid fee cannot produce a result',()=>{
  for(const values of [[first],[first,buy('0','25')],[first,buy('5','-25')],[first,buy('5','1e100')],[first,buy('0.0000001','25')],[first,second,buy('','25')]]){
    assert.throws(()=>calculate(values,''),/purchases|Purchase/);
  }
  for(const fee of ['-1','0.001','1000000001'])assert.throws(()=>calculate([first,second],fee),/Enter fees/);
});

test('real Stock page tracks fresh results, leaves main calculator inputs alone and resets only purchases',t=>{
  const dom=new JSDOM(read('tools/stock.html'),{runScripts:'outside-only'});
  const w=dom.window,d=w.document,id=name=>d.getElementById(name);
  t.after(()=>w.close());
  for(const name of ['assets/vendor/decimal.js','assets/js/calculator-decimal-input.js','assets/js/stock-average-entry.js'])w.eval(read(name));
  const form=id('stock-average-form'), section=id('stock-average-entry'), entry=id('entryPrice');
  const status=id('stock-average-summary'), metrics=id('stock-average-metrics');
  assert.equal(id('stock-average-fields').disabled,false);
  assert.equal(section.open,false);
  assert.equal(metrics.hidden,true);
  assert.equal(section.querySelector('[role=status]').getAttribute('aria-atomic'),'true');
  entry.value='123';
  const assign=(suffix,value)=>{
    const input=id('stock-average-'+suffix);
    input.value=value;
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
  };
  const submit=()=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  for(const [suffix,value] of Object.entries({'shares-1':'10','price-1':'20','shares-2':'5','price-2':'25',fees:'1.50'}))assign(suffix,value);
  submit();
  assert.equal(metrics.hidden,false);
  assert.equal(id('stock-average-paid').textContent,'$326.50');
  assert.equal(id('stock-average-cost').textContent,'$21.766667');
  assert.equal(entry.value,'123');
  assign('shares-3','1');
  assert.equal(metrics.hidden,true);
  assert.match(status.textContent,/Purchases changed/);
  submit();
  assert.match(status.textContent,/Purchase 3/);
  assign('price-3','20');
  submit();
  assert.equal(id('stock-average-shares').textContent,'16');
  form.reset();
  assert.equal(id('stock-average-shares-1').value,'');
  assert.equal(id('stock-average-cost').textContent,'');
  assert.equal(metrics.hidden,true);
  assert.equal(entry.value,'123');
  assert.doesNotMatch(id('shareScenarioBtn').getAttribute('data-scenario-fields'),/stock-average/);
});

test('optional full sale uses exact share totals, buy fees, and sale fee',()=>{
  const sale=require('../assets/js/stock-average-entry.js').calculateSale;
  assert.equal(typeof sale,'function');
  assert.deepEqual(sale([first,second],'1.50','24','2'),{
    proceeds:'358.00',proceedsBelowCent:false,profit:'31.50',profitSign:1,profitBelowCent:false
  });
  assert.equal(sale([first,second],'1.50','20','2').profit,'28.50');
  assert.equal(sale([first,second],'1.50','20','2').profitSign,-1);
  assert.equal(sale([buy('1','20'),buy('1','25')],'1','24','2').profitSign,0);
  assert.equal(sale([first,second],'','24','').proceeds,'360.00');
  assert.equal(sale([first,second],'','',''),null);
});

test('sub-cent losses do not display as breakeven and localized fractional sales stay exact',()=>{
  const {calculateSale:sale}=require('../assets/js/stock-average-entry.js');
  const tiny=sale([buy('0.000021','1'),buy('0.000021','1.1')],'','1.01','');
  assert.equal(tiny.profitSign,-1);
  assert.equal(tiny.profitBelowCent,true);
  assert.equal(tiny.proceedsBelowCent,true);
  const a=sale([buy('1,25','20'),buy('2,50','30')],'1,50','30,00','2,00','es-ES');
  assert.equal(a.profit,'9.00');
  assert.equal(a.proceeds,'110.50');
});

test('negative or missing sale price and fees greater than proceeds are rejected',()=>{
  const {calculateSale:sale}=require('../assets/js/stock-average-entry.js');
  for(const p of ['','0','-1','1.0000001','NaN'])assert.throws(()=>sale([first,second],'',p,'1'),/sale price/i);
  for(const fee of ['-1','0.001','16'])assert.throws(()=>sale([first,second],'','1',fee),/sale fee/i);
  assert.equal(sale([first,second],'','1','15').proceeds,'0.00');
});

test('sale preview has independent errors and stale sale edits do not hide average entry',t=>{
  const dom=new JSDOM(read('tools/stock.html'),{runScripts:'outside-only'});
  const w=dom.window,d=w.document,id=name=>d.getElementById(name);
  t.after(()=>w.close());
  for(const name of ['assets/vendor/decimal.js','assets/js/calculator-decimal-input.js','assets/js/stock-average-entry.js'])w.eval(read(name));
  const form=id('stock-average-form');
  const set=(suffix,value)=>{
    const input=id('stock-average-'+suffix);assert.ok(input);
    input.value=value;input.dispatchEvent(new w.Event('input',{bubbles:true}));
  };
  const submit=()=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  for(const [suffix,value] of Object.entries({'shares-1':'10','price-1':'20','shares-2':'5','price-2':'25',fees:'1.50','sale-price':'24','sale-fee':'2'}))set(suffix,value);
  submit();
  assert.equal(id('stock-average-sale-metrics').hidden,false);
  assert.equal(id('stock-average-sale-profit').textContent,'+$31.50');
  set('sale-price','20');
  assert.equal(id('stock-average-sale-metrics').hidden,true);
  assert.equal(id('stock-average-metrics').hidden,false);
  submit();
  assert.equal(id('stock-average-sale-profit').textContent,'−$28.50');
  set('sale-fee','999');
  submit();
  assert.equal(id('stock-average-sale-metrics').hidden,true);
  assert.equal(id('stock-average-metrics').hidden,false);
  assert.match(id('stock-average-sale-status').textContent,/exceed/);
  set('shares-2','4');
  assert.equal(id('stock-average-metrics').hidden,true);
  form.reset();
  assert.equal(id('stock-average-sale-price').value,'');
  assert.equal(id('stock-average-sale-status').textContent,'');
  assert.doesNotMatch(id('shareScenarioBtn').getAttribute('data-scenario-fields'),/sale|stock-average/);
});
