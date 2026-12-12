/* "Your FYNX edge": the top band of Home.
 * FYNX Mood Index, streaks, the 60-second lesson, discipline score, Coach (Professional),
 * trading costs and Market views. Every figure is computed from data the person can open:
 * live quotes and headlines, their journal, their checklist, their lesson answers and the
 * community vote (home-poll.js). Nothing is estimated or invented. */
(function (root) {
  'use strict';
  const doc = root.document;
  const DAY = 86400000;
  const LOCAL = 'fynx.homeEdge.v1';
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
  function el(tag, cls, text) { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; }
  const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const parseDay = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
  const shiftDay = (key, by) => { const d = parseDay(key); d.setDate(d.getDate() + by); return dayKey(d); };
  const weekday = key => { const w = parseDay(key).getDay(); return w !== 0 && w !== 6; };
  function money(value, currency) { try { return value.toLocaleString(undefined, {style:'currency', currency, maximumFractionDigits:currency === 'JPY' ? 0 : 2}); } catch { return currency + ' ' + value.toFixed(2); } }
  const signed = (v, c) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v), c);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function loadLocal() {
    try { const v = JSON.parse(root.localStorage.getItem(LOCAL) || 'null'); if (v && typeof v === 'object') return {lessons:v.lessons && typeof v.lessons === 'object' ? v.lessons : {}, mood:v.mood && typeof v.mood === 'object' ? v.mood : {}}; } catch {}
    return {lessons:{}, mood:{}};
  }
  const local = loadLocal();
  function saveLocal() {
    const keep = obj => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)).slice(-400));
    local.lessons = keep(local.lessons); local.mood = keep(local.mood);
    try { root.localStorage.setItem(LOCAL, JSON.stringify(local)); } catch {}
  }

  const desk = () => root.FynxHomeDesk;
  const sync = () => root.FynxAccountSync;
  let journal = {state:'waiting', trades:[]};
  let poll = {available:false};
  let plan = {tier:'guest', owner:false, known:false};

  /* ================= 1. FYNX Mood Index ================= */
  const POSITIVE = /\b(rall(y|ies|ied)|surg(e|es|ed|ing)|gain(s|ed)?|ris(e|es|ing)|rose|jump(s|ed)?|soar(s|ed)?|rebound(s|ed)?|beat(s)?|climb(s|ed)?|upgrade[sd]?|boost(s|ed)?|record high|recover(s|y|ed)?|optimis(m|tic)|strong(er)?|higher)\b/i;
  const NEGATIVE = /\b(fall(s|ing)?|fell|drop(s|ped)?|slid(e|es)?|plung(e|es|ed)|tumbl(e|es|ed)|slump(s|ed)?|sell-?off|selloff|fear(s)?|worr(y|ies|ied)|crash(es|ed)?|miss(es|ed)?|downgrade[sd]?|weak(er|ness)?|recession|warn(s|ing)?|loss(es)?|lowest|declin(e|es|ed)|lower|slow(s|ed|down)?|cut(s)? (jobs|forecast))\b/i;
  let headlines = [];
  async function loadHeadlines() {
    try { const data = await root.FynxTerminalData?.loadBriefing({}); if (Array.isArray(data?.items)) headlines = data.items; } catch {}
    drawMood();
  }
  function newsTone() {
    const now = Date.now(); let pos = 0, neg = 0, scored = 0;
    for (const item of headlines) {
      const at = Date.parse(item?.publishedAt), title = String(item?.title || '');
      if (!title || !Number.isFinite(at) || now - at > DAY) continue;
      const p = POSITIVE.test(title), n = NEGATIVE.test(title);
      if (p === n) continue; // neutral or mixed headlines do not count
      scored++; if (p) pos++; else neg++;
    }
    if (scored < 8) return null;
    return {score:Math.round(50 + 50 * (pos - neg) / scored), pos, neg, scored};
  }
  const MOOD_LABELS = [[20, 'Fearful'], [40, 'Cautious'], [60, 'Neutral'], [80, 'Confident'], [101, 'Euphoric']];
  function drawMood() {
    const host = doc.getElementById('heMood');
    if (!host) return;
    const market = desk()?.tone || null, news = newsTone();
    const community = poll.available && poll.total >= 10 ? {score:Math.round(poll.bull / poll.total * 100), total:poll.total} : null;
    const parts = [];
    if (market) parts.push({label:'Market moves', score:market.score, weight:0.5, note:`${market.count} cross-asset quotes`});
    if (news) parts.push({label:'Headline tone', score:news.score, weight:0.3, note:`${news.pos} upbeat · ${news.neg} downbeat of ${news.scored}`});
    if (community) parts.push({label:'FYNX traders', score:community.score, weight:0.2, note:`${community.total} votes today`});
    host.replaceChildren();
    if (!parts.length) { host.append(el('p', 'he-muted', 'Reading markets, headlines and today\'s vote…')); return; }
    const weight = parts.reduce((a, p) => a + p.weight, 0);
    const score = Math.round(parts.reduce((a, p) => a + p.score * p.weight, 0) / weight);
    const label = MOOD_LABELS.find(([max]) => score < max)[1];
    const today = dayKey();
    local.mood[today] = score; saveLocal();
    const yesterday = local.mood[shiftDay(today, -1)];
    const head = el('div', 'he-mood-head');
    head.append(el('strong', 'he-big', score), el('span', 'he-mood-label he-mood-' + label.toLowerCase(), label));
    if (finite(yesterday)) head.append(el('span', 'he-delta', `${score - yesterday >= 0 ? '▲' : '▼'} ${Math.abs(score - yesterday)} vs yesterday`));
    const gauge = el('div', 'he-gauge'); const pin = el('span'); pin.style.left = score + '%'; gauge.append(pin);
    gauge.setAttribute('role', 'meter'); gauge.setAttribute('aria-label', 'FYNX Mood Index'); gauge.setAttribute('aria-valuemin', '0'); gauge.setAttribute('aria-valuemax', '100'); gauge.setAttribute('aria-valuenow', String(score)); gauge.setAttribute('aria-valuetext', `${score}, ${label}`);
    const list = el('ul', 'he-parts');
    for (const p of parts) {
      const li = el('li'); li.append(el('span', '', p.label), el('b', '', p.score), el('small', '', p.note)); list.append(li);
    }
    const missing = [!market && 'market moves', !news && 'headline tone', !community && 'trader votes (from 10 votes)'].filter(Boolean);
    host.append(head, gauge, list, el('p', 'he-note', `Weighted 50/30/20 across the parts available${missing.length ? '; waiting for ' + missing.join(', ') : ''}. 0 = fearful, 100 = euphoric.`));
    const days = Object.keys(local.mood).sort().slice(-14);
    if (days.length >= 2) {
      const spark = el('div', 'he-spark'); spark.setAttribute('aria-label', 'Mood on your recent visits');
      for (const d of days) { const bar = el('i'); bar.style.height = Math.max(6, local.mood[d]) + '%'; bar.title = `${d}: ${local.mood[d]}`; spark.append(bar); }
      host.append(spark);
    }
  }

  /* ================= 2. Streaks ================= */
  function streak(days, {weekdaysOnly = false} = {}) {
    // Current streak ending today, or yesterday when today has no entry yet.
    const set = new Set(days); let cursor = dayKey(), count = 0, guard = 0;
    const step = key => { let k = shiftDay(key, -1); while (weekdaysOnly && !weekday(k)) k = shiftDay(k, -1); return k; };
    if (weekdaysOnly) while (!weekday(cursor)) cursor = shiftDay(cursor, -1);
    if (!set.has(cursor)) cursor = step(cursor);
    while (set.has(cursor) && guard++ < 1000) { count++; cursor = step(cursor); }
    return {count, today:set.has(dayKey())};
  }
  function learningDays() {
    const days = new Set(Object.keys(local.lessons));
    for (const row of sync()?.sync?.records?.('progress') || []) for (const a of row.data?.attempts || []) if (finite(a?.completedAt)) days.add(dayKey(a.completedAt));
    return [...days];
  }
  function drawStreaks() {
    const host = doc.getElementById('heStreaks');
    if (!host) return;
    const tradeDays = journal.state === 'synced' ? [...new Set(journal.trades.map(t => typeof t?.date === 'string' ? t.date.slice(0, 10) : '').filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))] : [];
    const checklist = desk()?.state?.checklist?.history || [];
    const rows = [
      ['Journal', journal.state === 'synced' ? streak(tradeDays, {weekdaysOnly:true}) : null, 'trading days in a row with a logged trade', '/journal', journal.state === 'signed-out' ? 'Sign in to count' : journal.state === 'unavailable' ? 'Sync unavailable' : 'Loading…'],
      ['Learning', streak(learningDays()), 'days in a row with a lesson or quiz', '#heLessonTitle', ''],
      ['Checklist', streak(checklist, {weekdaysOnly:true}), 'trading days in a row with every rule checked', '#hdCheckTitle', '']
    ];
    host.replaceChildren();
    const grid = el('ul', 'he-streaks');
    for (const [name, s, help, href, wait] of rows) {
      const li = el('li'); const a = el('a'); a.href = href;
      a.append(el('span', 'he-streak-name', name));
      if (s) { a.append(el('strong', 'he-streak-num', s.count), el('small', '', s.today ? 'done today ✓' : s.count ? 'keep it going today' : 'start today')); li.title = `${s.count} ${help}`; }
      else a.append(el('strong', 'he-streak-num he-dim', '—'), el('small', '', wait));
      if (s?.today) li.classList.add('is-done');
      li.append(a); grid.append(li);
    }
    host.append(grid, el('p', 'he-note', 'Journal and checklist streaks skip weekends. Learning counts any day you answer the 60-second lesson or finish a quiz.'));
  }

  /* ================= 3. 60-second lesson ================= */
  let glossary = null;
  function seeded(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; }
  async function drawLesson() {
    const host = doc.getElementById('heLesson');
    if (!host) return;
    try {
      if (!glossary) {
        const res = await fetch('/assets/data/forex_glossary.json', {headers:{Accept:'application/json'}});
        if (!res.ok) throw new Error('unavailable');
        glossary = (await res.json()).filter(t => typeof t?.term === 'string' && typeof t?.definition === 'string' && t.term.trim() && t.definition.trim().length > 20);
        if (glossary.length < 4) throw new Error('short');
      }
    } catch { host.replaceChildren(el('p', 'he-muted', 'Today\'s lesson is unavailable. Try the quizzes instead.')); return; }
    const today = dayKey(), d = parseDay(today), seed = d.getFullYear() * 1000 + Math.floor((d - new Date(d.getFullYear(), 0, 0)) / DAY);
    const rand = seeded(seed * 2654435761);
    const answer = glossary[Math.floor(rand() * glossary.length)];
    const options = [answer];
    while (options.length < 4) { const t = glossary[Math.floor(rand() * glossary.length)]; if (!options.includes(t)) options.push(t); }
    options.sort(() => rand() - 0.5);
    // Hide the answer if the definition names it.
    const definition = answer.definition.replace(new RegExp(answer.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '____');
    host.replaceChildren();
    host.append(el('p', 'he-lesson-q', 'Which term matches this definition?'), el('blockquote', 'he-lesson-def', definition.slice(0, 260)));
    const done = local.lessons[today];
    const list = el('div', 'he-options'); list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Answer options');
    const result = el('p', 'he-lesson-result'); result.setAttribute('role', 'status');
    const show = (picked) => {
      for (const b of list.children) { b.disabled = true; const t = b.dataset.term; if (t === answer.term) b.classList.add('is-right'); else if (t === picked) b.classList.add('is-wrong'); }
      const right = picked === answer.term;
      result.textContent = (right ? 'Correct. ' : `Not quite — it's ${answer.term}. `) + 'Come back tomorrow for the next one.';
      result.className = 'he-lesson-result ' + (right ? 'is-right' : 'is-wrong');
    };
    for (const opt of options) {
      const b = el('button', 'he-option', opt.term); b.type = 'button'; b.dataset.term = opt.term;
      b.addEventListener('click', async () => {
        if (local.lessons[today]) return;
        local.lessons[today] = {picked:opt.term, correct:opt.term === answer.term, at:Date.now()}; saveLocal();
        show(opt.term); drawStreaks();
        await recordLesson(today, opt.term === answer.term);
      });
      list.append(b);
    }
    host.append(list, result);
    if (done) show(done.picked);
    const links = el('p', 'he-links'); const a = el('a', '', 'Full glossary →'); a.href = '/learn/forex-glossary'; const q = el('a', '', 'Take a quiz →'); q.href = '/trading-quizzes'; links.append(a, q); host.append(links);
  }
  async function recordLesson(day, correct) {
    // Signed in: the answer joins the account's learning progress (shown in My workspace on web and iPhone).
    try {
      const s = sync(); if (!s?.sync?.uid) return;
      await s.requireSync();
      const current = s.accountData('progress', 'learning-daily') || {};
      const attempts = (Array.isArray(current.attempts) ? current.attempts : []).filter(a => a?.id !== 'daily-' + day);
      await s.save('progress', 'learning-daily', {title:'Daily 60-second lesson', topic:'daily', attempts:[{id:'daily-' + day, correct:correct ? 1 : 0, total:1, completedAt:Date.now(), source:'self-reported'}, ...attempts].slice(0, 20)});
    } catch {}
  }

  /* ================= 4. Discipline score ================= */
  function tradesWithin(days) {
    const cutoff = dayKey(Date.now() - days * DAY);
    return journal.trades.filter(t => typeof t?.date === 'string' && t.date.slice(0, 10) >= cutoff && num(t.pl ?? t.pnl) !== null);
  }
  const byOrder = (a, b) => String(a.date).localeCompare(String(b.date)) || (Date.parse(a.createdAt) || a.dateTs || 0) - (Date.parse(b.createdAt) || b.dateTs || 0);
  function groupDays(trades) { const m = new Map(); for (const t of trades.slice().sort(byOrder)) { const d = t.date.slice(0, 10); if (!m.has(d)) m.set(d, []); m.get(d).push(t); } return m; }
  function drawDiscipline() {
    const host = doc.getElementById('heDiscipline');
    if (!host) return;
    host.replaceChildren();
    if (journal.state === 'signed-out') { host.append(signInNote('to score your last 30 days of trading.')); return; }
    if (journal.state !== 'synced') { host.append(el('p', 'he-muted', journal.state === 'unavailable' ? 'Journal sync is unavailable right now.' : 'Loading your journal…')); return; }
    const trades = tradesWithin(30);
    if (trades.length < 5) { host.append(el('p', 'he-muted', `Log at least 5 trades in the last 30 days to get a score (${trades.length} so far).`), link('/journal', 'Open journal →')); return; }
    const parts = [];
    const planned = trades.filter(t => [t.entry, t.sl, t.tp].every(v => num(v) !== null));
    if (planned.length) { const ok = planned.filter(t => Math.abs(num(t.tp) - num(t.entry)) >= Math.abs(num(t.entry) - num(t.sl))).length; parts.push(['Reward at least the risk', ok / planned.length, `${ok} of ${planned.length} trades planned 1:1 or better`]); }
    const days = groupDays(trades);
    const r = desk()?.riskNumbers?.(), cur = desk()?.state?.risk?.currency || 'USD';
    if (r?.dailyLimit) {
      let within = 0, counted = 0;
      for (const list of days.values()) { const same = list.filter(t => (t.currency || '').toUpperCase() === cur); if (!same.length) continue; counted++; const net = same.reduce((a, t) => a + num(t.pl ?? t.pnl), 0); if (net >= -r.dailyLimit) within++; }
      if (counted) parts.push(['Daily loss limit kept', within / counted, `${within} of ${counted} trading days within ${money(r.dailyLimit, cur)}`]);
    }
    let streakDays = 0, tilted = 0;
    for (const list of days.values()) { let losses = 0, hit = false, tilt = false; for (const t of list) { if (hit) { tilt = true; break; } losses = num(t.pl ?? t.pnl) < 0 ? losses + 1 : 0; if (losses >= 2) hit = true; } if (hit) { streakDays++; if (tilt) tilted++; } }
    if (streakDays) parts.push(['Stopped after 2 losses', (streakDays - tilted) / streakDays, `${streakDays - tilted} of ${streakDays} days with back-to-back losses`]);
    const noted = trades.filter(t => typeof t.notes === 'string' && t.notes.trim().length >= 15).length;
    parts.push(['Trades with notes', noted / trades.length, `${noted} of ${trades.length} trades explain the decision`]);
    const history = new Set(desk()?.state?.checklist?.history || []), since = desk()?.state?.checklist?.since || dayKey();
    const tracked = [...days.keys()].filter(d => d >= since);
    if (tracked.length) { const ok = tracked.filter(d => history.has(d)).length; parts.push(['Checklist before trading', ok / tracked.length, `${ok} of ${tracked.length} trading days fully checked`]); }
    const score = Math.round(parts.reduce((a, p) => a + p[1], 0) / parts.length * 100);
    const head = el('div', 'he-mood-head'); head.append(el('strong', 'he-big', score), el('span', 'he-of', '/100'), el('span', 'he-mood-label ' + (score >= 75 ? 'he-good' : score >= 50 ? 'he-mid' : 'he-bad'), score >= 75 ? 'Disciplined' : score >= 50 ? 'Building' : 'Needs work'));
    const list = el('ul', 'he-bars');
    for (const [name, value, note] of parts) {
      const li = el('li'); li.title = note;
      const bar = el('span', 'he-bar'); const fill = el('i'); fill.style.width = Math.round(value * 100) + '%'; fill.className = value >= 0.75 ? 'good' : value >= 0.5 ? 'mid' : 'bad'; bar.append(fill);
      li.append(el('span', 'he-bar-name', name), bar, el('b', '', Math.round(value * 100) + '%'), el('small', '', note));
      list.append(li);
    }
    host.append(head, list, el('p', 'he-note', `Average of ${parts.length} habits across ${plural(trades.length, 'trade')} in the last 30 days.`));
  }

  /* ================= 5. Coach (Professional) ================= */
  const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  function coachInsights(trades) {
    const counts = new Map(); for (const t of trades) { const c = (t.currency || 'USD').toUpperCase(); counts.set(c, (counts.get(c) || 0) + 1); }
    const cur = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'USD';
    const rows = trades.filter(t => (t.currency || 'USD').toUpperCase() === cur).map(t => ({...t, v:num(t.pl ?? t.pnl)}));
    const out = [];
    const bucket = (keyOf) => { const m = new Map(); for (const t of rows) { const k = keyOf(t); if (!k) continue; const b = m.get(k) || {n:0, sum:0, wins:0}; b.n++; b.sum += t.v; if (t.v > 0) b.wins++; m.set(k, b); } return [...m.entries()].filter(([, b]) => b.n >= 3); };
    const day = bucket(t => WEEKDAYS[parseDay(t.date.slice(0, 10)).getDay()]).sort((a, b) => a[1].sum - b[1].sum);
    if (day.length >= 2 && day[0][1].sum < 0) out.push({kind:'warn', text:`You lose most on ${day[0][0]}: ${signed(day[0][1].sum, cur)} across ${plural(day[0][1].n, 'trade')}. Your best day is ${day[day.length - 1][0]} (${signed(day[day.length - 1][1].sum, cur)}).`});
    const sorted = rows.slice().sort(byOrder); let after = {n:0, wins:0, sum:0};
    const daysMap = groupDays(sorted);
    for (const list of daysMap.values()) { let losses = 0; for (const t of list) { if (losses >= 2) { after.n++; after.sum += t.v; if (t.v > 0) after.wins++; } losses = t.v < 0 ? losses + 1 : 0; } }
    const overallWin = rows.filter(t => t.v > 0).length / rows.length;
    if (after.n >= 3) out.push({kind:after.wins / after.n < overallWin ? 'warn' : 'good', text:`After 2 losses in a row on the same day you win ${Math.round(after.wins / after.n * 100)}% of the next trades (${after.n} trades, ${signed(after.sum, cur)}), against ${Math.round(overallWin * 100)}% overall.`});
    const session = bucket(t => typeof t.session === 'string' && t.session.trim() ? t.session.trim() : null).sort((a, b) => a[1].sum - b[1].sum);
    if (session.length >= 2) out.push({kind:'info', text:`Your strongest session is ${session[session.length - 1][0]} (${signed(session[session.length - 1][1].sum, cur)}, ${plural(session[session.length - 1][1].n, 'trade')}); your weakest is ${session[0][0]} (${signed(session[0][1].sum, cur)}).`});
    const symbol = bucket(t => typeof t.symbol === 'string' ? t.symbol.trim().toUpperCase() : null).sort((a, b) => a[1].sum - b[1].sum);
    if (symbol.length >= 2) out.push({kind:symbol[0][1].sum < 0 ? 'warn' : 'info', text:`${symbol[0][0]} costs you the most (${signed(symbol[0][1].sum, cur)} over ${plural(symbol[0][1].n, 'trade')}); ${symbol[symbol.length - 1][0]} earns the most (${signed(symbol[symbol.length - 1][1].sum, cur)}).`});
    const wins = rows.filter(t => t.v > 0), losses = rows.filter(t => t.v < 0);
    if (wins.length >= 3 && losses.length >= 3) { const aw = wins.reduce((a, t) => a + t.v, 0) / wins.length, al = Math.abs(losses.reduce((a, t) => a + t.v, 0) / losses.length); out.push({kind:aw >= al ? 'good' : 'warn', text:`Your average win is ${money(aw, cur)} and your average loss is ${money(al, cur)} — ${aw >= al ? 'winners pay for losers' : `you need to win ${Math.round(al / (aw + al) * 100)}% of trades just to break even`}.`}); }
    if (sorted.length >= 20) { const recent = sorted.slice(-10), before = sorted.slice(-20, -10); const r = recent.filter(t => t.v > 0).length, b = before.filter(t => t.v > 0).length; if (r !== b) out.push({kind:r > b ? 'good' : 'warn', text:`Your last 10 trades won ${r} times, against ${b} in the 10 before — ${r > b ? 'improving' : 'slipping'}.`}); }
    return {out, cur, n:rows.length, other:trades.length - rows.length};
  }
  function drawCoach() {
    const host = doc.getElementById('heCoach');
    if (!host) return;
    host.replaceChildren();
    if (journal.state === 'signed-out') { host.append(signInNote('and log trades to get coaching from your own journal.')); return; }
    if (journal.state !== 'synced') { host.append(el('p', 'he-muted', journal.state === 'unavailable' ? 'Journal sync is unavailable right now.' : 'Reading your journal…')); return; }
    const trades = journal.trades.filter(t => typeof t?.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(t.date) && num(t.pl ?? t.pnl) !== null && t.date.slice(0, 10) >= dayKey(Date.now() - 90 * DAY));
    if (trades.length < 10) { host.append(el('p', 'he-muted', `The coach needs at least 10 trades from the last 90 days (${trades.length} so far).`), link('/journal', 'Log a trade →')); return; }
    const {out, cur, n, other} = coachInsights(trades);
    if (!out.length) { host.append(el('p', 'he-muted', 'No clear pattern yet. Each finding needs at least 3 trades in a group.')); return; }
    const pro = plan.owner || plan.tier === 'pro';
    const list = el('ul', 'he-coach');
    out.forEach((item, i) => {
      const li = el('li', 'he-coach-' + item.kind);
      if (!pro && i > 0) { li.classList.add('is-locked'); li.append(el('span', '', 'Locked insight')); li.setAttribute('aria-hidden', 'true'); }
      else li.textContent = item.text;
      list.append(li);
    });
    host.append(list);
    if (!pro && out.length > 1) { const p = el('p', 'he-unlock'); const a = el('a', '', `Unlock all ${out.length} insights with Professional →`); a.href = '/pro?plan=pro#plans'; p.append(a); host.append(p); }
    host.append(el('p', 'he-note', `From ${plural(n, 'trade')} in ${cur} over the last 90 days${other ? ` (${other} in other currencies not mixed in)` : ''}. Patterns describe your history; they are not predictions.`));
  }

  /* ================= 6. Trading costs ================= */
  function drawCosts() {
    const host = doc.getElementById('heCosts');
    if (!host) return;
    host.replaceChildren();
    if (journal.state === 'signed-out') { host.append(signInNote('to see what your trading costs.')); return; }
    if (journal.state !== 'synced') { host.append(el('p', 'he-muted', journal.state === 'unavailable' ? 'Journal sync is unavailable right now.' : 'Reading your journal…')); return; }
    const cost = t => { const f = num(t.fees), s = num(t.swap); return f === null && s === null ? null : {fees:Math.abs(f || 0), swap:s || 0}; };
    const between = (from, to) => journal.trades.filter(t => typeof t?.date === 'string' && t.date.slice(0, 10) >= from && t.date.slice(0, 10) < to);
    const today = shiftDay(dayKey(), 1), recent = between(shiftDay(today, -30), today), prior = between(shiftDay(today, -60), shiftDay(today, -30));
    const withCost = recent.filter(t => cost(t));
    if (!withCost.length) {
      host.append(el('p', 'he-muted', 'Record fees and swap on your journal trades to see where your trading money goes.'), link('/journal#fFees', 'Add costs in Journal →'));
      return;
    }
    const counts = new Map(); for (const t of withCost) { const c = (t.currency || 'USD').toUpperCase(); counts.set(c, (counts.get(c) || 0) + 1); }
    const cur = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const same = list => list.filter(t => cost(t) && (t.currency || 'USD').toUpperCase() === cur);
    const sum = list => same(list).reduce((a, t) => { const c = cost(t); a.fees += c.fees; a.swap += c.swap; return a; }, {fees:0, swap:0});
    const now = sum(recent), before = sum(prior);
    const paid = now.fees + Math.max(0, -now.swap), earned = Math.max(0, now.swap);
    const priorPaid = before.fees + Math.max(0, -before.swap);
    const head = el('div', 'he-mood-head'); head.append(el('strong', 'he-big he-money', money(paid, cur)), el('span', 'he-of', 'paid in 30 days'));
    const stats = el('dl', 'he-stats');
    const stat = (k, v) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); stats.append(d); };
    stat('Fees and commissions', money(now.fees, cur));
    stat('Swap and financing', (now.swap >= 0 ? '+' : '−') + money(Math.abs(now.swap), cur));
    stat('Per trade', money(paid / same(recent).length, cur));
    stat('Previous 30 days', priorPaid ? `${money(priorPaid, cur)} (${paid >= priorPaid ? '▲' : '▼'} ${Math.round(Math.abs(paid - priorPaid) / priorPaid * 100)}%)` : '—');
    const bySymbol = new Map(); for (const t of same(recent)) { const k = String(t.symbol || '?').toUpperCase(), c = cost(t); bySymbol.set(k, (bySymbol.get(k) || 0) + c.fees + Math.max(0, -c.swap)); }
    const top = [...bySymbol.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const list = el('ol', 'he-cost-list');
    for (const [k, v] of top) { const li = el('li'); li.append(el('span', '', k), el('b', '', money(v, cur))); list.append(li); }
    host.append(head, stats, el('p', 'he-mini-head', 'Most expensive instruments'), list,
      el('p', 'he-note', `Documented charges you recorded on ${same(recent).length} of ${recent.length} trades in the last 30 days${earned ? `; swap credits of ${money(earned, cur)} are shown separately` : ''}. Trades without costs are not estimated.`));
  }

  /* ================= 7. Market views summary ================= */
  function drawViews() {
    const host = doc.getElementById('heViews');
    if (!host) return;
    const views = root.FynxMarketViews?.list?.() || [];
    const today = dayKey();
    const active = views.filter(v => v.status === 'active');
    const due = active.filter(v => (v.reviewOn && v.reviewOn <= today) || (v.horizon && v.horizon <= today));
    const closed = views.filter(v => v.status === 'closed' && v.outcome);
    const hits = closed.filter(v => v.outcome.result === 'hit').length;
    host.replaceChildren();
    if (!views.length) {
      host.append(el('p', 'he-lead', 'Write down a market view before the outcome is known: your reasons, the evidence, and what would prove you wrong.'), el('p', 'he-muted', 'FYNX timestamps it, keeps every revision, flags it when a big release or your invalidation price hits, and grades it at the deadline.'), link('/views#new', 'Record your first view →'));
      return;
    }
    const stats = el('dl', 'he-stats');
    const stat = (k, v) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); stats.append(d); };
    stat('Active views', active.length); stat('Need review', due.length); stat('Graded', closed.length); stat('Hit rate', closed.length ? Math.round(hits / closed.length * 100) + '%' : '—');
    host.append(stats);
    if (due.length) { const ul = el('ul', 'he-due'); for (const v of due.slice(0, 3)) { const li = el('li'); const a = el('a', '', `${desk()?.short?.(v.market) || v.market} · ${v.title}`); a.href = '/views#' + encodeURIComponent(v.id); li.append(a); ul.append(li); } host.append(ul); }
    host.append(link('/views', 'Open Market views →'));
  }

  /* ================= helpers + wiring ================= */
  function link(href, text) { const p = el('p', 'he-links'); const a = el('a', '', text); a.href = href; p.append(a); return p; }
  function signInNote(text) { const p = el('p', 'he-muted'); const a = el('a', 'he-inline', 'Sign in'); a.href = '/auth/login?returnTo=%2Fhome.html'; p.append(a, doc.createTextNode(' ' + text)); return p; }
  function drawAll() { drawMood(); drawStreaks(); drawDiscipline(); drawCoach(); drawCosts(); drawViews(); }
  function init() {
    if (!doc.getElementById('heBand')) return;
    let waitTimer;
    function receiveJournal(snapshot) {
      clearTimeout(waitTimer);
      journal = {state: snapshot?.state || 'waiting', trades: Array.isArray(snapshot?.trades) ? snapshot.trades : []};
      if (journal.state === 'waiting') {
        // A blocked or slow account SDK can leave the module unable to emit a snapshot.
        waitTimer = setTimeout(() => receiveJournal({state:'unavailable'}), 15000);
      }
      drawStreaks(); drawDiscipline(); drawCoach(); drawCosts();
    }
    doc.addEventListener('fynx:home-journal', e => receiveJournal(e.detail));
    receiveJournal();
    doc.dispatchEvent?.(new CustomEvent('fynx:request-home-journal'));
    doc.addEventListener('fynx:desk-quotes', drawMood);
    doc.addEventListener('fynx:desk-state', () => { drawStreaks(); drawDiscipline(); });
    doc.addEventListener('fynx:community-poll', e => { poll = e.detail || {available:false}; drawMood(); });
    doc.addEventListener('fynx:market-views', drawViews);
    root.addEventListener('fynx:account-sync', () => { drawStreaks(); drawViews(); });
    root.FYNXPlan?.ready?.().then(s => { plan = {tier:s?.tier || 'guest', owner:!!s?.owner, known:true}; drawCoach(); }).catch(() => {});
    root.FYNXPlan?.onChange?.(() => { plan = {tier:root.FYNXPlan.tier, owner:root.FYNXPlan.owner, known:true}; drawCoach(); });
    drawAll(); drawLesson();
    setTimeout(loadHeadlines, 800);
    setInterval(() => { if (doc.visibilityState !== 'hidden') loadHeadlines(); }, 15 * 60000);
    window.addEventListener('fynx:news-updated', () => { if (doc.visibilityState !== 'hidden') loadHeadlines(); });
    // A new day resets the lesson and streak views for anyone who keeps the page open overnight.
    let shown = dayKey();
    setInterval(() => { if (dayKey() !== shown) { shown = dayKey(); drawLesson(); drawStreaks(); } }, 60000);
  }
  root.FynxHomeEdge = {streak, newsTone, coachInsights};
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(window);
