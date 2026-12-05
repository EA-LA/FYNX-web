'use strict';
// FYNX API 13–15: trader analytics built on FYNX's own journal, risk and simulation methods.
//   13 Trade Journal Analytics  /v1/journal/{summary,breakdown,behavior}
//   14 Strategy Lab             /v1/simulation/{monte-carlo,risk-of-ruin,streaks}
//   15 Pre-Trade Check          /v1/plan/evaluate
// Everything is computed from numbers the caller sends. No market data is fetched, so no data licence is involved.
// Money totals use decimal arithmetic; statistics and simulations use double precision and are rounded on output.
// Results describe the caller's own data and plans. They are not investment advice.
const Decimal=require('decimal.js').clone({precision:40,rounding:4});
const {InputError}=require('./developer-engine.cjs');
const invalid=(m,c='invalid_input')=>{throw new InputError(m,c);};
const ZERO=new Decimal(0),HUNDRED=new Decimal(100);
const ENDPOINTS={journal:['summary','breakdown','behavior'],simulation:['monte-carlo','risk-of-ruin','streaks'],plan:['evaluate']};

/* ------------------------------------------------------------------ input helpers */
function dec(v,name,{positive=false,nonNegative=false,min,max}={}){
 let d;
 if(typeof v==='number'&&Number.isFinite(v))d=new Decimal(v);
 else if(typeof v==='string'&&/^[-+]?\d{1,18}(\.\d{1,12})?$/.test(v))d=new Decimal(v);
 else invalid(`${name} must be a finite number or decimal string.`);
 if(d.abs().gte('1e18'))invalid(`${name} is outside the supported range.`);
 if(positive&&!d.gt(0))invalid(`${name} must be positive.`);
 if(nonNegative&&d.lt(0))invalid(`${name} cannot be negative.`);
 if(min!==undefined&&d.lt(min))invalid(`${name} must be at least ${min}.`);
 if(max!==undefined&&d.gt(max))invalid(`${name} must be at most ${max}.`);
 return d;
}
const optDec=(x,k,fallback,o)=>x[k]===undefined||x[k]===null?(fallback===undefined?null:new Decimal(fallback)):dec(x[k],k,o);
function int(v,name,min,max,fallback){
 if(v===undefined||v===null){if(fallback===undefined)invalid(`${name} is required.`);return fallback;}
 if(!Number.isInteger(v)||v<min||v>max)invalid(`${name} must be a whole number from ${min} to ${max}.`);
 return v;
}
function time(v,name){
 if(v===undefined||v===null)return null;
 const t=typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
 if(!Number.isFinite(t))invalid(`${name} must be an ISO 8601 date-time with a timezone, e.g. 2026-11-02T14:30:00Z.`);
 return t;
}
function label(v,name,max=40){
 if(v===undefined||v===null)return null;
 if(typeof v!=='string'||!v.trim()||v.length>max)invalid(`${name} must be a non-empty string of at most ${max} characters.`);
 return v.trim();
}
const fmt=(d,dp)=>d===null||d===undefined?null:new Decimal(d).toFixed(dp);
const fx=(n,dp)=>n===null||n===undefined||!Number.isFinite(n)?null:n.toFixed(dp);
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
const sd=a=>{if(a.length<2)return 0;const m=mean(a);return Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1));};

