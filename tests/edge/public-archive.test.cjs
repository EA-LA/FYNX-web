'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { eventMoves } = require('../../backend/edge/engine.cjs');
const { parseClaimArchive, parseCalendar, publicRows, validateBars, summarize, loadBars, refresh, refreshCalendarOnly, MARKET_STALE, MARKET_PROVENANCE } = require('../../scripts/refresh-public-research.cjs');

const day = n => new Date(Date.UTC(2026, 0, n)).toISOString();
test('official release dates inform daily moves only after observation, without inventing an intraday time', () => {
  const release = parseClaimArchive('<a href="/press/2026/010826.pdf">8</a><a href="/press/2026/013026.pdf">30</a>', 2026, day(15));
  assert.equal(release.length, 1);
  const bars = Array.from({length:15}, (_,i) => ({time:day(i+1), close:100+i}));
  const intraday = Array.from({length:300}, (_,i) => ({time:new Date(Date.parse(day(1))+i*3600000).toISOString(),close:90+i/10}));
  assert.deepEqual(eventMoves('EURUSD', bars, intraday, [], day(14), release), []);
  const [move] = eventMoves('EURUSD', bars, intraday, [], day(16), release);
  assert.equal(move.basis, 'daily-close');
  assert.equal(move.sampleSize, 1);
  assert.equal(move.averageAbsoluteMove, Math.abs(107/106-1));
});
test('a feed from another week cannot imply there are no events in the next 24 hours', () => {
  const rows = [{date:'2026-11-02T10:00:00-05:00',title:'ISM Manufacturing PMI',country:'USD',impact:'Medium'}];
  assert.throws(() => parseCalendar(rows, '2026-11-11T12:00:00Z'), /current week/);
  const result = parseCalendar(rows, '2026-11-04T12:00:00Z');
  assert.equal(result.events[0].availableAt, result.updatedAt);
  assert.equal(result.events[0].timing, 'scheduled');
  assert.equal(result.events[0].actual, null);
});
test('global schedule rows are preserved as source-labelled public events only', () => {
  const observed = '2026-11-29T09:00:00Z';
  const rows = [
    {title:'OPEC-JMMC Meetings',country:'All',date:'2026-11-29T05:15:00-05:00',impact:'Medium'},
    {title:'OPEC Meetings',country:'All',date:'2026-11-29T06:15:00-05:00',impact:'Medium'},
    {title:'US release',country:'USD',date:'2026-11-29T07:00:00-05:00',impact:'High',forecast:'0.3%'},
    {title:'Currency-code control',country:'ALL',date:'2026-11-29T08:00:00-05:00',impact:'Low'},
    {title:'Unknown region',country:'all',date:'2026-11-29T09:00:00-05:00',impact:'Medium'}
  ];
  const result = parseCalendar(rows, observed);
  assert.deepEqual(result.all.map(e => [e.title,e.currency,e.impact]), [
    ['OPEC-JMMC Meetings','All','medium'],['OPEC Meetings','All','medium'],
    ['US release','USD','high'],['Currency-code control','ALL','low']
  ]);
  assert.deepEqual(result.events, parseCalendar(rows.filter(r => r.country !== 'All'), observed).events);
  assert.equal(result.all[0].time,'2026-11-29T10:15:00.000Z','preserve publisher time and offset');
  assert.equal(result.all[0].forecast,null);
  assert.equal(result.all[0].actual,undefined,'a schedule does not imply a result');
  assert.match(result.sourceURL,/ff_calendar_thisweek/);
  assert.notEqual(result.all[0].stableEventID,result.all[1].stableEventID);
  const preview = publicRows([{...rows[0],date:'2026-12-06T05:15:00-05:00'}]);
  assert.equal(preview[0].currency,'All','the preview path uses the same display-only mapping');
  assert.notEqual(preview[0].stableEventID,result.all[0].stableEventID);
});
test('published bar archives and the manifest agree about observations and completed-close timestamps', () => {
  const manifest = require('../../assets/data/research/manifest.json');
  for (const market of manifest.markets) {
    const data = require(`../../assets/data/research/bars/${market.symbol}-D1.json`);
    validateBars(data.bars, {from:data.requestedFrom, to:data.requestedTo});
    assert.deepEqual(market, summarize(data));
  }
});

