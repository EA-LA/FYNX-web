#!/usr/bin/env node
'use strict';
/* FYNX multilingual pages (runs in the deploy build, after scripts/package-static.cjs has written dist/).
 *
 * For each language in i18n/config.json it writes server-rendered pages under /<lang>/ (e.g. /es/news,
 * /fa/intelligence/<story>/) from the English page and the translation cache in i18n/segments/<lang>.json.
 *   - A hub page is published in a language when its title, description and main heading are translated and at least
 *     `pageMinCoverage` of its text is. Text not yet translated stays English and is marked lang="en".
 *   - A news story is published in a language only when at least `stories.minCoverage` of it is translated, so a
 *     reader never gets a mostly English story under a foreign-language URL.
 *   - Every published page and its English original carry reciprocal hreflang links plus x-default (English).
 *   - dist/sitemap-languages.xml lists every language version with its alternates; dist/news-sitemap-languages.xml
 *     lists translated stories from the last two days for Google News. Both are added to dist/robots.txt.
 * Nothing in the repository changes; the English pages and their URLs stay exactly as they are. */
const fs = require('node:fs');
const path = require('node:path');
const C = require('./i18n/core.cjs');

function routeFile(base, route) {
  if (route === '/') return path.join(base, 'index.html');
  if (route.endsWith('/')) return path.join(base, route, 'index.html');
  return path.join(base, route + '.html');
}
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function stories(dist) {
  const cfg = C.CONFIG.stories, dir = path.join(dist, cfg.dir);
  let meta = {};
  try { for (const a of JSON.parse(fs.readFileSync(path.join(C.ROOT, 'intelligence', 'data', 'articles.json'), 'utf8')).articles || []) meta[a.id.slice(0, 6)] = a; } catch {}
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, {withFileTypes: true}).filter(d => d.isDirectory() && /-[0-9a-f]{6}$/.test(d.name) && fs.existsSync(path.join(dir, d.name, 'index.html')))
    .map(d => ({route: `/${cfg.dir}/${d.name}/`, file: path.join(dir, d.name, 'index.html'), meta: meta[d.name.slice(-6)] || null}));
}

