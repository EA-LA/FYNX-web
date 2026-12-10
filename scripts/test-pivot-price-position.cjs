'use strict';
// Pivot Points "Where price sits" + "All methods for this candle" (site-qa run 99),
// run against the page's real inline scripts. Expected values from an independent Python check.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const page = readFileSync(join(__dirname, '..', 'tools', 'pivot.html'), 'utf8');
const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
const main = inline.find(s => s.includes('function renderResult('));
const extras = inline.find(s => s.includes('FynxPivotExtras = {'));
assert.ok(main && extras, 'Pivot scripts must exist');

function run(values) {
  const dom = new JSDOM(page, { url: 'https://www.fynxfinanceworld.com/tools/pivot.html', runScripts: 'outside-only' });
  dom.window.eval(main + '\n' + extras);
  const doc = dom.window.document;
  for (const [id, v] of Object.entries(values)) doc.getElementById(id).value = v;
  doc.getElementById('calculateBtn').click();
  return dom;
}
const text = (dom, id) => { const el = dom.window.document.getElementById(id); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; };
// Level values only: the run-105 bracket marks (glyph + screen-reader text) are checked separately below.
const table = dom => [...dom.window.document.querySelectorAll('#pxCompare tr')].map(tr => [...tr.cells].map(td => { const c = td.cloneNode(true); c.querySelectorAll('.px-mk,.px-sr').forEach(n => n.remove()); return c.textContent.trim(); }));
const tableMarks = dom => { const doc = dom.window.document; const heads = [...doc.querySelectorAll('#pxCompare thead th')].map(th => (th.querySelector('.px-long') || th).textContent.trim()); return [...doc.querySelectorAll('#pxCompare td.px-near')].map(td => { const tr = td.parentElement; return `${heads[[...tr.cells].indexOf(td)]} ${tr.cells[0].textContent.trim()} ${td.querySelector('.px-mk').textContent}`; }).sort(); };
const EUR = { high: '1.08950', low: '1.08120', close: '1.08610' };

test('classic: price between PP and R1 with distances and the closer level', () => {
  const dom = run({ ...EUR, method: 'classic', price: '1.08702' });
  const t = text(dom, 'pxPosition');
  assert.match(t, /Price 1\.08702 sits between PP and R1\./);
  assert.match(t, /Next level up: R1 1\.09000, 0\.00298 away \(\+0\.27%\)/);
  assert.match(t, /Next level down: PP 1\.08560, 0\.00142 away \(−0\.13%\)/);
  assert.match(t, /Closer level: PP\./);
});

test('all methods table: chosen method first, every level matches the formulas', () => {
  const dom = run({ ...EUR, method: 'camarilla', price: '1.08702' });
  const rows = table(dom);
  assert.deepEqual(rows[0].map(c => c.replace(/(Camarilla|Fibonacci|Classic|Woodie).*/, '$1')), ['Level', 'Camarilla', 'Classic', 'Fibonacci', 'Woodie']);
  const get = k => rows.find(r => r[0] === k);
  assert.deepEqual(get('R4'), ['R4', '1.09067', '–', '–', '–']);
  assert.deepEqual(get('R1'), ['R1', '1.08686', '1.09000', '1.08877', '1.09025']);
  assert.deepEqual(get('PP'), ['PP', '1.08560', '1.08560', '1.08560', '1.08573']);
  assert.deepEqual(get('S3'), ['S3', '1.08382', '1.07340', '1.07730', '1.07365']);
  assert.match(text(dom, 'pxPosition'), /between R1 and R2.*R2 1\.08762, 0\.00060 away \(\+0\.06%\).*R1 1\.08686, 0\.00016 away \(−0\.01%\)/);
});

test('price above every level, exactly at a level, invalid and blank', () => {
  let dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '130' });
  assert.match(text(dom, 'pxPosition'), /above every Classic level\..*Next level down: R3 120\.00, 10\.00 away \(−7\.69%\)/);
  assert.doesNotMatch(text(dom, 'pxPosition'), /Next level up/);
  dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '105' });
  assert.match(text(dom, 'pxPosition'), /Price 105\.00 is at PP\..*Next level up: R1 110\.00.*Next level down: S1 100\.00/);
  dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '-1' });
  assert.match(text(dom, 'pivotExtras'), /Enter a current price above 0/);
  dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '' });
  assert.equal(text(dom, 'pxPosition'), null);
  assert.ok(text(dom, 'pxCompare'));
});