test('stale research fallbacks identify the failing stage without logging upstream errors or changing observations', async () => {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fynx-research-'));
  const market = {id:'EURUSD'};
  const start = Date.UTC(2025,0,1), DAY = 86400000;
  const iso = ms => new Date(ms).toISOString();
  const bars = Array.from({length:260}, (_,i) => ({time:iso(start+i*DAY),open:1,high:2,low:1,close:2}));
  const dates = {from:iso(start),to:iso(start+261*DAY)};
  const previous = {symbol:market.id,timeframe:'D1',requestedFrom:dates.from,requestedTo:dates.to,to:bars.at(-1).time,bars,updatedAt:iso(start+260*DAY),status:'historical'};
  const messages = [];
  const warn = console.warn;
  try {
    await fs.mkdir(path.join(dir,'bars'));
    await fs.writeFile(path.join(dir,'bars/EURUSD-D1.json'),JSON.stringify(previous));
    console.warn = message => messages.push(message);
    const cases = [
      [async () => { throw Error('upstream-private-error'); }, 'provider request failed'],
      [async () => [], 'provider returned empty or regressed history'],
      [async () => [{...bars.at(-1),close:-1}], 'daily history validation failed'],
    ];
    for (const [history,stage] of cases) {
      const result = await loadBars(dir,market,dates,{history});
      assert.equal(result.status,'stale');
      assert.equal(result.updatedAt,previous.updatedAt);
      assert.deepEqual(result.bars,previous.bars);
      assert.ok(messages.at(-1).includes(stage), messages.at(-1));
    }
    assert.equal(messages.length,3);
    assert.ok(messages.every(m => !m.includes('upstream-private-error')));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'bars/EURUSD-D1.json'),'utf8')),previous);
  } finally {
    console.warn = warn;
    await fs.rm(dir,{recursive:true,force:true});
  }
});

