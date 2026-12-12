#!/usr/bin/env node
'use strict';
// Inspect the actual HTML bytes served by the Pages artifact, without running visitor scripts.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const C=require('./i18n/core.cjs');
const {routeFile}=require('./i18n/catalog.cjs');
const dist=path.resolve(process.argv[2]||'dist');
const base=C.CONFIG.site;
const read=filename=>fs.readFileSync(path.join(dist,filename),'utf8');
const doc=file=>new JSDOM(read(file)).window.document;
const xml=file=>new JSDOM(read(file),{contentType:'application/xml'}).window.document;
const metric=require(path.join(dist,'assets/i18n/build.json')).metrics;
const mapped=new Map(metric.map(m=>[C.localUrl(C.lang(m.code),m.route),m]));
function locations(filename) {
  const root=xml(filename);
  if(root.documentElement.localName==='sitemapindex') return [...root.querySelectorAll('sitemap > loc')].flatMap(loc=>locations(new URL(loc.textContent).pathname.slice(1)));
  if(filename.startsWith('news-')) assert.ok(root.querySelectorAll('url').length<=1000);
  return [...root.querySelectorAll('url')];
}
const urls=locations('sitemap-languages.xml'), listed=new Set(urls.map(u=>u.querySelector('loc').textContent));
const stamps=new Map();
let images=0;
for(const node of urls) {
  const href=node.querySelector('loc').textContent;
  const m=mapped.get(href);
  const page=doc(routeFile('',new URL(href).pathname));
  assert.equal(page.querySelector('link[rel=canonical]')?.href,href,href);
  assert.doesNotMatch(page.querySelector('meta[name=robots]')?.content||'',/noindex/i);
  const alts=[...page.querySelectorAll('link[hreflang]')].map(a=>[a.hreflang,a.href]).sort();
  const annotations=[...node.children].filter(n=>n.localName==='link').map(a=>[a.getAttribute('hreflang'),a.getAttribute('href')]).sort();
  assert.deepEqual(alts,annotations,href);
  assert.ok(alts.some(([_,link])=>link===href));
  for(const [,url] of alts) assert.ok(listed.has(url),url);
  const original=alts.find(([l])=>l==='en')[1], fingerprint=JSON.stringify(alts);
  if(stamps.has(original)) assert.equal(stamps.get(original),fingerprint);
  stamps.set(original,fingerprint);
  if (!m) continue;
  const lang=C.lang(m.code);
  assert.equal(page.documentElement.lang,lang.hreflang);assert.equal(page.documentElement.dir,lang.dir);
  assert.ok(page.title && page.querySelector('h1')?.textContent.trim());
  if(m.kind!=='story') continue;
  assert.equal(page.querySelector('article h1').textContent.trim(),page.querySelector('article').dataset.intelTitle);
  assert.ok(page.querySelector('article #overview p')?.textContent.trim());
  assert.ok(page.querySelector('article #analysis')?.textContent.trim());
  const ld=[...page.querySelectorAll('script[type="application/ld+json"]')].map(s=>JSON.parse(s.textContent)).find(o=>o['@type']==='NewsArticle');
  assert.equal(ld.mainEntityOfPage,href);assert.equal(ld.inLanguage,lang.hreflang);
  assert.equal(ld.datePublished,m.publishedAt);assert.equal(ld.dateModified,m.sourceUpdatedAt);
  images+=page.querySelectorAll('article img[src][alt]').length;
}
for(const url of mapped.keys()) assert.ok(listed.has(url),url);
for(const node of locations('news-sitemap-languages.xml')) {
  const m=mapped.get(node.querySelector('loc').textContent);
  assert.equal(m?.kind,'story');assert.equal(node.getElementsByTagName('news:language')[0].textContent,C.lang(m.code).news);
  assert.equal(node.getElementsByTagName('news:publication_date')[0].textContent,m.publishedAt);
}
console.log(JSON.stringify({validatedTranslations:metric.length,canonicalUrls:urls.length,stories:metric.filter(m=>m.kind==='story').length,initialArticleImages:images,newsEntries:locations('news-sitemap-languages.xml').length}));
