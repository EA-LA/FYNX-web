/* FYNX Human Performance Intelligence · core logic (browser and Node, unit-tested).
 *
 *   readiness(answers)              Daily trading readiness: GREEN / YELLOW / RED with every reason and next step.
 *                                   Transparent rules on self-reported answers. Educational, not a clinical test.
 *   observations(trades, opts)      Loss Intelligence: patterns in the trader's own journal, each with the numbers and
 *                                   sample sizes behind it. A pattern is shown only when both groups have enough trades,
 *                                   and is described as an association, never as the cause.
 *   periodReport(trades, unit)      Day / week / month / quarter / year summary rows.
 *   protection(rules, state)        Personal protection rules evaluated against today's journal and the session timer.
 *                                   Informational alerts only; nothing here can block an order.
 *
 * Nothing is invented: missing inputs produce "not enough data", never a default score. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxHPI = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN_GROUP = 5;

  /* ---------------------------------------------------------------- readiness */
  const QUESTIONS = [
    {id: 'sleepHours', label: 'Hours of sleep last night', type: 'number', min: 0, max: 16, step: 0.5},
    {id: 'sleepQuality', label: 'Sleep quality', type: 'scale', low: 'Very poor', high: 'Very good'},
    {id: 'stress', label: 'Stress right now', type: 'scale', low: 'Very low', high: 'Very high'},
    {id: 'emotion', label: 'How do you feel right now?', type: 'choice', options: [['calm', 'Calm and steady'], ['off', 'A bit off'], ['anxious', 'Anxious or worried'], ['upset', 'Upset, angry or frustrated'], ['euphoric', 'Excited, can’t-lose feeling']]},
    {id: 'energy', label: 'Energy', type: 'scale', low: 'Exhausted', high: 'Full of energy'},
    {id: 'focus', label: 'Concentration', type: 'scale', low: 'Can’t focus', high: 'Sharp'},
    {id: 'fuel', label: 'Eaten a proper meal and had water today?', type: 'choice', options: [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']]},
    {id: 'fatigue', label: 'Physical tiredness', type: 'scale', low: 'Fresh', high: 'Very tired'},
    {id: 'recentLoss', label: 'Last trading session', type: 'choice', options: [['none', 'No loss'], ['small', 'A normal loss within my plan'], ['big', 'A loss beyond my daily limit']]},
    {id: 'recover', label: 'Do you want to win back money you lost?', type: 'choice', options: [['no', 'No'], ['some', 'A little'], ['yes', 'Yes, I need to make it back']]},
    {id: 'planConfidence', label: 'Confidence you will follow your trading plan today', type: 'scale', low: 'Not confident', high: 'Fully confident'},
    {id: 'fomo', label: 'Fear of missing out or pressure to trade', type: 'choice', options: [['no', 'None'], ['some', 'Some'], ['strong', 'Strong']]},
    {id: 'substances', label: 'Alcohol or anything else that could affect judgement in the last 12 hours?', type: 'choice', optional: true, options: [['no', 'No'], ['yes', 'Yes']]}
  ];
  const N = v => v === '' || v == null ? null : Number(v);

  /** Self-reported answers → status, reasons (each with its next step), and what was not answered. */
  function readiness(a = {}) {
    const red = [], yellow = [], missing = [];
    const add = (list, id, why, next) => list.push({id, why, next});
    for (const q of QUESTIONS) if (!q.optional && (a[q.id] === undefined || a[q.id] === null || a[q.id] === '')) missing.push(q.id);
    const sleep = N(a.sleepHours), sq = N(a.sleepQuality), stress = N(a.stress), energy = N(a.energy), focus = N(a.focus), fatigue = N(a.fatigue), conf = N(a.planConfidence);
    if (sleep !== null && sleep < 5) add(red, 'sleepHours', `${sleep} hours of sleep`, 'Short sleep is linked to slower reactions and riskier decisions. Consider a paper-trading or review-only day.');
    else if (sleep !== null && sleep < 6.5) add(yellow, 'sleepHours', `${sleep} hours of sleep`, 'Reduce size or trade fewer setups today; avoid fast, news-driven markets.');
    if (sq !== null && sq <= 2) add(yellow, 'sleepQuality', 'Poor sleep quality', 'Take a short walk and daylight before the session; keep to your planned setups only.');
    if (a.emotion === 'upset') add(red, 'emotion', 'Feeling upset, angry or frustrated', 'Strong emotion raises the risk of revenge or impulsive trades. Step away until it passes.');
    else if (a.emotion === 'anxious') add(yellow, 'emotion', 'Feeling anxious', 'Write down your plan for every position before entering, and set your stop first.');
    else if (a.emotion === 'euphoric') add(yellow, 'emotion', 'A can’t-lose feeling', 'Overconfidence often shows up as bigger size. Keep your normal position size.');
    else if (a.emotion === 'off') add(yellow, 'emotion', 'Feeling a bit off', 'Start with a short review of yesterday’s trades before taking new risk.');
    if (stress !== null && stress >= 5 && focus !== null && focus <= 2) add(red, 'stress', 'Very high stress with poor concentration', 'This combination is a common trigger for rule-breaking. Take the day off from live trading.');
    else if (stress !== null && stress >= 4) add(yellow, 'stress', 'High stress', 'Try two minutes of slow breathing, then trade only your A+ setups.');
    if (energy !== null && energy <= 2) add(yellow, 'energy', 'Low energy', 'Eat, hydrate and move first. Consider a shorter session.');
    if (focus !== null && focus <= 2 && !red.some(r => r.id === 'stress')) add(yellow, 'focus', 'Poor concentration', 'Close extra screens and charts; follow a written checklist for every entry.');
    if (a.fuel === 'no') add(yellow, 'fuel', 'No proper meal or water yet', 'Have a balanced meal and a glass of water before the session.');
    else if (a.fuel === 'partly') add(yellow, 'fuel', 'Only partly eaten or hydrated', 'Keep water at the desk and plan a proper meal break.');
    if (fatigue !== null && fatigue >= 4) add(yellow, 'fatigue', 'Physically tired', 'Shorten the session and set a hard stop time.');
    if (a.recover === 'yes') add(red, 'recover', 'Wanting to win back lost money', 'This is the classic revenge-trading trigger. Do not trade live until the urge has passed.');
    else if (a.recover === 'some') add(yellow, 'recover', 'Some urge to recover losses', 'Keep normal size and your normal trade count. A loss is not a debt the market owes you.');
    if (a.recentLoss === 'big') add(a.recover !== 'no' || a.emotion === 'upset' ? red : yellow, 'recentLoss', 'Last session lost more than your daily limit', 'Review that session before trading again. Consider half size today.');
    else if (a.recentLoss === 'small') add(yellow, 'recentLoss', 'A loss in the last session', 'Normal losses happen. Check it followed your plan, then reset.');
    if (a.fomo === 'strong' && conf !== null && conf <= 2) add(red, 'fomo', 'Strong pressure to trade and low confidence in your plan', 'Write the exact setup you are waiting for. If it is not there, there is no trade.');
    else if (a.fomo === 'strong' || a.fomo === 'some') add(yellow, 'fomo', a.fomo === 'strong' ? 'Strong fear of missing out' : 'Some fear of missing out', 'Missed moves cost nothing. Wait for your setup.');
    if (conf !== null && conf <= 3 && !(a.fomo === 'strong' && conf <= 2)) add(yellow, 'planConfidence', 'Not fully confident you will follow your plan', 'Lower your maximum trade count for today and re-read your rules.');
    if (a.substances === 'yes') add(red, 'substances', 'Alcohol or other substances in the last 12 hours', 'Judgement and risk perception can be affected. Do not trade live today.');
    const status = missing.length ? 'incomplete' : red.length ? 'red' : yellow.length ? 'yellow' : 'green';
    return {status, red, yellow, missing,
      headline: {green: 'GREEN · No major self-reported concerns', yellow: 'YELLOW · Additional caution suggested', red: 'RED · Consider avoiding live trading and taking a break', incomplete: 'Answer every question to see a status'}[status]};
  }

  /* ---------------------------------------------------------------- journal helpers */
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  function prep(trades) {
    return (Array.isArray(trades) ? trades : []).map((t, i) => ({...t, i, pl: Number(t.pl ?? t.pnl), date: String(t.date || '').slice(0, 10),
      sl: t.sl === '' || t.sl == null ? null : Number(t.sl), entry: t.entry === '' || t.entry == null ? null : Number(t.entry), tp: t.tp === '' || t.tp == null ? null : Number(t.tp),
      notes: String(t.notes || '')})).filter(t => Number.isFinite(t.pl) && /^\d{4}-\d{2}-\d{2}$/.test(t.date));
  }
  function group(list) {
    const losses = list.filter(t => t.pl < 0).map(t => t.pl), wins = list.filter(t => t.pl > 0);
    return {n: list.length, net: list.reduce((s, t) => s + t.pl, 0), avg: mean(list.map(t => t.pl)), winRate: list.length ? wins.length / list.length : null, losses: losses.length, avgLoss: mean(losses)};
  }
  const EMOTION_WORDS = /\b(revenge|fomo|angry|anger|tilt(?:ed)?|frustrat\w*|impatient|bored|greed\w*|panic\w*|scared|fear\w*|chas(?:e|ed|ing)|overtrad\w*)\b/i;

  /**
   * observations(trades, {plan, readinessByDate}) → [{id, title, text, a, b, strength}]
   *   plan: {maxTrades, minRR, approved (comma list)}; readinessByDate: {'YYYY-MM-DD': 'green'|'yellow'|'red'}
   */
  function observations(trades, {plan = {}, readinessByDate = {}, money = v => v.toFixed(2)} = {}) {
    const list = prep(trades), out = [];
    const byDay = new Map(); for (const t of list) (byDay.get(t.date) || byDay.set(t.date, []).get(t.date)).push(t);
    const compare = (id, title, inA, inB, labelA, labelB, describe) => {
      const A = group(list.filter(inA)), B = group(list.filter(inB));
      if (A.n < MIN_GROUP || B.n < MIN_GROUP) { out.push({id, title, strength: 'insufficient', text: `Needs at least ${MIN_GROUP} trades in each group (${labelA}: ${A.n}, ${labelB}: ${B.n}).`, a: {...A, label: labelA}, b: {...B, label: labelB}}); return; }
      out.push({id, title, strength: A.n >= 15 && B.n >= 15 ? 'pattern' : 'early', text: describe(A, B), a: {...A, label: labelA}, b: {...B, label: labelB}});
    };
    const fmtWin = r => r == null ? '—' : Math.round(r * 100) + '%';
    const lossTxt = (A, B, la, lb) => A.avgLoss != null && B.avgLoss != null ? `Your average losing trade was ${money(A.avgLoss)} ${la} against ${money(B.avgLoss)} ${lb}` : `Average result ${money(A.avg)} ${la} against ${money(B.avg)} ${lb}`;
    const maxTrades = Number(plan.maxTrades) > 0 ? Number(plan.maxTrades) : null;
    if (maxTrades) {
      const over = new Set([...byDay].filter(([, ts]) => ts.length > maxTrades).map(([d]) => d));
      compare('overtrading', `Days with more than ${maxTrades} trades`, t => over.has(t.date), t => !over.has(t.date), `on days over ${maxTrades} trades`, 'on other days',
        (A, B) => `${lossTxt(A, B, `on days when you placed more than your planned ${maxTrades} trades`, 'on other days')}. Win rate ${fmtWin(A.winRate)} vs ${fmtWin(B.winRate)}.`);
    }
    // Trades taken on a day after that day already had two or more losses (journal order within a day).
    const afterLosses = new Set();
    for (const ts of byDay.values()) { let l = 0; for (const t of ts) { if (l >= 2) afterLosses.add(t.i); if (t.pl < 0) l++; else if (t.pl > 0) l = 0; } }
    compare('after-losses', 'Trades after two losses in a row', t => afterLosses.has(t.i), t => !afterLosses.has(t.i), 'after two losses in a row', 'otherwise',
      (A, B) => `Trades placed after two losses in a row on the same day averaged ${money(A.avg)} (win rate ${fmtWin(A.winRate)}) against ${money(B.avg)} (${fmtWin(B.winRate)}) otherwise. This can be a sign of chasing losses.`);
    compare('no-stop', 'Trades without a recorded stop loss', t => t.sl === null, t => t.sl !== null, 'with no stop recorded', 'with a stop',
      (A, B) => `${lossTxt(A, B, 'on trades with no stop loss recorded', 'on trades with a stop')}.`);
    const minRR = Number(plan.minRR) > 0 ? Number(plan.minRR) : null;
    if (minRR) {
      const rr = t => t.entry !== null && t.sl !== null && t.tp !== null && t.entry !== t.sl ? Math.abs(t.tp - t.entry) / Math.abs(t.entry - t.sl) : null;
      compare('low-rr', `Planned reward-to-risk below ${minRR}`, t => rr(t) !== null && rr(t) < minRR, t => rr(t) !== null && rr(t) >= minRR, `below ${minRR}R`, `${minRR}R or more`,
        (A, B) => `Trades planned below your ${minRR}R minimum averaged ${money(A.avg)} against ${money(B.avg)} for trades that met it.`);
    }
    const approved = String(plan.approved || '').toUpperCase().split(/[\s,;]+/).filter(Boolean);
    if (approved.length) {
      const ok = t => approved.some(s => String(t.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '').includes(s.replace(/[^A-Z0-9]/g, '')));
      compare('outside-plan', 'Markets outside your approved list', t => !ok(t), ok, 'outside your list', 'on approved markets',
        (A, B) => `Trades outside your approved markets averaged ${money(A.avg)} (${A.n} trades) against ${money(B.avg)} on approved markets.`);
    }
    compare('emotion-notes', 'Notes that mention emotions', t => EMOTION_WORDS.test(t.notes), t => !EMOTION_WORDS.test(t.notes), 'notes mention emotion', 'other trades',
      (A, B) => `Trades whose notes mention words like “revenge”, “FOMO” or “frustrated” averaged ${money(A.avg)} against ${money(B.avg)} for other trades.`);
    const flagged = new Set(Object.entries(readinessByDate).filter(([, s]) => s === 'red' || s === 'yellow').map(([d]) => d));
    const green = new Set(Object.entries(readinessByDate).filter(([, s]) => s === 'green').map(([d]) => d));
    if (flagged.size || green.size) compare('readiness', 'Days you checked in YELLOW or RED', t => flagged.has(t.date), t => green.has(t.date), 'YELLOW/RED days', 'GREEN days',
      (A, B) => `On days your readiness check was YELLOW or RED your trades averaged ${money(A.avg)} (win rate ${fmtWin(A.winRate)}) against ${money(B.avg)} (${fmtWin(B.winRate)}) on GREEN days.`);
    // Session and weekday: the weakest group against the rest.
    for (const [id, title, key] of [['session', 'Trading session', t => t.session || null], ['weekday', 'Day of the week', t => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(t.date + 'T12:00:00Z').getUTCDay()]]]) {
      const groups = new Map(); for (const t of list) { const k = key(t); if (k) (groups.get(k) || groups.set(k, []).get(k)).push(t); }
      const eligible = [...groups].filter(([, ts]) => ts.length >= MIN_GROUP);
      if (eligible.length < 2) continue;
      const [worst] = eligible.map(([k, ts]) => [k, group(ts)]).sort((x, y) => x[1].avg - y[1].avg);
      if (worst[1].avg >= 0) continue;
      compare(id, `${title}: ${worst[0]}`, t => key(t) === worst[0], t => key(t) && key(t) !== worst[0], worst[0], 'the rest',
        (A, B) => `Your weakest ${title.toLowerCase()} is ${worst[0]}: ${A.n} trades averaging ${money(A.avg)} against ${money(B.avg)} for the rest.`);
    }
    return out;
  }

  /* ---------------------------------------------------------------- reports */
  function periodKey(date, unit) {
    const d = new Date(date + 'T12:00:00Z'), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    if (unit === 'day') return date;
    if (unit === 'month') return `${y}-${String(m).padStart(2, '0')}`;
    if (unit === 'quarter') return `${y} Q${Math.ceil(m / 3)}`;
    if (unit === 'year') return String(y);
    const day = (d.getUTCDay() + 6) % 7; const mon = new Date(d.getTime() - day * 86400000); return 'Week of ' + mon.toISOString().slice(0, 10);
  }
  function periodReport(trades, unit = 'week', {maxTrades = null} = {}) {
    const list = prep(trades), rows = new Map();
    for (const t of list) { const k = periodKey(t.date, unit); (rows.get(k) || rows.set(k, []).get(k)).push(t); }
    return [...rows].map(([period, ts]) => {
      const g = group(ts), days = new Map(); for (const t of ts) days.set(t.date, (days.get(t.date) || 0) + 1);
      return {period, trades: g.n, net: g.net, winRate: g.winRate, largestLoss: ts.length ? Math.min(0, ...ts.map(t => t.pl)) : 0, days: days.size, overTradeDays: maxTrades ? [...days.values()].filter(n => n > maxTrades).length : null};
    }).sort((a, b) => b.period.localeCompare(a.period));
  }

  /* ---------------------------------------------------------------- protection */
  /** rules: {maxDailyLoss, maxTrades, maxLosingTrades, sessionMinutes, breakEvery, cooldownMinutes, restDays:[0-6]}
   *  state: {trades, today:'YYYY-MM-DD', weekday:0-6, sessionStartedAt, lastLossAt, now} */
  function protection(rules = {}, state = {}) {
    const now = state.now ?? Date.now(), today = state.today, list = prep(state.trades).filter(t => t.date === today);
    const net = list.reduce((s, t) => s + t.pl, 0), losing = list.filter(t => t.pl < 0).length;
    const alerts = [], checks = [];
    const check = (id, label, value, limit, breached, text) => { checks.push({id, label, value, limit, breached}); if (breached) alerts.push({id, text}); };
    const num = v => Number(v) > 0 ? Number(v) : null;
    if (Array.isArray(rules.restDays) && rules.restDays.includes(state.weekday)) alerts.push({id: 'rest', text: 'Today is one of your rest days. Your plan says no live trading.'});
    if (num(rules.maxDailyLoss)) check('maxDailyLoss', 'Loss today', -Math.min(0, net), num(rules.maxDailyLoss), -net >= num(rules.maxDailyLoss), `Today's loss has reached your ${num(rules.maxDailyLoss)} limit. Stop for the day.`);
    if (num(rules.maxTrades)) check('maxTrades', 'Trades today', list.length, num(rules.maxTrades), list.length >= num(rules.maxTrades), `You have reached your ${num(rules.maxTrades)}-trade limit for today.`);
    if (num(rules.maxLosingTrades)) check('maxLosingTrades', 'Losing trades today', losing, num(rules.maxLosingTrades), losing >= num(rules.maxLosingTrades), `${losing} losing trades today: your stop-after-losses rule says take a break.`);
    const started = Number(state.sessionStartedAt) || null, mins = started ? Math.floor((now - started) / 60000) : null;
    if (num(rules.sessionMinutes) && started) check('sessionMinutes', 'Session time (min)', mins, num(rules.sessionMinutes), mins >= num(rules.sessionMinutes), `Your ${num(rules.sessionMinutes)}-minute session limit is reached.`);
    let nextBreakIn = null;
    if (num(rules.breakEvery) && started) { const e = num(rules.breakEvery); nextBreakIn = e - (mins % e); if (mins > 0 && mins % e === 0) alerts.push({id: 'break', text: 'Time for a short break: stand up, look away from the screen, drink water.'}); }
    const lastLoss = Number(state.lastLossAt) || null; let cooldownLeft = null;
    if (num(rules.cooldownMinutes) && lastLoss) { cooldownLeft = Math.max(0, Math.ceil((lastLoss + num(rules.cooldownMinutes) * 60000 - now) / 60000)); if (cooldownLeft > 0) alerts.push({id: 'cooldown', text: `Cooldown after a loss: ${cooldownLeft} min left before your next trade.`}); }
    return {net, trades: list.length, losing, sessionMinutes: mins, nextBreakIn, cooldownLeft, checks, alerts};
  }

  /* ---------------------------------------------------------------- crisis words (coach) */
  const CRISIS = /\b(suicid\w*|kill (?:my ?self|myself)|end (?:my|it all)|want to die|self[- ]?harm|hurt myself|no reason to live)\b/i;
  const crisis = text => CRISIS.test(String(text || ''));

  return {QUESTIONS, readiness, observations, periodReport, periodKey, protection, crisis, MIN_GROUP, _internal: {prep, group}};
});
