const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {isPublicSitePath}=require('./public-site-files.cjs');
const root=path.resolve(__dirname,'..'),base='https://www.fynxfinanceworld.com';
// Public URLs are extensionless; source documents intentionally remain .html files.
const pageFile=url=>url.endsWith('/')?url.slice(1)+'index.html':url.slice(1)+'.html';
const inventory=JSON.parse(fs.readFileSync(path.join(root,'assets/resource-index.json'),'utf8'));
const sitemap=new Set(['sitemap.xml','intelligence/sitemap.xml'].flatMap(file=>[...fs.readFileSync(path.join(root,file),'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1])));
for(const url of sitemap){const pathname=new URL(url).pathname;assert(!pathname.endsWith('.html'),'Legacy URL in sitemap: '+pathname);assert(isPublicSitePath(pageFile(pathname)),'Non-public source or fixture in sitemap: '+pathname);}
const library=new JSDOM(fs.readFileSync(path.join(root,'explore.html'),'utf8'),{url:base+'/explore'});
const directory=new JSDOM(fs.readFileSync(path.join(root,'directory.html'),'utf8'),{url:base+'/directory'});
assert.equal(new Set(inventory.map(e=>e.url)).size,inventory.length,'Duplicate resource URL');
// JSDOM neither executes scripts nor loads subresources here. All navigation,
// headings and resource-inventory assertions below must pass before translation initializes.
{
 const doc=directory.window.document;
 const scripts=[...doc.querySelectorAll('script')];
 assert(scripts.length<=1,'Light directory permits only optional site translation');
 for(const script of scripts){
  const src=new URL(script.getAttribute('src')||'',base+'/directory');
  assert.equal(src.origin,base,'Optional translation must load from this site');
  assert.equal(src.pathname,'/assets/js/site-translate.js','No other runtime or provider dependency is allowed');
  assert(src.searchParams.get('v'),'Optional translation must use its release version');
  assert.deepEqual([...src.searchParams.keys()],['v']);
  assert.equal(src.hash,'');
  assert.equal(script.getAttribute('data-site-translate'),'1');
  assert(script.defer,'Optional translation must not block native directory rendering');
  assert.equal(script.textContent.trim(),'','No inline directory initialization');
  assert(fs.existsSync(path.join(root,src.pathname.slice(1))),'Missing optional translation asset');
 }
 assert.equal(directory.window.FynxTranslate,undefined,'Directory checks must not rely on translation initialization');
 assert.equal(doc.querySelectorAll('iframe,embed,object,link[rel="stylesheet"],link[rel="modulepreload"],link[rel="preload"][as="script"]').length,0,'Native directory needs no widget, font or runtime dependency');
 assert.equal(doc.querySelectorAll('main [hidden],main [inert]').length,0,'Directory content must be available before initialization');
 for(const node of doc.querySelectorAll('*'))assert(![...node.attributes].some(a=>/^on/i.test(a.name)),'Directory must not require inline event handlers');
 for(const link of doc.querySelectorAll('a[href]')){
  assert.equal(link.origin,base,'Directory navigation must use native same-site links');
  assert(!link.hasAttribute('target'),'Directory navigation must use the same tab');
 }
 assert.match(doc.querySelector('header p').textContent,/works without JavaScript/);
}

// Native category jumps must work without scripts and target focusable headings.
{
 const doc=directory.window.document;
 const nav=doc.querySelector('main nav[aria-label="Resource categories"]');
 assert(nav,'Missing directory category navigation');
 assert.equal(nav.id,'directory-categories');
 assert.equal(nav.getAttribute('tabindex'),'-1');
 const sections=[...doc.querySelectorAll('main section')];
 const returns=[...doc.querySelectorAll('main a.directory-return')];
 assert.equal(returns.length,sections.length,'Each category must offer a return shortcut');
 sections.forEach(section=>{
  const back=section.querySelector('a.directory-return');
  assert(back && back.getAttribute('href')==='#'+nav.id,'Return must target category navigation');
  assert.equal(back.textContent,'Back to categories');
  assert.equal(back.previousElementSibling?.tagName,'UL');
  assert.equal(doc.getElementById(back.hash.slice(1)),nav);
 });
 assert(doc.querySelector('header nav[aria-label="Site navigation"]'),'Distinguish navigation landmarks');
 const jumps=[...nav.querySelectorAll('a[href]')];
 const headings=[...doc.querySelectorAll('main section h2')];
 assert.equal(jumps.length,6);
 assert.equal(jumps.length,headings.length);
 assert.equal(new Set(jumps.map(a=>a.getAttribute('href'))).size,jumps.length);
 jumps.forEach((a,i)=>{
  assert.equal(a.getAttribute('href'),'#'+headings[i].id);
  assert.equal(doc.getElementById(headings[i].id),headings[i]);
  assert.equal(headings[i].getAttribute('tabindex'),'-1');
  assert.equal(a.textContent,headings[i].textContent);
 });
}

// The not-found page can render for a deep URL, so recovery uses root-relative links.
{
 const notFound=new JSDOM(fs.readFileSync(path.join(root,'404.html'),'utf8'),{url:base+'/retired/path/'});
 const doc=notFound.window.document;
 const recovery=doc.querySelector('main nav[aria-label="Find your way"]');
 assert(recovery,'The not-found page must have recovery navigation');
 for(const target of ['/explore','/directory','/','/home','/calculator','/learn','/accessibility','/contact']){
  const link=recovery.querySelector(`a[href="${target}"]`);
  assert(link&&link.href===base+target,'Missing root-relative recovery link: '+target);
 }
 assert.equal(doc.querySelector('meta[name="robots"]').content,'noindex,follow');
 assert.equal(recovery.querySelector('a[href="/accessibility"]').textContent,'Connection help');
 assert.equal(recovery.querySelector('a[href="/contact"]').textContent,'Contact support');
 notFound.window.close();
}

// Contact recovery links must remain relevant when the article inventory changes.
{
 const contact=new JSDOM(fs.readFileSync(path.join(root,'contact.html'),'utf8'),{url:base+'/contact'});
 const doc=contact.window.document;
 const section=doc.querySelector('main section.resource-related[aria-label="Support resources"]');
 assert(section,'Contact must offer support resources');
 const targets=['/accessibility','/directory','/partners','/explore'];
 assert.deepEqual([...section.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')),targets);
 for(const target of targets)assert(fs.existsSync(path.join(root,pageFile(target))),'Missing support page: '+target);
 assert.equal(doc.querySelectorAll('main a[href^="mailto:"]').length,2,'Preserve both contact methods');
 contact.window.close();
}

// The public attribution page must be reachable without tabbing through site navigation.
{
 const sources=new JSDOM(fs.readFileSync(path.join(root,'data-sources.html'),'utf8'),{url:base+'/data-sources'});
 const doc=sources.window.document;
 const skip=doc.querySelector('body > a.sources-skip');
 assert(skip && doc.body.firstElementChild===skip,'Skip link must precede site navigation');
 assert.equal(skip.getAttribute('href'),'#sources-main');
 assert(doc.getElementById('sources-main')?.matches('main[tabindex="-1"]'),'Skip destination must accept focus');
 assert(doc.querySelector('header nav[aria-label="Main navigation"]'),'Distinguish the main navigation from breadcrumbs');
 const photos=[...doc.querySelectorAll('main section.content-card')].find(section=>section.querySelector('h2')?.textContent==='Photos');
 assert(photos,'Missing image attribution section');
 for(const url of ['https://commons.wikimedia.org/','https://unsplash.com/']){
  const link=photos.querySelector('a[href="'+url+'"]');
  assert(link && link.relList.contains('noopener'),'Missing safe provider link: '+url);
 }
 assert.match(photos.textContent,/not evidence of the specific event/);
 sources.window.close();
}

// Disclosure navigation must remain relevant and independent of rolling news articles.
for(const [file,targets] of [
 ['risk-disclosure.html',['/risk-management','/affiliate-disclosure','/contact','/explore']],
 ['affiliate-disclosure.html',['/risk-disclosure','/partners','/contact','/explore']]
]){
 const dom=new JSDOM(fs.readFileSync(path.join(root,file),'utf8'),{url:base+'/'+file});
 const doc=dom.window.document;
 const sections=doc.querySelectorAll('main section.resource-related');
 assert.equal(sections.length,1,'Expected one disclosure resource section: '+file);
 const links=[...sections[0].querySelectorAll('a[href]')];
 assert.deepEqual(links.map(a=>a.getAttribute('href')),targets,'Disclosure links must be stable: '+file);
 for(const link of links){
  assert(fs.existsSync(path.join(root,pageFile(link.getAttribute('href')))),'Missing disclosure resource: '+link.href);
  assert(link.querySelector('strong')?.textContent.trim(),'Missing resource title: '+link.href);
  assert(link.querySelector('span')?.textContent.trim(),'Missing resource description: '+link.href);
 }
 dom.window.close();
}

// The forex release-risk practice should survive generation and open the
// same-origin public calendar without preselecting an announcement.
{
 const file='learn/lessons/forex/news-event-risk-control.html';
 const lesson=new JSDOM(fs.readFileSync(path.join(root,file),'utf8'),{url:base+'/'+file});
 const doc=lesson.window.document;
 const route=doc.querySelector('.lesson-article .lesson-toc a[href="#check-release-time"]');
 const section=doc.getElementById('check-release-time');
 assert(route&&section,'The forex lesson should expose its release-time practice');
 const eventCost=doc.getElementById('ecBox');
 assert(eventCost?.matches('form.lesson-tool'),'Preserve the release-cost calculator');
 assert.equal(eventCost.previousElementSibling.id,'example');
 assert.equal(section.previousElementSibling,eventCost);
 assert(doc.querySelector('.lesson-article .lesson-toc a[href="#ecBox"]'),'The calculator must remain reachable from the lesson contents');
 assert.equal(section.nextElementSibling.id,'practice');
 const [link]=section.querySelectorAll('a[href]');
 assert.equal(section.querySelectorAll('a[href]').length,1);
 assert.equal(link.getAttribute('href'),'/tools/economic-calendar');
 assert.equal(link.origin,base);
 assert.equal(link.search+link.hash,'');
 assert(!link.hasAttribute('target')&&!link.hasAttribute('onclick'),'Use native same-tab navigation');
 assert(fs.existsSync(path.join(root,pageFile(link.pathname))),'The public calendar destination is missing');
 assert.match(section.textContent,/missing or tentative, confirm it with the official source/);
 lesson.window.close();
}

const links=new Set([...library.window.document.querySelectorAll('a[href]')].map(a=>a.pathname));
const plainLinks=new Set([...directory.window.document.querySelectorAll('a[href]')].map(a=>a.pathname));
// The no-script directory must outlive the rolling article inventory.
assert.deepEqual([...plainLinks].filter(url=>url.startsWith('/intelligence/')).sort(),[
 '/intelligence/','/intelligence/method'
], 'Lightweight directory must link to the current Intelligence hub, not article snapshots');
assert.match(directory.window.document.querySelector('main a[href="/intelligence/"]').textContent,/browse all current stories/i);

let lessons=0,tools=0;
for(const entry of inventory){
 assert(links.has(entry.url),'Resource missing from initial library HTML: '+entry.url);
 if(!/^\/intelligence\/[^/]+\/(?:index\.html)?$/.test(entry.url)){
  const directoryURL=entry.url==='/intelligence/index.html'?'/intelligence/':entry.url;
  assert(plainLinks.has(directoryURL),'Resource missing from lightweight directory: '+directoryURL);
 }
 assert(!/[?#]/.test(entry.url),'Query or fragment used as a resource identity');
 assert(!entry.url.endsWith('.html'),'Legacy URL in resource index: '+entry.url);
 const file=pageFile(entry.url);
 const dom=new JSDOM(fs.readFileSync(path.join(root,file),'utf8'),{url:base+entry.url});const doc=dom.window.document;
 // Personal-workflow links remain discoverable to visitors but are excluded from search indexing.
 const noindex=doc.querySelector('meta[name=robots]')?.content.includes('noindex');
 const canonical=doc.querySelector('link[rel=canonical]')?.href;
 if(noindex || canonical!==base+entry.url) assert(!sitemap.has(base+entry.url),'Non-indexable resource in sitemap: '+entry.url);
 else assert(sitemap.has(base+entry.url),'Public resource missing from sitemap: '+entry.url);
 assert(doc.querySelector('a[href="/explore"]'),'Missing return path: '+entry.url);
 if(['/risk-management','/trading-psychology'].includes(entry.url)){
  const backLink=doc.querySelector('.footer-cta a[href="#top"]');
  assert(backLink && !backLink.hasAttribute('onclick'),'Back to Top must use native fragment navigation: '+entry.url);
  const top=doc.getElementById('top');
  assert(top?.matches('header.site-resource-header[tabindex="-1"]'),'Back to Top must target a focusable header: '+entry.url);
 }
 if(entry.url.startsWith('/learn/lessons/')){
  lessons++;assert(doc.querySelector('.lesson-article').textContent.split(/\s+/).length>=170,'Incomplete lesson: '+entry.url);
  for(const selector of ['#section-1','#section-2','#example','#practice','.lesson-source a','.lesson-sequence a'])assert(doc.querySelector(selector),'Missing lesson section: '+entry.url+' '+selector);
 }
 if(entry.url.startsWith('/tools/')){tools++;assert(doc.querySelector('.tool-explainer'),'Missing tool guide: '+entry.url);}
 for(const script of doc.querySelectorAll('script[type="application/ld+json"]'))JSON.parse(script.textContent);
 dom.window.close();
}
const template=fs.readFileSync(path.join(root,'learn/forex-howto.html'),'utf8');
const topicPage=new JSDOM(template,{url:base+'/learn/forex-howto?topic=stocks&section=quizzes',runScripts:'outside-only'});
topicPage.window.FynxPreferences={getItem:()=>null,setItem:()=>{}};
for(const s of topicPage.window.document.querySelectorAll('script:not([src])'))if(!s.type)topicPage.window.eval(s.textContent);
assert.match(topicPage.window.document.querySelector('h1').textContent,/Forex/);
assert(topicPage.window.document.querySelector('a[href*="/learn/lessons/forex/"]'),'Lesson links removed after JS');
assert(!sitemap.has(base+'/home'));assert(!sitemap.has(base+'/learn/topic'));assert(!sitemap.has(base+'/tools/profit-loss'));
topicPage.window.close();library.window.close();directory.window.close();
console.log(`Discovery verified: ${inventory.length} linked resources, ${lessons} substantive lessons, ${tools} explained tools; static content, structured data, canonical topic identity and private-page exclusion passed.`);
