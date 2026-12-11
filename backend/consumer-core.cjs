'use strict';
const PRODUCTS=['analytics','risk','scenarios','review','export','watchlist','portfolio','simulation'];
const PLANS={starter:{name:'Essential',cents:599,products:PRODUCTS.slice(0,6),saved:25},plus:{name:'Plus',cents:1099,products:PRODUCTS.slice(0,7),saved:100},pro:{name:'Professional',cents:3099,products:PRODUCTS,saved:500}};
// Accept actual decimal financial inputs, never JavaScript coercions of blanks, booleans or arrays.
function decimalValue(v){
 const decimal=typeof v==='number'||(typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim()));
 if(!decimal)return NaN;
 const n=Number(v);
 // A nonzero decimal string that underflows to zero is not a genuine zero.
 // Keep such records out of realized P/L statistics and reject them as model inputs.
 if(n===0&&typeof v==='string'&&/[1-9]/.test(v.trim().split(/[eE]/,1)[0]))return NaN;
 return n;
}
function number(v,name,min=0,max=1e9){const n=decimalValue(v);if(!Number.isFinite(n)||n<min||n>max)throw Error(`${name} must be between ${min} and ${max}.`);return n;}
function label(v,max=120,message='Enter a valid name.'){if(typeof v!=='string'||!v.trim()||v.length>max)throw Error(message);return v.trim();}
// The Journal stores a calendar date separately from its sorting timestamp. Do not
// infer a date or intraday time from a timestamp when the saved calendar date is absent.
function recordedJournalDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value?value:null;
}
// Use the same recorded currency label for analytics and exports; never infer a missing currency.
function recordedCurrency(value){
 const code=typeof value==='string'?value.trim():'';
 // Validate the recorded spelling before case conversion: Unicode uppercasing can invent ASCII codes.
 return /^[A-Za-z]{3}$/.test(code)?code.toUpperCase():null;
}
// Retain small realized P/L when large opposing amounts cancel. Keep the
// existing unavailable-result behavior if an intermediate sum overflows.
function journalAccumulator(){
 let sum=0,correction=0;
 return value=>{
  const next=sum+value;
  if(Number.isFinite(next)){
   correction+=Math.abs(sum)>=Math.abs(value)?(sum-next)+value:(value-next)+sum;
  }
  sum=next;
  return Number.isFinite(sum)?sum+correction:sum;
 };
}
function journalTotal(values){
 const add=journalAccumulator();
 let total=0;
 for(const value of values)total=add(value);
 return total;
}
const JOURNAL_WINDOW_SIZE=20;
function journalTradeWindows(realized,unit){
 const size=JOURNAL_WINDOW_SIZE,sample=realized.slice(-2*size);
 if(sample.length!==2*size)return {status:'insufficient',size};
 const dates=sample.map(trade=>recordedJournalDate(trade.date));
 if(dates.some((date,index)=>!date||(index>0&&date<dates[index-1])))return {status:'dates-unverified',size};
 // Firestore's recorded order does not establish execution order within a date.
 // Check both the cutoff selecting the latest 40 and the split between the two windows.
 if(realized.length>sample.length){
  const before=recordedJournalDate(realized[realized.length-sample.length-1].date);
  if(!before||before>dates[0])return {status:'dates-unverified',size};
  if(before===dates[0])return {status:'boundary-unverified',size};
 }
 if(dates[size-1]===dates[size])return {status:'boundary-unverified',size};
 const summarize=start=>{
  const trades=sample.slice(start,start+size),values=trades.map(trade=>trade.pl);
  const wins=values.filter(pl=>pl>0).length,losses=values.filter(pl=>pl<0).length;
  const total=unit?journalTotal(values):null;
  return {start:dates[start],end:dates[start+size-1],wins,losses,breakEven:size-wins-losses,
   netPL:Number.isFinite(total)?total:null};
 };
 return {status:'ready',size,previous:summarize(0),latest:summarize(size)};
}
function analytics(trades){
 const realized=trades.map(trade=>({pl:decimalValue(trade?.pl),date:trade?.date,currency:recordedCurrency(trade?.currency)})).filter(trade=>Number.isFinite(trade.pl));
 const recorded=[...new Set(realized.map(trade=>trade.currency).filter(Boolean))].sort();
 const unlabeled=realized.filter(trade=>!trade.currency).length;
 const unit=recorded.length===1&&!unlabeled?recorded[0]:null;
 const journalCurrency={unit,recorded,unlabeled};
 const moneyAvailable=!!unit||!realized.length;
 const values=realized.map(trade=>trade.pl);
 const milestone=ordinal=>({ordinal,date:ordinal===0?null:recordedJournalDate(realized[ordinal-1].date)});
 let equity=0,peak=0,drawdown=0,winStreak=0,lossStreak=0,longestWinStreak=0,longestLossStreak=0;
 let peakOrdinal=0,peakAtWorst=0,maxDrawdownPeriod=null;
 const curve=[],addEquity=journalAccumulator();
 values.forEach((pl,index)=>{
  winStreak=pl>0?winStreak+1:0;lossStreak=pl<0?lossStreak+1:0;
  longestWinStreak=Math.max(longestWinStreak,winStreak);longestLossStreak=Math.max(longestLossStreak,lossStreak);
  if(!moneyAvailable)return;
  equity=addEquity(pl);
  const ordinal=index+1;
  // On equal peaks, the last touch before the decline starts the period.
  if(equity>=peak)peakOrdinal=ordinal;
  peak=Math.max(peak,equity);
  const belowPeak=peak-equity;
  if(belowPeak>drawdown){
   // Strictly greater keeps the first trough when two observations tie.
   peakAtWorst=peak;
   maxDrawdownPeriod={peak:milestone(peakOrdinal),trough:milestone(ordinal),recovery:null};
  }else if(maxDrawdownPeriod&&!maxDrawdownPeriod.recovery&&equity>=peakAtWorst){
   maxDrawdownPeriod.recovery=milestone(ordinal);
  }
  drawdown=Math.max(drawdown,belowPeak);
  curve.push(equity);
 });
 const wins=values.filter(x=>x>0),losses=values.filter(x=>x<0),grossWin=moneyAvailable?wins.reduce((a,b)=>a+b,0):null,grossLoss=moneyAvailable?-losses.reduce((a,b)=>a+b,0):null;
 const averageWin=wins.length&&Number.isFinite(grossWin)?grossWin/wins.length:null;
 const averageLoss=losses.length&&Number.isFinite(grossLoss)?-grossLoss/losses.length:null;
 const payoffRatio=averageWin!==null&&averageLoss<0?averageWin/-averageLoss:null;
 // Only compare realized money with one verified recorded unit. Sum the remaining
 // trades directly so a large removed win cannot absorb small remaining amounts.
 let outlierMetrics=null;
 if(unit&&Number.isFinite(grossWin)&&grossWin>0){
  const largestWin=wins.reduce((a,b)=>Math.max(a,b),0);
  const omitted=values.indexOf(largestWin);
  const remaining=journalTotal(values.filter((_,index)=>index!==omitted));
  if(Number.isFinite(remaining))outlierMetrics={
   netWithoutLargestWin:remaining,
   largestWinShareOfGrossWins:Number((100*(largestWin/grossWin)).toFixed(1))+'%'
  };
 }
 // The callable supplies dated history oldest-first; exclude invalid P/L before taking the recent sample.
 const recent=values.slice(-20),recentTrades=recent.length;
 const recentWinRate=recentTrades?Number((recent.filter(pl=>pl>0).length*100/recentTrades).toFixed(1))+'%':null;
 const recentNetPL=moneyAvailable&&recentTrades?journalTotal(recent):null;
 // Finite recorded P/L can still overflow when accumulated or divided.
 // Never send or persist Infinity/NaN as a financial result.
 const finiteOrNull=value=>Number.isFinite(value)?value:null;
 const finiteCurve=curve.every(Number.isFinite);
 const curveAvailable=finiteCurve&&Number.isFinite(Math.max(0,...curve)-Math.min(0,...curve));
 const profitFactor=Number.isFinite(grossWin)&&Number.isFinite(grossLoss)&&grossLoss>0?grossWin/grossLoss:null;
 const overflow=moneyAvailable&&(!curveAvailable||[equity,drawdown,grossWin,grossLoss,recentNetPL,profitFactor,payoffRatio].some(value=>value!==null&&!Number.isFinite(value)));
 const notice=!values.length?'No trades have valid realized P/L.'
  :unit?'Based on recorded realized P/L in '+unit+'. No starting balance or deposits are assumed. A break-even trade ends a streak. Recent metrics cover up to the last 20 dated trades with valid realized P/L. Payoff ratio divides average win by the size of average loss and requires at least one of each.'
  :'Monetary totals, session P/L and drawdown are withheld because the trades do not have one confirmed currency.'
   +(recorded.length?' Recorded currencies: '+recorded.join(', ')+'.':' No currency is recorded.')
   +(unlabeled?' Trades without a recorded currency: '+unlabeled+'.':'')
   +' Counts, win rates and streaks still use all valid realized P/L. No conversion was applied and no Journal entries were changed.';
 return {trades:values.length,winningTrades:wins.length,losingTrades:losses.length,breakEvenTrades:values.length-wins.length-losses.length,excludedTrades:trades.length-values.length,netPL:moneyAvailable?finiteOrNull(equity):null,winRate:values.length?wins.length/values.length*100:0,expectancy:moneyAvailable?finiteOrNull(values.length?equity/values.length:0):null,profitFactor:finiteOrNull(profitFactor),averageWin,averageLoss,payoffRatio:Number.isFinite(payoffRatio)?payoffRatio:null,maxDrawdown:moneyAvailable&&finiteCurve?finiteOrNull(drawdown):null,maxDrawdownPeriod:moneyAvailable&&finiteCurve&&Number.isFinite(drawdown)&&maxDrawdownPeriod?maxDrawdownPeriod:{},longestWinStreak,longestLossStreak,recentTrades,recentWinRate,recentNetPL:finiteOrNull(recentNetPL),journalTradeWindows:journalTradeWindows(realized,unit),...outlierMetrics,curve:curveAvailable?curve:[],journalCurrency,notice:notice+(overflow?' Some monetary statistics or the chart exceed the numerical range of this analysis and are unavailable. Valid trade counts and win rates are retained.':'')+(outlierMetrics?' Net without largest win removes one recorded winning result, even if it is tied. Its share of gross wins uses the sum of positive realized P/L before losses. This describes recorded outcomes, not a forecast.':'')+(values.length<trades.length?' Records with invalid realized P/L were omitted.':'')};
}
const MAX_RISK_PCT=100;
// Validate the customer's base risk before applying an internal scenario multiplier.
function risk(d,scenarioFactor=1){const balance=number(d.balance,'Balance',1),riskPct=Math.min(MAX_RISK_PCT,number(d.riskPct,'Risk percent',0.01,MAX_RISK_PCT)*scenarioFactor),entry=number(d.entry,'Entry',0.000001),stop=number(d.stop,'Stop',0.000001),target=number(d.target,'Target',0.000001),multiplier=number(d.multiplier??1,'Contract multiplier',0.000001),rate=number(d.rate??1,'Quote-to-account rate',0.000001);if(entry===stop||(entry-stop)*(target-entry)<=0)throw Error('Stop and target must lie on opposite sides of entry.');const budget=balance*riskPct/100,perUnit=Math.abs(entry-stop)*multiplier*rate,units=Math.floor(budget/perUnit*1e6)/1e6;return {riskBudget:budget,units,lossAtStop:units*perUnit,profitAtTarget:units*Math.abs(target-entry)*multiplier*rate,rewardRisk:Math.abs(target-entry)/Math.abs(entry-stop),notice:'Model only. Units use your contract multiplier and conversion rate. Fees, slippage and broker lot increments are excluded.'+(units===0?' No position can be modeled at the tool’s six-decimal unit precision. The calculated risk budget is unused.':'')};}
// With constant modeled wins and losses, L/(L+W) is the zero-expectancy win rate.
function breakEvenWinRate(rewardRisk){
 const pct=Number((100/(1+rewardRisk)).toFixed(3));
 if(pct===0)return '<0.001%';
 if(pct===100)return '>99.999%';
 return pct+'%';
}
const breakEvenNotice='Break-even win rate is a modeled threshold before fees and slippage, not a forecast.';
function csv(trades){
 const safe=(value,isRealizedPL=false)=>{
  const text=String(value??'');
  // Use the same decimal validation as Journal Intelligence, including signed losses.
  const numericPL=isRealizedPL?decimalValue(value):NaN;
  if(Number.isFinite(numericPL))return '"'+String(numericPL)+'"';
  // Preserve malformed nonblank P/L as text rather than exporting a fabricated number.
  // Quoting alone does not neutralize formulas hidden behind whitespace, BOM or controls.
  const neutralized=(isRealizedPL&&text.trim()!==''||/^[\s\u0000-\u001f\u007f\u200b\u2060\ufeff]*[=+\-@]/u.test(text))?"'"+text:text;
  return '"'+neutralized.replace(/"/g,'""')+'"';
 };
 return {csv:'Date,Symbol,Session,Realized P/L,Notes,Currency\r\n'+trades.map(t=>[t.date,t.symbol,t.session,t.pl,t.notes,recordedCurrency(t.currency)].map((v,i)=>safe(v,i===3)).join(',')).join('\r\n'),rows:trades.length};
}
// Scope CSV by the recorded calendar date, not the timestamp used for ordering.
function journalExport(input,trades){
 const bound=(value,label)=>{
  if(value===undefined||value==='')return null;
  const date=recordedJournalDate(value);
  if(!date)throw Error(label+' must be a valid calendar date.');
  return date;
 };
 const startDate=bound(input.startDate,'Start date'),endDate=bound(input.endDate,'End date');
 if(!startDate&&!endDate)return csv(trades);
 if(startDate&&endDate&&startDate>endDate)throw Error('Start date must be on or before end date.');
 const filtered=trades.filter(trade=>{
  const date=recordedJournalDate(trade?.date);
  return date&&(!startDate||date>=startDate)&&(!endDate||date<=endDate);
 });
 // Echo applied bounds so the client will not offer an unfiltered download
 // during a staggered release with an older callable.
 return {...csv(filtered),dateRange:{startDate,endDate}};
}
function run(product,d={},trades=[]){
 if(product==='analytics')return analytics(trades);
 if(product==='export')return journalExport(d,trades);
 if(product==='risk'){
  const result=risk(d);
  // The risk calculation above validates these exact inputs and their orientation.
  const entry=Number(d.entry),stop=Number(d.stop),target=Number(d.target);
  const move=price=>{
   const percent=(price-entry)/entry*100,rounded=Number(percent.toFixed(3));
   if(!rounded)return '<0.001% '+(percent<0?'down':'up');
   return (rounded>0?'+':'')+rounded+'%';
  };
  // Gross exposure is based on sized units at entry, not the risk budget or a margin quote.
  const notional=result.units*entry*Number(d.multiplier??1)*Number(d.rate??1);
  const notionalMultiple=notional/Number(d.balance);
  const entryNotional=Number.isFinite(notional)?notional:null;
  const entryNotionalToEquity=Number.isFinite(notionalMultiple)?notionalMultiple:null;
  // Reconcile the requested risk with the actual modeled stop loss after unit sizing.
  const remaining=result.riskBudget-result.lossAtStop;
  const unusedRiskBudget=Math.abs(remaining)<=4*Number.EPSILON*result.riskBudget?0:Math.max(0,remaining);
  const lossAtStopPctOfEquity=result.lossAtStop/Number(d.balance)*100;
  const profitAtTargetPctOfEquity=result.profitAtTarget/Number(d.balance)*100;
  return {...result,unusedRiskBudget,lossAtStopPctOfEquity,profitAtTargetPctOfEquity,tradeDirection:target>entry?'Long':'Short',stopMoveFromEntry:move(stop),targetMoveFromEntry:move(target),breakEvenWinRate:breakEvenWinRate(result.rewardRisk),entryNotional,entryNotionalToEquity,notice:result.notice+' '+breakEvenNotice+' Stop and target moves are signed price changes from entry, not changes in account equity. Entry notional is gross modeled exposure in account currency using the sized units. Entry notional to equity divides it by starting equity and is a multiple. These are not the risk budget, margin required, buying power or a liquidation threshold. Unused risk budget is the nonnegative difference between the budget and modeled stop loss, ignoring floating-point rounding noise. Loss at stop and profit at target as percentages of equity are positive magnitudes based on sized units and starting equity, before costs.'};
 }
 if(product==='scenarios'){
  const base=risk(d),multipliers=[0.5,1,1.5,2];
  // base validates the decimal input before checking which requested multipliers exceed the cap.
  const capped=multipliers.filter(f=>Number(d.riskPct)*f>MAX_RISK_PCT).map(f=>f+'×');
  const scope=capped.length===1?'scenario was':'scenarios were';
  const capNotice=capped.length?' The '+capped.join(' and ')+' '+scope+' capped at '+MAX_RISK_PCT+'% of account balance. Risk Multiplier shows the requested multiplier.':'';
  const scenarios=multipliers.map(f=>({riskMultiplier:f,...risk(d,f)}));
  const zeroUnits=scenarios.filter(row=>row.units===0).map(row=>row.riskMultiplier+'×');
  const zeroNotice=zeroUnits.length?' At the tool’s six-decimal unit precision, the '+zeroUnits.join(', ')+(zeroUnits.length===1?' scenario has zero units; its calculated risk budget is unused.':' scenarios have zero units; their calculated risk budgets are unused.'):'';
  return {base,scenarios,breakEvenWinRate:breakEvenWinRate(base.rewardRisk),notice:breakEvenNotice+' Changing position size does not change this threshold.'+capNotice+zeroNotice};
 }
 if(product==='review'){
  const value=d.notes;
  if(value!==undefined&&typeof value!=='string')throw Error('Trade Review notes must be text.');
  const notes=value?.trim()||'';
  if(notes&&value.length>2000)throw Error('Trade Review notes must be 2,000 characters or fewer. Shorten your note before running or saving.');
  const preparation=['plan','risk','event'],followThrough=['execution','review'];
  const checks=[...preparation,...followThrough];
  const completed=checks.filter(k=>d[k]===true),missing=checks.filter(k=>d[k]!==true);
  const phase=keys=>keys.filter(k=>d[k]===true).length+' of '+keys.length+' complete';
  const nextItem={plan:'Define the entry plan',risk:'Check the risk budget',event:'Check scheduled events',execution:'Review whether execution followed the plan',review:'Record the outcome and lesson'};
  return {notes,completed,missing,score:completed.length*20,preTradePreparation:phase(preparation),tradeFollowThrough:phase(followThrough),nextUncheckedItem:missing.length?nextItem[missing[0]]:'All checklist items complete',notice:'Self-assessment of your trading process, not a performance rating.'};
 }
 if(product==='watchlist'){
  if(!Array.isArray(d.symbols)||d.symbols.length<1)throw Error('Add 1–30 symbols.');
  if(d.symbols.length>30)throw Error('Add at most 30 symbol entries before duplicates are removed. Remove some entries and try again.');
  if(d.notes!==undefined&&typeof d.notes!=='string')throw Error('Research notes must be text.');
  const notes=d.notes??'';
  if(notes.length>2000)throw Error('Research notes must be 2,000 characters or fewer.');
  const seen=new Set(),repeated=new Set();
  for(const raw of d.symbols){
   const symbol=label(raw,30).toUpperCase();
   // Saved watchlists reopen as comma-separated text. Reject ambiguous entries
   // and uppercase expansions that could not be submitted again unchanged.
   if(/[,\r\n]/.test(symbol)||symbol.length>30)throw Error('Each symbol must be 1–30 characters after normalization, without commas or line breaks.');
   if(seen.has(symbol))repeated.add(symbol);
   else seen.add(symbol);
  }
  const symbols=[...seen],duplicateEntriesSkipped=d.symbols.length-symbols.length;
  const duplicateNotice=repeated.size?' Repeated symbols: '+[...repeated].join(', ')+'. Only the first occurrence of each is kept.':'';
  return {symbols,notes,uniqueSymbols:symbols.length,duplicateEntriesSkipped,notice:'A saved research list. Prices are not supplied by this tool.'+duplicateNotice};
 }
 if(product==='portfolio'){const balance=number(d.balance,'Balance',1),shock=number(d.shock,'Shock percent',-100,100);if(!Array.isArray(d.positions)||!d.positions.length||d.positions.length>30)throw Error('Enter 1–30 positions.');const rows=d.positions.map((p,i)=>{const position=i+1;if(!p||typeof p!=='object'||Array.isArray(p))throw Error(`Position ${position} needs a symbol and signed value.`);const value=number(p.value,`Signed position value for position ${position}`,-1e9,1e9);const symbol=label(p.symbol,30,`Position ${position} needs a symbol (1–30 characters).`);
  // Saved portfolio inputs reopen as one comma-delimited position per line.
  // Check the raw fields because trimming does not change the stored input.
  if(/[,\r\n]/.test(p.symbol))throw Error(`Position ${position} symbol must not contain commas or line breaks.`);
  if(typeof p.value==='string'&&/[\r\n]/.test(p.value))throw Error(`Signed position value for position ${position} must not contain line breaks.`);
  return {symbol,value,scenarioPL:value*shock/100};});const grossExposure=rows.reduce((a,p)=>a+Math.abs(p.value),0);
  // Compensated summation retains small residuals when large opposing positions cancel.
  let sum=0,correction=0;
  for(const {value} of rows){
   const next=sum+value;
   correction+=Math.abs(sum)>=Math.abs(value)?(sum-next)+value:(value-next)+sum;
   sum=next;
  }
  const netExposure=sum+correction;
  // A uniform shock is linear in signed net exposure. Avoid a second cancellation
  // in the aggregate P/L; individual position contributions remain unchanged.
  const scenarioPL=shock===0||netExposure===0?0:netExposure*shock/100;const grossLongExposure=rows.reduce((a,p)=>a+Math.max(0,p.value),0);
  const grossShortExposure=rows.reduce((a,p)=>a+Math.max(0,-p.value),0);
  const signedPercent=percent=>{
   const rounded=Number(percent.toFixed(3));
   return rounded===0&&percent!==0?(percent<0?'−<0.001%':'+<0.001%'):(rounded>0?'+':'')+rounded+'%';
  };
  const netExposureShareOfGross=grossExposure>0?signedPercent(netExposure/grossExposure*100):null;
  const scenarioEquity=balance+scenarioPL,accountEquityChange=signedPercent(scenarioPL/balance*100);
  // Equity under a parallel shock is balance + netExposure * shock / 100.
  // Check whether a zero exists in the supported range before dividing.
  const shockToZeroEquity=netExposure===0?'None (zero net exposure)':
   Math.abs(netExposure)<balance?'Outside ±100%':signedPercent(-100*(balance/netExposure));
  const opposite=shock===0?{}:{oppositeShock:signedPercent(-shock),oppositeShockPL:scenarioPL===0?0:-scenarioPL,oppositeShockEquity:balance-scenarioPL};
  return {rows,grossExposure,grossLongExposure,grossShortExposure,netExposure,netExposureShareOfGross,scenarioPL,scenarioEquity,grossLeverage:grossExposure/balance,accountEquityChange,shockToZeroEquity,...opposite,notice:'Parallel price-shock model. Enter signed notionals in one account currency. Not VaR; ignores correlations, options nonlinearity, fees and liquidation. Account equity change is the modeled P/L divided by starting equity. Gross long and short exposure are positive amounts in account currency. Net exposure share of gross is (long minus short) divided by total gross; it is unavailable at zero gross and does not measure correlation or hedging effectiveness. Shock to zero equity is the change from starting prices that would exhaust the entered equity in this parallel-shock model, not a forecast or a liquidation threshold.'+(scenarioEquity<=0?' This shock would exhaust or exceed the entered equity in the model; actual liquidation may occur earlier.':'')+(shock!==0?' The opposite shock applies the same magnitude in the other direction. Amounts are in your account currency.':'')+(opposite.oppositeShockEquity<=0?' The opposite shock would reach or fall below zero equity in the model; this is not a liquidation threshold.':'')};}
 if(product==='simulation'){const balance=number(d.balance,'Balance',1),riskPct=number(d.riskPct,'Risk percent',0.01,20),winRate=number(d.winRate,'Win rate',0,100)/100,rewardRisk=number(d.rewardRisk,'Reward/risk',0.01,20),count=number(d.trades,'Trades',1,500);if(!Number.isInteger(count))throw Error('Trades per path must be a whole number between 1 and 500.');let seed=123456789;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};const end=[],drawdowns=[],underwaterStreaks=[],firstRecoveryTrades=[];const drawdownTolerance=1e-9;let representative=[],tenPercentCrossings=0,firstTenPercentRecoveries=0;for(let p=0;p<500;p++){let eq=balance,peak=balance,dd=0,underwater=0,longestUnderwater=0,firstTenPercentPeak=null,firstTenPercentTrade=-1,recoveredFirstTenPercent=false;const curve=[eq];for(let i=0;i<count;i++){eq*=1+(random()<winRate?rewardRisk:-1)*riskPct/100;if(!Number.isFinite(eq))throw Error('These assumptions exceed the simulation range. Reduce the trade count, risk or payoff.');peak=Math.max(peak,eq);const currentDrawdown=(peak-eq)/peak*100;dd=Math.max(dd,currentDrawdown);
   if(firstTenPercentPeak===null&&currentDrawdown>=10-drawdownTolerance){firstTenPercentPeak=peak;firstTenPercentTrade=i;}
   else if(firstTenPercentPeak!==null&&!recoveredFirstTenPercent&&eq/firstTenPercentPeak>=1-1e-12){recoveredFirstTenPercent=true;firstRecoveryTrades.push(i-firstTenPercentTrade);}
   // An effectively equal peak ends the streak; do not count roundoff as drawdown time.
   underwater=eq/peak<1-1e-12?underwater+1:0;longestUnderwater=Math.max(longestUnderwater,underwater);curve.push(eq);}if(firstTenPercentPeak!==null){tenPercentCrossings++;if(recoveredFirstTenPercent)firstTenPercentRecoveries++;}end.push(eq);drawdowns.push(dd);underwaterStreaks.push(longestUnderwater);if(p===0)representative=curve;}end.sort((a,b)=>a-b);drawdowns.sort((a,b)=>a-b);underwaterStreaks.sort((a,b)=>a-b);
  const duration=n=>n+(n===1?' trade':' trades');
  const drawdownPercent=value=>value>0&&value<0.001?'<0.001%':Number(value.toFixed(3))+'%';
  // Allow a tiny floating-point tolerance at an exact threshold.
  const reached=threshold=>(100*drawdowns.filter(dd=>dd>=threshold-drawdownTolerance).length/drawdowns.length)+'%';
  // Ending losses measure capital remaining at the selected horizon, not peak-to-trough drawdown.
  const endingLoss=threshold=>(100*end.filter(value=>value/balance<=1-threshold/100+1e-12).length/end.length)+'%';
  const firstTenPercentDrawdownRecovery=tenPercentCrossings?
   Number((100*firstTenPercentRecoveries/tenPercentCrossings).toFixed(1))+'% ('+firstTenPercentRecoveries+' of '+tenPercentCrossings+')':
   'Not applicable (no paths reached 10%)';
  firstRecoveryTrades.sort((a,b)=>a-b);
  const recoveryMiddle=(firstRecoveryTrades.length-1)/2;
  const medianDrawdownRecoveryTime=firstRecoveryTrades.length
   ?duration((firstRecoveryTrades[Math.floor(recoveryMiddle)]+firstRecoveryTrades[Math.ceil(recoveryMiddle)])/2):null;
  return {paths:500,endingEquityP10:end[49],endingEquityMedian:end[249]+(end[250]-end[249])/2,endingEquityP90:end[449],drawdownP90:drawdowns[449],medianMaximumDrawdown:drawdownPercent((drawdowns[249]+drawdowns[250])/2),lossFrequency:end.filter(v=>v/balance<1-1e-12).length/5,profitFrequency:end.filter(v=>v/balance>1+1e-12).length/5,breakEvenFrequency:end.filter(v=>v/balance>=1-1e-12&&v/balance<=1+1e-12).length/5,pathsReachingTenPercentDrawdown:reached(10),pathsReachingTwentyPercentDrawdown:reached(20),pathsReachingFiftyPercentDrawdown:reached(50),pathsEndingAtLeastTenPercentDown:endingLoss(10),pathsEndingAtLeastTwentyPercentDown:endingLoss(20),pathsEndingAtLeastFiftyPercentDown:endingLoss(50),firstTenPercentDrawdownRecovery,firstTenPercentDrawdownCounts:{total:end.length,crossed:tenPercentCrossings,recovered:firstTenPercentRecoveries},medianDrawdownRecoveryTime,medianLongestUnderwaterStreak:duration((underwaterStreaks[249]+underwaterStreaks[250])/2),longestUnderwaterStreakP90:duration(underwaterStreaks[449]),curve:representative,notice:'Hypothetical fixed-fractional simulation with independent trades and your assumed win rate/payoff. No fees or slippage; not a forecast. Fixed seed makes comparisons repeatable. Loss, profit and break-even frequencies count paths ending below, above or effectively at starting equity; differences within a relative 1e-12 of starting equity are treated as break-even to avoid floating-point noise. Median maximum drawdown is the midpoint of the two central path maximum drawdowns. Drawdown thresholds count paths that reached or exceeded the stated peak-to-trough loss at any point, even if they recovered. Ending loss thresholds instead count paths finishing at least 10%, 20% or 50% below starting equity at the selected horizon, including equality within a relative 1e-12 tolerance. These are modeled frequencies, not forecasts. First ten percent drawdown recovery counts only paths that reached 10% drawdown. It shows how many regained the equity peak that preceded their first crossing within the selected trades per path, even if they fell again later. Effectively equal closes count as having regained the peak. Median drawdown recovery time counts trades after the first 10% crossing through the close that regained the prior peak, using only paths that recovered. It is unavailable when no paths recovered. An underwater streak counts consecutive trades closing below a path’s prior equity peak. Median and P90 summarize each path’s longest streak across 500 paths.'};
 }
 throw Error('Unknown product.');
}
function planForSubscription(sub,uid){if(!sub||sub.status!=='active'||sub.livemode!==false||sub.metadata?.product!=='fynx_consumer_test'||sub.metadata?.fynx_uid!==uid)return null;const tier=sub.metadata.tier,p=Object.hasOwn(PLANS,tier)?PLANS[tier]:null,item=sub.items?.data?.[0];return p&&sub.items.data.length===1&&item.quantity===1&&item.price?.currency==='usd'&&item.price.unit_amount===p.cents&&item.price.recurring?.interval==='month'&&item.price.recurring?.interval_count===1?tier:null;}
module.exports={PLANS,PRODUCTS,run,planForSubscription};
