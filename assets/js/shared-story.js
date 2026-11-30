const $=id=>document.getElementById(id), id=new URLSearchParams(location.search).get('id');
let current=null,shared=null,version=0;
const safe=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&u.hostname.includes('.')&&!u.hostname.includes(':')&&!/^[\d.]+$/.test(u.hostname)&&!/\.(local|localhost|internal)$/.test(u.hostname)?u.href:null;}catch{return null;}};
const clean=(value,max=4000)=>typeof value==='string'?value.trim().slice(0,max):'';
const date=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'Time unavailable';
const storyURL=()=>new URL('/intelligence/story.html?id='+id,location.origin).href;
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
function valid(story){const now=Date.now(),published=Date.parse(story?.publishedAt),updated=Date.parse(story?.updatedAt),expires=Date.parse(story?.contentExpiresAt);return story?.kind==='story'&&story.id===id&&/^[a-f0-9]{64}$/.test(story.id)&&typeof story.title==='string'&&story.title.length<=600&&clean(story.title,600)&&typeof story.summary==='string'&&story.summary.length<=4000&&clean(story.summary)&&published>0&&published<=now+300000&&updated>=published&&updated<=now+300000&&expires>now&&expires>updated&&Date.parse(story.expiresAt)>=expires&&Array.isArray(story.sources)&&story.sources.length>0&&story.sources.length<=20&&story.sources.every(x=>clean(x.name,180)&&safe(x.url))&&Array.isArray(story.facts)&&story.facts.length<=20&&story.facts.every(x=>clean(x.text,2000)&&story.sources.some(s=>s.url===x.sourceURL));}
function section(title,paragraphs){const rows=paragraphs.filter(Boolean);if(!rows.length)return;const section=node('section');section.append(node('h2',title));for(const row of rows)section.append(node('p',row));$('content').append(section);}
function existingRecord(){return shared?[...shared.sync.rows.values()].find(r=>!r.deleted&&r.domain==='readingRecords'&&r.data?.intelligenceStoryID===id):null;}
async function paintSave(){if(!current)return;$('save').disabled=!shared;const stamp=++version;if(!shared)return;const key=existingRecord()?.id||await shared.storyID(current.sources[0].url);if(stamp!==version)return;const saved=!!shared.accountData('readingRecords',key)?.saved;$('save').textContent=saved?'Saved story':'Save story';$('save').setAttribute('aria-pressed',String(saved));}
function render(response){const story=response.story;if(!valid(story))throw Error('This exact story could not be verified.');current=story;$('headline').textContent=story.title;document.title=story.title+' | FYNX Intelligence';$('metadata').textContent=story.sources.map(x=>x.name).join(' · ')+' · '+date(story.publishedAt);$('content').replaceChildren();section('The brief',[clean(story.summary)]);if(story.whatHappened!==story.summary)section('What happened',[clean(story.whatHappened,6000)]);section('Key facts',story.facts.map(x=>clean(x.text,2000)));section('Why it matters',[clean(story.whyItMatters)]);section('Analysis',(Array.isArray(story.analysis)?story.analysis:[]).slice(0,6).map(x=>clean(x,2000)));$('sources').replaceChildren();for(const source of story.sources){const li=node('li'),a=node('a',source.name);a.href=safe(source.url);a.target='_blank';a.rel='noopener noreferrer';li.append(a);$('sources').append(li);}$('related').replaceChildren();const seen=new Set([id]);for(const item of (Array.isArray(response.related)?response.related:[])){if(!item||typeof item.id!=='string'||!/^[a-f0-9]{64}$/.test(item.id)||seen.has(item.id)||!clean(item.title,600))continue;seen.add(item.id);const a=node('a',item.title);a.href='/intelligence/story.html?id='+item.id;$('related').append(a);if(seen.size===6)break;}$('related-section').hidden=!$('related').childElementCount;$('app-link').href='fynx://intelligence/'+id;$('story').hidden=false;$('retry').hidden=true;$('status').textContent='Updated '+date(story.updatedAt)+' · '+(story.verification==='confirmed'?'Source-confirmed reporting':'Developing reporting');paintSave();}
let loading=false;
async function fetchStory(){
  const controller=typeof AbortController==='function'?new AbortController():null;
  let timer;
  try{
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('The story request timed out. Try again.'));controller?.abort();},15000);});
    const request=(async()=>{
      const response=await fetch('https://us-central1-fynx-c7a28.cloudfunctions.net/fynxIntelligencePublicStory?id='+id,{...(controller?{signal:controller.signal}:{}),credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error(response.status===404?'This exact story is no longer available.':'The story could not be loaded. Try again.');
      const raw=await response.text();
      if(raw.length>180000)throw Error('This story response could not be verified.');
      return JSON.parse(raw);
    })();
    return await Promise.race([request,deadline]);
  }finally{clearTimeout(timer);}
}
async function load(){
  if(!/^[a-f0-9]{64}$/.test(id||'')){$('status').textContent='This address does not identify a FYNX story.';return;}
  if(loading)return;
  loading=true;
  $('retry').disabled=true;
  $('status').textContent='Opening this story…';
  try{render(await fetchStory());}
  catch(error){if(current&&!valid(current)){current=null;$('story').hidden=true;$('content').replaceChildren();}$('status').textContent=error.message;$('retry').hidden=false;}
  finally{loading=false;$('retry').disabled=false;}
}
$('retry').onclick=load;$('share').onclick=async()=>{try{if(navigator.share)await navigator.share({title:current.title,url:storyURL()});else{await navigator.clipboard.writeText(storyURL());$('action-status').textContent='Story link copied.';}}catch(error){if(error.name!=='AbortError')$('action-status').textContent='Share this page’s address: '+storyURL();}};
$('save').disabled=true;$('save').onclick=async()=>{if(!current||!shared)return;if(!shared.sync.uid){location.href='/auth/login.html?returnTo='+encodeURIComponent(location.pathname+location.search);return;}$('save').disabled=true;try{const existing=existingRecord(),source=existing&&safe(existing.data.url)?{url:existing.data.url,name:existing.data.source||current.sources[0].name}:current.sources[0],key=existing?.id||await shared.storyID(source.url),saved=!!shared.accountData('readingRecords',key)?.saved;await shared.save('readingRecords',key,{id:key,intelligenceStoryID:id,title:current.title,url:source.url,source:source.name,publishedAt:current.publishedAt,readerUrl:'/intelligence/story.html?id='+id,saved:!saved});$('action-status').textContent=saved?'Removed from saved stories.':'Story saved to your FYNX account.';}catch(error){$('action-status').textContent=error.message;}finally{paintSave();}};
import('./account-sync.js?v=20261115-intelligence-1').then(api=>{shared=api;api.subscribe(paintSave);}).catch(()=>{$('action-status').textContent='Account saving is temporarily unavailable.';});
setInterval(()=>{if(current&&!valid(current)){current=null;$('story').hidden=true;$('content').replaceChildren();$('status').textContent='This story needs to be refreshed.';$('retry').hidden=false;}},30000);
load();
