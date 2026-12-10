'use strict';
// Offline presentation pass. Never fetches feeds or invents missing articles.
const fs = require('node:fs');
const path = require('node:path');
const R = require('./intelligence/render.cjs');
const P = require('./intelligence/publication.cjs');
const {inspect} = require('./build-site-metadata.cjs');
const readJSON = (file, fallback) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
function write(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  if (!fs.existsSync(file) || fs.readFileSync(file,'utf8') !== value) fs.writeFileSync(file,value);
}
function metadataFromHTML(slug, html) {
  const parsed = inspect(html);
  if (/\bnoindex\b/i.test(parsed.meta.robots || '') || parsed.canonical !== P.articleURL(slug)) return null;
  const article = parsed.schemas.flatMap(s => s['@graph'] || [s]).find(s => s['@type'] === 'NewsArticle');
  if (!article || !P.validTime(article.datePublished) || !P.validTime(article.dateModified) || !article.headline) return null;
  return {slug,url:parsed.canonical,headline:article.headline,description:article.description || parsed.meta.description || '',publishedAt:article.datePublished,updatedAt:article.dateModified,kind:'Archived brief',archived:true};
}
function build(root = path.resolve(__dirname,'..'), {now = Date.now()} = {}) {
  if (!Number.isFinite(now)) throw new Error('A valid publication clock is required.');
  const out = path.join(root,'intelligence'), data = path.join(out,'data');
  if (!fs.existsSync(path.join(data,'articles.json'))) return {articles:0,archives:0,recent:0};
  const db = readJSON(path.join(data,'articles.json'),{articles:[]});
  const active = db.articles || [], archived = readJSON(path.join(data,'archive.json'),{articles:[]}).articles || [];
  const activeSlugs = new Set(active.map(r => r.slug));
  const all = new Map([...archived,...active].map(r => [r.slug,r]));
  const previous = new Map([...all].map(([slug,r])=>[slug,JSON.parse(JSON.stringify(r))]));
  require('./build-intelligence.cjs').sanitizeStoredExcerpts(all,now);
  for (const record of all.values()) Object.assign(record,P.publicationDates(record,previous.get(record.slug),now));
  write(path.join(data,'articles.json'),JSON.stringify({...db,articles:active})+'\n');
  if (archived.length) write(path.join(data,'archive.json'),JSON.stringify({version:1,articles:archived})+'\n');
  const reader = fs.readFileSync(path.join(root,'news/article.html'),'utf8');
  const assets = reader.split('</head>')[0].split('\n').filter(l => /<(script|link)\b/.test(l) && !/news-reader\.(css|js)|rel="icon"/.test(l)).join('\n');
  const ctx = {assets,bySlug:all,metadata:R.seoMetadata([...all.values()]),generatedAt:db.generatedAt,now};
  const entries = new Map();
  for (const record of all.values()) {
    const meta = P.recordMetadata(record,!activeSlugs.has(record.slug));
    if (!meta) throw new Error(`Invalid retained publication metadata: ${record.slug}`);
    entries.set(record.slug,meta);
    write(path.join(out,record.slug,'index.html'),R.articlePage(record,{...ctx,archived:meta.archived}));
  }
  // Some published pages may predate the retained JSON. Keep their real HTML
  // and extract only existing publication metadata, never reconstruct the story.
  for (const entry of fs.readdirSync(out,{withFileTypes:true})) {
    if (!entry.isDirectory() || !P.validSlug(entry.name) || entries.has(entry.name)) continue;
    const file = path.join(out,entry.name,'index.html');
    if (!fs.existsSync(file)) continue;
    const meta = metadataFromHTML(entry.name,fs.readFileSync(file,'utf8'));
    if (meta) entries.set(entry.name,meta);
  }
  const list = [...entries.values()].sort((a,b) => Date.parse(b.publishedAt)-Date.parse(a.publishedAt) || a.slug.localeCompare(b.slug));
  write(path.join(out,'index.html'),R.hubPage(active,ctx));
  write(path.join(out,'method.html'),R.methodPage(ctx));
  write(path.join(out,'archive/index.html'),R.archivePage(list,ctx));
  write(path.join(data,'archive-index.json'),JSON.stringify({version:1,articles:list},null,2)+'\n');
  write(path.join(out,'sitemap.xml'),P.archiveSitemap(list));
  write(path.join(out,'news-sitemap.xml'),P.newsSitemap(list,now));
  const robots = path.join(root,'robots.txt'), line = `Sitemap: ${P.SITE}/intelligence/news-sitemap.xml`;
  const text = fs.existsSync(robots) ? fs.readFileSync(robots,'utf8') : 'User-agent: *\nAllow: /\n';
  if (!text.split(/\r?\n/).includes(line)) write(robots,text.trimEnd()+'\n'+line+'\n');
  const result = {articles:list.length,archives:list.filter(x=>x.archived).length,recent:list.filter(x=>Date.parse(x.publishedAt)<=now && Date.parse(x.publishedAt)>now-2*P.DAY).length};
  console.log(`News presentation: ${result.articles} retained articles, ${result.archives} archived, ${result.recent} within the news sitemap window.`);
  return result;
}
module.exports = {build,buildNewsSEO:build,metadataFromHTML};
if (require.main === module) build();