/* ------------------------------------------------------------------ 13. Trade Journal Analytics */
function trades(x){
 if(!Array.isArray(x.trades)||!x.trades.length||x.trades.length>2000)invalid('trades must be an array of 1 to 2,000 closed trades.');
 const list=x.trades.map((t,i)=>{
  if(!t||typeof t!=='object'||Array.isArray(t))invalid(`trades[${i}] must be an object.`);
  const pnl=dec(t.pnl,`trades[${i}].pnl`),fees=optDec(t,'fees',0,{nonNegative:true});
  const risk=optDec(t,'risk_amount',undefined,{positive:true}),r=t.r_multiple!==undefined?dec(t.r_multiple,`trades[${i}].r_multiple`):risk?pnl.minus(fees).div(risk):null;
  const opened=time(t.opened_at,`trades[${i}].opened_at`),closed=time(t.closed_at,`trades[${i}].closed_at`);
  if(opened!==null&&closed!==null&&closed<opened)invalid(`trades[${i}].closed_at is before opened_at.`);
  const direction=t.direction===undefined?null:t.direction;
  if(direction!==null&&!['long','short'].includes(direction))invalid(`trades[${i}].direction must be long or short.`);
  const tags=t.tags===undefined?[]:t.tags;
  if(!Array.isArray(tags)||tags.length>10)invalid(`trades[${i}].tags must be an array of at most 10 labels.`);
  return {i,pnl,net:pnl.minus(fees),fees,risk,r,opened,closed,direction,size:optDec(t,'size',undefined,{positive:true}),
   symbol:label(t.symbol,`trades[${i}].symbol`,30),setup:label(t.setup,`trades[${i}].setup`,60),tags:tags.map((g,j)=>label(g,`trades[${i}].tags[${j}]`,30))};
 });
 // Order by close (or open) time when every trade has one; otherwise keep the order sent.
 if(list.every(t=>(t.closed??t.opened)!==null))list.sort((a,b)=>(a.closed??a.opened)-(b.closed??b.opened)||a.i-b.i);
 return list;
}
function stats(list,dp,start){
 const wins=list.filter(t=>t.net.gt(0)),losses=list.filter(t=>t.net.lt(0));
 const sum=a=>a.reduce((s,t)=>s.plus(t.net),ZERO),gp=sum(wins),gl=sum(losses).abs(),net=gp.minus(gl),n=list.length;
 const avgWin=wins.length?gp.div(wins.length):null,avgLoss=losses.length?gl.div(losses.length):null;
 const rs=list.filter(t=>t.r).map(t=>t.r.toNumber());
 let peak=start||ZERO,eq=start||ZERO,maxDd=ZERO,maxDdPct=null,run=0,best=0,worst=0,cur=0;
 for(const t of list){
  eq=eq.plus(t.net);if(eq.gt(peak))peak=eq;const dd=peak.minus(eq);
  if(dd.gt(maxDd)){maxDd=dd;if(start&&peak.gt(0))maxDdPct=dd.div(peak).mul(HUNDRED);}
  const s=t.net.gt(0)?1:t.net.lt(0)?-1:0;cur=s===0?0:Math.sign(cur)===s?cur+s:s;best=Math.max(best,cur);worst=Math.min(worst,cur);run=cur;
 }
 const holds=list.filter(t=>t.opened!==null&&t.closed!==null).map(t=>(t.closed-t.opened)/60000);
 const out={
  trades:n,wins:wins.length,losses:losses.length,breakeven:n-wins.length-losses.length,
  win_rate_percent:fmt(new Decimal(wins.length).div(n).mul(HUNDRED),2),
  net_pnl:fmt(net,dp),gross_profit:fmt(gp,dp),gross_loss:fmt(gl.neg(),dp),total_fees:fmt(list.reduce((s,t)=>s.plus(t.fees),ZERO),dp),
  profit_factor:gl.isZero()?null:fmt(gp.div(gl),2),average_win:fmt(avgWin,dp),average_loss:avgLoss?fmt(avgLoss.neg(),dp):null,
  payoff_ratio:avgWin&&avgLoss?fmt(avgWin.div(avgLoss),2):null,expectancy_per_trade:fmt(net.div(n),dp),
  largest_win:wins.length?fmt(Decimal.max(...wins.map(t=>t.net)),dp):null,largest_loss:losses.length?fmt(Decimal.min(...losses.map(t=>t.net)),dp):null,
  max_consecutive_wins:best,max_consecutive_losses:-worst,current_streak:run,
  max_drawdown:fmt(maxDd.neg(),dp),max_drawdown_percent:maxDdPct?fmt(maxDdPct.neg(),2):null,
  ending_balance:start?fmt(eq,dp):null,return_percent:start&&start.gt(0)?fmt(eq.minus(start).div(start).mul(HUNDRED),2):null,
  r_trades:rs.length,expectancy_r:rs.length?fx(mean(rs),3):null,
  // System Quality Number (Van Tharp): sqrt(N) × mean R / SD of R. Only meaningful with R multiples.
  sqn:rs.length>=2&&sd(rs)>0?fx(Math.sqrt(Math.min(rs.length,100))*mean(rs)/sd(rs),2):null,
  average_hold_minutes:holds.length?fx(mean(holds),1):null
 };
 return out;
}
function journalSummary(x,dp){
 const list=trades(x),start=optDec(x,'starting_balance',undefined,{positive:true});
 const s=stats(list,dp,start);
 const notes=[];
 if(list.length<30)notes.push('fewer_than_30_trades: statistics are unstable on small samples.');
 if(s.sqn!==null&&list.filter(t=>t.r).length>100)notes.push('sqn_capped_at_100_trades');
 return {...s,notes};
}
const SESSIONS=[[0,7,'asia'],[7,12,'london'],[12,16,'london_new_york_overlap'],[16,21,'new_york'],[21,24,'after_hours']];
function zoned(t,tz){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,weekday:'long',hour:'numeric',hourCycle:'h23'}).formatToParts(new Date(t)).map(v=>[v.type,v.value]));
 return {weekday:p.weekday.toLowerCase(),hour:Number(p.hour)%24};
}
function journalBreakdown(x,dp){
 const list=trades(x),by=x.by??'symbol',BY=['symbol','setup','direction','weekday','hour','session','tag'];
 if(!BY.includes(by))invalid('by must be one of: '+BY.join(', ')+'.');
 const tz=x.timezone??'UTC';
 try{new Intl.DateTimeFormat('en-US',{timeZone:tz});}catch(_){invalid('timezone must be an IANA time zone such as America/New_York.');}
 const groups=new Map(),add=(k,t)=>{if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t);};
 let skipped=0;
 for(const t of list){
  const at=t.opened??t.closed;
  if(by==='symbol')add(t.symbol||'unlabelled',t);
  else if(by==='setup')add(t.setup||'unlabelled',t);
  else if(by==='direction')add(t.direction||'unlabelled',t);
  else if(by==='tag'){if(!t.tags.length)add('untagged',t);for(const g of t.tags)add(g,t);}
  else if(at===null)skipped++;
  else if(by==='weekday')add(zoned(at,tz).weekday,t);
  else if(by==='hour')add(String(zoned(at,tz).hour).padStart(2,'0')+':00',t);
  else{const h=new Date(at).getUTCHours();add(SESSIONS.find(s=>h>=s[0]&&h<s[1])[2],t);}
 }
 const total=list.reduce((s,t)=>s.plus(t.net),ZERO);
 const rows=[...groups].map(([key,g])=>{const s=stats(g,dp,null);return {key,trades:s.trades,win_rate_percent:s.win_rate_percent,net_pnl:s.net_pnl,share_of_net_percent:total.isZero()?null:fmt(g.reduce((a,t)=>a.plus(t.net),ZERO).div(total.abs()).mul(HUNDRED),1),profit_factor:s.profit_factor,expectancy_per_trade:s.expectancy_per_trade,expectancy_r:s.expectancy_r};})
  .sort((a,b)=>Number(b.net_pnl)-Number(a.net_pnl)||a.key.localeCompare(b.key));
 return {by,timezone:by==='session'?'UTC':tz,groups:rows,best:rows[0]?.key??null,worst:rows.length>1?rows[rows.length-1].key:null,trades_without_time:skipped,
  ...(by==='session'?{session_hours_utc:Object.fromEntries(SESSIONS.map(s=>[s[2],`${String(s[0]).padStart(2,'0')}:00-${String(s[1]).padStart(2,'0')}:00`]))}:{})};
}
// Behaviour: patterns traders lose money to. Each finding names the trades involved so a journal can highlight them.
function journalBehavior(x,dp){
 const list=trades(x),window=int(x.revenge_window_minutes,'revenge_window_minutes',1,1440,30);
 const maxPerDay=x.max_trades_per_day===undefined?null:int(x.max_trades_per_day,'max_trades_per_day',1,500);
 const tz=x.timezone??'UTC';try{new Intl.DateTimeFormat('en-US',{timeZone:tz});}catch(_){invalid('timezone must be an IANA time zone such as America/New_York.');}
 const findings=[],sizeOf=t=>t.risk??t.size;
 // 1. Revenge trading: a trade opened soon after a loss, at a larger size than the losing trade.
 const revenge=[];
 for(let k=1;k<list.length;k++){
  const prev=list[k-1],t=list[k];
  if(!prev.net.lt(0)||prev.closed===null||t.opened===null)continue;
  const gap=(t.opened-prev.closed)/60000,ps=sizeOf(prev),ts=sizeOf(t);
  if(gap>=0&&gap<=window&&ps&&ts&&ts.gte(ps.mul('1.5')))revenge.push(t);
 }
 if(revenge.length){const s=stats(revenge,dp,null);findings.push({id:'revenge_trading',severity:revenge.length>=3?'high':'medium',trades:revenge.map(t=>t.i),count:revenge.length,net_pnl:s.net_pnl,win_rate_percent:s.win_rate_percent,
  message:`${revenge.length} trade${revenge.length>1?'s were':' was'} opened within ${window} minutes of a loss at 1.5× the size or more. Net result of those trades: ${s.net_pnl}.`});}
 // 2. Overtrading days: more trades than the limit (or far above the trader's usual day).
 const days=new Map();for(const t of list){const at=t.opened??t.closed;if(at===null)continue;const d=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));if(!days.has(d))days.set(d,[]);days.get(d).push(t);}
 const counts=[...days.values()].map(g=>g.length),limit=maxPerDay??(counts.length>=5?Math.max(3,Math.ceil(mean(counts)+2*sd(counts))):null);
 const heavy=limit?[...days].filter(([,g])=>g.length>limit):[];
 if(heavy.length){const all=heavy.flatMap(([,g])=>g),s=stats(all,dp,null);findings.push({id:'overtrading',severity:heavy.length>=3?'high':'medium',days:heavy.map(([d,g])=>({date:d,trades:g.length,net_pnl:fmt(g.reduce((a,t)=>a.plus(t.net),ZERO),dp)})),limit,net_pnl:s.net_pnl,
  message:`${heavy.length} day${heavy.length>1?'s':''} had more than ${limit} trades. Net result on those days: ${s.net_pnl}.`});}
 // 3. Size escalation: risk taken after losses compared with risk after wins.
 const afterLoss=[],afterWin=[];for(let k=1;k<list.length;k++){const s=sizeOf(list[k]);if(!s)continue;if(list[k-1].net.lt(0))afterLoss.push(s.toNumber());else if(list[k-1].net.gt(0))afterWin.push(s.toNumber());}
 const escalation=afterLoss.length>=3&&afterWin.length>=3?mean(afterLoss)/mean(afterWin):null;
 if(escalation!==null&&escalation>=1.25)findings.push({id:'size_escalation_after_losses',severity:escalation>=1.6?'high':'medium',ratio:fx(escalation,2),message:`Position size after a loss is ${fx(escalation,2)}× the size after a win. Raising size to win losses back speeds up drawdowns.`});
 // 4. Holding losers longer than winners.
 const hold=g=>g.filter(t=>t.opened!==null&&t.closed!==null).map(t=>(t.closed-t.opened)/60000);
 const hw=hold(list.filter(t=>t.net.gt(0))),hl=hold(list.filter(t=>t.net.lt(0)));
 const holdRatio=hw.length>=3&&hl.length>=3&&mean(hw)>0?mean(hl)/mean(hw):null;
 if(holdRatio!==null&&holdRatio>=1.5)findings.push({id:'holding_losers_longer',severity:holdRatio>=2.5?'high':'medium',ratio:fx(holdRatio,2),average_win_hold_minutes:fx(mean(hw),1),average_loss_hold_minutes:fx(mean(hl),1),message:`Losing trades are held ${fx(holdRatio,1)}× longer than winners on average.`});
 // 5. Tilt: results right after two or more losses in a row.
 const tilt=[];for(let k=2;k<list.length;k++)if(list[k-1].net.lt(0)&&list[k-2].net.lt(0))tilt.push(list[k]);
 const base=stats(list,dp,null);
 if(tilt.length>=3){const s=stats(tilt,dp,null),drop=Number(base.win_rate_percent)-Number(s.win_rate_percent);if(drop>=10)findings.push({id:'tilt_after_losing_streak',severity:drop>=20?'high':'medium',trades:tilt.map(t=>t.i),win_rate_percent:s.win_rate_percent,overall_win_rate_percent:base.win_rate_percent,message:`After two losses in a row, the win rate falls to ${s.win_rate_percent}% from ${base.win_rate_percent}% overall.`});}
 // 6. Trades without a defined risk.
 const noRisk=list.filter(t=>!t.risk&&!t.r).length;
 if(noRisk/list.length>0.2)findings.push({id:'undefined_risk',severity:noRisk/list.length>0.5?'medium':'low',count:noRisk,message:`${noRisk} of ${list.length} trades have no risk_amount or r_multiple, so their risk was not defined before entry.`});
 // Discipline score: starts at 100; each finding deducts by severity. A summary, not a grade of skill.
 const penalty={high:25,medium:12,low:5},score=Math.max(0,100-findings.reduce((s,f)=>s+penalty[f.severity],0));
 return {discipline_score:score,rating:score>=85?'disciplined':score>=65?'mostly_disciplined':score>=40?'needs_work':'at_risk',findings,
  checked:['revenge_trading','overtrading','size_escalation_after_losses','holding_losers_longer','tilt_after_losing_streak','undefined_risk'],
  trades:list.length,score_method:'100 minus 25 per high, 12 per medium and 5 per low finding.'};
}

