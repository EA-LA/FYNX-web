/* FYNX Trader system: deterministic calculation engine (no AI, no random numbers shown as data).
 * Every figure here is computed from the trader's own records or the inputs they type. When a sample is too small
 * to mean anything the functions return null and the UI shows "Insufficient data" instead of a number.
 * Works in the browser (window.FynxTraderMath) and in Node tests (module.exports). */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.FynxTraderMath = api; })(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';
  const num = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) ? Number(v) : null;
  const sum = a => a.reduce((s, x) => s + x, 0);
  const MIN_SAMPLE = 10;      // below this, statistics are "Insufficient data"
  const RELIABLE_SAMPLE = 30; // from here, sample size is "moderate"; 100+ is "good"

  /* Normalise journal records. Realized P/L as recorded is net of costs when the trader entered it that way; fees and
     swap are reported separately and are never subtracted a second time. Direction is inferred from where the stop sits. */
  function normalise(trades) {
    return (Array.isArray(trades) ? trades : []).map(t => {
      const entry = num(t.entry), sl = num(t.sl), tp = num(t.tp), pl = num(t.pl ?? t.pnl);
      const side = /^(s|short|sell)/i.test(t.side || t.direction || '') ? 'short' : /^(b|l|long|buy)/i.test(t.side || t.direction || '') ? 'long' : entry !== null && sl !== null && entry !== sl ? (sl < entry ? 'long' : 'short') : null;
      const risk = entry !== null && sl !== null ? Math.abs(entry - sl) : null, reward = entry !== null && tp !== null ? Math.abs(tp - entry) : null;
      return {symbol: String(t.symbol || '').toUpperCase().replace(/[^A-Z0-9./=^-]/g, '') || '—', date: /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || '').slice(0, 10)) ? String(t.date).slice(0, 10) : null,
        session: String(t.session || ''), pl, entry, sl, tp, side, plannedRR: risk && reward !== null ? reward / risk : null,
        fees: num(t.fees), swap: num(t.swap), currency: t.currency || null};
    }).filter(t => t.pl !== null);
  }

  /* Wilson score interval for a proportion (95% by default). */
  function wilson(successes, n, z = 1.959964) {
    if (!n) return null;
    const p = successes / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
  }

  /* Peak-to-trough drawdown of the cumulative realized P/L curve, in account currency (and % of peak equity when a
     starting balance is known). */
  function drawdown(pls, startBalance = null) {
    let equity = startBalance ?? 0, peak = equity, max = 0, maxPct = 0;
    for (const x of pls) { equity += x; if (equity > peak) peak = equity; const dd = peak - equity; if (dd > max) max = dd; if (startBalance !== null && peak > 0) maxPct = Math.max(maxPct, dd / peak); }
    const current = peak - equity;
    return {max, current, maxPct: startBalance !== null ? maxPct : null, currentPct: startBalance !== null && peak > 0 ? current / peak : null, equity};
  }

  function streaks(pls) {
    let w = 0, l = 0, maxW = 0, maxL = 0;
    for (const x of pls) { if (x > 0) { w++; l = 0; } else if (x < 0) { l++; w = 0; } else { w = 0; l = 0; } maxW = Math.max(maxW, w); maxL = Math.max(maxL, l); }
    return {maxWins: maxW, maxLosses: maxL, currentLosses: l, currentWins: w};
  }

  /* Core performance statistics. Expectancy = (Win rate × Average win) − (Loss rate × Average loss). */
  function stats(input, {startBalance = null} = {}) {
    const trades = normalise(input).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const pls = trades.map(t => t.pl), n = pls.length, wins = pls.filter(x => x > 0), losses = pls.filter(x => x < 0), be = n - wins.length - losses.length;
    const grossWin = sum(wins), grossLoss = -sum(losses), decided = wins.length + losses.length;
    const winRate = decided ? wins.length / decided : null, avgWin = wins.length ? grossWin / wins.length : null, avgLoss = losses.length ? grossLoss / losses.length : null;
    const expectancy = winRate !== null && avgWin !== null && avgLoss !== null ? winRate * avgWin - (1 - winRate) * avgLoss : decided ? sum(pls) / n : null;
    const rrs = trades.map(t => t.plannedRR).filter(x => x !== null && Number.isFinite(x));
    const costs = trades.filter(t => t.fees !== null || t.swap !== null);
    return {
      n, wins: wins.length, losses: losses.length, breakeven: be, net: sum(pls), grossWin, grossLoss,
      winRate, lossRate: winRate === null ? null : 1 - winRate, avgWin, avgLoss,
      payoff: avgWin !== null && avgLoss ? avgWin / avgLoss : null,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null,
      expectancy, breakEvenWinRate: avgWin !== null && avgLoss !== null ? avgLoss / (avgWin + avgLoss) : null,
      avgPlannedRR: rrs.length ? sum(rrs) / rrs.length : null, rrSample: rrs.length,
      winRateCI: decided ? wilson(wins.length, decided) : null,
      costs: {sample: costs.length, fees: sum(costs.map(t => t.fees || 0)), swap: sum(costs.map(t => t.swap || 0))},
      drawdown: drawdown(pls, startBalance), streaks: streaks(pls),
      reliability: n >= 100 ? 'good' : n >= RELIABLE_SAMPLE ? 'moderate' : n >= MIN_SAMPLE ? 'low' : 'insufficient',
      sufficient: n >= MIN_SAMPLE, trades
    };
  }

  function groupBy(trades, key) {
    const map = new Map();
    for (const t of normalise(trades)) { const k = typeof key === 'function' ? key(t) : t[key]; if (!k) continue; if (!map.has(k)) map.set(k, []); map.get(k).push(t); }
    return [...map.entries()].map(([k, list]) => ({key: k, n: list.length, net: sum(list.map(t => t.pl)), winRate: (() => { const d = list.filter(t => t.pl !== 0); return d.length ? d.filter(t => t.pl > 0).length / d.length : null; })()})).sort((a, b) => b.net - a.net);
  }

  /* P/L inside a calendar window ending on `today` (YYYY-MM-DD, the trader's local date). */
  function periodPL(trades, today) {
    const list = normalise(trades).filter(t => t.date), d = new Date(today + 'T00:00:00Z');
    const dow = (d.getUTCDay() + 6) % 7, weekStart = new Date(d.getTime() - dow * 86400000).toISOString().slice(0, 10), monthStart = today.slice(0, 8) + '01';
    const inRange = from => list.filter(t => t.date >= from && t.date <= today);
    const pack = arr => ({n: arr.length, net: sum(arr.map(t => t.pl))});
    return {day: pack(inRange(today)), week: pack(inRange(weekStart)), month: pack(inRange(monthStart))};
  }

  /* Probability of at least one run of `k` consecutive losses within the next `n` independent trades, loss prob `q`. */
  function probLosingStreak(q, k, n) {
    if (!(q >= 0 && q <= 1) || k < 1 || n < 1) return null;
    if (k > n) return 0;
    // f[i][j] = probability, after i trades, of no k-run yet and a current run of j losses.
    let f = new Array(k).fill(0); f[0] = 1;
    for (let i = 0; i < n; i++) { const g = new Array(k).fill(0); for (let j = 0; j < k; j++) { if (!f[j]) continue; g[0] += f[j] * (1 - q); if (j + 1 < k) g[j + 1] += f[j] * q; } f = g; }
    return 1 - sum(f);
  }

  /* Risk of ruin under stated assumptions: each trade risks a fixed fraction `riskPct` of current equity, wins pay
     `payoff` × risk with probability `p`. Ruin = equity falls to `ruinAt` (e.g. 0.5 = a 50% drawdown) within `horizon`
     trades. Solved exactly by dynamic programming on the number of net wins (equity depends only on the counts). */
  function riskOfRuin({p, payoff, riskPct, ruinAt = 0.5, horizon = 200}) {
    if (!(p > 0 && p < 1) || !(payoff > 0) || !(riskPct > 0 && riskPct < 1) || !(ruinAt > 0 && ruinAt < 1)) return null;
    const up = Math.log(1 + riskPct * payoff), down = Math.log(1 - riskPct), floor = Math.log(ruinAt);
    // state: map of wins - losses offset → probability, with equity = w*up + l*down; track (w,l) via l = i - w.
    let alive = new Map([[0, 1]]), ruined = 0;
    for (let i = 0; i < horizon; i++) {
      const next = new Map();
      for (const [w, pr] of alive) {
        const l = i - w;
        const addWin = w + 1, eqW = addWin * up + l * down; if (eqW <= floor) ruined += pr * p; else next.set(addWin, (next.get(addWin) || 0) + pr * p);
        const eqL = w * up + (l + 1) * down; if (eqL <= floor) ruined += pr * (1 - p); else next.set(w, (next.get(w) || 0) + pr * (1 - p));
      }
      alive = next;
    }
    return Math.min(1, Math.max(0, ruined));
  }

  /* Position sizing. Returns units in the instrument's natural unit, the money at risk and the notional value. */
  function positionSize({kind, balance, riskPct, entry, stop, contractSize = null, tickValue = null, tickSize = null, pipValue = null, quoteToAccount = 1}) {
    const b = num(balance), r = num(riskPct), e = num(entry), s = num(stop);
    if (!(b > 0) || !(r > 0) || !(e > 0) || !(s > 0) || e === s) return null;
    const riskMoney = b * r / 100, dist = Number(Math.abs(e - s).toPrecision(12)); // 1.1 − 1.095 must be 0.005, not 0.0050000000000001
    if (kind === 'futures') {
      if (!(tickValue > 0) || !(tickSize > 0)) return null;
      const perContract = dist / tickSize * tickValue, contracts = Math.floor(riskMoney / perContract);
      return {units: contracts, unitLabel: 'contracts', riskMoney, actualRisk: contracts * perContract, perUnitRisk: perContract, notional: contractSize ? contracts * e * contractSize : null, distance: dist, ticks: dist / tickSize};
    }
    if (kind === 'forex') {
      // Standard lot = 100,000 units of base. Loss per lot = distance × 100,000 in quote currency, converted to account.
      const perLot = dist * 100000 * quoteToAccount, lots = Math.floor(Number((riskMoney / perLot * 100).toPrecision(12))) / 100;
      return {units: lots, unitLabel: 'lots', riskMoney, actualRisk: lots * perLot, perUnitRisk: perLot, notional: lots * 100000 * e * quoteToAccount, distance: dist, pips: dist / (e > 20 ? 0.01 : 0.0001)};
    }
    const perUnit = dist * quoteToAccount, fractional = kind === 'crypto', units = fractional ? Math.floor(riskMoney / perUnit * 1e6) / 1e6 : Math.floor(riskMoney / perUnit);
    return {units, unitLabel: kind === 'crypto' ? 'coins' : 'shares', riskMoney, actualRisk: units * perUnit, perUnitRisk: perUnit, notional: units * e * quoteToAccount, distance: dist};
  }

  /* Pre-trade validation. Each rule returns pass / caution / fail / nodata with a reason. A failed mandatory rule
     makes the overall result "Rules Not Satisfied" no matter how many other rules pass. */
  function validate(input) {
    const {direction, entry, stop, target, balance, riskPct, plan = {}, todayTrades = [], todayPL = 0, events = [], now = Date.now(), symbol = '', checklist = {}, history = null} = input;
    const e = num(entry), s = num(stop), t = num(target), b = num(balance), r = num(riskPct);
    const rules = [];
    const add = (id, label, status, detail, mandatory = false) => rules.push({id, label, status, detail, mandatory});
    const long = direction !== 'short';
    if (e === null || s === null) add('stop', 'Stop-loss set', 'fail', 'Enter an entry price and a stop-loss price.', true);
    else if (long ? s >= e : s <= e) add('stop', 'Stop-loss on the correct side', 'fail', long ? 'For a buy, the stop must be below the entry.' : 'For a sell, the stop must be above the entry.', true);
    else add('stop', 'Stop-loss on the correct side', 'pass', `Stop is ${Number(Math.abs(e - s).toPrecision(6))} away from entry.`, true);
    let rr = null;
    if (e !== null && s !== null && t !== null && e !== s) {
      const wrong = long ? t <= e : t >= e;
      rr = Math.abs(t - e) / Math.abs(e - s);
      const minRR = num(plan.minRR) ?? 1.5;
      if (wrong) add('target', 'Take-profit on the correct side', 'fail', long ? 'For a buy, the target must be above the entry.' : 'For a sell, the target must be below the entry.', true);
      else add('rr', `Reward-to-risk at least ${minRR}`, rr >= minRR ? 'pass' : rr >= 1 ? 'caution' : 'fail', `Planned reward-to-risk is ${rr.toFixed(2)}.`, !!plan.rrMandatory);
    } else add('rr', 'Reward-to-risk', 'nodata', 'Enter a take-profit price to measure reward-to-risk.');
    const maxRisk = num(plan.maxRiskPct) ?? 1;
    if (r === null || b === null) add('risk', `Risk at or under ${maxRisk}% of the account`, 'nodata', 'Enter the account size and the risk you plan to take.', true);
    else add('risk', `Risk at or under ${maxRisk}% of the account`, r <= maxRisk ? 'pass' : 'fail', `This trade risks ${r}% (${(b * r / 100).toFixed(2)}).`, true);
    const maxTrades = num(plan.maxTrades);
    if (maxTrades) add('count', `No more than ${maxTrades} trades today`, todayTrades.length < maxTrades ? 'pass' : 'fail', `${todayTrades.length} trade${todayTrades.length === 1 ? '' : 's'} recorded in your journal today.`, true);
    const maxLoss = num(plan.maxDailyLossPct);
    if (maxLoss && b) { const limit = b * maxLoss / 100, room = limit + Math.min(0, todayPL), worst = r !== null ? b * r / 100 : 0;
      add('dailyloss', `Daily loss limit (${maxLoss}%)`, todayPL <= -limit ? 'fail' : worst > room ? 'caution' : 'pass', todayPL <= -limit ? `Today's journal P/L ${todayPL.toFixed(2)} has reached the ${limit.toFixed(2)} limit. Stop for today.` : `Room left today: ${room.toFixed(2)}. This trade risks ${worst.toFixed(2)}.`, true); }
    const avoid = String(plan.avoid || '').toUpperCase().split(/[\s,;]+/).filter(Boolean), sym = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (sym && avoid.some(a => sym.includes(a.replace(/[^A-Z0-9]/g, '')))) add('avoid', 'Not on today’s avoid list', 'fail', `${symbol} is on your markets-to-avoid list for today.`, true);
    const ccy = (sym.match(/[A-Z]{3}/g) || []).concat(sym.includes('XAU') ? ['USD'] : [], /^(SPX|SPY|ES|NQ|NDX|DJI|US30|QQQ|AAPL|TSLA|NVDA|MSFT|AMZN)/.test(sym) ? ['USD'] : []);
    if (!events) add('events', 'No high-impact event within 30 minutes', 'nodata', 'The economic calendar is not loaded.');
    else {
      const soon = events.filter(ev => ev && ev.impact === 'high' && Math.abs(Date.parse(ev.time) - now) <= 30 * 60000 && (!ccy.length || ccy.includes(String(ev.currency || '').toUpperCase())));
      add('events', 'No high-impact event within 30 minutes', soon.length ? (plan.eventsMandatory ? 'fail' : 'caution') : 'pass', soon.length ? soon.map(ev => `${ev.currency} ${ev.name} at ${new Date(ev.time).toISOString().slice(11, 16)} UTC`).join('; ') : 'No high-impact release for this market in the next 30 minutes.', !!plan.eventsMandatory);
    }
    for (const [item, ok] of Object.entries(checklist || {})) add('check:' + item, item, ok ? 'pass' : 'fail', ok ? 'Confirmed.' : 'Not confirmed yet.', true);
    if (history && history.n >= MIN_SAMPLE) add('history', `Your record on ${symbol}`, history.net >= 0 ? 'pass' : 'caution', `${history.n} journal trades, net ${history.net.toFixed(2)}, win rate ${history.winRate === null ? '—' : Math.round(history.winRate * 100) + '%'}.`);
    else add('history', `Your record on ${symbol || 'this market'}`, 'nodata', `Insufficient data: ${history ? history.n : 0} journal trade${history && history.n === 1 ? '' : 's'} (needs ${MIN_SAMPLE}).`);
    // A failed mandatory rule always wins; an optional rule that fails is a caution, never hidden.
    const mandatoryFail = rules.some(x => x.mandatory && x.status === 'fail');
    const coreMissing = rules.some(x => x.mandatory && x.status === 'nodata');
    const verdict = mandatoryFail ? 'Rules Not Satisfied' : coreMissing ? 'Insufficient Data' : rules.some(x => x.status === 'caution' || x.status === 'fail') ? 'Caution' : 'Rules Satisfied';
    return {verdict, rules, rr, passed: rules.filter(x => x.status === 'pass').length, total: rules.length};
  }

  /* Discipline checks that the journal can actually support. Each returns the days/trades that triggered it. */
  function discipline(trades, plan = {}) {
    const list = normalise(trades).filter(t => t.date), byDay = new Map();
    for (const t of list) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
    const maxTrades = num(plan.maxTrades), out = [];
    if (maxTrades) { const days = [...byDay].filter(([, d]) => d.length > maxTrades); out.push({id: 'overtrading', label: 'Days over your trade limit', count: days.length, of: byDay.size, detail: days.slice(-5).map(([d, a]) => `${d}: ${a.length} trades`).join(' · ')}); }
    const noStop = list.filter(t => t.sl === null); out.push({id: 'nostop', label: 'Trades recorded without a stop-loss', count: noStop.length, of: list.length, detail: ''});
    const lowRR = list.filter(t => t.plannedRR !== null && t.plannedRR < (num(plan.minRR) ?? 1)); out.push({id: 'lowrr', label: `Planned reward-to-risk under ${num(plan.minRR) ?? 1}`, count: lowRR.length, of: list.filter(t => t.plannedRR !== null).length, detail: ''});
    // After a losing day, did the next trading day have more trades than the trader's own median? (pattern consistent with revenge trading)
    const days = [...byDay.keys()].sort(), counts = days.map(d => byDay.get(d).length), median = counts.length ? [...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)] : 0;
    let after = 0, afterOver = 0; for (let i = 1; i < days.length; i++) { const prevNet = sum(byDay.get(days[i - 1]).map(t => t.pl)); if (prevNet < 0) { after++; if (byDay.get(days[i]).length > median) afterOver++; } }
    out.push({id: 'afterloss', label: 'Busier-than-usual days right after a losing day', count: afterOver, of: after, detail: `Your median is ${median} trade${median === 1 ? '' : 's'} a day.`});
    const scored = out.filter(x => x.of > 0), score = scored.length ? Math.round(100 * (1 - sum(scored.map(x => x.count / x.of)) / scored.length)) : null;
    return {checks: out, score: list.length >= MIN_SAMPLE ? score : null, days: byDay.size};
  }

  return {normalise, stats, wilson, drawdown, streaks, groupBy, periodPL, probLosingStreak, riskOfRuin, positionSize, validate, discipline, MIN_SAMPLE, RELIABLE_SAMPLE};
});
