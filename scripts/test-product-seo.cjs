'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const {products,catalogStrategies}=require('../content/product-seo.cjs');
const {inspect,metadataFor,SITE}=require('./build-site-metadata.cjs');
const {canonicalPath}=require('./url-routing.cjs');
const {transform}=require('./build-product-seo.cjs');
const root=path.resolve(__dirname,'..');
test('all 59 catalog entries have an explicit discovery strategy without exposing private work',()=>{
 assert.equal(catalogStrategies.length,59);assert.equal(new Set(catalogStrategies.map(p=>p.name)).size,59);
 for(const p of catalogStrategies){assert(p.primaryKeyword,p.name);assert(p.intent,p.name);assert(p.landingUrl,p.name);assert(p.eligibility,p.name);if(p.landingUrl.startsWith('/'))assert(!/\.html(?:[?#]|$)/.test(p.landingUrl),p.name);}
 for(const file of ['journal.html','workspace.html','profile/accounts/index.html','news/your-news.html','api/workspace.html','auth/login.html'])assert(metadataFor(file,fs.readFileSync(path.join(root,file),'utf8')).noindex,file);
});
test('every configured public product has static content, unique metadata, canonical discovery and a real card',()=>{
 const sitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8')+fs.readFileSync(path.join(root,'intelligence/sitemap.xml'),'utf8');
 const titles=new Set(),descriptions=new Set(),files=new Set(),ids=new Set();
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'assets/social/products/manifest.json'),'utf8'));
 for(const p of products){
  assert(!files.has(p.file),p.file);files.add(p.file);assert(!ids.has(p.id),p.id);ids.add(p.id);
  const html=fs.readFileSync(path.join(root,p.file),'utf8'),m=inspect(html),dom=new JSDOM(html),d=dom.window.document;
  assert.equal(m.title,p.title,p.file);assert.equal(m.meta.description,p.description,p.file);assert(!titles.has(m.title),p.file);titles.add(m.title);assert(!descriptions.has(m.meta.description),p.file);descriptions.add(m.meta.description);
  assert(!/noindex/.test(m.meta.robots),p.file);assert.equal(m.canonical,SITE+canonicalPath(p.file));assert(sitemap.includes('<loc>'+m.canonical+'</loc>'),p.file);
  assert(d.querySelector('h1'),p.file);assert.equal(d.querySelectorAll('[data-product-seo]').length,1,p.file);assert(d.querySelector('[data-product-seo] h2'),p.file);if(p.sections.length)assert(d.querySelector('[data-product-seo] h3'),p.file);assert.equal(d.querySelectorAll('[data-product-seo] details').length,p.faq.length,p.file);
  const card=manifest.find(c=>c.id===p.id);assert(card,p.file);const bytes=fs.readFileSync(path.join(root,card.image));assert.equal(bytes.readUInt32BE(16),1200);assert.equal(bytes.readUInt32BE(20),630);assert.equal(m.meta['og:image'],SITE+card.image);assert.equal(m.meta['twitter:image'],m.meta['og:image']);assert(m.meta['og:image:alt']);
  const graph=m.schemas.flatMap(s=>s['@graph']||[s]);if(p.file==='index.html')assert(!graph.some(s=>s['@type']==='BreadcrumbList'),'The homepage has no parent breadcrumb hierarchy');else assert(graph.some(s=>s['@type']==='BreadcrumbList'),p.file);assert(graph.some(s=>s['@type']==='Organization'),p.file);
  for(const s of graph){assert(s['@type'],p.file);assert(!s.aggregateRating&&!s.review,'No invented reviews or ratings: '+p.file);if(s['@type']==='BreadcrumbList')s.itemListElement.forEach((item,i)=>{assert.equal(item.position,i+1,p.file);assert(item.name);assert(new URL(item.item).protocol==='https:');});}
  for(const a of d.querySelectorAll('[data-product-seo] a'))assert(a.textContent.trim(),p.file);
  dom.window.close();
 }
});
test('product pass preserves functioning tool controls, handlers, scripts, nested return links and stable output',()=>{
 const p=products.find(p=>p.file==='tools/position-size.html');
 const body='<main><h1>Position size</h1><form id="tool"><input id="balance" value="10000"><button onclick="calculate()">Calculate</button></form><a id="login" href="/auth/login?returnTo=%2Ftools%2Fposition-size%3Fbalance%3D10000">Save</a><script>window.original=true;const template="<h1>runtime</h1>";</script></main>';
 const source='<!doctype html><html><head><title>Position size</title></head><body>'+body+'</body></html>',once=transform(source,p),twice=transform(once,p);
 assert.equal(once,twice);const dom=new JSDOM(once);assert.equal(dom.window.document.querySelector('#tool').outerHTML,'<form id="tool"><input id="balance" value="10000"><button onclick="calculate()">Calculate</button></form>');assert(once.includes('returnTo=%2Ftools%2Fposition-size%3Fbalance%3D10000'));assert(once.includes('<script>window.original=true;const template="<h1>runtime</h1>";</script>'));dom.window.close();
 for(const p of products){const a=transform(fs.readFileSync(path.join(root,p.file),'utf8'),p);assert.equal(transform(a,p),a,p.file);}
});
test('keyword measurements disclose scope and never replace unavailable data with zeros',()=>{
 const m=require('../content/seo-keyword-measurements.json');assert.equal(m.market.locationCode,2840);assert(m.provider);assert.match(m.scope,/not organic difficulty/);assert.match(m.scope,/unavailable/);
 for(const row of m.keywords){assert(row.keyword);assert(row.search_volume===null||Number.isFinite(row.search_volume));assert(row.keyword_difficulty===null||(row.keyword_difficulty>=0&&row.keyword_difficulty<=100));}
});

test('fixed learning topic headings match curated runtime titles without changing translation or app identities',()=>{
 const topics=products.filter(p=>/^learn\/[a-z]+-howto\.html$/.test(p.file));
 assert.equal(topics.length,9);
 for(const p of topics){
  const source=fs.readFileSync(path.join(root,p.file),'utf8');
  // Reproduce a fresh learning-generator output before the final presentation pass.
  const legacy=source.replace(/(<h1\b[^>]*id="pageTitle"[^>]*>)[\s\S]*?(<\/h1>)/,'$1Generic topic heading$2');
  const result=transform(legacy,p),before=new JSDOM(source),dom=new JSDOM(result,{url:SITE+canonicalPath(p.file),runScripts:'outside-only'});
  const doc=dom.window.document;
  assert.equal(doc.querySelector('h1').id,'pageTitle',p.file);
  assert.equal(doc.querySelector('h1').textContent,p.h1,p.file+': initial HTML uses the curated title');
  assert.equal(before.window.document.querySelector('h1').textContent,p.h1,p.file+': published HTML is already finalized');
  const translation=d=>[...d.querySelectorAll('script[src*="/assets/js/site-translate.js"]')].map(s=>s.outerHTML);
  assert.deepEqual(translation(doc),translation(before.window.document),p.file+': preserve optional translation');
  const runtime=d=>[...d.querySelectorAll('script:not([src])')].filter(s=>!s.type).map(s=>s.textContent);
  assert.deepEqual(runtime(doc),runtime(before.window.document),p.file+': preserve learning and translation initialization');
  const canonical=doc.querySelector('link[rel="canonical"]').href;
  dom.window.FynxPreferences={getItem:()=> 'light',setItem:()=>{}};
  for(const code of runtime(doc))dom.window.eval(code);
  assert.equal(doc.querySelector('h1').textContent,p.h1,p.file+': initialization keeps the same heading');
  assert.equal(doc.querySelector('link[rel="canonical"]').href,canonical,p.file);
  assert.equal(doc.title,p.title,p.file);
  before.window.close();dom.window.close();
 }
 const p=topics[0];
 for(const body of ['<h1 id="fx-page-title">Dynamic application title</h1>','<h1 id="pageTitle">Unrelated dynamic title</h1>']){
  const source='<html><head><title>Fixture</title></head><body><main>'+body+'</main></body></html>';
  const dom=new JSDOM(transform(source,p));
  assert.equal(dom.window.document.querySelector('h1').outerHTML,body,'Unmatched dynamic headings remain untouched');
  dom.window.close();
 }
});