/* ------------------------------------------------------------------ 14. Strategy Lab */
// Deterministic PRNG (mulberry32) so the same seed always returns the same simulation.
function rng(seed){let a=seed>>>0;return ()=>{a=a+0x6D2B79F5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
const pctile=(sorted,p)=>{if(!sorted.length)return null;const i=(sorted.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);};
function edge(x){
 if(x.r_multiples!==undefined){
  if(!Array.isArray(x.r_multiples)||x.r_multiples.length<5||x.r_multiples.length>2000)invalid('r_multiples must be an array of 5 to 2,000 results in R.');
  const rs=x.r_multiples.map((v,i)=>dec(v,`r_multiples[${i}]`,{min:-50,max:100}).toNumber());
  return {kind:'bootstrap',draw:u=>rs[Math.min(rs.length-1,Math.floor(u*rs.length))],win:rs.filter(r=>r>0).length/rs.length,expectancy:mean(rs)};
 }
 const p=dec(x.win_rate_percent,'win_rate_percent',{min:0,max:100}).toNumber()/100,w=dec(x.average_win_r,'average_win_r',{positive:true,max:100}).toNumber(),l=optDec(x,'average_loss_r',1,{positive:true,max:50}).toNumber();
 return {kind:'win_rate',draw:u=>u<p?w:-l,win:p,expectancy:p*w-(1-p)*l};
}
function simulate(x,e,riskPct,n,sims,seed,ruinDd,sizing){
 const start=1,rand=rng(seed),finals=[],dds=[],streaks=[];let ruined=0,profitable=0;
 for(let s=0;s<sims;s++){
  let eq=start,peak=start,maxDd=0,run=0,longest=0,dead=false;
  for(let k=0;k<n;k++){
   const r=e.draw(rand()),risk=(sizing==='fixed'?start:eq)*riskPct;
   eq+=r*risk;if(eq<=0){eq=0;dead=true;}
   if(eq>peak)peak=eq;const dd=(peak-eq)/peak;if(dd>maxDd)maxDd=dd;
   run=r<0?run+1:0;if(run>longest)longest=run;
   if(dead)break;
  }
  finals.push(eq);dds.push(maxDd);streaks.push(longest);if(maxDd>=ruinDd||dead)ruined++;if(eq>start)profitable++;
 }
 finals.sort((a,b)=>a-b);dds.sort((a,b)=>a-b);streaks.sort((a,b)=>a-b);
 return {finals,dds,streaks,ruined,profitable};
}
function simCommon(x){
 const n=int(x.trades,'trades',1,1000,100),sims=int(x.simulations,'simulations',100,10000,2000);
 if(n*sims>2000000)invalid('trades × simulations may be at most 2,000,000.');
 const seed=int(x.seed,'seed',0,4294967295,42),ruinDd=dec(x.ruin_drawdown_percent??50,'ruin_drawdown_percent',{min:1,max:100}).toNumber()/100;
 const sizing=x.sizing??'fixed_fractional';if(!['fixed_fractional','fixed'].includes(sizing))invalid('sizing must be fixed_fractional or fixed.');
 return {n,sims,seed,ruinDd,sizing};
}
function monteCarlo(x,dp){
 const e=edge(x),{n,sims,seed,ruinDd,sizing}=simCommon(x),riskPct=dec(x.risk_percent??1,'risk_percent',{positive:true,max:100}).toNumber()/100;
 const start=optDec(x,'starting_balance',10000,{positive:true}).toNumber();
 const r=simulate(x,e,riskPct,n,sims,seed,ruinDd,sizing),money=v=>fx(v*start,dp),pc=v=>fx(v*100,2);
 return {model:e.kind,trades_per_run:n,simulations:sims,seed,sizing,risk_percent:fx(riskPct*100,2),edge:{win_rate_percent:fx(e.win*100,2),expectancy_r:fx(e.expectancy,3)},
  ending_balance:{p5:money(pctile(r.finals,0.05)),p25:money(pctile(r.finals,0.25)),median:money(pctile(r.finals,0.5)),p75:money(pctile(r.finals,0.75)),p95:money(pctile(r.finals,0.95)),mean:money(mean(r.finals))},
  median_return_percent:pc(pctile(r.finals,0.5)-1),probability_of_profit_percent:pc(r.profitable/sims),
  max_drawdown_percent:{median:pc(pctile(r.dds,0.5)),p95:pc(pctile(r.dds,0.95)),worst:pc(r.dds[r.dds.length-1])},
  probability_of_ruin_percent:pc(r.ruined/sims),ruin_definition:`drawdown of ${fx(ruinDd*100,0)}% or more from peak`,
  longest_losing_streak:{median:pctile(r.streaks,0.5),p95:pctile(r.streaks,0.95)},
  warnings:e.expectancy<=0?['negative_or_zero_expectancy']:[]};
}
function riskOfRuin(x){
 const e=edge(x),{n,sims,seed,ruinDd,sizing}=simCommon(x);
 const levels=x.risk_percents??[0.25,0.5,1,1.5,2,3,5];
 if(!Array.isArray(levels)||!levels.length||levels.length>12)invalid('risk_percents must be an array of 1 to 12 percentages.');
 const risks=levels.map((v,i)=>dec(v,`risk_percents[${i}]`,{positive:true,max:100}).toNumber());
 if(n*sims*risks.length>6000000)invalid('trades × simulations × risk levels may be at most 6,000,000.');
 const maxRuin=dec(x.max_acceptable_ruin_percent??5,'max_acceptable_ruin_percent',{min:0,max:100}).toNumber();
 const table=risks.map(rp=>{const r=simulate(x,e,rp/100,n,sims,seed,ruinDd,sizing);return {risk_percent:fx(rp,2),probability_of_ruin_percent:fx(r.ruined/sims*100,2),median_return_percent:fx((pctile(r.finals,0.5)-1)*100,2),median_max_drawdown_percent:fx(pctile(r.dds,0.5)*100,2)};});
 const safe=table.filter(t=>Number(t.probability_of_ruin_percent)<=maxRuin);
 return {model:e.kind,trades:n,simulations:sims,seed,sizing,ruin_definition:`drawdown of ${fx(ruinDd*100,0)}% or more from peak`,table,
  highest_risk_within_limit:safe.length?safe.sort((a,b)=>Number(b.risk_percent)-Number(a.risk_percent))[0].risk_percent:null,max_acceptable_ruin_percent:fx(maxRuin,2),
  edge:{win_rate_percent:fx(e.win*100,2),expectancy_r:fx(e.expectancy,3)},warnings:e.expectancy<=0?['negative_or_zero_expectancy']:[]};
}
// Exact probabilities of losing streaks (dynamic programming over the current run length).
function streaks(x){
 const p=dec(x.win_rate_percent,'win_rate_percent',{min:0,max:100}).toNumber()/100,q=1-p,n=int(x.trades,'trades',1,10000,100),K=int(x.max_streak,'max_streak',1,50,15);
 // noRun[k] = P(no losing run of length >= k in n trades)
 const noRun=k=>{let st=new Array(k).fill(0);st[0]=1;for(let t=0;t<n;t++){const nx=new Array(k).fill(0);for(let j=0;j<k;j++){if(!st[j])continue;nx[0]+=st[j]*p;if(j+1<k)nx[j+1]+=st[j]*q;}st=nx;}return st.reduce((a,b)=>a+b,0);};
 const table=[];let expected=0;
 for(let k=1;k<=K;k++){const atLeast=1-noRun(k);table.push({losing_streak:k,probability_percent:fx(Math.min(100,Math.max(0,atLeast*100)),2)});expected+=atLeast;}
 const conf=c=>{if(q===0)return 0;for(let k=1;k<=K;k++)if(1-noRun(k+1)<=1-c)return k;return `>${K}`;};
 return {win_rate_percent:fx(p*100,2),trades:n,table,expected_longest_losing_streak:fx(expected,2),
  longest_losing_streak_95_percent:conf(0.95),longest_losing_streak_99_percent:conf(0.99),
  note:'Probability of at least one run of that many consecutive losses within the given number of independent trades. The expected longest streak sums the table, so it is exact when max_streak covers all likely streaks.'};
}

/* ------------------------------------------------------------------ 15. Pre-Trade Check */
function evaluate(x,dp){
 const direction=x.direction;if(!['long','short'].includes(direction))invalid('direction must be long or short.');
 const balance=dec(x.account_balance,'account_balance',{positive:true}),entry=dec(x.entry_price,'entry_price',{positive:true}),stop=dec(x.stop_loss_price,'stop_loss_price',{positive:true});
 const target=optDec(x,'take_profit_price',undefined,{positive:true});
 if(direction==='long'?!stop.lt(entry):!stop.gt(entry))invalid(`stop_loss_price must be ${direction==='long'?'below':'above'} entry_price for a ${direction} trade.`);
 if(target&&(direction==='long'?!target.gt(entry):!target.lt(entry)))invalid(`take_profit_price must be ${direction==='long'?'above':'below'} entry_price for a ${direction} trade.`);
 const vpp=dec(x.value_per_point,'value_per_point',{positive:true});
 const step=optDec(x,'lot_step','0.01',{positive:true}),minLot=optDec(x,'minimum_lot',step.toString(),{positive:true}),maxLot=optDec(x,'maximum_lot',undefined,{positive:true});
 if(x.risk_percent===undefined&&x.risk_amount===undefined)invalid('Send risk_percent or risk_amount.');
 if(x.risk_percent!==undefined&&x.risk_amount!==undefined)invalid('Send only one of risk_percent or risk_amount.');
 const budget=x.risk_amount!==undefined?dec(x.risk_amount,'risk_amount',{positive:true}):balance.mul(dec(x.risk_percent,'risk_percent',{positive:true,max:100})).div(HUNDRED);
 const distance=entry.minus(stop).abs(),perLot=distance.mul(vpp);
 let lots=budget.div(perLot).div(step).floor().mul(step);if(maxLot&&lots.gt(maxLot))lots=maxLot.div(step).floor().mul(step);
 const tooSmall=lots.lt(minLot),risk=tooSmall?ZERO:lots.mul(perLot),riskPct=risk.div(balance).mul(HUNDRED);
 const reward=target?target.minus(entry).abs().mul(vpp).mul(lots):null,rr=target?target.minus(entry).abs().div(distance):null;
 const R=x.rules&&typeof x.rules==='object'&&!Array.isArray(x.rules)?x.rules:{};
 const maxRisk=optDec(R,'max_risk_percent','2',{positive:true,max:100}),minRR=optDec(R,'min_reward_risk','1.5',{nonNegative:true,max:100});
 const checks=[],add=(id,status,message)=>checks.push({id,status,message});
 add('position_size',tooSmall?'fail':'pass',tooSmall?`The risk budget is too small for the minimum size of ${minLot} at this stop distance.`:`Size ${lots.toFixed(step.decimalPlaces())} risks ${fmt(risk,dp)} (${fmt(riskPct,2)}% of the account).`);
 add('risk_per_trade',riskPct.gt(maxRisk)?'fail':riskPct.gt(maxRisk.mul('0.75'))?'warn':'pass',`Risk is ${fmt(riskPct,2)}% against a limit of ${fmt(maxRisk,2)}%.`);
 if(rr)add('reward_to_risk',rr.lt(minRR)?'fail':rr.lt(minRR.plus('0.5'))?'warn':'pass',`Reward-to-risk is ${fmt(rr,2)} against a minimum of ${fmt(minRR,2)}.`);
 else add('reward_to_risk','warn','No take_profit_price was sent, so reward-to-risk cannot be checked.');
 if(R.open_risk_percent!==undefined){const open=dec(R.open_risk_percent,'rules.open_risk_percent',{nonNegative:true,max:100}),maxOpen=optDec(R,'max_open_risk_percent','6',{positive:true,max:100}),after=open.plus(riskPct);add('total_open_risk',after.gt(maxOpen)?'fail':after.gt(maxOpen.mul('0.8'))?'warn':'pass',`Open risk after this trade: ${fmt(after,2)}% (limit ${fmt(maxOpen,2)}%).`);}
 if(R.today_pnl!==undefined&&R.daily_loss_limit_percent!==undefined){const today=dec(R.today_pnl,'rules.today_pnl'),limit=dec(R.daily_loss_limit_percent,'rules.daily_loss_limit_percent',{positive:true,max:100}).div(HUNDRED).mul(balance),left=limit.plus(Decimal.min(today,ZERO));add('daily_loss_limit',left.lte(0)||risk.gt(left)?'fail':risk.gt(left.mul('0.5'))?'warn':'pass',left.lte(0)?'The daily loss limit has already been reached.':`Room left before the daily loss limit: ${fmt(left,dp)}; this trade risks ${fmt(risk,dp)}.`);}
 if(R.trades_today!==undefined&&R.max_trades_per_day!==undefined){const done=int(R.trades_today,'rules.trades_today',0,10000),max=int(R.max_trades_per_day,'rules.max_trades_per_day',1,10000);add('trades_per_day',done>=max?'fail':done+1===max?'warn':'pass',`This would be trade ${done+1} of a maximum ${max} today.`);}
 if(R.consecutive_losses!==undefined){const cl=int(R.consecutive_losses,'rules.consecutive_losses',0,1000),stopAfter=int(R.stop_after_consecutive_losses??3,'rules.stop_after_consecutive_losses',1,100);add('losing_streak',cl>=stopAfter?'fail':cl+1===stopAfter?'warn':'pass',cl>=stopAfter?`${cl} losses in a row: your rule is to stop trading for now.`:`${cl} consecutive loss${cl===1?'':'es'} so far (stop after ${stopAfter}).`);}
 if(x.events!==undefined){
  if(!Array.isArray(x.events)||x.events.length>50)invalid('events must be an array of at most 50 scheduled releases.');
  const now=time(x.at,'at')??Date.now(),buffer=int(R.news_buffer_minutes,'rules.news_buffer_minutes',0,1440,30);
  const near=x.events.map((e,i)=>({title:label(e?.title,`events[${i}].title`,120),at:time(e?.time,`events[${i}].time`),impact:e?.impact??'high'})).filter(e=>e.impact!=='low'&&Math.abs(e.at-now)<=buffer*60000);
  add('scheduled_news',near.some(e=>e.impact==='high')?'fail':near.length?'warn':'pass',near.length?`${near.map(e=>e.title).join(', ')} within ${buffer} minutes of entry.`:`No medium or high-impact release within ${buffer} minutes.`);
 }
 const fails=checks.filter(c=>c.status==='fail').length,warns=checks.filter(c=>c.status==='warn').length;
 return {verdict:fails?'no_go':warns?'caution':'go',score:Math.max(0,100-fails*30-warns*10),
  position:{lots:tooSmall?'0':lots.toFixed(step.decimalPlaces()),risk_amount:fmt(risk,dp),risk_percent:fmt(riskPct,2),risk_budget:fmt(budget,dp),stop_distance:distance.toString(),
   reward_amount:reward?fmt(reward,dp):null,reward_to_risk:rr?fmt(rr,2):null,break_even_win_rate_percent:rr?fmt(HUNDRED.div(rr.plus(1)),2):null},
  checks,summary:fails?`${fails} rule${fails>1?'s':''} failed. Do not take this trade as planned.`:warns?`All rules pass with ${warns} warning${warns>1?'s':''}.`:'All rules pass.'};
}

/* ------------------------------------------------------------------ dispatch */
function trader(group,name,x){
 if(!x||typeof x!=='object'||Array.isArray(x))invalid('Send a JSON object.');
 if(!ENDPOINTS[group]||!ENDPOINTS[group].includes(name))invalid(`Endpoint not found. Use one of: ${(ENDPOINTS[group]||[]).join(', ')}.`,'not_found');
 const dp=int(x.decimals,'decimals',0,8,2);
 const run={journal:{summary:journalSummary,breakdown:journalBreakdown,behavior:journalBehavior},simulation:{'monte-carlo':monteCarlo,'risk-of-ruin':riskOfRuin,streaks},plan:{evaluate}}[group][name];
 return {...run(x,dp),data_basis:'caller_supplied'};
}
module.exports={trader,ENDPOINTS,_test:{rng,pctile}};
