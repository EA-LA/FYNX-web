'use strict';
// Run after every page generator. Keep the transformation dependency-free so the
// scheduled Intelligence publisher uses the same server-rendered metadata.
const fs = require('node:fs');
const path = require('node:path');
const {publicSiteFiles} = require('./public-site-files.cjs');
const {canonicalPath} = require('./url-routing.cjs');
const {withFontResourceHints} = require('./site-performance.cjs');
const {withNewsHeading} = require('./news-heading.cjs');
const pages = require('./site-page-metadata.json');
const productPages = new Map(require('../content/product-seo.cjs').products.map(p=>[p.file,p]));
const SITE = 'https://www.fynxfinanceworld.com';
const BRAND = 'FYNX Finance World';
const ALIASES = Object.freeze({
  'directory.html': '/explore', 'news/news.html':'/news', 'learn/risk-management.html': '/risk-management',
  'learn/trading-psychology.html': '/trading-psychology', 'resources/market-analysis.html': '/market-analysis',
  'resources/quizzes.html': '/trading-quizzes', 'resources/trading-glossary.html': '/trading-glossary',
  'tools/heatmap.html': '/tools/research-heatmap', 'tools/options-payoff.html': '/tools/debt-payoff',
  'tools/profit-loss.html': '/tools/stock', 'trader-journal.html': '/journal', 'waitlist.html': '/home'
});
const PRIVATE = new Set(['account-settings.html','app-return.html','dashboard.html','journal.html','notifications.html','open-app.html','owner.html','preferences.html','profile.html','security.html','shared-profile.html','trader-journal.html','views.html','welcome.html','workspace.html','api/workspace.html','news/your-news.html']);
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const entities = {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' ',ndash:'–',mdash:'—',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',hellip:'…'};
const decode = text => String(text || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, entity) => {
  if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? all;
  const value = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2),16) : Number(entity.slice(1));
  return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : all;
});
function attributes(tag) {
  const result = {};
  for (const match of tag.matchAll(/([^\s=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) result[match[1].toLowerCase()] = decode(match[2] ?? match[3] ?? match[4]);
  return result;
}
// Consume comments and scripts as complete tokens: a JavaScript string that
// contains '<meta ...>' must never be mistaken for page metadata.
const HEAD_TOKENS = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<title\b[^>]*>[\s\S]*?<\/title\s*>|<(?:meta|link)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
function inspect(html) {
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1];
  if (head === undefined) throw new Error('Page has no complete head element');
  const data = {head, title:'', meta:{}, canonical:'', schemas:[]};
  for (const token of head.match(HEAD_TOKENS) || []) {
    const attrs = attributes(token.slice(0, token.indexOf('>') + 1));
    if (/^<title\b/i.test(token)) data.title = decode(token.replace(/^<title[^>]*>|<\/title\s*>$/gi,''));
    if (/^<meta\b/i.test(token)) data.meta[(attrs.name || attrs.property || '').toLowerCase()] = attrs.content || '';
    if (/^<link\b/i.test(token) && attrs.rel === 'canonical') data.canonical = attrs.href;
    if (/^<script\b/i.test(token) && attrs.type === 'application/ld+json') {
      try { data.schemas.push(JSON.parse(token.replace(/^<script[^>]*>|<\/script\s*>$/gi,''))); }
      catch { throw new Error('Invalid JSON-LD in page head'); }
    }
  }
  return data;
}
function cleanURL(value) {
  if (typeof value !== 'string' || !/^https?:\/\/(?:www\.)?fynxfinanceworld\.com(?:[/?#]|$)/i.test(value)) return value;
  const url = new URL(value);
  return SITE + canonicalPath(url.pathname) + url.search + url.hash;
}
function pageName(file, title) {
  let name = title.replace(/^FYNX Finance World\s*(?:\||[-—:])\s*/i,'')
    .replace(/\s*\|\s*FYNX(?:\s+(?:Finance World|Intelligence|API|Reader))?\s*$/i,'')
    .replace(/^FYNX(?: Finance World)?\s*[-—:]\s*/i,'').replace(/^FYNX\s+/,'')
    .replace(/\s+/g,' ').trim();
  if (!name) name = path.posix.basename(file,'.html').replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  if (file.startsWith('learn/lessons/')) {
    const topic = file.split('/')[2];
    const label = topic === 'funds' ? 'Funds & ETFs' : topic[0].toUpperCase() + topic.slice(1);
    if (!name.toLowerCase().startsWith(label.toLowerCase())) name = label + ': ' + name;
  }
  return name;
}
function category(file) {
  if (/^(?:auth\/|profile(?:\/|\.html)|account-|security|preferences|notifications|workspace|views|shared-profile)/.test(file)) return 'accounts';
  if (file.startsWith('api/')) return 'api';
  if (file.startsWith('intelligence/')) return 'intelligence';
  if (file.startsWith('edge-radar/')) return 'edge';
  if (/^(?:learn|trading-|risk-management)/.test(file)) return 'learn';
  if (/^(?:news|markets)/.test(file)) return file.startsWith('news') ? 'news' : 'markets';
  if (/^(?:privacy|terms|cookie-policy|risk-disclosure|affiliate-disclosure|data-sources|accessibility)/.test(file)) return 'legal';
  if (/journal/.test(file)) return 'journal';
  if (/calendar|market-hours|market-holidays/.test(file)) return 'calendar';
  if (/research|company-financials|company-screener|portfolio|strategy-backtester|price-alerts/.test(file)) return 'research';
  if (/^tools\//.test(file)) return 'tools';
  return 'company';
}
function metadataFor(file, html) {
  const old = inspect(html), product = productPages.get(file), custom = {...(pages[file] || {}), ...(product || {})}, name = custom.name || pageName(file, old.title);
  const edgeDescription = /^edge-radar\/[^/]+\/index\.html$/.test(file) ? `Explore ${name.replace(/ Edge Radar$/, '')} market regimes, historical strategy fit, positioning and event risk. Review sources, sample sizes and assumptions.` : null;
  const description = (custom.description || edgeDescription || old.meta.description || `${name}. Explore this FYNX Finance World resource for your financial research and learning.`).replace(/\s+/g,' ').trim();
  const noindex = custom.noindex === true || PRIVATE.has(file) || /^(?:auth\/|profile\/)/.test(file) || /\bnoindex\b/i.test(old.meta.robots || '') || Boolean(ALIASES[file]) || file === '404.html';
  const canonical = SITE + (ALIASES[file] || canonicalPath(file));
  const schemas = old.schemas.flatMap(s => s['@graph'] || [s]);
  const article = schemas.some(s => ['NewsArticle','Article','BlogPosting'].includes(s['@type']));
  const image = product ? `${SITE}/assets/social/products/${product.id}.png` : `${SITE}/assets/social/fynx-${custom.image || category(file)}.png`;
  // Keep an explicitly supplied article photo. Brand cards cover page hubs and
  // articles with no image; this does not modify publisher photos in page bodies.
  const articleImage = article && /^https:\/\//.test(old.meta['og:image'] || '') && !/\/assets\/social\//.test(old.meta['og:image']) ? old.meta['og:image'] : null;
  return {file, name, title:product?.title || `${BRAND} | ${name}`, description, canonical, noindex,
    robots:noindex ? (/\bnofollow\b/i.test(old.meta.robots || '') ? 'noindex,nofollow' : 'noindex,follow') : 'index,follow,max-image-preview:large',
    type:article ? 'article' : 'website', image:articleImage || image,
    imageAlt:articleImage ? (old.meta['og:image:alt'] || name) : `${BRAND} — ${name}`,
    imageWidth:articleImage ? old.meta['og:image:width'] : '1200', imageHeight:articleImage ? old.meta['og:image:height'] : '630',
    imageType:articleImage ? old.meta['og:image:type'] : 'image/png', old};
}
function rewriteSchema(value, meta) {
  if (typeof value === 'string') return cleanURL(value);
  if (Array.isArray(value)) return value.map(v=>rewriteSchema(v,meta));
  if (!value || typeof value !== 'object') return value;
  const out = Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rewriteSchema(v,meta)]));
  if (['WebPage','AboutPage','ContactPage','ProfilePage','CollectionPage'].includes(out['@type'])) {
    out.url = meta.canonical; out.name = meta.title; out.description = meta.description;
    if (out['@id']) out['@id'] = meta.canonical + '#webpage';
  }
  const product=productPages.get(meta.file);
  if(product && ['SoftwareApplication','WebApplication'].includes(out['@type'])){
    Object.assign(out,{url:meta.canonical,name:product.h1,description:product.description,isAccessibleForFree:['free','free-account'].includes(product.availability)});
  }
  return out;
}
function metadataBlock(meta) {
  const tag = (key,value,property=false) => `<meta ${property?'property':'name'}="${key}" content="${escape(value)}">`;
  const rows = [
    `<title>${escape(meta.title)}</title>`, tag('description',meta.description), tag('robots',meta.robots),
    `<link rel="canonical" href="${escape(meta.canonical)}">`,
    tag('application-name',BRAND),tag('apple-mobile-web-app-title','FYNX'),
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">'
  ];
  for (const [key,value] of Object.entries({type:meta.type,site_name:BRAND,locale:'en_US',title:meta.title,description:meta.description,url:meta.canonical,image:meta.image,'image:secure_url':meta.image,'image:type':meta.imageType,'image:width':meta.imageWidth,'image:height':meta.imageHeight,'image:alt':meta.imageAlt})) if (value) rows.push(tag('og:'+key,value,true));
  for (const [key,value] of Object.entries({card:'summary_large_image',title:meta.title,description:meta.description,url:meta.canonical,image:meta.image,'image:alt':meta.imageAlt})) rows.push(tag('twitter:'+key,value));
  return `<!-- site-metadata:start -->\n${rows.join('\n')}\n<!-- site-metadata:end -->`;
}
function transformPage(file, html) {
  html=withFontResourceHints(html);
  if(file==='news/news.html')html=withNewsHeading(html,file);
  const meta = metadataFor(file,html);
  let head = meta.old.head.replace(/<!-- site-metadata:(?:start|end) -->\n?/g,'');
  head = head.replace(HEAD_TOKENS, token => {
    const attrs = attributes(token.slice(0, token.indexOf('>') + 1));
    if (/^<title\b/i.test(token)) return '';
    if (/^<meta\b/i.test(token) && /^(?:description|robots|application-name|apple-mobile-web-app-title|og:.*|twitter:.*)$/.test((attrs.name || attrs.property || '').toLowerCase())) return '';
    if (/^<link\b/i.test(token) && /^(?:canonical|(?:shortcut )?icon|apple-touch-icon(?:-precomposed)?)$/.test(attrs.rel || '')) return '';
    if (/^<script\b/i.test(token) && attrs.type === 'application/ld+json') {
      const value = JSON.parse(token.replace(/^<script[^>]*>|<\/script\s*>$/gi,''));
      return `<script type="application/ld+json">${JSON.stringify(rewriteSchema(value,meta)).replace(/</g,'\\u003c')}</script>`;
    }
    return token;
  });
  // Keep the visible product markup and executable scripts byte-for-byte intact.
  let result = html.replace(/(<head\b[^>]*>)[\s\S]*?(<\/head\s*>)/i, (_,open,close)=>open+head.replace(/^[ \t]+$/gm,'').replace(/\n{3,}/g,'\n\n').trimEnd()+'\n'+metadataBlock(meta)+'\n'+close);
  // The learning template updates its identity after choosing a topic. Keep that
  // metadata update aligned with the static head without changing rendered lessons.
  if (/^learn\/(?:topic|[a-z]+-(?:howto|quizzes|glossary))\.html$/.test(file)) {
    result=result.replace("'https://www.fynxfinanceworld.com/' + linkFor(safeTopic, safeSection)","new URL(linkFor(safeTopic, safeSection), 'https://www.fynxfinanceworld.com').href");
    result = result.replace('document.title = `${labels[safeTopic]} — ${sectionLabels[safeSection]} | FYNX Finance World`;', 'document.title = `FYNX Finance World | ${labels[safeTopic]} — ${sectionLabels[safeSection]}`;');
    const anchor = "document.querySelector('meta[name=description]').content = document.getElementById('pageDesc').textContent;";
    if (!result.includes('/* site-metadata:learning */')) result = result.replace(anchor, anchor + `
      /* site-metadata:learning */
      for (const [selector, value] of [
        ['meta[property="og:title"]', document.title], ['meta[name="twitter:title"]', document.title],
        ['meta[property="og:description"]', document.getElementById('pageDesc').textContent], ['meta[name="twitter:description"]', document.getElementById('pageDesc').textContent],
        ['meta[property="og:url"]', document.querySelector('link[rel=canonical]').href], ['meta[name="twitter:url"]', document.querySelector('link[rel=canonical]').href]
      ]) document.querySelector(selector)?.setAttribute('content', value);`);
    const product=productPages.get(file);
    if(product){
      result=result.replace(/\n\s*\/\* product-seo:learning:start \*\/[\s\S]*?\/\* product-seo:learning:end \*\//g,'');
      const marker="]) document.querySelector(selector)?.setAttribute('content', value);";
      result=result.replace(marker,marker+`\n      /* product-seo:learning:start */
      document.title=${JSON.stringify(product.title).replace(/</g,'\\u003c')};
      document.getElementById('pageTitle').textContent=${JSON.stringify(product.h1).replace(/</g,'\\u003c')};
      for(const selector of ['meta[property="og:title"]','meta[name="twitter:title"]'])document.querySelector(selector)?.setAttribute('content',document.title);
      for(const selector of ['meta[name="description"]','meta[property="og:description"]','meta[name="twitter:description"]'])document.querySelector(selector)?.setAttribute('content',${JSON.stringify(product.description).replace(/</g,'\\u003c')});
      /* product-seo:learning:end */`);
      // Ship the same heading in the static HTML so readers without JavaScript (and crawlers) see the final H1
      // and the topic heading doesn't change after the script runs.
      result=result.replace(/(<h1 id="pageTitle">)[^<]*(<\/h1>)/,(_,open,close)=>open+escape(product.h1)+close);
    }
  }
  return {html:result, metadata:meta};
}
function sitemap(rows) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+rows.map(row=>`  <url><loc>${escape(row.canonical)}</loc>${row.lastmod ? `<lastmod>${escape(row.lastmod)}</lastmod>` : ''}</url>`).join('\n')+'\n</urlset>\n';
}
function build(root = path.resolve(__dirname,'..')) {
  const records = [];
  for (const file of publicSiteFiles(root)) {
    const target = path.join(root,file), original = fs.readFileSync(target,'utf8'), result = transformPage(file,original);
    const article=result.metadata.old.schemas.flatMap(s=>s['@graph']||[s]).find(s=>['NewsArticle','Article','BlogPosting'].includes(s['@type']));
    records.push({...result.metadata,lastmod:article?.dateModified || article?.datePublished});
    if (result.html !== original) fs.writeFileSync(target,result.html);
  }
  // Intelligence has its own regularly updated sitemap; keep it separate so a
  // scheduled article expiry cannot leave stale article URLs in the main map.
  const included = records.filter(row=>!row.noindex && !row.file.startsWith('intelligence/'));
  fs.writeFileSync(path.join(root,'sitemap.xml'),sitemap(included));
  const intelligence = records.filter(row=>!row.noindex && row.file.startsWith('intelligence/'));
  if (fs.existsSync(path.join(root,'intelligence'))) fs.writeFileSync(path.join(root,'intelligence/sitemap.xml'),sitemap(intelligence));
  // Do not disallow private URLs here: crawlers must be able to read noindex.
  fs.writeFileSync(path.join(root,'robots.txt'),`# Public content is crawlable. Private/account pages carry noindex in HTML.\n# Do not disallow those routes: crawlers must see the noindex directive.\nUser-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\nSitemap: ${SITE}/intelligence/sitemap.xml\n${fs.existsSync(path.join(root,'intelligence/news-sitemap.xml')) ? `Sitemap: ${SITE}/intelligence/news-sitemap.xml\n` : ''}`);
  console.log(`Finalized page branding, social cards and clean canonicals on ${records.length} pages; ${included.length + intelligence.length} indexable URLs.`);
  return records;
}
module.exports = {SITE,BRAND,ALIASES,attributes,inspect,metadataFor,transformPage,build,cleanURL,sitemap};
if (require.main === module) build();