test('historical provider errors keep the API contract and expose only allowlisted diagnostic categories', async () => {
  const { DukascopyProvider } = require('../../backend/quant/providers.cjs');
  const input = {symbol:{dukascopy:'eurusd'},timeframe:'D1',from:day(1),to:day(2)};
  const cases = [
    [{code:'DUKASCOPY_ACCESS_DENIED',status:403}, 'access-denied', 'provider access denied'],
    [{name:'RateLimitError',status:429}, 'rate-limited', 'provider rate limited'],
    [{code:'ETIMEDOUT'}, 'connection', 'provider connection failed'],
    [{code:'private-custom-code'}, undefined, 'provider request failed'],
  ];
  const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'fynx-provider-'));
  try {
    for (const [fields, category, stage] of cases) {
      const provider = new DukascopyProvider({download: async () => {throw Object.assign(Error('private-upstream-url'),fields);}});
      await assert.rejects(() => provider.history(input), error => {
        assert.equal(error.code,'PROVIDER_UNAVAILABLE');
        assert.equal(error.status,503);
        assert.equal(error.providerFailure,category);
        assert.ok(!JSON.stringify(error).includes('private-upstream-url'));
        return true;
      });
      await assert.rejects(() => loadBars(dir,{id:'EURUSD',dukascopy:'eurusd'},{from:input.from,to:input.to},provider), error => {
        assert.equal(error.message,'EURUSD: '+stage+'; no previous observations available.');
        return true;
      });
    }
    await assert.rejects(() => new DukascopyProvider({download:{}}).history(input), {code:'PROVIDER_NOT_INSTALLED'});
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
test('installed Dukascopy dependency exposes the expected downloader without network access', () => {
  assert.equal(typeof require('dukascopy-node').getHistoricalRates,'function');
});


const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const nowAfterRollover = Date.parse('2026-11-29T05:45:00Z');
const row = (title,date) => ({title,date,country:'USD',impact:'High'});
const weeklyFixture = [
  row('JOLTS Job Openings','2026-12-01T10:00:00-05:00'),
  row('ISM Manufacturing PMI','2026-12-01T10:00:00-05:00'),
  row('ISM Services PMI','2026-12-03T10:00:00-05:00'),
  row('Employment Situation','2026-12-04T08:30:00-05:00'),
];
async function publicFixture(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fynx-market-calendar-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const now='2026-11-23T15:14:32Z';
  const values={
    'bars/EURUSD-D1.json':require('../../assets/data/research/bars/EURUSD-D1.json'),
    'factors.json':{asOf:now,calendarAvailable:false},
    'edge.json':{generatedAt:now},
    'events.json':{generatedAt:now,fixture:'existing Market Memory archive'},
    'manifest.json':{version:1,generatedAt:now},
    'calendar.json':{from:'2026-11-22',to:'2026-11-29T00:00:00Z',updatedAt:now,events:[],nextWeek:[]},
  };
  await fs.mkdir(path.join(dir,'bars'));
  const files=Object.fromEntries(Object.entries(values).map(([name,value])=>[name,JSON.stringify(value)+'\n']));
  await Promise.all(Object.entries(files).map(([name,value])=>fs.writeFile(path.join(dir,name),value)));
  return {dir, files, readFile:name=>fs.readFile(path.join(dir,name),'utf8')};
}
for(const mixed of [false,true])test(`${mixed?'rejected mixed-source':'all-stale'} markets fail before writes; independent fallback changes only the validated calendar`,async(t)=>{
  const {dir,files,readFile}=await publicFixture(t);
  if(mixed){
    const prices=JSON.parse(files['bars/EURUSD-D1.json']);
    Object.assign(prices,{source:'Dukascopy + Yahoo',recentSource:'Yahoo Finance (scaled to Dukascopy)',recentFrom:prices.to});
    files['bars/EURUSD-D1.json']=JSON.stringify(prices)+'\n';
    await fs.writeFile(path.join(dir,'bars/EURUSD-D1.json'),files['bars/EURUSD-D1.json']);
  }
  let priceAttempts=0, calendarAttempts=0;
  await assert.rejects(refresh(dir,{markets:[{id:'EURUSD'}],provider:{
    async history(){priceAttempts++;throw Object.assign(Error('synthetic source denial'),{providerFailure:'access-denied'});}
  }}),{code:mixed?MARKET_PROVENANCE:MARKET_STALE});
  assert.equal(priceAttempts,1);
  for(const [name,bytes] of Object.entries(files))assert.equal(await readFile(name),bytes,name);
  const data=await refreshCalendarOnly(dir,{now:()=>nowAfterRollover,fetchSchedule:async()=>{calendarAttempts++;return weeklyFixture;}});
  assert.equal(calendarAttempts,1);
  assert.equal(data.from,'2026-11-29');
  assert.equal(data.to,'2026-12-06T00:00:00.000Z');
  assert.equal(data.updatedAt,'2026-11-29T05:45:00.000Z');
  assert.deepEqual(data.events.map(({title,time})=>[title,time]),[
    ['JOLTS Job Openings','2026-12-01T15:00:00.000Z'],
    ['ISM Manufacturing PMI','2026-12-01T15:00:00.000Z'],
    ['ISM Services PMI','2026-12-03T15:00:00.000Z'],
    ['Employment Situation','2026-12-04T13:30:00.000Z'],
  ]);
  assert(data.events.every(event=>event.timing==='scheduled'&&event.actual===null));
  assert.deepEqual(JSON.parse(await readFile('calendar.json')),data);
  for(const [name,bytes] of Object.entries(files))if(name!=='calendar.json')assert.equal(await readFile(name),bytes,name);
});
test('calendar-only fallback preserves the archive on a failed, old-week or unusable response',async(t)=>{
  const {dir,files,readFile}=await publicFixture(t);
  let fetches=0;
  await assert.rejects(refreshCalendarOnly(dir,{now:()=>Date.parse('2026-11-29T00:45:00Z'),fetchSchedule:async()=>{fetches++;return weeklyFixture;}}),/has not rolled over/);
  assert.equal(fetches,0,'do not fetch the old provider week in the UTC rollover gap');
  for(const fetchSchedule of [
    async()=>{throw Error('Fixture unavailable');},
    async()=>[],
    async()=>[row('Old schedule','2026-11-27T08:30:00-05:00')],
    async()=>[{...weeklyFixture[0],country:''}],
    async()=>[{...weeklyFixture[0],country:'All'}],
  ]){
    await assert.rejects(refreshCalendarOnly(dir,{now:()=>nowAfterRollover,fetchSchedule}));
    for(const [name,bytes] of Object.entries(files))assert.equal(await readFile(name),bytes,name);
  }
});
test('calendar-only fallback retains valid same-week preview rows but never advances market timestamps',async(t)=>{
  const {dir,files,readFile}=await publicFixture(t);
  const prior={...JSON.parse(files['calendar.json']),from:'2026-11-29',to:'2026-12-06T00:00:00Z',updatedAt:'2026-11-29T05:30:00Z',
    nextWeek:[
      {title:'Current week is not a preview',time:'2026-12-01T15:00:00Z'},
      {title:'Verified preview',time:'2026-12-08T15:00:00Z'},
      {title:'Outside the next week',time:'2026-12-13T00:00:00Z'},
    ]};
  await fs.writeFile(path.join(dir,'calendar.json'),JSON.stringify(prior));
  const result=await refreshCalendarOnly(dir,{now:()=>nowAfterRollover,fetchSchedule:async()=>weeklyFixture});
  assert.deepEqual(result.nextWeek.map(e=>e.title),['Verified preview']);
  assert.equal(result.nextWeekCheckedAt,'2026-11-29T05:30:00.000Z');
  assert.equal(result.to,'2026-12-06T00:00:00.000Z');
  await assert.rejects(refreshCalendarOnly(dir,{now:()=>nowAfterRollover-1000,fetchSchedule:async()=>weeklyFixture}),/newer calendar/);
  assert.deepEqual(JSON.parse(await readFile('calendar.json')),result);
  const expiredPreview=await refreshCalendarOnly(dir,{now:()=>Date.parse('2026-11-30T05:35:00Z'),fetchSchedule:async()=>weeklyFixture});
  assert.deepEqual(expiredPreview.nextWeek,[],'refreshing this week does not renew old preview rows');
  assert.equal(await readFile('manifest.json'),files['manifest.json']);
});

function runBlock(workflow,step) {
  const chunk=workflow.split('      - name: '+step+'\n')[1]?.split('\n      - name: ')[0];
  assert(chunk,'Workflow step missing: '+step);
  const pos=chunk.indexOf('        run: |\n');
  assert(pos>=0,'Workflow run block missing: '+step);
  return chunk.slice(pos+15).split('\n').map(line=>line.slice(10)).join('\n');
}
test('mixed-history CLI failure enables only calendar recovery; missing or corrupt archives fail normally',async(t)=>{
  const repo=path.resolve(__dirname,'../..');
  const workflow=await fs.readFile(path.join(repo,'.github/workflows/refresh-public-research.yml'),'utf8');
  for(const mode of ['mixed','missing','corrupt']){
    const {dir,files,readFile}=await publicFixture(t),pricesPath='bars/EURUSD-D1.json';
    if(mode==='mixed'){
      const prices=JSON.parse(files[pricesPath]);
      Object.assign(prices,{source:'Dukascopy + Yahoo',recentSource:'Yahoo Finance (scaled to Dukascopy)',recentFrom:prices.to});
      files[pricesPath]=JSON.stringify(prices)+'\n';
      await fs.writeFile(path.join(dir,pricesPath),files[pricesPath]);
    }else if(mode==='missing'){
      await fs.rm(path.join(dir,pricesPath));delete files[pricesPath];
    }else{
      files[pricesPath]='{invalid fixture';await fs.writeFile(path.join(dir,pricesPath),files[pricesPath]);
    }
    // Child-process-only injection: run the real executable without contacting
    // a provider or changing the archive writer/publication implementation.
    const preload=path.join(dir,'offline-provider.cjs');
    await fs.writeFile(preload,`
      require(${JSON.stringify(path.join(repo,'backend/quant/common.cjs'))}).symbols=()=>[{id:'EURUSD'}];
      require(${JSON.stringify(path.join(repo,'backend/quant/providers.cjs'))}).DukascopyProvider.prototype.history=async()=>{
        throw Object.assign(Error('private-upstream-fixture'),{providerFailure:'access-denied'});
      };
      global.fetch=async()=>{throw Error('Unexpected network request in offline test');};
    `);
    const expected=mode==='mixed'?78:1;
    const cli=spawnSync(process.execPath,['--require',preload,path.join(repo,'scripts/refresh-public-research.cjs'),dir],{cwd:repo,encoding:'utf8'});
    assert.equal(cli.status,expected,cli.stderr);
    assert.doesNotMatch(cli.stderr,/private-upstream-fixture/);
    if(mode==='mixed')assert.match(cli.stderr,/complete primary-provider refresh is required/);
    const out=path.join(dir,'workflow-output');await fs.writeFile(out,'');
    const gate=spawnSync('bash',['-c','node() { command "$FYNX_TEST_NODE" --require "$FYNX_TEST_PRELOAD" "$1" "$FYNX_TEST_ARCHIVE"; }\n'+runBlock(workflow,'Refresh from market publishers')],{
      cwd:repo,encoding:'utf8',env:{...process.env,FYNX_TEST_NODE:process.execPath,FYNX_TEST_PRELOAD:preload,FYNX_TEST_ARCHIVE:dir,GITHUB_OUTPUT:out,RUNNER_TEMP:dir}
    });
    assert.equal(gate.status,expected,gate.stderr);
    assert.equal(await fs.readFile(out,'utf8'),mode==='mixed'?'mode=calendar-only\n':'');
    for(const [name,bytes] of Object.entries(files))assert.equal(await readFile(name),bytes,mode+': '+name);
    if(mode==='missing')await assert.rejects(readFile(pricesPath),{code:'ENOENT'});
  }
});
test('only recognized market-unavailable exits enable workflow fallback and the failed market step remains failed',async(t)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fynx-calendar-action-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const workflow=await fs.readFile(path.resolve(__dirname,'../../.github/workflows/refresh-public-research.yml'),'utf8');
  assert.match(workflow,/failure\(\) && steps\.market\.outputs\.mode == 'calendar-only'/);
  assert.match(workflow,/steps\.calendar\.outcome == 'success'/);
  for(const [code,expected] of [[0,'mode=full\n'],[78,'mode=calendar-only\n'],[1,'']]){
    const out=path.join(dir,'out');await fs.writeFile(out,'');
    const result=spawnSync('bash',['-c','node() { return "$MOCK_EXIT"; }\n'+runBlock(workflow,'Refresh from market publishers')],{
      env:{...process.env,MOCK_EXIT:String(code),GITHUB_OUTPUT:out,RUNNER_TEMP:dir},encoding:'utf8'
    });
    assert.equal(result.status,code,result.stderr);
    assert.equal(await fs.readFile(out,'utf8'),expected);
  }
});
test('calendar-only publication stages one path and refuses pre-staged market data or hosting changes',async(t)=>{
  const workflow=await fs.readFile(path.resolve(__dirname,'../../.github/workflows/refresh-public-research.yml'),'utf8');
  for(const mode of ['calendar-only','staged-market','missing-hosting-guard']){
    const temp=await fs.mkdtemp(path.join(os.tmpdir(),'fynx-calendar-index-'));
    t.after(()=>fs.rm(temp,{recursive:true,force:true}));
    const cwd=path.join(temp,'public-research'),folder=path.join(cwd,'assets/data/research');
    await fs.mkdir(folder,{recursive:true});
    const git=(...args)=>{
      const result=spawnSync('git',args,{cwd,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      return result.stdout.trim();
    };
    git('init','-q');
    await fs.writeFile(path.join(folder,'calendar.json'),'old calendar');
    await fs.writeFile(path.join(folder,'manifest.json'),'market manifest');
    if(mode!=='missing-hosting-guard')await fs.writeFile(path.join(cwd,'vercel.json'),'{"git":{"deploymentEnabled":false}}');
    git('add','--all');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Fixture');
    await fs.writeFile(path.join(folder,'calendar.json'),'validated calendar');
    await fs.writeFile(path.join(folder,'manifest.json'),'unpublished market artifact');
    if(mode==='staged-market')git('add','--','assets/data/research/manifest.json');
    // Local only: override the final push so the test cannot publish anywhere.
    const result=spawnSync('bash',['-c','git() { if [[ "$1" == push ]]; then echo "synthetic push only"; else command git "$@"; fi; }\n'+runBlock(workflow,'Publish validated snapshot paths')],{
      env:{...process.env,PUBLISH_MODE:'calendar-only',RUNNER_TEMP:temp},encoding:'utf8'
    });
    if(mode==='calendar-only'){
      assert.equal(result.status,0,result.stderr);
      assert.match(result.stdout,/synthetic push only/);
      assert.equal(git('diff-tree','--no-commit-id','--name-only','-r','HEAD'),'assets/data/research/calendar.json');
      assert.equal(git('show','HEAD:assets/data/research/manifest.json'),'market manifest');
    }else{
      assert.notEqual(result.status,0,mode+" should stop publication: "+result.stdout+result.stderr);
      assert.doesNotMatch(result.stdout,/synthetic push only/);
      assert.equal(git('log','-1','--format=%s'),'Fixture');
    }
  }
});
