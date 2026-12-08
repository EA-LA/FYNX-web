'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const script=read('assets/js/pattern-examples.js');

function open(t, oldMarkup=false, url='https://www.fynxfinanceworld.com/markets/patterns'){
  const dom=new JSDOM(read('markets/patterns.html'),{runScripts:'outside-only',url});
  t.after(()=>dom.window.close());
  const {window}=dom,id=name=>window.document.getElementById(name);
  assert.equal(id('patternCompare').hidden,true);
  assert.equal(id('patternCompareLink').hidden,true);
  if(oldMarkup){
    id('patternPracticeLink').remove();
    id('patternPractice').remove();
  }
  window.Math.random=()=>0;
  window.eval(script);
  return {window,id,change(which,index){
    const el=id(which);
    el.focus();el.value=String(index);el.dispatchEvent(new window.Event('change',{bubbles:true}));
    assert.equal(window.document.activeElement,el);
  }};
}

test('Markets links to a default comparison with labeled existing SVG and cues',t=>{
  const dir=new JSDOM(read('markets/index.html'));t.after(()=>dir.window.close());
  assert.ok(dir.window.document.querySelector('a.market-card[href="/markets/patterns"]'));
  const p=open(t);
  assert.equal(p.id('patternCompare').hidden,false);
  assert.equal(p.id('patternCompareLink').hidden,false);
  const titles=[...p.id('patternCompareGrid').querySelectorAll('h3')].map(el=>el.textContent);
  assert.deepEqual(titles,['Ascending Triangle','Descending Triangle']);
  assert.equal(p.id('patternCompareFirst').options.length,9);
  assert.match(p.id('patternCompareGrid').textContent,/Rising lows meet flat resistance/);
  assert.match(p.id('patternCompareGrid').textContent,/Lower highs meet flat support/);
  const charts=[...p.id('patternCompareGrid').querySelectorAll('svg')];
  assert.equal(charts.length,2);
  assert.notEqual(charts[0].querySelector('polyline').getAttribute('points'),charts[1].querySelector('polyline').getAttribute('points'));
  assert.match(charts[0].getAttribute('aria-label'),/^Ascending Triangle/);
  assert.match(charts[1].getAttribute('aria-label'),/^Descending Triangle/);
  assert.doesNotMatch(script,/fetch\s*\(|XMLHttpRequest|localStorage|sessionStorage/);
});

test('comparison uses independent controls and no duplicate or stale diagrams',t=>{
  const p=open(t);
  assert.equal(p.id('patternExample').querySelector('h2').textContent,'Head and Shoulders');
  p.change('patternCompareFirst',5);
  assert.equal(p.id('patternCompareStatus').textContent,'Choose two different patterns to compare.');
  assert.equal(p.id('patternCompareGrid').children.length,0);
  p.change('patternCompareSecond',8);
  assert.match(p.id('patternCompareStatus').textContent,/Descending Triangle and Range \/ Box/);
  assert.equal(p.id('patternCompareGrid').children.length,2);
  p.window.document.querySelectorAll('button.pattern')[1].click();
  assert.equal(p.id('patternExample').querySelector('h2').textContent,'Inverse Head and Shoulders');
  assert.equal(p.window.document.activeElement,p.id('patternExample'));
  assert.equal(p.id('patternCompareGrid').children.length,2);
  assert.match(p.id('patternCompareStatus').textContent,/Descending Triangle and Range \/ Box/);
});


test('visual practice hides the name but includes a nonspoiler shape description and grades a choice',t=>{
  const p=open(t),panel=p.id('patternPractice'),chart=p.id('patternPracticeChart');
  const answer=p.id('patternPracticeAnswer'),check=p.id('patternPracticeCheck'),status=p.id('patternPracticeStatus');
  assert.equal(panel.hidden,false);
  assert.equal(p.id('patternPracticeLink').hidden,false);
  assert.equal(answer.options.length,10);
  const first=chart.querySelector('svg');
  assert.equal(first.querySelectorAll('text').length,1,'the example structure label is hidden before answering');
  assert.match(first.getAttribute('aria-label'),/Three valleys, with the middle valley deepest/);
  assert.doesNotMatch(first.outerHTML,/Inverse Head and Shoulders|Neckline/);
  assert.match(status.textContent,/Example 1 of 9/);
  assert.equal(check.getAttribute('aria-disabled'),'true');
  check.click();
  assert.match(status.textContent,/Choose a pattern/);
  p.change('patternPracticeAnswer',1);
  check.focus();
  check.click();
  assert.match(status.textContent,/Correct: Inverse Head and Shoulders.*close above the neckline/);
  assert.equal(p.window.document.activeElement,check);
  assert.equal(answer.disabled,true);

  const next=p.id('patternPracticeNext');
  next.click();
  assert.equal(p.window.document.activeElement,chart);
  assert.equal(answer.disabled,false);
  assert.equal(answer.value,'');
  assert.match(status.textContent,/Example 2 of 9/);
  p.change('patternPracticeAnswer',7);
  check.click();
  assert.match(status.textContent,/The answer is: Double Top.*break|The answer is: Double Top.*intervening low/);
  assert.equal(p.id('patternExample').querySelector('h2').textContent,'Head and Shoulders');
  assert.match(p.id('patternCompareStatus').textContent,/Ascending Triangle and Descending Triangle/);
});

test('a practice round exposes each diagram once and restarts without repeating the adjacent example',t=>{
  const p=open(t),chart=p.id('patternPracticeChart'),next=p.id('patternPracticeNext');
  const points=()=>chart.querySelector('polyline').getAttribute('points');
  const seen=new Set();
  for(let index=1;index<=9;index++){
    assert.match(p.id('patternPracticeStatus').textContent,new RegExp(`Example ${index} of 9`));
    assert.equal(seen.has(points()),false);
    seen.add(points());
    if(index<9)next.click();
  }
  const last=points();
  assert.equal(next.textContent,'Start a new round');
  next.click();
  assert.notEqual(points(),last);
  assert.equal(seen.size,9);
  assert.equal(next.textContent,'Next example');
  assert.match(p.id('patternPracticeStatus').textContent,/Example 1 of 9/);
});

test('prior page without practice markup still displays the reference and two-pattern comparison',t=>{
  const p=open(t,true);
  assert.equal(p.id('patternPractice'),null);
  assert.equal(p.id('patternExample').querySelector('h2').textContent,'Head and Shoulders');
  assert.equal(p.id('patternCompareGrid').querySelectorAll('svg').length,2);
});

const compareTitles=p=>[...p.id('patternCompareGrid').querySelectorAll('h3')].map(el=>el.textContent);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('exact share link round trips the ordered pair from the clean or legacy route',t=>{
 const p=open(t,false,'https://www.fynxfinanceworld.com/markets/patterns.html?unused=value');
 p.change('patternCompareFirst',8);p.change('patternCompareSecond',2);
 const field=p.id('patternShareUrl');
 assert.equal(field.readOnly,true);
 assert.equal(field.value,'https://www.fynxfinanceworld.com/markets/patterns?patternA=range-box&patternB=double-top#patternCompare');
 const reopened=open(t,false,field.value);
 assert.deepEqual(compareTitles(reopened),['Range / Box','Double Top']);
 assert.equal(reopened.id('patternExample').querySelector('h2').textContent,'Head and Shoulders');
 assert.equal(reopened.id('patternPracticeAnswer').value,'');
 p.change('patternCompareSecond',8);
 assert.equal(p.id('patternShare').hidden,true);
 assert.equal(field.value,'');
});
test('invalid, incomplete, duplicate and repeated share fields fall back to the original pair',t=>{
 const q=[
  '?patternA=wedge',
  '?patternA=wedge&patternB=missing',
  '?patternA=wedge&patternB=wedge',
  '?patternA=wedge&patternA=double-top&patternB=range-box'
 ];
 for(const query of q){
  const p=open(t,false,'https://www.fynxfinanceworld.com/markets/patterns'+query);
  assert.deepEqual(compareTitles(p),['Ascending Triangle','Descending Triangle']);
  assert.match(p.id('patternCompareStatus').textContent,/link is unavailable/);
  assert.equal(new URL(p.id('patternShareUrl').value).searchParams.get('patternA'),'ascending-triangle');
 }
});
test('copy uses the exact URL and denied clipboard leaves a selectable fallback',async t=>{
 const p=open(t);const field=p.id('patternShareUrl'),button=p.id('patternShareCopy'),status=p.id('patternShareStatus');let written;
 Object.defineProperty(p.window.navigator,'clipboard',{value:{writeText:async text=>{written=text;}},configurable:true});
 button.click();await flush();
 assert.equal(written,field.value);
 assert.equal(status.textContent,'Comparison link copied.');
 Object.defineProperty(p.window.navigator,'clipboard',{value:{writeText:async()=>{throw Error('blocked');}},configurable:true});
 button.focus();button.click();await flush();
 assert.match(status.textContent,/Select and copy/);
 assert.equal(p.window.document.activeElement,field);
 assert.equal(field.selectionEnd,field.value.length);
});
test('a late copy result never overwrites the new selection status or takes focus',async t=>{
 const p=open(t);const button=p.id('patternShareCopy'),status=p.id('patternShareStatus');let reject;
 Object.defineProperty(p.window.navigator,'clipboard',{value:{writeText:()=>new Promise((_,r)=>{reject=r;})},configurable:true});
 button.click();p.change('patternCompareSecond',8);reject(Error('blocked'));
 await flush();
 assert.equal(status.textContent,'');
 assert.equal(p.window.document.activeElement,p.id('patternCompareSecond'));
});
