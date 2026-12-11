const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const origin = 'https://calculator.test';
const route = '/tools/basic-calculator';
const host = '[data-basic-calculator]';
const allowed = new Map([
  [route, 'tools/basic-calculator.html'],
  ['/assets/js/basic-calculator.js', 'assets/js/basic-calculator.js'],
  ...['funded-system', 'site-design', 'discovery'].map(name =>
    ['/assets/' + name + '.css', 'assets/' + name + '.css'])
]);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.FYNX_CHROMIUM_PATH || undefined });
  try {
    for (const { width, touch, js } of [
      { width: 1365, touch: false, js: true },
      { width: 320, touch: true, js: true },
      { width: 390, touch: false, js: false }
    ]) {
      const page = await browser.newPage({
        viewport: { width, height: 720 }, hasTouch: touch, javaScriptEnabled: js
      });
      await page.route('**/*', req => {
        const url = new URL(req.request().url());
        const file = url.origin === origin && allowed.get(url.pathname);
        return file ? req.fulfill({ path: path.join(root, file) }) : req.abort();
      });
      await page.goto(origin + route);
      const jump = page.getByRole('link', { name: 'Jump to calculator' });
      assert.equal(await jump.count(), 1);
      if (touch) await jump.tap();
      else {
        await jump.focus();
        await page.keyboard.press('Enter');
      }
      await page.waitForURL(origin + route + '#calculator-keypad');
      assert.equal(await page.locator(host).evaluate(el => el === document.activeElement), true);
      const fits = await page.locator(host).evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top < innerHeight && rect.bottom > 0;
      });
      assert.equal(fits, true, 'Calculator is in the viewport without clipping horizontally');
      if (js) {
        if (touch) {
          for (const label of ['2', '0', '0', 'Multiply', '5', 'Percent', 'Equals']) {
            await page.locator(host).getByRole('button', { name: label, exact: true }).tap();
          }
        } else {
          await page.keyboard.type('200*5%');
          await page.keyboard.press('Enter');
        }
        assert.equal(await page.locator('[data-calc-display]').textContent(), '10');
        assert.equal(await page.getByRole('button', { name: 'Copy result' }).isEnabled(), true);
        await page.locator(host).focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.locator(':focus').getAttribute('aria-label'), 'Clear');
        const history = page.locator('[data-calc-history]'), summary = history.locator('summary');
        const openHistory = async () => { if (touch) await summary.tap(); else await summary.press('Enter'); };
        await openHistory();
        assert.equal(await history.evaluate(el => el.open), true);
        assert.match(await history.locator('li p').innerText(), /200×5% = 10/);
        const use = history.getByRole('button', {name:'Use result 10 from 200×5%'});
        if (touch) await use.tap(); else await use.press('Enter');
        assert.equal(await page.locator(host).evaluate(el => el === document.activeElement), true);
        if (touch) {
          for (const label of ['Multiply','3','Equals']) await page.locator(host).getByRole('button',{ name: label, exact: true }).tap();
        } else {
          await page.keyboard.type('*3');
          await page.keyboard.press('Enter');
        }
        assert.equal(await page.locator('[data-calc-display]').textContent(),'30');
        assert.equal(await history.locator('li p').first().innerText(),'10×3 = 30');
        assert.equal(await history.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1),true);
        await history.getByRole('button',{name:'Clear history'}).click();
        assert.equal(await history.locator('li').count(),0);
        assert.equal(await page.locator('[data-calc-display]').textContent(),'30');
        assert.equal(await summary.evaluate(el => el === document.activeElement),true);
        await page.reload();
        await openHistory();
        assert.equal(await history.locator('li').count(),0,'history does not survive a reload');

      } else {
        assert.equal(await page.locator(host + ' noscript p').isVisible(), true);
        assert.equal(await page.locator('[data-calc-history]').isVisible(),false);
        assert.equal(await page.getByText('Worked example', { exact: true }).isVisible(), true);
      }
      await page.goto('about:blank');
      const direct = await page.goto(origin + route + '#calculator-keypad');
      assert.equal(direct?.ok(), true);
      assert.equal(await page.locator(host).evaluate(el => el === document.activeElement), true);
      assert.equal(await page.locator(host).getAttribute('id'), 'calculator-keypad');
      await page.close();
      console.log('PASS', width, touch ? 'touch' : 'keyboard', js ? 'JS' : 'no JS');
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
