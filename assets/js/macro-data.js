(() => {
 const economies=[
  {area:'US',country:'USA',name:'United States',currency:'USD',bank:'Federal Reserve',calendar:'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'},
  {area:'XM',country:'EMU',name:'Euro area',currency:'EUR',bank:'European Central Bank',calendar:'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'},
  {area:'GB',country:'GBR',name:'United Kingdom',currency:'GBP',bank:'Bank of England',calendar:'https://www.bankofengland.co.uk/monetary-policy'},
  {area:'JP',country:'JPN',name:'Japan',currency:'JPY',bank:'Bank of Japan',calendar:'https://www.boj.or.jp/en/mopo/mpmsche_minu/'},
  {area:'CH',country:'CHE',name:'Switzerland',currency:'CHF',bank:'Swiss National Bank',calendar:'https://www.snb.ch/en/services-events/digital-services/event-schedule'},
  {area:'CA',country:'CAN',name:'Canada',currency:'CAD',bank:'Bank of Canada',calendar:'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'},
  {area:'AU',country:'AUS',name:'Australia',currency:'AUD',bank:'Reserve Bank of Australia',calendar:'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'},
  {area:'NZ',country:'NZL',name:'New Zealand',currency:'NZD',bank:'Reserve Bank of New Zealand',calendar:'https://www.rbnz.govt.nz/news-and-events/how-we-release-information'}
 ];
 const metrics=[['NY.GDP.MKTP.KD.ZG','Real GDP growth'],['FP.CPI.TOTL.ZG','Consumer inflation'],['SL.UEM.TOTL.ZS','Unemployment']];
 const kind=document.body.dataset.macroKind,rows=document.getElementById('macroRows'),status=document.getElementById('macroStatus'),refresh=document.getElementById('refreshData');
 let dataset=null, refreshFailed=false;
 const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
 const link=(text,url)=>{const a=el('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
 const pct=(value,precision=2)=>Number.isFinite(value)?value.toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:precision})+'%':'Unavailable';
 // The optional comparison only mounts on the public indicators page. Older
 // cached markup and Central Bank Rates keep their existing paths unchanged.
 const [yearSection,yearMetric,yearChoice,yearStatus,yearTable,yearCaption,yearRows]=kind==='indicators'
  ? ['macroYearCompare','macroCompareMetric','macroCompareYear','macroCompareStatus','macroCompareTable','macroCompareCaption','macroCompareRows'].map(id=>document.getElementById(id)) : [];
 const compareYears=Boolean(yearSection&&yearMetric&&yearChoice&&yearStatus&&yearTable&&yearCaption&&yearRows);
 const yearDownload=compareYears?document.getElementById('macroCompareDownload'):null;
 const yearDownloadStatus=yearDownload?document.getElementById('macroCompareDownloadStatus'):null;
 let comparable=[],yearLost=false,exportYear=null;
 const option=(value,name)=>{const node=el('option',name);node.value=value;return node;};
 // Both public indicator views must choose the same latest observation.
 function latestIndicator(country,code){
  const thisYear=new Date().getUTCFullYear();
  const observations=dataset.rows.filter(r=>r?.country===country&&r.indicator===code&&
   /^[1-9]\d{3}$/.test(String(r.year))&&Number(r.year)<=thisYear);
  if(!observations.length)return null;
  const latest=observations.reduce((max,r)=>Math.max(max,Number(r.year)),0);
  const values=new Set(observations.filter(r=>Number(r.year)===latest).map(r=>r.value));
  // Do not silently fall back to an older value if latest records disagree.
  const [value]=values;
  return values.size===1&&Number.isFinite(value)?{year:String(latest),value}:null;
 }
 function matchingIndicators(){
  return economies.flatMap(e=>{
   const observation=latestIndicator(e.country,yearMetric.value);
   return observation?[{name:e.name,...observation}]:[];
  });
 }
 function showYearComparison(){
  if(!compareYears||!dataset)return;
  const selected=yearChoice.value;
  const matches=selected?comparable.filter(row=>row.year===selected)
   .sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name)):[];
  const suffix=refreshFailed||dataset.cacheStatus==='stale'?' Refresh unavailable; showing previously retrieved observations.':'';
  exportYear=matches.length?{matches,metric:yearMetric.value,year:selected,previouslyRetrieved:Boolean(suffix)}:null;
  if(yearDownload)yearDownload.disabled=!exportYear;
  if(yearDownloadStatus)yearDownloadStatus.textContent='';
  yearTable.hidden=!matches.length;yearRows.replaceChildren();
  if(!matches.length){
   yearStatus.textContent=(yearLost?'The selected year is no longer available for this indicator. Choose another available year.'
     :comparable.length?'Choose an available observation year.':'No usable annual observations for this indicator.')+suffix;
   return;
  }
  const metricName=metrics.find(([code])=>code===yearMetric.value)[1];
  yearCaption.textContent=metricName+' · '+selected+' · highest value first';
  for(const match of matches){
   const row=el('tr'),name=el('th',match.name);
   name.scope='row';row.append(name,el('td',String(match.value)+'%'));yearRows.append(row);
  }
  yearStatus.textContent=`${matches.length} of ${economies.length} economies have a usable ${selected} observation in this snapshot. Other years and missing values are not shown.`+suffix;
 }
 function downloadYearComparison(){
  if(!exportYear)return;
  const {matches,metric,year,previouslyRetrieved}=exportYear;
  const retrieved=typeof dataset.fetchedAt==='string'?Date.parse(dataset.fetchedAt):NaN;
  const snapshot=Number.isFinite(retrieved)?new Date(retrieved).toISOString():'';
  const lines=['Economy,Indicator code,Observation year,Value (%),Source,Snapshot retrieved (UTC),Snapshot status',
   ...matches.map(({name,value})=>[name,metric,year,value,'World Bank WDI',snapshot,previouslyRetrieved?'Previously retrieved':'Latest retrieved'].join(','))];
  // Text fields are fixed local labels or an ISO date, not supplied by the feed.
  // Preserve signed numerical values and use the exact rows shown in the table.
  let url,anchor;
  try{
   url=URL.createObjectURL(new Blob([lines.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}));
   anchor=el('a');anchor.href=url;anchor.download='fynx-indicators-'+metric.toLowerCase()+'-'+year+'.csv';
   document.body.append(anchor);anchor.click();
   if(yearDownloadStatus)yearDownloadStatus.textContent='Comparison CSV requested.';
  }catch{
   if(yearDownloadStatus)yearDownloadStatus.textContent='The browser could not start the CSV download.';
  }finally{
   anchor?.remove();
   if(url)setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
 }
 function updateComparisonYears(onRefresh){
  if(!compareYears||!dataset)return;
  const previous=onRefresh?yearChoice.value:'';
  comparable=matchingIndicators();
  const years=[...new Set(comparable.map(row=>row.year))].sort((a,b)=>Number(b)-Number(a));
  if(previous)yearLost=!years.includes(previous);
  yearChoice.replaceChildren(option('',years.length?'Choose a year':'No available year'),...years.map(y=>option(y,y)));
  if(years.includes(previous))yearChoice.value=previous;
  yearChoice.disabled=!years.length;
  yearSection.hidden=false;
  showYearComparison();
 }
 function render(){
  // An empty dataset has its own loading/error state, not a search result.
  if(!dataset)return;
  rows.replaceChildren();
  const query=document.getElementById('macroSearch').value.trim().toLowerCase();
  const visible=economies.filter(e=>`${e.name} ${e.currency} ${e.bank}`.toLowerCase().includes(query));
  visible.forEach(e=>{
   const card=el('article',undefined,'macro-card');card.append(el('span',e.currency,'macro-eyebrow'),el('h2',e.name));
   if(kind==='rates'){
    const rate=dataset.rows.find(r=>r.area===e.area);
    card.append(el('p',e.bank),el('div',pct(rate?.value,3),'macro-rate'),el('p',rate?`Observed ${rate.observationDate}`:'No published observation available'));
    if(rate){
     const age=(Date.now()-Date.parse(rate.observationDate+'T00:00:00Z'))/86400000;
     if(age>14)card.append(el('p','Older observation — check the central bank for a later decision.','macro-warning'));
     card.append(link('BIS series ↗︎',`https://data.bis.org/topics/CBPOL/BIS%2CWS_CBPOL%2C1.0/D.${e.area}`));
     const detail=el('details');detail.append(el('summary','Policy instrument definition'),el('p',rate.definition||'See the BIS source documentation.'));card.append(detail);
    }
   }else{
    const dl=el('dl');
    metrics.forEach(([code,name])=>{const observation=latestIndicator(e.country,code);const row=el('div'),dt=el('dt'),dd=el('dd',pct(observation?.value));dt.append(link(name,`https://data.worldbank.org/indicator/${code}?locations=${e.area==='XM'?'XC':e.area}`));dd.append(el('small',observation?`Year ${observation.year}`:'No usable observation'));row.append(dt,dd);dl.append(row);});card.append(dl);
   }
   rows.append(card);
  });
  if(!visible.length)rows.append(el('p','No matching economies. Clear the search to see all eight.','macro-empty'));
 }
 function difference(){
  const base=economies.find(e=>e.currency===document.getElementById('baseCurrency').value),quote=economies.find(e=>e.currency===document.getElementById('quoteCurrency').value);
  const a=dataset?.rows.find(r=>r.area===base.area),b=dataset?.rows.find(r=>r.area===quote.area);
  const valid=Number.isFinite(a?.value)&&Number.isFinite(b?.value)&&Number.isFinite(a.value-b.value);
  const stale=refreshFailed||dataset?.cacheStatus==='stale';
  document.getElementById('rateDifference').textContent=valid?`${(a.value-b.value).toFixed(3)} percentage points`:'Comparison unavailable';
  document.getElementById('differenceDates').textContent=valid?`${base.currency}: ${a.observationDate} · ${quote.currency}: ${b.observationDate}. Reported policy instruments may differ.${stale?' Refresh unavailable; comparison uses previously retrieved observations.':''}`:'Both published numerical observations are required.';
  // Carry estimate widget (assets/js/rate-carry.js) listens for this.
  document.dispatchEvent(new CustomEvent('fynx:rate-difference',{detail:{base:base.currency,quote:quote.currency,baseRate:valid?a.value:undefined,quoteRate:valid?b.value:undefined}}));
 }
 async function load(){
  // Keep keyboard focus on Check data while a retry is in progress.
  if(refresh.getAttribute('aria-disabled')==='true')return;
  refresh.setAttribute('aria-disabled','true');rows.setAttribute('aria-busy','true');status.textContent='Checking published observations…';status.classList.remove('macro-warning');
  try{
   const response=await fetch(`https://us-central1-fynx-c7a28.cloudfunctions.net/webMacroData?kind=${kind}`,{signal:AbortSignal.timeout(55000)});
   if(!response.ok)throw new Error('Source unavailable');
   const data=await response.json();if(!Array.isArray(data.rows)||!data.fetchedAt)throw new Error('Invalid response');dataset=data;refreshFailed=false;render();
   if(kind==='rates')difference();else updateComparisonYears(true);
   status.textContent=`${data.cacheStatus==='stale'?'Refresh unavailable. Showing saved observations. ':''}Retrieved ${new Date(data.fetchedAt).toLocaleString()}. Observation dates are shown on each card.`;
   status.classList.toggle('macro-warning',data.cacheStatus==='stale');
   const details=document.getElementById('sourceDetails');details.replaceChildren(link(kind==='rates'?'Bank for International Settlements':'World Bank — World Development Indicators',kind==='rates'?'https://data.bis.org/topics/CBPOL':'https://data.worldbank.org/'));
   details.append(document.createTextNode(kind==='rates'?'. Daily observations published weekly; values are percentages per year.':`. Annual observations. Source dataset updated ${data.sourceUpdatedAt||'date unavailable'}. Values are percentages.`));
  }catch(error){window.FynxMonitor?.report('feed','macro-load',error);
   status.textContent=dataset?`Refresh failed. Previously retrieved data from ${new Date(dataset.fetchedAt).toLocaleString()} remains displayed. Check the official source.`:'Published data is temporarily unavailable. No estimated values are displayed. Use the official source links or try again.';
   status.classList.add('macro-warning');
   refreshFailed=true;
   if(!dataset){rows.replaceChildren();rows.append(el('p','Data unavailable','macro-empty'));}
   if(kind==='rates')difference();
   else showYearComparison();
  }finally{refresh.removeAttribute('aria-disabled');rows.setAttribute('aria-busy','false');}
 }
 document.getElementById('macroSearch').addEventListener('input',render);refresh.addEventListener('click',load);
 document.getElementById('sourceDetails').append(link(kind==='rates'?'BIS policy-rate data':'World Bank indicator data',kind==='rates'?'https://data.bis.org/topics/CBPOL':'https://data.worldbank.org/'));
 if(kind==='rates'){
  ['baseCurrency','quoteCurrency'].forEach((id,index)=>{const select=document.getElementById(id);economies.forEach(e=>{const option=el('option',e.currency);option.value=e.currency;select.append(option);});select.selectedIndex=index;select.addEventListener('change',difference);});
  const sources=document.getElementById('meetingSources');economies.forEach(e=>{const card=el('article',undefined,'macro-card');card.append(el('span',e.currency,'macro-eyebrow'),el('h2',e.bank),link('Official schedule and decisions ↗︎',e.calendar));sources.append(card);});
 }
 if(compareYears){
  yearMetric.replaceChildren(...metrics.map(([code,name])=>option(code,name)));
  yearMetric.addEventListener('change',()=>{yearLost=false;updateComparisonYears(false);});
  yearChoice.addEventListener('change',()=>{yearLost=false;showYearComparison();});
  yearDownload?.addEventListener('click',downloadYearComparison);
 }
 load();
})();
