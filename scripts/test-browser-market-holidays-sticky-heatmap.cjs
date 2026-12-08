'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {chromium} = require('playwright');

const root = path.resolve(process.env.FYNX_TEST_ROOT || path.join(__dirname, '..'));
const origin = 'https://www.fynxfinanceworld.com';
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
for (const [width, scheme] of [[390, 'dark'], [390, 'light'], [1365, 'dark']]) {
  test(`Market Holidays heatmap keeps region and keyboard context at ${width}px (${scheme})`, async () => {
    const browser = await chromium.launch({executablePath: process.env.FYNX_CHROMIUM_PATH});
    try {
      const page = await browser.newPage({viewport: {width, height: 850}, colorScheme: scheme});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.endsWith('/account-sync.js')) return route.fulfill({status: 200, contentType: 'text/javascript', body: ''});
        const file = path.resolve(root, '.' + url.pathname), type = types[path.extname(file)];
        return type && file.startsWith(root + path.sep) && fs.existsSync(file)
          ? route.fulfill({status: 200, path: file, contentType: type})
          : route.fulfill({status: 404, body: ''});
      });
      await page.goto(origin + '/tools/market-holidays.html');
      // Fix the appearance used for this check, independent of any system theme overrides.
      await page.locator('body').evaluate((b, dark) => b.classList.toggle('dark-mode', dark), scheme === 'dark');
      const toggle = page.getByRole('button', {name: 'Heatmap', exact: true});
      const region = page.getByRole('region', {name: 'Scrollable holiday counts by month'});
      assert.equal(await region.count(), 0, 'starts on the List view');
      await page.getByLabel('Year', {exact: true}).selectOption('2026');
      await toggle.press('Enter');
      await region.waitFor({timeout: 1600});
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
      assert.equal(await toggle.evaluate(n => document.activeElement === n), true);
      assert.equal(await region.getAttribute('tabindex'), '0');
      for (let i = 0; i < 12 && !(await region.evaluate(n => document.activeElement === n)); i++) await page.keyboard.press('Tab');
      assert.equal(await region.evaluate(n => document.activeElement === n), true);
      assert.equal(await region.evaluate(n => getComputedStyle(n).outlineStyle), 'solid');
      const table = region.getByRole('table', {name: 'Annual Holiday Distribution (2026)'});
      const row = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: 'Americas'})});
      assert.equal(await table.getByRole('columnheader', {name: 'Dec'}).getAttribute('scope'), 'col');
      assert.equal(await row.getByRole('cell').count(), 12);
      const December = row.getByRole('cell').last();
      const allMarketsDecember = Number(await December.innerText());
      assert.ok(allMarketsDecember > 1);
      if (width === 390) {
        const measure = () => region.evaluate(n => {
          const header = n.querySelector('tbody th'), labels = [...n.querySelectorAll('thead th:first-child,tbody th')];
          return {scroll: n.scrollLeft, max: n.scrollWidth - n.clientWidth,
            left: header.getBoundingClientRect().left - n.getBoundingClientRect().left,
            right: n.getBoundingClientRect().right,
            opaque: labels.every(th => /^rgb\(/.test(getComputedStyle(th).backgroundColor)),
            text: getComputedStyle(header).color};
        });
        const initial = await measure();
        assert.ok(initial.max > 0);
        assert.ok(initial.right <= width + 1, 'overflow stays in the table, not the page');
        await page.keyboard.press('ArrowRight');
        await page.waitForFunction(() => document.querySelector('.tableWrap').scrollLeft > 0);
        await region.evaluate(n => { n.scrollLeft = n.scrollWidth; });
        const end = await measure();
        assert.equal(end.scroll, end.max);
        assert.ok(Math.abs(initial.left - end.left) <= 1, 'region names remain pinned at the end');
        assert.equal(end.opaque, true, 'no month cells bleed through the region labels');
        assert.notEqual(end.text, 'rgba(0, 0, 0, 0)');
        assert.ok((await December.boundingBox()).x + (await December.boundingBox()).width <= end.right + 1);
      }
      // The catalog has one Americas December crypto watch, not a closure.
      const market = page.getByLabel('Market', {exact: true});
      await market.selectOption('Crypto');
      assert.equal(await December.innerText(), '1');
      await market.selectOption('all');
      assert.equal(Number(await December.innerText()), allMarketsDecember);
      await page.getByRole('button', {name: 'List', exact: true}).click();
      assert.equal(await region.count(), 0, 'hidden heatmap cannot receive focus');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
