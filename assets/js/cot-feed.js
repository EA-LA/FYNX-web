/* Official weekly Legacy Futures Only observations, never synthetic positions. */
(() => {
 const host=document.getElementById('cotRows'),status=document.getElementById('cotStatus'),search=document.getElementById('cotSearch'),refresh=document.getElementById('cotRefresh'),exportButton=document.getElementById('cotExport'),exportStatus=document.getElementById('cotExportStatus'),savedOnly=document.getElementById('cotSavedOnly'),savedStatus=document.getElementById('cotSavedStatus');
 if(!host||!status||!search||!refresh||!exportButton||!exportStatus||!savedOnly||!savedStatus)return;
 const netPercent=document.getElementById('cotNetPercent'),noncommercialHeading=document.getElementById('cotNoncommercialHeading'),commercialHeading=document.getElementById('cotCommercialHeading');
 const direction=document.getElementById('cotDirection'),matchStatus=document.getElementById('cotMatchStatus');
 const sortMenu=document.getElementById('cotSort'),interestHeading=document.getElementById('cotInterestHeading');
 const sortModes=new Map([
  ['noncommercial-desc',{side:'noncomm',order:'descending',heading:noncommercialHeading}],
  ['noncommercial-asc',{side:'noncomm',order:'ascending',heading:noncommercialHeading}],
  ['commercial-desc',{side:'comm',order:'descending',heading:commercialHeading}],
  ['commercial-asc',{side:'comm',order:'ascending',heading:commercialHeading}],
  ['interest-desc',{side:'interest',order:'descending',heading:interestHeading}]
 ]);
 const activeSort=()=>sortModes.get(sortMenu?.value);
 let rows=[],busy=false,reportDate=null,retrievedAt=null,visibleNetCells=[];
 const fields=['noncomm_positions_long_all','noncomm_positions_short_all','comm_positions_long_all','comm_positions_short_all','open_interest_all'];
 function summary(){return `${Date.now()-Date.parse(reportDate)>10*86400000?'Older report (over 10 days) — ':''}Positions as of ${reportDate.slice(0,10)} · ${rows.length} contracts · Retrieved ${new Date(retrievedAt).toLocaleString()} · Weekly CFTC Legacy Futures Only. Net positions = long minus short contracts.`;}
 const number=new Intl.NumberFormat(undefined,{signDisplay:'exceptZero'});
 const percent=new Intl.NumberFormat(undefined,{style:'percent',signDisplay:'exceptZero',maximumFractionDigits:2});
 function formatShare(net,openInterest){
  if(!openInterest)return 'Not available';
  const fraction=net/openInterest;
  if(fraction!==0&&Math.abs(fraction)<0.0001)return fraction>0?'Net long <0.01%':'Net short <0.01%';
  return percent.format(fraction);
 }
 function formatNet(net,openInterest){
  return netPercent?.checked ? formatShare(net,openInterest) : number.format(net);
 }
 function updateNetDisplay(){
  const suffix=netPercent?.checked?' (% of open interest)':'';
  if(noncommercialHeading)noncommercialHeading.textContent='Non-commercial net'+suffix;
  if(commercialHeading)commercialHeading.textContent='Commercial net'+suffix;
  for(const {cells,net,openInterest} of visibleNetCells)for(let i=0;i<cells.length;i++)cells[i].textContent=formatNet(net[i],openInterest);
 }
 // A local shortlist of contract identifiers, not positions, account data or live alerts.
 const SAVED_KEY='fynx:cot:saved-contract-codes:v1';
 const MAX_SAVED=100;
 const validCode=code=>typeof code==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(code);
 const codeOf=row=>typeof row.cftc_contract_market_code==='string'?row.cftc_contract_market_code:'';
 const comparePanel=document.getElementById('cotCompare');
 const compareFirst=document.getElementById('cotCompareFirst'),compareSecond=document.getElementById('cotCompareSecond');
 const compareStatus=document.getElementById('cotCompareStatus'),compareResults=document.getElementById('cotCompareResults');
 const canCompare=Boolean(comparePanel&&compareFirst&&compareSecond&&compareStatus&&compareResults);
 const compareRows=new Map();
 let compareSelectionLost=false,compareRefreshFailed=false;

 // These are directional report columns, not total open interest or numbers of traders.
 const compositionPercent=new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:2});
 function directionalComposition(row,group){
  const long=Number(row[group+'_positions_long_all']),short=Number(row[group+'_positions_short_all']);
  const counts=long.toLocaleString()+' long / '+short.toLocaleString()+' short';
  if(!long&&!short)return counts+' · Long share not available (no directional positions)';
  const share=long/(long+short);
  const display=long&&share<0.0001?'<0.01%':short&&share>0.9999?'>99.99%':compositionPercent.format(share);
  return counts+' · '+display+' long share';
 }

 function showComparison(){
  if(!canCompare||!reportDate)return;
  const first=compareRows.get(compareFirst.value),second=compareRows.get(compareSecond.value);
  const qualify=(Date.now()-Date.parse(reportDate)>10*86400000?' Older report (over 10 days).':'')+
    (compareRefreshFailed?' Refresh failed. Showing the previous verified report.':'');
  const dateLabel='Report date: '+reportDate.slice(0,10)+'.';
  compareResults.replaceChildren();
  if(!first||!second||first===second){
   const hint=compareRows.size<2?'This report does not contain two unambiguous contract codes.'
     :compareSelectionLost?'A selected contract is missing or ambiguous in this report. Choose another contract.'
     :first&&first===second?'Choose two different contracts.':'Choose two contracts from this report.';
   compareStatus.textContent=hint+' '+dateLabel+qualify;
   return;
  }
  for(const row of [first,second]){
   const card=document.createElement('article'),heading=document.createElement('h3'),metrics=document.createElement('dl');
   heading.textContent=row.market_and_exchange_names+' ('+codeOf(row)+')';
   const interest=Number(row.open_interest_all);
   const position=(group)=>{
    const net=Number(row[group+'_positions_long_all'])-Number(row[group+'_positions_short_all']);
    return number.format(net)+' contracts · '+(interest?formatShare(net,interest)+' of open interest':'Share not available (zero open interest)');
   };
   for(const [label,value] of [
    ['Non-commercial net',position('noncomm')],
    ['Commercial net',position('comm')],
    ['Open interest',interest.toLocaleString()+' contracts'],
    ['Non-commercial directional mix (long/short contracts, excluding spreads)',directionalComposition(row,'noncomm')],
    ['Commercial directional mix (long/short contracts)',directionalComposition(row,'comm')]
   ]){
    const term=document.createElement('dt'),definition=document.createElement('dd');
    term.textContent=label;definition.textContent=value;metrics.append(term,definition);
   }
   card.append(heading,metrics);compareResults.append(card);
  }
  compareStatus.textContent='Comparing '+first.market_and_exchange_names+' and '+second.market_and_exchange_names+'. '+dateLabel+qualify;
 }
 function updateComparisonReport(){
  if(!canCompare)return;
  compareRows.clear();
  const seen=new Set();
  for(const row of rows){
   const code=codeOf(row);
   if(!validCode(code))continue;
   if(seen.has(code))compareRows.delete(code);
   else { seen.add(code);compareRows.set(code,row); }
  }
  compareSelectionLost=false;compareRefreshFailed=false;
  for(const picker of [compareFirst,compareSecond]){
   const previous=picker.value;
   const blank=document.createElement('option');blank.value='';blank.textContent='Choose a contract';
   const options=document.createDocumentFragment();
   for(const [code,row] of compareRows){
    const option=document.createElement('option');
    option.value=code;option.textContent=row.market_and_exchange_names+' ('+code+')';options.append(option);
   }
   picker.replaceChildren(blank,options);
   if(compareRows.has(previous))picker.value=previous;
   else if(previous)compareSelectionLost=true;
   picker.disabled=compareRows.size<2;
  }
  comparePanel.hidden=false;
  showComparison();
 }
 let savedCodes=new Set(),savedIssue='';
 function parseSaved(raw){
  if(raw===null)return new Set();
  const values=JSON.parse(raw);
  if(!Array.isArray(values)||values.length>MAX_SAVED||values.some(code=>!validCode(code))||new Set(values).size!==values.length)throw Error('Invalid local shortlist');
  return new Set(values);
 }
 function restoreSaved(){
  try{savedCodes=parseSaved(window.localStorage.getItem(SAVED_KEY));}
  catch{savedIssue='Saved contracts could not be read. Existing browser data has not been overwritten; saving is disabled.';}
 }
 function updateSavedStatus(message=''){
  savedStatus.textContent=savedIssue||message||`${savedCodes.size} saved contract${savedCodes.size===1?'':'s'} on this browser only. Not synced to an account or used for alerts.`;
 }
 function persistSaved(code,shouldSave){
  if(savedIssue||!validCode(code))return false;
  try{
   // Re-read before writing, so another tab's more recent choices are not overwritten.
   const next=parseSaved(window.localStorage.getItem(SAVED_KEY));
   if(shouldSave&&next.size>=MAX_SAVED&&!next.has(code)){updateSavedStatus('You can save up to 100 contracts. Remove one before adding another.');return false;}
   if(shouldSave)next.add(code);else next.delete(code);
   window.localStorage.setItem(SAVED_KEY,JSON.stringify(Array.from(next)));
   savedCodes=next;
   updateSavedStatus((shouldSave?'Saved ':'Removed ')+`contract ${code}. ${next.size} saved on this browser only.`);
   return true;
  }catch{
   savedIssue='Saving is unavailable or saved data is unreadable. Existing browser data was left unchanged.';
   updateSavedStatus();return false;
  }
 }
 function setSavedButton(button,row){
  const code=codeOf(row),canSave=validCode(code),selected=canSave&&savedCodes.has(code);
  button.textContent=!canSave?'Unavailable':selected?'Saved':'Save';
  button.setAttribute('aria-pressed',String(selected));
  button.setAttribute('aria-label',canSave
   ?`${selected?'Remove':'Save'} ${row.market_and_exchange_names} ${selected?'from':'to'} saved contracts on this browser`
   :`Save unavailable for ${row.market_and_exchange_names}: no valid contract identifier in the CFTC report`);
  button.title=canSave?'':'The CFTC report did not provide a valid contract code. You can still search and export this observation.';
  button.disabled=Boolean(savedIssue)||!canSave;
 }
 const matchesDirection=row=>{
  const mode=direction?.value;
  if(mode!=='long'&&mode!=='short'&&mode!=='flat')return true;
  const net=Number(row.noncomm_positions_long_all)-Number(row.noncomm_positions_short_all);
  return mode==='long'?net>0:mode==='short'?net<0:net===0;
 };
 const matchingRows=()=>{
  const query=search.value.trim().toLowerCase();
  return rows.filter(r=>
   (r.market_and_exchange_names.toLowerCase().includes(query)||codeOf(r).toLowerCase().includes(query))&&
   (!savedOnly.checked||savedCodes.has(codeOf(r)))&&matchesDirection(r)
  );
 };
 function orderForView(filtered){
  const mode=activeSort();
  for(const heading of [noncommercialHeading,commercialHeading,interestHeading])heading?.removeAttribute('aria-sort');
  if(!mode)return filtered;
  mode.heading?.setAttribute('aria-sort',mode.order);
  const score=row=>{
   const interest=Number(row.open_interest_all);
   if(mode.side==='interest')return interest;
   const net=Number(row[mode.side+'_positions_long_all'])-Number(row[mode.side+'_positions_short_all']);
   return netPercent?.checked?(interest?net/interest:null):net;
  };
  const multiplier=mode.order==='ascending'?1:-1;
  return filtered.map((row,index)=>({row,index,value:score(row)})).sort((a,b)=>{
   if(a.value===null||b.value===null)return a.value===b.value?a.index-b.index:a.value===null?1:-1;
   return multiplier*(a.value-b.value)||a.index-b.index;
  }).map(item=>item.row);
 }
 restoreSaved();updateSavedStatus();
 function updateExportAvailability(){
  exportButton.disabled=busy||!reportDate||!retrievedAt||matchingRows().length===0;
 }
 // Only the fetched, validated CFTC rows are exportable. No local estimates or account data.
 function csvField(value,untrusted=false){
  let str=String(value??'').replace(/[\u0000-\u001f]/g,' ');
  // Exchange names arrive from a remote service; prevent spreadsheet formula evaluation.
  if(untrusted&&/^[\s]*[=+@-]/.test(str))str="'"+str;
  return '"'+str.replace(/"/g,'""')+'"';
 }
 function downloadCSV(){
  if(busy||!reportDate||!retrievedAt||!rows.length)return;
  const selected=matchingRows();
  if(!selected.length){exportStatus.textContent='No matching contracts to export. Clear or change the filters.';updateExportAvailability();return;}
  const header=['Source','Report date','Retrieved UTC','Contract / exchange','CFTC contract code','Non-commercial long','Non-commercial short','Non-commercial net','Commercial long','Commercial short','Commercial net','Open interest'];
  const lines=[header.map(v=>csvField(v)).join(',')];
  for(const r of selected){
   const long=Number(r.noncomm_positions_long_all),short=Number(r.noncomm_positions_short_all);
   const commercialLong=Number(r.comm_positions_long_all),commercialShort=Number(r.comm_positions_short_all);
   lines.push([
    'CFTC Legacy Futures Only',reportDate.slice(0,10),retrievedAt,
    r.market_and_exchange_names,codeOf(r),long,short,long-short,
    commercialLong,commercialShort,commercialLong-commercialShort,Number(r.open_interest_all)
   ].map((value,index)=>csvField(value,index===3||index===4)).join(','));
  }
  let objectUrl;
  try{
   const csv='\uFEFF'+lines.join('\r\n')+'\r\n';
   objectUrl=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
   const anchor=document.createElement('a');
   anchor.href=objectUrl;
   anchor.download='fynx-cftc-legacy-futures-'+reportDate.slice(0,10)+'.csv';
   anchor.hidden=true;
   document.body.append(anchor);
   anchor.click();
   anchor.remove();
   exportStatus.textContent='Prepared '+selected.length+' verified contract'+(selected.length===1?'':'s')+' for CSV export, as of '+reportDate.slice(0,10)+'. Active filters applied. Weekly observations, not live quotes.';
  }catch{
   exportStatus.textContent='CSV export could not start in this browser. Try again or use the official CFTC report.';
  }finally{
   if(objectUrl)setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
  }
 }
 function render(){
  host.replaceChildren();
  visibleNetCells=[];
  const filtered=matchingRows();
  if(matchStatus&&rows.length)matchStatus.textContent=`Showing ${filtered.length} of ${rows.length} contracts.`;
  for(const r of orderForView(filtered)){
   const tr=document.createElement('tr');
   const openInterest=Number(r.open_interest_all);
   const net=[Number(r.noncomm_positions_long_all)-Number(r.noncomm_positions_short_all),Number(r.comm_positions_long_all)-Number(r.comm_positions_short_all)];
   const cells=[];
   for(const [i,value] of [r.market_and_exchange_names,'','',openInterest.toLocaleString()].entries()){
    const td=document.createElement('td');
    td.textContent=value;
    if(i===1||i===2)cells.push(td);
    tr.append(td);
   }
   visibleNetCells.push({cells,net,openInterest});
   const cell=document.createElement('td'),button=document.createElement('button');
   button.type='button';button.className='cot-save';setSavedButton(button,r);
   button.addEventListener('click',()=>{
    const code=r.cftc_contract_market_code;
    if(!persistSaved(code,!savedCodes.has(code))){setSavedButton(button,r);return;}
    if(savedOnly.checked){render();savedOnly.focus();}else{setSavedButton(button,r);}
   });
   cell.append(button);tr.append(cell);host.append(tr);
  }
  if(rows.length&&!filtered.length){
   const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;
   td.textContent=direction?.value&&direction.value!=='all'?'No contracts match the current filters. Try All positions or clear another filter.':savedOnly.checked?(savedCodes.size?'No saved contracts match the current search or published report. Clear the search or show all contracts.':'No saved contracts yet. Show all contracts and select Save next to a market.'):'No matching contracts. Try a currency, commodity or exchange name.';
   tr.append(td);host.append(tr);
  }
  updateNetDisplay();updateExportAvailability();
 }
 async function request(params){
  const u=new URL('https://publicreporting.cftc.gov/resource/6dca-aqww.json');
  for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
  const controller=typeof AbortController==='function'?new AbortController():null;
  let timeout;
  try{
   // A deadline must settle the caller even when a browser cannot abort fetch or JSON decoding.
   const deadline=new Promise((_,reject)=>{
    timeout=setTimeout(()=>{
     reject(Error('CFTC request timed out'));
     if(controller)controller.abort();
    },15000);
   });
   const pending=(async()=>{
    const r=await fetch(u,controller?{signal:controller.signal}:{});
    if(!r.ok)throw Error('CFTC unavailable');
    const data=await r.json();
    if(!Array.isArray(data))throw Error('Invalid report');
    return data;
   })();
   return await Promise.race([pending,deadline]);
  }finally{clearTimeout(timeout);}
 }
 async function load(){if(busy)return;busy=true;refresh.disabled=true;updateExportAvailability();status.textContent='Loading the latest published CFTC report…';try{
  const latest=await request({'$select':'report_date_as_yyyy_mm_dd','$order':'report_date_as_yyyy_mm_dd DESC','$limit':'1'});
  const date=latest[0]?.report_date_as_yyyy_mm_dd;if(typeof date!=='string'||!/^\d{4}-\d\d-\d\dT[\d:.]+$/.test(date)||!Number.isFinite(Date.parse(date))||Date.parse(date)>Date.now())throw Error('Invalid report date');
  const result=[];
  for(let offset=0;offset<10000;offset+=1000){
   const page=await request({'$where':`report_date_as_yyyy_mm_dd='${date}'`,'$limit':'1000','$offset':String(offset),'$order':'market_and_exchange_names,cftc_contract_market_code','$select':'market_and_exchange_names,cftc_contract_market_code,report_date_as_yyyy_mm_dd,'+fields.join(',')});
   result.push(...page);if(page.length<1000)break;if(offset===9000)throw Error('Report exceeds supported size');
  }
  if(!result.length||result.some(r=>typeof r.market_and_exchange_names!=='string'||!r.market_and_exchange_names.trim()||r.report_date_as_yyyy_mm_dd!==date||fields.some(k=>typeof r[k]!=='string'||!/^\d+$/.test(r[k])||!Number.isSafeInteger(Number(r[k])))))throw Error('Invalid positions');
  rows=result;reportDate=date;retrievedAt=new Date().toISOString();if(direction)direction.disabled=false;render();updateComparisonReport();status.textContent=summary();exportStatus.textContent='';
 }catch(e){if(rows.length&&canCompare){compareRefreshFailed=true;showComparison();}window.FynxMonitor?.report('feed','feed-load',e);status.textContent=rows.length?summary()+' Refresh failed — previous observations retained; check the official report.':'CFTC data is unavailable right now. Open the official report below or retry. No estimated positions are shown.';}finally{busy=false;refresh.disabled=false;updateExportAvailability();}}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
 window.addEventListener('pageshow',event=>{if(event.persisted)load();});
 if(sortMenu){
  sortMenu.disabled=false;
  sortMenu.addEventListener('change',render);
 }
 netPercent?.addEventListener('change',()=>{
  const mode=activeSort();
  if(mode&&mode.side!=='interest')render();
  else updateNetDisplay();
 });
 direction?.addEventListener('change',()=>{render();exportStatus.textContent='';});
 search.addEventListener('input',()=>{render();exportStatus.textContent='';});
 savedOnly.addEventListener('change',()=>{render();exportStatus.textContent='';updateSavedStatus();});
 window.addEventListener('storage',event=>{
  if(event.key!==SAVED_KEY)return;
  try{savedCodes=parseSaved(event.newValue);savedIssue='';}
  catch{savedIssue='Saved contracts changed in another tab but could not be read. Existing data was left unchanged.';}
  render();updateSavedStatus();
 });
 if(canCompare)for(const picker of [compareFirst,compareSecond]){
  picker.addEventListener('change',()=>{compareSelectionLost=false;showComparison();});
 }
 refresh.addEventListener('click',load);exportButton.addEventListener('click',downloadCSV);updateExportAvailability();load();
})();