test('typing a price updates live; changing the candle or Clear hides the extras', () => {
  const dom = run({ ...EUR, method: 'classic' });
  const doc = dom.window.document;
  const price = doc.getElementById('price');
  price.value = '1.07000';
  price.dispatchEvent(new dom.window.Event('input'));
  assert.match(text(dom, 'pxPosition'), /below every Classic level\..*Next level up: S3 1\.07340/);
  doc.getElementById('high').value = '1.09';
  doc.getElementById('high').dispatchEvent(new dom.window.Event('input'));
  assert.equal(doc.getElementById('pivotExtras').hidden, true);
  doc.getElementById('calculateBtn').click();
  assert.equal(doc.getElementById('pivotExtras').hidden, false);
  doc.getElementById('clearBtn').click();
  assert.equal(doc.getElementById('pivotExtras').hidden, true);
  assert.equal(price.value, '');
  doc.getElementById('low').value = '120'; doc.getElementById('high').value = '110'; doc.getElementById('close').value = '115';
  doc.getElementById('calculateBtn').click();
  assert.equal(doc.getElementById('pivotExtras').hidden, true, 'no extras next to an error');
});

// [site-qa] run 103: the level cards that bracket the current price are marked.
const marks = dom => Object.fromEntries([...dom.window.document.querySelectorAll('#resultArea .px-mark')].map(el => [el.dataset.level, el.querySelector('.px-tag').textContent]));

test('level cards: next level up/down and price-at-level are marked and follow the price input', () => {
  let dom = run({ ...EUR, method: 'classic', price: '1.08702' });
  assert.deepEqual(marks(dom), { PP: '↓ Next down', R1: '↑ Next up' });
  dom = run({ ...EUR, method: 'camarilla', price: '1.08702' });
  assert.deepEqual(marks(dom), { R1: '↓ Next down', R2: '↑ Next up' });
  dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '105' });
  assert.deepEqual(marks(dom), { PP: '● Price here', R1: '↑ Next up', S1: '↓ Next down' });
  dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '130' });
  assert.deepEqual(marks(dom), { R3: '↓ Next down' });
  // Typing a new price re-marks; clearing it removes every mark and tag.
  const doc = dom.window.document, price = doc.getElementById('price');
  price.value = '96'; price.dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual(marks(dom), { S1: '↑ Next up', S2: '↓ Next down' });
  price.value = ''; price.dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual(marks(dom), {});
  assert.equal(doc.querySelectorAll('#resultArea .px-tag').length, 0);
  dom = run({ high: '110', low: '100', close: '105', method: 'classic', price: '-1' });
  assert.deepEqual(marks(dom), {});
});

test('all methods table marks, per method, the levels that bracket the current price (run 105)', () => {
  // Hand-checked: H110 L100 C108. Classic PP 106 R1 112; Fib PP 106 R1 109.82; Woodie PP 106.5 R1 113;
  // Camarilla R1 108.917 R2 109.833. Price 109 sits between those pairs.
  let dom = run({ high: '110', low: '100', close: '108', method: 'classic', price: '109' });
  assert.deepEqual(tableMarks(dom), ['Camarilla R1 ↓', 'Camarilla R2 ↑', 'Classic PP ↓', 'Classic R1 ↑', 'Fibonacci PP ↓', 'Fibonacci R1 ↑', 'Woodie PP ↓', 'Woodie R1 ↑']);
  assert.match(text(dom, 'pxCompare'), /Shaded: in each column, the nearest level above and below your current price 109\.00/);
  assert.match(dom.window.document.querySelector('#pxCompare td.px-near .px-sr').textContent, /next level (up|down)/);
  // At an exact level: Classic/Fib PP 106 at the price; Woodie PP 106.5 is next up.
  dom = run({ high: '110', low: '100', close: '108', method: 'classic', price: '106' });
  const m = tableMarks(dom);
  assert.ok(m.includes('Classic PP ●') && m.includes('Classic R1 ↑') && m.includes('Classic S1 ↓'));
  assert.ok(m.includes('Woodie PP ↑') && m.includes('Woodie S1 ↓'));
  // Above every level: only the top level of each column is marked (down).
  dom = run({ high: '110', low: '100', close: '108', method: 'classic', price: '200' });
  assert.deepEqual(tableMarks(dom), ['Camarilla R4 ↓', 'Classic R3 ↓', 'Fibonacci R3 ↓', 'Woodie R3 ↓']);
  // No price, or an invalid one: no marks and no shading note.
  for (const price of ['', '-1']) {
    dom = run({ high: '110', low: '100', close: '108', method: 'classic', price });
    assert.deepEqual(tableMarks(dom), []);
    assert.doesNotMatch(text(dom, 'pxCompare'), /Shaded/);
  }
});

