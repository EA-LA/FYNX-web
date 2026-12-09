'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'market-hours.html'), 'utf8');

// Native controls must remain keyboard operable without custom key handlers.
assert.match(html, /<button\b[^>]*\bid="refreshBtn"[^>]*>/);
assert.match(html, /<button\b[^>]*\bid="refreshBtn"[^>]*\btype="button"/);
assert.match(html, /<span\b[^>]*\bid="refreshStatus"[^>]*\brole="status"[^>]*><\/span>/);
assert.match(html, /<div\b[^>]*\bid="tabs"[^>]*\brole="group"[^>]*\baria-label="Market type"/);
assert.match(html, /\.btn:focus-visible,\s*\.tab:focus-visible/);
assert.match(html, /\.axis \.tick:first-child\s*\{\s*transform:none;/);
assert.match(html, /\.axis \.tick:last-child\s*\{\s*transform:translateX\(-100%\);/);
assert.match(html, /left:clamp\(0px, calc\(var\(--now-position, 0%\) - 3em\), max\(0px, calc\(100% - 6em\)\)\);/);

const start = html.indexOf('function buildTabs(){');
const end = html.indexOf('\nfunction renderAxis(){', start);
assert.ok(start >= 0 && end > start, 'market tab renderer exists');
const source = html.slice(start, end);

let renderCount = 0;
const rememberedMarkets = [];
const buttons = [];
const tabsEl = {
  children: buttons,
  appendChild(button) { buttons.push(button); },
  querySelectorAll(selector) {
    assert.equal(selector, 'button[data-market]');
    return buttons.filter(button => button.dataset.market);
  }
};
const document = {
  createElement(tag) {
    assert.equal(tag, 'button', 'tabs must be native buttons');
    const classes = new Set();
    return {
      type: '', dataset: {}, attributes: {}, listeners: {},
      classList: {
        toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
        contains(name) { return classes.has(name); }
      },
      addEventListener(event, handler) { this.listeners[event] = handler; },
      setAttribute(name, value) { this.attributes[name] = value; },
      click() { this.listeners.click(); }
    };
  }
};
const STATE = { active: 'forex' };
const context = {
  tabsEl, document, STATE,
  MARKETS: { forex: { label: 'Forex' }, stocks: { label: 'Stocks' }, crypto: { label: 'Crypto' } },
  rememberMarket(market) { rememberedMarkets.push(market); },
  renderAll() { renderCount++; context.buildTabs(); }
};
vm.runInNewContext(source, context, { timeout: 1000 });
context.buildTabs();
assert.equal(buttons.length, 3);
assert.equal(buttons[0].type, 'button');
assert.equal(buttons[0].attributes['aria-pressed'], 'true');
assert.equal(buttons[1].attributes['aria-pressed'], 'false');
const original = [...buttons];
buttons[1].click();
assert.equal(STATE.active, 'stocks');
assert.equal(renderCount, 1);
assert.deepEqual(rememberedMarkets, ['stocks']);
assert.equal(buttons[0].attributes['aria-pressed'], 'false');
assert.equal(buttons[1].attributes['aria-pressed'], 'true');
context.buildTabs(); // Simulate the 30-second periodic refresh.
assert.equal(buttons.length, 3);
for (let i = 0; i < buttons.length; i++) {
  assert.equal(buttons[i], original[i], 'refresh should preserve the focused button node');
}
console.log('Market Hours control semantics and stable renderer: PASS');

// Background tabs can miss scheduled refreshes. Returning to the page must update
// both the clock and all schedule output without waiting for the next interval.
{
  const start = html.indexOf('function renderAll(){');
  const end = html.indexOf('</script>', start);
  assert.ok(start >= 0 && end > start, 'production refresh controller exists');
  let now = Date.parse('2026-12-24T17:59:00Z');
  let renderedAt;
  let renders = 0;
  const listeners = {};
  const intervals = [];
  const document = {
    visibilityState: 'visible',
    addEventListener(event, handler) { listeners[event] = handler; }
  };
  const clockEl = {};
  const refreshStatus = { textContent: '' };
  const noop = () => {};
  const STATE = { tz: 'America/New_York', active: 'stocks' };
  const context = {
    document, clockEl, refreshStatus, STATE,
    Date: class extends Date { constructor() { super(now); } },
    fmtTime: d => d.toISOString(), fmtDateLine: () => '',
    renderSubtitle: noop, renderAxis: noop, buildTabs: noop,
    renderBars: noop, renderList: noop, renderInsights: noop,
    renderNextChange(market, tz, date) { renders++; renderedAt = date.toISOString(); },
    buildTZMenu: noop, rememberTimezone: noop,
    tzSelect: { addEventListener: noop },
    refreshBtn: { addEventListener(event, handler) { listeners[event] = handler; } },
    setInterval(fn, delay) { intervals.push(delay); }
  };
  vm.runInNewContext(html.slice(start, end), context, { timeout: 1000 });
  assert.equal(renders, 1);
  assert.deepEqual(intervals, [15000, 30000]);
  assert.equal(typeof listeners.visibilitychange, 'function');
  document.visibilityState = 'hidden';
  now = Date.parse('2026-12-24T18:01:00Z');
  listeners.visibilitychange();
  assert.equal(renders, 1, 'hiding does not trigger extra work');
  assert.equal(renderedAt, '2026-12-24T17:59:00.000Z');
  document.visibilityState = 'visible';
  listeners.visibilitychange();
  assert.equal(renders, 2, 'returning refreshes immediately');
  assert.equal(renderedAt, '2026-12-24T18:01:00.000Z');
  assert.match(clockEl.textContent, /^2026-12-24T18:01:00\.000Z/);
  assert.equal(STATE.tz, 'America/New_York');
  assert.equal(STATE.active, 'stocks');
  assert.equal(refreshStatus.textContent, '', 'initial and visibility refreshes do not announce');
  now = Date.parse('2026-12-24T18:02:00Z');
  listeners.click();
  assert.equal(renders, 3);
  assert.equal(refreshStatus.textContent, 'Schedule refreshed at 2026-12-24T18:02:00.000Z (America/New_York).');
  now = Date.parse('2026-12-24T18:03:00Z');
  listeners.visibilitychange();
  assert.equal(renders, 4);
  assert.match(refreshStatus.textContent, /18:02:00/);
  console.log('Market Hours visibility refresh: PASS');
}

// Drive the actual public Stocks tab and timezone selector with a frozen clock.
{
  const { JSDOM } = require('jsdom');
  const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).find(source => source.includes('function renderAll()'));
  assert.ok(inline, 'production Market Hours controller');
  function at(instant, timezone, verify) {
    const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/tools/market-hours.html', runScripts: 'outside-only' });
    try {
      const { window } = dom;
      const RealDate = window.Date, fixed = RealDate.parse(instant);
      window.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [fixed])); }
        static now() { return fixed; }
      };
      const doc = window.document;
      window.eval(inline);
      const get = id => doc.getElementById(id);
      // The clock label clamps independently of the true timeline marker.
      assert.equal(get('nowTag').style.left, '', 'label must not bypass CSS clamping');
      assert.equal(get('nowTag').style.getPropertyValue('--now-position'), get('nowLine').style.left);
      const tz = get('tz');
      tz.value = timezone;
      tz.dispatchEvent(new window.Event('change', { bubbles: true }));
      doc.querySelector('button[data-market="stocks"]').click();
      const row = [...get('list').children].find(item => item.querySelector('.marketName').textContent === 'NYSE');
      const bar = [...get('bars').querySelectorAll('.bar')].find(item => item.querySelector('.barName').textContent === 'NYSE');
      const fields = Object.fromEntries([...row.querySelectorAll('.kv > b')].map(el => [el.textContent, el.nextElementSibling.textContent]));
      assert.match(get('subtitle').textContent, /Indicative schedule/i);
      assert.match(get('liveChip').textContent, /Schedule/i);
      assert.ok(doc.querySelector('.cardHead a[href="https://www.nyse.com/trade/hours-calendars"]'), 'visible official-calendar link');
      verify({ row, bar, fields, doc });
    } finally {
      dom.window.close();
    }
  }
  const is = ({ row }, value) => assert.equal(row.querySelector('.badge').textContent, value);
  at('2026-11-25T17:00:00Z', 'America/New_York', res => {
    is(res, 'OPEN');
    assert.equal(res.fields.LOCAL, '09:30 → 16:00');
  });
  at('2026-07-01T13:30:00Z', 'America/New_York', res => {
    is(res, 'OPEN');
    assert.equal(res.fields.LOCAL, '09:30 → 16:00', 'regular summer hours follow EDT');
  });
  at('2026-11-26T17:00:00Z', 'America/New_York', res => {
    is(res, 'CLOSED');
    assert.equal(res.fields.LOCAL, '— → —');
    assert.match(res.fields.MODE, /Thanksgiving/);
    assert.match(res.fields.NEXT, /opens in 21h 30m/);
    assert.equal(res.bar, undefined, 'holiday has no NYSE session bar');
  });
  at('2026-11-26T17:00:00Z', 'Asia/Tokyo', res => {
    is(res, 'CLOSED');
    assert.match(res.fields.MODE, /Thanksgiving/, 'holiday is based on New York date, not the Friday display date');
  });
  at('2026-11-27T14:29:00Z', 'America/Boise', res => {
    is(res, 'CLOSED');
    assert.equal(res.fields.LOCAL, '07:30 → 11:00');
    assert.match(res.fields.NEXT, /opens in 0h 1m/);
  });
  at('2026-11-27T17:59:59Z', 'America/New_York', res => {
    is(res, 'OPEN');
    assert.equal(res.fields.LOCAL, '09:30 → 13:00');
    assert.match(res.fields.MODE, /13:00 ET/);
    assert.equal(res.bar.querySelector('small').textContent, '09:30–13:00');
    assert.match(res.fields.NEXT, /closes in 0h 0m/);
  });
  at('2026-11-27T18:00:00Z', 'America/New_York', res => {
    is(res, 'CLOSED');
    assert.match(res.fields.NEXT, /opens in 68h 30m/, 'exact closing minute advances to Monday');
  });
  at('2026-11-27T19:00:00Z', 'America/New_York', res => {
    is(res, 'CLOSED');
    assert.equal(res.fields.LOCAL, '09:30 → 13:00', 'after the early close retains the correct day schedule');
  });
  at('2026-11-28T01:00:00Z', 'Asia/Tokyo', res => {
    is(res, 'CLOSED');
    assert.equal(res.fields.LOCAL, '00:00 → 03:00', 'display day gets the correctly clipped Friday ET bar');
  });
  at('2026-11-28T17:00:00Z', 'America/New_York', res => {
    is(res, 'CLOSED');
    assert.equal(res.bar, undefined, 'NYSE weekends have no session bar');
    assert.match(res.fields.NEXT, /opens in 45h 30m/);
  });
  at('2026-12-23T19:00:00Z', 'America/New_York', res => {
    is(res, 'OPEN');
    assert.equal(res.fields.LOCAL, '09:30 → 16:00');
    assert.match(res.fields.MODE, /regular hours/);
  });
  at('2026-12-24T14:29:00Z', 'UTC', res => {
    is(res, 'CLOSED');
    assert.equal(res.fields.LOCAL, '14:30 → 18:00');
    assert.match(res.fields.NEXT, /opens in 0h 1m/);
  });
  at('2026-12-24T17:59:59Z', 'America/Boise', res => {
    is(res, 'OPEN');
    assert.equal(res.fields.LOCAL, '07:30 → 11:00');
    assert.equal(res.bar.querySelector('small').textContent, '07:30–11:00');
    assert.match(res.fields.MODE, /Christmas Eve early close: 13:00 ET/);
  });
  at('2026-12-24T18:00:00Z', 'America/New_York', res => {
    is(res, 'CLOSED');
    assert.equal(res.fields.LOCAL, '09:30 → 13:00');
    assert.match(res.fields.NEXT, /opens in 92h 30m/, 'next open skips Christmas Day and the weekend');
    const other = [...res.doc.querySelectorAll('#list > div')].find(row => row.querySelector('.marketName')?.textContent === 'NASDAQ');
    assert(other && !/Christmas Eve/.test(other.textContent), 'NYSE exceptions are not applied to another venue');
    for(const market of ['forex','options','crypto']){
      res.doc.querySelector(`button[data-market="${market}"]`).click();
      assert.doesNotMatch(res.doc.getElementById('list').textContent, /Christmas Eve/, 'NYSE exception does not carry over to ' + market);
    }
  });
  at('2026-12-24T16:00:00Z', 'Asia/Tokyo', res => {
    is(res, 'OPEN', 'still December 24 at the exchange even though it is December 25 in Tokyo');
    assert.match(res.fields.MODE, /Christmas Eve/);
    assert.equal(res.fields.LOCAL, '00:00 → 03:00');
    assert.equal(res.bar.querySelector('small').textContent, '00:00–03:00');
  });
  for(const timezone of ['UTC','America/Boise','America/New_York','Asia/Tokyo']){
    at('2026-12-25T17:00:00Z', timezone, res => {
      is(res, 'CLOSED');
      assert.equal(res.fields.LOCAL, '— → —');
      assert.match(res.fields.MODE, /Christmas Day/);
      assert.match(res.fields.NEXT, /opens in 69h 30m/);
      assert.equal(res.bar, undefined);
    });
  }
  at('2026-12-28T14:30:00Z', 'America/New_York', res => {
    is(res, 'OPEN');
    assert.equal(res.fields.LOCAL, '09:30 → 16:00');
  });
  console.log('NYSE core schedule: ordinary day, closure, early cutoff, weekend and cross-timezone UI pass');
}


