'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {publicSiteFiles} = require('./public-site-files.cjs');
const {SITE,ALIASES,inspect,metadataFor,transformPage,build} = require('./build-site-metadata.cjs');
const root = path.resolve(__dirname,'..');
const fixture = (head,body='<main id="dashboard">Unchanged dashboard</main>') => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

test('metadata is singular, escaped, branded and present without JavaScript', () => {
  const source = fixture('<title>Research &amp; Markets | FYNX</title><meta name="description" content="Compare &quot;A&amp;B&quot; markets."><meta property="og:title" content="Old"><meta name="twitter:card" content="summary"><link rel="canonical" href="https://www.fynxfinanceworld.com/example.html"><link rel="icon" href="old.ico"><link rel="shortcut icon" href="old.ico">');
  const result = transformPage('tools/example.html',source);
  const data = inspect(result.html);
  assert.equal(data.title,'FYNX Finance World | Research & Markets');
  assert.equal(data.meta.description,'Compare "A&B" markets.');
  assert.equal(data.canonical,SITE+'/tools/example');
  assert.equal(data.meta['og:title'],data.title);
  assert.equal(data.meta['twitter:title'],data.title);
  assert.equal(data.meta['twitter:card'],'summary_large_image');
  assert.equal(data.meta['og:image:width'],'1200');
  assert.equal((result.html.match(/<title>/g)||[]).length,1);
  assert.equal((result.html.match(/rel="canonical"/g)||[]).length,1);
  assert.equal(result.html.split('<body>')[1],source.split('<body>')[1]);
  assert.equal(transformPage('tools/example.html',result.html).html,result.html,'repeat builds are stable');
});

test('inline executable strings and auth referrer protections survive the head pass', () => {
  const inline = `<script>const template='<meta name="description" content="runtime">'; const oauth='?continueUrl=%2Fterminal.html%3Fsym%3DAAPL';</script>`;
  const result = transformPage('auth/action.html',fixture('<title>Recovery</title><meta name="referrer" content="no-referrer">'+inline));
  assert.ok(result.html.includes(inline));
  assert.ok(result.html.includes('<meta name="referrer" content="no-referrer">'));
  assert.ok(result.metadata.noindex);
  assert.equal(result.metadata.canonical,SITE+'/auth/action');
});

test('article sources, dates and image provenance survive JSON-LD canonical changes', () => {
  const schema = {'@context':'https://schema.org','@type':'NewsArticle',headline:'Market report',mainEntityOfPage:SITE+'/intelligence/sample/index.html',datePublished:'2026-12-01T12:00:00Z',isBasedOn:['https://publisher.example/story.html'],image:'https://publisher.example/photo.jpg'};
  const source = fixture(`<title>Market report | FYNX Intelligence</title><meta name="description" content="An attributed report."><meta property="og:image" content="https://publisher.example/photo.jpg"><script type="application/ld+json">${JSON.stringify(schema)}</script>`);
  const result = transformPage('intelligence/sample/index.html',source), data=inspect(result.html), article=data.schemas[0];
  assert.equal(data.meta['og:type'],'article');
  assert.equal(data.meta['og:image'],schema.image);
  assert.equal(article.mainEntityOfPage,SITE+'/intelligence/sample/');
  assert.equal(article.datePublished,schema.datePublished);
  assert.deepEqual(article.isBasedOn,schema.isBasedOn);
  assert.equal(article.headline,schema.headline);
  assert.equal(metadataFor('intelligence/index.html',fixture('<title>Intelligence</title><meta property="og:type" content="article">')).type,'website');
});

