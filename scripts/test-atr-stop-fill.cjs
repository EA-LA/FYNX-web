'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
require('../assets/js/calculator-decimal-input.js');
const {readPips,calculate} = require('../assets/js/atr-stop-fill.js');
const basic = {entry:1.1,distance:.006,pip:.0001,side:'buy',pips:15};
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('a buy fills lower and a sell higher, using the selected unit increment',()=>{
  const buy=calculate(basic);
  close(buy.fill,1.0925); close(buy.plannedPips,60);close(buy.totalPips,75);close(buy.riskMultiple,1.25);
  const sell=calculate({entry:150,distance:1,pip:.01,side:'sell',pips:25});
  close(sell.fill,151.25);close(sell.plannedPips,100);close(sell.totalPips,125);close(sell.riskMultiple,1.25);
  const btc=calculate({entry:65000,distance:3000,pip:1,side:'sell',pips:500});
  close(btc.fill,68500);close(btc.totalPips,3500);
});

test('real zero means the planned stop; invalid or non-positive prices have no result',()=>{
  close(calculate({...basic,pips:0}).fill,1.094);
  close(calculate({...basic,pips:0}).riskMultiple,1);
  for(const tweak of [{entry:0},{distance:0},{pip:0},{pips:-1},{side:'other'},{pips:20000},{pips:Infinity}]) {
    assert.equal(calculate({...basic,...tweak}),null);
  }
});

test('localized optional input preserves decimals and rejects malformed values',()=>{
  assert.equal(readPips('12,5','es-ES'),12.5);
  assert.equal(readPips('12.5','es-ES'),12.5);
  assert.equal(readPips('0','en-US'),0);
  for(const raw of ['','-1','Infinity','2e3','foo','1000001'])assert.equal(readPips(raw,'en-US'),null);
});

test('actual ATR page updates the scenario without changing the baseline table or share values',t=>{
  const dom=new JSDOM(read('tools/atr-stop.html'),{runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/tools/atr-stop.html'});
  const w=dom.window,d=w.document,id=name=>d.getElementById(name);
  t.after(()=>w.close());
  for(const file of ['atr-multiples.js','calculator-decimal-input.js','atr-stop-fill.js'])w.eval(read('assets/js/'+file));
  const script=[...d.scripts].find(el=>el.textContent.includes('function buildMultipleChips'));
  assert.ok(script);
  w.eval(script.textContent);
  const input=id('stopFillPips'),out=id('stopFillResult');
  assert.equal(id('stopFillCard').hidden,false);
  assert.equal(out.getAttribute('role'),'status');
  assert.equal(id('stopOut').textContent,'1.09400');
  const row=id('multBody').firstElementChild;
  function set(name,value) {
    id(name).value=value;
    id(name).dispatchEvent(new w.Event('input',{bubbles:true}));
  }
  set('stopFillPips','15');
  assert.match(out.textContent,/EUR\/USD modeled fill: 1\.09250.*75\.00 pips.*60\.00 pips.*1\.25×/);
  assert.equal(id('stopOut').textContent,'1.09400');
  assert.equal(id('multBody').firstElementChild,row);
  assert.doesNotMatch(id('shareScenarioBtn').dataset.scenarioFields,/stopFill/);
  d.querySelector('[data-side=sell]').click();
  assert.match(out.textContent,/1\.10750/);
  const buy=d.querySelector('[data-side=buy]');
  buy.click();
  set('stopFillPips','20000');
  assert.match(out.textContent,/positive, finite fill price/);
  set('stopFillPips','-1');
  assert.equal(input.getAttribute('aria-invalid'),'true');
  set('stopFillPips','0');
  assert.equal(input.hasAttribute('aria-invalid'),false);
  assert.match(out.textContent,/1\.09400.*1\.00×/);
  set('entry','0');
  assert.match(out.textContent,/Enter valid trade inputs/);
});

test('a positive ATR value below the display precision is not shown as zero',t=>{
  const dom=new JSDOM(read('tools/atr-stop.html'),{runScripts:'outside-only',url:'https://www.fynxfinanceworld.com/tools/atr-stop.html'});
  const w=dom.window,d=w.document,id=name=>d.getElementById(name);
  t.after(()=>w.close());
  for(const file of ['atr-multiples.js','calculator-decimal-input.js','atr-stop-fill.js'])w.eval(read('assets/js/'+file));
  w.eval([...d.scripts].find(el=>el.textContent.includes('function buildMultipleChips')).textContent);
  const set=(key,value)=>{id(key).value=value;id(key).dispatchEvent(new w.Event('input',{bubbles:true}));};
  set('entry','1.000004');set('atrValue','0.666667');set('stopFillPips','0');
  assert.equal(id('stopOut').textContent,'< 0.00001');
  assert.equal(id('multBody').querySelector('tr.yours td:nth-child(2)').textContent,'< 0.00001');
  assert.match(id('stopFillResult').textContent,/modeled fill: < 0\.00001/);
  set('entry','1.10000');set('atrValue','0.000002');
  assert.equal(id('atrDistanceOut').textContent,'< 0.00001');
  assert.equal(id('pipsOut').textContent,'< 0.1 pips');
  assert.match(id('stopHint').textContent,/rounds to the same displayed price as entry/);
  assert.equal(id('multBody').querySelector('tr.yours td:nth-child(3)').textContent,'< 0.1');
  set('atrValue','0.0040');
  assert.equal(id('pipsOut').textContent,'60.0 pips');
  assert.equal(id('stopHint').textContent,'Stop below entry');
  set('entry','0.0060');
  assert.equal(id('stopOut').textContent,'—','exact-zero stop remains invalid');
});