// The user's display timezone is local to this browser and can be reset to device time.
{
  const first = html.indexOf('const DEVICE_TZ =');
  const last = html.indexOf('\nfunction buildTabs(){', first);
  const listener = html.match(/tzSelect\.addEventListener\('change', \(\)=>\{[\s\S]*?\n\}\);/);
  assert.ok(first >= 0 && last > first && listener, 'production timezone controller');
  function boot(storage, device = 'Asia/Kabul') {
    const options = [];
    const select = {
      set innerHTML(_) { options.length = 0; },
      appendChild(option) { options.push(option); },
      addEventListener(_, cb) { this.change = cb; }
    };
    let clock = 0, renders = 0;
    const intl = { DateTimeFormat: function (...args) {
      return args.length ? new Intl.DateTimeFormat(...args) : { resolvedOptions: () => ({ timeZone: device }) };
    }};
    const context = { Intl: intl, localStorage: storage, tzSelect: select,
      MARKETS: { forex: {}, stocks: {}, options: {}, crypto: {} },
      document: { createElement: () => ({}) },
      tickClock: () => clock++, renderAll: () => renders++ };
    const market = vm.runInNewContext(html.slice(first, last) + '\n' + listener[0] + '\nbuildTZMenu();\n({active: STATE.active, rememberMarket});', context);
    return { select, options, market, get clock() { return clock; }, get renders() { return renders; } };
  }
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
  const key = 'fynx.marketHours.timezone';
  let page = boot(storage);
  assert.equal(page.select.value, 'Asia/Kabul');
  page.select.value = 'Europe/London';
  page.select.change();
  assert.equal(values.get(key), 'Europe/London');
  assert.equal(page.clock, 1);
  assert.equal(page.renders, 1);
  page = boot(storage);
  assert.equal(page.select.value, 'Europe/London');
  assert.ok(page.options.some(o => o.value === 'Asia/Kabul' && o.textContent.includes('(device)')));
  page.select.value = 'Asia/Kabul';
  page.select.change();
  assert.equal(values.has(key), false);
  assert.equal(boot(storage, 'Asia/Tokyo').select.value, 'Asia/Tokyo');
  values.set(key, 'Invalid/Zone');
  assert.equal(boot(storage).select.value, 'Asia/Kabul');
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  page = boot(blocked);
  assert.equal(page.select.value, 'Asia/Kabul');
  page.select.value = 'UTC';
  page.select.change();
  assert.equal(page.renders, 1);
  assert.equal(page.clock, 1);
  page.select.value = 'Asia/Kabul';
  page.select.change();
  assert.equal(page.renders, 2);
  console.log('Market Hours timezone preference, reload, device reset and blocked storage: PASS');

  const marketKey = 'fynx.marketHours.market';
  values.clear();
  page = boot(storage);
  assert.equal(page.market.active, 'forex');
  for (const market of ['stocks', 'options', 'crypto']) {
    page.market.rememberMarket(market);
    assert.equal(values.get(marketKey), market);
    page = boot(storage);
    assert.equal(page.market.active, market);
  }
  // Market and timezone preferences are independent.
  page.select.value = 'Europe/London';
  page.select.change();
  page.market.rememberMarket('forex');
  assert.equal(values.has(marketKey), false);
  page = boot(storage);
  assert.equal(page.market.active, 'forex');
  assert.equal(page.select.value, 'Europe/London');
  for (const invalid of ['unknown', '__proto__', 'constructor', '']) {
    values.set(marketKey, invalid);
    assert.equal(boot(storage).market.active, 'forex');
  }
  page = boot(blocked);
  assert.equal(page.market.active, 'forex');
  assert.doesNotThrow(() => page.market.rememberMarket('stocks'));
  assert.doesNotThrow(() => page.market.rememberMarket('forex'));
  console.log('Market Hours market preference, reload, validation and blocked storage: PASS');
}

