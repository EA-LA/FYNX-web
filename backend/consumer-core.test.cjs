const test=require('node:test'),assert=require('node:assert/strict');
const {run,PLANS,planForSubscription}=require('./consumer-core.cjs');
const usdAnalytics=trades=>run('analytics',{},trades.map(trade=>({currency:'USD',...trade})));
const risk={balance:10000,riskPct:1,entry:100,stop:98,target:104,multiplier:1,rate:1};
test('three monthly USD tiers unlock six, seven, eight products',()=>{assert.deepEqual(Object.values(PLANS).map(p=>[p.cents,p.products.length,p.saved]),[[599,6,25],[1099,7,100],[3099,8,500]]);});
test('actual journal metrics and drawdown',()=>{const r=usdAnalytics([{pl:100},{pl:-40},{pl:20}]);assert.equal(r.netPL,80);assert.equal(r.maxDrawdown,40);assert.equal(r.profitFactor,3);assert.deepEqual(r.curve,[100,60,80]);});
test('risk sizing and scenario budgets',()=>{const r=run('risk',risk);assert.equal(r.units,50);assert.equal(r.lossAtStop,100);assert.equal(r.profitAtTarget,200);assert.deepEqual(run('scenarios',risk).scenarios.map(x=>x.riskBudget),[50,100,150,200]);assert.throws(()=>run('risk',{...risk,stop:101}));});
test('paid risk scenarios support the minimum valid base risk without clamping the half-risk case',()=>{
 const input={...risk,riskPct:0.01};
 const result=run('scenarios',input);
 assert.equal(result.base.riskBudget,1);
 assert.deepEqual(result.scenarios.map(x=>x.riskBudget),[0.5,1,1.5,2]);
 assert.deepEqual(result.scenarios.map(x=>x.units),[0.25,0.5,0.75,1]);
 assert.throws(()=>run('risk',{...input,riskPct:0.005}),/Risk percent/);
 assert.throws(()=>run('scenarios',{...input,riskPct:0.005}),/Risk percent/);
});
test('paid scenario risk preserves the existing maximum risk cap',()=>{
 const result=run('scenarios',{...risk,riskPct:80});
 assert.deepEqual(result.scenarios.map(x=>x.riskBudget),[4000,8000,10000,10000]);
 assert.throws(()=>run('scenarios',{...risk,riskPct:101}),/Risk percent/);
});
test('process review and watchlist persist meaningful inputs',()=>{assert.equal(run('review',{notes:'Wait for confirmation',plan:true,risk:true}).score,40);assert.deepEqual(run('watchlist',{symbols:['aapl','AAPL','BTCUSD']}).symbols,['AAPL','BTCUSD']);});
test('paid research watchlists preserve full notes and reject over-limit notes instead of truncating',()=>{
 const symbols=['aapl'];
 for(const notes of ['', '  preserve spacing\n', 'x'.repeat(2000)])assert.equal(run('watchlist',{symbols,notes}).notes,notes);
 assert.equal(run('watchlist',{symbols}).notes,'');
 assert.throws(()=>run('watchlist',{symbols,notes:'x'.repeat(2001)}),/2,000 characters/);
 assert.throws(()=>run('watchlist',{symbols,notes:'a'.repeat(1999)+'😀'}),/2,000 characters/);
});
test('Pro process review accepts optional blank notes without weakening other validation',()=>{for(const notes of [undefined,'','   ']){const r=run('review',{notes,plan:true,risk:false});assert.equal(r.notes,'');assert.equal(r.score,20);assert.deepEqual(r.completed,['plan']);assert.deepEqual(r.missing,['risk','event','execution','review']);}assert.equal(run('review',{notes:'  Wait for confirmation  ',plan:true}).notes,'Wait for confirmation');assert.throws(()=>run('review',{notes:'X'.repeat(2001)}),/Trade Review notes must be 2,000 characters or fewer/);});
test('CSV quotes and blocks spreadsheet formulas',()=>{const r=run('export',{},[{symbol:'=IMPORTXML("x")',pl:-5,notes:'a,b\nline'}]);assert.match(r.csv,/"'=IMPORTXML/);assert.match(r.csv,/"a,b\nline"/);});
test('Pro journal CSV exports signed realized P/L as spreadsheet numbers',()=>{
 const trades=[{date:'2026-11-22',symbol:'EURUSD',session:'NY',pl:-5.25,notes:'Loss'},{date:'2026-11-22',symbol:'XAUUSD',session:'NY',pl:'-2.5',notes:'Loss'},{date:'2026-11-22',symbol:'SPY',session:'NY',pl:4.5,notes:'Win'}];
 const r=run('export',{},trades);
 assert.match(r.csv,/"-5\.25"/);
 assert.match(r.csv,/"-2\.5"/);
 assert.match(r.csv,/"4\.5"/);
 assert.doesNotMatch(r.csv,/"'-5\.25"/);
 assert.equal(r.rows,3);
});
test('Pro journal CSV neutralizes formula prefixes behind invisible characters',()=>{
 const trades=[
  {date:'2026-11-22',symbol:' \uFEFF=IMPORTXML("x")',session:'\t+1+2',pl:-5,notes:'\u0000-1+2'},
  {date:'2026-11-22',symbol:'EURUSD',session:'NY',pl:'=2+2',notes:'\u200b@HYPERLINK("x")'}
 ];
 const r=run('export',{},trades);
 assert.ok(r.csv.includes('"\' \uFEFF=IMPORTXML(""x"")"'));
 assert.ok(r.csv.includes('"\'\t+1+2"'));
 assert.ok(r.csv.includes('"\'\u0000-1+2"'));
 assert.ok(r.csv.includes('"\'=2+2"'));
 assert.ok(r.csv.includes('"\'\u200b@HYPERLINK(""x"")"'));
 assert.ok(r.csv.includes('"-5"'));
});
test('portfolio long/short stress preserves signs',()=>{const r=run('portfolio',{balance:10000,shock:-5,positions:[{symbol:'A',value:6000},{symbol:'B',value:-2000}]});assert.equal(r.scenarioPL,-200);assert.equal(r.grossExposure,8000);assert.equal(r.scenarioEquity,9800);});
test('simulation endpoints and bounds',()=>{const d={balance:10000,riskPct:1,winRate:0,rewardRisk:2,trades:10};assert.equal(run('simulation',d).lossFrequency,100);assert.equal(run('simulation',{...d,winRate:100}).lossFrequency,0);assert.deepEqual(run('simulation',d),run('simulation',d));assert.throws(()=>run('simulation',{...d,trades:501}));assert.throws(()=>run('simulation',{...d,balance:1e9,riskPct:20,rewardRisk:20,winRate:100,trades:500}));});
const subscription=()=>({status:'active',livemode:false,metadata:{product:'fynx_consumer_test',fynx_uid:'u',tier:'starter'},items:{data:[{quantity:1,price:{currency:'usd',unit_amount:599,recurring:{interval:'month',interval_count:1}}}]}});
test('entitlement requires matching user, amount, interval, mode and status',()=>{assert.equal(planForSubscription(subscription(),'u'),'starter');for(const mutate of [s=>s.status='canceled',s=>s.livemode=true,s=>s.metadata.fynx_uid='other',s=>s.items.data[0].price.unit_amount=1,s=>s.items.data[0].price.recurring.interval='year',s=>s.metadata.tier='toString']){const s=subscription();mutate(s);assert.equal(planForSubscription(s,'u'),null);}});

test('Professional drawdown simulation rejects fractional trade counts instead of truncating them',()=>{
 const input={balance:10000,riskPct:1,winRate:45,rewardRisk:2};
 for(const trades of [1,10,500,'10'])assert.equal(run('simulation',{...input,trades}).curve.length,Number(trades)+1);
 for(const trades of [1.5,10.5,'499.9'])assert.throws(()=>run('simulation',{...input,trades}),/whole number/);
 for(const trades of [0,501])assert.throws(()=>run('simulation',{...input,trades}),/Trades/);
});

test('paid financial tools reject values coerced to numbers instead of valid decimal inputs',()=>{
 const portfolio={balance:10000,shock:-5,positions:[{symbol:'A',value:6000}]};
 const simulation={balance:10000,riskPct:1,winRate:45,rewardRisk:2,trades:10};
 for(const value of [' ','\t',false,true,[],[0],[1],{},'0x10','0b10',null,undefined]){
  assert.throws(()=>run('portfolio',{...portfolio,shock:value}),/Shock percent/);
  assert.throws(()=>run('portfolio',{...portfolio,positions:[{symbol:'A',value}]}),/Signed position value/);
  assert.throws(()=>run('simulation',{...simulation,winRate:value}),/Win rate/);
 }
 assert.throws(()=>run('risk',{...risk,riskPct:true}),/Risk percent/);
 assert.throws(()=>run('scenarios',{...risk,riskPct:[1]}),/Risk percent/);
});
test('paid financial inputs preserve decimal strings, scientific notation, signed values and explicit zero',()=>{
 const portfolio={balance:10000,shock:-5,positions:[{symbol:'A',value:6000},{symbol:'B',value:-2000}]};
 const expected=run('portfolio',portfolio);
 for(const shock of [' -5.0 ','-5e0','-05.','-0.5e1'])assert.deepEqual(run('portfolio',{...portfolio,shock}),expected);
 assert.deepEqual(run('portfolio',{...portfolio,shock:'0'}),run('portfolio',{...portfolio,shock:0}));
 assert.deepEqual(run('risk',{...risk,riskPct:'1e0'}),run('risk',risk));
 assert.deepEqual(run('simulation',{balance:'10000',riskPct:'1',winRate:'0',rewardRisk:'2',trades:'10'}),run('simulation',{balance:10000,riskPct:1,winRate:0,rewardRisk:2,trades:10}));
});

test('paid Journal Intelligence excludes coercion-only P/L but counts genuine break-even trades',()=>{
 const valid=[{pl:100},{pl:' -40.5 '},{pl:0},{pl:'0'},{pl:'1e1'}];
 const malformed=[{pl:null},{pl:''},{pl:'  '},{pl:false},{pl:true},{pl:[]},{pl:[50]},{pl:'0x10'},{pl:'0b10'},{pl:{}},{pl:Infinity},{pl:'NaN'},{},null];
 const r=usdAnalytics([...valid.slice(0,1),...malformed,...valid.slice(1)]);
 const expected=usdAnalytics(valid);
 assert.equal(r.excludedTrades,malformed.length);
 assert.deepEqual({...r,notice:expected.notice,excludedTrades:expected.excludedTrades},expected);
 assert.equal(r.trades,5);
 assert.equal(r.netPL,69.5);
 assert.equal(r.winRate,40);
 assert.equal(r.expectancy,13.9);
 assert.equal(r.maxDrawdown,40.5);
 assert.deepEqual(r.curve,[100,59.5,59.5,59.5,69.5]);
 assert.match(r.notice,/invalid realized P\/L were omitted/);
 assert.doesNotMatch(expected.notice,/were omitted/);
});
test('paid Journal Intelligence does not fabricate trades from an entirely invalid history',()=>{
 const r=usdAnalytics([{pl:null},{pl:' '},{pl:[]},{pl:false}]);
 assert.equal(r.trades,0);
 assert.equal(r.netPL,0);
 assert.equal(r.winRate,0);
 assert.equal(r.expectancy,0);
 assert.equal(r.profitFactor,null);
 assert.equal(r.maxDrawdown,0);
 assert.deepEqual(r.curve,[]);
 assert.match(r.notice,/invalid realized P\/L were omitted/);
});

test('paid Journal CSV uses the same decimal P/L rules as Journal Intelligence',()=>{
 const values=[100,' -40.5 ',0,'0','1e1','0x10','0b10',[50],false,true,null,'','  ','=2+2'];
 const trades=values.map(pl=>({pl}));
 const report=usdAnalytics(trades);
 const exported=run('export',{},trades);
 assert.equal(report.trades,5);
 assert.equal(report.netPL,69.5);
 assert.equal(exported.rows,values.length);
 const expected=['100','-40.5','0','0','10',"'0x10","'0b10","'50","'false","'true",'','','  ',"'=2+2"];
 assert.deepEqual(exported.csv.split('\r\n').slice(1),expected.map(pl=>'"","","","'+pl+'","",""'));
});
test('paid Journal CSV preserves malformed P/L text escaping and formula defenses',()=>{
 const report=run('export',{},[{pl:' -2.5e0',symbol:'=2+2'},{pl:'  \uFEFF=2+2'},{pl:'bad,"value"'},{pl:'-invalid'},{pl:'0o10'}]);
 assert.ok(report.csv.includes('"\'=2+2","","-2.5"'));
 assert.ok(report.csv.includes('"\'  \uFEFF=2+2"'));
 assert.ok(report.csv.includes('"\'bad,""value"""'));
 assert.ok(report.csv.includes('"\'-invalid"'));
 assert.ok(report.csv.includes('"\'0o10"'));
});

test('Professional simulation uses the midpoint of the two central ending equities for an even path count',()=>{
 const input={balance:10000,riskPct:1,winRate:46.5,rewardRisk:2,trades:1};
 // This fixed seed produces exactly 250 wins and 250 losses for these assumptions.
 const result=run('simulation',input);
 assert.equal(result.paths,500);
 assert.equal(result.lossFrequency,50);
 assert.equal(result.endingEquityP10,9900);
 assert.equal(result.endingEquityP90,10200);
 assert.equal(result.endingEquityMedian,10050);
 assert.equal(result.drawdownP90,1);
 assert.deepEqual(result.curve,[10000,10200]);
});
test('Professional simulation median remains unchanged when both central outcomes coincide',()=>{
 const input={balance:10000,riskPct:1,rewardRisk:2,trades:1};
 for(const [winRate,expected] of [[0,9900],[100,10200]])assert.equal(run('simulation',{...input,winRate}).endingEquityMedian,expected);
});

test('paid Journal Intelligence calculates longest win and loss streaks in realized trade order',()=>{
 const result=usdAnalytics(['+3','2',0,4,-1,'-3',null,'-2',1,2,3,4,-1,0,-1,-1].map(pl=>({pl})));
 assert.equal(result.longestWinStreak,4);
 assert.equal(result.longestLossStreak,3);
 assert.equal(result.trades,15);
 assert.equal(result.netPL,10);
 assert.match(result.notice,/break-even trade ends a streak/);
 assert.match(result.notice,/invalid realized P\/L were omitted/);
});

test('streaks are zero for missing, invalid, or flat realized history',()=>{
 for(const trades of [[],[{pl:null}],[{pl:0},{pl:'-0'}]]){
  const result=usdAnalytics(trades);
  assert.equal(result.longestWinStreak,0);
  assert.equal(result.longestLossStreak,0);
 }
 for(const [pl,expected] of [[1,[1,0]],[-1,[0,1]]]){
  const r=usdAnalytics([{pl}]);assert.deepEqual([r.longestWinStreak,r.longestLossStreak],expected);
 }
});

test('paid Risk Planner and Scenario Comparison show the break-even win rate before costs',()=>{
 const input={balance:10000,riskPct:1,entry:100,stop:98,target:104,multiplier:1,rate:1};
 const long=run('risk',input),short=run('risk',{...input,riskPct:2,stop:102,target:96,multiplier:2,rate:3});
 assert.equal(long.breakEvenWinRate,'33.333%');
 assert.equal(short.breakEvenWinRate,long.breakEvenWinRate);
 assert.match(long.notice,/before fees and slippage, not a forecast/);
 const comparison=run('scenarios',input);
 assert.equal(comparison.breakEvenWinRate,long.breakEvenWinRate);
 assert.equal(comparison.scenarios.length,4);
 assert.ok(comparison.scenarios.every(row=>row.rewardRisk===2&&!Object.hasOwn(row,'breakEvenWinRate')));
 assert.match(comparison.notice,/Changing position size does not change this threshold/);
 assert.equal(run('risk',{...input,target:102}).breakEvenWinRate,'50%');
 assert.equal(run('risk',{...input,target:101}).breakEvenWinRate,'66.667%');
});

test('extreme valid stop and target distances do not display an exact 0% or 100% threshold',()=>{
 const input={balance:10000,riskPct:1,entry:100,stop:99.999999,target:1000000,multiplier:1,rate:1};
 assert.equal(run('risk',input).breakEvenWinRate,'<0.001%');
 assert.equal(run('risk',{...input,entry:100000,stop:1,target:100000.000001}).breakEvenWinRate,'>99.999%');
});

test('paid scenario comparison explains only the requested multipliers that exceed the existing cap',()=>{
 const exact=run('scenarios',{...risk,riskPct:50});
 assert.equal(exact.scenarios.at(-1).riskBudget,10000);
 assert.doesNotMatch(exact.notice,/capped/);
 const single=run('scenarios',{...risk,riskPct:'60'});
 assert.deepEqual(single.scenarios.map(x=>x.riskBudget),[3000,6000,9000,10000]);
 assert.match(single.notice,/2× scenario was capped at 100% of account balance/);
 const two=run('scenarios',{...risk,riskPct:80});
 assert.deepEqual(two.scenarios.map(x=>x.riskBudget),[4000,8000,10000,10000]);
 assert.deepEqual(two.scenarios.map(x=>x.riskMultiplier),[0.5,1,1.5,2]);
 assert.match(two.notice,/1\.5× and 2× scenarios were capped at 100% of account balance/);
 assert.match(two.notice,/shows the requested multiplier/);
 assert.equal(two.breakEvenWinRate,exact.breakEvenWinRate);
});

test('Professional simulator counts paths that reach fixed drawdown thresholds',()=>{
 const initial={balance:1,riskPct:20,winRate:0,rewardRisk:2,trades:1};
 const result=input=>run('simulation',{...initial,...input});
 const thresholds=r=>[r.pathsReachingTenPercentDrawdown,r.pathsReachingTwentyPercentDrawdown];
 assert.deepEqual(thresholds(result({})),['100%','100%'],'an exact 20% first loss counts despite floating-point error');
 assert.deepEqual(thresholds(result({riskPct:10})),['100%','0%'],'an exact 10% first loss counts');
 assert.deepEqual(thresholds(result({riskPct:6,trades:2})),['100%','0%'],'cumulative losses cross 10%');
 assert.deepEqual(thresholds(result({winRate:100,trades:4})),['0%','0%']);
 const oneTradeMixed=result({winRate:50});
 assert.deepEqual(thresholds(oneTradeMixed),[oneTradeMixed.lossFrequency+'%',oneTradeMixed.lossFrequency+'%']);
 const mixed=result({winRate:50,trades:10});
 assert.ok(parseFloat(mixed.pathsReachingTwentyPercentDrawdown)>mixed.lossFrequency,'recovered paths still count');
 assert.match(mixed.notice,/even if they recovered/);
});

test('paid Trade Review explains the note limit without altering valid content or optional blanks',()=>{
 const notes='A'.repeat(1989)+'\n\nKeep tail';
 assert.equal(notes.length,2000);
 assert.equal(run('review',{notes,plan:true}).notes,notes);
 assert.throws(()=>run('review',{notes:notes+'!'}),/Shorten your note before running or saving/);
 assert.throws(()=>run('review',{notes:null}),/Trade Review notes must be text/);
 assert.equal(run('review',{notes:' '.repeat(2001)}).notes,'');
});

test('paid Journal Intelligence compares full history with the last 20 valid realized records',()=>{
 const old=Array(5).fill(100),recent=[...Array(10).fill(5),...Array(10).fill(-2)];
 const result=usdAnalytics([...old,...recent.slice(0,10),null,...recent.slice(10),''].map(pl=>({pl})));
 assert.equal(result.trades,25);
 assert.equal(result.netPL,530);
 assert.equal(result.winRate,60);
 assert.equal(result.recentTrades,20);
 assert.equal(result.recentWinRate,'50%');
 assert.equal(result.recentNetPL,30);
 assert.match(result.notice,/last 20 dated trades with valid realized P\/L/);
});

test('recent Journal stats use the available sample and do not imply zero win rate with no valid trades',()=>{
 const sparse=usdAnalytics(['4',0,-1,null].map(pl=>({pl})));
 assert.deepEqual([sparse.recentTrades,sparse.recentWinRate,sparse.recentNetPL],[3,'33.3%',3]);
 const empty=usdAnalytics([{pl:null}]);
 assert.deepEqual([empty.recentTrades,empty.recentWinRate,empty.recentNetPL],[0,null,null]);
});

test('paid Journal Intelligence distinguishes average payoff from aggregate profit factor',()=>{
 const result=usdAnalytics([90,'30',-20,-10,-30,0,null,''].map(pl=>({pl})));
 assert.equal(result.averageWin,60);
 assert.equal(result.averageLoss,-20);
 assert.equal(result.payoffRatio,3);
 assert.equal(result.profitFactor,2);
 assert.equal(result.trades,6);
 assert.match(result.notice,/requires at least one of each/);
});

test('paid Journal payoff reports unavailable for a missing side and omits flat or bad records from side averages',()=>{
 const view=pl=>{const r=usdAnalytics(pl.map(pl=>({pl})));return [r.averageWin,r.averageLoss,r.payoffRatio]};
 assert.deepEqual(view([0,null,'  ']),[null,null,null]);
 assert.deepEqual(view([10,'2',0]),[6,null,null]);
 assert.deepEqual(view([-10,'-2',0]),[null,-6,null]);
 assert.deepEqual(view([0.5,-0.25]),[0.5,-0.25,2]);
});

test('paid Trade Review distinguishes preparation and follow-through even at the same score',()=>{
 const reviewed=run('review',{notes:'Keep the planned exit',plan:true,execution:true,review:true});
 const prepared=run('review',{plan:true,risk:true,event:true});
 assert.equal(reviewed.score,60);assert.equal(prepared.score,60);
 assert.equal(reviewed.preTradePreparation,'1 of 3 complete');
 assert.equal(reviewed.tradeFollowThrough,'2 of 2 complete');
 assert.equal(reviewed.nextUncheckedItem,'Check the risk budget');
 assert.equal(prepared.preTradePreparation,'3 of 3 complete');
 assert.equal(prepared.tradeFollowThrough,'0 of 2 complete');
 assert.equal(prepared.nextUncheckedItem,'Review whether execution followed the plan');
 assert.deepEqual(reviewed.completed,['plan','execution','review']);
 assert.deepEqual(reviewed.missing,['risk','event']);
 assert.equal(reviewed.notes,'Keep the planned exit');
});

test('Trade Review shows the first unchecked item in order and a clear completed state',()=>{
 assert.equal(run('review',{plan:1,risk:'true'}).nextUncheckedItem,'Define the entry plan');
 assert.equal(run('review',{plan:true,risk:true,event:true,execution:true}).nextUncheckedItem,'Record the outcome and lesson');
 const done=run('review',{plan:true,risk:true,event:true,execution:true,review:true});
 assert.equal(done.nextUncheckedItem,'All checklist items complete');
 assert.deepEqual([done.preTradePreparation,done.tradeFollowThrough,done.score],['3 of 3 complete','2 of 2 complete',100]);
});

test('paid Risk Planner explains when the risk budget cannot model even one minimum unit increment',()=>{
 const input={...risk,balance:100,multiplier:1000000};
 for(const prices of [{},{stop:102,target:96}]){
  const result=run('risk',{...input,...prices});
  assert.deepEqual([result.riskBudget,result.units,result.lossAtStop,result.profitAtTarget],[1,0,0,0]);
  assert.match(result.notice,/No position can be modeled.*six-decimal unit precision/);
  assert.match(result.notice,/calculated risk budget is unused/);
  assert.equal(result.breakEvenWinRate,'33.333%');
 }
 const minimum=run('risk',{...input,stop:99});
 assert.equal(minimum.units,0.000001);
 assert.equal(minimum.lossAtStop,1);
 assert.doesNotMatch(minimum.notice,/risk budget is unused/);
 assert.doesNotMatch(run('risk',risk).notice,/risk budget is unused/);
});

test('paid Scenario Comparison identifies exactly the scenarios with zero modeled units',()=>{
 const input={...risk,balance:100,multiplier:1000000};
 const mixed=run('scenarios',input);
 assert.deepEqual(mixed.scenarios.map(row=>row.units),[0,0,0,0.000001]);
 assert.match(mixed.notice,/the 0\.5×, 1×, 1\.5× scenarios have zero units/);
 assert.match(mixed.notice,/risk budgets are unused/);
 const single=run('scenarios',{...input,stop:99});
 assert.deepEqual(single.scenarios.map(row=>row.units),[0,0.000001,0.000001,0.000002]);
 assert.match(single.notice,/the 0\.5× scenario has zero units; its calculated risk budget is unused/);
 const all=run('scenarios',{...input,multiplier:1000000000});
 assert.ok(all.scenarios.every(row=>row.units===0));
 assert.match(all.notice,/the 0\.5×, 1×, 1\.5×, 2× scenarios have zero units/);
 assert.doesNotMatch(run('scenarios',risk).notice,/zero units/);
 const capped=run('scenarios',{...input,riskPct:80,multiplier:1000000000});
 assert.match(capped.notice,/capped at 100%/);
 assert.match(capped.notice,/zero units/);
});

test('Professional simulator reports longest underwater duration in trades, separately from depth',()=>{
 const input={balance:10000,riskPct:20,rewardRisk:1.25,trades:8};
 const getStreaks=result=>[result.medianLongestUnderwaterStreak,result.longestUnderwaterStreakP90];
 assert.deepEqual(getStreaks(run('simulation',{...input,winRate:0})),['8 trades','8 trades']);
 assert.deepEqual(getStreaks(run('simulation',{...input,trades:1,winRate:0})),['1 trade','1 trade']);
 assert.deepEqual(getStreaks(run('simulation',{...input,winRate:100})),['0 trades','0 trades']);
 const result=run('simulation',{...input,winRate:50});
 // At these settings a win multiplies equity by 1.25 and a loss by 0.8.
 // The integer exponent of 1.25 provides an exact oracle for returning to a prior high.
 let seed=123456789;
 const durations=Array.from({length:500},()=>{
  let level=0,peak=0,previousAtPeak=0,longest=0;
  for(let trade=1;trade<=input.trades;trade++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   level+=seed<2147483648?1:-1;
   if(level>=peak){peak=level;previousAtPeak=trade;}
   else longest=Math.max(longest,trade-previousAtPeak);
  }
  return longest;
 }).sort((a,b)=>a-b);
 assert.deepEqual(getStreaks(result),[(durations[249]+durations[250])/2+' trades',durations[449]+' trades']);
 assert.match(result.notice,/consecutive trades closing below a path’s prior equity peak/);
});

test('paid Research Watchlist reports pasted duplicates without removing unique symbols or notes',()=>{
 const r=run('watchlist',{symbols:[' aapl ','BTCUSD','AAPL',' aapl',' ethusd ','btcusd'],notes:'Synthetic research note'});
 assert.deepEqual(r.symbols,['AAPL','BTCUSD','ETHUSD']);
 assert.equal(r.uniqueSymbols,3);
 assert.equal(r.duplicateEntriesSkipped,3);
 assert.equal(r.notes,'Synthetic research note');
 assert.match(r.notice,/Repeated symbols: AAPL, BTCUSD\. Only the first occurrence of each is kept\./);
});

test('watchlist keeps its existing validation limit and skips no entries for an already clean list',()=>{
 const result=run('watchlist',{symbols:['META','EURUSD']});
 assert.equal(result.uniqueSymbols,2);
 assert.equal(result.duplicateEntriesSkipped,0);
 assert.doesNotMatch(result.notice,/Repeated symbols/);
 const max=run('watchlist',{symbols:Array(30).fill('META')});
 assert.equal(max.duplicateEntriesSkipped,29);
 assert.throws(()=>run('watchlist',{symbols:Array(31).fill('META')}),/at most 30 symbol entries before duplicates are removed/);
 assert.throws(()=>run('watchlist',{symbols:['AAPL','  ']}),/Enter a valid name/);
});

test('paid Risk Planner shows signed price moves and side separately from account-currency risk',()=>{
 const model={balance:10000,riskPct:1,entry:'100',stop:'98',target:'104',multiplier:1,rate:1};
 const long=run('risk',model),short=run('risk',{...model,stop:'102',target:'96',rate:2});
 assert.deepEqual([long.tradeDirection,long.stopMoveFromEntry,long.targetMoveFromEntry],['Long','-2%','+4%']);
 assert.deepEqual([short.tradeDirection,short.stopMoveFromEntry,short.targetMoveFromEntry],['Short','+2%','-4%']);
 assert.equal(long.lossAtStop,100);assert.equal(short.lossAtStop,100);
 assert.match(long.notice,/not changes in account equity/);
 assert.throws(()=>run('risk',{...model,stop:102,target:104}),/opposite sides/);
 const compare=run('scenarios',model);
 assert.equal(Object.hasOwn(compare,'tradeDirection'),false);
 assert.ok(compare.scenarios.every(row=>!Object.hasOwn(row,'targetMoveFromEntry')));
});

test('paid Risk Planner retains up or down for moves below displayed precision',()=>{
 const gross=run('risk',{balance:10000,riskPct:1,entry:100,stop:99.99995,target:100.0001,multiplier:1,rate:1});
 assert.equal(gross.stopMoveFromEntry,'<0.001% down');
 assert.equal(gross.targetMoveFromEntry,'<0.001% up');
});

test('paid Watchlist explains that repeated pasted entries count toward the existing limit',()=>{
 const note='Keep these research notes';
 const entries=Array.from({length:29},(_,i)=>'Q'+i).concat(' q0 ','Q1');
 assert.throws(()=>run('watchlist',{symbols:entries,notes:note}),/at most 30 symbol entries before duplicates are removed/);
 const result=run('watchlist',{symbols:entries.slice(0,-1),notes:note});
 assert.equal(result.uniqueSymbols,29);
 assert.equal(result.duplicateEntriesSkipped,1);
 assert.equal(result.notes,note);
 assert.throws(()=>run('watchlist',{symbols:[]}),/Add 1–30 symbols/);
});

test('paid Portfolio Stress names the invalid position and input without echoing entries',()=>{
 const data={balance:10000,shock:-5,positions:[{symbol:'AAPL',value:'6000'},{symbol:'MSFT',value:'not-a-number'},{symbol:'SPY',value:'-2000'}]};
 assert.throws(()=>run('portfolio',data),{message:'Signed position value for position 2 must be between -1000000000 and 1000000000.'});
 data.positions[1]={symbol:'',value:'4000'};
 assert.throws(()=>run('portfolio',data),{message:'Position 2 needs a symbol (1–30 characters).'});
 data.positions[1].symbol='A'.repeat(31);
 assert.throws(()=>run('portfolio',data),{message:'Position 2 needs a symbol (1–30 characters).'});
 data.positions[1].symbol='MSFT';
 assert.deepEqual(run('portfolio',data).rows.map(({symbol,value,scenarioPL})=>[symbol,value,scenarioPL]),[['AAPL',6000,-300],['MSFT',4000,-200],['SPY',-2000,100]]);
});

test('Professional simulation excludes mathematically break-even paths from loss frequency',()=>{
 const input={balance:12345.67,riskPct:5,winRate:50,rewardRisk:1/0.95,trades:2};
 // A loss multiplies equity by 0.95, a win by its reciprocal.
 // With this fixed seed, 127 paths lose twice and 235 have one win and one loss.
 for(const balance of [1,12345.67,1e9]){
  const result=run('simulation',{...input,balance});
  assert.equal(result.lossFrequency,25.4);
  assert.match(result.notice,/treated as break-even/);
 }
});

test('Professional simulation still counts small genuine losses and long-horizon break-even correctly',()=>{
 const input={balance:12345.67,riskPct:5,winRate:50,rewardRisk:1/0.95,trades:2};
 assert.equal(run('simulation',{...input,rewardRisk:input.rewardRisk-1e-8}).lossFrequency,72.4);
 assert.equal(run('simulation',{...input,rewardRisk:input.rewardRisk+1e-8}).lossFrequency,25.4);
 assert.equal(run('simulation',{...input,trades:500}).lossFrequency,49);
});

test('Plus portfolio stress reports signed account equity change rather than just the asset shock',()=>{
 const data={balance:10000,shock:-5,positions:[{symbol:'A',value:6000},{symbol:'B',value:-2000}]};
 const result=run('portfolio',data);
 assert.equal(result.accountEquityChange,'-2%');
 assert.equal(result.scenarioPL,-200);
 assert.equal(result.scenarioEquity,9800);
 assert.match(result.notice,/modeled P\/L divided by starting equity/);
 assert.equal(run('portfolio',{...data,shock:5}).accountEquityChange,'+2%');
 assert.equal(run('portfolio',{...data,shock:0}).accountEquityChange,'0%');
 assert.equal(run('portfolio',{...data,positions:[{symbol:'A',value:2000},{symbol:'B',value:-2000}]}).accountEquityChange,'0%');
 const tiny={balance:1e9,shock:1,positions:[{symbol:'A',value:1}]};
 assert.equal(run('portfolio',tiny).accountEquityChange,'+<0.001%');
 assert.equal(run('portfolio',{...tiny,shock:-1}).accountEquityChange,'−<0.001%');
});
test('Plus portfolio stress warns when modeled equity is depleted, without implying a liquidation price',()=>{
 const data={balance:10000,positions:[{symbol:'A',value:20000}]};
 for(const [shock,equity,change] of [[-50,0,'-100%'],[-60,-2000,'-120%']]){
  const result=run('portfolio',{...data,shock});
  assert.equal(result.scenarioEquity,equity);
  assert.equal(result.accountEquityChange,change);
  assert.match(result.notice,/actual liquidation may occur earlier/);
 }
 assert.doesNotMatch(run('portfolio',{...data,shock:-49}).notice,/actual liquidation may occur earlier/);
});
test('Plus portfolio stress rejects malformed position records with an indexed validation error',()=>{
 for(const invalid of [null,undefined,[],false,42,'AAPL']){
  assert.throws(()=>run('portfolio',{balance:10000,shock:-5,positions:[{symbol:'A',value:2000},invalid]}),{message:'Position 2 needs a symbol and signed value.'});
 }
});

test('paid Portfolio Stress separates its long and short notional legs without hiding offsets',()=>{
 const data={balance:10000,shock:-5,positions:[{symbol:'AAA',value:6000},{symbol:'BBB',value:4000},{symbol:'AAA',value:-2000}]};
 const r=run('portfolio',data);
 assert.equal(r.grossExposure,12000);
 assert.equal(r.grossLongExposure,10000);
 assert.equal(r.grossShortExposure,2000);
 assert.equal(r.netExposure,8000);
 assert.equal(r.netExposureShareOfGross,'+66.667%');
 assert.equal(r.scenarioPL,-400);
 assert.equal(r.accountEquityChange,'-4%');
 assert.match(r.notice,/does not measure correlation or hedging effectiveness/);
 const noShock=run('portfolio',{...data,shock:0});
 assert.equal(noShock.netExposureShareOfGross,r.netExposureShareOfGross);
});

test('paid Portfolio Stress distinguishes balanced, single-sided, tiny and empty net exposure',()=>{
 const calc=(...values)=>run('portfolio',{balance:10000,shock:0,positions:values.map((value,i)=>({symbol:'ABC'+i,value}))});
 for(const [values,want] of [[[1,-1],'0%'],[[100],'+100%'],[[-100],'-100%'],[[1000000,-999999],'+<0.001%'],[[999999,-1000000],'−<0.001%'],[[0,0],null]]){
  const r=calc(...values);
  assert.equal(r.netExposureShareOfGross,want);
  assert.equal(r.grossLongExposure+r.grossShortExposure,r.grossExposure);
 }
 assert.equal(calc(-100).grossShortExposure,100);
 assert.equal(calc(-100).grossLongExposure,0);
});

test('Journal locates the largest realized drawdown in valid recorded trade order and returns its first recovery',()=>{
 const history=[
  {date:'2026-11-02',pl:100},{date:'2026-11-03',pl:'invalid'},{date:'2026-11-08',pl:-60},
  {date:'2026-11-14',pl:10},{date:'2026-11-21',pl:50},{date:'2026-11-22',pl:20}
 ];
 const r=usdAnalytics(history);
 assert.equal(r.maxDrawdown,60);
 assert.deepEqual(r.curve,[100,40,50,100,120]);
 assert.deepEqual(r.maxDrawdownPeriod,{
  peak:{ordinal:1,date:'2026-11-02'},trough:{ordinal:2,date:'2026-11-08'},recovery:{ordinal:4,date:'2026-11-21'}
 });
});

test('Journal drawdown keeps the last equal peak, the earliest equal trough and same-day ordinals',()=>{
 const result=usdAnalytics([10,0,-5,0,5,-5,6].map(pl=>({date:'2026-11-01',pl})));
 assert.equal(result.maxDrawdown,5);
 assert.deepEqual(result.maxDrawdownPeriod,{
  peak:{ordinal:2,date:'2026-11-01'},trough:{ordinal:3,date:'2026-11-01'},recovery:{ordinal:5,date:'2026-11-01'}
 });
});

test('Journal drawdown distinguishes a starting baseline, missing date and unresolved episode without guessing',()=>{
 const r=usdAnalytics([{pl:-20,dateTs:1000},{pl:-10,date:'2026-02-30'},{pl:12,date:'2026-03-01'}]);
 assert.equal(r.maxDrawdown,30);
 assert.deepEqual(r.maxDrawdownPeriod,{peak:{ordinal:0,date:null},trough:{ordinal:2,date:null},recovery:null});
 assert.deepEqual(usdAnalytics([{pl:0},{pl:10}]).maxDrawdownPeriod,{});
 assert.deepEqual(usdAnalytics([]).maxDrawdownPeriod,{});
});

test('paid Journal CSV date window is inclusive and uses recorded dates while retaining blank P/L',()=>{
 const rows=[
  {date:'2026-10-31',dateTs:Date.parse('2026-11-01T01:00:00Z'),symbol:'BEFORE',pl:1},
  {date:'2026-11-01',dateTs:Date.parse('2026-10-31T23:00:00Z'),symbol:'IN-START'},
  {date:'2026-11-30',symbol:'IN-END',pl:-5,notes:'end, with comma'},
  {date:'2026-12-01',symbol:'AFTER'},
  {date:'2026-11-31',symbol:'BAD-DATE'},
  {dateTs:Date.parse('2026-11-15T00:00:00Z'),symbol:'NO-DATE'}
 ];
 const full=run('export',{},rows);
 assert.equal(full.rows,6);
 assert.deepEqual(run('export',{startDate:'',endDate:''},rows),full);
 assert.deepEqual(Object.keys(full),['csv','rows']);
 const result=run('export',{startDate:'2026-11-01',endDate:'2026-11-30'},rows);
 const [head,...filtered]=result.csv.split('\r\n');
 assert.equal(head,full.csv.split('\r\n')[0]);
 assert.deepEqual(filtered,['"2026-11-01","IN-START","","","",""','"2026-11-30","IN-END","","-5","end, with comma",""']);
 assert.equal(result.rows,2);
 assert.deepEqual(result.dateRange,{startDate:'2026-11-01',endDate:'2026-11-30'});
 assert.equal(run('export',{startDate:'2026-11-01',endDate:'2026-11-01'},rows).rows,1);
 assert.equal(run('export',{startDate:'2026-11-30'},rows).rows,2);
 assert.equal(run('export',{endDate:'2026-11-01'},rows).rows,2);
 assert.equal(run('export',{startDate:'2026-12-02'},rows).rows,0);
});

test('paid Journal CSV rejects impossible or reversed bounds instead of widening the export',()=>{
 for(const startDate of [null,0,{},'2026-11-31','11/01/2026','2026-11-01T07:00:00Z']){
  assert.throws(()=>run('export',{startDate},[]),/Start date must be a valid calendar date/);
 }
 assert.throws(()=>run('export',{endDate:'2026-02-29'},[]),/End date must be a valid calendar date/);
 assert.throws(()=>run('export',{startDate:'2026-11-30',endDate:'2026-11-01'},[]),/Start date must be on or before end date/);
});

test('paid Journal uses amounts only with one recorded currency',()=>{
 const usd={pl:100,currency:' usd '},jpy={pl:-100,currency:'JPY'},unknown={pl:-25};
 const safe=run('analytics',{},[usd,{pl:-40,currency:'USD'},{pl:null,currency:'JPY'}]);
 assert.deepEqual(safe.journalCurrency,{unit:'USD',recorded:['USD'],unlabeled:0});
 assert.deepEqual([safe.trades,safe.netPL,safe.maxDrawdown,safe.curve],[2,60,40,[100,60]]);
 assert.match(safe.notice,/in USD.*invalid realized P\/L were omitted/);
 for(const [history,recorded,unlabeled] of [
  [[usd,jpy],['JPY','USD'],0],[[usd,unknown],['USD'],1],[[unknown,{pl:25,currency:'--'}],[],2]
 ]){
  const r=run('analytics',{},history);
  assert.deepEqual(r.journalCurrency,{unit:null,recorded,unlabeled});
  assert.deepEqual([r.trades,r.winRate,r.longestWinStreak,r.longestLossStreak,r.recentTrades],[2,50,1,1,2]);
  for(const key of ['netPL','expectancy','profitFactor','averageWin','averageLoss','payoffRatio','maxDrawdown','recentNetPL'])assert.equal(r[key],null,key);
  assert.deepEqual(r.curve,[]);
  assert.deepEqual(r.maxDrawdownPeriod,{});
  assert.match(r.notice,/Monetary totals, session P\/L and drawdown are withheld/);
  assert.match(r.notice,/no Journal entries were changed/);
 }
});

test('paid Journal CSV appends recorded currency without changing prior columns or converting amounts',()=>{
 const rows=[
  {date:'2026-11-01',symbol:'USDTRADE',session:'NY',pl:100,notes:'keep, note',currency:' usd '},
  {date:'2026-11-02',symbol:'JPYTRADE',pl:-100,currency:'jpy'},
  {date:'2026-11-03',symbol:'UNKNOWN',pl:5},
  {date:'2026-11-04',symbol:'INVALID',pl:0,currency:'=2+2'},
  {date:'2026-11-05',symbol:'INVALIDTYPE',pl:1,currency:['EUR']},
 ];
 const report=run('export',{},rows);
 assert.equal(report.rows,5);
 assert.deepEqual(report.csv.split('\r\n'),[
  'Date,Symbol,Session,Realized P/L,Notes,Currency',
  '"2026-11-01","USDTRADE","NY","100","keep, note","USD"',
  '"2026-11-02","JPYTRADE","","-100","","JPY"',
  '"2026-11-03","UNKNOWN","","5","",""',
  '"2026-11-04","INVALID","","0","",""',
  '"2026-11-05","INVALIDTYPE","","1","",""'
 ]);
 const filtered=run('export',{startDate:'2026-11-02',endDate:'2026-11-03'},rows);
 assert.deepEqual(filtered.csv.split('\r\n'),[report.csv.split('\r\n')[0],...report.csv.split('\r\n').slice(2,4)]);
 assert.equal(filtered.rows,2);
 assert.equal(run('analytics',{},rows).netPL,null);
});
test('empty paid Journal CSV retains its currency header',()=>{
 assert.deepEqual(run('export',{},[]),{csv:'Date,Symbol,Session,Realized P/L,Notes,Currency\r\n',rows:0});
});

test('Professional simulation counts exact 10% drawdown breaches and does not fabricate recovery',()=>{
 const args={balance:10000,riskPct:10,winRate:0,rewardRisk:2,trades:1};
 const one=run('simulation',args);
 assert.equal(one.pathsReachingTenPercentDrawdown,'100%');
 assert.equal(one.firstTenPercentDrawdownRecovery,'0% (0 of 500)');
 assert.equal(one.medianDrawdownRecoveryTime,null);
 for(const control of [{...args,riskPct:9.9999},{...args,winRate:100}]){
  const result=run('simulation',control);
  assert.equal(result.pathsReachingTenPercentDrawdown,'0%');
  assert.equal(result.firstTenPercentDrawdownRecovery,'Not applicable (no paths reached 10%)');
  assert.equal(result.medianDrawdownRecoveryTime,null);
 }
});

test('Professional simulation measures first-crossing recovery before the horizon, even if the path falls again',()=>{
 const args={balance:10000,riskPct:10,winRate:50,rewardRisk:10/9,trades:12};
 let seed=123456789n,crossed=0,recovered=0,recoveredThenFell=0,recoveredAtEquality=0;
 const elapsed=[];
 for(let n=0;n<500;n++){
  const equity=[args.balance];
  for(let t=0;t<args.trades;t++){
   seed=(seed*1664525n+1013904223n)&0xffffffffn;
   equity.push(equity.at(-1)*(1+(seed<2147483648n?args.rewardRisk:-1)*args.riskPct/100));
  }
  const peaks=equity.map((_,i)=>Math.max(...equity.slice(0,i+1)));
  const crossing=equity.findIndex((v,i)=>(peaks[i]-v)/peaks[i]*100>=10-1e-9);
  if(crossing===-1)continue;
  crossed++;
  const target=peaks[crossing];
  const next=equity.findIndex((v,i)=>i>crossing&&v/target>=1-1e-12);
  if(next===-1)continue;
  recovered++; elapsed.push(next-crossing);
  if(Math.abs(equity[next]/target-1)<=1e-12)recoveredAtEquality++;
  if(equity.at(-1)<target&&equity.some((v,i)=>i>next&&(peaks[i]-v)/peaks[i]*100>=10-1e-9))recoveredThenFell++;
 }
 assert.ok(recoveredAtEquality>0,'fixture includes exactly regained peaks');
 assert.ok(recoveredThenFell>0,'fixture distinguishes recovery from finishing recovered');
 assert.deepEqual([recovered,crossed],[374,500]);
 const r=run('simulation',args);
 assert.equal(r.firstTenPercentDrawdownRecovery,'74.8% (374 of 500)');
 elapsed.sort((a,b)=>a-b);
 const mid=(elapsed.length-1)/2, median=(elapsed[Math.floor(mid)]+elapsed[Math.ceil(mid)])/2;
 assert.equal(r.medianDrawdownRecoveryTime,median+' '+(median===1?'trade':'trades'));
 const immediate=run('simulation',{...args,trades:2});
 assert.equal(immediate.medianDrawdownRecoveryTime,'1 trade');
 assert.match(r.notice,/median drawdown recovery time.*after the first 10% crossing.*only paths that recovered/i);
 assert.match(r.notice,/only paths that reached 10% drawdown.*first crossing within the selected trades per path/);
 const partial=run('simulation',{balance:10000,riskPct:1,winRate:45,rewardRisk:2,trades:100});
 assert.equal(partial.pathsReachingTenPercentDrawdown,'19.4%');
 assert.equal(partial.firstTenPercentDrawdownRecovery,'61.9% (60 of 97)','denominator excludes paths that never crossed');
});

test('paid Portfolio Stress solves the zero-equity shock on either net exposure side',()=>{
 const book=(long,short,shock)=>run('portfolio',{balance:10000,shock,positions:[{symbol:'LONG',value:long},{symbol:'SHORT',value:-short}]});
 const long=book(30000,10000,-5), short=book(10000,30000,-5);
 assert.equal(long.shockToZeroEquity,'-50%');
 assert.equal(short.shockToZeroEquity,'+50%');
 assert.equal(long.scenarioEquity,9000);
 assert.equal(short.scenarioEquity,11000);
 for(const [a,b,shock] of [[30000,10000,-50],[10000,30000,50],[20000,10000,-100],[10000,20000,100]]){
  const r=book(a,b,shock);
  assert.equal(r.scenarioEquity,0);
  assert.equal(r.shockToZeroEquity,(shock>0?'+':'')+shock+'%');
  assert.match(r.notice,/not a forecast or a liquidation threshold/);
  assert.match(r.notice,/This shock would exhaust or exceed the entered equity/);
 }
 const beyond=book(30000,10000,-60);
 assert.equal(beyond.scenarioEquity,-2000);
 assert.equal(beyond.shockToZeroEquity,'-50%','calculated from starting prices, not the selected shocked balance');
});

test('paid Portfolio Stress distinguishes an out-of-range shock, no parallel solution and a tiny valid shock',()=>{
 const calc=(balance,...values)=>run('portfolio',{balance,shock:0,positions:values.map((value,i)=>({symbol:'POS'+i,value}))});
 assert.equal(calc(10000,50000,-50000).shockToZeroEquity,'None (zero net exposure)');
 assert.equal(calc(10000,0).shockToZeroEquity,'None (zero net exposure)');
 assert.equal(calc(10000,9999.999).shockToZeroEquity,'Outside ±100%');
 assert.equal(calc(10000,-9999.999).shockToZeroEquity,'Outside ±100%');
 assert.equal(calc(10000,1e-310).shockToZeroEquity,'Outside ±100%');
 assert.equal(calc(1,1000000000).shockToZeroEquity,'−<0.001%');
 assert.equal(calc(1,-1000000000).shockToZeroEquity,'+<0.001%');
});

test('paid Journal measures reliance on one largest win without changing recorded totals',()=>{
 const entries=[+100,+100,+50,-180,0].map(pl=>({pl,currency:' usd '}));
 const r=run('analytics',{},entries);
 assert.equal(r.netPL,70);
 assert.equal(r.netWithoutLargestWin,-30,'exactly one of the tied wins is omitted');
 assert.equal(r.largestWinShareOfGrossWins,'40%','divide by the 250 of gross wins, not net P/L or number of trades');
 assert.equal(r.trades,5);
 assert.deepEqual(r.curve,[100,200,250,70,70]);
 assert.match(r.notice,/removes one recorded winning result, even if it is tied/);
 assert.match(r.notice,/recorded outcomes, not a forecast/);
 const only=run('analytics',{},[{pl:0.000001,currency:'JPY'}]);
 assert.equal(only.netWithoutLargestWin,0);
 assert.equal(only.largestWinShareOfGrossWins,'100%');
 const tiny=run('analytics',{},[{pl:1e15,currency:'USD'},{pl:-0.00001,currency:'USD'}]);
 assert.equal(tiny.netPL,1e15);
 assert.equal(tiny.netWithoutLargestWin,-0.00001,'do not subtract the large trade from an already rounded net');
});

test('paid Journal does not compute largest-win observations for mixed or unknown currencies or missing wins',()=>{
 for(const rows of [
  [],
  [{currency:'USD',pl:-10},{currency:'USD',pl:0}],
  [{currency:'USD',pl:20},{currency:'JPY',pl:30}],
  [{currency:'USD',pl:20},{pl:-5}],
  [{pl:20},{pl:-5}],
  [{currency:'USD',pl:Number.MAX_VALUE},{currency:'USD',pl:Number.MAX_VALUE}]
 ]){
  const r=run('analytics',{},rows);
  assert.equal(Object.hasOwn(r,'netWithoutLargestWin'),false);
  assert.equal(Object.hasOwn(r,'largestWinShareOfGrossWins'),false);
 }
 const valid=run('analytics',{},[{currency:'USD',pl:20},{currency:'JPY',pl:'invalid'},{currency:'USD',pl:-5}]);
 assert.equal(valid.netWithoutLargestWin,-5);
 assert.equal(valid.largestWinShareOfGrossWins,'100%');
 assert.match(valid.notice,/invalid realized P\/L were omitted/);
});

test('paid position planner shows magnitude of entry exposure using sized units, multiplier and account conversion',()=>{
 const primary={balance:10000,riskPct:2,entry:50,stop:48,target:54,multiplier:4,rate:0.5};
 const long=run('risk',primary),short=run('risk',{...primary,stop:52,target:46});
 for(const r of [long,short]){
  assert.equal(r.units,50);assert.equal(r.riskBudget,200);assert.equal(r.lossAtStop,200);
  assert.equal(r.entryNotional,5000);
  assert.equal(r.entryNotionalToEquity,0.5);
  assert.match(r.notice,/gross modeled exposure in account currency.*divides it by starting equity.*not the risk budget, margin required/);
 }
 assert.deepEqual([long.tradeDirection,short.tradeDirection],['Long','Short']);
 const defaultFactors=run('risk',{balance:10000,riskPct:1,entry:100,stop:98,target:104});
 assert.deepEqual([defaultFactors.entryNotional,defaultFactors.entryNotionalToEquity],[5000,0.5]);
 const scenarios=run('scenarios',primary);
 assert.equal(Object.hasOwn(scenarios.base,'entryNotional'),false);
 assert.equal(scenarios.scenarios.every(r=>!Object.hasOwn(r,'entryNotional')),true);
});

test('paid position planner preserves tiny exposure and does not infer exposure from an unused sizing budget',()=>{
 const tiny=run('risk',{balance:100000,riskPct:0.01,entry:0.000002,stop:100000,target:0.000001});
 assert.ok(tiny.entryNotional>0&&tiny.entryNotional<1e-9);
 assert.ok(tiny.entryNotionalToEquity>0&&tiny.entryNotionalToEquity<1e-14);
 assert.equal(tiny.entryNotional,tiny.units*0.000002);
 const zero=run('risk',{balance:1,riskPct:0.01,entry:100,stop:1,target:200,multiplier:1e9,rate:1e9});
 assert.ok(zero.riskBudget>0);
 assert.deepEqual([zero.units,zero.entryNotional,zero.entryNotionalToEquity],[0,0,0]);
 const high=run('risk',{balance:1e9,riskPct:100,entry:1e9-0.000001,stop:1e9-0.000002,target:1e9,multiplier:1e-6,rate:1e-6});
 assert.ok(Number.isFinite(high.entryNotional)&&Number.isFinite(high.entryNotionalToEquity));
});

test('paid risk planner reconciles the sized stop loss with the budget and expresses modeled outcomes relative to equity',()=>{
 const exact=run('risk',risk);
 assert.deepEqual([exact.unusedRiskBudget,exact.lossAtStopPctOfEquity,exact.profitAtTargetPctOfEquity],[0,1,2]);
 const fractional=run('risk',{...risk,stop:97,target:106});
 assert.ok(fractional.unusedRiskBudget>0);
 assert.ok(Math.abs(fractional.unusedRiskBudget-0.000001)<1e-12);
 assert.equal(fractional.unusedRiskBudget,fractional.riskBudget-fractional.lossAtStop);
 assert.equal(fractional.lossAtStopPctOfEquity,fractional.lossAtStop/risk.balance*100);
 assert.equal(fractional.profitAtTargetPctOfEquity,fractional.profitAtTarget/risk.balance*100);
 const short=run('risk',{...risk,stop:103,target:94});
 assert.deepEqual([short.unusedRiskBudget,short.lossAtStopPctOfEquity,short.profitAtTargetPctOfEquity],[fractional.unusedRiskBudget,fractional.lossAtStopPctOfEquity,fractional.profitAtTargetPctOfEquity]);
 assert.match(fractional.notice,/Unused risk budget.*positive magnitudes.*before costs/);
});
test('paid risk planner reports the entire unused budget when no position is modeled and leaves scenario contracts unchanged',()=>{
 const zero=run('risk',{balance:1,riskPct:0.01,entry:100,stop:1,target:200,multiplier:1e9,rate:1e9});
 assert.deepEqual([zero.unusedRiskBudget,zero.lossAtStopPctOfEquity,zero.profitAtTargetPctOfEquity],[zero.riskBudget,0,0]);
 const scenarios=run('scenarios',risk);
 for(const row of [scenarios.base,...scenarios.scenarios])for(const key of ['unusedRiskBudget','lossAtStopPctOfEquity','profitAtTargetPctOfEquity'])assert.equal(Object.hasOwn(row,key),false);
});

test('paid watchlist rejects supplied non-text notes instead of silently discarding them',()=>{
 const symbols=['AAPL'];
 for(const notes of [null,42,false,['research'],{text:'research'}]){
  assert.throws(()=>run('watchlist',{symbols,notes}),/Research notes must be text/);
 }
 for(const notes of [undefined,'','  preserve spacing\n'])assert.equal(run('watchlist',{symbols,notes}).notes,notes??'');
});

test('paid Journal outcome counts reconcile the valid sample and excluded P/L',()=>{
 const result=usdAnalytics([100,'+20',-10,'-5',0,'0.00',null,'',false,[]].map(pl=>({pl})));
 assert.deepEqual([result.trades,result.winningTrades,result.losingTrades,result.breakEvenTrades,result.excludedTrades],[6,2,2,2,4]);
 assert.equal(result.winningTrades+result.losingTrades+result.breakEvenTrades,result.trades);
 assert.equal(result.netPL,105);
 assert.equal(result.winRate,2/6*100);
});
test('paid Journal outcome counts remain valid without a common currency and for an empty sample',()=>{
 const mixed=run('analytics',{},[{pl:3,currency:'USD'},{pl:-2,currency:'EUR'},{pl:0},{pl:null}]);
 assert.deepEqual([mixed.trades,mixed.winningTrades,mixed.losingTrades,mixed.breakEvenTrades,mixed.excludedTrades],[3,1,1,1,1]);
 assert.equal(mixed.netPL,null);
 const empty=run('analytics',{},[]);
 assert.deepEqual([empty.trades,empty.winningTrades,empty.losingTrades,empty.breakEvenTrades,empty.excludedTrades],[0,0,0,0,0]);
 const invalid=run('analytics',{},[{pl:' '},{pl:false}]);
 assert.deepEqual([invalid.trades,invalid.winningTrades,invalid.losingTrades,invalid.breakEvenTrades,invalid.excludedTrades],[0,0,0,0,2]);
});

test('paid Journal withholds unrepresentable aggregates without losing valid trade counts',()=>{
 const r=usdAnalytics([{pl:Number.MAX_VALUE},{pl:Number.MAX_VALUE},{pl:-1}]);
 assert.equal(r.trades,3);
 assert.equal(r.winningTrades,2);
 assert.equal(r.netPL,null);
 assert.equal(r.expectancy,null);
 assert.equal(r.profitFactor,null);
 assert.equal(r.maxDrawdown,null);
 assert.deepEqual(r.maxDrawdownPeriod,{});
 assert.deepEqual(r.curve,[]);
 assert.equal(r.recentNetPL,null);
 assert.match(r.notice,/exceed the numerical range/);
});
test('paid Journal retains representable metrics when only gross sums or ratios overflow',()=>{
 const large=Number.MAX_VALUE;
 const gross=usdAnalytics([{pl:large},{pl:-large},{pl:large}]);
 assert.equal(gross.netPL,large);
 assert.equal(gross.profitFactor,null);
 assert.deepEqual(gross.curve,[large,0,large]);
 assert.match(gross.notice,/exceed the numerical range/);
 const ratio=usdAnalytics([{pl:1},{pl:-1e-310}]);
 assert.equal(ratio.profitFactor,null);
 assert.equal(ratio.netPL,1);
 assert.match(ratio.notice,/exceed the numerical range/);
 const drawdown=usdAnalytics([{pl:large},{pl:-large},{pl:-large}]);
 assert.equal(drawdown.netPL,-large);
 assert.equal(drawdown.maxDrawdown,null);
 assert.deepEqual(drawdown.maxDrawdownPeriod,{});
 assert.deepEqual(drawdown.curve,[]);
 assert.match(drawdown.notice,/exceed the numerical range/);
 const normal=usdAnalytics([{pl:100},{pl:-50}]);
 assert.equal(normal.profitFactor,2);
 assert.doesNotMatch(normal.notice,/exceed the numerical range/);
});


test('Professional simulation separates loss, profit and break-even ending paths',()=>{
 const input={balance:12345.67,riskPct:5,winRate:50,rewardRisk:1/0.95,trades:2};
 const frequencies=result=>[result.lossFrequency,result.profitFrequency,result.breakEvenFrequency];
 for(const balance of [1,12345.67,1e9])assert.deepEqual(frequencies(run('simulation',{...input,balance})),[25.4,27.6,47]);
 assert.deepEqual(frequencies(run('simulation',{...input,winRate:0})),[100,0,0]);
 assert.deepEqual(frequencies(run('simulation',{...input,winRate:100})),[0,100,0]);
 assert.deepEqual(frequencies(run('simulation',{...input,rewardRisk:input.rewardRisk-1e-8})),[72.4,27.6,0]);
 assert.deepEqual(frequencies(run('simulation',{...input,rewardRisk:input.rewardRisk+1e-8})),[25.4,74.6,0]);
 const result=run('simulation',{...input,trades:500});
 assert.ok(Math.abs(frequencies(result).reduce((sum,value)=>sum+value,0)-100)<1e-9);
});

test('Professional simulation reports median maximum drawdown and severe drawdown frequency',()=>{
 const input={balance:10000,riskPct:10,winRate:0,rewardRisk:2,trades:7};
 const loss=run('simulation',input);
 assert.equal(loss.medianMaximumDrawdown,'52.17%');
 assert.equal(loss.pathsReachingFiftyPercentDrawdown,'100%');
 const below=run('simulation',{...input,trades:6});
 assert.equal(below.pathsReachingFiftyPercentDrawdown,'0%');
 const wins=run('simulation',{...input,winRate:100});
 assert.equal(wins.medianMaximumDrawdown,'0%');
 assert.equal(wins.pathsReachingFiftyPercentDrawdown,'0%');
 assert.match(loss.notice,/midpoint of the two central path maximum drawdowns/);
});
test('Professional simulation median maximum drawdown averages both central paths and preserves balance invariance',()=>{
 const input={balance:10000,riskPct:1,winRate:46.5,rewardRisk:2,trades:1};
 for(const balance of [1,10000,1e9]){
  const result=run('simulation',{...input,balance});
  assert.equal(result.medianMaximumDrawdown,'0.5%');
  assert.equal(result.pathsReachingFiftyPercentDrawdown,'0%');
  assert.equal(result.lossFrequency,50);
 }
});

test('paid Portfolio Stress retains small net exposure when large offsetting positions surround it',()=>{
 const calc=values=>run('portfolio',{balance:1,shock:100,positions:values.map((value,i)=>({symbol:'POS'+i,value}))});
 for(const values of [[1e9,1e-8,-1e9],[-1e9,1e9,1e-8],[1e-8,-1e9,1e9]]){
  const r=calc(values);
  assert.equal(r.netExposure,1e-8);
  assert.equal(r.scenarioPL,1e-8);
  assert.equal(r.scenarioEquity,1+1e-8);
  assert.equal(r.netExposureShareOfGross,'+<0.001%');
  assert.equal(r.shockToZeroEquity,'Outside ±100%');
 }
});
test('paid Portfolio Stress does not invent residual exposure for offsetting fractional notionals',()=>{
 const values=[1e9,0.1,-1e9,-0.1];
 const r=run('portfolio',{balance:10000,shock:-7,positions:values.map((value,i)=>({symbol:'POS'+i,value}))});
 assert.equal(r.netExposure,0);
 assert.equal(r.scenarioPL,0);
 assert.equal(r.scenarioEquity,10000);
 assert.equal(r.netExposureShareOfGross,'0%');
 assert.equal(r.shockToZeroEquity,'None (zero net exposure)');
 assert.equal(r.rows[1].scenarioPL,0.1*-7/100);
});

test('Portfolio Stress mirrors only the chosen parallel shock using the compensated result',()=>{
 const fixtures=[
  {values:[6000,-2000],shock:-5,balance:10000,expected:['+5%',200,10200]},
  {values:[2000,-6000],shock:-5,balance:10000,expected:['+5%',-200,9800]},
  {values:[6000,-6000],shock:5,balance:10000,expected:['-5%',0,10000]},
  {values:[6000,-2000],shock:100,balance:4000,expected:['-100%',-4000,0]},
  {values:[1e9,1e-9,-1e9],shock:100,balance:10000,expected:['-100%',-1e-9,10000-1e-9]}
 ];
 for(const {values,balance,shock,expected} of fixtures){
  const input={balance,shock,positions:values.map((value,i)=>({symbol:'P'+i,value}))};
  const result=run('portfolio',input),reversed=run('portfolio',{...input,shock:-shock});
  assert.deepEqual([result.oppositeShock,result.oppositeShockPL,result.oppositeShockEquity],expected);
  assert.equal(result.oppositeShockPL,reversed.scenarioPL);
  assert.equal(result.oppositeShockEquity,reversed.scenarioEquity);
  if(!result.oppositeShockEquity)assert.match(result.notice,/opposite shock would reach.*not a liquidation threshold/i);
 }
 const zero=run('portfolio',{balance:10000,shock:0,positions:[{symbol:'AAPL',value:6000}]});
 for(const k of ['oppositeShock','oppositeShockPL','oppositeShockEquity'])assert.equal(Object.hasOwn(zero,k),false);
});

test('paid Journal preserves small realized totals after offsetting large trades',()=>{
 const r=usdAnalytics([{pl:1e16},{pl:1},{pl:-1e16}]);
 assert.equal(r.netPL,1);
 assert.equal(r.recentNetPL,1);
 assert.equal(r.expectancy,1/3);
 assert.deepEqual(r.curve,[1e16,1e16,1]);
 const reversed=usdAnalytics([{pl:-1e16},{pl:-1},{pl:1e16}]);
 assert.equal(reversed.netPL,-1);
 assert.equal(reversed.recentNetPL,-1);
});
test('paid Journal retains small remaining P/L after omitting one largest win',()=>{
 const r=usdAnalytics([{pl:2e16},{pl:1e16},{pl:1},{pl:-1e16}]);
 assert.equal(r.netWithoutLargestWin,1);
});

test('paid Journal rejects Unicode spellings that uppercase into ASCII currency codes',()=>{
 for(const [invalid,canonical] of [['u\u017fd','USD'],['\u0131qd','IQD'],['\u00dfp','SSP']]){
  const rows=[{pl:100,currency:canonical},{pl:-25,currency:invalid}];
  const r=run('analytics',{},rows);
  assert.deepEqual(r.journalCurrency,{unit:null,recorded:[canonical],unlabeled:1});
  assert.equal(r.netPL,null);
  assert.equal(r.winRate,50);
  assert.equal(r.trades,2);
  assert.deepEqual(r.curve,[]);
  const exported=run('export',{},rows);
  assert.equal(exported.rows,2);
  assert.ok(exported.csv.split('\r\n')[1].endsWith(',"'+canonical+'"'));
  assert.ok(exported.csv.split('\r\n')[2].endsWith(',""'));
 }
});
test('paid Journal retains ASCII lowercase and trimmed currency compatibility',()=>{
 const rows=[{pl:100,currency:' usd '},{pl:-25,currency:'UsD'}];
 const r=run('analytics',{},rows);
 assert.equal(r.netPL,75);
 assert.deepEqual(r.journalCurrency,{unit:'USD',recorded:['USD'],unlabeled:0});
 assert.ok(run('export',{},rows).csv.split('\r\n').slice(1).every(line=>line.endsWith(',"USD"')));
});

test('paid watchlist rejects entries that cannot round-trip through the saved editor',()=>{
 for(const symbol of ['AAPL,MSFT','AAPL\nMSFT','AAPL\rMSFT','ß'.repeat(30)]){
  assert.throws(()=>run('watchlist',{symbols:[symbol]}),/without commas or line breaks/);
 }
});
test('paid watchlist preserves supported ticker punctuation, case normalization and notes',()=>{
 const symbols=[' brk.b ','FX:EURUSD','^GSPC','BTC-USD','GC=F','BTC/USD','a'.repeat(30),'BRK.B'];
 const result=run('watchlist',{symbols,notes:'Research only'});
 assert.deepEqual(result.symbols,['BRK.B','FX:EURUSD','^GSPC','BTC-USD','GC=F','BTC/USD','A'.repeat(30)]);
 assert.equal(result.duplicateEntriesSkipped,1);
 assert.equal(result.notes,'Research only');
 assert.deepEqual(run('watchlist',{symbols:result.symbols.join(', ').split(',').map(s=>s.trim())}).symbols,result.symbols);
});

test('paid Portfolio Stress rejects raw position fields that cannot reopen in the saved editor',()=>{
 const base={balance:10000,shock:-5};
 for(const symbol of ['A,B','A\nB','A\rB','\nA','A\r']){
  assert.throws(()=>run('portfolio',{...base,positions:[{symbol:'BASE',value:6000},{symbol,value:12}]}),{message:'Position 2 symbol must not contain commas or line breaks.'});
 }
 for(const value of ['\n12','12\r','\r\n-12']){
  assert.throws(()=>run('portfolio',{...base,positions:[{symbol:'BASE',value:6000},{symbol:'A',value}]}),{message:'Signed position value for position 2 must not contain line breaks.'});
 }
});
test('paid Portfolio Stress preserves supported symbols and values through the saved editor',()=>{
 const base={balance:10000,shock:-5};
 const positions=[{symbol:' BRK.B ',value:' -100.5 '},{symbol:'FX:EURUSD',value:'2e3'},{symbol:'BTC-USD',value:0},{symbol:'GC=F',value:5},{symbol:'BTC/USD',value:1}];
 const result=run('portfolio',{...base,positions});
 const reopened=positions.map(p=>p.symbol+', '+p.value).join('\n').split('\n').map(line=>{const [symbol,value]=line.split(',');return {symbol:symbol.trim(),value:value.trim()};});
 assert.deepEqual(run('portfolio',{...base,positions:reopened}),result);
 assert.deepEqual(result.rows.map(row=>row.symbol),['BRK.B','FX:EURUSD','BTC-USD','GC=F','BTC/USD']);
});

test('paid Journal excludes nonzero decimal strings that underflow instead of counting them as break-even',()=>{
 const rows=[{pl:'1e-999'},{pl:'-1e-999'},{pl:'0e-999'},{pl:'-0.00e999'},{pl:10},{pl:-5}];
 const r=usdAnalytics(rows);
 assert.equal(r.trades,4);
 assert.equal(r.excludedTrades,2);
 assert.equal(r.breakEvenTrades,2);
 assert.equal(r.winRate,25);
 assert.equal(r.netPL,5);
 const exported=run('export',{},rows);
 assert.equal(exported.rows,6);
 assert.ok(exported.csv.includes('"\'1e-999"'));
 assert.ok(exported.csv.includes('"\'-1e-999"'));
 assert.equal(exported.csv.split('\r\n')[3].split(',')[3],'"0"');
});
test('paid models reject underflowing nonzero decimal inputs but retain true zeros and representable subnormals',()=>{
 const portfolio={balance:10000,shock:0,positions:[{symbol:'A',value:100}]};
 const simulation={balance:10000,riskPct:1,winRate:0,rewardRisk:2,trades:10};
 for(const value of ['1e-999','-1e-999','2e-324',' -0.01e-999 ']){
  assert.throws(()=>run('portfolio',{...portfolio,shock:value}),/Shock percent/);
  assert.throws(()=>run('portfolio',{...portfolio,positions:[{symbol:'A',value}]}),/Signed position value/);
  assert.throws(()=>run('simulation',{...simulation,winRate:value}),/Win rate/);
 }
 for(const value of ['0e-999','0.000e999','-0.0e-999']){
  assert.equal(run('portfolio',{...portfolio,shock:value}).scenarioPL,0);
  assert.equal(run('simulation',{...simulation,winRate:value}).lossFrequency,100);
 }
 const tiny=usdAnalytics([{pl:'5e-324'}]);
 assert.equal(tiny.trades,1);
 assert.equal(tiny.winningTrades,1);
 assert.equal(tiny.netPL,Number.MIN_VALUE);
});

test('Professional simulation averages the middle recovery times without including unrecovered paths',()=>{
 // Independently replayed fixture: 37 paths crossed; the 12 recovery durations
 // sort to [9,10,14,14,16,18,19,21,21,23,30,31] trades after the first crossing.
 const result=run('simulation',{balance:10000,riskPct:1,winRate:50,rewardRisk:1.5,trades:50});
 assert.equal(result.firstTenPercentDrawdownRecovery,'32.4% (12 of 37)');
 assert.equal(result.medianDrawdownRecoveryTime,'18.5 trades');
});

test('Professional simulation exposes exact first-crossing counts for all paths at any horizon',()=>{
 const base={balance:10000,riskPct:3,winRate:45,rewardRisk:1.8,trades:80};
 for(const [overrides,crossed,recovered] of [
  [{},495,449],[{winRate:50},482,466],[{trades:160},500,491],
  [{winRate:100},0,0],[{winRate:0,riskPct:10,trades:1},500,0],[{winRate:0,riskPct:9,trades:1},0,0]
 ]){
  const r=run('simulation',{...base,...overrides});
  assert.deepEqual(r.firstTenPercentDrawdownCounts,{total:r.paths,crossed,recovered});
  assert.equal(r.paths,500);
 }
});

test('Professional simulation distinguishes ending capital losses from intrapath drawdowns',()=>{
 const input={balance:10000,riskPct:3,winRate:45,rewardRisk:1.8,trades:80};
 // Independent win-count replay: 21, 6 and 0 of 500 paths finish at or below 90%, 80% and 50% of starting equity.
 const expected=['4.2%','1.2%','0%'];
 const metrics=r=>[r.pathsEndingAtLeastTenPercentDown,r.pathsEndingAtLeastTwentyPercentDown,r.pathsEndingAtLeastFiftyPercentDown];
 for(const balance of [1,10000,1e9])assert.deepEqual(metrics(run('simulation',{...input,balance})),expected);
 const result=run('simulation',input);
 assert.deepEqual([result.pathsReachingTenPercentDrawdown,result.pathsReachingTwentyPercentDrawdown,result.pathsReachingFiftyPercentDrawdown],['99%','52.2%','0.2%']);
 assert.match(result.notice,/Ending loss thresholds instead count paths finishing/);
});

test('Professional ending loss thresholds include equality, remain nested and exclude all-winning paths',()=>{
 const input={balance:10000,riskPct:10,winRate:0,rewardRisk:2,trades:1};
 const metrics=r=>[r.pathsEndingAtLeastTenPercentDown,r.pathsEndingAtLeastTwentyPercentDown,r.pathsEndingAtLeastFiftyPercentDown];
 assert.deepEqual(metrics(run('simulation',input)),['100%','0%','0%']);
 assert.deepEqual(metrics(run('simulation',{...input,riskPct:20})),['100%','100%','0%']);
 assert.deepEqual(metrics(run('simulation',{...input,riskPct:20,trades:4})),['100%','100%','100%']);
 assert.deepEqual(metrics(run('simulation',{...input,riskPct:9.999,trades:1})),['0%','0%','0%']);
 assert.deepEqual(metrics(run('simulation',{...input,winRate:100,trades:20})),['0%','0%','0%']);
});

function windowJournal(values,currency='USD'){
 return values.map((pl,i)=>({pl,currency,date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10)}));
}
test('Journal contrasts the newest two complete groups without borrowing older or invalid trades',()=>{
 const input=windowJournal([900,...Array(10).fill(2),...Array(10).fill(-1),...Array(10).fill(3),...Array(10).fill(0)]);
 input.splice(19,0,{pl:'1e-9999',date:'bad',currency:'EUR'});
 const r=run('analytics',{},input);
 assert.equal(r.excludedTrades,1);
 assert.deepEqual(r.journalTradeWindows,{status:'ready',size:20,
  previous:{start:'2025-01-02',end:'2025-01-21',wins:10,losses:10,breakEven:0,netPL:10},
  latest:{start:'2025-01-22',end:'2025-02-10',wins:10,losses:0,breakEven:10,netPL:30}});
});
test('Journal trade comparison treats incomplete, unverified and tied-boundary histories explicitly',()=>{
 const get=rows=>run('analytics',{},rows).journalTradeWindows.status;
 const valid=windowJournal(Array(40).fill(1));
 assert.equal(get(valid.slice(1)),'insufficient');
 assert.equal(get(valid.map((r,i)=>i===7?{...r,date:'2025-02-30'}:r)),'dates-unverified');
 assert.equal(get(valid.map((r,i)=>i===7?{...r,date:valid[8].date}:i===8?{...r,date:valid[7].date}:r)),'dates-unverified');
 assert.equal(get(valid.map((r,i)=>i===20?{...r,date:valid[19].date}:r)),'boundary-unverified');
 assert.equal(get(valid.map((r,i)=>i===18?{...r,date:valid[17].date}:r)),'ready');
});
test('Journal windows preserve zero, cancellation and counts without combining currencies',()=>{
 const dated=windowJournal([1e16,0.01,-1e16,...Array(37).fill(0)]);
 const get=(rows)=>run('analytics',{},rows).journalTradeWindows;
 const result=get(dated);
 assert.equal(result.previous.netPL,.01);
 assert.equal(result.latest.netPL,0);
 assert.equal(result.latest.breakEven,20);
 for(const currency of [null,'EUR']){
  const mixed=get(dated.map((r,i)=>i===1?{...r,currency}:r));
  assert.equal(mixed.previous.netPL,null);
  assert.equal(mixed.latest.netPL,null);
  assert.equal(mixed.previous.wins,2);
 }
 const overflow=get(windowJournal([Number.MAX_VALUE,Number.MAX_VALUE,...Array(38).fill(0)]));
 assert.equal(overflow.previous.netPL,null);
 assert.equal(overflow.latest.netPL,0);
});

test('Journal verifies the outer cutoff of the latest 40 eligible trades',()=>{
 const get=rows=>run('analytics',{},rows).journalTradeWindows;
 const valid=windowJournal([1000,-1000,...Array(39).fill(1)]);
 assert.equal(get(valid).status,'ready');
 const tied=valid.map((r,i)=>i===0?{...r,date:valid[1].date}:r);
 assert.deepEqual(get(tied),{status:'boundary-unverified',size:20});
 assert.deepEqual(get([tied[1],tied[0],...tied.slice(2)]),{status:'boundary-unverified',size:20});
 assert.deepEqual(get(valid.map((r,i)=>i===0?{...r,date:'bad'}:r)),{status:'dates-unverified',size:20});
 assert.deepEqual(get(valid.map((r,i)=>i===0?{...r,date:valid[2].date}:r)),{status:'dates-unverified',size:20});
 assert.deepEqual(get([{pl:'bad',date:'bad',currency:'EUR'},...valid]),get(valid));
 assert.equal(get(valid.slice(1)).status,'ready');
});