function build(dist = path.join(C.ROOT, 'dist'), {log = console.log} = {}) {
  if (!fs.existsSync(dist)) throw new Error('dist/ not found: run scripts/package-static.cjs first.');
  const cfg = C.CONFIG, dicts = Object.fromEntries(cfg.languages.map(l => [l.code, C.loadSegments(l.code)]));
  const pages = cfg.pages.map(p => ({...p, kind: 'page', file: routeFile(dist, p.route)})).filter(p => fs.existsSync(p.file));
  const all = [...pages, ...stories(dist).map(s => ({...s, kind: 'story'}))];
  // Pass 1: which routes qualify in which language.
  const available = new Map(), html = new Map(), summary = {};
  const anyHas = k => cfg.languages.some(l => dicts[l.code][k]);
  for (const p of all) {
    const src = fs.readFileSync(p.file, 'utf8');
    // A story is only parsed when some language already has its headline (keeps the build fast with 600+ stories).
    if (p.kind === 'story') { const h1 = (src.match(/<h1[^>]*>([^<]+)<\/h1>/) || [])[1]; if (!h1 || !anyHas(C.key(h1.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')))) continue; }
    html.set(p.route, src);
    const {entries, title, description} = C.pageSegments(src);
    for (const l of cfg.languages) {
      const d = dicts[l.code];
      // A high-coverage draft is not a link target if its required metadata
      // is missing. Use the same parsed segments as the renderer.
      if (![...title].some(k => d[k]) || ![...description].some(k => d[k])) continue;
      let total = 0, done = 0; for (const [k, en] of entries) { total += en.length; if (d[k]) done += en.length; }
      const cov = total ? done / total : 0;
      if (p.kind === 'story' && cov < cfg.stories.minCoverage) continue;
      if (p.kind === 'page' && cov < cfg.pageMinCoverage) continue;
      (available.get(p.route) || available.set(p.route, []).get(p.route)).push(l.code);
    }
  }
  // Pass 2: render links against the complete set of publishable routes.
  const routesByCode = new Map(cfg.languages.map(({code}) => [code, new Set()]));
  for (const [route, codes] of available) for (const code of codes) routesByCode.get(code).add(route);
  const published = new Map();   // route -> [codes actually written]
  for (const p of all) {
    if (!html.has(p.route)) continue;
    const langs = available.get(p.route) || [];
    for (const code of langs) {
      const l = C.lang(code), routes = routesByCode.get(code);
      const r = C.localize(html.get(p.route), {code, route: p.route, available: langs, routes, dict: dicts[code]});
      if (!(r.core.title && r.core.description)) continue;
      const out = routeFile(path.join(dist, l.path), p.route);
      fs.mkdirSync(path.dirname(out), {recursive: true}); fs.writeFileSync(out, r.html);
      (published.get(p.route) || published.set(p.route, []).get(p.route)).push(code);
      (summary[code] ||= {pages: 0, stories: 0}); summary[code][p.kind === 'story' ? 'stories' : 'pages']++;
    }
  }
  // Re-write the hreflang set on localized pages to what was actually published, and add it to the English page.
  for (const [route, codes] of published) {
    const links = C.hreflangLinks(route, codes);
    const en = routeFile(dist, route);
    let s = fs.readFileSync(en, 'utf8').replace(/\n?<link rel="alternate" hreflang="[^"]+" href="[^"]+">/g, '');
    fs.writeFileSync(en, s.replace(/<\/head>/i, links + '\n</head>'));
    for (const code of codes) {
      const f = routeFile(path.join(dist, C.lang(code).path), route);
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(?:<link rel="alternate" hreflang="[^"]+" href="[^"]+">\n?)+/, links + '\n'));
    }
  }
  // Sitemaps.
  const urls = [], news = [];
  for (const [route, codes] of published) {
    const alts = [`<xhtml:link rel="alternate" hreflang="en" href="${xml(C.enUrl(route))}"/>`, ...codes.map(c => `<xhtml:link rel="alternate" hreflang="${C.lang(c).hreflang}" href="${xml(C.localUrl(C.lang(c), route))}"/>`), `<xhtml:link rel="alternate" hreflang="x-default" href="${xml(C.enUrl(route))}"/>`].join('');
    for (const loc of [C.enUrl(route), ...codes.map(c => C.localUrl(C.lang(c), route))]) urls.push(`  <url><loc>${xml(loc)}</loc>${alts}</url>`);
    const story = all.find(p => p.route === route && p.kind === 'story');
    if (story?.meta && Date.now() - Date.parse(story.meta.publishedAt) <= 2 * 86400000) {
      for (const c of codes) {
        const page = fs.readFileSync(routeFile(path.join(dist, C.lang(c).path), route), 'utf8');
        const title = (page.match(/<title>([^<]*)<\/title>/) || [])[1] || story.meta.headline;
        news.push(`  <url><loc>${xml(C.localUrl(C.lang(c), route))}</loc><news:news><news:publication><news:name>FYNX Finance World</news:name><news:language>${C.lang(c).hreflang === 'zh-Hans' ? 'zh-cn' : C.lang(c).code}</news:language></news:publication><news:publication_date>${xml(story.meta.publishedAt)}</news:publication_date><news:title>${xml(title.replace(/\s*\|\s*FYNX.*$/, ''))}</news:title></news:news></url>`);
      }
    }
  }
  fs.writeFileSync(path.join(dist, 'sitemap-languages.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`);
  fs.writeFileSync(path.join(dist, 'news-sitemap-languages.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${news.join('\n')}\n</urlset>\n`);
  const robots = path.join(dist, 'robots.txt');
  if (fs.existsSync(robots)) {
    let r = fs.readFileSync(robots, 'utf8');
    for (const f of ['sitemap-languages.xml', 'news-sitemap-languages.xml']) if (!r.includes(f)) r = r.trimEnd() + `\nSitemap: ${cfg.site}/${f}\n`;
    fs.writeFileSync(robots, r);
  }
  log(`Multilingual pages: ${Object.entries(summary).map(([c, s]) => `${c} ${s.pages} pages/${s.stories} stories`).join(', ') || 'none yet (no translations in i18n/segments)'}.`);
  return {published, summary};
}

module.exports = {build, routeFile};
if (require.main === module) build(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