// [site-qa] run 108: "Where the methods agree" (3+ methods within 5% of the candle's range). Expected zones from an
// independent Python grouping of the same formulas.
const zones = dom => [...dom.window.document.querySelectorAll('#pxAgree .px-zone')].map(li => li.textContent.replace(/\s+/g, ' ').trim());

test('where the methods agree: stock candle, with distance from the current price', () => {
  const dom = run({ high: '110', low: '100', close: '108', method: 'classic', price: '109' });
  const z = zones(dom);
  assert.equal(z.length, 4);
  assert.match(z[0], /^116\.00 – 116\.50 · 3 methods.*Classic R2, Fibonacci R3, Woodie R2\. 7\.00 above your price \(\+6\.42%\)\.$/);
  assert.match(z[1], /^106\.00 – 106\.50 · 4 methods.*Classic PP.*Woodie PP\. 2\.50 below your price \(−2\.29%\)\.$/);
  assert.match(z[2], /^102\.00 – 102\.50 · 3 methods.*Classic S1, Fibonacci S1, Camarilla S4\./);
  assert.match(z[3], /^96\.00 – 96\.50 · 3 methods.*Classic S2, Fibonacci S3, Woodie S2\./);
  assert.match(text(dom, 'pxAgree'), /within 0\.50 of each other \(5% of the candle's range\)/);
});

test('where the methods agree: FX candle, price inside a zone, no price, flat candle', () => {
  let dom = run({ ...EUR, method: 'woodie', price: '1.08550' });
  const z = zones(dom);
  assert.deepEqual(z.map(t => t.split(' · ')[0]), ['1.09390 – 1.09403', '1.08534 – 1.08573', '1.08154 – 1.08195', '1.07730 – 1.07743']);
  assert.match(z[1], /4 methods.*Your price is inside this area\.$/);
  dom = run({ ...EUR, method: 'classic', price: '' });
  assert.equal(zones(dom).length, 4);
  assert.doesNotMatch(text(dom, 'pxAgree'), /your price/);
  dom = run({ high: '100', low: '100', close: '100', method: 'classic', price: '' });
  assert.equal(text(dom, 'pxAgree'), null);
});

test('all methods table keeps full method names and marks every pivot level as a row header', () => {
  const dom = run({ ...EUR, method: 'camarilla', price: '1.08702' });
  try {
    const doc = dom.window.document;
    const columns = [...doc.querySelectorAll('#pxCompare thead th')];
    assert.equal(columns[0].textContent, 'Level');
    assert.deepEqual(columns.slice(1).map(th => th.getAttribute('aria-label')), ['Camarilla', 'Classic', 'Fibonacci', 'Woodie']);
    assert(columns.every(th => th.scope === 'col'));
    assert(columns.slice(1).every(th => th.querySelector('.px-short').getAttribute('aria-hidden') === 'true'), 'visual abbreviations are not repeated');
    const rowHeads = [...doc.querySelectorAll('#pxCompare tbody th[scope="row"]')];
    assert.deepEqual(rowHeads.map(th => th.textContent), ['R4', 'R3', 'R2', 'R1', 'PP', 'S1', 'S2', 'S3', 'S4']);
    assert(rowHeads.every(th => th.cellIndex === 0 && th.parentElement.querySelectorAll('td').length === 4));
  } finally {
    dom.window.close();
  }
});

test('comparison scroll hint and keyboard tab stop follow horizontal overflow on resize', () => {
  const dom = run({ ...EUR, method: 'classic' });
  try {
    const { document: doc, Event } = dom.window;
    const wrap = doc.querySelector('#pxCompare .px-wrap');
    const title = doc.getElementById(wrap.getAttribute('aria-labelledby'));
    assert.equal(wrap.getAttribute('role'), 'region');
    assert.equal(title.textContent, 'All methods for this candle');

    let viewportWidth = 600;
    Object.defineProperties(wrap, {
      scrollWidth: { get: () => 500 },
      clientWidth: { get: () => viewportWidth }
    });
    function expectOverflow(overflows) {
      dom.window.dispatchEvent(new Event('resize'));
      assert.equal(doc.getElementById('pxCompare').classList.contains('px-scrolls'), overflows);
      assert.equal(wrap.getAttribute('tabindex'), overflows ? '0' : null);
      assert.equal(wrap.getAttribute('aria-describedby'), overflows ? 'pxCompareHint' : null);
    }
    expectOverflow(false);
    viewportWidth = 280;
    expectOverflow(true);
    assert.match(doc.getElementById('pxCompareHint').textContent, /Left and Right Arrow keys/);
    viewportWidth = 600;
    expectOverflow(false);

    doc.getElementById('clearBtn').click();
    assert.equal(doc.getElementById('pxCompare'), null);
    dom.window.dispatchEvent(new Event('resize'));
  } finally {
    dom.window.close();
  }
});

test('comparison CSV uses displayed numeric levels, selected method first, and blank unavailable levels', () => {
  const dom = run({ high: '11100', low: '10000', close: '10500', method: 'camarilla', price: '10500' });
  try {
    const doc = dom.window.document;
    const link = doc.querySelector('#pxCompare a.px-export');
    assert.equal(link.getAttribute('download'), 'fynx-pivot-levels.csv');
    const href = link.getAttribute('href');
    assert.ok(href.startsWith('data:text/csv;charset=utf-8,'));
    const csv = decodeURIComponent(href.split(',')[1]);
    const rows = csv.trimEnd().split('\r\n').map(line => line.split(','));
    assert.deepEqual(rows[0], ['Level', 'Camarilla', 'Classic', 'Fibonacci', 'Woodie']);
    assert.deepEqual(rows.map(r => r[0]), ['Level', 'R4', 'R3', 'R2', 'R1', 'PP', 'S1', 'S2', 'S3', 'S4']);
    assert.deepEqual(rows[1], ['R4', '11105.00', '', '', '']);
    assert.deepEqual(rows[5], ['PP', '10533.33', '10533.33', '10533.33', '10525.00']);
    assert.ok(rows.every(r => r.length === 5));
    assert.ok(rows.slice(1).every(r => r.slice(1).every(v => v === '' || /^-?\d+\.\d{2}$/.test(v))));
    const price = doc.getElementById('price');
    price.value = '11000'; price.dispatchEvent(new dom.window.Event('input'));
    assert.equal(doc.querySelector('#pxCompare a.px-export').getAttribute('href'), href);
    const high = doc.getElementById('high');
    high.value = '11200'; high.dispatchEvent(new dom.window.Event('input'));
    assert.equal(doc.querySelector('a.px-export'), null, 'edited inputs must remove the stale download');
    doc.getElementById('calculateBtn').click();
    assert.notEqual(doc.querySelector('a.px-export').getAttribute('href'), href);
    doc.getElementById('clearBtn').click();
    assert.equal(doc.querySelector('a.px-export'), null);
  } finally {
    dom.window.close();
  }
});

test('comparison CSV retains FX display precision and is absent for invalid candle inputs', () => {
  const dom = run({ ...EUR, method: 'classic' });
  try {
    const doc = dom.window.document;
    const href = doc.querySelector('a.px-export').getAttribute('href');
    const csv = decodeURIComponent(href.split(',')[1]);
    assert.match(csv, /PP,1\.08560,1\.08560,1\.08573,1\.08560/);
    doc.getElementById('high').value = '1';
    doc.getElementById('calculateBtn').click();
    assert.equal(doc.querySelector('a.px-export'), null);
  } finally {
    dom.window.close();
  }
});


test('finite candle inputs that overflow any pivot method reject the whole calculation', () => {
  for (const method of ['classic', 'fibonacci', 'woodie', 'camarilla']) {
    for (const candle of [
      { high: '1e308', low: '1e308', close: '1e308' },
      { high: '1e308', low: '-1e308', close: '0' },
      { high: '7e307', low: '5e307', close: '6e307' },
      // Classic stays finite here; Woodie's twice-weighted close overflows.
      { high: '6e307', low: '3e307', close: '5e307' }
    ]) {
      const dom = run({ ...candle, method });
      try {
        const doc = dom.window.document;
        assert.match(text(dom, 'resultArea'), /exceed the supported calculation range/);
        assert.equal(doc.querySelector('#resultArea [data-level]'), null);
        assert.equal(doc.getElementById('pivotExtras').hidden, true);
        assert.equal(doc.querySelector('#pxCompare'), null);
        assert.equal(doc.querySelector('a.px-export'), null);
        for (const [id, value] of Object.entries(EUR)) doc.getElementById(id).value = value;
        doc.getElementById('calculateBtn').click();
        assert.ok(doc.querySelector('#resultArea [data-level="PP"]'));
        assert.equal(doc.getElementById('pivotExtras').hidden, false);
        assert.ok(doc.querySelector('a.px-export'));
      } finally {
        dom.window.close();
      }
    }
  }
});

test('live Current Price updates preserve the comparison position, but a new calculation starts at the selected method', () => {
  const dom = run({...EUR, method:'camarilla', price:'1.08702'});
  try {
    const doc = dom.window.document, price = doc.getElementById('price');
    const scroll = () => doc.querySelector('#pxCompare .px-wrap');
    scroll().scrollLeft = 37;
    price.focus();
    price.value = '1.25';
    price.dispatchEvent(new dom.window.Event('input'));
    assert.equal(scroll().scrollLeft, 37);
    assert.equal(doc.activeElement, price);
    assert.match(text(dom, 'pxPosition'), /above every Camarilla level/i);
    doc.getElementById('calculateBtn').click();
    assert.equal(scroll().scrollLeft, 0);
  } finally { dom.window.close(); }
});

test('prices on either side of a rounded pivot keep their true direction and export bytes', () => {
  const dom = run({ high:'1.12', low:'1.08', close:'1.10', method:'classic', price:'1.104' });
  try {
    const doc = dom.window.document, price = doc.getElementById('price');
    const csv = doc.querySelector('a.px-export').href;
    assert.match(text(dom,'pxPosition'), /Price 1\.104 sits between PP and R1/);
    assert.match(text(dom,'pxPosition'), /Next level down: PP 1\.100, 0\.004 away/);
    assert.deepEqual(marks(dom), { PP:'↓ Next down', R1:'↑ Next up' });
    assert.ok(tableMarks(dom).includes('Classic PP ↓'));
    price.value = '1.096'; price.dispatchEvent(new dom.window.Event('input'));
    assert.match(text(dom,'pxPosition'), /Price 1\.096 sits between S1 and PP/);
    assert.deepEqual(marks(dom), { PP:'↑ Next up', S1:'↓ Next down' });
    assert.equal(doc.querySelector('a.px-export').href,csv);
  } finally { dom.window.close(); }
});

test('roundoff at an exact pivot is not mistaken for a distinct level', () => {
  const dom = run({ high:'0.3', low:'0.1', close:'0.2', method:'classic', price:'0.2' });
  try { assert.match(text(dom,'pxPosition'), /is at PP/); assert.equal(marks(dom).PP,'● Price here'); }
  finally { dom.window.close(); }
});

test('changing the agreement width only updates grouping and Clear restores 5%', () => {
  const dom = run({ high: '110', low: '100', close: '108', method: 'classic', price: '109' });
  try {
    const doc = dom.window.document;
    const sel = doc.getElementById('pivotAgreement');
    assert.ok(sel);
    assert.equal(sel.value, '5');
    const compare = doc.querySelector('#pxCompare');
    const csv = compare.querySelector('a[download]').href;
    const before = zones(dom);
    const change = n => { sel.value = n; sel.dispatchEvent(new dom.window.Event('change')); };
    sel.focus();
    change('1');
    assert.match(text(dom, 'pxAgree'), /within 0\.10 of each other \(1%/);
    assert.notDeepEqual(zones(dom), before);
    assert.equal(doc.querySelector('#pxCompare'), compare);
    assert.equal(compare.querySelector('a[download]').href, csv);
    assert.equal(doc.activeElement, sel);
    change('10');
    assert.match(text(dom, 'pxAgree'), /within 1\.00 of each other \(10%/);
    change('5');
    assert.deepEqual(zones(dom), before);
    doc.getElementById('high').dispatchEvent(new dom.window.Event('input'));
    change('2');
    assert.equal(text(dom, 'pxAgree'), null, 'changing zone width must not revive stale candle results');
    doc.getElementById('calculateBtn').click();
    assert.match(text(dom, 'pxAgree'), /within 0\.20 of each other \(2%/);
    doc.getElementById('clearBtn').click();
    assert.equal(sel.value, '5');
  } finally { dom.window.close(); }
});
