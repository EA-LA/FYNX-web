const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const source = fs.readFileSync('assets/js/fynx-calendar.js', 'utf8');
const id = 'a'.repeat(64), otherID = 'b'.repeat(64), now = Date.now();
const event = {id, title: 'CPI <script>unsafe()</script>', currency: 'USD', impact: 'high', time: new Date(now - 3600000).toISOString(), forecast: '0.3%', previous: '0.2%'};
const next = {id: otherID, title: 'Retail sales', currency: 'USD', impact: 'medium', time: new Date(now + 3600000).toISOString(), forecast: '1.0%', previous: '0.5%'};
async function harness(query, rows) {
  const dom = new JSDOM('<div id="calendar"></div>', {url: 'https://www.fynxfinanceworld.com/tools/economic-calendar.html' + query, runScripts: 'outside-only', pretendToBeVisual: true});
  const w = dom.window; w.TextEncoder = TextEncoder;
  w.fetch = async () => ({ok: true, json: async () => ({updatedAt: new Date(now).toISOString(), source: 'Forex Factory', all: rows})});
  w.eval(source); const host = w.document.getElementById('calendar'), stop = w.FynxCalendar.mount(host, {compact: false});
  for (let i = 0; i < 30 && !host.querySelector('.fc-search'); i++) await new Promise(r => setTimeout(r, 10));
  return {w, host, done() {stop(); w.close();}};
}
(async () => {
  let h = await harness('?event=' + id, [event, next]);
  assert.equal(h.host.querySelector('.fc-detail-title').textContent, event.title, 'exact shared event opens internal detail');
  assert.equal(h.host.querySelector('.fc-detail script'), null, 'source text cannot inject HTML');
  assert.equal(h.host.querySelector('.fc-detail-phase').textContent, 'Result not in feed', 'elapsed schedule never invents a released result; a feed without actuals says so');
  assert.match(h.host.querySelector('.fc-detail').textContent, /does not include actual results|not actual results/, 'the reason a result is missing is explained');
  const t0 = Date.parse(event.time);
  assert.equal(h.w.FynxCalendar.phase(event, t0 + 60000, true), 'Awaiting reported result', 'a feed that carries actuals waits briefly for one');
  assert.equal(h.w.FynxCalendar.phase(event, t0 + 3 * 3600000, true), 'Result not in feed', 'a stale wait never stays “awaiting” forever');
  assert.match(h.host.querySelector('.fc-detail').textContent, /not supplied.*calendar feed/, 'missing history and reaction explicit');
  assert.equal(h.w.FynxCalendar.phase({...event, actual: 0}), 'Result reported', 'numeric zero remains real supplied value');
  assert.equal(h.w.FynxCalendar.phase({...next, actual: '1%'}), 'Before release', 'future actual cannot become confirmed release');
  assert.equal(h.w.FynxCalendar.comparison({...event, actual: '0.4%'}), 'Above forecast by 0.1 percentage points.');
  assert.equal(h.w.FynxCalendar.comparison({...event, actual: '0.4%', unit: 'K'}), null, 'conflicting explicit units fail closed');
  assert.equal(h.w.FynxCalendar.comparison({...event, actual: '0.2–0.4%'}), null, 'range not treated as scalar');
  assert.equal(h.w.FynxCalendar.eventURL(event), 'https://www.fynxfinanceworld.com/tools/economic-calendar.html?event=' + id);
  assert.equal(h.w.FynxCalendar.eventURL({...event, id: '../wrong'}), null);
  assert.equal(h.host.querySelector('.fc-detail h3').textContent, 'Following this release', 'later historical rows are not labeled upcoming from today');
  h.host.querySelector('.fc-detail-related').click();
  assert.equal(h.host.querySelector('.fc-detail-title').textContent, next.title, 'related event opens exact internal event');
  assert.equal(new URL(h.w.location.href).searchParams.get('event'), otherID, 'navigation keeps shareable identity');
  h.done();
  h = await harness('?event=' + 'c'.repeat(64), [event, next]);
  assert.match(h.host.querySelector('.fc-detail').textContent, /not in the current calendar/, 'missing ID does not substitute another release'); h.done();
  h = await harness('?event=' + id + '&event=' + otherID, [event, next]);
  assert.match(h.host.querySelector('.fc-detail').textContent, /not in the current calendar/, 'ambiguous event ID rejected'); h.done();
  const stable = 'd'.repeat(64); h = await harness('?event=' + stable, [{...event, stableEventID: stable}, next]);
  assert.equal(h.host.querySelector('.fc-detail-title').textContent, event.title, 'stable native day identity opens exact website event');
  assert.equal(h.w.FynxCalendar.eventURL({...event, stableEventID: stable}), 'https://www.fynxfinanceworld.com/tools/economic-calendar.html?event=' + stable, 'new links use stable day alias'); h.done();
  const collision = 'e'.repeat(64), firstID = '1'.repeat(64), secondID = '2'.repeat(64);
  const spoke = {id: firstID, stableEventID: collision, title: 'ECB President Lagarde Speaks', currency: 'EUR', impact: 'high', time: new Date(now + 3600000).toISOString()};
  const later = {...spoke, id: secondID, time: new Date(now + 3 * 3600000).toISOString()};
  const controls = [{...next, id: '3'.repeat(64), stableEventID: 'f'.repeat(64), title: 'JOLTS Job Openings'},
    {...next, id: '4'.repeat(64), stableEventID: '9'.repeat(64), title: 'ISM Manufacturing PMI'}];
  h = await harness('', [spoke, later, ...controls]);
  const titles = () => [...h.host.querySelectorAll('.fc-title')].filter(b => b.textContent === spoke.title);
  const laterButton = titles()[1];
  laterButton.focus(); laterButton.click();
  assert.equal(new URL(h.w.location.href).searchParams.get('event'), secondID);
  assert.ok(h.host.querySelector('.fc-detail').textContent.includes(new Date(later.time).toLocaleString()));
  let shared;
  Object.defineProperty(h.w.navigator, 'share', {value: async data => { shared = data.url; }});
  const detailButton = label => [...h.host.querySelectorAll('.fc-detail button')].find(b => b.textContent === label);
  detailButton('Share event').click();
  assert.equal(new URL(shared).searchParams.get('event'), secondID);
  detailButton('Close event').click();
  assert.equal(h.w.document.activeElement, titles()[1], 'close restores the exact later row');
  const files = [];
  h.w.URL.createObjectURL = blob => { files.push(blob); return 'blob:test'; };
  h.w.URL.revokeObjectURL = () => {};
  h.w.HTMLAnchorElement.prototype.click = function () {};
  const read = file => new Promise(resolve => {
    const reader = new h.w.FileReader(); reader.onload = () => resolve(reader.result.replace(/\r\n /g, '')); reader.readAsText(file);
  });
  for (let i = 0; i < 2; i++) {
    const row = [spoke, later][i]; titles()[i].click();
    detailButton('Add reminder (.ics)').click();
    const ics = await read(files[i]);
    assert.ok(ics.includes('UID:' + row.id + '@fynxfinanceworld.com'));
    assert.ok(ics.includes('DTSTART:' + row.time.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')));
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
    detailButton('Close event').click();
  }
  h.done();
  h = await harness('?event=' + collision, [spoke, later, ...controls]);
  assert.equal(h.host.querySelector('.fc-detail h2').textContent, 'This link matches multiple calendar events');
  assert.equal(detailButton('Add reminder (.ics)'), undefined);
  assert.equal(detailButton('Share event'), undefined); h.done();
  h = await harness('?event=' + secondID, [spoke, ...controls]);
  assert.equal(h.host.querySelector('.fc-detail h2').textContent, 'This event is not in the current calendar',
    'a disappeared exact occurrence is never replaced by a same-title appearance'); h.done();
  for (const row of controls) {
    h = await harness('?event=' + row.stableEventID, [spoke, later, ...controls]);
    assert.equal(h.host.querySelector('.fc-detail-title').textContent, row.title,
      'same-time releases with different titles resolve their own stable links'); h.done();
  }
  console.log('Calendar intelligence: navigation, attribution, exact occurrences, legacy links, reminder and safe-render checks passed.');
})().catch(error => {console.error(error); process.exit(1);});
