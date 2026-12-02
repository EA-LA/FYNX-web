'use strict';
// Activation requires verified permission for this automatic editorial use,
// production approval and a backend-only credential. A key alone is insufficient.
const HOUR=3600000;
const subjects=[
  {test:/\b(bitcoin|BTC(?:USD)?)\b/i,query:'bitcoin',words:/bitcoin|cryptocurrency/i},
  {test:/\b(ethereum|ETH(?:USD)?)\b/i,query:'ethereum cryptocurrency',words:/ethereum|cryptocurrency/i},
  {test:/\b(oil|crude|OPEC|refiner(?:y|ies)|petroleum)\b/i,query:'oil refinery infrastructure',words:/oil|refiner|petroleum|pumpjack/i},
  {test:/\b(Federal Reserve|ECB|central bank|Bank of England|Bank of Japan|interest rates?|monetary policy)\b/i,query:'central bank building',words:/bank|financial institution/i},
  {test:/\b(semiconductor|Nvidia|chips?|chipmaker)\b/i,query:'semiconductor computer chip',words:/chip|semiconductor|circuit|processor/i},
  {test:/\b(artificial intelligence|technology|software|cybersecurity|data cent(?:er|re))\b/i,query:'computer technology',words:/computer|technology|server|circuit/i},
  {test:/\b(stocks?|equities|Nasdaq|Wall Street|stock exchange|S&P 500)\b/i,query:'stock exchange financial markets',words:/stock|exchange|financial|trading/i},
  {test:/\b(banking|banks?|inflation|economy|economic)\b/i,query:'banking financial district',words:/bank|financial|finance/i}
];
function subjectFor(row){const text=String(row.title||'')+' '+String(row.summary||'');return subjects.find(x=>x.test.test(text));}
function photoURL(value){try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='images.unsplash.com'&&!url.username&&!url.password&&!url.port&&url.searchParams.get('ixid')?url.href:null;}catch{return null;}}
function attributionURL(value){try{const url=new URL(value);if(url.protocol!=='https:'||url.hostname!=='unsplash.com'||url.username||url.password||url.port)return null;url.searchParams.set('utm_source','fynx');url.searchParams.set('utm_medium','referral');return url.href;}catch{return null;}}
function createService({env=process.env,request=global.fetch,clock=()=>Date.now()}={}){
  const cache=new Map(),pending=new Map();let retryAt=0;
  function enabled(){return env.FYNX_UNSPLASH_APPROVED_USE==='true'&&env.FYNX_UNSPLASH_PRODUCTION_APPROVED==='true'&&typeof env.UNSPLASH_ACCESS_KEY==='string'&&!!env.UNSPLASH_ACCESS_KEY.trim();}
  async function api(url,deadlineAt=Infinity){
    const target=new URL(url);if(target.protocol!=='https:'||target.hostname!=='api.unsplash.com'||target.username||target.password||target.port)throw new Error('Invalid Unsplash endpoint');
    if(Date.now()>=deadlineAt)throw new Error('timeout');
    const reply=await request(target.href,{redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(2500,deadlineAt-Date.now()))),headers:{Authorization:'Client-ID '+env.UNSPLASH_ACCESS_KEY,'Accept-Version':'v1',Accept:'application/json'}});
    if(reply.status===429||reply.headers?.get?.('x-ratelimit-remaining')==='0')retryAt=clock()+HOUR;
    if(!reply.ok)throw new Error(reply.status===429?'rate_limited':'unavailable');
    const body=await reply.text();if(Buffer.byteLength(body)>300000)throw new Error('Oversized Unsplash metadata');return JSON.parse(body);
  }
  async function resolve(row,{previous,timeoutMs=5000}={}){
    const deadlineAt=Date.now()+Math.max(1,Math.min(5000,timeoutMs));
    if(!enabled())return {error:'unsplash_not_configured'};
    const subject=subjectFor(row);if(!subject)return {error:'unsplash_no_relevant_subject'};
    if(clock()<retryAt)return {error:'unsplash_rate_limited'};
    const key=subject.query;
    try{
      let results=cache.get(key);
      if(!results||results.until<=clock()){
        if(!pending.has(key))pending.set(key,api('https://api.unsplash.com/search/photos?'+new URLSearchParams({query:key,orientation:'landscape',content_filter:'high',per_page:'10'}),deadlineAt).then(data=>{const value={until:clock()+6*HOUR,photos:Array.isArray(data.results)?data.results:[]};cache.set(key,value);while(cache.size>40)cache.delete(cache.keys().next().value);return value;}).finally(()=>pending.delete(key)));
        results=await pending.get(key);
      }
      const photo=results.photos.find(p=>subject.words.test([p.description,p.alt_description,...(p.tags||[]).map(t=>t.title)].filter(Boolean).join(' '))&&photoURL(p.urls?.regular)&&p.width>=600&&p.height>=300&&attributionURL(p.user?.links?.html)&&typeof p.user?.name==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(p.id));
      if(!photo)return {error:'unsplash_no_relevant_photo'};
      // This event represents selecting the photo for this article, not every
      // CDN view. Reusing its existing persisted selection does not repeat it.
      if(previous?.photoID!==photo.id){
        const download=new URL(photo.links?.download_location);
        if(download.protocol!=='https:'||download.hostname!=='api.unsplash.com'||download.pathname!=='/photos/'+photo.id+'/download')throw new Error('Invalid download tracking endpoint');
        await api(download.href,deadlineAt);
      }
      return {url:photoURL(photo.urls.regular),width:photo.width,height:photo.height,photoID:photo.id,credit:photo.user.name.slice(0,120),photographerURL:attributionURL(photo.user.links.html),providerURL:attributionURL('https://unsplash.com'),kind:'illustrative',provider:'unsplash'};
    }catch(error){return {error:clock()<retryAt?'unsplash_rate_limited':'unsplash_unavailable'};}
  }
  return {resolve,enabled};
}
module.exports={createService,...createService(),_test:{subjectFor,photoURL,attributionURL}};
