let call,billingAuth;
const $=id=>document.getElementById(id);
const catalog=window.FynxProCatalog;
const riskFields=[['balance','Account balance','10000'],['riskPct','Risk per trade (%)','1'],['entry','Entry price','100'],['stop','Stop price','98'],['target','Target price','104'],['multiplier','Contract multiplier','1'],['rate','Quote → account conversion rate','1']];
const definitions={analytics:[],export:[['startDate','Start date (optional)','','date'],['endDate','End date (optional)','','date']],risk:riskFields,scenarios:riskFields,review:[['notes','Trade thesis and review','','textarea'],['plan','Entry plan defined',false,'checkbox'],['risk','Risk budget checked',false,'checkbox'],['event','Scheduled events checked',false,'checkbox'],['execution','Execution followed the plan',false,'checkbox'],['review','Outcome and lesson recorded',false,'checkbox']],watchlist:[['symbols','Symbols, separated by commas','AAPL, MSFT, BTCUSD','text'],['notes','Research notes (up to 2,000 characters)','','textarea']],portfolio:[['balance','Account equity','10000'],['shock','Price shock (%)','-5'],['positions','Positions: SYMBOL, signed value in account currency (one per line)','AAPL, 6000\nMSFT, 4000\nSPY, -2000','textarea']],simulation:[['balance','Starting equity','10000'],['riskPct','Risk per trade (%)','1'],['winRate','Assumed win rate (%)','45'],['rewardRisk','Assumed reward/risk','2'],['trades','Trades per path (1–500)','100']]};
let state={tier:null,plans:{}},selected='analytics',busy=null,user=null,authEpoch=0;
let inputRevision=0,hasCurrentResult=false,exportUrl=null,saveAttempt=null;
let simulationBaseline=null;
// Manual verification supersedes background verification for the same account.
let membershipRevision=0,savedListRevision=0;
const checkoutToolKey='fynxProCheckoutTool';
// Keep unsaved inputs in this page only; never carry them across account changes.
const toolDrafts=new Map();
const checkoutOutcome=()=>new URLSearchParams(location.search).get('checkout');
function rememberTool(tool){try{sessionStorage.setItem(checkoutToolKey,tool);}catch{}}
// Prefer the explicit server return route (or a later tool selection); storage is only a legacy fallback.
const requestedTool=()=>{let key=new URLSearchParams(location.search).get('tool');if(!Object.hasOwn(catalog,key)&&['complete','cancelled'].includes(checkoutOutcome())){try{const saved=sessionStorage.getItem(checkoutToolKey);if(Object.hasOwn(catalog,saved))key=saved;}catch{}}return Object.hasOwn(catalog,key)?key:'analytics';};
const returnPath=()=>'/pro?tool='+selected+'#workbench';
const signInPath=()=>'/auth/login?returnTo='+encodeURIComponent(returnPath());
const title=k=>k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase()).replace(/PL/g,'P/L');
// Position sizing returns values down to 0.000001; rounding units to 3 decimals can falsely show zero.
const fmt=(v,key,digits=key==='units'?6:3)=>{
 if(typeof v!=='number')return v===null?'—':String(v);
 if(!Number.isFinite(v))return '—';
 // Keep the unit attached to both ordinary and very small nonzero financial metrics.
 const suffix=['winRate','lossFrequency','profitFrequency','breakEvenFrequency','drawdownP90','lossAtStopPctOfEquity','profitAtTargetPctOfEquity'].includes(key)?'%':['entryNotionalToEquity','grossLeverage'].includes(key)?'×':'';
 // Do not present a nonzero modeled amount or ratio as zero merely because it is small.
 if(v!==0&&Math.abs(v)<0.5*10**(-digits))
  return v.toLocaleString(undefined,{maximumSignificantDigits:3,notation:Math.abs(v)<1e-6?'scientific':'standard'})+suffix;
 return v.toLocaleString(undefined,{maximumFractionDigits:digits})+suffix;
};
function node(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
// Paid result tables may overflow on narrow screens; let keyboard users focus and scroll them.
function resultTableWrap(label){
 const wrap=node('div',undefined,'table-wrap');
 wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',label);
 return wrap;
}
function status(s){$('status').textContent=s;}
function clearExportUrl(){if(exportUrl){URL.revokeObjectURL(exportUrl);exportUrl=null;}}
function expireExport(url){
 if(!url||exportUrl!==url)return;
 clearExportUrl();hasCurrentResult=false;
 const area=$('result'),restoreFocus=area.contains(document.activeElement);
 area.replaceChildren(node('p','This temporary CSV download has expired. Run analysis again to generate a fresh export.'));
 if(restoreFocus)$('runTool').focus({preventScroll:true});
}
function freshSaveRequestId(){
 // The backend accepts UUID-shaped idempotency keys. Use browser cryptographic randomness only.
 const bytes=new Uint8Array(16);window.crypto.getRandomValues(bytes);
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
function invalidateResult(){
 inputRevision++;saveAttempt=null;
 if(!hasCurrentResult)return;
 hasCurrentResult=false;
 clearExportUrl();
 const area=$('result');
 area.replaceChildren(node('p','Inputs changed. Run this tool again to update the result.','print-stale-result'));
 if(selected==='simulation')renderPendingSimulationBaseline(area);
 status('Inputs changed. Run analysis again to update the result.');
}
function entitled(){return state.plans?.[state.tier]?.products?.includes(selected)===true;}
function accountIsCurrent(uid,epoch){return !!uid&&user?.uid===uid&&billingAuth?.currentUser?.uid===uid&&authEpoch===epoch;}
function updateNewsDraftLink(){
 $('newsDraftReturn')?.remove();
 if(!authEpoch)return;
 try{
  const key='fynx.news.researchDraft.v1',draft=JSON.parse(sessionStorage.getItem(key));
  if(!draft||!Number.isFinite(draft.createdAt)||draft.createdAt>Date.now()||Date.now()-draft.createdAt>7200000||typeof draft.returnPath!=='string'||!/^\/(?:news(?:\/news)?|market-analysis)(?:\.html)?$/.test(draft.returnPath))return;
  if(draft.ownerUid&&draft.ownerUid!==user?.uid){sessionStorage.removeItem(key);return;}
  if(!draft.ownerUid){if(!draft.claimOnSignIn)return;if(user){draft.ownerUid=user.uid;draft.claimOnSignIn=false;sessionStorage.setItem(key,JSON.stringify(draft));}}
  const note=node('p','Your news research draft is kept in this tab for up to two hours. ');note.id='newsDraftReturn';
  const link=node('a','Return to your research note');link.href=draft.returnPath.replace(/\.html$/, '')+'?resumeResearch=1';note.append(link);$('accessMessage').after(note);
 }catch{}
}
function updateAccess(){if(selected==='export')for(const field of $('fields').querySelectorAll('[data-export-date-control]'))field.hidden=!entitled();const plan=state.plans?.[state.tier];$('membershipTitle').textContent=plan?(state.accessProvider==='owner'?(state.membershipLabel||'FYNX Owner — Lifetime Unlimited Access'):state.accessProvider==='apple'?'FYNX Pro · App Store':plan.name+' membership'):state.billingUnavailable?'Membership unavailable':user?'Free account':'Free to explore';$('membershipText').textContent=plan&&state.accessProvider==='owner'?'Complimentary lifetime access to every FYNX product and every future premium feature. No subscription, no payment, no daily limits.':plan&&state.accessProvider==='apple'?'Verified App Store access. Manage renewal through Apple.':plan?`${plan.products.length} advanced tools · ${plan.saved} saved workspaces. ${state.subscription?.cancelAtPeriodEnd?'Cancels at period end.':'Monthly subscription active.'}`:state.billingUnavailable?(state.hasBillingAccount?'We could not verify your membership. Refresh to try again; Manage subscription remains available for payment details and cancellation.':'We could not verify your membership. Refresh to try again.'):'Free dashboard, news, learning and standard tools. Pro remains optional.';$('manageBilling').hidden=!state.hasBillingAccount;$('signIn').textContent=user?'Profile':'Sign in';$('signIn').href=user?'/profile':signInPath();$('accessMessage').replaceChildren();if(!user){$('accessMessage').append(node('span','Browsing is free. '));const a=node('a','Sign in to save work or choose a membership.');a.href=signInPath();$('accessMessage').append(a);}else if(state.billingUnavailable){$('accessMessage').textContent='Membership verification is temporarily unavailable. Refresh before using a paid tool.';}else if(!entitled()){$('accessMessage').textContent=`${catalog[selected][1]} or higher unlocks this tool. Choose a monthly membership above.`;}else $('accessMessage').textContent='Included in your membership.';updateNewsDraftLink();}
function selectTool(key,input,{reset=false}={}){if(!Object.hasOwn(catalog,key))return;
 if(reset){toolDrafts.clear();simulationBaseline=null;}
 else if($('fields')?.querySelector('[name]')){
  const draft={};
  for(const [name,,,type='number'] of definitions[selected]){
   const field=$('tool-'+name);
   if(field)draft[name]=type==='checkbox'?field.checked:field.value;
  }
  toolDrafts.set(selected,draft);
 }
 input??=toolDrafts.get(key);
 saveAttempt=null;clearExportUrl();inputRevision++;hasCurrentResult=false;selected=key;const url=new URL(location.href);url.searchParams.set('tool',key);history.replaceState(null,'',url);$('toolGuide').href=catalog[key][3];for(const b of $('productCards').querySelectorAll('button[data-key]'))b.setAttribute('aria-pressed',String(b.dataset.key===key));$('toolTitle').textContent=catalog[key][0];$('toolTier').textContent=catalog[key][1].toUpperCase();$('toolDescription').textContent=catalog[key][2];$('fields').replaceChildren();for(const [name,label,value,type='number'] of definitions[key]){const wrap=node('div',undefined,type==='textarea'?'wide':'');const l=node('label',label);l.htmlFor='tool-'+name;const e=document.createElement(type==='textarea'?'textarea':'input');e.id='tool-'+name;e.name=name;if(type!=='textarea')e.type=type;if(type==='number'){e.step='any';if(key==='simulation'&&name==='trades'){e.min='1';e.max='500';e.step='1';}}if(type==='checkbox'){wrap.className='check';e.checked=input?.[name]??value;wrap.append(e,l);}else{e.value=input?.[name]??value;e.required=name!=='notes'&&type!=='date';if(key==='export'){wrap.dataset.exportDateControl='';e.setAttribute('aria-describedby','exportDateHelp');}wrap.append(l,e);}e.addEventListener(type==='checkbox'?'change':'input',invalidateResult);$('fields').append(wrap);}if(key==='analytics'||key==='export')$('fields').append(node('p','Uses up to 1,000 of your dated, saved Journal trades. No sample account results are substituted.','wide'));if(key==='export'){const help=node('p','Both endpoints are included. Filtering uses dates recorded in the Journal; records without a valid date are omitted from filtered exports. Leave both blank for the full export.','wide');help.id='exportDateHelp';help.dataset.exportDateControl='';$('fields').append(help);}$('saveTool').hidden=key==='export';$('result').replaceChildren(node('p','Run this tool to see your result.'));status('');updateAccess();}
function inputs(){const d={};for(const [name,,,type='number'] of definitions[selected]){const e=$('tool-'+name);d[name]=type==='checkbox'?e.checked:e.value;}if(selected==='export'){if(d.startDate&&d.endDate&&d.startDate>d.endDate)throw Error('Start date must be on or before end date.');if(!d.startDate)delete d.startDate;if(!d.endDate)delete d.endDate;}if(selected==='watchlist'){if(d.notes.length>2000)throw Error('Research notes must be 2,000 characters or fewer. Shorten your note before running or saving.');d.symbols=d.symbols.split(',').map(x=>x.trim()).filter(Boolean);}if(selected==='portfolio')d.positions=d.positions.split('\n').filter(x=>x.trim()).map(line=>{const parts=line.split(',');if(parts.length!==2)throw Error('Use one SYMBOL, signed value pair per line.');return {symbol:parts[0].trim(),value:parts[1].trim()};});return d;}
// Inspect only the returned paid path; never infer deposits or fetch market data.
function renderPathInspector(area,values,journalUnit){
 if(!['analytics','simulation'].includes(selected)||!Array.isArray(values)||!values.length||!values.every(Number.isFinite))return;
 const simulated=selected==='simulation',details=node('details');details.className='path-inspector';
 details.append(node('summary','Inspect path: trade changes and drawdowns'));
 details.append(node('p',simulated?'One illustrative simulated path, not the distribution across all 500 paths. Amounts are in account currency; not a forecast.':'Recorded Journal trade order. Cumulative realized P/L starts at zero, not account equity. '+(journalUnit?'Amounts are in '+journalUnit+'.':'Historical amounts have no verified currency.')));
 const caption=simulated?'Illustrative equity path details':'Realized P/L path details';
 const wrap=resultTableWrap(caption),table=node('table');
 table.append(node('caption',caption));
 const head=node('tr'),thead=node('thead');
 for(const label of ['Step',simulated?'Equity':'Cumulative P/L','Change','Drawdown from peak']){const th=node('th',label);th.scope='col';head.append(th);}
 thead.append(head);table.append(thead);const body=node('tbody');
 let previous=simulated?values[0]:0,peak=previous;
 values.forEach((value,index)=>{
  peak=Math.max(peak,value);const row=node('tr'),label=node('th',simulated&&index===0?'Start':`Trade ${simulated?index:index+1}`);label.scope='row';
  row.append(label,node('td',fmt(value)),node('td',simulated&&index===0?'—':fmt(value-previous)),node('td',fmt(peak-value)));body.append(row);previous=value;
 });
 table.append(body);wrap.append(table);details.append(wrap);area.append(details);
}
// Journal cumulative P/L begins at zero; simulated paths already include starting equity.
function chartValues(product,curve){
 if(!['analytics','simulation'].includes(product)||!Array.isArray(curve)||!curve.length||!curve.every(Number.isFinite))return [];
 return product==='analytics'?[0,...curve]:curve;
}
// Keep reported net P/L unchanged. Rank contributions from the server-returned rows only.
function renderPortfolioDrivers(area,result,analysisInput,historical){
 const rows=result.rows;
 if(selected!=='portfolio'||!Array.isArray(rows)||!rows.length)return;
 const bySymbol=new Map();
 for(const row of rows){
  if(typeof row?.symbol!=='string'||!Number.isFinite(row.scenarioPL))return;
  const symbol=row.symbol.trim().toUpperCase();
  if(!symbol)return;
  // Compensate per-symbol sums just as the backend protects aggregate net exposure.
  // Otherwise large opposing rows can erase a small genuine driver or create a false one.
  const state=bySymbol.get(symbol)??{sum:0,correction:0};
  const value=row.scenarioPL,next=state.sum+value;
  state.correction+=Math.abs(state.sum)>=Math.abs(value)?(state.sum-next)+value:(value-next)+state.sum;
  state.sum=next;
  bySymbol.set(symbol,state);
 }
 const symbols=[...bySymbol].map(([symbol,{sum,correction}])=>[symbol,sum+correction]);
 const losses=symbols.filter(([,pl])=>pl<0).sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0]));
 const gains=symbols.filter(([,pl])=>pl>0).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 const totalLoss=losses.reduce((total,[,pl])=>total-pl,0),totalGain=gains.reduce((total,[,pl])=>total+pl,0);
 const amount=pl=>pl!==0&&Math.abs(pl)<0.0005?Number(pl.toPrecision(3)).toString():fmt(pl);
 const details=node('details',undefined,'portfolio-drivers');
 details.append(node('summary','Inspect stress drivers by symbol'));
 details.append(node('p','Positions with the same symbol are combined before ranking. Losses and gains are shown separately, in account currency.'));
 const caption='Symbol contributions to this price shock';
 const wrap=resultTableWrap(caption),table=node('table');
 table.append(node('caption',caption));
 const head=node('tr'),thead=node('thead');
 for(const label of ['Symbol','Impact','Scenario P/L','Share of impact group']){const th=node('th',label);th.scope='col';head.append(th);}
 thead.append(head);table.append(thead);
 const body=node('tbody');
 for(const [entries,impact,total] of [[losses,'Loss',totalLoss],[gains,'Gain',totalGain]]){
  for(const [symbol,pl] of entries){
   const row=node('tr'),name=node('th',symbol);name.scope='row';
   const share=Math.abs(pl)/total*100;
   row.append(name,node('td',impact),node('td',amount(pl)),node('td',share<0.05?'<0.1%':share.toFixed(1)+'%'));body.append(row);
  }
 }
 if(body.children.length){
  table.append(body);wrap.append(table);
  details.append(node('p',`Gross losses across losing symbols: ${amount(totalLoss)} · Gains across gaining symbols: ${amount(totalGain)}.`),wrap);
 }else details.append(node('p','No symbol gains or loses value under this shock.'));
 const flatCount=symbols.length-losses.length-gains.length;
 if(flatCount)details.append(node('p',`${flatCount} ${flatCount===1?'symbol has':'symbols have'} no net change.`));
 renderPortfolioSymbolPreview(details,result,analysisInput,historical,symbols);
 area.append(details);
}
// Reuse the matching run and its grouped P/L. This does not request or save another scenario.
function renderPortfolioSymbolPreview(details,result,input,historical,symbols){
 const decimal=value=>typeof value==='number'||(typeof value==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))?Number(value):NaN;
 const balance=decimal(input?.balance),shock=decimal(input?.shock);
 if(!user||!entitled()||!Number.isFinite(balance)||balance<1||balance>1e9||!Number.isFinite(shock)||shock===0||Math.abs(shock)>100||
   !Number.isFinite(result.scenarioPL)||balance+result.scenarioPL!==result.scenarioEquity||
   !result.rows.every(row=>Number.isFinite(row.value)&&row.value*shock/100===row.scenarioPL))return;
 const impacts=new Map(symbols.filter(([,pl])=>Number.isFinite(pl)&&pl!==0).sort((a,b)=>a[0].localeCompare(b[0])));
 if(!impacts.size)return;
 const preview=node('div',undefined,'portfolio-symbol-preview');
 preview.append(node('h4','What if only one symbol moves?'));
 const help=node('p',(historical?'Saved result. ':'')+'Applies the same percentage move only to your selected symbol. It can also show what happens if the selected symbol stays flat and only the others move. No position is removed. Amounts are in account currency. This is a model, not a liquidation threshold or forecast.');
 help.id='portfolio-symbol-preview-help';preview.append(help);
 const label=node('label','Symbol to isolate'),select=node('select');
 select.id='portfolio-symbol-to-isolate';label.htmlFor=select.id;select.setAttribute('aria-describedby',help.id);
 const placeholder=node('option','Choose a symbol');placeholder.value='';select.append(placeholder);
 for(const symbol of impacts.keys()){const option=node('option',symbol);option.value=symbol;select.append(option);}
 const summary=node('p');summary.setAttribute('role','status');summary.setAttribute('aria-atomic','true');
 const control=node('div',undefined,'saved-tool-filter');control.append(label,select);
 preview.append(control,summary);details.append(preview);
 const uid=user.uid,epoch=authEpoch,revision=inputRevision;
 select.addEventListener('change',()=>{
  summary.textContent='';
  if(!accountIsCurrent(uid,epoch)||revision!==inputRevision||selected!=='portfolio'||!entitled())return;
  const pl=impacts.get(select.value);if(pl===undefined)return;
  const signed=value=>(value>0?'+':'')+fmt(value);
  const isolated=node('span',select.value+' only ('+signed(shock)+'%): P/L: '+signed(pl)+'; modeled equity: '+fmt(balance+pl)+'.');
  const parallel=node('span','All symbols: P/L: '+signed(result.scenarioPL)+'; modeled equity: '+fmt(result.scenarioEquity)+'.');
  summary.append(isolated,node('br'),parallel);
  // In the complementary preview, the selected position stays in the portfolio
  // but its price is unchanged. Sum signed exposures before applying the shock,
  // rather than subtracting rounded P/L from a possibly much larger total.
  if(impacts.size<2)return;
  const modeledPL=excluded=>{
   let sum=0,correction=0;
   for(const row of result.rows){
    if(row.symbol.trim().toUpperCase()===excluded)continue;
    const value=row.value,next=sum+value;
    correction+=Math.abs(sum)>=Math.abs(value)?(sum-next)+value:(value-next)+sum;
    sum=next;
   }
   const net=sum+correction;
   return net===0?0:net*shock/100;
  };
  if(modeledPL(null)!==result.scenarioPL)return;
  const other=modeledPL(select.value);
  if(!Number.isFinite(other)||!Number.isFinite(balance+other))return;
  summary.append(node('br'),node('span','All except '+select.value+' move ('+signed(shock)+'%): P/L: '+signed(other)+'; modeled equity: '+fmt(balance+other)+'.'));
 });
}
// Invert the existing linear shock model without re-running or saving it.
function renderPortfolioLossTarget(area,result,historical){
 if(selected!=='portfolio'||!user||!entitled()||!Number.isFinite(result.netExposure))return;
 const exposure=result.netExposure,uid=user.uid,epoch=authEpoch,revision=inputRevision;
 const panel=node('details',undefined,'portfolio-loss-target');
 panel.append(node('summary','Find the shock for a loss amount'),node('p',
  (historical?'Based on this saved result. ':'')+'Uses the same uniform price move across all positions. Enter a positive loss in account currency. This is a model, not a forecast or liquidation level.'));
 const field=node('label','Modeled loss amount (account currency)'),input=node('input');
 input.type='text';input.inputMode='decimal';input.autocomplete='off';input.maxLength=18;input.placeholder='e.g. 250.00';
 field.append(input);panel.append(field);
 const message=node('p');message.setAttribute('role','status');message.setAttribute('aria-atomic','true');
 panel.append(message);
 input.oninput=()=>{
  message.textContent='';input.removeAttribute('aria-invalid');
  if(!accountIsCurrent(uid,epoch)||revision!==inputRevision||selected!=='portfolio'||!hasCurrentResult||!entitled()){panel.remove();return;}
  const raw=input.value.trim();
  if(!raw)return;
  const target=Number(raw);
  if(!/^(?:\d{1,15}(?:\.\d{1,2})?|\.\d{1,2})$/.test(raw)||!(target>0)){
   input.setAttribute('aria-invalid','true');message.textContent='Enter a positive loss amount with up to two decimal places.';return;
  }
  const size=Math.abs(exposure);
  if(size===0){message.textContent='No uniform price move reaches this loss with zero net exposure.';return;}
  if(target>size){message.textContent='The required move is outside the supported −100% to +100% range.';return;}
  const pct=target/size*100;
  const magnitude=pct<0.001?'less than 0.001%':pct.toLocaleString('en-US',{maximumFractionDigits:6})+'%';
  message.textContent=`A uniform ${exposure>0?'fall':'rise'} of ${magnitude} would produce about ${target.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})} in modeled losses.`;
 };
 area.append(panel);
}

