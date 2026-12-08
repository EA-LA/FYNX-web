// FYNX economic calendar data: the public list keeps every country and importance level exactly as published,
// scoring events stay limited, and malformed rows are dropped.
const assert = require('assert');
const {parseCalendar, publicRows} = require('./refresh-public-research.cjs');
// Use a fixed UTC Sunday that is still Saturday in New York. Deriving fixture dates
// from the UTC day would select the following week and fail around this boundary.
const now = new Date('2026-11-29T02:00:00Z'), sunday = new Date('2026-11-22T12:00:00Z');
const at = h => new Date(sunday.getTime() + h * 3600000).toISOString();
const rows = [
  {title: 'CPI m/m', country: 'USD', date: at(30), impact: 'High', forecast: '0.3%', previous: '0.2%'},
  {title: 'Retail Sales m/m', country: 'AUD', date: at(20), impact: 'Medium', forecast: '0.4%', previous: ''},
  {title: 'Bank Holiday', country: 'JPY', date: at(10), impact: 'Holiday'},
  {title: 'Trade Balance', country: 'NZD', date: at(40), impact: 'Low', forecast: '-1.1B', previous: '-0.9B'},
  {title: '', country: 'USD', date: at(41), impact: 'Low'},
  {title: 'Bad date', country: 'USD', date: 'soon', impact: 'Low'},
];
const all = publicRows(rows);
assert.deepEqual(all.map(r => [r.currency, r.impact]), [['JPY', 'holiday'], ['AUD', 'medium'], ['USD', 'high'], ['NZD', 'low']]);
assert.equal(all.find(r => r.currency === 'USD').forecast, '0.3%'); assert.equal(all.find(r => r.currency === 'AUD').previous, null);
assert.ok(all.every(r => /^[0-9a-f]{64}$/.test(r.id)));
const cal = parseCalendar(rows.filter(r => r.title && r.date !== 'soon'), now.toISOString());
assert.equal(cal.from, '2026-11-22', 'UTC Sunday before New York midnight still belongs to the preceding week');
assert.throws(() => parseCalendar(rows.filter(r => r.title && r.date !== 'soon'), '2026-11-29T05:00:00Z'), /does not cover the current week/, 'old rows are rejected once the New York week actually changes');
assert.equal(cal.all.length, 4, 'public list has every country and importance');
assert.ok(cal.events.every(e => ['high', 'medium'].includes(e.impact)), 'scoring list stays high/medium');
const reported = publicRows([{...rows[0], actual: 0, unit: '%', reference: 'October', revised: '0.1%'}])[0];
assert.equal(reported.actual, '0', 'zero actual remains source-supplied data');
assert.equal(reported.unit, '%'); assert.equal(reported.reference, 'October'); assert.equal(reported.revised, '0.1%');
assert.equal(publicRows([{...rows[0], actual: 'pending'}])[0].actual, undefined, 'placeholder never becomes a released figure');
assert.equal(publicRows([{...rows[0], actual: Infinity}])[0].actual, undefined, 'invalid actual omitted');
const research = parseCalendar([{...rows[0], actual: '0.4%'}], now.toISOString());
assert.equal(research.events[0].actual, null, 'public display change does not alter Quant scoring semantics');
assert.equal(research.all[0].actual, '0.4%', 'public calendar preserves an actual only when provided');
const shifted = publicRows([{...rows[0], date: new Date(Date.parse(rows[0].date) + 30 * 60000).toISOString()}])[0];
assert.equal(shifted.stableEventID, all.find(r => r.currency === 'USD').stableEventID, 'day identity survives same-day schedule revision');
assert.notEqual(shifted.id, all.find(r => r.currency === 'USD').id, 'existing timestamp IDs remain unchanged');
console.log('FYNX calendar: public rows keep every country and importance; scoring events unchanged; bad rows dropped.');
