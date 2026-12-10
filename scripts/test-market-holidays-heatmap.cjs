'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'market-holidays.html'), 'utf8');
assert.match(html, /if \(state\.view === "heatmap"\) renderHeatmap\(items\);/, 'the heatmap must receive the same filtered items as the list');
assert.match(html, /Heatmap counts events matching your Region, Market Type, Schedule Type and High Impact filters/, 'the explanation must reflect filtered data');

const match = html.match(/(function renderHeatmap\(items\) \{[\s\S]*?\n    \})\n\n    \/\* ------------------------------ View switching/);
assert.ok(match, 'find the actual production heatmap function');

function element(tag) {
  return { tag, children: [], textContent: '', appendChild(child) { this.children.push(child); } };
}

function render(items) {
  const tbody = element('tbody');
  const year = element('span');
  vm.runInNewContext(match[1] + '\nrenderHeatmap(items);', {
    items,
    state: { year: 2026 },
    heatYear: year,
    heatBody: tbody,
    monthNames: ['January','February','March','April','May','June','July','August','September','October','November','December'],
    document: { createElement: element }
  });
  return { tbody, year };
}

const all = [
  { date: new Date(2026, 0, 2), regions: ['Americas'], impact: 'high' },
  { date: new Date(2026, 0, 9), regions: ['Americas'], impact: 'low' },
  { date: new Date(2026, 2, 3), regions: ['Europe'], impact: 'high' },
  { date: new Date(2025, 0, 4), regions: ['Asia'], impact: 'high' }
];
const full = render(all.filter(item => item.date.getFullYear() === 2026));
assert.equal(full.tbody.children.length, 3, 'three region rows');
assert.equal(full.year.textContent, '2026');
assert.equal(full.tbody.children[0].children[0].scope, 'row', 'region labels are table row headers');
assert.equal(full.tbody.children[0].children[1].children[0].textContent, '2', 'January Americas shows two events');
assert.equal(full.tbody.children[1].children[3].children[0].textContent, '1', 'March Europe shows one event');
assert.equal(full.tbody.children[2].children[1].children[0].textContent, '0', 'empty cells show zero explicitly');
assert.match(full.tbody.children[0].children[1].children[0].title, /Americas, January: 2 events/);

const highImpact = render(all.filter(item => item.date.getFullYear() === 2026 && item.impact === 'high'));
assert.equal(highImpact.tbody.children[0].children[1].children[0].textContent, '1', 'filtered input changes the heatmap count');
assert.equal(highImpact.tbody.children[1].children[3].children[0].textContent, '1', 'other regions remain accurate');
console.log('Market Holidays heatmap regression checks passed');