// Compare returned simulation outcomes without recomputing saved results.
function unrecoveredSimulationPaths(counts){
 const {total,crossed,recovered}=counts||{};
 if(![total,crossed,recovered].every(Number.isSafeInteger)||total<=0||recovered<0||recovered>crossed||crossed>total)return null;
 const count=crossed-recovered;
 return {count,total,percent:100*count/total};
}
// Keep only the pinned identity and its existing Clear action after editing, not stale outcomes.
function renderPendingSimulationBaseline(area){
 const baseline=simulationBaseline,uid=user?.uid,epoch=authEpoch;
 if(!baseline||!entitled()||!accountIsCurrent(uid,epoch))return;
 const pending=node('section',undefined,'simulation-baseline-pending');
 const label=node('p',baseline.saved?'Saved baseline: '+baseline.saved.name+'.':'A simulation baseline is pinned in this page only.');
 const clear=node('button','Clear baseline');clear.type='button';
 clear.onclick=()=>{
  if(!pending.isConnected||simulationBaseline!==baseline||hasCurrentResult||selected!=='simulation'||!entitled()||!accountIsCurrent(uid,epoch))return;
  simulationBaseline=null;pending.remove();
  $('runTool').focus({preventScroll:true});status('Simulation baseline cleared.');
 };
 pending.append(label,clear);
 area.append(pending);
}
function renderSimulationComparison(area,result,input,saved=null){
 const metrics=[
  ['endingEquityMedian','Median ending equity (account currency)',false],
  ['drawdownP90','P90 maximum drawdown',true],
  ['lossFrequency','Paths ending below starting equity',true],
  ['endingEquityP10','Lower ending equity (P10, account currency)',false,true],
  ['endingEquityP90','Upper ending equity (P90, account currency)',false,true]
 ];
 const keys=['balance','riskPct','winRate','rewardRisk','trades'];
 const assumptionsFromInput=Object.fromEntries(keys.map(key=>{
  const raw=input?.[key];
  if(typeof raw==='number')return [key,raw];
  if(typeof raw!=='string'||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim()))return [key,NaN];
  const value=Number(raw);
  // Underflow isn't a genuine zero win-rate assumption.
  return [key,value===0&&/[1-9]/.test(raw.split(/[eE]/,1)[0])?NaN:value];
 }));
 const {balance,riskPct,winRate,rewardRisk,trades}=assumptionsFromInput;
 const validMetrics=metrics.every(([key,,percent,optional])=>optional||Number.isFinite(result[key])&&result[key]>=0&&(!percent||result[key]<=100));
 const validInputs=Object.values(assumptionsFromInput).every(Number.isFinite)&&Number.isInteger(trades)&&trades>=1&&trades<=500&&
  balance>=1&&balance<=1e9&&riskPct>=0.01&&riskPct<=20&&winRate>=0&&winRate<=100&&rewardRisk>=0.01&&rewardRisk<=20;
 if(!validMetrics||!validInputs){
  if(saved)area.append(node('p','This saved simulation does not have enough comparable data to pin.'));
  return;
 }
 const latest={
  metrics:Object.fromEntries(metrics.map(([key,,,optional])=>[key,optional&&(!Number.isFinite(result[key])||result[key]<0)?null:result[key]])),
  unrecovered:unrecoveredSimulationPaths(result.firstTenPercentDrawdownCounts),
  assumptions:assumptionsFromInput,
  saved
 };
 const uid=user?.uid,epoch=authEpoch;
 const panel=node('section',undefined,'simulation-compare');
 const canEdit=()=>panel.isConnected&&selected==='simulation'&&hasCurrentResult&&entitled()&&accountIsCurrent(uid,epoch);
 area.append(panel);
 const assumptions=({balance,riskPct,winRate,rewardRisk,trades})=>
  `${fmt(balance)} starting equity · ${fmt(riskPct)}% risk/trade · ${fmt(winRate)}% win rate · ${fmt(rewardRisk)} reward/risk · ${fmt(trades)} trades/path`;
 function draw(restoreFocus=false){
  panel.replaceChildren(node('h4','Compare simulations'));
  const baseline=simulationBaseline;
  const pinned=baseline===latest||Boolean(saved&&baseline?.saved?.id===saved.id);
  panel.append(node('p',baseline?'Baseline is pinned in this page only.':saved?'Pin this saved result and run a new scenario to compare, without rerunning the saved one.':'Pin this run, change your assumptions, then run again to compare.'));
  if(baseline?.saved)panel.append(node('p','Saved baseline: '+baseline.saved.name+'. Uses the stored result, which may come from an earlier model version.'));
  const pin=node('button',saved?'Pin saved result as baseline':baseline?'Replace baseline with this run':'Pin as baseline');
  pin.type='button';pin.disabled=pinned;
  pin.onclick=()=>{if(!canEdit())return;simulationBaseline=latest;draw(true);status(saved?'Saved simulation pinned without rerunning.':'Simulation baseline pinned.');};
  panel.append(pin);
  let remove;
  if(baseline){
   remove=node('button','Clear baseline');remove.type='button';
   remove.onclick=()=>{if(!canEdit())return;simulationBaseline=null;draw(true);status('Simulation baseline cleared.');};
   panel.append(remove);
   if(pinned)panel.append(node('p','Change your assumptions and run again to compare.'));
  }
  const benchmark=node('div',undefined,'simulation-win-rate');
  benchmark.append(node('h5','Break-even win rate before costs'));
  const describeWinRate=(label,{winRate,rewardRisk})=>{
   const threshold=100/(1+rewardRisk),gap=winRate-threshold;
   const rate=n=>n.toLocaleString(undefined,{maximumFractionDigits:2});
   const distance=Math.abs(gap);
   const relative=distance<1e-10?'at break-even':
    (distance<0.01?'less than 0.01':rate(distance))+' percentage points '+(gap>0?'above':'below');
   return label+': '+rate(winRate)+'% assumed vs '+rate(threshold)+'% break-even; '+relative+'.';
  };
  benchmark.append(node('p',describeWinRate(saved?'Saved result':'Latest run',latest.assumptions)));
  if(baseline&&!pinned&&!saved)benchmark.append(node('p',describeWinRate('Baseline',baseline.assumptions)));
  benchmark.append(node('p','This is where the average modeled gain per trade is zero. It excludes fees and slippage and is not the chance of a profitable account.'));
  panel.append(benchmark);
  if(baseline&&!pinned&&!saved){
   panel.append(node('p','Baseline: '+assumptions(baseline.assumptions)),node('p','Latest: '+assumptions(latest.assumptions)));
   if(baseline.assumptions.balance!==latest.assumptions.balance||baseline.assumptions.trades!==latest.assumptions.trades)
    panel.append(node('p','Starting equity or trade count differs. The change reflects different assumptions, not a like-for-like improvement.'));
   const wrap=resultTableWrap('Scrollable simulation comparison'),table=node('table'),thead=node('thead'),header=node('tr'),body=node('tbody');
   table.append(node('caption','Simulated outcomes: baseline versus latest'));
   for(const label of ['Metric','Baseline','Latest','Change']){const cell=node('th',label);cell.scope='col';header.append(cell);}
   thead.append(header);table.append(thead);
   for(const [key,label,percent,optional] of metrics){
    const before=baseline.metrics[key],after=latest.metrics[key],hasBefore=Number.isFinite(before),hasAfter=Number.isFinite(after);
    if(optional&&!hasBefore&&!hasAfter)continue;
    const delta=hasBefore&&hasAfter?after-before:null;
    const row=node('tr'),header=node('th',label);header.scope='row';
    const value=n=>Number.isFinite(n)?fmt(n)+(percent?'%':''):'—';
    const change=Number.isFinite(delta)?(delta>0?'+':'')+fmt(delta)+(percent?' pp':''):'—';
    row.append(header,node('td',value(before)),node('td',value(after)),node('td',change));
    body.append(row);
   }
   const first=baseline.unrecovered,last=latest.unrecovered;
   const sameHorizon=baseline.assumptions.trades===latest.assumptions.trades;
   if(first||last){
    const row=node('tr'),header=node('th','Reached 10% drawdown and had not recovered by the last modeled trade');
    header.scope='row';
    const value=data=>data?fmt(data.percent)+'% ('+fmt(data.count)+' of '+fmt(data.total)+')':'—';
    const delta=first&&last&&sameHorizon?last.percent-first.percent:null;
    row.append(header,node('td',value(first)),node('td',value(last)),node('td',delta===null?'—':(delta>0?'+':'')+fmt(delta)+' pp'));
    body.append(row);
   }
   // Compare each median to its own starting amount. Different trade horizons are not comparable.
   const medianReturn=run=>100*(run.metrics.endingEquityMedian/run.assumptions.balance-1);
   const initialReturn=medianReturn(baseline),latestReturn=medianReturn(latest);
   const signedReturn=(value,unit)=>{
    if(!Number.isFinite(value))return '—';
    const shown=Math.abs(value)<0.005?0:value;
    return (shown>0?'+':'')+shown.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+unit;
   };
   const returnValue=(value,trades)=>Number.isFinite(value)?signedReturn(value,'%')+' over '+trades+' trades':'—';
   const returnRow=node('tr'),returnHeading=node('th','Median return from starting equity');
   returnHeading.scope='row';
   returnRow.append(returnHeading,node('td',returnValue(initialReturn,baseline.assumptions.trades)),
    node('td',returnValue(latestReturn,latest.assumptions.trades)),
    node('td',sameHorizon?signedReturn(latestReturn-initialReturn,' pp'):'—'));
   body.append(returnRow);
   const tailReturn=(run,key)=>{
    const end=run.metrics[key],median=run.metrics.endingEquityMedian;
    if(!Number.isFinite(end)||(key==='endingEquityP10'?end>median:end<median))return null;
    return 100*(end/run.assumptions.balance-1);
   };
   let hasReturns=false;
   for(const [key,label] of [['endingEquityP10','Lower ending return (P10)'],['endingEquityP90','Upper ending return (P90)']]){
    const before=tailReturn(baseline,key),after=tailReturn(latest,key);
    if(before===null&&after===null)continue;
    hasReturns=true;
    const row=node('tr'),heading=node('th',label);heading.scope='row';
    row.append(heading,node('td',returnValue(before,baseline.assumptions.trades)),
     node('td',returnValue(after,latest.assumptions.trades)),
     node('td',sameHorizon&&before!==null&&after!==null?signedReturn(after-before,' pp'):'—'));
    body.append(row);
   }
   table.append(body);wrap.append(table);panel.append(wrap);
   if(hasReturns)panel.append(node('p','P10 and P90 returns compare the lower and upper simulated ending balances with each run’s own starting equity. Their changes require equal trade counts and a usable value on both sides.'));
   if(!sameHorizon)panel.append(node('p','Median return difference is shown only when both simulations use the same number of trades.'));
   if(first||last){
    panel.append(node('p','This share is out of all simulated paths. A path counts as recovered once it regains the peak before the first 10% crossing, even if it falls again later.'));
    if(!sameHorizon)panel.append(node('p','Compare the unrecovered share only when both simulations use the same number of trades per path.'));
   }
   if(metrics.some(([key,,,optional])=>optional&&(Number.isFinite(baseline.metrics[key])||Number.isFinite(latest.metrics[key]))))
    panel.append(node('p','P10 and P90 mark the lower and upper ends of the middle 80% of simulated ending balances. They are not worst- or best-case limits.'));
   panel.append(node('p','pp = percentage points. Simulated outcomes are not forecasts.'));
  }
  if(restoreFocus)(pin.disabled?remove:pin).focus({preventScroll:true});
 }
 draw();
}
function renderJournalDrawdown(area,result){
 if(selected!=='analytics'||!Object.hasOwn(result,'maxDrawdownPeriod')||!Number.isFinite(result.maxDrawdown))return;
 const section=node('section'),heading=node('h3','Maximum realized drawdown period');
 heading.id='journal-drawdown-period';section.setAttribute('aria-labelledby',heading.id);section.append(heading);
 const period=result.maxDrawdownPeriod;
 if(!period?.trough){
  section.append(node('p',result.trades?'No drawdown in the included trades.':'No valid realized trades to measure.'));
  area.append(section);return;
 }
 const list=node('ul');
 for(const [label,point] of [['Peak',period.peak],['Trough',period.trough],['First recovery',period.recovery]]){
  const row=node('li'),prefix=node('strong',label+': ');row.append(prefix);
  if(!point)row.append('Not recovered in the included trades');
  else if(point.ordinal===0)row.append('Starting P/L of zero, before the first included trade');
  else{
   row.append('Trade '+fmt(point.ordinal)+' · ');
   if(point.date){
    const time=node('time',point.date);time.dateTime=point.date;row.append(time);
   }else row.append('Recorded date unavailable');
  }
  list.append(row);
 }
 section.append(list,node('p','Recovery is the first included trade that brought cumulative realized P/L back to the prior peak. Trade numbers follow the analysis order; the recorded day is not an execution time.'));
 area.append(section);
}
const journalUnit=result=>{
 const unit=result?.journalCurrency?.unit;
 return typeof unit==='string'&&/^[A-Z]{3}$/.test(unit)?unit:null;
};
function renderJournalTradeWindows(area,result,unit,historical){
 if(selected!=='analytics'||!user||!entitled())return;
 const comparison=result.journalTradeWindows;
 // Old live servers and saved snapshots do not have the data to recreate these windows.
 if(!comparison&&!historical)return;
 const section=node('section'),heading=node('h3','Latest 20 trades vs. prior 20');
 heading.id='journal-trade-windows';section.setAttribute('aria-labelledby',heading.id);section.append(heading);
 const date=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const time=new Date(value+'T00:00:00Z');
  return Number.isFinite(time.valueOf())&&time.toISOString().slice(0,10)===value;
 };
 const valid=window=>window&&date(window.start)&&date(window.end)&&window.start<=window.end&&
  [window.wins,window.losses,window.breakEven].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=20)&&
  window.wins+window.losses+window.breakEven===20;
 const messages={
  insufficient:'This comparison needs 40 trades with valid realized P/L.',
  'dates-unverified':'This comparison needs recorded dates in chronological order for the last 40 eligible trades.',
  'boundary-unverified':'The split falls within one recorded date, so the two groups cannot be verified without guessing execution order.'
 };
 if(comparison?.status!=='ready'||comparison.size!==20||!valid(comparison.previous)||!valid(comparison.latest)||comparison.previous.end>=comparison.latest.start){
  section.append(node('p',!comparison&&historical?'This saved result predates the trade-window comparison.':
   Object.hasOwn(messages,comparison?.status)?messages[comparison.status]:'The two trade windows could not be verified.'));
  area.append(section);return;
 }
 const grid=node('div',undefined,'metric-grid');
 const displayNet=!!unit&&[comparison.latest.netPL,comparison.previous.netPL].every(Number.isFinite);
 const time=value=>{const el=node('time',value);el.dateTime=value;return el;};
 const windows=[['Latest 20 trades',comparison.latest],['Previous 20 trades',comparison.previous]];
 for(const [label,window] of windows){
  const card=node('div',undefined,'metric'),range=node('p'),counts=node('p');
  range.append(time(window.start),' to ',time(window.end));
  counts.textContent=`${window.wins} wins · ${window.losses} losses · ${window.breakEven} break-even`;
  card.append(node('h4',label),range,counts);
  if(displayNet){
   const line=node('p');line.append('Net realized P/L: ',node('strong',fmt(window.netPL)+' '+unit));card.append(line);
  }
  grid.append(card);
 }
 section.append(grid,node('p','Both groups use 20 trades with valid realized P/L. Dates are recorded days, not execution times.'+
  (displayNet?'':' Net P/L is unavailable for a two-window comparison without one verified currency and two usable totals.')));
 const uid=user.uid,epoch=authEpoch,revision=inputRevision;
 const download=node('button','Download trade-window summary (.csv)','secondary');
 download.type='button';
 download.onclick=()=>{
  if(!download.isConnected||!accountIsCurrent(uid,epoch)||revision!==inputRevision||
     selected!=='analytics'||!hasCurrentResult||!entitled())return;
  // Only fixed labels and validated dates, counts, numbers and currency are exported.
  const rows=[['Window','First recorded date','Last recorded date','Wins','Losses','Break-even','Net realized P/L','Currency']];
  for(const [label,w] of windows)rows.push([label,w.start,w.end,w.wins,w.losses,w.breakEven,displayNet?w.netPL:'',displayNet?unit:'']);
  let url;
  const link=node('a');
  try{
   url=URL.createObjectURL(new Blob([rows.map(row=>row.join(',')).join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}));
   link.href=url;link.download='fynx-journal-trade-windows.csv';link.hidden=true;
   document.body.append(link);link.click();
  }catch{status('Trade-window summary download could not start. Please try again.');}
  finally{link.remove();if(url)setTimeout(()=>URL.revokeObjectURL(url),5000);}
 };
 section.append(node('p','Downloads the two summary rows only, not individual trades.'),download);
 area.append(section);
}
const journalMoneyKeys=['netPL','expectancy','profitFactor','averageWin','averageLoss','payoffRatio','maxDrawdown','recentNetPL','netWithoutLargestWin','largestWinShareOfGrossWins'];
function redactUnverifiedJournalMoney(result){
 const safe={...result,curve:[],maxDrawdownPeriod:{}};
 for(const key of journalMoneyKeys)if(Object.hasOwn(safe,key))safe[key]=null;
 if(Array.isArray(safe.rows))safe.rows=safe.rows.map(row=>Object.hasOwn(row,'netPL')?{...row,netPL:null}:row);
 return safe;
}
function renderReviewChecklistDownload(area,result,historical){
 if(selected!=='review'||!user||!entitled())return;
 const keys=definitions.review.filter(([, , ,type])=>type==='checkbox');
 const {completed,missing}=result;
 if(!Array.isArray(completed)||!Array.isArray(missing)||completed.length+missing.length!==keys.length)return;
 const done=new Set(completed),todo=new Set(missing);
 // Older or incomplete results must not be presented as a verified five-item checklist.
 if(keys.some(([key])=>done.has(key)===todo.has(key)))return;
 const lines=[
  'FYNX Pro - Trading Process Review',
  historical?'Saved checklist result':'Current checklist result',
  `Checklist: ${done.size} of ${keys.length} complete`,
  '',
  ...keys.map(([key,label])=>(done.has(key)?'Complete: ':'Not checked: ')+label),
  '',
  'Personal notes and workspace name are not included.',
  'Self-assessment of your trading process, not a performance rating.',
  ''
 ];
 const uid=user.uid,epoch=authEpoch,revision=inputRevision;
 const button=node('button','Download checklist (.txt)','secondary');
 button.type='button';
 button.onclick=()=>{
  if(!button.isConnected||!accountIsCurrent(uid,epoch)||revision!==inputRevision||selected!=='review'||!hasCurrentResult||!entitled())return;
  let url;
  const link=node('a');
  try{
   url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'}));
   link.href=url;link.download='fynx-trading-process-checklist.txt';link.hidden=true;
   document.body.append(link);link.click();
  }catch{status('Checklist download could not start. Please try again.');}
  finally{link.remove();if(url)setTimeout(()=>URL.revokeObjectURL(url),5000);}
 };
 const help=node('p','Downloads the five checklist statuses. Your notes and workspace name stay out of the file.');
 area.append(help,button);
}
function renderScenarioDelta(area,rows,historical){
 if(selected!=='scenarios'||!user||!entitled()||!Array.isArray(rows))return;
 const metrics=[['units','Position units'],['lossAtStop','Modeled stop loss'],['profitAtTarget','Modeled target gain']];
 const byMultiplier=new Map();
 for(const row of rows){
  if(![0.5,1,1.5,2].includes(row?.riskMultiplier))continue;
  const multiplier=row.riskMultiplier;
  if(byMultiplier.has(multiplier)){byMultiplier.set(multiplier,null);continue;}
  byMultiplier.set(multiplier,metrics.every(([key])=>Number.isFinite(row[key])&&row[key]>=0)?row:null);
 }
 const reference=byMultiplier.get(1),choices=[0.5,1.5,2].filter(n=>byMultiplier.get(n));
 if(!reference||!choices.length)return;
 const uid=user.uid,epoch=authEpoch,revision=inputRevision;
 const panel=node('details',undefined,'scenario-delta');
 panel.append(node('summary','Compare with the 1× scenario'),node('p',(historical?'Saved scenario result. ':'')+'Differences are the selected scenario minus 1×. Stop and target amounts use your account currency. These are model estimates before fees and slippage, not advice.'));
 const field=node('label','Scenario to compare with 1×','saved-tool-filter'),select=node('select');
 const placeholder=node('option','Choose a scenario');placeholder.value='';select.append(placeholder);
 for(const n of [0.5,1.5,2]){const available=choices.includes(n),o=node('option',n+'× requested risk'+(available?'':' (comparison unavailable)'));o.value=String(n);o.disabled=!available;select.append(o);}
 field.append(select);panel.append(field);
 const comparison=node('div',undefined,'metric-grid');comparison.setAttribute('aria-live','polite');panel.append(comparison);
 select.onchange=()=>{
  comparison.replaceChildren();
  if(!accountIsCurrent(uid,epoch)||revision!==inputRevision||selected!=='scenarios'||!hasCurrentResult||!entitled()){panel.remove();return;}
  const row=byMultiplier.get(Number(select.value));
  if(!row||row===reference)return;
  for(const [key,label] of metrics){
   const delta=row[key]-reference[key],value=delta===0?'0 (no change)':(delta>0?'+':'')+fmt(delta,key);
   const metric=node('div',undefined,'metric');metric.append(node('small',label+' difference'),node('strong',value));comparison.append(metric);
  }
 };
 area.append(panel);
 renderScenarioCost(area,[0.5,1,1.5,2].map(n=>byMultiplier.get(n)).filter(Boolean),historical,{uid,epoch,revision});
}
function renderScenarioCost(area,rows,historical,{uid,epoch,revision}){
 const decimal=new Intl.NumberFormat().formatToParts(1.1).find(part=>part.type==='decimal')?.value||'.';
 const panel=node('details',undefined,'scenario-cost-preview');
 const help=node('p',(historical?'Based on this saved result. ':'')+
  `Enter one assumed round-trip cost per position unit, in your account currency (for example, 0${decimal}05). Do not use thousands separators. Include only costs that scale with units. This local estimate does not change position sizes or save the assumption.`);
 help.id='scenario-cost-help';
 panel.append(node('summary','Preview trading costs'),help);
 const label=node('label','Round-trip cost per position unit','saved-tool-filter'),input=node('input');
 const feedback=node('p');feedback.id='scenario-cost-status';feedback.setAttribute('aria-live','polite');
 input.type='text';input.inputMode='decimal';input.autocomplete='off';input.maxLength=17;
 input.setAttribute('aria-describedby',help.id+' '+feedback.id);label.append(input);
 const results=node('div');panel.append(label,feedback,results);
 input.oninput=()=>{
  results.replaceChildren();
  if(!accountIsCurrent(uid,epoch)||revision!==inputRevision||selected!=='scenarios'||!hasCurrentResult||!entitled()){panel.remove();return;}
  const raw=input.value.trim();
  feedback.textContent='';
  if(!raw){input.removeAttribute('aria-invalid');return;}
  // In comma-decimal locales a period may be a thousands separator, not a decimal.
  const normalized=decimal==='.'?raw:raw.includes('.')?'':raw.replace(decimal,'.');
  if(!/^(?:[0-9]{1,9}(?:\.[0-9]{0,6})?|\.[0-9]{1,6})$/.test(normalized)){
   input.setAttribute('aria-invalid','true');
   feedback.textContent=`Enter a nonnegative cost with up to six decimal places. Use ${decimal==='.'?'a decimal point':decimal===','?'a decimal comma':'“'+decimal+'” as the decimal separator'}, without thousands separators.`;return;
  }
  input.removeAttribute('aria-invalid');
  const rate=Number(normalized),tableLabel='Scenario estimates after assumed costs',wrap=resultTableWrap(tableLabel);
  const table=node('table'),thead=node('thead'),head=node('tr'),tbody=node('tbody');
  for(const title of ['Requested risk','Total cost','Stop loss incl. cost','Target P/L after cost']){
   const th=node('th',title);th.scope='col';head.append(th);
  }
  thead.append(head);table.append(node('caption',tableLabel),thead,tbody);
  for(const row of rows){
   const cost=row.units*rate,tr=node('tr'),th=node('th',row.riskMultiplier+'×');th.scope='row';tr.append(th);
   const values=cost===0?[0,row.lossAtStop,row.profitAtTarget]:[cost,row.lossAtStop+cost,row.profitAtTarget-cost];
   for(const value of values)tr.append(node('td',fmt(value,undefined,6)));
   tbody.append(tr);
  }
  wrap.append(table);results.append(wrap);
  if(rows.length<4)feedback.textContent='Only scenarios with complete values are shown.';
 };
 area.append(panel);
}
function renderRiskIncrement(area,result,historical){
 if(selected!=='risk'||!user||!entitled())return;
 const {units,lossAtStop,profitAtTarget}=result,scale=1e6,micros=Math.round(units*scale);
 if(![units,lossAtStop,profitAtTarget].every(value=>Number.isFinite(value)&&value>=0)||
    !Number.isSafeInteger(micros)||micros/scale!==units||(!units&&(lossAtStop||profitAtTarget)))return;
 const original=BigInt(micros),uid=user.uid,epoch=authEpoch,revision=inputRevision;
 const panel=node('details',undefined,'risk-increment-preview');
 panel.append(node('summary','Preview a position-unit increment'),node('p',
  (historical?'Based on this saved result. ':'')+'Enter your own increment in position units, not lots. This rounds the modeled size down to a multiple of that increment and scales the modeled loss and gain in your account currency. It does not check broker rules or include fees or slippage.'));
 const field=node('label','Position-unit increment'),input=node('input');
 input.type='text';input.inputMode='decimal';input.maxLength=19;input.autocomplete='off';input.placeholder='e.g. 0.25 or 100';
 field.append(input);panel.append(field);
 const message=node('p');message.setAttribute('role','status');message.setAttribute('aria-atomic','true');panel.append(message);
 const output=node('div',undefined,'metric-grid');panel.append(output);
 input.oninput=()=>{
  output.replaceChildren();input.removeAttribute('aria-invalid');message.textContent='';
  if(!accountIsCurrent(uid,epoch)||revision!==inputRevision||selected!=='risk'||!hasCurrentResult||!entitled()){panel.remove();return;}
  const raw=input.value.trim();if(!raw)return;
  const error='Enter a positive increment in position units, using a decimal point and up to six decimal places.';
  if(!/^(?:\d{1,12}(?:\.\d{0,6})?|\.\d{1,6})$/.test(raw)){input.setAttribute('aria-invalid','true');message.textContent=error;return;}
  const [whole,part='']=raw.split('.');
  const step=BigInt(whole||'0')*1000000n+BigInt(part.padEnd(6,'0'));
  if(step===0n){input.setAttribute('aria-invalid','true');message.textContent=error;return;}
  // Work in integer millionths: decimal steps like 0.1 never round up or lose a valid multiple.
  const multiple=original/step*step,rounded=Number(multiple)/scale;
  if(BigInt(Math.round(rounded*scale))!==multiple){message.textContent='This preview is unavailable at six-decimal precision.';return;}
  const fraction=original?Number(multiple)/micros:0;
  for(const [key,label,value] of [['units','Preview position units',rounded],['lossAtStop','Modeled loss at stop',lossAtStop*fraction],['profitAtTarget','Modeled gain at target',profitAtTarget*fraction]]){
   const metric=node('div',undefined,'metric');metric.append(node('small',label),node('strong',fmt(value,key)));output.append(metric);
  }
  message.textContent=multiple===0n?'No position fits this increment.':multiple===original?'The modeled size already fits this increment.':'Rounded down to '+fmt(rounded,'units')+' position units.';
 };
 area.append(panel);
}
function render(result,analysisInput=null,historical=false,savedSimulation=null){clearExportUrl();hasCurrentResult=true;const area=$('result');area.replaceChildren();if(result.csv!==undefined){if(result.dateRange){const {startDate,endDate}=result.dateRange;const range=startDate&&endDate?startDate+' through '+endDate:startDate?'On or after '+startDate:'On or before '+endDate;area.append(node('p','Recorded dates: '+range+'.'));}
 if(result.rows===0){area.append(node('p',result.dateRange?'No Journal entries match these recorded dates.':'No Journal entries are available to export. Add or sync a trade, then run the export again.'));return;}
 const a=node('a',`Download ${result.rows} journal entries (.csv)`,'primary');const url=URL.createObjectURL(new Blob([result.csv],{type:'text/csv;charset=utf-8'}));exportUrl=url;a.href=url;a.download='fynx-journal.csv';a.addEventListener('click',()=>setTimeout(()=>{expireExport(url);},60000),{once:true});area.append(a);return;}
 const unit=selected==='analytics'?journalUnit(result):null;
 let shownNotice=result.notice;
 if(selected==='analytics'&&!unit){
  if(historical&&!Object.hasOwn(result,'journalCurrency')){
   area.append(node('p','Historical result. Its currency was not verified and the saved amounts are shown as originally recorded.'));
   if(typeof shownNotice==='string')shownNotice=shownNotice.replace(', in account currency','');
  }
  else if(result.trades!==0||!result.journalCurrency){
   if(!result.journalCurrency||!shownNotice)shownNotice='The currency for this run could not be verified. Monetary totals, session P/L and drawdown are withheld. Your Journal entries are unchanged.';
   result=redactUnverifiedJournalMoney(result);
   if(shownNotice)area.append(node('p',shownNotice));
   shownNotice=null;
  }
 }
 // With no valid realized trades, rates and per-trade averages have no denominator.
 const noJournalSample=selected==='analytics'&&result.trades===0;
 const metrics=node('div',undefined,'metric-grid');for(const [key,value] of Object.entries(result)){if(['notice','notes','curve','journalTradeWindows'].includes(key)||(value!==null&&typeof value==='object'))continue;const card=node('div',undefined,'metric');card.append(node('small',title(key)),node('strong',fmt(noJournalSample&&['winRate','expectancy'].includes(key)?null:value,key)));metrics.append(card);}if(metrics.children.length)area.append(metrics);
 renderJournalDrawdown(area,result);
 renderJournalTradeWindows(area,result,unit,historical);
 if(selected==='simulation'&&(analysisInput||savedSimulation))renderSimulationComparison(area,result,analysisInput,savedSimulation);
 const values=chartValues(selected,result.curve);
 if(values.length){const min=Math.min(...values),max=Math.max(...values),span=max-min||1;const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 600 170');svg.setAttribute('role','img');svg.setAttribute('aria-label',selected==='simulation'?'One illustrative simulated equity path':'Cumulative realized Journal profit and loss, starting at zero');const line=document.createElementNS(svg.namespaceURI,'polyline');line.setAttribute('points',values.map((v,i)=>`${10+i/Math.max(1,values.length-1)*580},${150-(v-min)/span*130}`).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');svg.append(line);area.append(svg);area.append(node('p',`${selected==='simulation'?'One illustrative path':'Cumulative P/L from zero'} · range ${fmt(min)} to ${fmt(max)} · ${selected==='simulation'?'account currency':(unit||'historical currency unverified')}`));}
 renderPathInspector(area,result.curve,unit);
 for(const key of ['rows','scenarios'])if(result[key]?.length){
  const label=key==='scenarios'?'Scenario comparison results':selected==='portfolio'?'Portfolio stress test results':'Journal analysis results';
  const wrap=resultTableWrap(label),table=node('table');
  const caption=node('caption',label);
  const thead=node('thead'),head=node('tr');
  const cols=Object.keys(result[key][0]).filter(k=>k!=='notice');
  cols.forEach(k=>{const th=node('th',title(k));th.scope='col';head.append(th);});
  thead.append(head);table.append(caption,thead);
  const tbody=node('tbody');
  result[key].forEach(row=>{const tr=node('tr');cols.forEach(k=>tr.append(node('td',fmt(row[k],k))));tbody.append(tr);});
  table.append(tbody);wrap.append(table);area.append(wrap);
 }
 renderPortfolioDrivers(area,result,analysisInput,historical);
 renderPortfolioLossTarget(area,result,historical);
 renderRiskIncrement(area,result,historical);
 renderScenarioDelta(area,result.scenarios,historical);
 if(result.symbols){const list=node('ul');result.symbols.forEach(symbol=>{const li=node('li'),a=node('a',symbol+' — research news ↗︎');a.href='/tools/symbol-news?q='+encodeURIComponent(symbol);li.append(a);list.append(li);});area.append(list);}
 for(const key of ['completed','missing'])if(result[key])area.append(node('p',`${title(key)}: ${result[key].join(', ')||'None'}`));if(result.notes)area.append(node('p',result.notes));if(shownNotice)area.append(node('p',shownNotice));renderReviewChecklistDownload(area,result,historical);}