{
  const { JSDOM } = require('jsdom');
  const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].find(m => m[1].includes('const MARKETS = {'))[1];
  const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/tools/market-hours.html', runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const RealDate = window.Date;
    let now = RealDate.parse('2026-12-03T22:00:00Z');
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    window.eval(inline);
    const doc = window.document;
    const choose = timezone => {
      const select = doc.getElementById('tz'); select.value = timezone;
      select.dispatchEvent(new window.Event('change', {bubbles: true}));
    };
    choose('America/Boise');
    doc.querySelector('button[data-market="crypto"]').click();
    const verify = (instant, timezone) => {
      now = RealDate.parse(instant);
      choose(timezone);
      const row = doc.querySelector('#list > .row');
      const fields = Object.fromEntries([...row.querySelectorAll('.kv > b')].map(el => [el.textContent, el.nextElementSibling.textContent]));
      assert.equal(row.querySelector('.badge').textContent, '24/7 SCHEDULE');
      assert.equal(fields.LOCAL, '00:00 → 24:00');
      assert.equal(fields.NEXT, 'No scheduled close in this model');
      assert.match(fields.MODE, /Typical spot schedule.*maintenance/i);
      assert.equal(doc.getElementById('nextChange').textContent, 'None in the typical spot schedule');
      assert.equal(doc.querySelector('#bars .bar small').textContent, '00:00–24:00');
    };
    verify('2026-12-03T22:00:00Z', 'America/Boise'); // before the invented 17:00 local close
    verify('2026-12-04T00:00:01Z', 'America/Boise'); // UTC date rolled over; Boise still Thursday
    verify('2026-12-04T07:00:01Z', 'America/Boise'); // Boise date rolls over, no reopen
    verify('2026-12-05T02:00:00Z', 'Asia/Tokyo'); // Saturday morning remains a typical 24/7 schedule
    doc.querySelector('button[data-market="options"]').click();
    assert.doesNotMatch(doc.getElementById('list').textContent, /24\/7 SCHEDULE|No scheduled close in this model/);
    assert.notEqual(doc.getElementById('nextChange').textContent, 'None in the typical spot schedule');
    console.log('Market Hours continuous spot schedule: timezone, date rollover and tab isolation passed.');
  } finally { dom.window.close(); }
}

