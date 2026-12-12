'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {CONFIG, ROOT} = require('./core.cjs');

function routeFile(base, route) {
  if (route.endsWith('/')) return path.join(base, route, 'index.html');
  return path.join(base, route + '.html');
}

// Use the site's published inventory, including its durable archive, rather than the feed window.
function sources(dist) {
  const configured = new Set(CONFIG.pages.map(p => p.route));
  const sitemap = path.join(dist, 'sitemap.xml');
  if (fs.existsSync(sitemap)) {
    for (const [, loc] of fs.readFileSync(sitemap, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const url = new URL(loc);
      if (url.origin === CONFIG.site && /^\/(?:learn\/|tools\/|resources\/|news\/(?:markets|finance|economics|technology|energy|world|industries|politics)$|video$|contact$|risk-disclosure$|accessibility$|terminal$|pro$|products$|about$|support$|privacy$|terms$|data-sources$|markets(?:\/|$)|explore$|directory$|businessweek$|opinion$)/.test(url.pathname)) configured.add(url.pathname);
    }
  }
  const pages = [...configured].map(route => ({route, kind:'page', file:routeFile(dist, route)}));
  const index = path.join(dist, 'intelligence/data/archive-index.json');
  const records = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')).articles : [];
  for (const record of records) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.slug)) continue;
    const route = '/intelligence/' + record.slug + '/';
    if (record.url !== CONFIG.site + route) continue;
    pages.push({route, file:routeFile(dist,route), kind:'story', meta:record});
  }
  return pages.filter(p => fs.existsSync(p.file));
}

function registry() {
  const seen = new Set();
  for (const l of [CONFIG.sourceLanguage, ...CONFIG.languages]) {
    if (seen.has(l.path) || !/^(?:[a-z]{2,3}(?:-[a-z]+)?)?$/.test(l.path) || !['ltr','rtl'].includes(l.dir) ||
        !/^(?:[a-z]{2,3}|zh-cn|zh-tw)$/.test(l.news) || !l.google || !l.name ||
        !Intl.getCanonicalLocales(l.locale).length || !Intl.getCanonicalLocales(l.hreflang).length) throw Error('Invalid language registry: ' + l.code);
    seen.add(l.path);
  }
  return [CONFIG.sourceLanguage, ...CONFIG.languages].map(({code,name,flag,dir,hreflang,google,path,locale})=>({code,name,flag,dir,hreflang,google,path,locale}));
}

module.exports = {routeFile, sources, registry};
