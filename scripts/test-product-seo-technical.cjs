'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { gunzipSync } = require('node:zlib');
const { publicSiteFiles } = require('./public-site-files.cjs');
const { ORIGIN, routeManifest, cleanReference } = require('./url-routing.cjs');
const { withFontResourceHints } = require('./site-performance.cjs');
const root = path.resolve(__dirname, '..');
const routes = routeManifest(root);
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function attribute(tag, name) {
  return tag.match(new RegExp('\\b' + name + '\\s*=\\s*(["\\\'])(.*?)\\1', 'i'))?.[2] || '';
}
function meta(html, name) {
  return [...html.matchAll(/<meta\b[^>]*>/gi)].map(x => x[0]).filter(tag => attribute(tag, 'name').toLowerCase() === name).map(tag => attribute(tag, 'content'));
}
function canonical(html) {
  return [...html.matchAll(/<link\b[^>]*>/gi)].map(x => x[0]).filter(tag => attribute(tag, 'rel').toLowerCase() === 'canonical').map(tag => attribute(tag, 'href'));
}
const sitemapURLs = ['sitemap.xml', 'intelligence/sitemap.xml'].flatMap(file => [...read(file).matchAll(/<loc>(.*?)<\/loc>/g)].map(x => x[1]));

test('public document aliases coalesce HTTPS, www, clean paths and directory slashes in one permanent hop', async () => {
  const { permanentRedirect, MOVED_ROUTES } = await import('../cloudflare/redirects.mjs');
  const suffix = '?utm_source=review&returnTo=%2Fterminal.html%3Fdesk%3Dstocks&q=a%2Bb#workbench';
  for (const origin of ['http://fynxfinanceworld.com', 'https://fynxfinanceworld.com', 'http://www.fynxfinanceworld.com']) {
    for (const [legacy, clean] of Object.entries(routes)) {
      const expected = ORIGIN + (MOVED_ROUTES[clean] || clean) + suffix;
      for (const route of [legacy, clean]) {
        const response = permanentRedirect(new Request(origin + route + suffix), routes);
        assert.equal(response?.status, 308, origin + route);
        assert.equal(response.headers.get('location'), expected);
        assert.equal(permanentRedirect(new Request(expected), routes), null, 'canonical destination must not loop');
      }
    }
  }
  for (const [source, target] of [['/markets', '/markets/'], ['/terminal/', '/terminal'], ['/learn/', '/learn']]) {
    assert.equal(permanentRedirect(new Request('http://fynxfinanceworld.com' + source), routes).headers.get('location'), ORIGIN + target);
  }
});

test('host normalization preserves private auth continuations and leaves non-document traffic untouched', async () => {
  const { permanentRedirect } = await import('../cloudflare/redirects.mjs');
  for (const pathname of ['/auth/login', '/auth/action.html', '/app-return', '/open-app.html']) {
    const suffix = '?mode=verifyEmail&oobCode=A%2BB&returnTo=%2Fworkspace%3Ftab%3Dsaved#continue';
    const response = permanentRedirect(new Request('http://fynxfinanceworld.com' + pathname + suffix), routes);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(new URL(response.headers.get('location')).search + new URL(response.headers.get('location')).hash, suffix);
  }
  for (const pathname of ['/__/auth/handler?state=abc', '/api/market-feed', '/fn/market.js', '/assets/js/session-manager.js', '/not-published.html']) {
    assert.equal(permanentRedirect(new Request('http://fynxfinanceworld.com' + pathname), routes), null, pathname);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(permanentRedirect(new Request('http://fynxfinanceworld.com/auth/login.html', { method }), routes), null);
  assert.equal(permanentRedirect(new Request('http://localhost:8787/terminal'), routes), null);
  assert.equal(permanentRedirect(new Request('http://localhost:8787/terminal.html'), routes).headers.get('location'), 'http://localhost:8787/terminal');
});

test('future article probes use the canonical origin without forwarding credentials or query state', async () => {
  const { routeRequest } = await import('../cloudflare/redirects.mjs');
  const seen = [];
  const request = new Request('http://fynxfinanceworld.com/intelligence/future-article/index.html?campaign=a%2Bb#section', {headers:{Cookie:'session=private', Authorization:'Bearer private'}});
  const response = await routeRequest(request, routes, async probe => { seen.push(probe); return new Response(null, {status:200}); });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), ORIGIN + '/intelligence/future-article/?campaign=a%2Bb#section');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, ORIGIN + '/intelligence/future-article/');
  assert.equal(seen[0].method, 'HEAD');
  assert.equal(seen[0].credentials, 'omit');
  assert.equal(seen[0].headers.get('cookie'), null);
  assert.equal(seen[0].headers.get('authorization'), null);
});