{
  const { JSDOM } = require('jsdom');
  const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].find(m => m[1].includes('const MARKETS = {'))[1];
  const dom = new JSDOM(html, {url:'https://www.fynxfinanceworld.com/tools/market-hours.html',runScripts:'outside-only'});
  try {
    const {window} = dom, RealDate = window.Date, doc = window.document;
    let current = RealDate.parse('2026-12-04T04:00:00Z');
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [current])); }
      static now() { return current; }
    };
    window.eval(inline);
    const status = (instant, timezone, venue) => {
      current = RealDate.parse(instant);
      const select = doc.getElementById('tz');
      select.value = timezone; select.dispatchEvent(new window.Event('change', {bubbles:true}));
      const row = [...doc.querySelectorAll('#list > .row')].find(item=>item.querySelector('.marketName').textContent===venue+' Session');
      const labeled = Object.fromEntries([...row.querySelectorAll('.kv > b')].map(e=>[e.textContent,e.nextElementSibling.textContent]));
      const bars = [...doc.querySelectorAll('#bars .bar')].filter(el=>el.querySelector('.barName').textContent===venue).map(el=>el.querySelector('small').textContent);
      return {badge:row.querySelector('.badge').textContent, local:labeled.LOCAL, next:labeled.NEXT, model:labeled.MODE, bars};
    };
    const tokyo = status('2026-12-04T04:00:00Z','America/Los_Angeles','Tokyo');
    assert.equal(tokyo.badge,'OPEN');
    assert.deepEqual(tokyo.bars,['00:00–01:00','16:00–24:00']);
    assert.equal(tokyo.local,'00:00 → 01:00 · 16:00 → 24:00');
    assert.equal(tokyo.next,'closes in 5h 0m','display midnight does not create a false closure');
    assert.match(tokyo.model,/Not holiday-adjusted/i);
    assert.equal(status('2026-12-04T04:00:00Z','UTC','Tokyo').next,tokyo.next,'display timezone cannot change the real countdown');
    assert.equal(status('2026-12-04T09:00:00Z','America/Los_Angeles','Tokyo').badge,'CLOSED','close is exclusive');
    assert.deepEqual(status('2026-12-05T20:00:00Z','America/Los_Angeles','Tokyo').bars,[],'local Saturday has no Tokyo session segment');
    assert.equal(status('2026-12-07T00:00:00Z','America/Los_Angeles','Tokyo').badge,'OPEN','Sunday local can be Monday at the venue');
    // Before spring DST changes in London, New York has already jumped ahead.
    const london = status('2026-03-16T13:00:00Z','America/New_York','London');
    assert.equal(london.local,'04:00 → 13:00');
    assert.equal(london.badge,'OPEN');
    assert.equal(london.next,'closes in 4h 0m');
    console.log('Market Hours indicative Forex: civil dates, exact boundaries, day clips and DST pass.');
  } finally { dom.window.close(); }
}