// Exercise the real free Market Holidays page, with its actual bundled holiday data.
{
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/tools/market-holidays.html', runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const doc = window.document;
    const get = id => doc.getElementById(id);
    window.eval(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'exchange-holidays.js'), 'utf8'));
    const controller = [...doc.scripts].find(script => script.textContent.includes('function setView(v)'));
    assert.ok(controller, 'real page includes the controller');
    window.eval(controller.textContent);

    const names = ['List', 'Timeline', 'Heatmap'];
    const verifyView = name => {
      for (const n of names) {
        const button = get('view' + n), active = n === name;
        assert.equal(button.getAttribute('aria-pressed'), String(active), n + ' pressed state');
        assert.equal(button.classList.contains('toggleOn'), active, n + ' visual state');
        assert.equal(button.getAttribute('aria-controls'), 'sec' + n);
        assert.equal(get('sec' + n).classList.contains('hidden'), !active, n + ' panel visibility');
      }
    };
    verifyView('List');
    const year = get('yearSel');
    year.value = '2026';
    year.dispatchEvent(new window.Event('change', { bubbles: true }));
    const total = Number(get('count').textContent);
    assert.ok(total > 0);
    // Rendered holiday cards must allow their summary and detail grid to shrink.
    // CSS layout itself is checked in a real browser rather than JSDOM.
    const renderedCards = [...get('cards').querySelectorAll('.card')];
    assert.equal(renderedCards.length, total);
    for (const card of renderedCards) {
      const summary = card.querySelector('.rowTop > .holiday-card-summary');
      const details = card.querySelector('.holiday-card-details');
      assert.ok(summary?.querySelector('.hName')?.textContent.trim());
      assert.ok(summary.querySelector('.dateLine').textContent.trim());
      assert.equal(summary.style.minWidth, '', 'no fixed inline minimum width');
      assert.ok(details, 'responsive detail grid is rendered');
      assert.equal(details.children.length, 2, 'exchange and region groups remain intact');
      assert.equal(details.style.gridTemplateColumns, '', 'no forced inline two-column layout');
      assert.ok(card.querySelector('.impactText'), 'trading impact remains visible');
    }
    const impact = get('impactBtn');
    assert.equal(impact.getAttribute('aria-pressed'), 'false');
    impact.click();
    assert.equal(impact.getAttribute('aria-pressed'), 'true');
    assert.ok(impact.classList.contains('toggleOn'));
    const filteredCount = Number(get('count').textContent);
    assert.ok(filteredCount > 0 && filteredCount < total, 'toggle still applies the existing high-impact filter');

    for (const view of ['Timeline', 'Heatmap', 'List']) {
      const button = get('view' + view);
      button.focus();
      button.click();
      verifyView(view);
      assert.equal(doc.activeElement, button, 'view switch leaves focus on the active button');
      assert.equal(impact.getAttribute('aria-pressed'), 'true', 'filter stays active across views');
      assert.equal(Number(get('count').textContent), filteredCount);
    }

    impact.click();
    assert.equal(impact.getAttribute('aria-pressed'), 'false');
    assert.equal(impact.classList.contains('toggleOn'), false);
    assert.equal(Number(get('count').textContent), total);
    verifyView('List');

    // Thanksgiving has both a cash-equity closure and an FX warning. The timeline
    // must retain both records on the same day and omit filtered-out records.
    get('regionSel').value = 'Americas';
    get('regionSel').dispatchEvent(new window.Event('change', { bubbles: true }));
    get('viewTimeline').click();
    for (let i = 0; i < 10; i++) get('nextMonth').click();
    assert.equal(get('timelineTitle').textContent, 'November 2026');
    const day = (number) => get('timelineGrid').children[number - 1];
    const namesOn = number => [...day(number).querySelectorAll('.dayName')].map(node => node.textContent);
    const statesOn = number => [...day(number).querySelectorAll('.dayMarketStatus')].map(node => node.textContent);
    const stockHoliday = 'Thanksgiving Day', fxWarning = 'Thanksgiving (FX Liquidity)';
    assert.deepEqual(namesOn(26), [stockHoliday, fxWarning]);
    assert.deepEqual(statesOn(26), ['Market Closed', 'Liquidity Warning'], 'both status labels are visible without hover');
    assert.match(day(26).title, /Thanksgiving Day · Market Closed/);
    assert.match(day(26).title, /Thanksgiving \(FX Liquidity\) · Liquidity Warning/);
    assert.ok(day(26).querySelector('.impactHigh'));
    assert.deepEqual(namesOn(27), ['Day After Thanksgiving (Early Close)']);
    assert.deepEqual(statesOn(27), ['Early Close']);
    assert.deepEqual(namesOn(25), []);
    assert.deepEqual(statesOn(25), [], 'absence of events does not imply the market is open');
    const market = get('marketSel');
    function marketOnly(value) {
      market.value = value;
      market.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    marketOnly('Forex');
    assert.deepEqual(namesOn(26), [fxWarning]);
    assert.deepEqual(statesOn(26), ['Liquidity Warning']);
    assert.ok(day(26).querySelector('.impactMed'));
    assert.deepEqual(namesOn(27), []);
    marketOnly('Stocks');
    assert.deepEqual(namesOn(26), [stockHoliday]);
    assert.deepEqual(namesOn(27), ['Day After Thanksgiving (Early Close)']);
    marketOnly('all');
    impact.click();
    assert.deepEqual(namesOn(26), [stockHoliday], 'high impact filter omits the medium FX warning');

    const title = get('timelineTitle');
    const prev = get('prevMonth');
    const next = get('nextMonth');
    assert.equal(title.getAttribute('role'), 'status', 'the visible month can be announced when it changes');
    assert.equal(prev.getAttribute('aria-label'), 'Previous month');
    assert.equal(next.getAttribute('aria-label'), 'Next month');

    next.focus();
    next.click();
    assert.equal(title.textContent, 'December 2026');
    assert.equal(next.getAttribute('aria-disabled'), 'true');
    assert.equal(next.disabled, false, 'December does not remove the focused button from the tab order');
    assert.equal(doc.activeElement, next);
    const dayAtEnd = get('timelineGrid').firstElementChild;
    next.click();
    assert.equal(get('timelineGrid').firstElementChild, dayAtEnd, 'extra activation at December does not redraw');

    prev.focus();
    for (let i = 0; i < 11; i++) prev.click();
    assert.equal(title.textContent, 'January 2026');
    assert.equal(prev.getAttribute('aria-disabled'), 'true');
    assert.equal(prev.disabled, false, 'January does not remove the focused button from the tab order');
    assert.equal(doc.activeElement, prev);
    prev.click();
    assert.equal(title.textContent, 'January 2026');
    next.click();
    assert.equal(title.textContent, 'February 2026', 'the opposite arrow remains usable');
    year.value = '2025';
    year.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(title.textContent, 'January 2025');
    assert.equal(next.getAttribute('aria-disabled'), 'false');

    // The date lookup uses the same scoped entries without altering the main
    // calendar year, selected view, or the dataset available for ICS export.
    const dayLookup = get('holidayDateLookup');
    const dayStatus = get('holidayDateStatus');
    const dayMatches = get('holidayDateMatches');
    const publish = (input, value, event = 'change') => {
      input.value = value;
      input.dispatchEvent(new window.Event(event, { bubbles: true }));
    };
    assert.equal(dayLookup.disabled, false);
    assert.equal(dayLookup.min, '2025-01-01');
    assert.equal(dayLookup.max, '2029-12-31');
    assert.equal(dayStatus.getAttribute('role'), 'status');
    publish(year, '2027');
    publish(market, 'all');
    if (impact.getAttribute('aria-pressed') === 'true') impact.click();
    const before = get('count').textContent;
    publish(dayLookup, '2026-11-26', 'input');
    assert.match(dayStatus.textContent, /2 matching entries for Nov 26, 2026/);
    assert.match(dayMatches.textContent, /Thanksgiving Day · Market Closed · NYSE, NASDAQ/);
    assert.match(dayMatches.textContent, /Thanksgiving \(FX Liquidity\) · Liquidity Warning/);
    assert.equal(get('count').textContent, before);
    assert.equal(get('yearTxt').textContent, '2027');
    const selections = [];
    window.FynxHolidayCalendarExport = {
      download(entries, year) {
        selections.push({ count: entries.length, year });
        return { count: entries.length, name: 'fixture.ics' };
      }
    };
    get('downloadHolidays').click();
    assert.deepEqual(selections, [{ count: Number(before), year: 2027 }]);

    publish(market, 'Stocks');
    publish(dayLookup, '2026-11-27');
    assert.match(dayStatus.textContent, /1 matching entry for Nov 27, 2026/);
    assert.match(dayMatches.textContent, /Early Close.*13:00 America\/New_York/);
    publish(dayLookup, '2026-11-25');
    assert.match(dayStatus.textContent, /No matching entries.*under these filters/);
    assert.match(get('holidayDateCoverage').textContent, /does not mean normal trading hours/);
    assert.equal(dayMatches.hidden, true);
    publish(dayLookup, '2030-01-01');
    assert.equal(dayLookup.getAttribute('aria-invalid'), 'true');
    assert.match(dayStatus.textContent, /2025 through 2029/);
    publish(dayLookup, '');
    assert.equal(dayLookup.hasAttribute('aria-invalid'), false);
    assert.match(dayStatus.textContent, /Choose a date/);
    assert.equal(dayMatches.children.length, 0);
    console.log('Market Holidays date lookup: exact matching, filters, date bounds and independent calendar export passed.');

    // One action clears only market filters; keep the selected year, month,
    // view, and independent date lookup. Export must use the restored dataset.
    const clear = get('clearHolidayFilters');
    publish(get('regionSel'), 'all');
    publish(market, 'all');
    const unfilteredTotal = Number(get('count').textContent);
    assert.equal(clear.getAttribute('aria-disabled'), 'true');
    get('nextMonth').click();
    const activeMonth = title.textContent;
    const unfilteredDay = '2026-11-26';
    publish(dayLookup, unfilteredDay);
    const unfilteredDayStatus = dayStatus.textContent;
    publish(get('regionSel'), 'Americas');
    publish(market, 'Stocks');
    impact.click();
    assert.equal(clear.getAttribute('aria-disabled'), 'false');
    assert.ok(Number(get('count').textContent) < unfilteredTotal);
    clear.focus();
    clear.click();
    assert.equal(get('regionSel').value, 'all');
    assert.equal(market.value, 'all');
    assert.equal(impact.getAttribute('aria-pressed'), 'false');
    assert.equal(impact.classList.contains('toggleOn'), false);
    assert.equal(Number(get('count').textContent), unfilteredTotal);
    assert.equal(year.value, '2027');
    assert.equal(title.textContent, activeMonth);
    verifyView('Timeline');
    assert.equal(dayLookup.value, unfilteredDay);
    assert.equal(dayStatus.textContent, unfilteredDayStatus);
    assert.equal(clear.getAttribute('aria-disabled'), 'true');
    assert.equal(doc.activeElement, clear);
    const unchanged = get('timelineGrid').firstElementChild;
    clear.click();
    assert.equal(get('timelineGrid').firstElementChild, unchanged, 'inactive clear does not redraw');
    get('downloadHolidays').click();
    assert.deepEqual(selections.at(-1), { count: unfilteredTotal, year: 2027 });
    console.log('Market Holidays clear market filters: state, focus and export checks passed.');

    // The shortcut uses the device civil date at click time, not a UTC date
    // or the selected calendar year. It must preserve the user's filters and view.
    const today = get('holidayDateToday');
    assert.equal(today.disabled, false);
    assert.equal(today.type, 'button');
    const NativeDate = window.Date;
    let fixedTime = new NativeDate(2026, 10, 26, 23, 30).getTime();
    try {
      window.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : [fixedTime])); }
      };
      publish(get('regionSel'), 'Americas');
      publish(market, 'Stocks');
      const scopedCount = get('count').textContent;
      today.focus();
      today.click();
      assert.equal(dayLookup.value, '2026-11-26');
      assert.match(dayStatus.textContent, /1 matching entry for Nov 26, 2026/);
      assert.match(dayMatches.textContent, /Thanksgiving Day · Market Closed/);
      assert.equal(doc.activeElement, today);
      assert.equal(year.value, '2027');
      assert.equal(title.textContent, activeMonth);
      verifyView('Timeline');
      assert.equal(get('regionSel').value, 'Americas');
      assert.equal(market.value, 'Stocks');
      assert.equal(get('count').textContent, scopedCount);
      get('downloadHolidays').click();
      assert.deepEqual(selections.at(-1), { count: Number(scopedCount), year: 2027 });

      fixedTime = new NativeDate(2030, 0, 1, 0, 30).getTime();
      today.click();
      assert.equal(dayLookup.value, '2030-01-01', 're-read device date at every click');
      assert.equal(dayLookup.getAttribute('aria-invalid'), 'true');
      assert.match(dayStatus.textContent, /2025 through 2029/);
      assert.equal(dayMatches.hidden, true);

      fixedTime = new NativeDate(2026, 10, 25, 12).getTime();
      today.click();
      assert.equal(dayLookup.value, '2026-11-25');
      assert.equal(dayLookup.hasAttribute('aria-invalid'), false);
      assert.match(dayStatus.textContent, /No matching entries.*under these filters/);
    } finally {
      window.Date = NativeDate;
    }
    console.log('Market Holidays device-date shortcut: scope, current date and coverage checks passed.');

  } finally {
    dom.window.close();
  }
}