test('absolute first-party links use the canonical origin and preserve query bytes', () => {
  for (const source of ['http://fynxfinanceworld.com/tools/position-size', 'https://fynxfinanceworld.com/tools/position-size.html', 'http://www.fynxfinanceworld.com/tools/position-size']) {
    assert.equal(cleanReference(source + '?pair=EUR%2FUSD&returnTo=%2Fprofile.html#result', 'products.html', routes), ORIGIN + '/tools/position-size?pair=EUR%2FUSD&returnTo=%2Fprofile.html#result');
  }
  assert.equal(cleanReference('https://publisher.example/article.html?x=1', 'products.html', routes), 'https://publisher.example/article.html?x=1');
  assert.equal(cleanReference('https://fynxfinanceworld.com/not-published.html', 'products.html', routes), 'https://fynxfinanceworld.com/not-published.html');
});

test('private pages remain noindex, excluded from both sitemaps and crawlable for the indexing directive', () => {
  const privatePages = ['home.html', 'workspace.html', 'journal.html', 'profile.html', 'security.html', 'account-settings.html', 'notifications.html', 'preferences.html', 'api/workspace.html', 'app-return.html', 'open-app.html', 'news/article.html', ...publicSiteFiles(root).filter(file => file.startsWith('auth/') || file.startsWith('profile/'))];
  for (const file of privatePages) {
    const html = read(file);
    assert(meta(html, 'robots').some(value => /\bnoindex\b/i.test(value)), file + ' must remain noindex');
    assert(!sitemapURLs.includes(ORIGIN + routes['/' + file]), file + ' must not enter a sitemap');
  }
  const robots = read('robots.txt');
  assert.match(robots, /User-agent:\s*\*[\s\S]*?Allow:\s*\//);
  assert.doesNotMatch(robots, /^Disallow:\s*\/(?:auth|profile|api\/workspace|workspace)(?:\s|\/|$)/m, 'Robots blocking would hide the noindex directive');
  assert.match(robots, new RegExp('Sitemap: ' + ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/sitemap\\.xml'));
});

test('every sitemap address has one canonical HTTPS document and excludes noindex aliases', () => {
  assert.equal(new Set(sitemapURLs).size, sitemapURLs.length, 'sitemaps must not overlap or duplicate URLs');
  const filesByRoute = new Map(Object.entries(routes).map(([file, clean]) => [clean, file.slice(1)]));
  for (const address of sitemapURLs) {
    const url = new URL(address);
    assert.equal(url.origin, ORIGIN);
    assert.equal(url.search, ''); assert.equal(url.hash, '');
    assert(!url.pathname.endsWith('.html'));
    const file = filesByRoute.get(url.pathname);
    assert(file, address + ' must resolve to a public document');
    const html = read(file);
    assert.deepEqual(canonical(html), [address], file + ' canonical must be unique and match its sitemap URL');
    assert(!meta(html, 'robots').some(value => /\bnoindex\b/i.test(value)), file + ' cannot be both noindex and submitted in a sitemap');
  }
});

test('the standalone news route stays accessible while duplicate indexing consolidates on the news hub', async () => {
  const { permanentRedirect } = await import('../cloudflare/redirects.mjs');
  const html = read('news/news.html');
  assert.deepEqual(canonical(html), [ORIGIN + '/news']);
  assert(meta(html, 'robots').some(value => /\bnoindex\b/i.test(value)));
  assert(!sitemapURLs.includes(ORIGIN + '/news/news'));
  assert.equal(permanentRedirect(new Request(ORIGIN + '/news/news?category=stocks#headlines'), routes), null);
  assert.equal(permanentRedirect(new Request(ORIGIN + '/news/news.html?category=stocks#headlines'), routes).headers.get('location'), ORIGIN + '/news/news?category=stocks#headlines');
});

test('font connection hints reuse existing providers, retain script order and are idempotent', () => {
  const body = '<body><main id="dashboard">Existing workspace</main><script src="/app.js"></script></body>';
  const html = '<html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Inter&amp;display=swap" rel="stylesheet"><script src="/theme.js"></script></head>' + body + '</html>';
  const result = withFontResourceHints(html);
  assert.match(result, /<link rel="preconnect" href="https:\/\/fonts.googleapis.com">/);
  assert.match(result, /<link rel="preconnect" href="https:\/\/fonts.gstatic.com" crossorigin="anonymous">/);
  assert.equal(result.slice(result.indexOf('<body>')), body + '</html>');
  assert(result.indexOf('preconnect') < result.indexOf('rel="stylesheet"'));
  assert(result.indexOf('/theme.js') < result.indexOf('/app.js'));
  assert.equal(withFontResourceHints(result), result);
  const existing = '<head><link rel="preconnect" href="https://fonts.googleapis.com/"><link rel="preconnect" href="https://fonts.gstatic.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"></head>';
  const repaired = withFontResourceHints(existing);
  assert.equal((repaired.match(/rel="preconnect"/g) || []).length, 2);
  assert.match(repaired, /href="https:\/\/fonts.gstatic.com" crossorigin="anonymous"/);
  assert.equal(withFontResourceHints(repaired), repaired);
});

test('pages without an existing Google Fonts stylesheet gain no third-party connections', () => {
  for (const html of ['<head><link rel="stylesheet" href="/assets/local-fonts.css"></head>', '<head><script>const docs="https://fonts.googleapis.com";</script></head>', '<head><script>const example=\'<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">\';</script><!-- <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"> --></head>', '<main>No document head</main>']) {
    assert.equal(withFontResourceHints(html), html);
  }
});

test('opt-in preview compression retains document bytes, MIME, redirects, HEAD and branded errors', async () => {
  const { createServer } = require('./serve-static-preview.cjs');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-seo-http-'));
  const markup = '<!doctype html><html><head><title>Preview</title></head><body>' + '<p>Existing product content.</p>'.repeat(100) + '</body></html>';
  fs.writeFileSync(path.join(folder, 'index.html'), markup);
  fs.writeFileSync(path.join(folder, '404.html'), '<h1>Page not found</h1>');
  fs.mkdirSync(path.join(folder, 'assets'));
  const script = 'window.example = ' + JSON.stringify('unchanged '.repeat(100)) + ';';
  fs.writeFileSync(path.join(folder, 'assets/example.js'), script);
  const servers = [];
  async function start(compress) {
    const server = createServer({root:folder, compress}); servers.push(server);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return server.address().port;
  }
  function get(port, pathname, {encoding = 'gzip', method = 'GET'} = {}) {
    return new Promise((resolve, reject) => {
      const request = http.request({hostname:'127.0.0.1', port, path:pathname, method, headers:{'Accept-Encoding':encoding, Connection:'close'}}, response => {
        const chunks = [];response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => resolve({status:response.statusCode, headers:response.headers, body:Buffer.concat(chunks)}));
      });request.on('error', reject);request.end();
    });
  }
  try {
    const normal = await start(false), compressed = await start(true);
    const original = await get(normal, '/');assert.equal(original.headers['content-encoding'], undefined);assert.equal(original.body.toString(), markup);
    const packed = await get(compressed, '/');assert.equal(packed.status, 200);assert.equal(packed.headers['content-encoding'], 'gzip');assert.equal(packed.headers.vary, 'Accept-Encoding');
    assert.equal(gunzipSync(packed.body).toString(), markup);assert(packed.body.length < original.body.length);
    const head = await get(compressed, '/', {method:'HEAD'});assert.equal(head.body.length, 0);assert.equal(head.headers['content-length'], packed.headers['content-length']);
    const declined = await get(compressed, '/', {encoding:'gzip;q=0, br'});assert.equal(declined.headers['content-encoding'], undefined);assert.equal(declined.body.toString(), markup);
    const js = await get(compressed, '/assets/example.js');assert.match(js.headers['content-type'], /javascript/);assert.equal(gunzipSync(js.body).toString(), script);
    const missing = await get(compressed, '/unpublished');assert.equal(missing.status, 404);assert.equal(gunzipSync(missing.body).toString(), '<h1>Page not found</h1>');
    const redirect = await get(compressed, '/index.html?utm_source=test');assert.equal(redirect.status, 308);assert.equal(redirect.headers.location, 'http://127.0.0.1:' + compressed + '/?utm_source=test');
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    fs.rmSync(folder, {recursive:true, force:true});
  }
});
