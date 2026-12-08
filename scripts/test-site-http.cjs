'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createServer} = require('./serve-static-preview.cjs');
const root = path.resolve(__dirname, '..');
(async () => {
  const server = createServer({root: path.join(root,'dist')});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const routes = require('../assets/config/url-routes.json');
  const {redirectLocation} = await import('../cloudflare/redirects.mjs');
  const suffix = '?from=bookmark&returnTo=%2Fpro.html%3Ftool%3Dportfolio%23workbench';
  const entries = Object.entries(routes);
  let next = 0;
  try {
    await Promise.all(Array.from({length: 12}, async () => {
      while (next < entries.length) {
        const [legacy, clean] = entries[next++];
        const response = await fetch(base + legacy + suffix, {redirect:'manual'});
        assert.equal(response.status, 308, legacy);
        const location = response.headers.get('location');
        assert.equal(location, redirectLocation(base + legacy + suffix,routes));
        assert.equal(new URL(location).search, suffix);
        const direct = await fetch(location, {redirect:'manual'});
        assert.equal(direct.status, 200, `Direct navigation ${clean}`);
        assert.match(direct.headers.get('content-type'), /text\/html/);
        assert.match(await direct.text(), /FYNX Finance World/);
      }
    }));
    const agents = ['Twitterbot/1.0','LinkedInBot/1.0','facebookexternalhit/1.1','WhatsApp/2.0','Mozilla/5.0 (iMessage link preview)'];
    for (const agent of agents) {
      for (const route of ['/terminal','/intelligence/','/journal','/calendar','/tools/research-desk','/pro']) {
        const response = await fetch(base + route,{headers:{'user-agent':agent}});
        const html = await response.text();
        assert.equal(response.status,200);
        for (const key of ['og:title','og:description','og:image','og:url']) assert(html.includes(`property="${key}"`), `${agent} ${route}: ${key}`);
        assert(html.includes('name="twitter:card" content="summary_large_image"'));
        const image = html.match(/property="og:image" content="([^"]+)"/)[1];
        const preview = await fetch(base + new URL(image).pathname);
        assert.equal(preview.status,200);
        assert.match(preview.headers.get('content-type'),/image\/png/);
        const data = Buffer.from(await preview.arrayBuffer());
        assert.equal(data.readUInt32BE(16),1200);
        assert.equal(data.readUInt32BE(20),630);
      }
    }
    const missing = await fetch(base+'/does-not-exist.html', {redirect:'manual'});
    assert.equal(missing.status,404);
    assert.match(await missing.text(), /noindex,follow/);
    console.log(`HTTP acceptance passed: ${entries.length} legacy redirects and direct routes; 30 crawler/page previews with fetchable 1200×630 images; truthful 404.`);
  } finally { await new Promise(resolve=>server.close(resolve)); }
})().catch(error=>{console.error(error);process.exitCode=1;});
