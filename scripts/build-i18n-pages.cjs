#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const C=require('./i18n/core.cjs');
const {routeFile,sources,registry}=require('./i18n/catalog.cjs');
const {inventory,assess}=require('./i18n/quality.cjs');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const headLinks=/<link\b(?=[^>]*\bhreflang=)[^>]*>[ \t]*(?:\r?\n)?/gi;
const chooser=/<noscript data-fynx-languages="">[\s\S]*?<\/noscript>/gi;
function languageLinks(route,codes) {
  const links=[['en','English',route],...codes.map(c=>{const l=C.lang(c);return [l.hreflang,l.name,new URL(C.localUrl(l,route)).pathname];})];
  return '<noscript data-fynx-languages=""><nav aria-label="Language">'+links.map(([lang,name,url])=>`<a lang="${lang}" hreflang="${lang}" href="${esc(url)}">${esc(name)}</a>`).join(' · ')+'</nav></noscript>';
}
function sitemap(name,rows,namespace,maximum,dist) {
  const write=(file,s)=>fs.writeFileSync(path.join(dist,file),'<?xml version="1.0" encoding="UTF-8"?>\n'+s+'\n');
  const xml=chunk=>`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ${namespace}>\n${chunk.join('\n')}\n</urlset>`;
  if(rows.length<=maximum) return write(name,xml(rows));
  const children=[];
  for(let i=0;i<rows.length;i+=maximum){
    const file=name.replace('.xml','-'+(children.length+1)+'.xml');
    write(file,xml(rows.slice(i,i+maximum)));children.push(`<sitemap><loc>${C.CONFIG.site}/${file}</loc></sitemap>`);
  }
  write(name,'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+children.join('\n')+'</sitemapindex>');
}
function build(dist=path.join(C.ROOT,'dist'),{log=console.log,now=Date.now()}={}) {
  const locales=registry(), langs=C.CONFIG.languages, dicts=new Map(langs.map(l=>[l.code,C.usableSegments(l.code)]));
  const pages=sources(dist), published=new Map(), metrics=[], previews=[], summary={}, indexes=new Map();
  const output=path.join(dist,'assets','i18n');fs.mkdirSync(output,{recursive:true});
  const manifest=path.join(output,'build.json');
  // The normal release uses a clean dist. Rebuilding in place also withdraws obsolete translations.
  if (fs.existsSync(manifest)) {
    const prior=JSON.parse(fs.readFileSync(manifest,'utf8'));
    for (const {code,route} of prior.files) if (C.lang(code) && /^\/[a-z0-9/_-]*$/.test(route)) fs.rmSync(routeFile(path.join(dist,C.lang(code).path),route),{force:true});
  }
  const files=[], urls=[], news=[], routes={};
  for(const l of langs){routes[l.code]=new Set();indexes.set(l.code,[]);}
  for(const p of pages) {
    p.html=fs.readFileSync(p.file,'utf8').replace(headLinks,'').replace(chooser,'');
    if(/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(p.html)) continue;
    const layout=inventory(p.html,C);
    const candidates=langs.filter(l=>[...(layout.groups.metadata||[])].some(k=>dicts.get(l.code)[k]));
    for (const l of candidates) {
      const dict=dicts.get(l.code), result=assess(layout,dict,p.kind);
      if (!result.complete) {
        // Keep existing partial hubs usable at their established URLs while excluding them from discovery.
        if (C.CONFIG.priorityLanguages.includes(l.code) && ['/news/search','/calendar','/market-memory'].includes(p.route)) previews.push({p,l});
        continue;
      }
      if(!published.has(p.route)) published.set(p.route,[]);
      published.get(p.route).push(l.code);routes[l.code].add(p.route);
      const requiredKeys=['metadata','heading','main','interface'].flatMap(group=>[...(layout.groups[group]||[])]);
      const dates=requiredKeys.map(k=>Date.parse(dict[k]?.at)).filter(Number.isFinite);
      const translatedAt=dates.length?new Date(Math.max(...dates)).toISOString():null;
      metrics.push({code:l.code,route:p.route,kind:p.kind,coverage:result.coverage,sourceUpdatedAt:p.meta?.updatedAt||null,publishedAt:p.meta?.publishedAt||null,translatedAt});
    }
  }
  const render=(p,l,preview)=>{
    const available=published.get(p.route)||[], dict=dicts.get(l.code);
    let {html}=C.localize(p.html,{code:l.code,route:p.route,available,routes:routes[l.code],dict});
    if(preview) html=html.replace(headLinks,'').replace(/<meta\b(?=[^>]*name=["']robots["'])[^>]*>/gi,'').replace('</head>','<meta name="robots" content="noindex,follow"></head>');
    const nav=languageLinks(p.route,available);
    html=html.replace('</body>',nav+'</body>');
    const out=routeFile(path.join(dist,l.path),p.route);
    fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,html);files.push({code:l.code,route:p.route});
  };
  for (const p of pages) {
    const codes=published.get(p.route);
    let en=p.html;
    if(codes) {
      en=en.replace('</head>',C.hreflangLinks(p.route,codes)+'\n</head>').replace('</body>',languageLinks(p.route,codes)+'</body>');
      const locs=[['en',C.enUrl(p.route)],...codes.map(code=>[C.lang(code).hreflang,C.localUrl(C.lang(code),p.route)])];
      const alts=[...locs,['x-default',C.enUrl(p.route)]].map(([lang,href])=>`<xhtml:link rel="alternate" hreflang="${lang}" href="${esc(href)}"/>`).join('');
      for(const [,href] of locs) urls.push(`<url><loc>${esc(href)}</loc>${alts}</url>`);
      for(const code of codes) {
        const l=C.lang(code);render(p,l,false);
        const totals=summary[code]||={pages:0,stories:0};totals[p.kind==='story'?'stories':'pages']++;
        if(!p.meta) continue;
        const d=dicts.get(code), title=d[C.key(p.meta.headline)]?.t;
        if (!title) continue;
        const link=new URL(C.localUrl(l,p.route)).pathname;
        indexes.get(code).push({url:link,original:p.route,title,originalTitle:p.meta.headline,symbols:[...new Set([...p.html.matchAll(/href="\/terminal\?sym=([^"&]+)/g)].map(m=>decodeURIComponent(m[1])))],description:d[C.key(p.meta.description||'')]?.t||'',publishedAt:p.meta.publishedAt});
        const age=now-Date.parse(p.meta.publishedAt);
        if(age>=0 && age<2*86400000) news.push(`<url><loc>${esc(C.CONFIG.site+link)}</loc><news:news><news:publication><news:name>FYNX Finance World</news:name><news:language>${l.news}</news:language></news:publication><news:publication_date>${esc(p.meta.publishedAt)}</news:publication_date><news:title>${esc(title)}</news:title></news:news></url>`);
      }
    }
    if(en!==fs.readFileSync(p.file,'utf8')) fs.writeFileSync(p.file,en);
  }
  for(const {p,l} of previews) render(p,l,true);
  for(const l of langs){
    const dict=dicts.get(l.code);
    const labels=Object.fromEntries(require('../i18n/ui.json').filter(en=>dict[C.key(en)]).map(en=>[en,dict[C.key(en)].t]));
    fs.writeFileSync(path.join(output,l.code+'.json'),JSON.stringify({labels,routes:[...routes[l.code]],stories:indexes.get(l.code)}));
  }
  fs.writeFileSync(path.join(output,'languages.json'),JSON.stringify(locales));
  require('./i18n/media.cjs').writeMedia(dist,C,dicts);
  C.writeJson(manifest,{generatedAt:new Date(now).toISOString(),files,metrics});
  sitemap('sitemap-languages.xml',urls,'xmlns:xhtml="http://www.w3.org/1999/xhtml"',50000,dist);
  sitemap('news-sitemap-languages.xml',news,'xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"',1000,dist);
  const robots=path.join(dist,'robots.txt');
  if(fs.existsSync(robots)){
    let s=fs.readFileSync(robots,'utf8');
    for(const f of ['sitemap-languages.xml','news-sitemap-languages.xml']) if(!s.includes(f)) s=s.trimEnd()+'\nSitemap: '+C.CONFIG.site+'/'+f+'\n';
    fs.writeFileSync(robots,s);
  }
  log(`Language editions: ${metrics.length} indexable translations, ${previews.length} partial hubs, ${news.length} news entries.`);
  return {published,summary,metrics,previews:previews.length};
}
module.exports={build,routeFile,sitemap};
if(require.main===module) build(process.argv[2]?path.resolve(process.argv[2]):undefined);
