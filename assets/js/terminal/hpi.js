/* FYNX Terminal plugin: Human Performance Intelligence — Health. Psychology. Discipline. Performance.
 *
 * Pages (command HPI, or the "Performance" button on the TRADER bar):
 *   hpi        Overview: today's readiness, sleep and stress history, protection status, journal patterns, privacy
 *   hpready    Daily trading readiness check (GREEN / YELLOW / RED, educational)
 *   hphealth   Trader Health Centre (21 topics, sourced)      hpnutri  Nutrition Intelligence
 *   hppsych    Trading Psychology Centre (17 behaviours)      hploss   Loss Intelligence from the journal
 *   hpprotect  Voluntary protection rules and session timer   hpcoach  Private AI Performance Coach
 *
 * Privacy: readiness answers (sleep, stress, mood, substances) are health information. They are kept only on this
 * device, under a key the account sync does not read, and only after the trader agrees; "Delete my data" removes
 * them. Protection rules contain no health data and follow the trader's other Terminal settings. The coach sends a
 * summary of the trader's statistics only when the trader ticks the box for that question. */
(window.FynxTerminalPlugins = window.FynxTerminalPlugins || []).push((T, PG) => {
  'use strict';
  const H = window.FynxHPI, C = window.FynxHPIContent; if (!PG || !H || !C) return;
  const {el, btn, store} = T;
  const KEY = 'fynx.hpi.private.v1';   // device-only health data (not an fx-term-* key, so it is never synced)
  const priv = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {consent: null, checks: []}; } catch { return {consent: null, checks: []}; } };
  const savePriv = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  const rules = () => { try { return JSON.parse(store.get('hp-rules') || 'null') || {}; } catch { return {}; } };
  const saveRules = v => store.set('hp-rules', JSON.stringify(v));
  const session = () => { try { return JSON.parse(sessionStorage.getItem('fynx.hpi.session') || 'null') || {}; } catch { return {}; } };
  const saveSession = v => { try { sessionStorage.setItem('fynx.hpi.session', JSON.stringify(v)); } catch {} };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const journal = () => window.FynxTerminalJournal || {status: 'loading'};
  const trades = () => journal().status === 'ready' ? journal().trades || [] : [];
  const plan = () => T.Trader?.plan?.() || {};
  const money = v => v == null || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const pct = v => v == null || !Number.isFinite(v) ? '—' : Math.round(v * 100) + '%';
  const card = (title, ...kids) => { const c = el('section', 'tr-card'); if (title) c.append(el('h3', 'tr-card-h', title)); kids.filter(Boolean).forEach(k => c.append(k)); return c; };
  const note = (text, cls = '') => el('p', 'tr-note ' + cls, text);
  const linkOut = (label, href) => { const a = el('a', 'hp-src', label + ' ↗'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };

  const SECTIONS = [['hpi', 'Overview'], ['hpready', 'Readiness'], ['hphealth', 'Health'], ['hpnutri', 'Nutrition'], ['hppsych', 'Psychology'], ['hploss', 'Loss Intelligence'], ['hpprotect', 'Protection'], ['hpcoach', 'Coach']];
  const head = (name, sub) => PG.setHead?.('HPI', 'Human Performance Intelligence', sub || 'Health. Psychology. Discipline. Performance.');
  const withTabs = (name, fn, sub) => (host, arg, alive) => {
    head(name, sub);
    const tabs = el('nav', 'tr-tabs hp-tabs'); tabs.setAttribute('aria-label', 'Human Performance sections');
    for (const [page, label] of SECTIONS) { const b = btn(label, 'tr-tab', () => { if (page !== name) T.openPage(page); }); if (page === name) b.setAttribute('aria-current', 'page'); tabs.append(b); }
    host.append(tabs);
    const box = el('div', 'hp'); host.append(box);
    return fn(box, arg, alive);
  };
  const disclaimer = () => note('Educational information, not medical advice or a diagnosis. FYNX does not say any food, habit or substance makes or loses money. If you are worried about your health, talk to a qualified professional.', 'hp-disc');

  /* ---------------------------------------------------------------- status pill */
  const STATUS = {green: ['GREEN', 'hp-green'], yellow: ['YELLOW', 'hp-yellow'], red: ['RED', 'hp-red'], incomplete: ['—', '']};
  const pill = s => el('b', 'hp-pill ' + (STATUS[s]?.[1] || ''), STATUS[s]?.[0] || '—');
  const todayCheck = () => priv().checks.filter(c => c.date === today()).at(-1) || null;

  /* ---------------------------------------------------------------- overview */
  function overview(box) {
    const p = priv(), tc = todayCheck();
    const top = el('div', 'hp-grid');
    const r = card('Today’s readiness');
    if (tc) { r.append(pill(tc.status), el('p', 'hp-big', H.readiness(tc.answers).headline)); }
    else r.append(el('p', 'hp-big', 'Not checked in today.'), note('A two-minute check before the session helps spot days to trade smaller or not at all.'));
    r.append(btn(tc ? 'Check in again' : 'Start readiness check ▸', 'tr-btn', () => T.openPage('hpready')));
    top.append(r);
    const prot = H.protection(rules(), {trades: trades(), today: today(), weekday: new Date().getDay(), sessionStartedAt: session().startedAt, lastLossAt: session().lastLossAt});
    const pc = card('Protection today');
    if (journal().status !== 'ready') pc.append(note(journal().status === 'signed-out' ? 'Sign in to compare today’s journal with your rules.' : 'Loading your journal…'));
    pc.append(el('p', 'hp-big', `${prot.trades} trades · ${money(prot.net)}`));
    if (prot.alerts.length) prot.alerts.forEach(a => pc.append(el('p', 'hp-alert', '⚠ ' + a.text))); else pc.append(note(Object.keys(rules()).length ? 'No rule reached.' : 'No personal rules set yet.'));
    pc.append(btn('Protection rules ▸', 'tr-btn tr-btn-ghost', () => T.openPage('hpprotect')));
    top.append(pc);
    box.append(top);
    // Sleep and stress history from the trader's own check-ins (this device only).
    const hist = p.checks.slice(-30);
    const hc = card('Sleep, stress and focus · your check-ins');
    if (!p.consent) hc.append(note('History is off. Turn it on in the readiness check to see your last 30 check-ins here (stored only on this device).'));
    else if (hist.length < 2) hc.append(note(`${hist.length} check-in saved. Two or more are needed for a history.`));
    else hc.append(historyChart(hist));
    box.append(hc);
    const obs = H.observations(trades(), {plan: plan(), readinessByDate: byDate(), money}).filter(o => o.strength !== 'insufficient');
    const oc = card('Behaviour patterns in your journal');
    if (journal().status !== 'ready') oc.append(note('Sign in and record trades in your FYNX Journal to see patterns.'));
    else if (!obs.length) oc.append(note(`No pattern has enough trades on both sides yet (at least ${H.MIN_GROUP} each). Keep journaling.`));
    else obs.slice(0, 3).forEach(o => oc.append(obsRow(o)));
    oc.append(btn('Open Loss Intelligence ▸', 'tr-btn tr-btn-ghost', () => T.openPage('hploss')));
    box.append(oc);
    const wk = H.periodReport(trades(), 'week', {maxTrades: plan().maxTrades})[0];
    if (wk) box.append(card('This week', el('p', 'hp-big', `${wk.trades} trades · net ${money(wk.net)} · win rate ${pct(wk.winRate)}`), note(`${wk.period}. Largest loss ${money(wk.largestLoss)}${wk.overTradeDays != null ? ` · ${wk.overTradeDays} day(s) over your trade limit` : ''}.`)));
    box.append(privacyCard(), disclaimer());
  }
  const byDate = () => Object.fromEntries(priv().checks.map(c => [c.date, c.status]));
  function historyChart(list) {
    const W = 640, Hh = 150, L = 30, R = 10, Tp = 10, B = 22, n = list.length;
    const X = i => L + (n === 1 ? 0 : i / (n - 1) * (W - L - R)), Y = (v, max) => Tp + (1 - v / max) * (Hh - Tp - B);
    const line = (vals, max) => vals.map((v, i) => v == null ? '' : `${i && vals[i - 1] != null ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v, max).toFixed(1)}`).join('');
    const sleep = list.map(c => Number(c.answers.sleepHours)), stress = list.map(c => Number(c.answers.stress)), focus = list.map(c => Number(c.answers.focus));
    const wrap = el('div', 'hp-chart');
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Sleep hours, stress and focus over your last ${n} check-ins">
      ${[0, 4, 8, 12].map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v, 12)}" y2="${Y(v, 12)}" class="hp-grid-l"/><text x="${L - 4}" y="${Y(v, 12) + 3}" text-anchor="end" class="hp-ax">${v}h</text>`).join('')}
      <path d="${line(sleep, 12)}" class="hp-l-sleep"/><path d="${line(stress.map(v => v * 12 / 5), 12)}" class="hp-l-stress"/><path d="${line(focus.map(v => v * 12 / 5), 12)}" class="hp-l-focus"/>
      ${list.map((c, i) => `<circle cx="${X(i)}" cy="${Hh - 8}" r="4" class="hp-dot-${c.status}"><title>${c.date}: ${c.status.toUpperCase()}</title></circle>`).join('')}
    </svg>`;
    wrap.append(el('p', 'hp-legend', 'Sleep hours (white) · stress 1–5 (red) · focus 1–5 (green) · dots: readiness status per check-in'));
    return wrap;
  }
  function obsRow(o) {
    const d = el('div', 'hp-obs hp-obs-' + o.strength);
    d.append(el('b', '', o.title), el('p', '', o.text));
    if (o.strength !== 'insufficient') d.append(el('small', '', `${o.a.label}: ${o.a.n} trades, net ${money(o.a.net)} · ${o.b.label}: ${o.b.n} trades, net ${money(o.b.net)}${o.strength === 'early' ? ' · early pattern (under 15 trades in a group)' : ''}. An association in your records, not proof of cause.`));
    return d;
  }
  function privacyCard() {
    const p = priv();
    const c = card('Your data and privacy');
    c.append(note('Readiness answers (sleep, stress, mood, substances) are stored only in this browser on this device, never on FYNX servers, never for advertising. Protection rules sync like your other Terminal settings. Journal patterns are calculated in your browser from your own journal.'));
    c.append(el('p', 'hp-small', `History saving: ${p.consent ? 'on' : 'off'} · ${p.checks.length} check-in(s) stored on this device.`));
    const row = el('div', 'hp-row');
    row.append(btn(p.consent ? 'Turn history off' : 'Turn history on', 'tr-btn tr-btn-ghost', () => { const v = priv(); v.consent = !v.consent; savePriv(v); PG.rerender?.(); }));
    row.append(btn('Delete my readiness data', 'tr-btn tr-btn-ghost', () => { if (window.confirm('Delete every readiness check-in stored on this device? This cannot be undone.')) { try { localStorage.removeItem(KEY); } catch {} PG.rerender?.(); } }));
    c.append(row);
    return c;
  }

  /* ---------------------------------------------------------------- readiness */
  function ready(box) {
    const p = priv();
    if (p.consent === null) {
      const c = card('Before you start');
      c.append(note('This optional check asks 12 short questions about sleep, stress, mood and your last session, and shows GREEN, YELLOW or RED with the reasons. It is educational, not a clinical assessment, and cannot tell you that you are safe to trade.'));
      c.append(note('Your answers are health information. You choose whether they are kept: if you allow it, they are saved only in this browser on this device so you can see your history. They are not sent to FYNX.'));
      const row = el('div', 'hp-row');
      row.append(btn('Save my check-ins on this device', 'tr-btn', () => { savePriv({...priv(), consent: true}); PG.rerender?.(); }));
      row.append(btn('Use without saving', 'tr-btn tr-btn-ghost', () => { savePriv({...priv(), consent: false}); PG.rerender?.(); }));
      c.append(row); box.append(c, disclaimer()); return;
    }
    const answers = {...(todayCheck()?.answers || {})};
    const form = el('form', 'hp-form'); form.noValidate = true;
    for (const q of H.QUESTIONS) {
      const f = el('fieldset', 'hp-q'); f.append(el('legend', '', q.label + (q.optional ? ' (optional)' : '')));
      if (q.type === 'number') {
        const i = el('input', 'tr-in'); i.type = 'number'; i.min = q.min; i.max = q.max; i.step = q.step; i.inputMode = 'decimal'; i.value = answers[q.id] ?? ''; i.setAttribute('aria-label', q.label);
        i.addEventListener('input', () => { answers[q.id] = i.value === '' ? '' : Number(i.value); });
        f.append(i);
      } else {
        const opts = q.type === 'scale' ? [1, 2, 3, 4, 5].map(v => [v, String(v)]) : q.options;
        const g = el('div', 'hp-opts' + (q.type === 'scale' ? ' hp-scale' : ''));
        for (const [v, l] of opts) {
          const lab = el('label', 'hp-opt'); const r = el('input'); r.type = 'radio'; r.name = 'hp-' + q.id; r.value = v; r.checked = String(answers[q.id]) === String(v);
          r.addEventListener('change', () => { answers[q.id] = q.type === 'scale' ? Number(v) : v; });
          lab.append(r, el('span', '', l)); g.append(lab);
        }
        f.append(g);
        if (q.type === 'scale') f.append(el('small', 'hp-ends', `1 = ${q.low} · 5 = ${q.high}`));
      }
      form.append(f);
    }
    const out = el('div', 'hp-result'); out.setAttribute('aria-live', 'polite');
    const submit = btn('See my readiness', 'tr-btn', () => {
      const r = H.readiness(answers);
      out.replaceChildren();
      if (r.status === 'incomplete') { out.append(note(`Please answer: ${r.missing.map(id => H.QUESTIONS.find(q => q.id === id).label).join('; ')}.`, 'hp-alert')); return; }
      const c = card(null); c.classList.add('hp-status-' + r.status);
      c.append(pill(r.status), el('p', 'hp-big', r.headline));
      for (const [list, label] of [[r.red, 'Reasons for RED'], [r.yellow, 'Reasons for caution']]) {
        if (!list.length) continue;
        c.append(el('h4', 'hp-h4', label));
        const ul = el('ul', 'hp-reasons'); list.forEach(x => { const li = el('li'); li.append(el('b', '', x.why), el('span', '', ' — ' + x.next)); ul.append(li); }); c.append(ul);
      }
      if (r.status === 'green') c.append(note('Nothing you reported suggests extra caution. Follow your plan and your normal risk limits.'));
      if (r.status === 'red') c.append(note('Suggested: no live trading today. Review, paper trade, rest, or do something physical. If you feel overwhelmed or unsafe, see the support contacts in the Coach section.'));
      c.append(note('Based only on what you reported. It is not a clinical assessment and does not guarantee that trading today is safe.'));
      out.append(c);
      if (priv().consent) { const v = priv(); v.checks = v.checks.filter(x => x.date !== today()).concat({date: today(), at: new Date().toISOString(), status: r.status, answers}).slice(-180); savePriv(v); out.append(note('Saved on this device.')); }
    });
    submit.type = 'button';
    form.append(submit);
    box.append(card('Daily trading readiness', note('Answer for how you are right now. Takes about two minutes.'), form), out, privacyCard(), disclaimer());
  }

  /* ---------------------------------------------------------------- education */
  function topicCard(x) {
    const d = el('details', 'hp-topic'); d.id = 'hp-' + x.id;
    d.append(el('summary', '', x.title));
    const rows = [['What it is', x.what], ['How it affects the body', x.body], ['Concentration and decisions', x.mind], ['How it may influence trading', x.trading]];
    for (const [h, v] of rows) { d.append(el('h4', 'hp-h4', h), el('p', '', v)); }
    const list = (h, items) => { d.append(el('h4', 'hp-h4', h)); const ul = el('ul'); items.forEach(i => ul.append(el('li', '', i))); d.append(ul); };
    list('Common warning signs', x.signs); list('Practical, healthier alternatives', x.alternatives);
    if (x.help) d.append(el('h4', 'hp-h4', 'When professional support may help'), el('p', '', x.help));
    const s = el('p', 'hp-sources'); s.append(el('b', '', 'Sources: ')); x.sources.forEach((src, i) => { if (i) s.append(document.createTextNode(' · ')); s.append(linkOut(src[0], src[1])); }); d.append(s);
    return d;
  }
  function health(box, arg) {
    const intro = card('Trader Health Centre', note('How sleep, food, movement, stress and substances affect the body, concentration and decisions, and how that can show up in trading. Free for everyone.'));
    const find = el('input', 'tr-in'); find.type = 'search'; find.placeholder = 'Find a topic (sleep, caffeine, vaping…)'; find.setAttribute('aria-label', 'Find a health topic');
    intro.append(find); box.append(intro);
    const list = el('div', 'hp-topics'); C.HEALTH.forEach(x => list.append(topicCard(x))); box.append(list);
    find.addEventListener('input', () => { const q = find.value.trim().toLowerCase(); for (const d of list.children) d.hidden = q && !d.textContent.toLowerCase().includes(q); });
    if (arg) { const d = list.querySelector('#hp-' + arg); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({block: 'start'}), 50); } }
    box.append(disclaimer());
  }
  function nutrition(box) {
    box.append(card('Nutrition Intelligence', note('Practical eating and drinking habits for long screen days. These support general health and steady energy; they are not a way to make trades profitable.')));
    const g = el('div', 'hp-grid');
    for (const n of C.NUTRITION) { const c = card(n.title, el('p', '', n.text)); const s = el('p', 'hp-sources'); n.sources.forEach((src, i) => { if (i) s.append(document.createTextNode(' · ')); s.append(linkOut(src[0], src[1])); }); c.append(s); g.append(c); }
    box.append(g, note('A registered dietitian or doctor can advise on medical conditions, allergies or specific diets.'), disclaimer());
  }
  function psych(box, arg) {
    const intro = card('Trading Psychology Centre', note('The behaviours that most often turn a good plan into a bad day, with warning signs, an exercise and strategies for each.'));
    const a = el('a', 'hp-src', 'Read the full Trading Psychology guide ↗'); a.href = '/trading-psychology'; a.target = '_blank'; a.rel = 'noopener'; intro.append(a);
    box.append(intro);
    const list = el('div', 'hp-topics');
    for (const x of C.PSYCH) {
      const d = el('details', 'hp-topic'); d.id = 'hp-' + x.id; d.append(el('summary', '', x.title));
      d.append(el('p', '', x.what), el('h4', 'hp-h4', 'Example'), el('p', '', x.example));
      for (const [h, items] of [['Warning signs', x.signs], ['Strategies', x.strategies]]) { d.append(el('h4', 'hp-h4', h)); const ul = el('ul'); items.forEach(i => ul.append(el('li', '', i))); d.append(ul); }
      d.append(el('h4', 'hp-h4', 'Exercise'), el('p', '', x.exercise));
      list.append(d);
    }
    box.append(list);
    if (arg) { const d = list.querySelector('#hp-' + arg); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({block: 'start'}), 50); } }
  }

  /* ---------------------------------------------------------------- loss intelligence */
  function loss(box) {
    const j = journal();
    box.append(card('Loss Intelligence', note('Patterns in your own FYNX Journal and readiness check-ins. Each one shows the numbers behind it. A pattern is an association in your records, not proof of what caused a loss.')));
    if (j.status !== 'ready') { box.append(card(null, note(j.status === 'signed-out' ? 'Sign in to analyse your journal.' : j.status === 'error' ? 'Your journal could not be loaded right now.' : 'Loading your journal…'))); return; }
    const list = trades();
    if (!list.length) { box.append(card(null, note('No trades with a realised P/L in your journal yet. Record trades in the FYNX Journal to start.'))); return; }
    const obs = H.observations(list, {plan: plan(), readinessByDate: byDate(), money});
    const found = obs.filter(o => o.strength !== 'insufficient'), waiting = obs.filter(o => o.strength === 'insufficient');
    const c = card(`Observations · ${list.length} trades`);
    if (!found.length) c.append(note(`Not enough trades on both sides of any comparison yet (minimum ${H.MIN_GROUP} each).`));
    found.forEach(o => c.append(obsRow(o)));
    box.append(c);
    if (waiting.length) { const w = card('Needs more data'); waiting.forEach(o => w.append(el('p', 'hp-small', `${o.title}: ${o.text}`))); box.append(w); }
    const missing = card('What your journal does not record yet', note('Lot size, entry time and a mood tag are not stored by the journal today, so position-size changes after losses and time-of-day patterns cannot be measured. Notes are scanned only for words such as “revenge”, “FOMO” or “frustrated” that you wrote yourself.'));
    box.append(missing);
    // Reports
    const rep = card('Reports'); let unit = 'week';
    const tabs = el('div', 'tr-seg'); const table = el('div', 'hp-table');
    const draw = () => {
      tabs.replaceChildren(); for (const [u, l] of [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly']]) { const b = btn(l, unit === u ? 'on' : '', () => { unit = u; draw(); }); b.setAttribute('aria-pressed', String(unit === u)); tabs.append(b); }
      const rows = H.periodReport(list, unit, {maxTrades: plan().maxTrades}).slice(0, 24);
      table.innerHTML = '';
      const t = el('table', 'tr-table'); t.innerHTML = '<thead><tr><th>Period</th><th>Trades</th><th>Net</th><th>Win rate</th><th>Largest loss</th><th>Days over trade limit</th></tr></thead>';
      const tb = el('tbody'); for (const r of rows) { const tr = el('tr'); [r.period, r.trades, money(r.net), pct(r.winRate), money(r.largestLoss), r.overTradeDays ?? '—'].forEach((v, i) => { const td = el('td', i === 2 ? (r.net < 0 ? 'dn' : r.net > 0 ? 'up' : '') : '', String(v)); tr.append(td); }); tb.append(tr); }
      t.append(tb); table.append(t);
    };
    draw(); rep.append(tabs, table); box.append(rep);
  }

  /* ---------------------------------------------------------------- protection */
  let ticker = null;
  function protect(box, arg, alive) {
    const r = rules();
    box.append(card('Voluntary Trader Protection', note('Set your own limits. FYNX compares them with today’s journal and your session timer and shows alerts here, on the Overview and in the TRADER bar. These are reminders only: FYNX does not place, block or close orders at your broker.')));
    const form = card('Your rules');
    const fields = [['maxDailyLoss', 'Maximum daily loss (account currency)', '0.01'], ['maxTrades', 'Maximum trades per day', '1'], ['maxLosingTrades', 'Stop after this many losing trades in a day', '1'], ['sessionMinutes', 'Session limit (minutes)', '5'], ['breakEvery', 'Break reminder every (minutes)', '5'], ['cooldownMinutes', 'Cooldown after a loss (minutes)', '1']];
    const grid = el('div', 'hp-fields');
    for (const [id, label, step] of fields) {
      const l = el('label', 'tr-field'); const i = el('input', 'tr-in'); i.type = 'number'; i.min = '0'; i.step = step; i.inputMode = 'decimal'; i.value = r[id] ?? '';
      i.addEventListener('change', () => { const v = rules(); if (i.value === '' || !(Number(i.value) > 0)) delete v[id]; else v[id] = Number(i.value); saveRules(v); paint(); });
      l.append(el('span', '', label), i); grid.append(l);
    }
    form.append(grid);
    const days = el('div', 'hp-opts'); const dn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    dn.forEach((d, k) => { const lab = el('label', 'hp-opt'); const c = el('input'); c.type = 'checkbox'; c.checked = (r.restDays || []).includes(k); c.addEventListener('change', () => { const v = rules(); const s = new Set(v.restDays || []); c.checked ? s.add(k) : s.delete(k); v.restDays = [...s].sort(); saveRules(v); paint(); }); lab.append(c, el('span', '', d)); days.append(lab); });
    form.append(el('h4', 'hp-h4', 'Rest days (no live trading)'), days);
    if (plan().maxTrades) form.append(note(`Your Daily Trading Plan also sets ${plan().maxTrades} trades and ${plan().maxDailyLossPct || '—'}% daily loss.`));
    box.append(form);
    const sess = card('Session'); const status = el('div', 'hp-status'); const row = el('div', 'hp-row');
    row.append(btn('Start session', 'tr-btn', () => { saveSession({...session(), startedAt: Date.now()}); paint(); }), btn('End session', 'tr-btn tr-btn-ghost', () => { saveSession({...session(), startedAt: null}); paint(); }), btn('I just took a loss (start cooldown)', 'tr-btn tr-btn-ghost', () => { saveSession({...session(), lastLossAt: Date.now()}); paint(); }));
    sess.append(row, status); box.append(sess);
    function paint() {
      const p = H.protection(rules(), {trades: trades(), today: today(), weekday: new Date().getDay(), sessionStartedAt: session().startedAt, lastLossAt: session().lastLossAt});
      status.replaceChildren();
      status.append(el('p', 'hp-big', `${p.trades} trades today · ${money(p.net)}${p.sessionMinutes != null ? ` · session ${p.sessionMinutes} min` : ''}${p.nextBreakIn != null ? ` · next break in ${p.nextBreakIn} min` : ''}`));
      if (journal().status !== 'ready') status.append(note('Sign in so today’s journal trades count towards your limits.'));
      for (const c of p.checks) status.append(el('p', c.breached ? 'hp-alert' : 'hp-small', `${c.breached ? '⚠' : '✓'} ${c.label}: ${c.id === 'maxDailyLoss' ? money(c.value) : c.value} of ${c.id === 'maxDailyLoss' ? money(c.limit) : c.limit}`));
      p.alerts.filter(a => !p.checks.some(c => c.id === a.id)).forEach(a => status.append(el('p', 'hp-alert', '⚠ ' + a.text)));
      if (!p.checks.length && !p.alerts.length) status.append(note('No limits set yet.'));
      navStatus();
    }
    paint();
    clearInterval(ticker); ticker = setInterval(() => { if (!document.contains(status) || (alive && !alive())) { clearInterval(ticker); return; } paint(); }, 30000);
  }
  function navStatus() {
    const btnEl = document.querySelector('#tr-nav [data-page="hpi"]'); if (!btnEl) return;
    const p = H.protection(rules(), {trades: trades(), today: today(), weekday: new Date().getDay(), sessionStartedAt: session().startedAt, lastLossAt: session().lastLossAt});
    btnEl.classList.toggle('hp-nav-alert', p.alerts.length > 0);
    btnEl.title = p.alerts.length ? p.alerts.map(a => a.text).join(' ') : 'Human Performance Intelligence';
  }

  /* ---------------------------------------------------------------- coach */
  const AI_URL = /(^|\.)vercel\.app$/.test(location.hostname) ? '/fn/assistant.js' : 'https://fynxfinanceworld.vercel.app/fn/assistant.js';
  const PROMPTS = ['Why do I keep losing money?', 'Why can I not control my emotions?', 'Why do I keep revenge trading?', 'Why am I constantly breaking my strategy?', 'Why do I increase my position size after losing?', 'Why am I afraid of missing opportunities?', 'Why can I not stop trading?', 'Why am I losing sleep because of trading?', 'How can I improve my discipline?', 'How can I develop healthier trading habits?'];
  const TOPIC = [[/revenge|win back|recover/i, 'revenge'], [/fomo|missing|miss out/i, 'fomo'], [/stop trading|can.?t stop|overtrad|too many/i, 'overtrading'], [/size|bigger|double/i, 'size-after-loss'], [/break(ing)? (my )?(strategy|rules|plan)|discipline/i, 'discipline'], [/emotion|angry|control/i, 'impulsive'], [/afraid|fear|scared/i, 'fear'], [/greed/i, 'greed'], [/pressure|bills|debt|afford/i, 'pressure']];
  function summary() {
    const list = trades(), lines = [];
    if (list.length) {
      const g = H._internal.group(H._internal.prep(list));
      lines.push(`Journal: ${g.n} trades, net ${money(g.net)}, win rate ${pct(g.winRate)}, average losing trade ${money(g.avgLoss)}.`);
      for (const o of H.observations(list, {plan: plan(), readinessByDate: byDate(), money}).filter(o => o.strength !== 'insufficient').slice(0, 5)) lines.push(`Pattern (${o.strength}): ${o.text}`);
    } else lines.push('Journal: no trades recorded.');
    const p = plan(); if (p.maxTrades || p.maxRiskPct) lines.push(`Plan: max ${p.maxTrades || '—'} trades a day, risk ${p.maxRiskPct || '—'}% per trade, max daily loss ${p.maxDailyLossPct || '—'}%.`);
    const tc = todayCheck(); if (tc) lines.push(`Today's readiness check: ${tc.status.toUpperCase()}.`);
    return lines;
  }
  function resources() {
    const c = card('Support, any time');
    for (const r of C.RESOURCES) { const p = el('p', 'hp-small'); p.append(el('b', '', r.title + ': '), document.createTextNode(r.text + ' ')); if (r.url) p.append(linkOut('Open', r.url)); c.append(p); }
    return c;
  }
  function builtIn(q) {
    const out = el('div');
    const hit = TOPIC.find(([re]) => re.test(q)); const topic = C.PSYCH.find(x => x.id === (hit ? hit[1] : 'discipline'));
    out.append(el('p', '', `Here is what FYNX can say from your own records and the Psychology Centre. ${topic.what}`));
    const obs = H.observations(trades(), {plan: plan(), readinessByDate: byDate(), money}).filter(o => o.strength !== 'insufficient');
    if (obs.length) { out.append(el('h4', 'hp-h4', 'From your journal')); obs.slice(0, 3).forEach(o => out.append(obsRow(o))); }
    else out.append(note('Your journal does not have enough trades yet for personal patterns.'));
    out.append(el('h4', 'hp-h4', 'Try this week'), el('p', '', topic.exercise));
    const ul = el('ul'); topic.strategies.forEach(s => ul.append(el('li', '', s))); out.append(ul);
    if (/sleep/i.test(q)) out.append(el('p', '', 'Sleep: most adults need 7–8 hours. Set fixed session times and use alerts instead of watching overnight. See Health → Sleep.'));
    return out;
  }
  function coach(box) {
    box.append(card('AI Performance Coach', note('Ask privately about losses, emotions or habits. The coach explains patterns and suggests exercises. It does not give buy or sell advice, diagnose health conditions, or encourage trading to recover losses.')));
    const c = card(null);
    const ta = el('textarea', 'tr-in hp-ta'); ta.rows = 3; ta.maxLength = 500; ta.placeholder = 'For example: why do I keep revenge trading?'; ta.setAttribute('aria-label', 'Your question');
    const chips = el('div', 'hp-chips'); PROMPTS.forEach(p => chips.append(btn(p, 'fx-chip', () => { ta.value = p; ta.focus(); })));
    const consentL = el('label', 'hp-consent'); const consent = el('input'); consent.type = 'checkbox';
    consentL.append(consent, el('span', '', 'Share a summary of my journal statistics, plan limits and today’s readiness status with the coach for this question (not my notes or health answers).'));
    const ans = el('div', 'hp-answer'); ans.setAttribute('aria-live', 'polite');
    const ask = btn('Ask the coach', 'tr-btn', async () => {
      const q = ta.value.trim(); if (!q) { ta.focus(); return; }
      ans.replaceChildren();
      if (H.crisis(q)) { ans.append(card('You don’t have to handle this alone', note('If you are thinking about suicide or hurting yourself, please reach out now: call or text 988 in the US (24/7), or your local emergency number. Outside the US, Find A Helpline lists services in your country. Losses can be recovered from; you matter more than any account.')), resources()); return; }
      ans.append(note('Thinking…'));
      const context = consent.checked ? {page: 'FYNX Terminal · AI Performance Coach', performance: summary()} : {page: 'FYNX Terminal · AI Performance Coach'};
      try {
        const res = await fetch(AI_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({question: q, mode: 'coach', context}), signal: AbortSignal.timeout(25000)});
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.text) throw new Error(body?.error || 'unavailable');
        ans.replaceChildren(); const c2 = card('Coach'); body.text.split(/\n{2,}/).forEach(par => c2.append(el('p', '', par.replace(/\*\*/g, '')))); c2.append(note(`AI answer${consent.checked ? ' using your shared statistics' : ''}. Educational, not medical or financial advice.`)); ans.append(c2);
      } catch {
        ans.replaceChildren(); const c2 = card('Coach (built in)'); c2.append(builtIn(q), note('The AI coach is not available right now, so this answer comes from FYNX’s Psychology Centre and your own journal patterns.')); ans.append(c2);
      }
      ans.append(resources());
    });
    c.append(ta, chips, consentL, ask); box.append(c, ans);
  }

  for (const [name, fn, sub] of [['hpi', overview], ['hpready', ready, 'Daily trading readiness check'], ['hphealth', health, 'Trader Health Centre'], ['hpnutri', nutrition, 'Nutrition Intelligence'], ['hppsych', psych, 'Trading Psychology Centre'], ['hploss', loss, 'Loss Intelligence'], ['hpprotect', protect, 'Voluntary Trader Protection'], ['hpcoach', coach, 'AI Performance Coach']]) PG.add(name, 'Human Performance Intelligence', withTabs(name, fn, sub));
  PG.add('performance', 'Human Performance Intelligence', withTabs('hpi', overview));
  T.PAGE_NAMES.push('HPI', 'PERFORMANCE', 'HPREADY', 'HPHEALTH', 'HPNUTRI', 'HPPSYCH', 'HPLOSS', 'HPPROTECT', 'HPCOACH');
  T.Trader?.addNav?.('hpi', 'Performance', 'Human Performance Intelligence: health, psychology, discipline, performance');
  T.HPI = {readiness: () => todayCheck(), openReadiness: () => T.openPage('hpready')};
  window.addEventListener('fx-journal', navStatus);
  setTimeout(navStatus, 2000); setInterval(navStatus, 60000);
});
