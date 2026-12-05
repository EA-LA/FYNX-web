'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

async function main() {
  const files = {
    '/tools/correlation.html': 'text/html; charset=utf-8',
    '/assets/js/correlation-stats.js': 'text/javascript',
    '/assets/js/correlation-export.js': 'text/javascript',
  };
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!Object.hasOwn(files, pathname)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': files[pathname] });
    fs.createReadStream(path.join(root, pathname)).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    for (const width of [1365, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, acceptDownloads: true });
      const outgoing = [];
      await page.route('**/*', async route => {
        if (new URL(route.request().url()).port === String(server.address().port)) await route.continue();
        else await route.abort();
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/tools/correlation.html`);
      const rolling = page.getByRole('button', { name: 'Download rolling windows CSV' });
      assert.equal(await page.locator('#rollExportBtn').count(), 1, 'rolling CSV button should exist');
      assert.equal(await rolling.isVisible(), false, 'nothing to download before calculation');
      const a = Array.from({ length: 20 }, (_, i) => i < 5 ? 1 : i);
      await page.locator('#seriesALabel').fill('=untrusted-label');
      await page.locator('#seriesA').fill(a.join(','));
      await page.locator('#seriesB').fill(a.join(','));
      await page.locator('#calculateBtn').click();
      const getCsv = async button => {
        const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
        return [download.suggestedFilename(), fs.readFileSync(await download.path(), 'utf8')];
      };
      page.on('request', req => outgoing.push(req.url()));
      const [name, ten] = await getCsv(rolling);
      assert.equal(name, 'fynx-correlation-rolling-windows.csv');
      const rows = value => value.replace(/^\uFEFF/, '').trim().split('\r\n');
      assert.equal(rows(ten).length, 12);
      assert.equal(rows(ten)[0], 'First pair,Last pair,Pairs per window,Pearson r,Status');
      assert.match(rows(ten)[1], /^1,10,10,0?\.?\d+,Available$/);
      assert.match(rows(ten).at(-1), /^11,20,10,0?\.?\d+,Available$/);
      assert.ok(Math.abs(Number(rows(ten)[1].split(',')[3]) - 1) < 1e-12);
      assert.ok(!ten.includes('untrusted-label'));
      assert.match(await page.locator('#rollExportStatus').textContent(), /11 windows/);
      await page.locator('#rollWindow').selectOption('5');
      assert.equal(await page.locator('#rollExportStatus').textContent(), '');
      const [, five] = await getCsv(rolling);
      assert.equal(rows(five).length, 17);
      assert.equal(rows(five)[1], '1,5,5,,Unavailable');
      assert.match(rows(five).at(-1), /^16,20,5,0?\.?\d+,Available$/);
      assert.deepEqual(outgoing, [], 'rolling export must stay on-device');
      const [pairedName, paired] = await getCsv(page.getByRole('button', { name: 'Download paired CSV' }));
      assert.equal(pairedName, 'fynx-correlation-paired-observations.csv');
      assert.equal(rows(paired).length, 21);
      await page.locator('#seriesA').fill([-2, -1, 0, 1, 2, ...a.slice(5)].join(','));
      await page.locator('#seriesB').fill([1, -2, 2, -2, 1, ...a.slice(5)].join(','));
      await page.locator('#calculateBtn').click();
      const [, zero] = await getCsv(rolling);
      assert.equal(rows(zero)[1], '1,5,5,0,Available', 'actual zero is not an unavailable window');
      assert.deepEqual(outgoing, [], 'recalculating and exporting remain on-device');
      await page.locator('#seriesB').fill('1,2');
      assert.equal(await rolling.isVisible(), false, 'edits invalidate the export');
      await page.locator('#calculateBtn').click();
      assert.equal(await rolling.isVisible(), false, 'invalid calculation cannot export');
      await page.locator('#seriesA').fill('1,2,3,4,5');
      await page.locator('#seriesB').fill('1,2,3,4,5');
      await page.locator('#calculateBtn').click();
      assert.equal(await rolling.isVisible(), false, 'short valid sample has paired export only');
      assert.equal(await page.locator('#exportCsvBtn').isEnabled(), true);
      await page.locator('#clearBtn').click();
      assert.equal(await page.locator('#exportCsvBtn').isEnabled(), false);
      console.log(`PASS rolling downloads and existing paired CSV at ${width}px`);
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
