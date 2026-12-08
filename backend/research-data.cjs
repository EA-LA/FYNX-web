'use strict';
const C=require('./research-core.cjs'),E=require('./earnings-core.cjs'),F=require('./filings-core.cjs'),K=require('./investor-kit-core.cjs');
const SEC_AGENT='FYNX Finance World Research https://www.fynxfinanceworld.com/contact.html';

function createResearchService({fetcher=fetch,now=()=>Date.now()}={}) {
  const cache=new Map(),pending=new Map();let secTail=Promise.resolve(),lastSEC=0,secPause=0;
  async function body(url,limit=12000000,accept='application/json',extra={}) {
    const sec=url.startsWith('https://data.sec.gov/')||url.startsWith('https://www.sec.gov/');
    if(sec) {
      if(now()<secPause)throw Error('SEC requested a pause. Please retry in a minute.');
      const turn=secTail.then(async()=>{const delay=Math.max(0,550-(now()-lastSEC));if(delay)await new Promise(resolve=>setTimeout(resolve,delay));lastSEC=now();});
      secTail=turn.catch(()=>{});await turn;
    }
    const response=await fetcher(url,{signal:AbortSignal.timeout(14000),headers:{Accept:accept,'User-Agent':sec?SEC_AGENT:'FYNX-FinanceWorld/1.0',...extra}});
    if(!response.ok){if(sec&&[403,429].includes(response.status))secPause=now()+60000;throw Error(sec?'SEC data is temporarily unavailable. Try again later or open SEC directly.':'Market data is temporarily unavailable. Try again later.');}
    if(Number(response.headers.get('content-length'))>limit)throw Error('Source response is too large.');
    let text;
    if(response.body?.getReader) {
      const reader=response.body.getReader(),decoder=new TextDecoder();let size=0;const parts=[];
      try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('Source response is too large.');parts.push(decoder.decode(value,{stream:true}));}parts.push(decoder.decode());text=parts.join('');}finally{await reader.cancel();}
    }else{text=await response.text();if(Buffer.byteLength(text)>limit)throw Error('Source response is too large.');}
    return text;
  }
  const json=async(url,limit,accept,extra)=>JSON.parse(await body(url,limit,accept,extra));
  async function cached(key,ttl,load) {
    const old=cache.get(key);if(old&&now()-old.at<ttl)return old.data;
    if(pending.has(key))return pending.get(key);
    if(pending.size>=12)throw Error('The research service is busy. Please retry shortly.');
    const task=(async()=>{
      try {const data=await load();cache.delete(key);cache.set(key,{at:now(),data});while(cache.size>128)cache.delete(cache.keys().next().value);return data;}
      finally{pending.delete(key);}
    })();pending.set(key,task);return task;
  }
  const chart=(symbol,range,interval)=>json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`,5000000);
  function chartResult(payload,symbol) {
    const r=payload?.chart?.result?.[0];
    if(payload?.chart?.error||r?.meta?.symbol?.toUpperCase()!==symbol.toUpperCase())throw Error('The provider returned an unexpected instrument.');
    return r;
  }
  async function quote(symbol) {
    return cached('quote:'+symbol,45000,async()=>{
      const asset=C.symbolMap[symbol];let result;
      if(asset.group==='Crypto') {
        const [ticker,stats]=await Promise.all([json(`https://api.exchange.coinbase.com/products/${symbol}/ticker`,30000),json(`https://api.exchange.coinbase.com/products/${symbol}/stats`,30000)]);
        const price=Number(ticker.price),open=Number(stats.open);
        result={symbol,price,currency:'USD',asOf:ticker.time,changePercent:open>0?(price/open-1)*100:null,source:'Coinbase Exchange',sourceURL:`https://www.coinbase.com/price/${({BTC:'bitcoin',ETH:'ethereum',SOL:'solana',LTC:'litecoin'})[symbol.split('-')[0]]}`,basis:'24 hours'};
      }else {
        const r=chartResult(await chart(symbol,'5d','1d'),symbol),m=r.meta;
        // chartPreviousClose for a 5d request is the start-of-window close. Use the last
        // completed daily close for the actual latest session percentage instead.
        const timestamps=r.timestamp||[],closes=r.indicators?.quote?.[0]?.close||[];
        let reference=null;
        const zone=m.exchangeTimezoneName||'UTC';
        const localDate=t=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t*1000));
        const quoteDate=localDate(m.regularMarketTime);
        for(let i=timestamps.length-1;i>=0;i--)if(localDate(timestamps[i])<quoteDate && C.finite(closes[i])&&closes[i]>0){reference=closes[i];break;}
        if(reference===null&&C.finite(m.previousClose))reference=m.previousClose;
        result={symbol,price:m.regularMarketPrice,currency:m.currency,asOf:new Date(m.regularMarketTime*1000).toISOString(),changePercent:reference>0?(m.regularMarketPrice/reference-1)*100:null,source:'Yahoo Finance',sourceURL:`https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`,basis:'Previous session',delayed:true};
      }
      if(!C.usableQuote(result,now())||typeof result.currency!=='string'||!/^[A-Z]{3}$/.test(result.currency)||result.changePercent!==null&&!C.finite(result.changePercent))throw Error('No recent, validated quote is available.');
      return {...result,fetchedAt:new Date(now()).toISOString()};
    });
  }
  async function history(symbol) {
    return cached('history:'+symbol,6*3600000,async()=>{
      const r=chartResult(await chart(symbol,'2y','1d'),symbol),m=r.meta;
      if(m.currency!=='USD')throw Error('Strategy Lab supports USD history only.');
      const times=r.timestamp,ohlc=r.indicators?.quote?.[0],adjusted=r.indicators?.adjclose?.[0]?.adjclose;
      if(!Array.isArray(times)||!ohlc||!Array.isArray(adjusted)||times.length!==adjusted.length||!['open','high','low','close'].every(k=>Array.isArray(ohlc[k])&&ohlc[k].length===times.length))throw Error('Adjusted daily history is unavailable.');
      const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:m.exchangeTimezoneName||'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
      const today=formatter.format(new Date(now())),bars=[];let omitted=0;
      for(let i=0;i<times.length;i++) {
        if(!C.finite(times[i])){omitted++;continue;}
        const date=formatter.format(new Date(times[i]*1000));
        if(date>=today){omitted++;continue;}
        if(!['open','high','low','close'].every(k=>C.finite(ohlc[k][i])&&ohlc[k][i]>0)||!C.finite(adjusted[i])||adjusted[i]<=0){omitted++;continue;}
        const ratio=adjusted[i]/ohlc.close[i];
        bars.push({date,open:ohlc.open[i]*ratio,high:ohlc.high[i]*ratio,low:ohlc.low[i]*ratio,close:adjusted[i]});
      }
      C.validateBars(bars,now());
      return {symbol,currency:'USD',bars,omitted,adjusted:true,source:'Yahoo Finance',sourceURL:`https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/history/`,fetchedAt:new Date(now()).toISOString()};
    });
  }
  async function query(params) {
    const action=params.action;
    if(action==='directory')return cached('directory',86400000,async()=>({companies:C.directory(await json('https://www.sec.gov/files/company_tickers.json',5000000)),fetchedAt:new Date(now()).toISOString(),source:'SEC EDGAR'}));
    if(action==='financials') {
      if(!/^\d{1,10}$/.test(String(params.cik))||Number(params.cik)<1)throw Object.assign(Error('Choose a valid SEC company.'),{status:400});
      const cik=Number(params.cik);
      return cached('facts:'+cik,12*3600000,async()=>C.parseFinancials(await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10,'0')}.json`),cik,now()));
    }
    if(action==='earnings') {
      if(!/^\d{1,10}$/.test(String(params.cik))||Number(params.cik)<1)throw Object.assign(Error('Choose a valid SEC company.'),{status:400});
      const cik=Number(params.cik),pad=String(cik).padStart(10,'0'),symbol=/^[A-Z][A-Z.\-]{0,9}$/.test(String(params.symbol||''))?String(params.symbol):'';
      return cached('earnings:'+cik+':'+symbol,12*3600000,async()=>{
        const sub=await json(`https://data.sec.gov/submissions/CIK${pad}.json`,8000000),releases=E.earningsReleases(sub,8);
        let eps=[];try{eps=E.quarterlyEPS(await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad}.json`));}catch(_){}
        for(const r of releases) {
          r.eps=E.matchEPS(eps,r.filed);r.tone=null;
          try {
            const base=`https://www.sec.gov/Archives/edgar/data/${cik}/${r.accession.replace(/-/g,'')}/`,doc=E.pickExhibit(await json(base+'index.json',300000),r.primary);
            if(doc&&/^[\w.\-]+$/.test(doc))r.tone=E.releaseTone(E.htmlToText(await body(base+doc,4000000,'text/html,text/plain')));
          }catch(_){}
          delete r.primary;
        }
        // consensus surprises are a bonus: the release history stands without them
        let surprises=[];
        if(symbol)try{surprises=E.parseSurprises(await json(`https://api.nasdaq.com/api/company/${encodeURIComponent(symbol)}/earnings-surprise`,400000,'application/json, text/plain, */*',{'Accept-Language':'en-US,en;q=0.9',Origin:'https://www.nasdaq.com',Referer:'https://www.nasdaq.com/'}));}catch(_){}
        return {cik,name:String(sub.name||'').slice(0,120),releases,surprises,source:'SEC EDGAR (8-K Item 2.02 releases, XBRL EPS)'+(surprises.length?'; Nasdaq consensus':''),fetchedAt:new Date(now()).toISOString()};
      });
    }
    if(action==='filings') {
      if(!/^\d{1,10}$/.test(String(params.cik))||Number(params.cik)<1)throw Object.assign(Error('Choose a valid SEC company.'),{status:400});
      const cik=Number(params.cik);
      return cached('filings:'+cik,3600000,async()=>({...F.recentFilings(await json(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10,'0')}.json`,8000000),cik),source:'SEC EDGAR submissions',fetchedAt:new Date(now()).toISOString()}));
    }
    if(action==='macro') {
      // FRED public CSV download (no key). Ten years of monthly data plus one year to compute year-over-year inflation.
      return cached('macro',3*3600000,async()=>{
        const since=new Date(now()-10*365.25*86400000).toISOString().slice(0,10),from=new Date(now()-11.2*365.25*86400000).toISOString().slice(0,10);
        const series=await Promise.all(K.FRED_SERIES.map(async d=>K.macroSeries(d,K.parseFredCsv(await body(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${d.id}&cosd=${from}`,3000000,'text/csv,text/plain'),d.id),since)));
        return {series,story:K.macroStory(series),source:'FRED, Federal Reserve Bank of St. Louis (BLS CPI and unemployment, Federal Reserve H.15)',sourceURL:'https://fred.stlouisfed.org/',fetchedAt:new Date(now()).toISOString()};
      });
    }
    if(action==='quarters') {
      if(!/^\d{1,10}$/.test(String(params.cik))||Number(params.cik)<1)throw Object.assign(Error('Choose a valid SEC company.'),{status:400});
      const cik=Number(params.cik);
      return cached('quarters:'+cik,12*3600000,async()=>{const facts=await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10,'0')}.json`);return {cik,name:String(facts.entityName||'').slice(0,120),revenue:K.quarterlyRevenue(facts).slice(-24),source:'SEC EDGAR XBRL (10-Q and 10-K; Q4 = full year minus nine months)',fetchedAt:new Date(now()).toISOString()};});
    }
    if(action==='risks') {
      if(!/^\d{1,10}$/.test(String(params.cik))||Number(params.cik)<1)throw Object.assign(Error('Choose a valid SEC company.'),{status:400});
      const cik=Number(params.cik),pad=String(cik).padStart(10,'0');
      return cached('risks:'+cik,24*3600000,async()=>{
        const sub=await json(`https://data.sec.gov/submissions/CIK${pad}.json`,8000000),reports=K.annualReports(sub,2);
        if(reports.length<2)throw Object.assign(Error('This company has fewer than two annual reports on EDGAR.'),{status:400});
        const url=r=>`https://www.sec.gov/Archives/edgar/data/${cik}/${r.accession.replace(/-/g,'')}/${r.doc}`;
        const [latest,previous]=await Promise.all(reports.map(async r=>K.riskSection(K.htmlToLines(await body(url(r),15000000,'text/html,text/plain')))));
        if(!latest||!previous)throw Error('Item 1A (Risk Factors) could not be located in both annual reports.');
        return {cik,name:String(sub.name||'').slice(0,120),latest:{...reports[0],url:url(reports[0])},previous:{...reports[1],url:url(reports[1])},diff:K.diffRisks(previous,latest),topics:K.TOPIC_NAMES,
          source:'SEC EDGAR annual reports, Item 1A. FYNX compares paragraphs and labels topics; company text is not reproduced.',fetchedAt:new Date(now()).toISOString()};
      });
    }
    if(action==='rivals') {
      if(!/^\d{1,10}$/.test(String(params.cik))||Number(params.cik)<1)throw Object.assign(Error('Choose a valid SEC company.'),{status:400});
      const cik=Number(params.cik),pad=String(cik).padStart(10,'0');
      return cached('rivals:'+cik,12*3600000,async()=>{
        const sub=await json(`https://data.sec.gov/submissions/CIK${pad}.json`,8000000),sic=String(sub.sic||'');
        if(!/^\d{4}$/.test(sic))throw Object.assign(Error('SEC has no industry code for this company.'),{status:400});
        const industry=await cached('sic:'+sic,24*3600000,async()=>{const all=[];for(let k=0;k<8;k++){const page=K.parseSicList(await body(`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&SIC=${sic}&type=10-K&owner=include&count=100&start=${k*100}`,3000000,'text/html'));all.push(...page);if(page.length<100)break;}return all;});
        const tickers=await cached('tickers-exchange',24*3600000,async()=>K.tickerIndex(await json('https://www.sec.gov/files/company_tickers_exchange.json',8000000)));
        let shares=new Map();for(const fr of K.recentFrames(now(),3)){try{shares=await cached('frame-shares:'+fr,24*3600000,async()=>K.frameIndex(await json(`https://data.sec.gov/api/xbrl/frames/dei/EntityCommonStockSharesOutstanding/shares/${fr}.json`,30000000)));if(shares.size>1000)break;}catch(_){}}
        const y=new Date(now()).getUTCFullYear()-1,revenue=new Map();
        for(const tag of ['Revenues','RevenueFromContractWithCustomerExcludingAssessedTax']){try{const m=await cached(`frame-rev:${tag}:${y}`,24*3600000,async()=>K.frameIndex(await json(`https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/USD/CY${y}.json`,30000000)));for(const [k,v] of m)if(!revenue.has(k))revenue.set(k,v);}catch(_){}}
        const seen=new Set(industry.map(c=>c.cik));if(!seen.has(cik))industry.push({cik,name:String(sub.name||'')});
        const listed=industry.map(c=>({...c,...(tickers.get(c.cik)||{})})).filter(c=>c.symbol);
        const prices={};
        for(let i=0;i<listed.length;i+=20){const batch=listed.slice(i,i+20).map(c=>c.symbol.replace('.','-'));try{Object.assign(prices,K.sparkCloses(await json(`https://query1.finance.yahoo.com/v8/finance/spark?symbols=${batch.map(encodeURIComponent).join(',')}&range=5d&interval=1d`,2000000)));}catch(_){}}
        const rows=listed.map(c=>{const px=prices[c.symbol.replace('.','-')],sh=shares.get(c.cik)?.val,cap=C.finite(px)&&C.finite(sh)?px*sh:null,rev=revenue.get(c.cik)?.val??null;return {cik:c.cik,symbol:c.symbol,name:c.name,exchange:c.exchange,price:C.finite(px)?px:null,cap,revenue:rev,size:K.sizeOf(cap)};})
          .sort((a,b)=>(b.cap??-1)-(a.cap??-1)||(b.revenue??-1)-(a.revenue??-1));
        const self=rows.find(r=>r.cik===cik)||{cik,name:String(sub.name||''),cap:null,revenue:revenue.get(cik)?.val??null};
        return {cik,name:String(sub.name||'').slice(0,120),sic,industry:String(sub.sicDescription||'').slice(0,120),total:industry.length,listed:rows.length,self,companies:rows,closest:K.closestRivals(self,rows,10),sizes:K.SIZES.map(([id,label])=>({id,label})),
          source:'SEC EDGAR (SIC industry list, listed tickers, XBRL shares outstanding and revenue frames); Yahoo Finance last close',fetchedAt:new Date(now()).toISOString()};
      });
    }
    if(action==='history') {
      if(!C.symbolMap[params.symbol]||C.symbolMap[params.symbol].group==='FX')throw Object.assign(Error('Choose a supported USD instrument.'),{status:400});
      return history(params.symbol);
    }
    if(action==='quotes') {
      const symbols=[...new Set(String(params.symbols||'').split(','))];
      if(!symbols.length||symbols.length>40||symbols.some(s=>!C.symbolMap[s]))throw Object.assign(Error('Choose 1–40 supported instruments.'),{status:400});
      const quotes={},errors={};let cursor=0;
      await Promise.all(Array.from({length:Math.min(4,symbols.length)},async()=>{
        while(cursor<symbols.length){const symbol=symbols[cursor++];try{quotes[symbol]=await quote(symbol);}catch(error){errors[symbol]=error.message;}}
      }));
      return {quotes,errors,fetchedAt:new Date(now()).toISOString()};
    }
    throw Object.assign(Error('Choose a supported research action.'),{status:400});
  }
  return {query};
}
module.exports={createResearchService};
