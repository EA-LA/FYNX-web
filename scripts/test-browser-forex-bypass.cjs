'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'tools/forex.html'));
const origin = 'http://fynx.test';
for (const width of [1365, 390, 320]) {
  test('Forex keyboard bypass at ' + width + 'px', async () => {
    const browser = await chromium.launch({executablePath: process.env.FYNX_CHROMIUM_PATH || undefined});
    try {
      const context = await browser.newContext({
        viewport: {width, height: 900}, serviceWorkers: 'block',
        reducedMotion: width === 1365 ? 'no-preference' : 'reduce'
      });
      await context.routeWebSocket('**/*', socket => socket.close());
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/tools/forex') return route.fulfill({body: html, contentType: 'text/html'});
        if (url.pathname === '/tools/position-size' || url.pathname === '/tools/pip') return route.fulfill({status: 200, body: ''});
        if (/^\/assets\/[\w/.-]+\.css$/.test(url.pathname)) {
          const file = path.resolve(root, '.' + url.pathname);
          if (file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({path: file, contentType: 'text/css'});
        }
        return route.fulfill({status: 404, body: ''});
      });
      const page = await context.newPage();
      await page.goto(origin + '/tools/forex');
      const skip = page.getByRole('link', {name: 'Skip to forex calculators'});
      const region = page.getByRole('region', {name: 'Forex Calculator'});
      const position = page.getByRole('link', {name: 'Open position size calculator'});
      const pip = page.getByRole('link', {name: 'Open pip calculator'});
      if (width === 320) await page.locator('html').evaluate(node => node.style.fontSize = '200%');
      await page.keyboard.press('Tab');
      assert.equal(await skip.count(), 1);
      assert.equal(await skip.evaluate(node => node === document.activeElement), true);
      const bounds = await skip.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width);
      await page.keyboard.press('Enter');
      assert.equal(new URL(page.url()).hash, '#forex-calculators');
      assert.equal(await region.evaluate(node => node === document.activeElement), true);
      assert.ok((await region.boundingBox()).y >= (await page.locator('body > header').boundingBox()).height - 1,
        'sticky header does not cover the focused section');
      await page.keyboard.press('Tab');
      assert.equal(await position.evaluate(node => node === document.activeElement), true);
      await page.keyboard.press('Tab');
      assert.equal(await pip.evaluate(node => node === document.activeElement), true);
      assert.equal(await position.getAttribute('href'), 'position-size');
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + '/tools/pip');
    } finally {
      await browser.close();
    }
  });
}