test('private pages, canonical aliases and 404s are absent from sitemaps', () => {
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'fynx-metadata-'));
  try {
    for (const file of ['index.html','terminal.html','404.html','auth/action.html','profile/accounts/index.html','tools/options-payoff.html','tools/debt-payoff.html','intelligence/index.html','intelligence/story.html','intelligence/sample/index.html']) {
      fs.mkdirSync(path.dirname(path.join(temporary,file)),{recursive:true});
      fs.writeFileSync(path.join(temporary,file),fixture('<title>'+file+'</title><meta name="description" content="A page.">'));
    }
    const rows=build(temporary), main=fs.readFileSync(path.join(temporary,'sitemap.xml'),'utf8'), intelligence=fs.readFileSync(path.join(temporary,'intelligence/sitemap.xml'),'utf8');
    for (const row of rows) assert.equal((main+intelligence).includes('<loc>'+row.canonical+'</loc>'),!row.noindex || row.file==='tools/options-payoff.html');
    assert.ok(!main.includes('intelligence/'));
    assert.ok(!intelligence.includes('/intelligence/story'));
    assert.ok(!main.includes('.html'));
    assert.equal(inspect(fs.readFileSync(path.join(temporary,'tools/options-payoff.html'),'utf8')).canonical,SITE+'/tools/debt-payoff');
  } finally {fs.rmSync(temporary,{recursive:true,force:true});}
});

test('every public source has stable, unique indexable metadata and an available social image', () => {
  const names=new Set(),descriptions=new Set();
  const files=publicSiteFiles(root);
  assert.ok(files.length>800,'complete generated page inventory');
  const cards=JSON.parse(fs.readFileSync(path.join(root,'assets/social/manifest.json'),'utf8'));
  for(const card of cards) {
    const bytes=fs.readFileSync(path.join(root,card.image));
    assert.equal(bytes.subarray(1,4).toString(),'PNG');
    assert.equal(bytes.readUInt32BE(16),1200,card.image);
    assert.equal(bytes.readUInt32BE(20),630,card.image);
  }
  for(const file of files) {
    const original=fs.readFileSync(path.join(root,file),'utf8'),result=transformPage(file,original),m=result.metadata,data=inspect(result.html);
    assert.equal(transformPage(file,result.html).html,result.html,file+': stable repeated builds');
    assert.ok(data.title.startsWith('FYNX Finance World | ') || / \| FYNX$/.test(data.title),file);
    assert.equal(data.meta['og:url'],data.canonical,file);
    assert.equal(data.meta['twitter:url'],data.canonical,file);
    assert.equal(data.meta['og:title'],data.title,file);
    assert.equal(data.meta['twitter:description'],data.meta.description,file);
    assert.ok(data.meta.description.length>25,file+': meaningful description');
    assert.ok(!data.canonical.includes('.html'),file);
    assert.ok(!new URL(data.canonical).search,file);
    if (data.meta['og:image'].startsWith(SITE+'/')) assert.ok(fs.existsSync(path.join(root,new URL(data.meta['og:image']).pathname)),file+': image exists');
    if(!m.noindex) {
      assert.ok(!names.has(data.title),'Duplicate title: '+file+' '+data.title);names.add(data.title);
      assert.ok(!descriptions.has(data.meta.description),'Duplicate description: '+file);descriptions.add(data.meta.description);
    }
    if(ALIASES[file]) assert.ok(m.noindex,file);
  }
});

test('built pages and sitemap expose the final metadata, not a client-only update', () => {
  const sitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8')+fs.readFileSync(path.join(root,'intelligence/sitemap.xml'),'utf8');
  const urls=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.equal(new Set(urls).size,urls.length,'no duplicated sitemap URLs');
  for(const file of publicSiteFiles(root)) {
    const html=fs.readFileSync(path.join(root,file),'utf8'),data=inspect(html),m=metadataFor(file,html);
    assert.equal(data.title,m.title,file+': final title is in served HTML');
    assert.equal(data.canonical,m.canonical,file+': clean canonical is in served HTML');
    assert.equal(data.meta.description,m.description,file+': final description is in served HTML');
    assert.equal(data.meta['twitter:card'],'summary_large_image',file);
    assert.equal((data.head.match(/<title>/g)||[]).length,1,file);
    assert.equal((data.head.match(/rel="canonical"/g)||[]).length,1,file);
    assert.equal((data.head.match(/name="description"/g)||[]).length,1,file);
    if (/^learn\/(?:topic|[a-z]+-(?:howto|quizzes|glossary))\.html$/.test(file)) {
      assert.ok(!html.includes("'https://www.fynxfinanceworld.com/' + linkFor"),file+': runtime canonical has one leading slash');
      assert.ok(html.includes('/* site-metadata:learning */'),file+': runtime metadata stays aligned');
      assert.ok(!html.includes('document.title = `${labels[safeTopic]} — ${sectionLabels[safeSection]} | FYNX Finance World`'),file);
    }
    if(!ALIASES[file])assert.equal(urls.includes(data.canonical),!m.noindex,file+': sitemap indexability');
  }
});