// "Next matching market event" follows the same selections as the result views,
// and a date rollover invalidates yesterday's candidate even without a click.
{
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/tools/market-holidays.html', runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const get = id => window.document.getElementById(id);
    const NativeDate = window.Date;
    let now = new NativeDate(2026, 10, 27, 12).getTime(), tick;
    window.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
    };
    window.setInterval = callback => { tick = callback; };
    window.eval(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'exchange-holidays.js'), 'utf8'));
    window.eval([...window.document.scripts].find(script => script.textContent.includes('function setView(v)')).textContent);
    const choose = (id, value) => {
      get(id).value = value;
      get(id).dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    const next = () => get('nextName').textContent;
    const visible = () => get('nextWrap').style.display !== 'none';

    assert.equal(next(), 'Day After Thanksgiving (Early Close)');
    choose('marketSel', 'Forex');
    assert.equal(next(), 'Christmas Day (FX Liquidity)', 'only Forex, with no change to current-day inclusion');
    assert.match(get('nextMeta').textContent, /Forex/);
    assert.equal(visible(), true);
    choose('regionSel', 'Europe');
    choose('marketSel', 'Stocks');
    assert.match(next(), /^LSE /, 'Europe Stocks excludes the NYSE early close');
    get('impactBtn').click();
    assert.equal(visible(), false, 'no upcoming matching European high-impact Stocks should not show an unrelated event');
    get('clearHolidayFilters').click();
    assert.equal(visible(), true);
    assert.equal(next(), 'Day After Thanksgiving (Early Close)');
    // A user can interact before a throttled background timer runs.
    now = new NativeDate(2026, 10, 28, 0, 1).getTime();
    choose('marketSel', 'Stocks');
    assert.equal(visible(), true);
    assert.notEqual(next(), 'Day After Thanksgiving (Early Close)', 'filter changes must read the current day before the timer fires');
    choose('marketSel', 'all');
    assert.notEqual(next(), 'Day After Thanksgiving (Early Close)');

    // Independently check the periodic refresh after a clock correction.
    now = new NativeDate(2026, 10, 27, 12).getTime();
    tick();
    assert.equal(next(), 'Day After Thanksgiving (Early Close)');
    now = new NativeDate(2026, 10, 28, 0, 1).getTime();
    tick();
    assert.notEqual(next(), 'Day After Thanksgiving (Early Close)', 'the local calendar date was advanced');
    choose('yearSel', '2025');
    assert.equal(visible(), false, 'past-year entries are not upcoming');
  } finally {
    dom.window.close();
  }
}

