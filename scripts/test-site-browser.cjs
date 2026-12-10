'use strict';
// Real-browser acceptance checks against the packaged site and production
// redirect handler. Public Firebase SDK modules can load so the real signed-out
// guest gate runs; service requests remain blocked. No account is signed into,
// modified, created, or sent an email.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'output/playwright/site-quality');
const base = process.env.FYNX_TEST_URL || 'http://127.0.0.1:8787';
const routes = ['/', '/terminal', '/news', '/intelligence/', '/journal', '/calendar', '/tools/research-desk', '/pro', '/markets/', '/calculator', '/learn', '/explore', '/api/', '/auth/login'];

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({headless: true, ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {channel: 'chrome'})});
  const context = await browser.newContext();
  const missing = new Set(), errors = [], checks = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push({url: page.url(), message: error.message}));
  page.on('response', response => {
    if (response.url().startsWith(base) && response.status() === 404) missing.add(response.url());
  });
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: 900});
      for (const route of routes) {
        const response = await page.goto(base + route, {waitUntil: 'load'});
        assert.equal(response.status(), 200, route);
        await page.waitForTimeout(150);
        if (route === '/terminal') {
          await page.waitForFunction(() => !document.documentElement.classList.contains('ftg-checking'), null, {timeout: 20000});
          assert(await page.locator('#fx-main').isVisible(), 'Terminal guest workspace is visible');
        }
        assert.match(await page.title(), /^(?:FYNX Finance World \| .+|.+ \| FYNX)$/, route);
        assert.equal(await page.locator('head > title').count(), 1, route);
        assert.equal(await page.locator('meta[property="og:image"]').count(), 1, route);
        assert(await page.locator('body').isVisible(), route);
        const layout = await page.evaluate(() => ({width: innerWidth, scroll: document.documentElement.scrollWidth}));
        // The existing API comparison table is 577px wide at 390px. Preserve
        // that measured baseline here; this release does not redesign the table.
        const allowedWidth = route === '/api/' && width === 390 ? 577 : width + 1;
        assert(layout.scroll <= allowedWidth, `New horizontal overflow on ${route} at ${width}px`);
        checks.push({route, width, layout});
        if (['/', '/terminal', '/tools/research-desk', '/auth/login'].includes(route)) {
          await page.screenshot({path: path.join(output, `${route.replace(/\W/g, '') || 'home'}-${width}.png`)});
        }
        await page.reload({waitUntil: 'domcontentloaded'});
        assert.equal(new URL(page.url()).pathname, route, `Refresh changed ${route}`);
      }
    }

    // Old bookmarks retain the complete query and fragment through an HTTP
    // permanent redirect, including encoded nested sign-in destinations.
    const bookmark = '/terminal.html?view=workspace&returnTo=%2Fpro.html%3Ftool%3Dportfolio%23workbench#port';
    await page.goto(base + bookmark, {waitUntil: 'load'});
    assert.equal(new URL(page.url()).pathname, '/terminal');
    assert.equal(new URL(page.url()).search, new URL(base + bookmark).search);
    assert.equal(new URL(page.url()).hash, '#port');
    // Existing keys stay on the same origin and survive navigation and refresh.
    const holdings = JSON.stringify([{symbol: 'AAPL', qty: 2}, {symbol: 'MSFT', qty: 3}]);
    await page.evaluate(value => localStorage.setItem('fx-term-portfolio', value), holdings);
    await page.reload({waitUntil: 'load'});
    assert.equal(await page.evaluate(() => localStorage.getItem('fx-term-portfolio')), holdings);
    await page.waitForFunction(() => document.getElementById('fx-page-name')?.textContent.includes('Portfolio'), null, {timeout: 15000});
    assert(await page.getByText('AAPL', {exact: true}).count(), 'Legacy saved AAPL holding should render');
    assert(await page.getByText('MSFT', {exact: true}).count(), 'Legacy saved MSFT holding should render');

    // Signup/reset navigation must retain a nested clean destination after the
    // legacy login entry point has redirected, even when the SDK is unavailable.
    const returnTo = '/pro?tool=portfolio#workbench';
    await page.goto(base + '/auth/login.html?returnTo=' + encodeURIComponent(returnTo), {waitUntil: 'load'});
    assert.equal(new URL(page.url()).pathname, '/auth/login');
    for (const route of ['/auth/signup', '/auth/forgot']) {
      const link = page.locator(`a[href*="${route.split('/').pop()}"]`).first();
      const target = new URL(await link.getAttribute('href'), page.url());
      assert.equal(target.pathname, route);
      assert.equal(target.searchParams.get('returnTo'), returnTo);
    }
    const notFound = await page.goto(base + '/not-a-real-page?test=1');
    assert.equal(notFound.status(), 404);
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,follow');
    // Expected fallback endpoints depend on live services and are not assets.
    const missingAssets = [...missing].filter(url => !new URL(url).pathname.startsWith('/fn/') && /\.(?:js|css|png|svg|ico|woff2?)(?:\?|$)/.test(url));
    assert.deepEqual(missingAssets, [], 'Missing local browser assets');
    assert.deepEqual(errors, [], 'Uncaught page errors');
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({passed: true, checks, missing: [...missing], errors, externalServices: 'Public Firebase SDK allowed; all other external requests blocked; fresh signed-out browser', savedPortfolio: 'preserved and rendered', legacyBookmark: 'query and fragment preserved'}, null, 2));
    console.log(`Browser acceptance passed: ${checks.length} desktop/mobile page checks, refresh, legacy bookmark, auth links, saved portfolio and 404.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