{
  const {JSDOM}=require('jsdom');
  const inline=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].find(m=>m[1].includes('const MARKETS = {'))[1];
  const dom=new JSDOM(html,{url:'https://www.fynxfinanceworld.com/tools/market-hours',runScripts:'outside-only'});
  try {
    const {window}=dom, NativeDate=window.Date, doc=window.document;
    let now=NativeDate.parse('2026-12-05T15:00:00Z');
    window.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}};
    window.eval(inline);
    doc.querySelector('[data-market="stocks"]').click();
    const show=(when,zone,venue)=>{
      now=NativeDate.parse(when);
      const select=doc.getElementById('tz'); select.value=zone;
      select.dispatchEvent(new window.Event('change',{bubbles:true}));
      const row=[...doc.querySelectorAll('#list .row')].find(e=>e.querySelector('.marketName').textContent===venue);
      const vals=Object.fromEntries([...row.querySelectorAll('.kv > b')].map(e=>[e.textContent,e.nextElementSibling.textContent]));
      return {badge:row.querySelector('.badge').textContent,next:vals.NEXT,local:vals.LOCAL,note:vals.MODE||vals.NOTE,br:vals.BREAK};
    };
    for(const venue of ['Hong Kong Exchange','London Stock Exchange','NASDAQ']){
      const sat=show('2026-12-05T15:00:00Z','UTC',venue);
      assert.equal(sat.badge,'CLOSED',venue);
      assert.match(sat.next,/^opens in (34h 30m|41h 0m|47h 30m)$/,venue);
      assert.equal(sat.local,'—',venue);
      assert.match(sat.note,/not holiday-adjusted/i);
    }
    assert.equal(doc.querySelectorAll('#bars .bar').length,0);
    const hong=show('2026-12-07T02:00:00Z','America/Boise','Hong Kong Exchange');
    assert.equal(hong.badge,'OPEN','Sunday evening in Boise is Monday in Hong Kong');
    assert.equal(hong.next,'break starts in 2h 0m');
    const lunch=show('2026-12-07T04:00:00Z','America/Boise','Hong Kong Exchange');
    assert.equal(lunch.badge,'BREAK'); assert.equal(lunch.next,'break ends in 1h 0m');
    assert.match(lunch.br,/21:00 → 22:00/);
    assert.equal(show('2026-12-07T05:00:00Z','America/Boise','Hong Kong Exchange').badge,'OPEN');
    assert.equal(show('2026-12-07T08:00:00Z','America/Boise','Hong Kong Exchange').badge,'CLOSED','end is exclusive');
    const ny=show('2026-12-07T14:30:00Z','Asia/Tokyo','NASDAQ');
    assert.equal(ny.badge,'OPEN');
    assert.equal(ny.next,'closes in 6h 30m');
    assert.match(ny.local,/23:30 → 24:00/);
    assert.equal(show('2026-12-07T14:30:00Z','UTC','NASDAQ').next,ny.next);
    console.log('Market Hours regular stock sessions: venue weekends, Hong Kong lunch, date edges and cross-midnight countdown passed.');
  } finally {dom.window.close();}
}
