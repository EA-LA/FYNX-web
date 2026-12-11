/* FYNX Human Performance Intelligence: readiness, loss intelligence, reports and protection rules. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const H = require('../assets/js/hpi-core.js');

const calm = {sleepHours: 7.5, sleepQuality: 4, stress: 2, emotion: 'calm', energy: 4, focus: 4, fuel: 'yes', fatigue: 2, recentLoss: 'none', recover: 'no', planConfidence: 5, fomo: 'no'};

test('readiness: a rested, calm trader is GREEN with no reasons', () => {
  const r = H.readiness(calm);
  assert.equal(r.status, 'green'); assert.equal(r.red.length + r.yellow.length, 0);
});
test('readiness: unanswered questions never produce a status', () => {
  const {fomo, ...rest} = calm; void fomo;
  const r = H.readiness(rest);
  assert.equal(r.status, 'incomplete'); assert.deepEqual(r.missing, ['fomo']);
});
test('readiness: each caution is listed with its reason and next step', () => {
  const r = H.readiness({...calm, sleepHours: 6, stress: 4, fomo: 'some'});
  assert.equal(r.status, 'yellow');
  assert.deepEqual(r.yellow.map(x => x.id).sort(), ['fomo', 'sleepHours', 'stress']);
  assert.ok(r.yellow.every(x => x.why && x.next));
});
test('readiness: RED triggers — revenge urge, very short sleep, anger, substances, big loss with urge', () => {
  for (const extra of [{recover: 'yes'}, {sleepHours: 4}, {emotion: 'upset'}, {substances: 'yes'}, {recentLoss: 'big', recover: 'some'}, {stress: 5, focus: 1}, {fomo: 'strong', planConfidence: 2}]) {
    assert.equal(H.readiness({...calm, ...extra}).status, 'red', JSON.stringify(extra));
  }
  assert.equal(H.readiness({...calm, recentLoss: 'big'}).status, 'yellow', 'a big loss alone is caution, not red');
});

/* ---- loss intelligence ---- */
function trades() {
  const out = []; let d = new Date('2026-09-01T12:00:00Z');
  for (let day = 0; day < 40; day++) {
    const date = d.toISOString().slice(0, 10);
    const busy = day % 4 === 0;   // every 4th day: 6 trades, the others 2
    const n = busy ? 6 : 2;
    for (let k = 0; k < n; k++) out.push({date, symbol: k % 2 ? 'EURUSD' : 'XAUUSD', pl: busy ? (k % 2 ? -80 : 20) : (k % 2 ? -40 : 60), sl: k === 0 && busy ? null : 1.1, entry: 1.2, tp: 1.4, session: busy ? 'New York' : 'London', notes: busy && k === 1 ? 'revenge trade' : ''});
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}
test('loss intelligence: overtrading days are compared with evidence and sample sizes', () => {
  const obs = H.observations(trades(), {plan: {maxTrades: 3}, money: v => v.toFixed(0)});
  const o = obs.find(x => x.id === 'overtrading');
  assert.equal(o.strength, 'pattern');
  assert.equal(o.a.n, 60); assert.equal(o.b.n, 60);
  assert.equal(o.a.avgLoss, -80); assert.equal(o.b.avgLoss, -40);
  assert.match(o.text, /more than your planned 3 trades/);
  assert.match(o.text, /-80/);
});
test('loss intelligence: small groups say "needs more trades" instead of a finding', () => {
  const obs = H.observations(trades().slice(0, 8), {plan: {maxTrades: 3}});   // 6 trades on the busy day, 2 on the next
  assert.equal(obs.find(x => x.id === 'overtrading').strength, 'insufficient');
});
test('loss intelligence: weakest session, readiness days and emotion notes come from the user’s own records', () => {
  const t = trades(), readinessByDate = {};
  for (const x of t) readinessByDate[x.date] = x.session === 'New York' ? 'red' : 'green';
  const obs = H.observations(t, {readinessByDate});
  assert.match(obs.find(x => x.id === 'session').title, /New York/);
  assert.ok(obs.find(x => x.id === 'readiness').a.avg < obs.find(x => x.id === 'readiness').b.avg);
  const notes = obs.find(x => x.id === 'emotion-notes');
  assert.equal(notes.a.n, 10); assert.equal(notes.strength, 'early', '10 tagged trades: shown, marked as an early pattern');
});
test('reports: week, month, quarter and year rows', () => {
  const t = trades();
  const m = H.periodReport(t, 'month', {maxTrades: 3});
  assert.deepEqual(m.map(r => r.period), ['2026-10', '2026-09']);
  assert.equal(m.reduce((s, r) => s + r.trades, 0), t.length);
  assert.equal(H.periodKey('2026-12-10', 'week'), 'Week of 2026-12-07');
  assert.equal(H.periodKey('2026-12-10', 'quarter'), '2026 Q4');
});

/* ---- protection ---- */
test('protection: limits use today’s journal only; alerts are informational text', () => {
  const now = Date.parse('2026-12-10T15:00:00Z');
  const t = [{date: '2026-12-10', pl: -60}, {date: '2026-12-10', pl: -50}, {date: '2026-12-09', pl: -500}];
  const r = H.protection({maxDailyLoss: 100, maxTrades: 3, maxLosingTrades: 2, sessionMinutes: 90, cooldownMinutes: 15, restDays: [0]},
    {trades: t, today: '2026-12-10', weekday: 4, sessionStartedAt: now - 95 * 60000, lastLossAt: now - 5 * 60000, now});
  assert.equal(r.trades, 2); assert.equal(r.net, -110);
  assert.deepEqual(r.alerts.map(a => a.id).sort(), ['cooldown', 'maxDailyLoss', 'maxLosingTrades', 'sessionMinutes']);
  assert.equal(r.cooldownLeft, 10);
  assert.equal(H.protection({restDays: [4]}, {trades: [], today: '2026-12-10', weekday: 4}).alerts[0].id, 'rest');
  assert.equal(H.protection({}, {trades: t, today: '2026-12-10'}).alerts.length, 0, 'no rules, no alerts');
});
test('coach safety: crisis language is detected so support resources are shown first', () => {
  assert.ok(H.crisis('I want to kill myself after this loss'));
  assert.ok(H.crisis('thinking about suicide'));
  assert.ok(!H.crisis('this trade killed my account'));
});

test('coach mode: safety prompt is used and shared statistics are labelled as consented', () => {
  const A = require('../fn/assistant.js');
  const m = A.buildMessages({question: 'Why do I keep revenge trading?', mode: 'coach', context: {performance: ['Journal: 40 trades, net −120.00'], page: 'Coach'}});
  assert.equal(m[0].content, A.COACH);
  assert.match(A.COACH, /Never suggest trading more/); assert.match(A.COACH, /988/); assert.match(A.COACH, /Do not diagnose/);
  assert.match(m.at(-1).content, /Trader data \(shared with consent\): Journal: 40 trades/);
  assert.equal(A.buildMessages({question: 'What is a pip?'})[0].content, A.SYSTEM, 'the site assistant is unchanged');
});
