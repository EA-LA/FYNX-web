/* Market views page: record a view before the outcome is known, keep every revision,
 * watch for what could change it, grade it at the deadline and build a weekly report. */
(function (root) {
  'use strict';
  const doc = root.document, DAY = 86400000;
  const $ = id => doc.getElementById(id);
  const Store = () => root.FynxMarketViews;
  const SYMBOLS = [['AAPL','Apple'],['MSFT','Microsoft'],['NVDA','NVIDIA'],['AMZN','Amazon'],['GOOGL','Alphabet'],['META','Meta'],['TSLA','Tesla'],['JPM','JPMorgan Chase'],['V','Visa'],['WMT','Walmart'],['XOM','Exxon Mobil'],['JNJ','Johnson & Johnson'],['BRK-B','Berkshire Hathaway'],['AVGO','Broadcom'],['COST','Costco'],['NFLX','Netflix'],['AMD','AMD'],['DIS','Disney'],['KO','Coca-Cola'],['BAC','Bank of America'],['SPY','S&P 500 ETF'],['QQQ','Nasdaq 100 ETF'],['IWM','Russell 2000 ETF'],['DIA','Dow Jones ETF'],['VTI','US total market ETF'],['TLT','Long Treasury ETF'],['GLD','Gold ETF'],['XLF','Financials ETF'],['XLK','Technology ETF'],['XLE','Energy ETF'],['BTC-USD','Bitcoin'],['ETH-USD','Ethereum'],['SOL-USD','Solana'],['LTC-USD','Litecoin'],['EURUSD=X','EUR/USD'],['GBPUSD=X','GBP/USD'],['JPY=X','USD/JPY'],['AUDUSD=X','AUD/USD'],['CAD=X','USD/CAD'],['CHF=X','USD/CHF']];
  const NAME = new Map(SYMBOLS);
  const label = s => ({'EURUSD=X':'EUR/USD','GBPUSD=X':'GBP/USD','JPY=X':'USD/JPY','AUDUSD=X':'AUD/USD','CAD=X':'USD/CAD','CHF=X':'USD/CHF','BRK-B':'BRK.B'})[s] || s.replace('-USD', '');
  const CURRENCY_OF = s => s === 'EURUSD=X' ? ['EUR','USD'] : s === 'GBPUSD=X' ? ['GBP','USD'] : s === 'JPY=X' ? ['USD','JPY'] : s === 'AUDUSD=X' ? ['AUD','USD'] : s === 'CAD=X' ? ['USD','CAD'] : s === 'CHF=X' ? ['USD','CHF'] : ['USD'];
  const DIR = {up:'Higher', down:'Lower', range:'Range-bound (within ±1%)'};
  const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const fmtDay = key => key ? new Date(key + 'T12:00:00').toLocaleDateString(undefined, {weekday:'short', month:'short', day:'numeric'}) : '—';
  const fmtTime = t => new Date(t).toLocaleString(undefined, {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'});
  const price = v => v.toLocaleString(undefined, {maximumFractionDigits:v >= 10 ? 2 : 5});
  const pct = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
  function el(tag, cls, text) { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; }
  const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };

  /* ---------- live data ---------- */
  const endpoint = ['localhost','127.0.0.1'].includes(root.location?.hostname) ? '/api/research' : 'https://us-central1-fynx-c7a28.cloudfunctions.net/webResearchData';
  let quotes = {}, quotesAt = null, events = [];
  async function loadQuotes(symbols) {
    symbols = [...new Set(symbols)].filter(s => NAME.has(s)).slice(0, 40);
    if (!symbols.length) return;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(endpoint + '?' + new URLSearchParams({action:'quotes', symbols:symbols.join(',')}), {signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer', headers:{Accept:'application/json'}});
      if (!res.ok) throw new Error();
      const payload = await res.json(), now = Date.now();
      for (const s of symbols) { const q = payload?.quotes?.[s], at = Date.parse(q?.asOf); if (q?.symbol === s && Number.isFinite(q.price) && q.price > 0 && Number.isFinite(at) && now - at < 4 * DAY) quotes[s] = {price:q.price, asOf:new Date(at).toISOString(), source:String(q.source || '').slice(0, 60)}; }
      quotesAt = new Date().toISOString();
    } catch {} finally { clearTimeout(timer); }
  }
  async function loadEvents() {
    try { const data = await root.FynxCalendar?.load(false); if (Array.isArray(data?.list)) events = data.list.filter(e => e?.impact === 'high' && e.currency !== 'All' && Number.isFinite(Date.parse(e.time))); } catch {}
  }

  /* ---------- review logic ---------- */
  function reviewReasons(v) {
    if (v.status !== 'active') return [];
    const out = [], today = dayKey(), q = quotes[v.market];
    if (v.horizon && v.horizon <= today) out.push({kind:'grade', text:`Deadline reached (${fmtDay(v.horizon)}). Grade it against the latest price.`});
    if (v.invalidLevel && v.refPrice && q) {
      const below = v.invalidLevel < v.refPrice;
      if ((below && q.price <= v.invalidLevel) || (!below && q.price >= v.invalidLevel)) out.push({kind:'invalid', text:`Price ${price(q.price)} has crossed your invalidation level ${price(v.invalidLevel)}.`});
    }
    if (v.reviewOn && v.reviewOn <= today) out.push({kind:'review', text:`Review date reached (${fmtDay(v.reviewOn)}).`});
    const ccy = CURRENCY_OF(v.market), now = Date.now();
    const next = events.find(e => ccy.includes(e.currency) && Date.parse(e.time) > now && Date.parse(e.time) - now < DAY);
    if (next) out.push({kind:'event', text:`${next.currency} ${next.title} at ${fmtTime(Date.parse(next.time))} may affect this view. Check your assumptions first.`});
    return out;
  }
  function grade(v) {
    const q = quotes[v.market];
    if (!q || !v.refPrice) return null;
    const move = (q.price - v.refPrice) / v.refPrice * 100;
    const hit = v.direction === 'up' ? move > 0 : v.direction === 'down' ? move < 0 : Math.abs(move) <= 1;
    return {result:hit ? 'hit' : 'miss', price:q.price, at:q.asOf, movePct:Math.round(move * 100) / 100};
  }

  /* ---------- rendering ---------- */
  let filter = 'active', editing = null, status = '';
  function setStatus(text) { status = text; const s = $('mvStatus'); if (s) s.textContent = text; }
  function where() {
    const s = root.FynxAccountSync?.sync;
    if (s?.uid && s.ready) return 'account';
    if (s?.uid) return 'loading';
    return 'local';
  }
  function drawSyncNote() {
    const host = $('mvSync'); if (!host) return;
    host.replaceChildren();
    const w = where();
    if (w === 'account') {
      host.append(el('span', 'mv-dot is-on'), el('span', '', 'Saved to your FYNX account. Every save is timestamped by the server and also appears in My workspace.'));
      const n = Store().localCount();
      if (n) { const b = el('button', 'mv-text-btn', `Move ${n} view${n === 1 ? '' : 's'} from this browser into your account`); b.type = 'button'; b.addEventListener('click', async () => { b.disabled = true; try { const moved = await Store().moveLocalToAccount(); setStatus(`Moved ${moved} view${moved === 1 ? '' : 's'} into your account.`); } catch (e) { setStatus(e.message); b.disabled = false; } }); host.append(b); }
    } else if (w === 'loading') host.append(el('span', 'mv-dot'), el('span', '', 'Connecting to your account…'));
    else { host.append(el('span', 'mv-dot is-off'), el('span', '', 'Saved in this browser only. ')); const a = el('a', '', 'Sign in'); a.href = '/auth/login.html?returnTo=%2Fviews.html'; host.append(a, doc.createTextNode(' to timestamp views on the server and keep them on every device.')); }
  }
  function drawSummary(views) {
    const host = $('mvSummary'); if (!host) return;
    const active = views.filter(v => v.status === 'active'), due = active.filter(v => reviewReasons(v).length), graded = views.filter(v => v.status === 'closed' && v.outcome);
    const hits = graded.filter(v => v.outcome.result === 'hit').length, withdrawn = views.filter(v => v.status === 'withdrawn').length;
    host.replaceChildren();
    for (const [k, val] of [['Active', active.length], ['Need review', due.length], ['Graded', graded.length], ['Hit rate', graded.length ? Math.round(hits / graded.length * 100) + '%' : '—'], ['Withdrawn', withdrawn]]) {
      const d = el('div'); d.append(el('dt', '', k), el('dd', '', val)); host.append(d);
    }
  }
  function card(v) {
    const art = el('article', 'mv-card mv-' + v.status); art.id = v.id;
    const head = el('div', 'mv-card-head');
    head.append(el('span', 'mv-market', label(v.market)), el('span', 'mv-dir mv-dir-' + v.direction, DIR[v.direction]), el('span', 'mv-state', v.status === 'active' ? 'Active' : v.status === 'withdrawn' ? 'Withdrawn' : 'Graded'));
    art.append(head, el('h3', 'mv-title', v.title));
    if (v.question) art.append(el('p', 'mv-thesis', v.question));
    const facts = el('dl', 'mv-facts');
    const fact = (k, val) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', val)); facts.append(d); };
    fact('Recorded', v.createdAt ? fmtTime(v.createdAt) : '—');
    fact('Price then', v.refPrice ? price(v.refPrice) : '—');
    const q = quotes[v.market];
    if (q && v.refPrice && v.status === 'active') { const m = (q.price - v.refPrice) / v.refPrice * 100; const dd = el('dd', m > 0 ? 'terminal-up' : m < 0 ? 'terminal-down' : '', `${price(q.price)} (${pct(m)})`); const d = el('div'); d.append(el('dt', '', 'Price now'), dd); facts.append(d); }
    fact('Deadline', fmtDay(v.horizon));
    fact('Wrong if', v.invalidLevel ? `${v.invalidLevel < (v.refPrice || 0) ? 'below' : 'above'} ${price(v.invalidLevel)}` : (v.nextCheck ? 'see condition' : '—'));
    art.append(facts);
    if (v.outcome) {
      const o = el('p', 'mv-outcome mv-' + v.outcome.result);
      o.textContent = `${v.outcome.result === 'hit' ? 'Hit' : 'Missed'} · ${pct(v.outcome.movePct)} from ${price(v.refPrice)} to ${price(v.outcome.price)} · graded ${fmtTime(Date.parse(v.outcome.at) || Date.now())}${v.horizon && v.outcome.at.slice(0, 10) > v.horizon ? ' (after the deadline)' : ''}`;
      art.append(o);
    }
    const reasons = reviewReasons(v);
    if (reasons.length) { const ul = el('ul', 'mv-reasons'); for (const r of reasons) ul.append(el('li', 'mv-reason-' + r.kind, r.text)); art.append(ul); }
    const details = el('details', 'mv-details'); details.append(el('summary', '', 'Evidence, conditions and history'));
    for (const [k, val] of [['Evidence', v.evidence], ['What argues against it', v.counterEvidence], ['What would change my mind', v.nextCheck]]) if (val) { details.append(el('h4', '', k), el('p', 'mv-pre', val)); }
    if (v.sourceURL) { const a = el('a', '', 'Source ↗'); a.href = v.sourceURL; a.target = '_blank'; a.rel = 'noopener noreferrer'; details.append(a); }
    const hist = el('ol', 'mv-history');
    for (const r of v.revisions.slice().reverse()) hist.append(el('li', '', `${fmtTime(r.at)} · ${r.note || 'Updated'}${r.fields.length ? ' (' + r.fields.join(', ') + ')' : ''}`));
    if (v.serverUpdatedAt) hist.append(el('li', 'mv-server', `Last saved to your account at ${fmtTime(v.serverUpdatedAt)} (server time, revision ${v.serverRevision})`));
    details.append(el('h4', '', 'History'), hist); art.append(details);
    const actions = el('div', 'mv-actions');
    const btn = (label, fn, cls = '') => { const b = el('button', 'mv-btn ' + cls, label); b.type = 'button'; b.addEventListener('click', fn); actions.append(b); };
    if (v.status === 'active') {
      btn('Revise', () => openEditor(v));
      // Grading waits for the deadline, so the record reflects the horizon that was stated up front.
      if (v.horizon && v.horizon <= dayKey() && quotes[v.market] && v.refPrice) btn('Grade with latest price', () => finish(v, 'closed'), 'is-primary');
      btn('Withdraw', () => {
        const form = el('form', 'mv-withdraw'), label = el('label', '', 'Why are you withdrawing it? (kept in its history)'), input = el('input');
        input.maxLength = 400; input.id = 'mvWhy-' + v.id; label.htmlFor = input.id;
        const ok = el('button', 'mv-btn is-primary', 'Withdraw view'), no = el('button', 'mv-btn', 'Keep it');
        ok.type = 'submit'; no.type = 'button'; no.addEventListener('click', drawList);
        form.addEventListener('submit', e => { e.preventDefault(); finish(v, 'withdrawn', input.value); });
        form.append(label, input, ok, no); actions.replaceWith(form); input.focus();
      });
    }
    art.append(actions);
    return art;
  }
  function drawList() {
    const views = Store()?.list?.() || [];
    drawSummary(views); drawSyncNote();
    const host = $('mvList'); if (!host) return;
    host.replaceChildren();
    for (const b of doc.querySelectorAll('[data-mv-filter]')) b.setAttribute('aria-pressed', String(b.dataset.mvFilter === filter));
    const shown = views.filter(v => filter === 'all' || (filter === 'review' ? reviewReasons(v).length : v.status === filter));
    if (!shown.length) { host.append(el('p', 'mv-empty', filter === 'active' ? 'No active views. Record one before the outcome is known.' : filter === 'review' ? 'Nothing needs review right now.' : 'Nothing here yet.')); return; }
    for (const v of shown) host.append(card(v));
    if (location.hash.length > 1) { const target = doc.getElementById(decodeURIComponent(location.hash.slice(1))); if (target?.classList.contains('mv-card')) { target.classList.add('is-target'); target.scrollIntoView({block:'center'}); } }
  }

  /* ---------- editor ---------- */
  const FIELDS = ['title','market','direction','question','evidence','counterEvidence','nextCheck','sourceURL','horizon','reviewOn','invalidLevel'];
  const LABELS = {title:'title',market:'market',direction:'direction',question:'reasoning',evidence:'evidence',counterEvidence:'counter-evidence',nextCheck:'conditions',sourceURL:'source',horizon:'deadline',reviewOn:'review date',invalidLevel:'invalidation level'};
  function openEditor(v = null) {
    editing = v; const f = $('mvForm'); if (!f) return;
    f.reset(); $('mvFormError').textContent = '';
    $('mvEditorTitle').textContent = v ? 'Revise view' : 'Record a market view';
    $('mvRevisionRow').hidden = !v;
    const set = (k, val) => { const input = f.elements[k]; if (input) input.value = val ?? ''; };
    if (v) for (const k of FIELDS) set(k, v[k]);
    else { set('market', 'SPY'); set('direction', 'up'); set('horizon', dayKey(Date.now() + 7 * DAY)); set('reviewOn', dayKey(Date.now() + 2 * DAY)); }
    f.elements.market.disabled = !!v; f.elements.direction.disabled = !!v;
    $('mvEditor').hidden = false; f.elements.title.focus();
    $('mvEditor').scrollIntoView({block:'start', behavior:'smooth'});
  }
  function closeEditor() { $('mvEditor').hidden = true; editing = null; }
  async function submit(e) {
    e.preventDefault();
    const f = $('mvForm'), err = $('mvFormError'), get = k => f.elements[k]?.value ?? '';
    const data = Object.fromEntries(FIELDS.map(k => [k, get(k)]));
    data.invalidLevel = data.invalidLevel.trim() ? num(data.invalidLevel) : null;
    const today = dayKey();
    if (!data.title.trim()) return void (err.textContent = 'Give the view a short title.');
    if (!data.question.trim()) return void (err.textContent = 'Write the reasoning behind the view.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.horizon) || data.horizon <= today && !editing) return void (err.textContent = 'Choose a deadline after today.');
    if (data.invalidLevel !== null && !(data.invalidLevel > 0)) return void (err.textContent = 'The invalidation level must be a positive price.');
    if (data.sourceURL && !/^https:\/\//.test(data.sourceURL.trim())) return void (err.textContent = 'Source links must start with https://');
    const btn = $('mvSave'); btn.disabled = true; err.textContent = '';
    try {
      let view;
      if (editing) {
        const changed = FIELDS.filter(k => String(editing[k] ?? '') !== String(data[k] ?? '') && !['market','direction'].includes(k));
        if (!changed.length) { closeEditor(); return; }
        view = {...editing, ...Object.fromEntries(changed.map(k => [k, data[k]])), revisions:[...editing.revisions, {at:Date.now(), note:get('revisionNote').trim().slice(0, 500) || 'Revised', fields:changed.map(k => LABELS[k])}]};
      } else {
        await loadQuotes([data.market]);
        const q = quotes[data.market];
        if (!q) { err.textContent = 'A live price for this market is needed to record the starting point. Try again in a moment.'; return; }
        view = {id:Store().newId(), ...data, status:'active', createdAt:Date.now(), refPrice:q.price, refAt:q.asOf, outcome:null, revisions:[{at:Date.now(), note:`Recorded at ${price(q.price)}`, fields:[]}]};
      }
      const saved = await Store().save(view);
      closeEditor(); setStatus(saved === 'account' ? 'Saved to your account.' : 'Saved in this browser.');
      filter = 'active'; drawList();
    } catch (error) { err.textContent = error.message || 'The view could not be saved.'; }
    finally { btn.disabled = false; }
  }
  async function finish(v, next, why = '') {
    let note = '', outcome = null;
    if (next === 'closed') { outcome = grade(v); if (!outcome) return setStatus('A live price is needed to grade this view.'); note = `Graded ${outcome.result === 'hit' ? 'hit' : 'miss'} at ${price(outcome.price)} (${pct(outcome.movePct)})`; }
    else note = 'Withdrawn' + (why.trim() ? ': ' + why.trim().slice(0, 400) : '');
    try { await Store().save({...v, status:next, outcome, revisions:[...v.revisions, {at:Date.now(), note, fields:['status']}]}); setStatus(note + '.'); drawList(); }
    catch (error) { setStatus(error.message || 'Could not save.'); }
  }

  /* ---------- weekly report ---------- */
  function report() {
    const views = Store().list(), now = Date.now(), since = now - 7 * DAY;
    const lines = [`# Market views report — week ending ${new Date().toLocaleDateString(undefined, {month:'long', day:'numeric', year:'numeric'})}`, ''];
    const active = views.filter(v => v.status === 'active'), graded = views.filter(v => v.status === 'closed' && v.outcome && Date.parse(v.outcome.at) >= since);
    const withdrawn = views.filter(v => v.status === 'withdrawn' && v.revisions.some(r => r.at >= since && r.fields.includes('status')));
    const changed = views.filter(v => v.revisions.some(r => r.at >= since && !r.fields.includes('status') && r.fields.length));
    const created = views.filter(v => v.createdAt >= since);
    lines.push(`- New views: ${created.length}`, `- Active: ${active.length}`, `- Revised this week: ${changed.length}`, `- Withdrawn this week: ${withdrawn.length}`, `- Graded this week: ${graded.length}${graded.length ? ` (${graded.filter(v => v.outcome.result === 'hit').length} hit)` : ''}`, '');
    if (active.length) { lines.push('## Active views'); for (const v of active) lines.push(`- **${label(v.market)} · ${DIR[v.direction]}** — ${v.title}. Recorded ${fmtTime(v.createdAt)} at ${v.refPrice ? price(v.refPrice) : '—'}; deadline ${fmtDay(v.horizon)}${v.invalidLevel ? `; wrong if price crosses ${price(v.invalidLevel)}` : ''}.`); lines.push(''); }
    if (changed.length) { lines.push('## What changed'); for (const v of changed) for (const r of v.revisions.filter(r => r.at >= since && r.fields.length && !r.fields.includes('status'))) lines.push(`- ${label(v.market)} — ${v.title}: ${r.note} (${r.fields.join(', ')}), ${fmtTime(r.at)}.`); lines.push(''); }
    if (graded.length) { lines.push('## Results'); for (const v of graded) lines.push(`- ${label(v.market)} — ${v.title}: **${v.outcome.result === 'hit' ? 'Hit' : 'Missed'}**, ${pct(v.outcome.movePct)} (${price(v.refPrice)} → ${price(v.outcome.price)}).`); lines.push(''); }
    if (withdrawn.length) { lines.push('## Withdrawn'); for (const v of withdrawn) lines.push(`- ${label(v.market)} — ${v.title}: ${v.revisions.filter(r => r.fields.includes('status')).pop()?.note || 'Withdrawn'}.`); lines.push(''); }
    const all = views.filter(v => v.outcome); if (all.length) lines.push(`All-time: ${all.filter(v => v.outcome.result === 'hit').length} of ${all.length} graded views hit. Withdrawn views are listed, not hidden.`, '');
    lines.push('_Prices are indicative quotes at the time each view was recorded and graded. Produced with FYNX Market views._');
    return lines.join('\n');
  }
  function drawReport() {
    const out = $('mvReportText'); if (!out) return;
    out.value = report(); $('mvReport').hidden = false; out.focus();
  }

  /* ---------- wiring ---------- */
  function fillSymbols() {
    const select = $('mvMarket'); if (!select) return;
    for (const [s, n] of SYMBOLS) select.append(new Option(`${label(s)} · ${n}`, s));
  }
  let lastFetch = 0;
  async function refreshData(force) {
    const views = Store()?.list?.() || [];
    if (force === true || Date.now() - lastFetch > 60000 || views.some(v => v.status === 'active' && !quotes[v.market])) {
      lastFetch = Date.now();
      await Promise.all([loadQuotes(views.filter(v => v.status === 'active').map(v => v.market)), loadEvents()]);
    }
    drawList();
    const note = $('mvQuoteNote'); if (note) note.textContent = quotesAt ? `Prices updated ${fmtTime(quotesAt)} · indicative quotes` : '';
  }
  function init() {
    if (!$('mvList')) return;
    fillSymbols();
    $('mvNew')?.addEventListener('click', () => openEditor());
    $('mvCancel')?.addEventListener('click', closeEditor);
    $('mvForm')?.addEventListener('submit', submit);
    $('mvReportBtn')?.addEventListener('click', drawReport);
    $('mvCopy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText($('mvReportText').value); setStatus('Report copied.'); } catch { $('mvReportText').select(); setStatus('Press Ctrl+C or Cmd+C to copy the selected report.'); } });
    $('mvDownload')?.addEventListener('click', () => { const blob = new Blob([$('mvReportText').value], {type:'text/markdown'}); const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `fynx-market-views-${dayKey()}.md`; doc.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
    for (const b of doc.querySelectorAll('[data-mv-filter]')) b.addEventListener('click', () => { filter = b.dataset.mvFilter; drawList(); });
    doc.addEventListener('fynx:market-views', () => refreshData());
    drawList(); refreshData(true);
    if (location.hash === '#new') openEditor();
    setInterval(() => { if (!doc.hidden) refreshData(true); }, 120000);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(window);
