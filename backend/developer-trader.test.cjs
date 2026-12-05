'use strict';
// FYNX API 13–15: Trade Journal Analytics, Strategy Lab and Pre-Trade Check.
const test = require('node:test');
const assert = require('node:assert/strict');
const {trader} = require('./developer-trader.cjs');
const {InputError} = require('./developer-engine.cjs');
const api = require('./developer-access.cjs');

const t0 = Date.parse('2026-11-02T08:00:00Z');
const PNL = [120, -80, -100, 250, -90, -95, -300, 180, 60, -70, 140, -60, 200, -110, 90];
const trades = PNL.map((p, i) => ({
  symbol: i % 3 ? 'EURUSD' : 'XAUUSD', setup: i % 2 ? 'breakout' : 'pullback', direction: i % 2 ? 'long' : 'short',
  pnl: String(p), fees: '2', risk_amount: i === 6 ? '300' : '100',
  opened_at: new Date(t0 + i * 3600e3).toISOString(), closed_at: new Date(t0 + i * 3600e3 + (p < 0 ? 50 : 20) * 60e3).toISOString()
}));
const rejects = (fn, re) => assert.throws(fn, e => e instanceof InputError && re.test(e.message));

test('journal summary: exact totals after fees, streaks, drawdown and R statistics', () => {
  const s = trader('journal', 'summary', {trades, starting_balance: '10000'});
  assert.equal(s.trades, 15);
  assert.equal(s.wins, 7);
  assert.equal(s.losses, 8);
  assert.equal(s.net_pnl, '105.00', 'sum of pnl minus 2.00 fees per trade');
  assert.equal(s.total_fees, '30.00');
  assert.equal(s.gross_profit, '1026.00');
  assert.equal(s.gross_loss, '-921.00');
  assert.equal(s.profit_factor, '1.11');
  assert.equal(s.max_consecutive_losses, 3);
  assert.equal(s.largest_loss, '-302.00');
  assert.equal(s.ending_balance, '10105.00');
  assert.equal(s.expectancy_r, '0.204');
  assert.equal(s.average_hold_minutes, '36.0');
  assert.match(s.notes[0], /fewer_than_30_trades/);
  assert.equal(s.data_basis, 'caller_supplied');
});

test('journal breakdown: groups by session, symbol, weekday in a time zone, and tags', () => {
  const s = trader('journal', 'breakdown', {trades, by: 'session'});
  assert.deepEqual(s.groups.map(g => g.key), ['new_york', 'london', 'after_hours', 'london_new_york_overlap']);
  assert.equal(s.best, 'new_york');
  assert.equal(s.groups.reduce((n, g) => n + g.trades, 0), 15);
  const sym = trader('journal', 'breakdown', {trades, by: 'symbol'});
  assert.deepEqual(sym.groups.map(g => g.key).sort(), ['EURUSD', 'XAUUSD']);
  const day = trader('journal', 'breakdown', {trades: [{pnl: 5, opened_at: '2026-11-03T02:00:00Z'}], by: 'weekday', timezone: 'America/New_York'});
  assert.equal(day.groups[0].key, 'monday', '02:00 UTC Tuesday is Monday evening in New York');
  const tags = trader('journal', 'breakdown', {trades: [{pnl: 5, tags: ['a', 'b']}, {pnl: -3}], by: 'tag'});
  assert.deepEqual(tags.groups.map(g => g.key).sort(), ['a', 'b', 'untagged']);
  rejects(() => trader('journal', 'breakdown', {trades, by: 'colour'}), /by must be one of/);
  rejects(() => trader('journal', 'breakdown', {trades, by: 'hour', timezone: 'Mars/Base'}), /IANA/);
});

test('journal behavior: finds revenge trading, overtrading, size escalation and slow exits on losers', () => {
  const b = trader('journal', 'behavior', {trades, max_trades_per_day: 10});
  const ids = b.findings.map(f => f.id);
  assert.ok(ids.includes('revenge_trading'));
  assert.deepEqual(b.findings.find(f => f.id === 'revenge_trading').trades, [6], 'the 3× size trade right after a loss');
  assert.ok(ids.includes('overtrading'));
  assert.ok(ids.includes('holding_losers_longer'));
  assert.equal(b.findings.find(f => f.id === 'holding_losers_longer').ratio, '2.50');
  assert.ok(b.discipline_score >= 0 && b.discipline_score <= 100);
  const clean = trader('journal', 'behavior', {trades: [{pnl: 10, r_multiple: 1}, {pnl: -5, r_multiple: -0.5}, {pnl: 12, r_multiple: 1.2}]});
  assert.equal(clean.discipline_score, 100);
  assert.equal(clean.rating, 'disciplined');
});

test('journal input validation is strict and bounded', () => {
  rejects(() => trader('journal', 'summary', {trades: []}), /1 to 2,000/);
  rejects(() => trader('journal', 'summary', {trades: [{pnl: 'ten'}]}), /pnl must be/);
  rejects(() => trader('journal', 'summary', {trades: [{pnl: 1, opened_at: '2026-11-02'}]}), /ISO 8601/);
  rejects(() => trader('journal', 'summary', {trades: [{pnl: 1, opened_at: '2026-11-02T10:00:00Z', closed_at: '2026-11-02T09:00:00Z'}]}), /before opened_at/);
  rejects(() => trader('journal', 'summary', {trades: Array(2001).fill({pnl: 1})}), /1 to 2,000/);
  rejects(() => trader('journal', 'nope', {trades}), /Endpoint not found/);
});

