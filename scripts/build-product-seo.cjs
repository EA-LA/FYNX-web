'use strict';
// Add curated product explanations without regenerating tools or dashboards.
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const {canonicalPath}=require('./url-routing.cjs');
const {products,catalogStrategies}=require('../content/product-seo.cjs');
const SITE='https://www.fynxfinanceworld.com';
const {esc,labels,content}=require('./product-seo-content.cjs');
const json=v=>JSON.stringify(v).replace(/</g,'\\u003c');
function page(p){return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(p.title)}</title><meta name="description" content="${esc(p.description)}"><link rel="stylesheet" href="/assets/site-design.css"><link rel="stylesheet" href="/assets/discovery.css"><link rel="stylesheet" href="/assets/css/product-seo.css"></head><body class="discovery-page"><a class="discovery-skip" href="#main">Skip to content</a><header class="product-guide-header"><a href="/" aria-label="FYNX Finance World home"><img src="/apple-touch-icon.png" alt="FYNX" width="40" height="40"> FYNX Finance World</a><nav aria-label="Main navigation"><a href="/explore">Explore products</a><a href="/terminal">Terminal</a><a href="/learn">Learn</a></nav></header><main id="main" class="product-guide-main"><nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/explore">Products</a> / ${esc(p.name)}</nav><section class="product-guide-hero"><p class="discovery-kicker">FYNX PRODUCT GUIDE</p><h1>${esc(p.h1)}</h1><p class="discovery-lead">${esc(p.description)}</p>${p.featureUrl?`<a class="discovery-button" data-product-launch href="${esc(p.featureUrl)}">${esc(p.launchLabel || 'Open '+p.name)} <span aria-hidden="true">↗</span></a>`:''}<p>${esc(labels[p.availability]||p.availability)}</p></section></main><footer class="product-guide-footer"><a href="/about">About FYNX</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></footer></body></html>`;}
function schemas(p,existing){
 const url=SITE+canonicalPath(p.file),types=new Set(existing.flatMap(s=>s['@graph']||[s]).map(s=>s['@type']));
 const graph=[];
 if(!types.has('Organization'))graph.push({'@type':'Organization','@id':SITE+'/#organization',name:'FYNX Finance World',url:SITE+'/',logo:SITE+'/apple-touch-icon.png'});
 if(!types.has('WebSite'))graph.push({'@type':'WebSite','@id':SITE+'/#website',name:'FYNX Finance World',url:SITE+'/',publisher:{'@id':SITE+'/#organization'}});
 if(![...types].some(t=>['WebPage','CollectionPage','AboutPage','ContactPage'].includes(t)))graph.push({'@type':'WebPage','@id':url+'#webpage',url,name:p.title,description:p.description,isPartOf:{'@id':SITE+'/#website'}});
 if(url!==SITE+'/'&&!types.has('BreadcrumbList'))graph.push({'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'FYNX Finance World',item:SITE+'/'},{'@type':'ListItem',position:2,name:p.name,item:url}]});
 if(!types.has('WebApplication')&&!types.has('SoftwareApplication')&&['Tools','APIs'].includes(p.category))graph.push({'@type':'SoftwareApplication','@id':url+'#tool',name:p.name,url,description:p.description,applicationCategory:'FinanceApplication',operatingSystem:'Web browser',isAccessibleForFree:['free','free-account'].includes(p.availability)});
 return graph.length?`<!-- product-schema:start --><script type="application/ld+json">${json({'@context':'https://schema.org','@graph':graph})}</script><!-- product-schema:end -->`:'';
}
function transform(source,p){
 source=source.replace(/\n*<!-- product-seo:start -->[\s\S]*?<!-- product-seo:end -->\n*/g,'\n').replace(/\n*<!-- product-schema:start -->[\s\S]*?<!-- product-schema:end -->\n*/g,'\n');
 const dom=new JSDOM(source,{includeNodeLocations:true}),doc=dom.window.document,edits=[];
 const main=doc.querySelector('main') || doc.querySelector('body > .wrap');if(!main)throw Error('Missing main: '+p.file);
 const h1=doc.querySelector('main h1')||doc.querySelector('h1');
 // These topic pages have a fixed route identity even though their shared
 // learning template addresses the heading by id. Match the curated runtime
 // title in the initial HTML, without changing dynamic app or marketing titles.
 const learningTopic=p.file.match(/^learn\/([a-z]+)-howto\.html$/)?.[1];
 const learningTitle=h1?.id==='pageTitle'&&learningTopic&&doc.body.dataset.learningTopic===learningTopic&&doc.body.dataset.learningSection==='howto';
 if(h1&&!h1.children.length&&(!h1.id||learningTitle)&&!['index.html','terminal.html'].includes(p.file)){
  const loc=dom.nodeLocation(h1);edits.push({start:loc.startTag.endOffset,end:loc.endTag.startOffset,text:esc(p.h1)});
 }else if(!h1){const loc=dom.nodeLocation(main);edits.push({start:loc.startTag.endOffset,end:loc.startTag.endOffset,text:`<h1 class="product-seo-heading">${esc(p.h1)}</h1>`});}
 const anchor=main.querySelector('.content-area')||main;
 const loc=dom.nodeLocation(anchor),bodyEnd=loc.endTag.startOffset,bodyStart=source.slice(0,bodyEnd).trimEnd().length;edits.push({start:bodyStart,end:bodyEnd,text:'\n'+content(p)+'\n'});
 const existing=[...doc.querySelectorAll('script[type="application/ld+json"]')].map(n=>JSON.parse(n.textContent));
 const head=dom.nodeLocation(doc.head).endTag.startOffset;
 edits.push({start:source.slice(0,head).trimEnd().length,end:head,text:'\n'+(doc.querySelector('link[href^="/assets/css/product-seo.css"]')?'':'<link rel="stylesheet" href="/assets/css/product-seo.css">\n')+schemas(p,existing)+'\n'});
 for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
 dom.window.close();return source;
}
function build(root=path.resolve(__dirname,'..')){
 const indexPath=path.join(root,'assets/resource-index.json');
 const entries=JSON.parse(fs.readFileSync(indexPath,'utf8'));
 for(const p of products){
  if(p.file==='terminal.html')throw Error('Terminal app content must remain unchanged; use its public guide');
  const target=path.join(root,p.file),original=fs.existsSync(target)?fs.readFileSync(target,'utf8'):page(p);
  let updated=transform(original,p);
  if(original.includes('class="product-guide-main"')) updated=updated.replace('/assets/css/discovery.css','/assets/discovery.css');
  if(original.includes('class="product-guide-main"')&&!updated.includes('/assets/site-design.css'))updated=updated.replace('</head>','<link rel="stylesheet" href="/assets/site-design.css"></head>');
  if(!fs.existsSync(target)||original.includes('class="product-guide-main"'))updated=updated.replace('class="product-seo-content"','class="product-seo-content tool-explainer"');
  fs.mkdirSync(path.dirname(target),{recursive:true});if(updated!==original||!fs.existsSync(target))fs.writeFileSync(target,updated);
  const url=canonicalPath(p.file);const e=entries.find(e=>canonicalPath(new URL(e.url,SITE).pathname)===url);
  if(e)Object.assign(e,{title:p.h1,description:p.description,keywords:[p.primaryKeyword,...p.secondaryKeywords].join(' ')});
  else entries.push({url,title:p.h1,description:p.description,category:({'Learn':'Learning','Learning':'Learning','News':'News & events','Company':'Resources','APIs':'Developers','Markets':'Markets'})[p.category]||'Tools',topic:'',keywords:[p.primaryKeyword,...p.secondaryKeywords].join(' ')});
 }
 fs.writeFileSync(indexPath,JSON.stringify(entries,null,2)+'\n');
 // The calculator directory has a static initial list and a client filter list.
 // Register new public guides in both, preserving every existing tool and tier.
 const calculatorFile=path.join(root,'calculator.html');let calculator=fs.readFileSync(calculatorFile,'utf8');
 const toolsMatch=calculator.match(/const tools = (\[[\s\S]*?\n\]);/);
 if(toolsMatch){
  const tools=JSON.parse(toolsMatch[1]),dom=new JSDOM(calculator,{includeNodeLocations:true}),grid=dom.window.document.querySelector('#toolsGrid'),missing=[];
  for(const p of products.filter(p=>p.file.startsWith('tools/'))){const url=canonicalPath(p.file);if(!tools.some(t=>canonicalPath(t.file)===url)){const access=labels[p.availability]||p.availability;tools.push({name:p.h1,file:url,desc:p.description,access});missing.push(`<article class="tool-card"><div class="tool-head"><h3 class="tool-title">${esc(p.h1)}</h3><span class="tool-chip">${esc(access)}</span></div><p class="tool-desc">${esc(p.description)}</p><a class="tool-link" href="${url}">Open guide →</a></article>`);}}
  if(missing.length){const offset=dom.nodeLocation(grid).endTag.startOffset;calculator=calculator.slice(0,offset)+missing.join('')+calculator.slice(offset);calculator=calculator.replace(toolsMatch[0],'const tools = '+JSON.stringify(tools,null,2)+';');fs.writeFileSync(calculatorFile,calculator);}
  dom.window.close();
 }
 const routesFile=path.join(root,'assets/js/research/routes.js');
 if(fs.existsSync(routesFile)){
  const text=fs.readFileSync(routesFile,'utf8'),routes=JSON.parse(text.match(/export const routes = ([\s\S]*);\s*$/)[1]);
  for(const route of routes){const p=products.find(p=>canonicalPath(p.file)===route.url);if(p)Object.assign(route,{title:p.title,description:p.description,heading:p.h1,seoGuide:content(p),seoImage:SITE+'/assets/social/products/'+p.id+'.png',seoAvailability:p.availability});}
  fs.writeFileSync(routesFile,'// Generated by the research builder and finalized by build-product-seo.cjs.\nexport const routes = '+JSON.stringify(routes,null,2)+';\n');
 }
 console.log(`Applied curated product metadata/content to ${products.length} public pages; audited ${catalogStrategies.length} catalog entries.`);
}
module.exports={build,transform,content,schemas};if(require.main===module)build();