let savedDateFormatter;
function journalSnapshotDate(createdAt){
 const date=new Date(Number.isFinite(createdAt)?createdAt:NaN);
 if(!Number.isFinite(date.valueOf()))return node('span','Save date unavailable');
 savedDateFormatter??=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
 const time=node('time',savedDateFormatter.format(date)+' UTC');
 time.dateTime=date.toISOString();
 return time;
}
function renderJournalSnapshot(saved,createdAt){
 const area=$('result'),panel=node('section'),heading=node('h3','Saved Journal snapshot'),provenance=node('p','Saved: ');
 heading.id='journal-snapshot-title';panel.setAttribute('aria-labelledby',heading.id);
 provenance.append(journalSnapshotDate(createdAt),document.createTextNode('. These figures do not update as your Journal changes.'));
 const compare=node('button','Compare with current Journal','secondary');compare.type='button';
 const output=node('div');
 panel.append(heading,provenance,compare,output);area.prepend(panel);
 compare.onclick=()=>perform(async()=>{
  if(!panel.isConnected||selected!=='analytics'||!entitled())return;
  output.replaceChildren();
  const {data}=await call({action:'run',product:'analytics',input:{}});
  if(!panel.isConnected||selected!=='analytics'||!entitled())return;
  const current=data.result,savedUnit=journalUnit(saved),currentUnit=journalUnit(current);
  const sharedUnit=savedUnit&&savedUnit===currentUnit?savedUnit:null;
  const wrap=resultTableWrap('Saved vs. current recorded Journal results'),table=node('table'),thead=node('thead'),head=node('tr'),tbody=node('tbody');
  table.append(node('caption','Saved vs. current recorded Journal results'),thead,tbody);thead.append(head);
  for(const label of ['Metric','Saved','Current','Change']){const th=node('th',label);th.scope='col';head.append(th);}
  for(const [key,label,unit,deltaUnit] of [['trades','Trades with valid realized P/L','',''],['netPL','Net P/L','',''],['winRate','Win rate','%',' pp'],['expectancy','Avg. realized P/L per trade','',''],
    ['profitFactor','Profit factor','×','×'],['payoffRatio','Payoff ratio','×','×'],['maxDrawdown','Maximum realized drawdown','','']]){
   const average=key==='expectancy',ratio=key==='profitFactor'||key==='payoffRatio',drawdown=key==='maxDrawdown';
   const read=r=>{
    if(!Number.isFinite(r?.[key]))return null;
    if((average||ratio||drawdown)&&(!Number.isSafeInteger(r.trades)||r.trades<=0))return null;
    if(drawdown&&r[key]<0)return null;
    if(ratio&&(r[key]<0||r.losingTrades===0||(key==='payoffRatio'&&(r[key]===0||r.winningTrades===0))))return null;
    if(key==='winRate'&&!(r.trades>0))return null;
    return r[key];
   };
   const monetary=key==='netPL'||average||drawdown;
   // Preserve the legacy Net P/L display, but require a verified currency for the new average.
   const before=!savedUnit&&(ratio||monetary&&(average||drawdown||Object.hasOwn(saved,'journalCurrency')))?null:read(saved);
   const after=!currentUnit&&(monetary||ratio)?null:read(current);
   if(drawdown&&before===null&&after===null)continue;
   const hasDelta=before!==null&&after!==null&&(!(monetary||ratio)||!!sharedUnit);
   const digits=key==='winRate'?2:3;
   // The comparison applies its own percent and percentage-point units below.
   const format=v=>fmt(v,undefined,digits);
   const change=hasDelta?after-before:null;
   const diff=Number.isFinite(change)?change:null;
   const tr=node('tr'),th=node('th',label);th.scope='row';
   const savedSuffix=monetary?(savedUnit?' '+savedUnit:' (historical currency unverified)'):unit;
   const currentSuffix=monetary&&currentUnit?' '+currentUnit:unit;
   tr.append(th,node('td',before===null?'—':format(before)+savedSuffix),node('td',after===null?'—':format(after)+currentSuffix),node('td',diff===null?'—':(diff>0?'+':'')+format(diff)+(monetary?' '+sharedUnit:deltaUnit)));
   tbody.append(tr);
  }
  wrap.append(table);
  output.append(wrap,node('p','P/L changes are shown only when both results have the same recorded currency. The average is for recorded trades with valid realized P/L, not a forecast, and needs a verified currency. Profit factor divides total winnings by total losses. Payoff ratio divides the average win by the size of the average loss. Dashes mark unavailable ratios or changes; ratio changes require the same recorded currency. pp = percentage points. This comparison does not assume equal time periods. The saved snapshot is unchanged.'));
  if([...tbody.rows].some(row=>row.cells[0].textContent==='Maximum realized drawdown'))
   output.append(node('p','Maximum realized drawdown is the largest peak-to-trough drop in cumulative realized P/L. It is shown as a positive amount, not an account-equity percentage. A negative change means a smaller recorded drawdown.'));
  if(current.journalCurrency&&current.notice)output.append(node('p','Current Journal: '+current.notice));
  status('Journal comparison ready. The saved snapshot was not changed.');
 },compare);
}
// Only the operation that owns the lock may restore its button states.
function releaseOperation(operation){
 if(!operation||busy!==operation)return;
 busy=null;
 for(const [button,wasDisabled] of operation.buttonStates)if(button.isConnected)button.disabled=wasDisabled;
 const keep=operation.focusableSave;
 if(keep?.isConnected)keep.removeAttribute('aria-disabled');
}
async function perform(fn,focusableSave){
 if(busy)return;
 const operation={epoch:authEpoch,focusableSave,buttonStates:new Map([...document.querySelectorAll('button')].map(b=>[b,b.disabled]))};
 busy=operation;
 // Native disabling can drop keyboard focus. The busy guard still blocks duplicates.
 for(const button of operation.buttonStates.keys())if(button!==focusableSave)button.disabled=true;
 focusableSave?.setAttribute('aria-disabled','true');
 status('Working…');
 try{await fn();}
 catch(e){if(operation.epoch===authEpoch)status(e.message||'Unable to complete the request. Please retry.');}
 finally{releaseOperation(operation);}
}
// Membership replies are validated here, at the boundary, so every later check can trust the shape:
// plans is a plain object, each plan's products is an array of product-key strings (anything else counts as none),
// and a paid tier whose plan is missing fails closed as "unavailable" (not "Free account", so a paying customer
// isn't asked to buy again) while keeping the billing-management recovery route.
function normalizeMembership(raw,knownBillingAccount=false){
 const validReply=raw&&typeof raw==='object'&&!Array.isArray(raw);
 const r=validReply?raw:{},plans=Object.create(null);
 const validPlans=r.plans&&typeof r.plans==='object'&&!Array.isArray(r.plans);
 if(validPlans)for(const [key,plan] of Object.entries(r.plans)){
  if(plan&&typeof plan==='object'&&!Array.isArray(plan))plans[key]={...plan,products:Array.isArray(plan.products)?plan.products.filter(x=>typeof x==='string'&&x):[]};
 }
 const out={...r,plans};
 const validTier=Object.hasOwn(r,'tier')&&(r.tier===null||['starter','plus','pro'].includes(r.tier));
 const activePlan=validTier&&r.tier!==null&&validPlans&&Object.hasOwn(plans,r.tier)?r.plans[r.tier]:null;
 const validActivePlan=activePlan&&Array.isArray(activePlan.products)&&activePlan.products.length>0&&activePlan.products.every(x=>typeof x==='string'&&x);
 // The status API always supplies a tier (null for verified Free) and plan definitions.
 // An ambiguous or contradictory reply must not look like a verified Free or paid account.
 if(!validReply||!validPlans||!validTier||r.billingUnavailable===true||(r.tier!==null&&!validActivePlan)){
  out.tier=null;out.billingUnavailable=true;
  if(typeof r.hasBillingAccount!=='boolean'&&knownBillingAccount)out.hasBillingAccount=true;
 }
 return out;
}
async function refresh(revision){
 if(revision!==membershipRevision)return false;
 if(!user){state={tier:null,plans:{}};updateAccess();return true;}
 const epoch=authEpoch;
 let next,requestFailed=false;
 try{next=(await call({action:'status'})).data;}
 catch(e){
  if(epoch!==authEpoch)throw e;
  if(revision!==membershipRevision)return false;
  // A failed verification must not leave the previous membership displayed as active.
  // Retain only the known billing recovery route and plan definitions, never paid access.
  requestFailed=true;
  next={tier:null,plans:state.plans,hasBillingAccount:state.hasBillingAccount===true,billingUnavailable:true};
 }
 if(revision!==membershipRevision)return false;
 next=normalizeMembership(next,state.hasBillingAccount===true);
 if(!next.plans?.[next.tier]?.products?.includes('simulation'))simulationBaseline=null;
 if(!next.plans?.[next.tier]?.products?.includes('review'))$('savedItems').querySelector('[data-saved-review-summary]')?.remove();
 if(!next.plans?.[next.tier]?.products?.includes('watchlist'))$('savedItems').querySelector('[data-saved-watchlist-compare]')?.remove();
 const stillEntitled=next.plans?.[next.tier]?.products?.includes(selected);
 if(!stillEntitled&&(hasCurrentResult||$('result').querySelector('.simulation-baseline-pending'))){
  clearExportUrl();hasCurrentResult=false;
  // A transport failure does not change submitted inputs or an uncertain save's retry key.
  if(!requestFailed)inputRevision++;
  $('result').replaceChildren(node('p',next.billingUnavailable?'Membership verification is temporarily unavailable. Refresh membership and run this tool again.':'Membership access changed. Refresh your membership or choose an eligible plan to run this tool.'));
 }
 state=next;updateAccess();return true;
}
let savedSymbolIndex=()=>null;
function savedWatchlistSymbols(item){
 const symbols=item.result?.symbols;
 if(item.product!=='watchlist'||item.locked===true||typeof item.id!=='string'||!item.id||
    !Array.isArray(symbols)||!symbols.length||symbols.length>30||
    symbols.some(value=>typeof value!=='string'||!value.trim()))return null;
 return new Set(symbols.map(value=>value.trim().toUpperCase()));
}
let savedDateTimer;
function cancelSavedDateTimer(){window.clearTimeout(savedDateTimer);savedDateTimer=undefined;}
function filterSaved(event){
 cancelSavedDateTimer();
 const passive=event==='passive';
 const raw=$('savedSearch').value.trim(),query=raw.toLocaleLowerCase(),tool=$('savedToolFilter').value;
 const bySymbol=/^symbol:/i.test(raw),ticker=bySymbol?raw.slice(7).trim().toUpperCase():'';
 const symbols=bySymbol?savedSymbolIndex():null;
 const age=$('savedAgeFilter').value,now=Date.now(),days=age==='7'?7:age==='30'?30:0;
 const since=days?now-days*86400000:null;
 const list=$('savedItems'),entries=list.querySelectorAll('article');let matches=0,next=Infinity;
 for(const entry of entries){
  const matchesQuery=bySymbol?!!ticker&&symbols?.get(entry)?.has(ticker)===true:entry.dataset.search.includes(query);
  const savedAt=entry.dataset.savedAt===undefined?null:Number(entry.dataset.savedAt);
  const matchesDate=age==='undated'?savedAt===null:since===null||savedAt!==null&&savedAt>=since&&savedAt<=now;
  const matchesOther=matchesQuery&&(tool===''||entry.dataset.product===tool);
  const keepFocused=passive&&!entry.hidden&&entry.contains(document.activeElement);
  if(!keepFocused)entry.hidden=!matchesOther||!matchesDate;
  if(!entry.hidden)matches++;
  if(days&&savedAt!==null&&matchesOther){
   if(savedAt>now)next=Math.min(next,savedAt);
   else if(savedAt>=since)next=Math.min(next,savedAt+days*86400000+1);
  }
 }
 const count=$('savedSearchCount'),message=bySymbol&&!symbols?'Saved watchlists are unavailable for this account.':
  bySymbol&&!ticker?'Enter a complete symbol after symbol:.':
  query||tool||age?`${matches} of ${entries.length} saved workspaces match.`:`${entries.length} saved workspaces shown.`;
 if(count.textContent!==message)count.textContent=message;
 if(Number.isFinite(next))savedDateTimer=window.setTimeout(()=>filterSaved('passive'),Math.min(next-now,2147483647));
}
function sortSavedWorkspaces(rows){
 const order=$('savedSort').value;
 const savedAt=row=>Number.isFinite(row.createdAt)&&Number.isFinite(new Date(row.createdAt).valueOf())?row.createdAt:Infinity;
 const ordered=rows.slice();
 if(order==='oldest')ordered.sort((a,b)=>savedAt(a)-savedAt(b)||a.index-b.index);
 if(order==='name')ordered.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'})||a.index-b.index);
 for(const row of ordered)$('savedItems').append(row.element);
}
function clearSavedView(message){
 cancelSavedDateTimer();
 savedSymbolIndex=()=>null;
 $('savedSort').onchange=null;
 $('savedSearchControls').hidden=true;$('savedSearchCount').textContent='';$('savedItems').replaceChildren(node('p',message));
}
function savedActionContexts(items){
 const labels=items.map(item=>(item.name||'Untitled workspace')+' ('+(catalog[item.product]?.[0]||item.product||'Unknown tool')+')');
 const key=label=>label.replace(/\s+/g,' ').trim().toLocaleLowerCase();
 const total=new Map(),seen=new Map();
 for(const label of labels){const group=key(label);total.set(group,(total.get(group)||0)+1);}
 // Number indistinguishable names in original list order, not current filter order.
 return labels.map(label=>{
  const group=key(label),count=total.get(group);
  if(count===1)return label;
  const index=(seen.get(group)||0)+1;seen.set(group,index);
  return label+' ('+index+' of '+count+')';
 });
}
function combinedWatchlistCopy(first,second,allowed,initialScope){
 const symbols=[...new Set([...first,...second])].sort();
 const area=node('div',undefined,'wide');
 if(symbols.some(value=>/[,\r\n]/.test(value))){
  area.append(node('p','Combined copy is unavailable because a legacy symbol includes a separator.'));
  return area;
 }
 const count=node('p',symbols.length+' unique symbols across both lists.'+
  (symbols.length>30?' The FYNX Watchlist Builder accepts up to 30 entries per list.':''));
 const firstSet=new Set(first),secondSet=new Set(second);
 const groups=[
  ['Combined symbols',symbols],
  ['Shared symbols',first.filter(symbol=>secondSet.has(symbol))],
  ['Symbols only in first watchlist',first.filter(symbol=>!secondSet.has(symbol))],
  ['Symbols only in second watchlist',second.filter(symbol=>!firstSet.has(symbol))]
 ];
 const groupLabel=node('label','Symbols to copy','saved-tool-filter'),group=node('select');
 group.setAttribute('data-watchlist-copy-control','scope');
 groups.forEach(([name,values],i)=>{
  const option=node('option',name+' ('+values.length+')');option.value=String(i);
  option.disabled=!values.length;group.append(option);
 });
 groupLabel.append(group);
 const copy=node('button','Copy combined symbols');copy.type='button';
 copy.setAttribute('data-watchlist-copy-control','copy');
 const notice=node('p');notice.setAttribute('role','status');notice.setAttribute('aria-atomic','true');
 const label=node('label'),labelText=node('span','Combined symbols to copy'),field=node('textarea');
 field.readOnly=true;field.rows=2;label.append(labelText,field);
 field.setAttribute('data-watchlist-copy-control','manual');
 const current=()=>area.isConnected&&allowed();
 let revision=0;
 // Workbench label styling can override the browser's default [hidden] display.
 const reset=()=>{label.hidden=true;label.style.display='none';field.value='';notice.textContent='';};
 group.onchange=()=>{
  revision++;reset();
  const [name,values]=groups[group.selectedIndex]||groups[0];
  copy.textContent='Copy '+name.toLowerCase();
  labelText.textContent=name+' to copy';
  copy.disabled=!values.length;
  if(copy.disabled)notice.textContent='No symbols in this group. Choose a different group to copy.';
 };
 copy.onclick=async()=>{
  if(!current())return;
  const values=groups[group.selectedIndex]?.[1];
  if(!values?.length)return;
  const requested=++revision;
  const stillCurrent=()=>current()&&revision===requested;
  reset();
  const text=values.join(', ');
  try{
   await window.navigator.clipboard.writeText(text);
   if(stillCurrent())notice.textContent='Copied '+values.length+' symbols.';
  }catch{
   if(!stillCurrent())return;
   field.value=text;label.hidden=false;label.style.removeProperty('display');
   notice.textContent='Copy unavailable. Select the symbols below to copy them manually.';
  }
 };
 group.value=/^[0-3]$/.test(initialScope)?initialScope:'0';
 group.onchange();
 area.append(count,groupLabel,copy,notice,label);
 return area;
}
function watchlistComparisonControls(panel){
 return [panel?.querySelector('summary'),...(panel?.querySelectorAll('[data-compare-watchlist-select]')||[])];
}
function compareSavedWatchlists(items,labels,{isCurrent,accountCurrent,open,selections,copyScope}){
 const allowed=()=>accountCurrent()&&state.plans?.[state.tier]?.products?.includes('watchlist');
 if(!allowed()||!isCurrent())return null;
 const records=new Map();
 for(const [index,item] of items.entries()){
  if(item.product!=='watchlist'||item.locked===true||typeof item.id!=='string'||!item.id||records.has(item.id))continue;
  const symbols=item.result?.symbols;
  if(!Array.isArray(symbols)||!symbols.length||symbols.length>30||symbols.some(value=>typeof value!=='string'||!value.trim()))continue;
  records.set(item.id,{label:labels[index],symbols:[...new Set(symbols.map(value=>value.trim().toUpperCase()))].sort()});
 }
 if(records.size<2)return null;
 const panel=node('details',null,'saved-watchlist-compare');
 panel.setAttribute('data-saved-watchlist-compare','');
 panel.open=open;
 panel.append(node('summary','Compare saved watchlists'),node('p','See which symbols are shared or unique. This uses the saved lists already loaded here, not live prices.'));
 const controls=['First saved watchlist','Second saved watchlist'].map((label,i)=>{
  const field=node('label',label,'saved-tool-filter'),select=node('select');
  select.setAttribute('data-compare-watchlist-select','');
  const placeholder=node('option','Choose a watchlist');placeholder.value='';select.append(placeholder);
  for(const [id,record] of records){const option=node('option',record.label);option.value=id;select.append(option);}
  if(records.has(selections[i]))select.value=selections[i];
  field.append(select);panel.append(field);return select;
 });
 const status=node('p','Choose two different watchlists.');
 status.setAttribute('role','status');status.setAttribute('aria-atomic','true');
 const results=node('div',null,'saved-watchlist-results');
 panel.append(status,results);
 const update=(scope)=>{
  results.replaceChildren();
  if(!allowed()){panel.remove();return;}
  if(!isCurrent()){status.textContent='Refreshing saved watchlists. Available choices will be kept.';return;}
  const [a,b]=controls.map(control=>records.get(control.value));
  if(!a||!b||a===b){status.textContent='Choose two different watchlists.';return;}
  const first=new Set(a.symbols),second=new Set(b.symbols);
  const groups=[
   ['Shared',a.symbols.filter(symbol=>second.has(symbol))],
   ['Only in first',a.symbols.filter(symbol=>!second.has(symbol))],
   ['Only in second',b.symbols.filter(symbol=>!first.has(symbol))]
  ];
  for(const [label,symbols] of groups){
   const group=node('section');
   group.append(node('h4',label+' ('+symbols.length+')'));
   if(!symbols.length)group.append(node('p','None'));
   else{const list=node('ul');list.append(...symbols.map(symbol=>node('li',symbol)));group.append(list);}
   results.append(group);
  }
  results.append(combinedWatchlistCopy(a.symbols,b.symbols,()=>allowed()&&isCurrent(),scope));
  status.textContent=groups.map(([label,symbols])=>label+': '+symbols.length).join('. ')+'.';
 };
 for(const control of controls)control.addEventListener('change',()=>update());
 update(copyScope);
 return panel;
}
function appendSavedReviewComparison(panel,sample,keys){
 const windows=sample.slice(0,6);
 // A tie inside one window is harmless. A tie across a boundary would
 // arbitrarily assign a checklist to a different window or leave it out.
 if(windows.length!==6||windows[2].date===windows[3].date||
  (sample[6]&&windows[5].date===sample[6].date))return;
 const recent=windows.slice(0,3),previous=windows.slice(3,6);
 const group=node('section');
 group.setAttribute('data-saved-review-comparison','');
 group.append(node('h3','Compare two groups of 3 saves'));
 for(const [label,records] of [['Previous 3 saves',previous],['Latest 3 saves',recent]]){
  const dateRange=node('p',label+': ');
  dateRange.append(journalSnapshotDate(records[2].date),document.createTextNode(' to '),journalSnapshotDate(records[0].date));
  group.append(dateRange);
 }
 const list=node('ul');
 for(const [key,label] of keys){
  const before=previous.filter(record=>record.unchecked.has(key)).length;
  const after=recent.filter(record=>record.unchecked.has(key)).length;
  list.append(node('li',label+': '+before+' of 3 unchecked before; '+after+' of 3 unchecked in the latest group.'));
 }
 group.append(list);panel.append(group);
}
function savedReviewSummary(items){
 const keys=definitions.review.filter(([, , ,type])=>type==='checkbox');
 const eligible=items.filter(item=>item?.product==='review'&&item.locked!==true&&
  typeof item.id==='string'&&item.id.trim()&&Number.isFinite(item.createdAt)&&
  Number.isFinite(new Date(item.createdAt).valueOf())).sort((a,b)=>b.createdAt-a.createdAt);
 const seen=new Set(),duplicates=new Set(),valid=[];
 for(const item of eligible){
  const {completed,missing}=item.result||{};
  if(!Array.isArray(completed)||!Array.isArray(missing)||completed.length+missing.length!==keys.length)continue;
  const done=new Set(completed),unchecked=new Set(missing);
  if(keys.some(([key])=>done.has(key)===unchecked.has(key)))continue;
  if(seen.has(item.id)){duplicates.add(item.id);continue;}
  seen.add(item.id);valid.push({id:item.id,date:item.createdAt,unchecked});
 }
 const sample=valid.slice(0,5);
 if(sample.length<2)return null;
 const counts=keys.map(([key,label])=>({label,count:sample.filter(record=>record.unchecked.has(key)).length}));
 const max=Math.max(...counts.map(({count})=>count));
 const panel=node('details',null,'saved-watchlist-compare');
 panel.setAttribute('data-saved-review-summary','');
 const list=node('ul');
 for(const {label,count} of counts)list.append(node('li',label+': unchecked in '+count+' of '+sample.length));
 panel.append(node('summary','Review checklist patterns'),
  node('p','Based on your newest '+sample.length+' complete saved checklists with a date.'),
  node('p',max?'Most often unchecked: '+counts.filter(x=>x.count===max).map(x=>x.label).join('; ')+'.':'No steps were unchecked in this sample.'),
  list);
 const now=Date.now();
 appendSavedReviewComparison(panel,valid.filter(record=>record.date>0&&record.date<=now&&!duplicates.has(record.id)),keys);
 panel.append(node('p','This is a self-assessment of your trading process, not a performance rating.'));
 return panel;
}
async function loadSaved(revision=membershipRevision){
 if(revision!==membershipRevision)return false;
 const listRevision=++savedListRevision;
 const current=()=>revision===membershipRevision&&listRevision===savedListRevision;
 if(!user||!state.tier){clearSavedView(state.billingUnavailable?'Saved workspaces are temporarily unavailable. Refresh membership to try again.':'Sign in and activate a membership to save your work.');return true;}
 const uid=user.uid,epoch=authEpoch;
 let d;
 try{d=(await call({action:'list'})).data;}
 catch(e){
  if(epoch!==authEpoch)throw e;
  if(!current())return false;
  // Do not leave older saved results or quota information visible after a failed refresh.
  // This includes a tier change followed by a failed list request.
  const message='Saved workspaces could not be refreshed. Use Refresh membership and saved workspaces to try again.';
  clearSavedView(message);
  throw Error(message);
 }
 if(epoch!==authEpoch)throw Error('Account changed. Please retry.');
 if(!current())return false;
 // Capture only the live, same-account disclosure state immediately before replacement.
 const previousReview=$('savedItems').querySelector('[data-saved-review-summary]');
 const wasReviewOpen=previousReview?.open===true;
 const reviewHadFocus=!!previousReview&&document.activeElement===previousReview.querySelector('summary');
 const previousComparison=$('savedItems').querySelector('[data-saved-watchlist-compare]');
 const previousControls=watchlistComparisonControls(previousComparison);
 const active=document.activeElement;
 const comparisonFocus=previousControls.indexOf(active);
 const copyFocus=previousComparison?.contains(active)?active.getAttribute('data-watchlist-copy-control'):null;
 const copyScope=previousComparison?.querySelector('[data-watchlist-copy-control=scope]')?.value;
 $('savedSearchControls').hidden=false;$('savedItems').replaceChildren(node('p',`${d.items.length} / ${d.limit} saved`));const actionContexts=savedActionContexts(d.items);
 const comparison=compareSavedWatchlists(d.items,actionContexts,{
  isCurrent:current,accountCurrent:()=>accountIsCurrent(uid,epoch),open:previousComparison?.open===true,
  selections:previousControls.slice(1).map(control=>control.value),copyScope
 });
 if(comparison){
  $('savedItems').append(comparison);
  if(comparisonFocus===0||(comparison.open&&comparisonFocus>0))
   watchlistComparisonControls(comparison)[comparisonFocus]?.focus({preventScroll:true});
  else if(comparison.open&&copyFocus){
   const scope=comparison.querySelector('[data-watchlist-copy-control=scope]');
   const copy=comparison.querySelector('[data-watchlist-copy-control=copy]');
   // Never restore the manual clipboard text after a refresh; let the user choose again.
   const target=copyFocus==='copy'&&copy&&!copy.disabled?copy:scope||watchlistComparisonControls(comparison)[2];
   target?.focus({preventScroll:true});
  }
 }else if(copyFocus){
  const heading=$('savedItems').closest('.saved').querySelector('h2');
  heading.tabIndex=-1;heading.focus({preventScroll:true});
 }
 if(accountIsCurrent(uid,epoch)&&state.plans?.[state.tier]?.products?.includes('review')){
  const summary=savedReviewSummary(d.items);
  if(summary){
   summary.open=wasReviewOpen;
   $('savedItems').append(summary);
   if(reviewHadFocus)summary.querySelector('summary').focus({preventScroll:true});
  }
 }
 const rows=[],symbolsByRow=new WeakMap();
 for(const [index,item] of d.items.entries()){const el=node('article');el.dataset.product=String(item.product||'');el.dataset.search=(String(item.name||'')+' '+(catalog[item.product]?.[0]||item.product||'')).toLocaleLowerCase();el.append(node('strong',item.name),node('p',catalog[item.product]?.[0]||item.product));
 const savedDate=node('p',undefined,'saved-workspace-date'),dateLabel=journalSnapshotDate(item.createdAt);
 if(dateLabel.tagName==='TIME')el.dataset.savedAt=String(item.createdAt);
 savedDate.append(dateLabel);el.append(savedDate);
 const open=node('button','Open'),remove=node('button','Delete');const supported=Object.hasOwn(catalog,item.product)&&Object.hasOwn(definitions,item.product);const allowed=supported&&item.locked!==true&&state.plans?.[state.tier]?.products?.includes(item.product);if(!allowed){open.disabled=true;if(!supported){open.title='This saved tool is no longer available';el.append(node('p','This saved tool is no longer available. Its record remains saved and can still be deleted.'));}else{open.title='Requires '+catalog[item.product][1]+' membership';el.append(node('p',catalog[item.product][1]+' membership required to open this saved analysis. Your record remains saved and can still be deleted.'));}}open.onclick=()=>{if(!accountIsCurrent(uid,epoch)){status('Account changed. Please retry.');return;}if(!supported){status('This saved tool is no longer available. Your saved record was not changed.');return;}if(item.locked===true||!state.plans?.[state.tier]?.products?.includes(item.product)){status('Upgrade to '+catalog[item.product][1]+' to open this saved analysis. Your record remains saved.');return;}const i={...item.input};if(Array.isArray(i.symbols))i.symbols=i.symbols.join(', ');if(Array.isArray(i.positions))i.positions=i.positions.map(p=>p.symbol+', '+p.value).join('\n');selectTool(item.product,i);$('workspaceName').value=item.name;const savedSimulation=item.product==='simulation'?{id:item.id,name:item.name}:null;render(item.result,savedSimulation||item.product==='portfolio'?item.input:null,true,savedSimulation);if(item.product==='analytics')renderJournalSnapshot(item.result,item.createdAt);const heading=$('toolTitle');heading.tabIndex=-1;heading.focus({preventScroll:true});$('workbench').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};const confirmDelete=node('button','Confirm delete'),cancelDelete=node('button','Cancel');confirmDelete.type='button';cancelDelete.type='button';confirmDelete.hidden=true;cancelDelete.hidden=true;
 // Include the saved record context in each action's accessible name; the short visible labels stay unchanged.
 const actionContext=actionContexts[index];
 for(const [button,label] of [[open,'Open'],[remove,'Delete'],[confirmDelete,'Confirm delete'],[cancelDelete,'Cancel deletion of']])button.setAttribute('aria-label',label+' '+actionContext);
 remove.onclick=()=>{remove.disabled=true;confirmDelete.hidden=false;cancelDelete.hidden=false;confirmDelete.focus();status('Confirm deletion of "'+(item.name||'Untitled workspace')+'". This cannot be undone.');};
 cancelDelete.onclick=()=>{remove.disabled=false;confirmDelete.hidden=true;cancelDelete.hidden=true;status('Deletion cancelled.');remove.focus();};
 confirmDelete.onclick=()=>perform(async()=>{
   if(!accountIsCurrent(uid,epoch))throw Error('Account changed. Please retry.');
    await call({action:'delete',id:item.id,accountUid:uid});
   let message='Workspace deleted.';
   try{await loadSaved();}catch(e){if(epoch!==authEpoch)throw e;message+=' '+e.message;}
   if(epoch!==authEpoch)return;
   const heading=$('savedItems').closest('.saved').querySelector('h2');heading.tabIndex=-1;heading.focus({preventScroll:true});status(message);
  });
 el.append(open,remove,confirmDelete,cancelDelete);
 const symbols=savedWatchlistSymbols(item);
 if(symbols)symbolsByRow.set(el,symbols);
 rows.push({element:el,index,name:String(item.name||'Untitled workspace'),createdAt:item.createdAt});
 }
 sortSavedWorkspaces(rows);
 // Search only the eligible saved results loaded for the current account and plan.
 savedSymbolIndex=()=>current()&&accountIsCurrent(uid,epoch)&&state.plans?.[state.tier]?.products?.includes('watchlist')?symbolsByRow:null;
 filterSaved();
 $('savedSort').onchange=()=>{if(current()&&accountIsCurrent(uid,epoch)&&state.tier)sortSavedWorkspaces(rows);};
 return true;
}
for(const b of $('productCards').querySelectorAll('button[data-key]')){b.onclick=()=>{selectTool(b.dataset.key);$('workbench').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});};}
for(const [key,[label]] of Object.entries(catalog)){
 if(key==='export')continue;
 const option=node('option',label);option.value=key;$('savedToolFilter').append(option);
}
const dateFilterWrap=node('div',undefined,'saved-tool-filter'),dateFilterLabel=node('label','Filter list by save date'),dateFilter=node('select');
dateFilter.id='savedAgeFilter';dateFilterLabel.htmlFor=dateFilter.id;dateFilter.setAttribute('aria-controls','savedItems');
for(const [value,label] of [['','All save dates'],['7','Past 7 days'],['30','Past 30 days'],['undated','Date unavailable']]){
 const option=node('option',label);option.value=value;dateFilter.append(option);
}
dateFilterWrap.append(dateFilterLabel,dateFilter);$('savedSort').parentNode.before(dateFilterWrap);
$('savedToolFilter').addEventListener('change',filterSaved);
dateFilter.addEventListener('change',filterSaved);
$('savedSearch').addEventListener('input',filterSaved);
window.addEventListener('popstate',()=>selectTool(requestedTool()));
function refreshSavedDates(){
 if(!document.hidden&&$('savedSearchControls')?.hidden===false)filterSaved('passive');
}
$('savedItems').addEventListener('focusout',()=>window.queueMicrotask(refreshSavedDates));
document.addEventListener('visibilitychange',refreshSavedDates);
window.addEventListener('pageshow',event=>{if(event.persisted)refreshSavedDates();});
window.addEventListener('pagehide',()=>{cancelSavedDateTimer();expireExport(exportUrl);});
$('toolForm').onsubmit=e=>{e.preventDefault();perform(async()=>{if(!user)throw Error('Sign in to use an advanced tool. You can continue browsing for free.');if(!entitled())throw Error('Choose the required plan above to unlock this tool.');const product=selected,revision=inputRevision,input=inputs();const d=(await call({action:'run',product,input})).data;if(revision!==inputRevision||product!==selected){status('Inputs or selected tool changed while the analysis ran. Run again.');return;}if(product==='export'&&(input.startDate||input.endDate)&&(d.result?.dateRange?.startDate!==(input.startDate||null)||d.result?.dateRange?.endDate!==(input.endDate||null)))throw Error('The date filter could not be confirmed. No filtered file was prepared. Retry later or clear both dates for the full export.');render(d.result,['portfolio','simulation'].includes(product)?input:null);status('Analysis complete.');});};
$('saveTool').onclick=()=>perform(async()=>{if(!entitled())throw Error('Sign in and choose the required plan first.');if(!$('toolForm').reportValidity())throw Error('Complete the required inputs.');
 const product=selected,revision=inputRevision,input=inputs(),name=$('workspaceName').value,accountUid=user.uid,epoch=authEpoch;
 const key=JSON.stringify({accountUid,product,revision,name:name.trim(),input});
 if(!saveAttempt||saveAttempt.key!==key)saveAttempt={key,requestId:freshSaveRequestId()};
 // Reuse the same requestId after a lost response, preventing duplicate saved records/quota use.
 const d=(await call({action:'save',accountUid,product,name,input,requestId:saveAttempt.requestId})).data;
 const inputsChanged=()=>revision!==inputRevision||product!==selected;
 // A confirmed save returns the analysis for these submitted inputs, just like Run.
 if(!inputsChanged())render(d.result,['portfolio','simulation'].includes(product)?input:null);
 // The write is acknowledged; a failed list refresh is not a failed save.
 saveAttempt=null;
 let refreshMessage='';
 try{await loadSaved();}catch(e){if(epoch!==authEpoch)throw e;refreshMessage=' '+e.message;}
 if(epoch===authEpoch){
  // Edits can occur both while saving and while the saved list reloads.
  const nameChanged=name.trim()!==$('workspaceName').value.trim();
  const changed=inputsChanged();
  const message=changed?'Workspace saved with the submitted inputs. Run the current inputs again.':'Workspace saved to your account.';
  status(message+(nameChanged?' It was saved under the submitted name. The current name is not saved.':'')+refreshMessage);
 }
},entitled()&&document.activeElement===$('saveTool')?$('saveTool'):null);
function navigateStripe(url,checkoutTool){const u=new URL(url);if(u.protocol!=='https:'||!['checkout.stripe.com','billing.stripe.com'].includes(u.hostname))throw Error('Invalid checkout destination.');if(checkoutTool)rememberTool(checkoutTool);location.href=u.href;}
async function openBilling(action,tier){
 const uid=user?.uid,epoch=authEpoch,tool=selected;
 // Firebase can change currentUser before its observer updates the workbench.
 const current=()=>accountIsCurrent(uid,epoch);
 if(!current())throw Error('Account changed. Please retry.');
 // The backend already validates accountUid against the authenticated token.
 const d=(await call({action,accountUid:uid,tool,...(action==='checkout'?{tier}:{})})).data;
 if(!current())throw Error('Account changed. Please retry.');
 navigateStripe(d.url,action==='checkout'?tool:undefined);
}
document.querySelectorAll('[data-plan]').forEach(b=>b.onclick=()=>perform(async()=>{if(!user){if(billingAuth?.currentUser)throw Error('Account changed. Please retry.');location.href=signInPath();return;}await openBilling('checkout',b.dataset.plan);}));
$('manageBilling').onclick=()=>perform(()=>openBilling('portal'));
const refreshWorkspaces=$('loadSaved');
refreshWorkspaces.textContent='Refresh membership and saved workspaces';
refreshWorkspaces.onclick=()=>perform(async()=>{
 const revision=++membershipRevision;
 if(!await refresh(revision)||!await loadSaved(revision))return;
 showMembershipStatus('Membership and saved workspaces refreshed.');
 // The existing operation lock blocks a second activation while focus stays on the button.
},user&&state.tier&&!state.billingUnavailable&&document.activeElement===refreshWorkspaces?refreshWorkspaces:null);
function showMembershipStatus(fallback){
 if(state.billingUnavailable){status(state.hasBillingAccount?'Membership verification is temporarily unavailable. You can still open Manage subscription. Refresh to try again.':'Membership verification is temporarily unavailable. Refresh to try again.');return;}
 if(checkoutOutcome()==='complete'){
  // The return URL is not a receipt, and status verifies access, not this checkout session.
  if(!user){status('Sign in with the account used at checkout to verify your membership.');return;}
  const plan=state.plans?.[state.tier];
  if(!plan){status('Payment has not been confirmed yet. Refresh membership to check again, or contact support if you were charged.');return;}
  const access=entitled()?'This tool is included.':catalog[selected][1]+' or higher is required for this tool.';
  const membership=state.accessProvider==='owner'?'FYNX Owner access':state.accessProvider==='apple'?'App Store membership':plan.name+' membership';
  status(membership+' verified. '+access+' This does not confirm a new checkout payment. Check your payment receipt or contact support if needed.');
  return;
 }
 if(checkoutOutcome()==='cancelled'){status('You returned from checkout without completing it. Choose a plan when you are ready, or use Manage subscription to review an existing membership.');return;}
 status(fallback);
}
selectTool(requestedTool());
try {
 const [config, authSDK, functionsSDK]=await Promise.all([
  import('../../auth/firebase.js?v=20261206-clean-urls-1'),
  import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js'),
  import('https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js')
 ]);
 const request=functionsSDK.httpsCallable(functionsSDK.getFunctions(config.app,'us-central1'),'consumerLiveWorkspace');
 call=async data=>{
   const uid=user?.uid,epoch=authEpoch;
   // Bind every paid workspace operation to the displayed account, even if the
   // Firebase observer has not caught up with the active token yet.
   if(!accountIsCurrent(uid,epoch)||(data.accountUid!==undefined&&data.accountUid!==uid))throw Error('Account changed. Please retry.');
   try{return await request({...data,accountUid:uid});}
   finally{if(!accountIsCurrent(uid,epoch))throw Error('Account changed. Please retry.');}
  };
 billingAuth=config.auth;
 await config.authPersistenceReady;authSDK.onAuthStateChanged(config.auth,async u=>{
  const epoch=++authEpoch,revision=++membershipRevision;releaseOperation(busy);user=u;state={tier:null,plans:{}};
  savedSymbolIndex=()=>null;
  cancelSavedDateTimer();saveAttempt=null;$('workspaceName').value='';$('savedSearch').value='';$('savedToolFilter').value='';$('savedAgeFilter').value='';$('savedSort').value='newest';$('savedSort').onchange=null;$('savedSearchControls').hidden=true;$('savedSearchCount').textContent='';$('savedItems').replaceChildren();selectTool(selected,undefined,{reset:true});
  try{
   if(!await refresh(revision)||!await loadSaved(revision))return;
   if(checkoutOutcome()==='complete'){
    for(let attempt=0;user&&!state.tier&&!state.billingUnavailable&&attempt<3;attempt++){
     status('Checking your membership…');await new Promise(resolve=>setTimeout(resolve,2000));if(epoch!==authEpoch||revision!==membershipRevision)return;if(!await refresh(revision))return;
    }
    if(state.tier&&!await loadSaved(revision))return;
   }
   if(epoch===authEpoch&&revision===membershipRevision)showMembershipStatus('');
  }catch(e){if(epoch===authEpoch&&revision===membershipRevision){updateAccess();status(e.message||'Could not load your plan.');}}
 });
} catch { status('Account services are unavailable. You can read every public tool guide, or retry on a connection that allows sign-in.'); }
