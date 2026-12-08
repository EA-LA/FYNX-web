'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const types = { '.js': 'application/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css' };

async function run() {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!/^\/(?:tools\/atr-stop\.html|assets\/[a-z0-9./-]+)$/i.test(pathname)) return res.writeHead(404).end();
    const file = path.join(root, pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    for (const [width, dark] of [[390, false], [320, true], [1365, false]]) {
      const page = await browser.newPage({ viewport: { width, height: 820 } });
      await page.route('**/*', route => new URL(route.request().url()).port === String(server.address().port) ? route.continue() : route.abort());
      if (dark) await page.addInitScript(() => { localStorage.setItem('fynx_theme', 'dark'); });
      await page.goto(`http://127.0.0.1:${server.address().port}/tools/atr-stop.html`);
      if (dark) assert.equal(await page.locator("body.dark-mode").count(), 1);
      const table = page.locator('.multTable');
      const target = table.locator('th').filter({ hasText: '2R target' });
      assert.equal(await target.isVisible(), true, '2R target must not be hidden on narrow screens');
      assert.ok(await table.locator('tbody tr').count() > 0);
      assert.match(await table.locator('tbody tr.yours td:nth-child(4)').textContent(), /\d/);
      const wrap = page.getByRole('region', { name: 'Same ATR, Other Multiples' });
      assert.equal(await wrap.getAttribute('tabindex'), '0');
      await page.locator('#balance').fill('10000');
      assert.match(await table.locator('#multSizeHead').textContent(), /100/);
      const dimensions = await wrap.evaluate(node => [node.scrollWidth, node.clientWidth, document.documentElement.scrollWidth, window.innerWidth]);
      assert.ok(dimensions[2] <= dimensions[3], 'the page itself must not overflow');
      assert.equal(await page.locator('#multScrollHelp').isVisible(), dimensions[0] > dimensions[1]);
      assert.equal(await wrap.getAttribute('aria-describedby'), dimensions[0] > dimensions[1] ? 'multScrollHelp' : null);
      if (width <= 430) {
        assert.ok(dimensions[0] > dimensions[1], 'compact viewport exercises scroll');
        await wrap.focus();
        assert.ok(await wrap.evaluate(node => node.matches(':focus-visible')));
        assert.notEqual(await wrap.evaluate(node => getComputedStyle(node).outlineStyle), 'none');
        await page.keyboard.press('ArrowRight');
        await page.waitForFunction(() => document.getElementById('multWrap').scrollLeft > 0);
      }
      if (width === 1365) {
        // Resize the same loaded page to exercise real overflow transitions.
        for (const resizedWidth of [390, 1365]) {
          await page.setViewportSize({ width: resizedWidth, height: 820 });
          await page.waitForFunction(() => {
            const region = document.getElementById('multWrap');
            const overflowing = region.scrollWidth > region.clientWidth;
            return document.getElementById('multScrollHelp').hidden === !overflowing
              && region.getAttribute('aria-describedby') === (overflowing ? 'multScrollHelp' : null);
          });
        }
      }
      await page.locator('#atrValue').fill('');
      // Role locators exclude hidden regions; inspect the same mounted DOM node after hiding it.
      const hiddenWrap = page.locator('#multWrap');
      assert.equal(await hiddenWrap.count(), 1, 'the comparison region remains mounted');
      assert.equal(await hiddenWrap.isVisible(), false, 'invalid input removes the table from navigation');
      assert.equal(await page.locator('#multScrollHelp').isVisible(), false);
      assert.equal(await hiddenWrap.getAttribute('aria-describedby'), null);
      console.log(`PASS ATR multiplier columns and navigation at ${width}px${dark ? ' dark' : ''}`);
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
