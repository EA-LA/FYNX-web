const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {JSDOM} = require('jsdom');
async function checkPublicReplay() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'journal.html'), 'utf8');
  const app = html.match(/<script type="module">([\s\S]*?function attachTradesListener\(\)[\s\S]*?)<\/script>/)?.[1];
  assert.ok(app, 'the public Journal app script is present');
  const dom = new JSDOM(html, {url:'https://fixture.invalid/journal.html', runScripts:'outside-only'});
  const w = dom.window, at = id => w.document.getElementById(id);
  const RealDate = Date;
  w.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-11-29T12:00:00Z'])); } };
  let authCallback, pending, sequence = 0;
  w.crypto.randomUUID = () => `synthetic-save-${++sequence}`;
  const feeds = [], charts = new Map(), coachInputs = [];
  w.Chart = class {
    constructor(el,cfg) { this.data=cfg.data; this.options=cfg.options; charts.set(el.id,this); }
    update(){}
  };
  w.FynxJournalCoach = {render(trades){
    coachInputs.push(trades);
    at('coachBox').innerHTML = '<p>Coach fixture</p>';
  }};
  Object.assign(w, {
    app:{}, auth:{}, getFirestore:()=>null, collection:()=>null, query:()=>null, orderBy:()=>null,
    onAuthStateChanged:(_,fn)=>{authCallback=fn; fn({uid:'synthetic'});},
    onSnapshot:(_,fn)=>{feeds.push(rows=>fn({forEach:add=>rows.forEach(([id,data])=>add({id,data:()=>data}))}));return ()=>{};},
    escapeHTML:String, Timestamp:{fromDate:d=>({toDate:()=>d})},
    save: (domain,id,trade)=>new Promise((resolve,reject)=>pending={domain,id,trade,resolve,reject})
  });
  const module = app.replace(/^\s*import .*;\r?$/gm,'')
    .replace('await authPersistenceReady;', '')
    .replace("const {requireSync, save} = await import('./assets/js/account-sync.js?v=20261115-intelligence-1');", 'const requireSync = async () => {};');
  const until = async cond => {
    for (let i = 0; i < 20; i++) {
      if (cond()) return;
      await Promise.resolve();
    }
    assert.fail('journal fixture did not settle: ' + at('tradeSaveStatus')?.textContent);
  };
  const open = key => w.document.querySelector(`button[data-view="${key}"]`).click();
  const symbol = () => at('replaySummary').querySelector('.l b')?.textContent ?? null;
  const note = () => at('replaySummary').textContent;
  const filter = value => {at('journalRange').value=value;at('journalRange').dispatchEvent(new w.Event('change'));};
  const row = (symbol,date,id) => ({symbol,date,id,session:'Asia',pl:10});
  const older = ['older',row('EUR/USD','2026-11-10','same-legacy-value')];
  const newer = ['newer',row('XAU/USD','2026-11-20','same-legacy-value')];
  const legacy = [undefined,row('USD/CAD','2026-11-01','earliest')];
  const publish = (...rows)=>feeds.at(-1)(rows);
  const saveForm = async (symbol,date,currency='') => {
    open('entry');
    for (const [id,value] of Object.entries({fSymbol:symbol,fDate:date,fEntry:'100',fSL:'90',fTP:'120',fRealizedPL:'15',fCurrency:currency})) at(id).value=value;
    pending = null;
    at('saveTradeBtn').click();
    await until(()=>pending !== null);
    return pending;
  };
  const saved = () => until(()=>!at('saveTradeBtn').disabled);
  try {
    w.eval(module);
    publish(older,newer); open('replay');
    assert.equal(symbol(),'XAU/USD','initial replay opens the latest date');
    at('prevTradeBtn').click();
    assert.equal(symbol(),'EUR/USD');
    publish(older,newer);
    assert.equal(symbol(),'EUR/USD','refresh must not jump to another trade');
    publish(legacy,older,newer);
    assert.equal(symbol(),'EUR/USD','inserting an older trade does not shift the selection index');
    at('prevTradeBtn').click();
    publish(legacy,older,newer);
    assert.equal(symbol(),'USD/CAD','snapshot adapters without a document ID use the existing payload ID');
    publish(older,newer);
    assert.match(note(),/no longer available/);
    at('prevTradeBtn').click();
    assert.equal(symbol(),'XAU/USD','an explicit action can select a different trade');

    const first = await saveForm('BTC/USD','2026-11-04');
    publish([first.id,{...first.trade,id:'not-the-document-id'}],older,newer);
    first.resolve(); await saved();
    assert.equal(symbol(),'BTC/USD','snapshot before save acknowledgement still replays the document that was saved');
    assert.equal(first.id,first.trade.id);
    assert.equal(first.domain,'journalTrades');
    assert.deepEqual(Object.keys(first.trade).sort(),['createdAt','date','dateTs','entry','id','notes','pl','pnlSource','session','sl','symbol','tp']);

    const later = await saveForm('ETH/USD','2026-10-01');
    filter('30'); later.resolve(); await saved();
    assert.match(note(),/waiting for the saved trade/i);
    publish([later.id,later.trade],older,newer);
    assert.match(note(),/outside the selected date range/);
    assert.equal(at('journalRange').value,'30');
    filter('all');
    assert.equal(symbol(),'ETH/USD','widening the range restores the exact save selection');

    const failure = await saveForm('GBP/USD','2026-11-02');
    failure.reject(new Error('Fixture connection failed')); await saved();
    assert.equal(at('fSymbol').value,'GBP/USD');
    assert.match(at('tradeSaveStatus').textContent,/fixture connection failed/i);
    open('replay');
    assert.equal(symbol(),'ETH/USD','a failed save cannot replace the selected replay trade');

    const stale = await saveForm('USD/JPY','2026-11-07');
    authCallback({uid:'synthetic'}); // Same UID, new listener epoch.
    feeds[0]([[stale.id,stale.trade]]);
    assert.equal(symbol(),null,'ignore a callback from the prior listener');
    publish(older,newer);
    stale.resolve(); await saved();
    assert.equal(w.document.querySelector('.view.active').id,'view-entry');
    assert.equal(at('fSymbol').value,'USD/JPY');
    assert.equal(at('tradeSaveStatus').textContent,'');
    open('replay');
    assert.equal(symbol(),'XAU/USD','do not adopt the prior epoch’s selection');
    // The free view reads recorded units without rewriting original snapshot rows.
    const usdUp=['usd1',{...row('EURUSD','2026-11-27','usd1'),currency:' usd ',pl:100}];
    const usdDown=['usd2',{...row('XAUUSD','2026-11-28','usd2'),currency:'USD',pl:-40}];
    const jpy=['jpy1',{...row('USDJPY','2026-11-27','jpy1'),currency:'JPY',pl:-100}];
    const unknown=['unknown1',{...row('BTCUSD','2026-11-29','unknown1'),pl:20}];
    const data = id => charts.get(id).data.datasets[0];
    publish(usdUp,usdDown); open('dash');
    assert.equal(at('kpiPL').textContent,'USD 60');
    assert.match(at('sessionList').textContent,/USD 60/);
    assert.deepEqual(Array.from(data('equityChart').data),[100,60]);
    assert.equal(data('sessionPLChart').label,'Net P/L (USD)');
    open('coach');
    assert.match(at('coachBox').textContent,/Amounts in USD/);
    const callsBeforeMix = coachInputs.length;

    publish(usdUp,jpy,usdDown,unknown);
    assert.equal(at('kpiPL').textContent,'—');
    assert.match(at('kpiPLUnit').textContent,/requires one recorded currency/);
    assert.doesNotMatch(at('sessionList').textContent,/USD 60|JPY -100/);
    assert.equal(data('equityChart').data.length,0);
    assert.equal(data('sessionPLChart').data.length,0);
    assert.equal(data('winTrendChart').data.length,4,'win signs can still be counted');
    assert.equal(coachInputs.length,callsBeforeMix,'mixed rows never reach the coach calculation');
    assert.match(at('coachBox').textContent,/requires one recorded currency/);
    assert.match(at('streakBox').textContent,/JPY.*Maximum drawdownJPY 100/);
    assert.match(at('streakBox').textContent,/USD.*Maximum drawdownUSD 40/);
    assert.match(at('streakBox').textContent,/Currency not recorded for 1 trade/);
    const dayRows=[...at('calendarBox').querySelectorAll('.journal-day')];
    assert.deepEqual(dayRows.map(el=>el.textContent),[
      '2026-11-27JPY -100USD 100', '2026-11-28USD -40', '2026-11-29Currency not recorded for 1 trade.'
    ]);
    assert.equal(w.FynxJournal.trades()[0].currency,' usd ','display normalization does not alter trade data');

    publish(unknown); open('replay');
    assert.match(note(),/20 · Currency not recorded/);
    assert.doesNotMatch(note(),/\$/);
    assert.equal(at('kpiPL').textContent,'—','legacy-only data is not treated as USD');
    assert.equal(at('kpiWin').textContent,'100.0%','counts and sign-based win rate stay accurate');
    assert.equal(at('streakBox').querySelectorAll('.journal-metrics').length,0);
    publish(['jpy-older',{...jpy[1],date:'2026-09-08'}],usdUp,usdDown);
    filter('30');
    assert.equal(at('kpiPL').textContent,'USD 60','changing to a single recorded currency restores numerical charts and totals');
    assert.deepEqual(Array.from(data('equityChart').data),[100,60]);
    filter('all');
    const recorded = await saveForm('SYNTH-EURUSD','2026-11-29',' jPy ');
    assert.equal(recorded.trade.currency,'JPY','use the recorded account currency, not a currency inferred from the symbol');
    assert.equal(recorded.trade.pl,15);
    publish([recorded.id,recorded.trade]);
    recorded.resolve(); await saved();
    assert.match(note(),/JPY 15/);
    assert.equal(at('fCurrency').value,'','a successful save clears the optional field for the next trade');
    assert.equal(at('kpiPL').textContent,'JPY 15');
    console.log('journal.html: by-currency P/L, drawdown, daily totals and unknown currency behavior passed');
    console.log('journal.html: Replay identity, snapshot/save order, date filters and stale callbacks passed');
  } finally {
    w.close();
  }
}
(async () => {
  for (const name of ['journal.html', 'trader-journal.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
    const start = html.indexOf('    async function saveTradeLive(){');
    const end = html.indexOf('    const saveTradeButton', start);
    assert(start >= 0 && end > start, `${name}: journal save function exists`);
    const fields = {fSymbol:'EURUSD',fDate:'2026-09-15',fEntry:'1.1',fSL:'1.09',fTP:'1.12',fNotes:'Regression check',fRealizedPL:'-50',fSession:'London',fCurrency:''};
    let saved;
    const context = vm.createContext({
      document:{getElementById:id=>({value:fields[id]})},
      crypto:{randomUUID:()=> 'test-id'},
      Timestamp:{fromDate:value=>({toDate:()=>value})},serverTimestamp:()=> 'server-time',
      tradesCol:()=>({}),doc:()=>({}),setDoc:async(ref,value)=>{saved=value;},saveSharedJournal:async(id,value)=>{saved=value;},
      clearForm:()=>{},setActiveView:()=>{}
    });
    if (name === 'journal.html') {
      const currencyHelper = html.match(/function resultCurrency\(trade\) \{[\s\S]*?\n    \}/)?.[0];
      assert.ok(currencyHelper, 'use the exact public Journal currency recognition helper');
      vm.runInContext(currencyHelper,context);
    }
    vm.runInContext(html.slice(start,end),context);
    await context.saveTradeLive();
    assert.equal(saved.pl,-50,`${name}: a losing result must remain a loss regardless of target prices`);
    assert.equal(saved.pnlSource,'user-reported');
    assert.equal(saved.session,'London');
    fields.fRealizedPL='';saved=undefined;
    await assert.rejects(context.saveTradeLive(),/actual realized P\/L/);
    assert.equal(saved,undefined,'Invalid trades must not reach storage');
    fields.fRealizedPL='0';await context.saveTradeLive();assert.equal(saved.pl,0,'Breakeven is valid');
    if (name === 'journal.html') {
      assert.equal(Object.hasOwn(saved,'currency'),false,'a blank field keeps the legacy payload shape');
      fields.fCurrency='   '; await context.saveTradeLive();
      assert.equal(Object.hasOwn(saved,'currency'),false);
      for (const invalid of ['USD1', 'US', 'XXX', '$US', 'USD/EUR']) {
        fields.fCurrency=invalid; saved=undefined;
        await assert.rejects(context.saveTradeLive(),/three-letter currency code/);
        assert.equal(saved,undefined,'an invalid currency does not write a trade');
      }
      fields.fCurrency=' jPy '; await context.saveTradeLive();
      assert.equal(saved.currency,'JPY'); assert.equal(saved.pl,0);
    }
    console.log(`${name}: realized P/L, session, and validation checks passed`);
  }
  await checkPublicReplay();
})().catch(error=>{console.error(error);process.exitCode=1;});