test('monte carlo: deterministic by seed and matches theory for fixed sizing', () => {
  const x = {win_rate_percent: '45', average_win_r: '2', risk_percent: '1', trades: 200, simulations: 2000};
  assert.deepEqual(trader('simulation', 'monte-carlo', x), trader('simulation', 'monte-carlo', x));
  assert.notDeepEqual(trader('simulation', 'monte-carlo', {...x, seed: 7}).ending_balance, trader('simulation', 'monte-carlo', x).ending_balance);
  const fixed = trader('simulation', 'monte-carlo', {...x, simulations: 10000, sizing: 'fixed', starting_balance: '1'});
  assert.ok(Math.abs(Number(fixed.ending_balance.mean) - 1.70) < 0.02, 'mean = 1 + 200 × 1% × 0.35R');
  const losing = trader('simulation', 'monte-carlo', {win_rate_percent: '30', average_win_r: '1', risk_percent: '5', trades: 300, simulations: 500});
  assert.deepEqual(losing.warnings, ['negative_or_zero_expectancy']);
  assert.ok(Number(losing.probability_of_ruin_percent) > 90);
  const boot = trader('simulation', 'monte-carlo', {r_multiples: ['2', '-1', '-1', '3', '-1'], trades: 50, simulations: 200});
  assert.equal(boot.model, 'bootstrap');
  assert.equal(boot.edge.expectancy_r, '0.400');
  rejects(() => trader('simulation', 'monte-carlo', {...x, trades: 1000, simulations: 10000}), /2,000,000/);
});

test('risk of ruin: ruin rises with risk and the safe level is reported', () => {
  const r = trader('simulation', 'risk-of-ruin', {win_rate_percent: '45', average_win_r: '2', trades: 200, simulations: 1000, risk_percents: [0.5, 2, 5, 10]});
  const ruin = r.table.map(t => Number(t.probability_of_ruin_percent));
  for (let i = 1; i < ruin.length; i++) assert.ok(ruin[i] >= ruin[i - 1], 'monotonic in risk');
  assert.equal(r.highest_risk_within_limit, '2.00');
});

test('losing streaks: exact probabilities for a fair coin', () => {
  const s = trader('simulation', 'streaks', {win_rate_percent: '50', trades: 100});
  assert.equal(s.table[0].probability_percent, '100.00');
  assert.equal(s.expected_longest_losing_streak, '5.99', 'classic longest-run result for 100 flips');
  assert.equal(s.longest_losing_streak_95_percent, 9);
  assert.equal(trader('simulation', 'streaks', {win_rate_percent: '100', trades: 50}).longest_losing_streak_95_percent, 0);
  const one = trader('simulation', 'streaks', {win_rate_percent: '40', trades: 1, max_streak: 2});
  assert.equal(one.table[0].probability_percent, '60.00');
  assert.equal(one.table[1].probability_percent, '0.00');
});

test('pre-trade check: sizes the trade, applies every rule and blocks entries near high-impact news', () => {
  const base = {direction: 'long', account_balance: '10000', risk_percent: '1', entry_price: '1.0850', stop_loss_price: '1.0820', take_profit_price: '1.0940', value_per_point: '100000', lot_step: '0.01'};
  const go = trader('plan', 'evaluate', base);
  assert.equal(go.position.lots, '0.33');
  assert.equal(go.position.risk_amount, '99.00', 'floored to the lot step, never above budget');
  assert.equal(go.position.reward_to_risk, '3.00');
  assert.equal(go.position.break_even_win_rate_percent, '25.00');
  assert.equal(go.verdict, 'go');
  const news = trader('plan', 'evaluate', {...base, events: [{title: 'US CPI m/m', time: '2026-11-02T13:30:00Z', impact: 'high'}], at: '2026-11-02T13:10:00Z'});
  assert.equal(news.verdict, 'no_go');
  assert.equal(news.checks.find(c => c.id === 'scheduled_news').status, 'fail');
  const tired = trader('plan', 'evaluate', {...base, rules: {consecutive_losses: 3, today_pnl: '-480', daily_loss_limit_percent: '5', trades_today: 5, max_trades_per_day: 5}});
  assert.deepEqual(tired.checks.filter(c => c.status === 'fail').map(c => c.id).sort(), ['daily_loss_limit', 'losing_streak', 'trades_per_day']);
  const poorRR = trader('plan', 'evaluate', {...base, take_profit_price: '1.0870'});
  assert.equal(poorRR.checks.find(c => c.id === 'reward_to_risk').status, 'fail');
  const tiny = trader('plan', 'evaluate', {...base, risk_amount: '1', risk_percent: undefined, minimum_lot: '0.01'});
  assert.equal(tiny.position.lots, '0');
  assert.equal(tiny.verdict, 'no_go');
  rejects(() => trader('plan', 'evaluate', {...base, stop_loss_price: '1.0900'}), /below entry_price/);
  rejects(() => trader('plan', 'evaluate', {...base, risk_amount: '50'}), /only one of/);
});

test('new products have their own key scopes and fail closed for unknown routes', () => {
  for (const s of ['journal:calculate', 'simulation:calculate', 'plan:calculate']) assert.ok(api.SCOPES.includes(s));
  assert.equal(api.required('/v1/journal/summary'), 'journal:calculate');
  assert.equal(api.required('/v1/simulation/streaks'), 'simulation:calculate');
  assert.equal(api.required('/v1/plan/evaluate'), 'plan:calculate');
  assert.equal(api.permits({scopes: ['risk:calculate']}, '/v1/journal/summary'), false, 'old keys with a product list do not gain new products');
  assert.equal(api.permits({scopes: ['journal:calculate']}, '/v1/journal/behavior'), true);
});
