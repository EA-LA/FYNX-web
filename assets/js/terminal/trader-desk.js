/* FYNX Terminal plugin: TRADER. A trading-process layer added on top of the existing Terminal (nothing is removed).
 * Phase 1: Trading Overview, Daily Trading Plan, Trade Validator, Risk Management, Probability Engine, Discipline and
 * Performance Analytics. Every number comes from the signed-in trader's own journal (users/{uid}/trades, read-only via
 * terminal/journal.js) or from inputs they type; the maths is in trader-math.js (unit-tested). Nothing is invented: a
 * sample that is too small shows "Insufficient data". Settings are stored under fx-term-tr-* keys, which the existing
 * saved-settings sync carries to the trader's other devices. The validator is advisory: FYNX does not place trades. */
(window.FynxTerminalPlugins = window.FynxTerminalPlugins || []).push((T, PG) => {
  'use strict';
  const M = window.FynxTraderMath; if (!M || !PG) return;
  const {el, btn, store} = T;
  const read = (k, fallback) => { try { const v = JSON.parse(store.get('tr-' + k) || 'null'); return v ?? fallback; } catch { return fallback; } };
  const write = (k, v) => store.set('tr-' + k, JSON.stringify(v));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const money = (v, d = 2) => v === null || v === undefined || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d});
  const signed = v => v === null || !Number.isFinite(v) ? '—' : (v > 0 ? '+' : '') + money(v);
  const pct = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? '—' : (v * 100).toFixed(d) + '%';
  const tone = v => !Number.isFinite(v) || v === 0 ? '' : v > 0 ? 'up' : 'dn';
  const INSUFFICIENT = 'Insufficient data';

  /* ---- shared state ------------------------------------------------------------------------------------------- */
  const DEFAULT_PLAN = {maxRiskPct: 1, maxDailyLossPct: 3, maxTrades: 3, minRR: 1.5, approved: '', avoid: '', watchlist: '', objectives: '', checklist: ['Checked today’s high-impact events', 'Setup matches my written plan', 'Stop-loss set before entry', 'Not trading to win back a loss'], rrMandatory: false, eventsMandatory: false};
  const plan = () => ({...DEFAULT_PLAN, ...read('plan', {})});
  const journal = () => window.FynxTerminalJournal || {status: 'loading'};
  const trades = () => journal().status === 'ready' ? journal().trades || [] : [];
  const balance = () => { const b = Number(read('balance', null)); return b > 0 ? b : null; };
  const focusSymbol = () => T.S.sym?.symbol ? (T.shortOf(T.S.sym.symbol) || T.S.sym.symbol) : '';
  // A calendar whose window has already ended is treated as unavailable, never as "no events".
  const calendarStale = () => { const to = Date.parse(T.S.calendar?.to || ''); return Number.isFinite(to) && to < Date.now(); };
  const events = () => Array.isArray(T.S.calendar?.events) && !calendarStale() ? T.S.calendar.events : null;
  const dayLog = () => read('day-' + today(), {noTrade: false, review: ''});

  /* ---- small UI kit (terminal look) -------------------------------------------------------------------------- */
  const card = (title, ...kids) => { const c = el('section', 'tr-card'); if (title) c.append(el('h3', 'tr-card-h', title)); kids.filter(Boolean).forEach(k => c.append(k)); return c; };
  function kpi(label, value, sub, cls) { const k = el('div', 'tr-kpi' + (cls ? ' ' + cls : '')); k.append(el('span', 'tr-kpi-l', label), el('b', 'tr-kpi-v', value)); if (sub) k.append(el('small', 'tr-kpi-s', sub)); return k; }
  const kpis = list => { const g = el('div', 'tr-kpis'); list.forEach(x => g.append(kpi(...x))); return g; };
  const note = (text, cls = '') => el('p', 'tr-note ' + cls, text);
  function source(text) { const p = el('p', 'tr-source'); p.append(el('b', '', 'DATA'), document.createTextNode(' ' + text)); return p; }
  function field(label, input, hint) { const l = el('label', 'tr-field'); l.append(el('span', '', label), input); if (hint) l.append(el('small', '', hint)); return l; }
  function input(value, {type = 'text', step, min, max, placeholder, onInput} = {}) { const i = el('input', 'tr-in'); i.type = type; if (step) i.step = step; if (min !== undefined) i.min = min; if (max !== undefined) i.max = max; if (placeholder) i.placeholder = placeholder; i.value = value ?? ''; if (type === 'number') i.inputMode = 'decimal'; if (onInput) i.addEventListener('input', () => onInput(i.value)); return i; }
  function select(value, options, onChange) { const s = el('select', 'tr-in'); for (const [v, l] of options) { const o = el('option', '', l); o.value = v; o.selected = v === value; s.append(o); } s.addEventListener('change', () => onChange(s.value)); return s; }
  function journalGate(host) {
    const j = journal();
    if (j.status === 'signed-out') { host.append(card('SIGN IN', note('Sign in to use your own journal records. Nothing here uses sample or simulated data.'), linkBtn('Sign in', '/auth/login?returnTo=%2Fterminal'))); return true; }
    if (j.status === 'loading') { host.append(note('Reading your journal…')); return true; }
    if (j.status === 'error') { host.append(note('Your journal could not be read. Check your connection; nothing is shown rather than guessing.', 'dn')); return true; }
    return false;
  }
  function linkBtn(text, href) { const a = el('a', 'tr-btn', text); a.href = href; return a; }

  /* ---- navigation bar at the top of the Terminal ------------------------------------------------------------- */
  const EXTRA = new Set();   // pages added by other Terminal products: in the bar, not in the TRADER section tabs
  const SECTIONS = [
    ['trader', 'Overview', 'Trading Overview'], ['tplan', 'Daily Plan', 'Daily Trading Plan'], ['tvalid', 'Validator', 'Trade Validator'],
    ['trisk', 'Risk', 'Risk Management'], ['tprob', 'Probability', 'Probability Engine'], ['tstats', 'Analytics', 'Performance Analytics'],
    ['tdisc', 'Discipline', 'Trading Discipline'], ['scan', 'Scanner', 'Market Scanner (existing)'], ['btest', 'Backtest', 'Backtesting (existing)']
  ];
  function mountNav() {
    if (document.getElementById('tr-nav')) return;
    const bar = document.querySelector('.fx-deskbar'); if (!bar) return;
    const nav = el('nav', 'tr-nav'); nav.id = 'tr-nav'; nav.setAttribute('aria-label', 'Trader system');
    const collapsed = read('nav-collapsed', false);
    const toggle = btn('', 'tr-nav-toggle', () => { const c = !nav.classList.contains('is-collapsed'); nav.classList.toggle('is-collapsed', c); toggle.setAttribute('aria-expanded', String(!c)); write('nav-collapsed', c); }, 'Show or hide the trader system bar');
    toggle.append(el('b', '', 'TRADER'), el('span', 'tr-nav-caret', '▾')); toggle.setAttribute('aria-expanded', String(!collapsed));
    const list = el('div', 'tr-nav-list');
    for (const [name, label, title] of SECTIONS) { const b = btn(label, 'tr-nav-btn', () => T.openPage(name), title); b.dataset.page = name; list.append(b); }
    const status = el('span', 'tr-nav-status'); status.id = 'tr-nav-status';
    nav.append(toggle, list, status); nav.classList.toggle('is-collapsed', collapsed);
    bar.after(nav); paintStatus();
  }
  // A one-line, real status: today's journal P/L against the plan's daily loss limit.
  function paintStatus() {
    const host = document.getElementById('tr-nav-status'); if (!host) return;
    host.replaceChildren();
    if (journal().status !== 'ready') { host.textContent = journal().status === 'signed-out' ? 'Sign in to track today' : ''; return; }
    const p = plan(), d = M.periodPL(trades(), today()).day, b = balance();
    host.append(el('span', '', `Today ${d.n}/${p.maxTrades || '∞'} trades · `), el('b', tone(d.net), signed(d.net)));
    if (b && p.maxDailyLossPct) { const limit = b * p.maxDailyLossPct / 100; if (d.net <= -limit) host.append(el('em', 'dn', ' · daily loss limit reached')); }
    if (dayLog().noTrade) host.append(el('em', 'mu', ' · no-trade day'));
  }
  window.addEventListener('fx-journal', () => { paintStatus(); PG.rerender?.(); });
  window.addEventListener('fynx:focus', () => { if (/^(trader|tplan|tvalid|trisk|tprob|tstats|tdisc)$/.test(location.hash.replace('#', '').split(/[/?]/)[0] || '')) PG.rerender?.(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountNav, {once: true}); else mountNav();
  setTimeout(mountNav, 0);

  /* ---- TRADING OVERVIEW -------------------------------------------------------------------------------------- */
  function overview(host) {
    PG.setHead('TRADER', 'Trading Overview', 'Your performance from your own journal records: no sample data, no simulated results');
    if (journalGate(host)) return;
    const s = M.stats(trades(), {startBalance: balance()}), per = M.periodPL(trades(), today()), b = balance();
    const balRow = el('div', 'tr-row');
    const bal = input(b ?? '', {type: 'number', min: 0, step: 'any', placeholder: 'e.g. 10000'});
    balRow.append(field('Starting account balance (optional, for % drawdown)', bal), btn('Save balance', 'tr-btn', () => { const v = Number(bal.value); write('balance', v > 0 ? v : null); PG.rerender(); }));
    host.append(card('PROFIT AND LOSS', kpis([
      ['TODAY', signed(per.day.net), `${per.day.n} trade${per.day.n === 1 ? '' : 's'}`, tone(per.day.net)],
      ['THIS WEEK', signed(per.week.net), `${per.week.n} trades`, tone(per.week.net)],
      ['THIS MONTH', signed(per.month.net), `${per.month.n} trades`, tone(per.month.net)],
      ['ALL RECORDED', signed(s.net), `${s.n} trades`, tone(s.net)],
      ['EQUITY', b ? money(b + s.net) : '—', b ? 'starting balance + realized P/L' : 'add a starting balance below']
    ]), balRow));
    const ok = s.sufficient;
    host.append(card('EDGE', kpis([
      ['WIN RATE', ok ? pct(s.winRate) : INSUFFICIENT, ok && s.winRateCI ? `95% range ${pct(s.winRateCI[0], 0)}–${pct(s.winRateCI[1], 0)}` : `${s.n} of ${M.MIN_SAMPLE} trades needed`],
      ['PROFIT FACTOR', ok ? (s.profitFactor === Infinity ? 'No losses' : s.profitFactor?.toFixed(2) ?? '—') : INSUFFICIENT, 'gross wins ÷ gross losses'],
      ['EXPECTANCY / TRADE', ok ? signed(s.expectancy) : INSUFFICIENT, '(win% × avg win) − (loss% × avg loss)', ok ? tone(s.expectancy) : ''],
      ['AVG WIN', money(s.avgWin), `${s.wins} wins`, 'up'], ['AVG LOSS', s.avgLoss === null ? '—' : '−' + money(s.avgLoss), `${s.losses} losses`, 'dn'],
      ['AVG PLANNED R:R', s.avgPlannedRR === null ? '—' : s.avgPlannedRR.toFixed(2), `from ${s.rrSample} trades with entry, stop and target`],
      ['MAX DRAWDOWN', s.n ? money(s.drawdown.max) : '—', s.drawdown.maxPct !== null ? pct(s.drawdown.maxPct) + ' of peak equity' : 'peak-to-trough, realized'],
      ['CURRENT DRAWDOWN', s.n ? money(s.drawdown.current) : '—', s.drawdown.currentPct !== null ? pct(s.drawdown.currentPct) + ' below peak' : '', s.drawdown.current > 0 ? 'dn' : '']
    ]), note(`Sample reliability: ${s.reliability.toUpperCase()} (${s.n} trades). Statistics describe your past results; they are not a forecast.`)));
    const markets = M.groupBy(trades(), 'symbol');
    const best = markets.find(m => m.n >= 3), worst = [...markets].reverse().find(m => m.n >= 3);
    const disc = M.discipline(trades(), plan());
    host.append(card('PROCESS', kpis([
      ['BEST MARKET', best ? best.key : INSUFFICIENT, best ? `${signed(best.net)} over ${best.n} trades` : 'needs 3+ trades in a market', best ? tone(best.net) : ''],
      ['WEAKEST MARKET', worst && worst !== best ? worst.key : INSUFFICIENT, worst && worst !== best ? `${signed(worst.net)} over ${worst.n} trades` : '', worst && worst !== best ? tone(worst.net) : ''],
      ['DISCIPLINE SCORE', disc.score === null ? INSUFFICIENT : disc.score + ' / 100', 'transparent rules: see Discipline'],
      ['LONGEST LOSING RUN', String(s.streaks.maxLosses), `current run: ${s.streaks.currentLosses}`],
      ['COSTS RECORDED', s.costs.sample ? money(s.costs.fees + Math.max(0, -s.costs.swap)) : '—', s.costs.sample ? `fees and charged swap on ${s.costs.sample} trades` : 'add fees in Journal to measure costs'],
      ['BEST / WORST STRATEGY', INSUFFICIENT, 'your journal does not tag strategies yet']
    ])));
    host.append(source('Manually entered journal records (users/…/trades), realized P/L as you recorded it. Live broker data, imported statements and simulated trades are not mixed in. Fees and swap are shown separately and are not subtracted again.'));
  }

  /* ---- DAILY TRADING PLAN ------------------------------------------------------------------------------------ */
  function dailyPlan(host) {
    PG.setHead('PLAN', 'Daily Trading Plan', 'Prepare before the market: limits, approved setups, markets to avoid and your checklist. Not trading is a valid decision.');
    const p = plan(), log = dayLog(), draft = {...p, checklist: [...p.checklist]};
    const ev = events();
    const upcoming = ev ? ev.filter(e => e.impact === 'high' && Date.parse(e.time) >= Date.now() - 3600000 && Date.parse(e.time) <= Date.now() + 36 * 3600000).sort((a, b) => Date.parse(a.time) - Date.parse(b.time)).slice(0, 8) : null;
    const evList = el('ul', 'tr-list');
    if (!upcoming) evList.append(el('li', 'mu', calendarStale() ? `The economic calendar on file ends ${new Date(T.S.calendar.to).toLocaleDateString()}; this week’s releases appear when it refreshes. Check the Calendar (F10) before trading.` : 'The economic calendar is not loaded yet.'));
    else if (!upcoming.length) evList.append(el('li', 'mu', 'No high-impact releases in the next 36 hours.'));
    else upcoming.forEach(e => { const li = el('li'); li.append(el('b', '', new Date(e.time).toLocaleString(undefined, {weekday: 'short', hour: '2-digit', minute: '2-digit'})), el('span', 'tr-tag', e.currency), document.createTextNode(' ' + e.name)); evList.append(li); });
    host.append(card('TODAY’S HIGH-IMPACT EVENTS', evList, source(T.S.calendar?.source ? `${T.S.calendar.source}, updated ${new Date(T.S.calendar.updatedAt).toLocaleString()}` : 'Economic calendar feed')));

    const grid = el('div', 'tr-form');
    const num = (k, label, hint, step = 'any') => field(label, input(draft[k], {type: 'number', step, min: 0, onInput: v => { draft[k] = v === '' ? null : Number(v); }}), hint);
    const txt = (k, label, hint, ph) => field(label, input(draft[k], {placeholder: ph, onInput: v => { draft[k] = v; }}), hint);
    grid.append(num('maxRiskPct', 'Max risk per trade (%)', 'Trade Validator blocks trades above this'), num('maxDailyLossPct', 'Max daily loss (%)', 'Stop for the day at this loss'), num('maxTrades', 'Max trades today', '', '1'), num('minRR', 'Minimum reward-to-risk', ''),
      txt('approved', 'Approved strategies', '', 'e.g. London breakout, trend pullback'), txt('avoid', 'Markets to avoid today', 'Validator fails these', 'e.g. GBPUSD, TSLA'), txt('watchlist', 'Watchlist', '', 'e.g. EURUSD, XAUUSD, NVDA'), txt('objectives', 'Today’s objective', '', 'e.g. only A+ setups, journal every trade'));
    const flags = el('div', 'tr-row');
    for (const [k, label] of [['rrMandatory', 'Minimum R:R is mandatory'], ['eventsMandatory', 'Block trades 30 min around high-impact events']]) { const c = el('input'); c.type = 'checkbox'; c.checked = !!draft[k]; c.addEventListener('change', () => { draft[k] = c.checked; }); const l = el('label', 'tr-check'); l.append(c, document.createTextNode(' ' + label)); flags.append(l); }
    const cl = el('textarea', 'tr-in tr-area'); cl.value = draft.checklist.join('\n'); cl.setAttribute('aria-label', 'Pre-trade checklist, one item per line'); cl.addEventListener('input', () => { draft.checklist = cl.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12); });
    const status = el('p', 'tr-note'); status.setAttribute('role', 'status');
    const actions = el('div', 'tr-row');
    actions.append(btn('Save plan', 'tr-btn pri', () => { write('plan', draft); status.textContent = 'Plan saved. It syncs to your other devices with your Terminal settings.'; paintStatus(); }),
      btn('Save as template', 'tr-btn', () => { const name = prompt('Template name'); if (!name) return; const t = read('templates', {}); t[name.slice(0, 40)] = draft; write('templates', t); status.textContent = `Template “${name.slice(0, 40)}” saved.`; PG.rerender(); }));
    const templates = Object.keys(read('templates', {}));
    if (templates.length) actions.append(select('', [['', 'Load template…'], ...templates.map(t => [t, t])], v => { if (!v) return; write('plan', read('templates', {})[v]); PG.rerender(); }));
    host.append(card('LIMITS AND RULES', grid, flags, field('Pre-trade checklist (one per line; each becomes a mandatory check in the Validator)', cl), actions, status));

    const d = M.periodPL(trades(), today()).day, j = journal(), b = balance();
    const noTrade = el('input'); noTrade.type = 'checkbox'; noTrade.checked = !!log.noTrade; noTrade.addEventListener('change', () => { write('day-' + today(), {...dayLog(), noTrade: noTrade.checked}); paintStatus(); });
    const ntl = el('label', 'tr-check'); ntl.append(noTrade, document.createTextNode(' Today is a no-trade day (a valid decision; it never lowers your scores)'));
    const review = el('ul', 'tr-list');
    if (j.status !== 'ready') review.append(el('li', 'mu', j.status === 'signed-out' ? 'Sign in to review today from your journal.' : 'Reading your journal…'));
    else {
      review.append(el('li', '', `${d.n} trade${d.n === 1 ? '' : 's'} recorded today, net ${signed(d.net)}.`));
      if (p.maxTrades && d.n > p.maxTrades) review.append(el('li', 'dn', `Over your limit: ${d.n} trades against a plan of ${p.maxTrades}.`));
      if (b && p.maxDailyLossPct && d.net <= -(b * p.maxDailyLossPct / 100)) review.append(el('li', 'dn', `Daily loss limit reached (${p.maxDailyLossPct}% of ${money(b)}).`));
      const todays = M.normalise(trades()).filter(t => t.date === today()), avoid = String(p.avoid).toUpperCase().split(/[\s,;]+/).filter(Boolean);
      const hit = todays.filter(t => avoid.some(a => t.symbol.replace(/[^A-Z0-9]/g, '').includes(a.replace(/[^A-Z0-9]/g, ''))));
      if (hit.length) review.append(el('li', 'dn', `Traded a market on your avoid list: ${[...new Set(hit.map(t => t.symbol))].join(', ')}.`));
      const lowRR = todays.filter(t => t.plannedRR !== null && t.plannedRR < (p.minRR || 0));
      if (lowRR.length) review.append(el('li', 'am', `${lowRR.length} trade${lowRR.length === 1 ? '' : 's'} planned under your ${p.minRR} R:R minimum.`));
      if (d.n && !hit.length && !lowRR.length && !(p.maxTrades && d.n > p.maxTrades)) review.append(el('li', 'up', 'Every recorded trade today stayed inside your plan.'));
    }
    const notes = el('textarea', 'tr-in tr-area'); notes.value = log.review || ''; notes.placeholder = 'What went well, what to change tomorrow'; notes.setAttribute('aria-label', 'Post-trade review notes');
    notes.addEventListener('change', () => write('day-' + today(), {...dayLog(), review: notes.value.slice(0, 4000)}));
    host.append(card('TODAY’S REVIEW (GENERATED FROM YOUR JOURNAL)', ntl, review, field('Your post-trade review', notes)));
  }

  /* ---- TRADE VALIDATOR --------------------------------------------------------------------------------------- */
  const V = read('validator', {direction: 'long', entry: '', stop: '', target: '', riskPct: '', symbol: ''});
  function validator(host) {
    PG.setHead('VALID', 'Trade Validator', 'Check a trade against your own plan before you place it. Advisory only: FYNX does not place or block broker orders.');
    const p = plan(), sym = V.symbol || focusSymbol();
    const form = el('div', 'tr-form');
    const symIn = input(sym, {placeholder: 'e.g. EURUSD', onInput: v => { V.symbol = v.toUpperCase(); }});
    const save = () => write('validator', V);
    form.append(field('Instrument', symIn, focusSymbol() ? `Focused in the Terminal: ${focusSymbol()}` : 'Tip: focus a market with Find any market'),
      field('Direction', select(V.direction, [['long', 'Buy (long)'], ['short', 'Sell (short)']], v => { V.direction = v; save(); PG.rerender(); })),
      field('Entry price', input(V.entry, {type: 'number', step: 'any', onInput: v => { V.entry = v; }})), field('Stop-loss price', input(V.stop, {type: 'number', step: 'any', onInput: v => { V.stop = v; }})),
      field('Take-profit price', input(V.target, {type: 'number', step: 'any', onInput: v => { V.target = v; }})), field('Account size', input(balance() ?? '', {type: 'number', step: 'any', onInput: v => { write('balance', Number(v) > 0 ? Number(v) : null); }})),
      field('Risk on this trade (%)', input(V.riskPct, {type: 'number', step: 'any', onInput: v => { V.riskPct = v; }}), `Your plan allows ${p.maxRiskPct}%`));
    const checks = {}; const checkBox = el('div', 'tr-checks');
    for (const item of p.checklist) { const c = el('input'); c.type = 'checkbox'; checks[item] = false; c.addEventListener('change', () => { checks[item] = c.checked; }); const l = el('label', 'tr-check'); l.append(c, document.createTextNode(' ' + item)); checkBox.append(l); }
    const out = el('div');
    const run = () => {
      save(); out.replaceChildren();
      const symbol = (V.symbol || symIn.value || '').toUpperCase(), all = M.normalise(trades()), todays = all.filter(t => t.date === today());
      const histTrades = all.filter(t => symbol && t.symbol.replace(/[^A-Z0-9]/g, '') === symbol.replace(/[^A-Z0-9]/g, ''));
      const history = histTrades.length ? M.groupBy(histTrades, () => 'x')[0] : {n: 0};
      const r = M.validate({direction: V.direction, entry: V.entry, stop: V.stop, target: V.target, balance: balance(), riskPct: V.riskPct, plan: p, todayTrades: todays, todayPL: todays.reduce((a, t) => a + t.pl, 0), events: events(), symbol, checklist: checks, history});
      const cls = {'Rules Satisfied': 'up', 'Caution': 'am', 'Rules Not Satisfied': 'dn', 'Insufficient Data': 'mu'}[r.verdict];
      const head = el('div', 'tr-verdict ' + cls); head.append(el('b', '', r.verdict.toUpperCase()), el('span', '', `${r.passed} of ${r.total} checks passed${r.rr ? ` · planned R:R ${r.rr.toFixed(2)}` : ''}. A required check that fails decides the result, whatever the score.`));
      const list = el('ul', 'tr-rules');
      for (const x of r.rules) { const li = el('li', 'tr-rule ' + x.status); li.append(el('b', '', {pass: '✓', caution: '!', fail: '✕', nodata: '?'}[x.status]), el('strong', '', x.label + (x.mandatory ? ' · required' : '')), el('span', '', x.detail)); list.append(li); }
      const size = balance() && Number(V.riskPct) > 0 ? M.positionSize({kind: classOf(symbol), balance: balance(), riskPct: V.riskPct, entry: V.entry, stop: V.stop, ...futSpec(symbol)}) : null;
      out.append(head, list);
      if (size) out.append(note(`Position size at ${V.riskPct}% risk: ${size.units} ${size.unitLabel} (risk ${money(size.actualRisk)}). ${classOf(symbol) === 'forex' ? 'Assumes a USD-quoted pair and USD account; confirm pip value for crosses in Risk.' : ''}`));
      out.append(note('Passing validation does not mean the trade will be profitable. It means the trade follows the rules you set.', 'mu'));
    };
    const row = el('div', 'tr-row'); row.append(btn('Validate trade', 'tr-btn pri', run), linkBtn('Edit plan rules', '#tplan'));
    row.lastChild.addEventListener('click', e => { e.preventDefault(); T.openPage('tplan'); });
    host.append(card('TRADE', form, p.checklist.length ? field('Checklist (required)', checkBox) : null, row), out);
    if (V.entry && V.stop) run();
  }
  function classOf(sym) {
    const s = String(sym || '').toUpperCase().replace(/[^A-Z0-9=]/g, '');
    if (T.FUTSPEC && Object.keys(T.FUTSPEC).some(k => k.replace('=F', '') === s.replace('=F', ''))) return 'futures';
    if (/^(BTC|ETH|SOL|XRP|BNB|DOGE|ADA|AVAX|LINK|DOT)/.test(s)) return 'crypto';
    if (/^(XAU|XAG)/.test(s) || /^[A-Z]{6}(=X)?$/.test(s) && /(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD)/.test(s.slice(3, 6))) return 'forex';
    return 'stock';
  }
  function futSpec(sym) { const s = String(sym || '').toUpperCase().replace('=F', ''); const k = T.FUTSPEC && Object.keys(T.FUTSPEC).find(x => x.replace('=F', '') === s); return k ? {contractSize: T.FUTSPEC[k][1], tickSize: T.FUTSPEC[k][2], tickValue: T.FUTSPEC[k][1] * T.FUTSPEC[k][2]} : {}; }

  /* ---- RISK MANAGEMENT --------------------------------------------------------------------------------------- */
  const R = read('risk', {kind: 'forex', entry: '', stop: '', target: '', riskPct: 1, quoteToAccount: 1, tickValue: '', tickSize: '', symbol: ''});
  function risk(host) {
    PG.setHead('RISK', 'Risk Management', 'Position size, risk-to-reward, break-even and your daily, weekly and monthly loss limits');
    const fs = futSpec(R.symbol || focusSymbol());
    if (!R.symbol && focusSymbol()) { R.symbol = focusSymbol(); R.kind = classOf(R.symbol); }
    const form = el('div', 'tr-form'), out = el('div');
    const upd = (k, v) => { R[k] = v; write('risk', R); draw(); };
    form.append(field('Instrument type', select(R.kind, [['forex', 'Forex / metals (lots)'], ['stock', 'Stocks / ETFs (shares)'], ['crypto', 'Crypto (coins)'], ['futures', 'Futures (contracts)']], v => { R.kind = v; write('risk', R); PG.rerender(); })),
      field('Account balance', input(balance() ?? '', {type: 'number', step: 'any', onInput: v => { write('balance', Number(v) > 0 ? Number(v) : null); draw(); }})),
      field('Risk per trade (%)', input(R.riskPct, {type: 'number', step: 'any', onInput: v => upd('riskPct', v)})),
      field('Entry', input(R.entry, {type: 'number', step: 'any', onInput: v => upd('entry', v)})), field('Stop-loss', input(R.stop, {type: 'number', step: 'any', onInput: v => upd('stop', v)})),
      field('Target (optional)', input(R.target, {type: 'number', step: 'any', onInput: v => upd('target', v)})));
    if (R.kind === 'futures') form.append(field('Tick size', input(R.tickSize || fs.tickSize || '', {type: 'number', step: 'any', onInput: v => upd('tickSize', v)}), fs.tickSize ? 'From FYNX contract specs' : ''), field('Value per tick', input(R.tickValue || fs.tickValue || '', {type: 'number', step: 'any', onInput: v => upd('tickValue', v)})));
    else form.append(field('Quote → account currency rate', input(R.quoteToAccount, {type: 'number', step: 'any', onInput: v => upd('quoteToAccount', v)}), R.kind === 'forex' ? '1 for USD-quoted pairs on a USD account; for USD/JPY use 1 ÷ USDJPY' : '1 when the price is in your account currency'));
    function draw() {
      out.replaceChildren();
      const size = M.positionSize({kind: R.kind, balance: balance(), riskPct: R.riskPct, entry: R.entry, stop: R.stop, quoteToAccount: Number(R.quoteToAccount) || 1, tickValue: Number(R.tickValue || fs.tickValue), tickSize: Number(R.tickSize || fs.tickSize)});
      if (!size) { out.append(note('Enter a balance, risk %, entry and a stop that differs from the entry.', 'mu')); return; }
      const e = Number(R.entry), s = Number(R.stop), t = Number(R.target), rr = t > 0 ? Math.abs(t - e) / Math.abs(e - s) : null;
      out.append(kpis([
        ['POSITION SIZE', `${size.units} ${size.unitLabel}`, size.units === 0 ? 'risk budget is smaller than one unit' : 'rounded down so risk never exceeds your limit', size.units === 0 ? 'dn' : ''],
        ['MONEY AT RISK', money(size.actualRisk), `budget ${money(size.riskMoney)}`], ['RISK PER UNIT', money(size.perUnitRisk), size.pips ? `${size.pips.toFixed(1)} pips` : size.ticks ? `${size.ticks.toFixed(0)} ticks` : `${size.distance} price distance`],
        ['NOTIONAL', size.notional ? money(size.notional) : '—', balance() && size.notional ? `${(size.notional / balance()).toFixed(2)}× leverage` : ''],
        ['REWARD : RISK', rr ? rr.toFixed(2) : '—', rr ? `potential ${money(size.actualRisk * rr)}` : 'add a target'], ['BREAK-EVEN WIN RATE', rr ? pct(1 / (1 + rr)) : '—', 'before costs']
      ]));
      if (Number(R.riskPct) > plan().maxRiskPct) out.append(note(`Warning: ${R.riskPct}% is above your plan’s ${plan().maxRiskPct}% per-trade limit.`, 'am'));
    }
    draw();
    host.append(card('POSITION SIZE', form, out));
    // Loss limits against the journal.
    if (journal().status === 'ready') {
      const per = M.periodPL(trades(), today()), b = balance(), p = plan(), limits = read('limits', {weekly: 6, monthly: 10});
      const row = (label, net, limitPct) => { const lim = b && limitPct ? b * limitPct / 100 : null, used = lim ? Math.max(0, -net) / lim : null; return ['' + label, signed(net), lim ? `limit ${money(lim)} · ${pct(used, 0)} used` : 'set a balance to track', used !== null && used >= 1 ? 'dn' : used !== null && used >= 0.7 ? 'am' : tone(net)]; };
      const w = input(limits.weekly, {type: 'number', step: 'any', onInput: v => write('limits', {...read('limits', {}), weekly: Number(v)})}), mo = input(limits.monthly, {type: 'number', step: 'any', onInput: v => write('limits', {...read('limits', {}), monthly: Number(v)})});
      const lr = el('div', 'tr-form'); lr.append(field('Weekly loss limit (%)', w), field('Monthly loss limit (%)', mo));
      host.append(card('LOSS LIMITS (FROM YOUR JOURNAL)', kpis([row('TODAY', per.day.net, p.maxDailyLossPct), row('THIS WEEK', per.week.net, limits.weekly), row('THIS MONTH', per.month.net, limits.monthly)]), lr));
    }
    host.append(note('Value at Risk, correlation matrix, margin, Greeks and bond duration remain available in the existing Calculators (F9) and Options pages; they are linked, not duplicated.', 'mu'));
  }

  /* ---- PROBABILITY ENGINE ------------------------------------------------------------------------------------ */
  function probability(host) {
    PG.setHead('PROB', 'Probability Engine', 'What your own results imply, with sample sizes and confidence ranges. Statistical estimates, not predictions.');
    if (journalGate(host)) return;
    const s = M.stats(trades());
    if (!s.sufficient) { host.append(card('INSUFFICIENT DATA', note(`The engine needs at least ${M.MIN_SAMPLE} recorded trades with realized P/L. You have ${s.n}. Keep journaling: no probability is shown until it can be computed from your own record.`))); return; }
    const q = s.lossRate, rpt = Number(read('prob-risk', 1)) / 100, horizon = Number(read('prob-horizon', 50));
    const streakRows = el('table', 'tr-table'); const th = el('tr'); ['Losses in a row', `Chance within next ${horizon} trades`].forEach(x => th.append(el('th', '', x))); streakRows.append(th);
    for (const k of [3, 4, 5, 6, 8, 10]) { const tr = el('tr'); tr.append(el('td', '', String(k)), el('td', '', pct(M.probLosingStreak(q, k, horizon)))); streakRows.append(tr); }
    const ror = M.riskOfRuin({p: s.winRate, payoff: s.payoff, riskPct: rpt, ruinAt: 0.5, horizon: 200}), ror80 = M.riskOfRuin({p: s.winRate, payoff: s.payoff, riskPct: rpt, ruinAt: 0.8, horizon: 200});
    const ctl = el('div', 'tr-form');
    ctl.append(field('Risk per trade for the estimates (%)', input(rpt * 100, {type: 'number', step: 'any', onInput: v => { if (Number(v) > 0) { write('prob-risk', Number(v)); } }}), 'Press Recalculate'), field('Horizon (trades)', input(horizon, {type: 'number', step: '1', onInput: v => { if (Number(v) >= 1) write('prob-horizon', Math.min(500, Math.round(Number(v)))); }})));
    const edge = s.expectancy > 0 ? 'positive' : s.expectancy < 0 ? 'negative' : 'flat';
    host.append(card('YOUR HISTORICAL EDGE', kpis([
      ['WIN PROBABILITY', pct(s.winRate), `95% range ${pct(s.winRateCI[0], 0)}–${pct(s.winRateCI[1], 0)}`], ['LOSS PROBABILITY', pct(s.lossRate), `${s.losses} losses of ${s.wins + s.losses}`],
      ['EXPECTED VALUE / TRADE', signed(s.expectancy), `${edge} historical expectancy`, tone(s.expectancy)], ['PAYOFF (AVG WIN ÷ AVG LOSS)', s.payoff ? s.payoff.toFixed(2) : '—', ''],
      ['BREAK-EVEN WIN RATE', pct(s.breakEvenWinRate), s.winRate > s.breakEvenWinRate ? 'you are above it' : 'you are below it', s.winRate > s.breakEvenWinRate ? 'up' : 'dn'],
      ['SAMPLE', `${s.n} trades`, `reliability: ${s.reliability}`]
    ]), s.winRateCI[0] < s.breakEvenWinRate && s.winRateCI[1] > s.breakEvenWinRate ? note('Your break-even win rate sits inside the 95% range of your win rate: the sample cannot yet tell a real edge from luck.', 'am') : null));
    host.append(card('LOSING STREAKS TO EXPECT', streakRows, note(`Assumes trades are independent with your ${pct(q)} loss rate. Use it to size so a normal streak cannot hurt your account.`, 'mu')));
    host.append(card('RISK OF RUIN (STATED ASSUMPTIONS)', ctl, kpis([['50% DRAWDOWN', ror !== null && ror < 0.0001 ? '< 0.01%' : pct(ror, 2), `within 200 trades at ${(rpt * 100).toFixed(2)}% risk`, ror > 0.05 ? 'dn' : ''], ['20% DRAWDOWN', ror80 !== null && ror80 < 0.0001 ? '< 0.01%' : pct(ror80, 2), 'same assumptions', ror80 > 0.2 ? 'am' : '']]),
      el('div', 'tr-row', ''), note('Fixed-fraction risk, your win rate and payoff, independent trades. Exact calculation (not a random simulation). Real results vary with position sizing, costs and changing markets.', 'mu')));
    const rc = host.querySelector('.tr-card:last-child .tr-row'); rc.append(btn('Recalculate', 'tr-btn', () => PG.rerender()));
  }

  /* ---- PERFORMANCE ANALYTICS --------------------------------------------------------------------------------- */
  function analytics(host) {
    PG.setHead('ANLYT', 'Performance Analytics', 'Where you make and lose money, by market, session, weekday and direction');
    if (journalGate(host)) return;
    const s = M.stats(trades());
    if (!s.n) { host.append(note('No journal trades yet. Log trades in the Journal to see your breakdown.')); return; }
    const weekday = t => t.date ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(t.date + 'T12:00:00Z').getUTCDay()] : null;
    const table = (title, rows) => { const tb = el('table', 'tr-table'); const h = el('tr'); ['', 'Trades', 'Net P/L', 'Win rate'].forEach(x => h.append(el('th', '', x))); tb.append(h);
      rows.forEach(r => { const tr = el('tr'); tr.append(el('td', '', r.key), el('td', '', String(r.n)), el('td', tone(r.net), signed(r.net)), el('td', '', r.n >= 5 ? pct(r.winRate, 0) : 'n<5')); tb.append(tr); }); return card(title, tb); };
    const grid = el('div', 'tr-grid2');
    grid.append(table('BY MARKET', M.groupBy(trades(), 'symbol').slice(0, 15)), table('BY SESSION', M.groupBy(trades(), t => t.session || 'Not recorded')),
      table('BY WEEKDAY', M.groupBy(trades(), weekday)), table('BY DIRECTION', M.groupBy(trades(), t => t.side ? (t.side === 'long' ? 'Buy' : 'Sell') : 'Unknown')),
      table('BY PLANNED R:R', M.groupBy(trades(), t => t.plannedRR === null ? 'Not recorded' : t.plannedRR < 1 ? 'Under 1' : t.plannedRR < 2 ? '1 to 2' : '2 or more')));
    host.append(grid, source('Groups with fewer than 5 trades show no win rate. Direction is inferred from the side of the stop-loss when it was recorded.'));
  }

  /* ---- DISCIPLINE -------------------------------------------------------------------------------------------- */
  function discipline(host) {
    PG.setHead('DISC', 'Trading Discipline', 'Patterns in your journal, measured with documented rules. Not a psychological or medical assessment.');
    if (journalGate(host)) return;
    const d = M.discipline(trades(), plan());
    host.append(card('DISCIPLINE SCORE', kpis([['SCORE', d.score === null ? INSUFFICIENT : d.score + ' / 100', d.score === null ? `needs ${M.MIN_SAMPLE}+ trades` : 'average share of clean results across the checks below'], ['TRADING DAYS', String(d.days), 'days with at least one journal trade']])));
    const list = el('ul', 'tr-rules');
    for (const c of d.checks) { const bad = c.of ? c.count / c.of : 0, li = el('li', 'tr-rule ' + (!c.of ? 'nodata' : bad === 0 ? 'pass' : bad < 0.2 ? 'caution' : 'fail')); li.append(el('b', '', !c.of ? '?' : bad === 0 ? '✓' : '!'), el('strong', '', c.label), el('span', '', c.of ? `${c.count} of ${c.of}${c.detail ? ' · ' + c.detail : ''}` : 'Not enough recorded data for this check.')); list.append(li); }
    host.append(card('CHECKS', list, note('How the score works: for each check with data, the share of days or trades without the issue; the score is their average × 100. Choosing not to trade never lowers it. Position-size changes after losses and moved stops need fields your journal does not record yet, so they are not scored rather than guessed.', 'mu')));
  }

  // Every TRADER page starts with the section tabs, so sections stay one tap apart on phones too.
  const withTabs = (name, fn) => (host, arg, alive) => {
    const tabs = el('nav', 'tr-tabs'); tabs.setAttribute('aria-label', 'Trader sections');
    for (const [page, label, title] of SECTIONS.filter(x => !['scan', 'btest'].includes(x[0]) && !EXTRA.has(x[0]))) { const b = btn(label, 'tr-tab', () => { if (page !== name) T.openPage(page); }, title); if (page === name) b.setAttribute('aria-current', 'page'); tabs.append(b); }
    host.append(tabs); return fn(host, arg, alive);
  };
  for (const [name, title, fn] of [['trader', 'Trading Overview', overview], ['tplan', 'Daily Trading Plan', dailyPlan], ['tvalid', 'Trade Validator', validator], ['trisk', 'Risk Management', risk], ['tprob', 'Probability Engine', probability], ['tstats', 'Performance Analytics', analytics], ['tdisc', 'Trading Discipline', discipline]]) PG.add(name, title, withTabs(name, fn));
  T.PAGE_NAMES.push('TRADER', 'TPLAN', 'TVALID', 'TRISK', 'TPROB', 'TSTATS', 'TDISC');
  // Other Terminal products (Market Memory, Human Performance) add their own button to this bar.
  const addNav = (name, label, title) => {
    if (SECTIONS.some(x => x[0] === name)) return;
    EXTRA.add(name);
    SECTIONS.push([name, label, title]);
    const list = document.querySelector('#tr-nav .tr-nav-list');
    if (list) { const b = btn(label, 'tr-nav-btn', () => T.openPage(name), title); b.dataset.page = name; list.append(b); }
  };
  T.Trader = {math: M, plan, openOverview: () => T.openPage('trader'), addNav};
});
