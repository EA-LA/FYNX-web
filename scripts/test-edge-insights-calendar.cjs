'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;
try { ({chromium}=require('playwright')); } catch { ({chromium}=require('playwright-core')); }
const root=path.resolve(__dirname,'..'), origin='https://www.fynxfinanceworld.com';
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=read('edge-radar/index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/src="\/assets\/js\/(?:macro-desk\/model|edge\/insights)\.js\?/.test(tag)||/id="edge-market-config"/.test(tag)?tag:'');
const now='2026-12-09T21:30:00Z', release='2026-12-11T19:00:00Z';
const desk=JSON.parse(read('tests/macro/fixtures/desk.json'));
const scheduled={currency:'USD',name:'Waller speech fixture',time:release,timing:'scheduled'};
for(const [width,kind] of [[1365,'macro-only'],[390,'edge-listed'],[390,'empty']]){
 test('Market Focus limits calendar claims: '+kind,async()=>{
  const browser=await chromium.launch({executablePath:process.env.FYNX_CHROMIUM_PATH||undefined});
  try {
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block',timezoneId:'America/Boise'});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.clock.install({time:new Date(now)});
   await context.routeWebSocket('**/*',ws=>ws.close());
   await context.route('**/*',route=>{
    const url=new URL(route.request().url()), p=url.pathname;
    const send=(body,type='application/json')=>route.fulfill({body:typeof body==='string'?body:JSON.stringify(body),contentType:type,headers:{'Access-Control-Allow-Origin':'*'}});
    if(url.origin===origin&&p==='/edge-radar/')return send(html,'text/html');
    if(url.origin===origin&&['/assets/js/edge/insights.js','/assets/js/macro-desk/model.js'].includes(p))return send(read(p.slice(1)),'text/javascript');
    if(url.origin===origin&&['/assets/css/edge-insights.css','/assets/css/edge-radar.css'].includes(p))return send(read(p.slice(1)),'text/css');
    if(url.hostname==='raw.githubusercontent.com'&&p.endsWith('/edge.json'))return send({generatedAt:'2026-11-23T07:00:00Z',markets:[{
     symbol:'EURUSD',currencies:['EUR','USD'],state:{date:'2026-11-22',close:{value:1.093},regime:{value:'Range'}},
     events:{next24h:[],restOfWeek:kind==='edge-listed'?[{...scheduled,name:'Edge release fixture'}]:[]}
    }]});
    if(url.hostname==='raw.githubusercontent.com'&&p.endsWith('/desk.json'))return send({
     ...desk,generatedAt:now,events:{events:kind==='macro-only'?[scheduled]:[]}
    });
    if(p.endsWith('/webResearchData'))return send({quotes:{}});
    if(p.endsWith('/bars/EURUSD-D1.json'))return send({symbol:'EURUSD',bars:[]});
    return route.abort();
   });
   await page.goto(origin+'/edge-radar/');
   const focus=page.locator('#edge-insights');
   await page.waitForSelector('#edge-insights[aria-busy="false"]');
   const story=focus.locator('#ei-story');
   assert.match(await story.innerText(),/daily close 2026-11-22/);
   assert.doesNotMatch(await story.innerText(),/Next on the calendar/);
   assert.match(await story.innerText(),/not a complete release schedule/i);
   const full=story.getByRole('link',{name:'Open the Economic Calendar'});
   assert.equal(await full.getAttribute('href'),origin+'/calendar');
   if(kind==='macro-only')assert.match(await story.innerText(),/Macro Desk snapshot.*Waller speech fixture/i);
   if(kind==='edge-listed')assert.match(await story.innerText(),/Edge Radar snapshot.*Edge release fixture/i);
   if(kind==='empty')assert.match(await story.innerText(),/No upcoming release is listed in this summary/);
   assert.equal(await full.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1),true);
   await full.focus();
   assert.equal(await full.evaluate(el=>el===document.activeElement),true);
   const saved=await full.elementHandle();
   const quoteRefresh=page.waitForResponse(u=>u.url().includes('/webResearchData'));
   await page.clock.fastForward(61000);
   await quoteRefresh;
   assert.equal(await saved.evaluate(el=>el.isConnected&&el===document.activeElement),true);
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 });
}