test('research direct links and client navigation keep branded, clean sharing metadata', () => {
  const {JSDOM}=require('jsdom');
  const source=fs.readFileSync(path.join(root,'assets/js/research/navigation.js'),'utf8').replace(/^import[^\n]*\n/,'').replace(/\bexport /g,'');
  const routes=[
    {url:'/tools/research-desk',title:'Research Desk | FYNX',description:'Company financials and sourced research.',panel:'financials',heading:'Research',lead:'Research tools.'},
    {url:'/tools/company-financials',title:'Company Financial Statements & SEC Research | FYNX',description:'Read company filings and financial statements.',panel:'financials',heading:'Company Financials',lead:'Review statements.',instructions:'Choose a company.'}
  ];
  const dom=new JSDOM(transformPage('tools/research-desk.html',fixture('<title>Research</title>',`<div class="desk-heading"><h1>Research</h1></div><p class="desk-lead"></p><nav id="desk-nav"><a href="/tools/research-desk">Research</a><a href="/tools/company-financials">Financials</a></nav><section id="research-panel" tabindex="-1"></section><section id="sources"></section>`)).html,{url:SITE+'/tools/company-financials.html?symbol=AAPL',runScripts:'outside-only'});
  try {
    dom.window.eval('const routes='+JSON.stringify(routes)+';\n'+source+';window.routeTest={currentRoute,updatePageIdentity,enableRouteNavigation};');
    const api=dom.window.routeTest,doc=dom.window.document;
    assert.equal(api.currentRoute().url,'/tools/company-financials','legacy deep link selects the intended research panel');
    api.updatePageIdentity(api.currentRoute());
    assert.equal(doc.title,'Company Financial Statements & SEC Research | FYNX');
    assert.equal(doc.querySelector('link[rel=canonical]').href,SITE+'/tools/company-financials');
    assert.equal(doc.querySelector('meta[name="twitter:title"]').content,doc.title);
    assert.equal(doc.querySelector('meta[property="og:url"]').content,SITE+'/tools/company-financials');
    api.enableRouteNavigation(()=>api.updatePageIdentity(api.currentRoute()));
    doc.querySelector('#desk-nav a').dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,cancelable:true,button:0}));
    assert.equal(dom.window.location.pathname,'/tools/research-desk');
    assert.equal(doc.title,'Research Desk | FYNX');
    assert.equal(doc.querySelector('meta[name="twitter:url"]').content,SITE+'/tools/research-desk');
    assert.equal(doc.querySelector('#research-tool-guide'),null);
  } finally {dom.window.close();}
});

test('learning runtime metadata uses the same page branding as its static head', () => {
  const source=fixture('<title>Forex — How to Trade | FYNX Finance World</title>', '<script>document.title = `${labels[safeTopic]} — ${sectionLabels[safeSection]} | FYNX Finance World`;\ndocument.querySelector(\'meta[name=description]\').content = document.getElementById(\'pageDesc\').textContent;</script>');
  const result=transformPage('learn/forex-howto.html',source).html;
  assert.ok(result.includes('document.title = `FYNX Finance World | ${labels[safeTopic]} — ${sectionLabels[safeSection]}`;'));
  assert.ok(result.includes('/* site-metadata:learning */'));
  assert.ok(result.includes('[\'meta[name="twitter:title"]\', document.title]'));
  assert.equal(transformPage('learn/forex-howto.html',result).html,result);
});