{
 const { JSDOM } = require('jsdom');
 const dom = new JSDOM(html, {url:'https://www.fynxfinanceworld.com/tools/market-holidays',runScripts:'outside-only'});
 try {
  const w=dom.window, get=id=>w.document.getElementById(id), select=(id,value)=>{get(id).value=value;get(id).dispatchEvent(new w.Event('change',{bubbles:true}));};
  w.eval(fs.readFileSync(path.join(__dirname,'..','assets/js/exchange-holidays.js'),'utf8'));
  let exported;
  w.FynxHolidayCalendarExport={download(rows,year){exported=Array.from(rows,x=>x.status);return {count:rows.length,filename:year+'.ics'};}};
  w.eval([...w.document.scripts].find(n=>n.textContent.includes('function setView(v)')).textContent);
  select('yearSel','2026');
  select('regionSel','Americas');
  const total=Number(get('count').textContent);
  select('holidayStatusSel','early');
  const early=Number(get('count').textContent);
  assert.ok(early>0&&early<total);
  assert.ok([...get('cards').querySelectorAll('.badge')].every(b=>b.textContent==='Early Close'));
  get('downloadHolidays').click();
  assert.deepEqual(exported,Array(early).fill('early'));
  select('holidayDateLookup','2026-11-26');
  assert.match(get('holidayDateStatus').textContent,/No matching entries/);
  select('holidayDateLookup','2026-11-27');
  assert.match(get('holidayDateMatches').textContent,/Early Close/);
  select('marketSel','Forex');
  assert.equal(get('count').textContent,'0');
  assert.equal(get('downloadHolidays').disabled,true);
  select('holidayStatusSel','warning');
  assert.ok(Number(get('count').textContent)>0);
  assert.match(get('cards').textContent,/Liquidity Warning/);
  get('clearHolidayFilters').click();
  assert.equal(get('holidayStatusSel').value,'all');
  assert.equal(get('marketSel').value,'all');
  assert.equal(get('regionSel').value,'all');
  assert.equal(get('holidayDateLookup').value,'2026-11-27');
  assert.equal(get('clearHolidayFilters').getAttribute('aria-disabled'),'true');
 } finally { dom.window.close(); }
 console.log('Market Holidays schedule-type filter and export checks passed');
}
