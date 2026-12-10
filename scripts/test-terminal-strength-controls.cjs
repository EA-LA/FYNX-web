'use strict';
/* Chromium exercises the real Terminal shell and currency-strength plugin; no requests leave the fixture. */
const {test,before,after}=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
let chromium;
try {({chromium}=require('playwright'));} catch {({chromium}=require('playwright-core'));}
const root=path.resolve(__dirname,'..'), origin='https://www.fynxfinanceworld.com';
const types={'.css':'text/css','.js':'text/javascript','.json':'application/json','.html':'text/html'};
const html=fs.readFileSync(path.join(root,'terminal.html'),'utf8')
 .replace(/<!-- terminal-gate:start -->[\s\S]*?<!-- terminal-gate:end -->/,'')
 .replace(/<!-- FYNX ADSENSE VERIFICATION START -->[\s\S]*?<!-- FYNX ADSENSE VERIFICATION END -->/,'')
 .replace(/<script type="module"[^>]*><\/script>/g,'');
const now=Date.parse('2026-12-08T20:00:00Z'), asOf=new Date(now).toISOString();
const quotes=Object.fromEntries(['EURUSD=X','GBPUSD=X','AUDUSD=X','NZDUSD=X','JPY=X','CAD=X','CHF=X'].map((symbol,i)=>{
 const history=Array.from({length:141},(_,k)=>[new Date(now-(141-k)*86400000).toISOString().slice(0,10),1+i/10+k*(0.001+i*0.0002)]);
 return [symbol,{symbol,name:symbol,group:'Forex',price:history.at(-1)[1],asOf,history,changePercent:(i-3)*0.1}];
}));
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH});});
after(async()=>{await browser?.close();});
async function boot(width,dashboard=false,historyLength=null) {
 const fixtureQuotes=historyLength===null ? quotes : Object.fromEntries(Object.entries(quotes)
  .map(([symbol,q])=>[symbol,{...q,history:q.history.slice(-historyLength)}]));
 const phone=width<500, ctx=await browser.newContext({viewport:{width,height:950},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 const page=await ctx.newPage(), errors=[], calls=[];
 page.on('pageerror',e=>errors.push(String(e)));
 try{
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  await page.clock.install({time:new Date(now)});
  await ctx.route('**/*',route=>{
   const u=new URL(route.request().url()), send=(body,contentType)=>route.fulfill({body,contentType});
   if(u.pathname.endsWith('/terminal-data/markets.json')){calls.push(u.href);return send(JSON.stringify({version:1,generatedAt:asOf,quotes:fixtureQuotes,source:'Synthetic'}),'application/json');}
   if(u.origin!==origin)return route.fulfill({status:404,body:''});
   if(u.pathname==='/terminal.html')return send(html,'text/html');
   if(u.pathname.startsWith('/fn/'))return route.fulfill({status:404,body:''});
   const file=path.resolve(root,'.'+u.pathname);
   if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return send(fs.readFileSync(file),types[path.extname(file)]||'application/octet-stream');
   return route.fulfill({status:404,body:''});
  });
  await page.goto(origin+'/terminal.html'+(dashboard?'?desk=forex':''));
  await page.clock.runFor(1800);
  const cmd=page.locator('#fx-command');
  if(!dashboard){await cmd.fill('STR');await cmd.press('Enter');}
  await page.clock.runFor(650);
  return {ctx,page,errors,calls};
 }catch(e){await ctx.close();throw e;}
}
for(const [width,tile] of [[1365,false],[2560,true],[390,false],[320,false]])test(`STR currency toggle at ${width}px (${tile?'desk tile':'full page'})`,async()=>{
 const {ctx,page,errors,calls}=await boot(width,tile);
 try{
  const section=page.locator(tile?'#tp-str':'.fx-str-page');
  const chart=section.locator('.fx-str-chart svg');
  await chart.waitFor({timeout:7500});
  const euro=section.locator('.fx-str-legend button').filter({hasText:'EUR'});
  assert.equal(await euro.isVisible(),true,'existing chart controls are reachable');
  const line=chart.locator('path[stroke="#e2483c"]'), before=[...calls];
  assert.equal(await line.count(),1);
  await euro.focus();
  const orig=await euro.elementHandle();
  const name=await euro.getAttribute('aria-label');
  if(width<500)await euro.tap();else await euro.press('Enter');
  await page.clock.runFor(100);
  assert.equal(await orig.evaluate(n=>n.isConnected),true,'toggle updates in place');
  if(width>=500)assert.equal(await orig.evaluate(n=>document.activeElement===n),true,'keyboard focus stays on the activated toggle');
  assert.equal(await euro.getAttribute('aria-label'),name,'pressed state does not change the control’s name');
  assert.equal(await euro.getAttribute('aria-pressed'),'false');
  assert.equal(await line.count(),0);
  if(width<500)await euro.tap();else await euro.press('Space');
  await page.clock.runFor(100);
  assert.equal(await euro.getAttribute('aria-pressed'),'true');
  assert.equal(await line.count(),1);
  assert.deepEqual(calls,before);
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
});

for(const [width,tile,historyLength] of [[1365,false,8],[390,false,8],[320,false,8],[2560,true,8],[1365,false,141]])test(`STR history coverage at ${width}px, ${historyLength} closes`,async()=>{
 const {ctx,page,errors,calls}=await boot(width,tile,historyLength);
 try{
  const section=page.locator(tile?'#tp-str':'.fx-str-page');
  const chart=section.locator('.fx-str-chart svg');
  await chart.waitFor({timeout:7500});
  const before=[...calls], label=await chart.getAttribute('aria-label');
  if(historyLength===8){
   assert.match(label,/partial history from 2026-11-30 to 2026-12-07/i);
   assert.match(await section.locator('.fx-str-coverage').innerText(),/Partial history: 2026-11-30 to 2026-12-07 · 8 of 22 daily closes/);
   if(!tile){
    const note=section.locator('.fx-str-coverage');
    if(width===320)await page.addStyleTag({content:'html{font-size:150%}'});
    assert.equal(await note.evaluate(e=>e.clientWidth>0&&e.scrollWidth<=e.clientWidth+1),true);
    assert.deepEqual(await section.locator('th').allTextContents(),['CURRENCY','TD','1W','1M (partial)','3M (partial)','6M (partial)','RANK 1M (partial)']);
    const week=page.getByRole('button',{name:'1W',exact:true});
    if(width<500)await week.tap();else await week.press('Enter');
    await page.clock.runFor(100);
    await chart.waitFor({timeout:7500});
    assert.match(await chart.getAttribute('aria-label'),/over the past week/);
    assert.equal(await section.locator('.fx-str-coverage').count(),0);
    assert.equal(await section.locator('th').last().textContent(),'RANK 1W');
   }
  }else{
   assert.match(label,/over the past month/);
   assert.doesNotMatch(label,/partial/i);
   assert.equal(await section.locator('.fx-str-coverage').count(),0);
   assert.equal(await section.locator('th').last().textContent(),'RANK 1M');
  }
  assert.deepEqual(calls,before);
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
});
