/* Home side rails: "Your desk" (personal) and "Market pulse" (live market context).
 * Every figure comes from the same public sources the site already uses:
 * webResearchData quotes, the published economic calendar, the FYNX glossary,
 * and the signed-in journal (via home-journal.js). Personal settings stay in this browser. */
(function (root) {
  'use strict';
  const doc = root.document;
  const STORE = 'fynx.homeDesk.v1';
  const MAX_WATCH = 8;
  const QUOTE_MS = 15 * 60000;
  const DAY = 86400000;
  const SYMBOLS = Object.freeze([
    ['AAPL','Apple','Stocks'],['MSFT','Microsoft','Stocks'],['NVDA','NVIDIA','Stocks'],['AMZN','Amazon','Stocks'],['GOOGL','Alphabet','Stocks'],
    ['META','Meta','Stocks'],['TSLA','Tesla','Stocks'],['JPM','JPMorgan Chase','Stocks'],['V','Visa','Stocks'],['WMT','Walmart','Stocks'],
    ['XOM','Exxon Mobil','Stocks'],['JNJ','Johnson & Johnson','Stocks'],['BRK-B','Berkshire Hathaway','Stocks'],['AVGO','Broadcom','Stocks'],
    ['COST','Costco','Stocks'],['NFLX','Netflix','Stocks'],['AMD','AMD','Stocks'],['DIS','Disney','Stocks'],['KO','Coca-Cola','Stocks'],
    ['BAC','Bank of America','Stocks'],['SPY','S&P 500 ETF','ETFs'],['QQQ','Nasdaq 100 ETF','ETFs'],['IWM','Russell 2000 ETF','ETFs'],
    ['DIA','Dow Jones ETF','ETFs'],['VTI','US total market ETF','ETFs'],['TLT','Long Treasury ETF','ETFs'],['GLD','Gold ETF','ETFs'],
    ['XLF','Financials ETF','ETFs'],['XLK','Technology ETF','ETFs'],['XLE','Energy ETF','ETFs'],['BTC-USD','Bitcoin','Crypto'],
    ['ETH-USD','Ethereum','Crypto'],['SOL-USD','Solana','Crypto'],['LTC-USD','Litecoin','Crypto'],['EURUSD=X','Euro / US dollar','FX'],
    ['GBPUSD=X','Pound / US dollar','FX'],['JPY=X','US dollar / yen','FX'],['AUDUSD=X','Australian / US dollar','FX'],
    ['CAD=X','US dollar / Canadian dollar','FX'],['CHF=X','US dollar / Swiss franc','FX']
  ].map(([symbol,name,group]) => Object.freeze({symbol,name,group})));
  const BY_SYMBOL = new Map(SYMBOLS.map(item => [item.symbol,item]));
  const SHORT = {'BTC-USD':'BTC','ETH-USD':'ETH','SOL-USD':'SOL','LTC-USD':'LTC','EURUSD=X':'EUR/USD','GBPUSD=X':'GBP/USD','JPY=X':'USD/JPY','AUDUSD=X':'AUD/USD','CAD=X':'USD/CAD','CHF=X':'USD/CHF','BRK-B':'BRK.B'};
  const short = symbol => SHORT[symbol] || symbol;
  // Cross-asset risk tone: +1 means "rising = risk appetite", −1 means "rising = caution".
  const TONE = Object.freeze([
    ['SPY',1,'US large caps'],['QQQ',1,'Nasdaq 100'],['IWM',1,'Small caps'],['XLF',1,'Financials'],['XLK',1,'Technology'],
    ['BTC-USD',1,'Bitcoin'],['JPY=X',1,'USD vs yen'],['TLT',-1,'Long Treasuries'],['GLD',-1,'Gold']
  ].map(([symbol,direction,label]) => Object.freeze({symbol,direction,label})));
  const DEFAULT_CHECKLIST = ['Checked today\'s high-impact events','Stop-loss set before entry','Risk at or under my per-trade limit','Setup matches my written plan','Not trading to win back a loss'];
  const CURRENCIES = ['USD','EUR','GBP','JPY','AUD','CAD','CHF'];

  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const num = value => { const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(/,/g,'')); return Number.isFinite(n) ? n : null; };
  const localDay = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  function el(tag, cls, text) { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; }
  function money(value, currency) {
    try { return value.toLocaleString(undefined,{style:'currency',currency,maximumFractionDigits:currency === 'JPY' ? 0 : 2}); }
    catch { return currency + ' ' + value.toFixed(2); }
  }
  function price(value) {
    const abs = Math.abs(value);
    const digits = abs >= 1000 ? 2 : abs >= 10 ? 2 : abs >= 1 ? 4 : 5;
    return value.toLocaleString(undefined,{minimumFractionDigits:Math.min(digits,2),maximumFractionDigits:digits});
  }
  const pct = value => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(2) + '%';
  const moveClass = value => value > 0 ? 'terminal-up' : value < 0 ? 'terminal-down' : '';
  const clock = t => new Date(t).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});

  /* ---------- saved settings (this browser only) ---------- */
  function defaults() {
    return {watch:['AAPL','NVDA','SPY','BTC-USD','EURUSD=X'], alerts:{}, risk:{account:'',currency:'USD',dailyPct:'2',tradePct:'0.5'},
      checklist:{items:DEFAULT_CHECKLIST.slice(),day:'',done:[],history:[],since:localDay()}, size:{entry:'',stop:''}};
  }
  function loadState() {
    try { return parseState(JSON.parse(root.localStorage.getItem(STORE) || 'null')); } catch { return defaults(); }
  }
  function parseState(saved) {
    const base = defaults();
    try {
      if (!saved || typeof saved !== 'object') return base;
      const watch = Array.isArray(saved.watch) ? [...new Set(saved.watch.filter(s => BY_SYMBOL.has(s)))].slice(0,MAX_WATCH) : base.watch;
      const alerts = {};
      for (const [symbol,alert] of Object.entries(saved.alerts || {})) if (BY_SYMBOL.has(symbol) && finite(alert?.level) && alert.level > 0 && ['above','below'].includes(alert.direction)) alerts[symbol] = {level:alert.level,direction:alert.direction,hitAt:typeof alert.hitAt === 'string' ? alert.hitAt : null};
      const risk = {...base.risk, ...(saved.risk && typeof saved.risk === 'object' ? saved.risk : {})};
      if (!CURRENCIES.includes(risk.currency)) risk.currency = 'USD';
      for (const key of ['account','dailyPct','tradePct']) risk[key] = typeof risk[key] === 'string' ? risk[key].slice(0,20) : '';
      const items = Array.isArray(saved.checklist?.items) ? saved.checklist.items.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0,90)).slice(0,10) : base.checklist.items;
      const checklist = {items, day:typeof saved.checklist?.day === 'string' ? saved.checklist.day : '', done:Array.isArray(saved.checklist?.done) ? saved.checklist.done.filter(i => Number.isInteger(i) && i >= 0 && i < items.length) : []};
      checklist.history = Array.isArray(saved.checklist?.history) ? saved.checklist.history.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(-120) : [];
      checklist.since = typeof saved.checklist?.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.checklist.since) ? saved.checklist.since : localDay();
      const size = {entry:typeof saved.size?.entry === 'string' ? saved.size.entry.slice(0,20) : '', stop:typeof saved.size?.stop === 'string' ? saved.size.stop.slice(0,20) : ''};
      return {watch, alerts, risk, checklist, size};
    } catch { return base; }
  }
  const state = loadState();
  let saveNote = '';
  // Safari refuses localStorage writes once the site's other saved data fills its quota.
  // IndexedDB has far more room, so it keeps a copy and takes over when localStorage refuses.
  const idb = {
    db:null,
    open() {
      if (this.db) return this.db;
      this.db = new Promise((resolve, reject) => {
        try {
          const req = root.indexedDB.open('fynx-home-desk', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('kv');
          req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
        } catch (error) { reject(error); }
      });
      return this.db;
    },
    async get(key) { const db = await this.open(); return new Promise((resolve, reject) => { const r = db.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); },
    async set(key, value) { const db = await this.open(); return new Promise((resolve, reject) => { const t = db.transaction('kv','readwrite'); t.objectStore('kv').put(value, key); t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); }); }
  };
  // Writes wait until the saved copies are compared, so defaults never overwrite a newer copy.
  let restored = false, pendingSave = false;
  function save() {
    if (!restored) { pendingSave = true; return; }
    const json = JSON.stringify({...state, savedAt:Date.now()});
    let local = true;
    try { root.localStorage.setItem(STORE, json); } catch { local = false; }
    saveNote = '';
    idb.set(STORE, json).catch(() => { if (!local) { saveNote = 'Your browser blocked saving. Changes last until you close this page.'; drawWatchlist(); } });
  }
  async function restoreFromIndexedDB() {
    // Picks whichever copy was saved last, e.g. after Safari refused a localStorage write.
    const stamp = json => { try { const v = JSON.parse(json)?.savedAt; return Number.isFinite(v) ? v : 0; } catch { return -1; } };
    let local = null;
    try { local = root.localStorage.getItem(STORE); } catch {}
    try {
      const stored = await idb.get(STORE);
      if (typeof stored === 'string' && stamp(stored) > (local ? stamp(local) : -1)) {
        Object.assign(state, parseState(JSON.parse(stored)));
        restored = true; pendingSave = false;
        syncInputs(); drawWatchlist(); drawRisk(); drawChecklist(); drawEvents(); loadQuotes();
      }
    } catch {}
    restored = true;
    if (pendingSave) { pendingSave = false; save(); }
  }

  /* ---------- live quotes ---------- */
  const endpoint = ['localhost','127.0.0.1'].includes(root.location?.hostname) ? '/api/research' : 'https://us-central1-fynx-c7a28.cloudfunctions.net/webResearchData';
  const quotes = {data:{}, fetchedAt:null, status:'loading', message:''};
  let quoteTimer = null, quoteInflight = null;
  function validQuote(q, symbol, now) {
    const asOf = Date.parse(q?.asOf);
    if (!q || q.symbol !== symbol || !finite(q.price) || q.price <= 0 || !Number.isFinite(asOf) || asOf > now + 300000 || now - asOf > 4 * DAY) return null;
    return {symbol, price:q.price, changePercent:finite(q.changePercent) ? q.changePercent : null, asOf:new Date(asOf).toISOString(),
      source:typeof q.source === 'string' ? q.source.slice(0,80) : '', basis:typeof q.basis === 'string' ? q.basis.slice(0,120) : '', delayed:q.delayed === true};
  }
  const QUOTE_CACHE = 'fynx.homeDesk.quotes.v1';
  // The watchlist and risk tone load first; the rest of the market map follows in a second request.
  function primarySymbols() { return [...new Set([...state.watch, ...TONE.map(t => t.symbol)])]; }
  function secondarySymbols() { const first = new Set(primarySymbols()); return SYMBOLS.map(item => item.symbol).filter(symbol => !first.has(symbol)); }
  function restoreQuotes() {
    // Paint immediately from the last quotes this browser received, clearly dated, while live prices load.
    try {
      const saved = JSON.parse(root.localStorage.getItem(QUOTE_CACHE) || 'null'), now = Date.now();
      if (!saved || typeof saved.data !== 'object' || !Number.isFinite(Date.parse(saved.fetchedAt))) return;
      const data = {};
      for (const [symbol, q] of Object.entries(saved.data)) if (BY_SYMBOL.has(symbol)) { const v = validQuote(q, symbol, now); if (v) data[symbol] = v; }
      if (!Object.keys(data).length) return;
      quotes.data = data; quotes.fetchedAt = saved.fetchedAt; quotes.status = 'cached';
      quotes.message = 'Showing quotes saved at ' + clock(saved.fetchedAt) + ' while live prices load.';
    } catch {}
  }
  function storeQuotes() { try { root.localStorage.setItem(QUOTE_CACHE, JSON.stringify({fetchedAt:quotes.fetchedAt, data:quotes.data})); } catch {} }
  async function fetchQuotes(symbols) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(endpoint + '?' + new URLSearchParams({action:'quotes',symbols:symbols.join(',')}), {signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'application/json'}});
      if (!res.ok) throw new Error('unavailable');
      const raw = await res.text();
      if (raw.length > 2000000) throw new Error('too large');
      const payload = JSON.parse(raw), now = Date.now(), next = {};
      for (const symbol of symbols) { const q = validQuote(payload?.quotes?.[symbol], symbol, now); if (q) next[symbol] = q; }
      return next;
    } finally { clearTimeout(timer); }
  }
  function afterQuotes() {
    checkAlerts(); if (!editingWatch) drawWatchlist(); drawTone(); drawSize(); drawMap(); drawNews();
    try { doc.dispatchEvent(new CustomEvent('fynx:desk-quotes', {detail:{status:quotes.status}})); } catch {}
    emitDesk();
  }
  async function loadQuotes() {
    if (quoteInflight) return quoteInflight;
    quoteInflight = (async () => {
      let received = 0;
      for (const symbols of [primarySymbols(), secondarySymbols()]) {
        if (!symbols.length) continue;
        try {
          const next = await fetchQuotes(symbols);
          received += Object.keys(next).length;
          if (Object.keys(next).length) { quotes.data = {...quotes.data, ...next}; quotes.fetchedAt = new Date().toISOString(); quotes.status = 'fresh'; quotes.message = ''; }
        } catch {}
        afterQuotes();
      }
      if (!received) {
        quotes.status = Object.keys(quotes.data).length ? 'stale' : 'unavailable';
        quotes.message = quotes.status === 'stale' ? 'Refresh failed. Showing the last quotes received at ' + clock(quotes.fetchedAt) + '.' : 'Live quotes are unavailable right now. They retry every minute.';
        afterQuotes();
      } else storeQuotes();
      quoteInflight = null;
    })();
    return quoteInflight;
  }
  function scheduleQuotes() {
    clearInterval(quoteTimer);
    quoteTimer = setInterval(() => { if (doc.visibilityState !== 'hidden') loadQuotes(); }, QUOTE_MS);
  }

  /* ---------- watchlist + price alerts ---------- */
  let editingWatch = false, alertMessage = '';
  function checkAlerts() {
    let changed = false;
    for (const [symbol,alert] of Object.entries(state.alerts)) {
      const q = quotes.data[symbol];
      if (!q || alert.hitAt) continue;
      if ((alert.direction === 'above' && q.price >= alert.level) || (alert.direction === 'below' && q.price <= alert.level)) {
        alert.hitAt = q.asOf; changed = true;
        alertMessage = `${short(symbol)} reached your alert at ${price(alert.level)}.`;
        try { if (root.Notification?.permission === 'granted') new root.Notification('FYNX price alert', {body:alertMessage, tag:'fynx-desk-' + symbol}); } catch {}
      }
    }
    if (changed) save();
  }
  function setAlert(symbol, value) {
    const raw = String(value ?? '').trim(), q = quotes.data[symbol];
    if (!raw) { delete state.alerts[symbol]; save(); return 'Alert removed.'; }
    // Only a deliberately empty field removes an alert; reject partial or ambiguous numbers.
    const level = /^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(raw) ? Number(raw.replace(/,/g,'')) : NaN;
    if (!Number.isFinite(level) || level <= 0) return 'Enter a valid positive alert price, or clear the field to remove the alert.';
    if (!q) return 'Wait for a live quote before setting an alert.';
    state.alerts[symbol] = {level, direction:level >= q.price ? 'above' : 'below', hitAt:null};
    save();
    return `Alert set: ${short(symbol)} ${level >= q.price ? 'rises to' : 'falls to'} ${price(level)}.`;
  }
  function drawWatchlist() {
    const host = doc.getElementById('hdWatchlist');
    if (!host) return;
    const toggle = doc.getElementById('hdWatchEdit');
    if (toggle) { toggle.textContent = editingWatch ? 'Done' : 'Edit'; toggle.setAttribute('aria-expanded', String(editingWatch)); }
    host.replaceChildren();
    const list = el('ul','hd-watch');
    if (!state.watch.length) list.append(el('li','hd-empty','Add up to 8 instruments to follow them here.'));
    for (const symbol of state.watch) {
      const item = BY_SYMBOL.get(symbol), q = quotes.data[symbol], alert = state.alerts[symbol];
      const li = el('li','hd-watch-row' + (alert?.hitAt ? ' is-hit' : ''));
      const name = el('div','hd-watch-name'); name.append(el('b','',short(symbol)), el('small','',item.name));
      const fig = el('div','hd-watch-fig');
      if (q) {
        fig.append(el('span','hd-price',price(q.price)));
        fig.append(el('small',moveClass(q.changePercent),q.changePercent === null ? '—' : pct(q.changePercent)));
        li.title = `${item.name} · ${q.source || 'Source'} · as of ${new Date(q.asOf).toLocaleString()}${q.basis ? ' · ' + q.basis : ''}${q.delayed ? ' · delayed' : ''}`;
      } else fig.append(el('span','hd-muted',quotes.status === 'loading' ? 'Loading…' : 'Unavailable'));
      li.append(name, fig);
      if (alert && !editingWatch) {
        const tag = el('div','hd-alert-tag' + (alert.hitAt ? ' is-hit' : ''), (alert.hitAt ? 'Alert hit · ' : 'Alert ') + (alert.direction === 'above' ? '≥ ' : '≤ ') + price(alert.level));
        li.append(tag);
      }
      if (editingWatch) {
        const tools = el('div','hd-watch-tools');
        const label = el('label','hd-sr','Price alert for ' + short(symbol));
        const input = el('input'); input.type = 'text'; input.inputMode = 'decimal'; input.placeholder = 'Alert price'; input.value = alert ? String(alert.level) : '';
        const id = 'hdAlert-' + symbol.replace(/[^A-Za-z0-9]/g,''); input.id = id; label.htmlFor = id;
        const set = el('button','hd-mini','Set'); set.type = 'button';
        set.addEventListener('click', () => { alertMessage = setAlert(symbol, input.value); drawWatchlist(); });
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); set.click(); } });
        const remove = el('button','hd-mini hd-remove','×'); remove.type = 'button'; remove.setAttribute('aria-label','Remove ' + short(symbol));
        remove.addEventListener('click', () => { state.watch = state.watch.filter(s => s !== symbol); delete state.alerts[symbol]; save(); drawWatchlist(); drawEvents(); drawNews(); doc.getElementById('hdWatchAdd')?.focus(); });
        tools.append(label, input, set, remove); li.append(tools);
      }
      list.append(li);
    }
    host.append(list);
    if (editingWatch) {
      const add = el('div','hd-watch-add');
      const label = el('label','hd-sr','Add an instrument'); label.htmlFor = 'hdWatchAdd';
      const select = el('select'); select.id = 'hdWatchAdd';
      select.append(new Option(state.watch.length >= MAX_WATCH ? 'Watchlist is full (8)' : 'Add an instrument…',''));
      for (const group of ['Stocks','ETFs','Crypto','FX']) {
        const og = doc.createElement('optgroup'); og.label = group;
        for (const item of SYMBOLS) if (item.group === group && !state.watch.includes(item.symbol)) og.append(new Option(short(item.symbol) + ' · ' + item.name, item.symbol));
        select.append(og);
      }
      select.disabled = state.watch.length >= MAX_WATCH;
      select.addEventListener('change', () => {
        if (!select.value || state.watch.length >= MAX_WATCH) return;
        state.watch.push(select.value); save(); drawWatchlist(); drawEvents(); drawNews(); loadQuotes();
        doc.getElementById('hdWatchAdd')?.focus();
      });
      add.append(label, select); host.append(add);
      if (root.Notification && root.Notification.permission === 'default' && Object.keys(state.alerts).length) {
        const ask = el('button','hd-link-btn','Also notify me in this browser'); ask.type = 'button';
        ask.addEventListener('click', async () => { try { await root.Notification.requestPermission(); } catch {} drawWatchlist(); });
        host.append(ask);
      }
    }
    const note = el('p','hd-note');
    note.setAttribute('role','status');
    const parts = [];
    if (alertMessage) parts.push(alertMessage);
    if (quotes.message) parts.push(quotes.message);
    else if (quotes.fetchedAt) parts.push('Updated ' + clock(quotes.fetchedAt) + ' · indicative, refreshes every 15 minutes');
    if (saveNote) parts.push(saveNote);
    note.textContent = parts.join(' ');
    host.append(note);
  }

  /* ---------- risk plan (uses the signed-in journal when available) ---------- */
  const journal = {state:'waiting', trades:[]};
  function riskNumbers() {
    const account = num(state.risk.account), daily = num(state.risk.dailyPct), trade = num(state.risk.tradePct);
    if (account === null || account <= 0) return null;
    const dailyLimit = daily !== null && daily > 0 && daily <= 100 ? account * daily / 100 : null;
    const perTrade = trade !== null && trade > 0 && trade <= 100 ? account * trade / 100 : null;
    return {account, dailyLimit, perTrade};
  }
  function todayJournal() {
    if (journal.state !== 'synced') return null;
    const today = localDay(), rows = journal.trades.filter(t => typeof t?.date === 'string' && t.date.slice(0,10) === today);
    let pl = 0, counted = 0, otherCurrency = 0, missing = 0;
    for (const t of rows) {
      const value = num(t.pl ?? t.pnl), code = typeof t.currency === 'string' ? t.currency.trim().toUpperCase() : '';
      if (value === null) { missing++; continue; }
      if (code && code !== state.risk.currency) { otherCurrency++; continue; }
      if (!code) { missing++; continue; }
      pl += value; counted++;
    }
    return {pl, counted, total:rows.length, otherCurrency, missing};
  }
  function drawRisk() {
    const out = doc.getElementById('hdRiskOut');
    if (!out) return;
    out.replaceChildren();
    const r = riskNumbers(), cur = state.risk.currency;
    if (!r) { out.append(el('p','hd-muted','Enter your account balance to set today\'s limits.')); drawSize(); return; }
    const grid = el('dl','hd-stats');
    const stat = (label, value) => { const d = el('div'); d.append(el('dt','',label), el('dd','',value)); grid.append(d); };
    stat('Daily loss limit', r.dailyLimit === null ? '—' : money(r.dailyLimit, cur));
    stat('Risk per trade', r.perTrade === null ? '—' : money(r.perTrade, cur));
    out.append(grid);
    const today = todayJournal();
    if (today && r.dailyLimit !== null) {
      const lost = Math.max(0, -today.pl), used = Math.min(1, lost / r.dailyLimit), remaining = Math.max(0, r.dailyLimit - lost);
      const bar = el('div','hd-bar'); const fill = el('span', used >= 1 ? 'is-stop' : used >= 0.6 ? 'is-warn' : ''); fill.style.width = (used * 100).toFixed(1) + '%'; bar.append(fill);
      bar.setAttribute('role','meter'); bar.setAttribute('aria-label','Daily loss limit used'); bar.setAttribute('aria-valuemin','0'); bar.setAttribute('aria-valuemax','100'); bar.setAttribute('aria-valuenow', String(Math.round(used * 100)));
      const line = el('p','hd-line');
      line.append(el('span','', 'Today ' + (today.counted ? '' : '· no closed trades yet')));
      if (today.counted) line.append(el('b', moveClass(today.pl), (today.pl >= 0 ? '+' : '−') + money(Math.abs(today.pl), cur)));
      out.append(line, bar);
      const verdict = el('p','hd-verdict' + (used >= 1 ? ' is-stop' : ''));
      if (lost > r.dailyLimit) {
        const excess = money(lost - r.dailyLimit, cur);
        const amount = excess === money(0, cur) ? 'a small amount' : excess;
        verdict.textContent = `Daily limit exceeded by ${amount}. Your plan says stop for today.`;
        bar.setAttribute('aria-valuetext', verdict.textContent);
      } else if (used >= 1) verdict.textContent = 'Daily limit reached. Your plan says stop for today.';
      else if (r.perTrade) verdict.textContent = `${money(remaining, cur)} left today · ${Math.floor(remaining / r.perTrade + 1e-9)} more trade${Math.floor(remaining / r.perTrade + 1e-9) === 1 ? '' : 's'} at your size`;
      else verdict.textContent = `${money(remaining, cur)} left before your daily limit`;
      out.append(verdict);
      const notes = [];
      if (today.otherCurrency) notes.push(`${today.otherCurrency} trade${today.otherCurrency === 1 ? '' : 's'} in another currency not counted`);
      if (today.missing) notes.push(`${today.missing} trade${today.missing === 1 ? '' : 's'} missing P/L or currency`);
      if (notes.length) out.append(el('p','hd-note',notes.join(' · ') + '.'));
    } else if (journal.state === 'signed-out') {
      const p = el('p','hd-note','');
      const a = el('a','','Sign in'); a.href = '/auth/login?returnTo=%2Fhome.html';
      p.append(a, doc.createTextNode(' to include today\'s journal results.')); out.append(p);
    } else if (journal.state === 'unavailable') out.append(el('p','hd-note','Journal sync is unavailable, so today\'s results are not included.'));
    else if (journal.state === 'waiting') out.append(el('p','hd-note','Checking your journal…'));
    drawSize();
  }

  /* ---------- pre-trade checklist (resets each day) ---------- */
  let editingChecklist = false;
  function drawChecklist() {
    const host = doc.getElementById('hdChecklist');
    if (!host) return;
    const c = state.checklist, today = localDay();
    if (c.day !== today) { c.day = today; c.done = []; save(); }
    const toggle = doc.getElementById('hdCheckEdit');
    if (toggle) { toggle.textContent = editingChecklist ? 'Done' : 'Edit'; toggle.setAttribute('aria-expanded', String(editingChecklist)); }
    host.replaceChildren();
    const list = el('ul','hd-check');
    c.items.forEach((text, index) => {
      const li = el('li');
      const id = 'hdCheck' + index;
      const box = el('input'); box.type = 'checkbox'; box.id = id; box.checked = c.done.includes(index);
      box.addEventListener('change', () => { c.done = box.checked ? [...new Set([...c.done, index])] : c.done.filter(i => i !== index); save(); drawChecklistStatus(); });
      const label = el('label','',text); label.htmlFor = id;
      li.append(box, label);
      if (editingChecklist) {
        const remove = el('button','hd-mini hd-remove','×'); remove.type = 'button'; remove.setAttribute('aria-label','Remove ' + text);
        remove.addEventListener('click', () => { c.items.splice(index,1); c.done = c.done.filter(i => i !== index).map(i => i > index ? i - 1 : i); save(); drawChecklist(); doc.getElementById('hdCheckNew')?.focus(); });
        li.append(remove);
      }
      list.append(li);
    });
    host.append(list);
    if (editingChecklist) {
      const form = el('form','hd-inline');
      const label = el('label','hd-sr','New checklist item'); label.htmlFor = 'hdCheckNew';
      const input = el('input'); input.id = 'hdCheckNew'; input.maxLength = 90; input.placeholder = c.items.length >= 10 ? 'Up to 10 items' : 'Add your own rule'; input.disabled = c.items.length >= 10;
      const add = el('button','hd-mini','Add'); add.type = 'submit'; add.disabled = c.items.length >= 10;
      form.addEventListener('submit', e => { e.preventDefault(); const v = input.value.trim(); if (!v || c.items.length >= 10) return; c.items.push(v.slice(0,90)); save(); drawChecklist(); doc.getElementById('hdCheckNew')?.focus(); });
      form.append(label, input, add); host.append(form);
      if (!c.items.length || c.items.join('|') !== DEFAULT_CHECKLIST.join('|')) {
        const reset = el('button','hd-link-btn','Restore default rules'); reset.type = 'button';
        reset.addEventListener('click', () => { c.items = DEFAULT_CHECKLIST.slice(); c.done = []; save(); drawChecklist(); });
        host.append(reset);
      }
    }
    host.append(el('p','hd-note hd-check-status'));
    drawChecklistStatus();
  }
  function drawChecklistStatus() {
    const status = doc.querySelector('#hdChecklist .hd-check-status');
    if (!status) return;
    const c = state.checklist, done = c.done.length, total = c.items.length;
    status.setAttribute('role','status');
    status.classList.toggle('is-ready', total > 0 && done === total);
    // Days with every rule checked feed the streak and discipline score in the top band.
    const today = localDay(), complete = total > 0 && done === total, had = c.history.includes(today);
    if (complete !== had) { c.history = complete ? [...c.history, today].slice(-120) : c.history.filter(d => d !== today); save(); emitDesk(); }
    status.textContent = !total ? 'Add the rules you check before every trade.' : done === total ? 'All rules checked. Ready to trade.' : `${done} of ${total} checked · resets tomorrow`;
  }

  /* ---------- quick position size ---------- */
  function drawSize() {
    const out = doc.getElementById('hdSizeOut');
    if (!out) return;
    out.replaceChildren();
    const r = riskNumbers(), entry = num(state.size.entry), stop = num(state.size.stop), cur = state.risk.currency;
    if (!r || r.perTrade === null) { out.append(el('p','hd-muted','Set your balance and risk per trade in Today\'s risk plan.')); return; }
    if (entry === null || stop === null || entry <= 0 || stop <= 0) { out.append(el('p','hd-muted',`Enter an entry and stop to size a ${money(r.perTrade,cur)} risk.`)); return; }
    const distance = Math.abs(entry - stop);
    if (!distance) { out.append(el('p','hd-muted','Entry and stop must be different.')); return; }
    const raw = r.perTrade / distance, units = raw >= 1 ? Math.floor(raw) : Math.floor(raw * 10000) / 10000;
    if (!units) { out.append(el('p','hd-muted','The stop is too wide for your risk per trade.')); return; }
    const grid = el('dl','hd-stats');
    const stat = (label, value) => { const d = el('div'); d.append(el('dt','',label), el('dd','',value)); grid.append(d); };
    stat('Position size', units.toLocaleString(undefined,{maximumFractionDigits:4}) + ' units');
    const formatRatio = value => value.toLocaleString(undefined,{style:'percent',maximumFractionDigits:2});
    const ratio = value => !finite(value) ? '—' : value > 0 && value < 0.0001 ? '<' + formatRatio(0.0001) : formatRatio(value);
    stat('Position value', money(units * entry, cur));
    stat('Risk if stopped', money(units * distance, cur));
    stat('Side', stop < entry ? 'Long' : 'Short');
    stat('Stop distance', ratio(distance / entry));
    stat('Position / balance', ratio((units * entry) / r.account));
    out.append(grid, el('p','hd-note','Units of the instrument in your account currency, before fees and slippage. Position / balance compares position value with your entered balance; it is not a margin or buying-power check.'));
    // Compare the actual rounded position's modeled loss, not the requested risk.
    // A partial or unavailable journal cannot establish a remaining daily budget.
    if (r.dailyLimit !== null) {
      const modeledRisk = units * distance;
      const exceeds = limit => finite(modeledRisk) && modeledRisk - limit > Math.max(modeledRisk, limit) * 1e-12;
      if (exceeds(r.dailyLimit)) {
        out.append(el('p','hd-note','Modeled stop loss exceeds your daily loss limit of ' + money(r.dailyLimit, cur) + '.'));
      } else {
        const today = todayJournal();
        if (today && finite(today.pl) && !today.missing && !today.otherCurrency) {
          const remaining = Math.max(0, r.dailyLimit - Math.max(0, -today.pl));
          if (exceeds(remaining)) out.append(el('p','hd-note','Modeled stop loss exceeds your remaining daily loss budget of ' + money(remaining, cur) + ' based on recorded closed P/L. Open positions, fees and slippage are not included.'));
        }
      }
    }
  }

  /* ---------- market pulse: cross-asset risk tone ---------- */
  let lastTone = null;
  function drawTone() {
    const host = doc.getElementById('hdTone');
    if (!host) return;
    host.replaceChildren();
    const rows = TONE.map(t => ({...t, q:quotes.data[t.symbol]})).filter(t => t.q && t.q.changePercent !== null);
    if (rows.length < 5) {
      lastTone = null;
      host.append(el('p','hd-muted', quotes.status === 'loading' ? 'Reading cross-asset moves…' : 'Not enough live quotes to measure the tone right now.'));
      return;
    }
    const scores = rows.map(t => Math.max(-1, Math.min(1, t.direction * t.q.changePercent)));
    const score = Math.round(50 + 50 * scores.reduce((a,b) => a + b, 0) / scores.length);
    const label = score >= 60 ? 'Risk-on' : score <= 40 ? 'Risk-off' : 'Mixed';
    lastTone = {score, label, count:rows.length, at:quotes.fetchedAt};
    const head = el('div','hd-tone-head');
    head.append(el('strong','hd-tone-score',score), el('span','hd-tone-label hd-tone-' + label.toLowerCase().replace('-',''),label));
    const gauge = el('div','hd-gauge'); gauge.setAttribute('role','meter'); gauge.setAttribute('aria-label','FYNX risk tone, 0 risk-off to 100 risk-on');
    gauge.setAttribute('aria-valuemin','0'); gauge.setAttribute('aria-valuemax','100'); gauge.setAttribute('aria-valuenow',String(score)); gauge.setAttribute('aria-valuetext', `${score}, ${label}`);
    const pin = el('span'); pin.style.left = score + '%'; gauge.append(pin);
    const scale = el('div','hd-scale'); scale.append(el('span','','Risk-off'), el('span','','Risk-on'));
    const list = el('ul','hd-tone-list');
    for (const t of rows) {
      const li = el('li'); li.title = `${BY_SYMBOL.get(t.symbol).name} · ${t.direction > 0 ? 'rising reads as risk appetite' : 'rising reads as caution'} · as of ${new Date(t.q.asOf).toLocaleString()}`;
      const bar = el('span','hd-div'); const fill = el('i', t.q.changePercent >= 0 ? 'up' : 'down');
      fill.style.width = Math.min(50, Math.abs(t.q.changePercent) * 25).toFixed(1) + '%'; bar.append(fill);
      li.append(el('span','hd-tone-name',t.label), bar, el('b',moveClass(t.q.changePercent),pct(t.q.changePercent)));
      list.append(li);
    }
    host.append(head, gauge, scale, list, el('p','hd-note',`${rows.length} cross-asset moves, each capped at ±1%. Treasuries and gold rising count as caution. Change periods follow each source.`));
  }

  /* ---------- market pulse: next high-impact releases ---------- */
  let calendar = null, calendarStatus = 'loading';
  // Every supported instrument is priced in or quoted against the US dollar.
  const EXPOSURE = {USD:() => true, EUR:s => s === 'EURUSD=X', GBP:s => s === 'GBPUSD=X', JPY:s => s === 'JPY=X', AUD:s => s === 'AUDUSD=X', CAD:s => s === 'CAD=X', CHF:s => s === 'CHF=X'};
  function affects(currency) { const test = EXPOSURE[currency]; return test ? state.watch.filter(test) : []; }
  async function loadCalendar(force) {
    try {
      const data = await root.FynxCalendar?.load(force);
      if (data && Array.isArray(data.list)) { calendar = data; calendarStatus = 'ready'; }
      else calendarStatus = calendar ? 'ready' : 'unavailable';
    } catch { calendarStatus = calendar ? 'ready' : 'unavailable'; }
    drawEvents();
  }
  function until(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 1) return 'now'; if (m < 60) return `in ${m}m`;
    const h = Math.floor(m / 60); if (h < 24) return `in ${h}h ${m % 60}m`;
    return `in ${Math.floor(h / 24)}d ${h % 24}h`;
  }
  function drawEvents() {
    const host = doc.getElementById('hdEvents');
    if (!host) return;
    host.replaceChildren();
    if (!calendar) { host.append(el('p','hd-muted', calendarStatus === 'loading' ? 'Loading the economic calendar…' : 'The economic calendar is unavailable right now.')); return; }
    const now = Date.now();
    const next = calendar.list.filter(e => e && e.impact === 'high' && e.currency !== 'All' && Number.isFinite(Date.parse(e.time)) && Date.parse(e.time) > now).slice(0,3);
    if (!next.length) { host.append(el('p','hd-muted','No upcoming high-impact releases in the published schedule.')); }
    const list = el('ol','hd-events');
    for (const e of next) {
      const li = el('li'), at = Date.parse(e.time), hit = affects(e.currency);
      const top = el('div','hd-event-top'); top.append(el('span','hd-ccy',e.currency), el('time','hd-countdown',until(at - now)));
      top.lastChild.dateTime = new Date(at).toISOString();
      const title = el('a','hd-event-title',String(e.title || 'Economic release').slice(0,90)); title.href = '/calendar';
      const meta = el('p','hd-event-meta', new Date(at).toLocaleString(undefined,{weekday:'short',hour:'2-digit',minute:'2-digit'}) + (e.forecast ? ` · Forecast ${e.forecast}` : '') + (e.previous ? ` · Prev ${e.previous}` : ''));
      li.append(top, title, meta);
      if (hit.length) li.append(el('p','hd-affects','Moves your ' + hit.slice(0,3).map(short).join(', ') + (hit.length > 3 ? ` +${hit.length - 3}` : '')));
      list.append(li);
    }
    if (next.length) host.append(list);
    const checked = Date.parse(calendar.updatedAt);
    const note = el('p','hd-note', Number.isFinite(checked) ? `Schedule checked ${new Date(checked).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}${now - checked > DAY ? ' · may be out of date' : ''}` : '');
    host.append(note);
  }

  /* ---------- term of the day (FYNX glossary) ---------- */
  async function drawTerm() {
    const host = doc.getElementById('hdTerm');
    if (!host) return;
    try {
      const res = await fetch('/assets/data/forex_glossary.json', {headers:{Accept:'application/json'}});
      if (!res.ok) throw new Error('unavailable');
      const terms = (await res.json()).filter(t => typeof t?.term === 'string' && typeof t?.definition === 'string' && t.term.trim() && t.definition.trim());
      if (!terms.length) throw new Error('empty');
      const d = new Date(), dayNumber = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
      const term = terms[((dayNumber * 37) % terms.length + terms.length) % terms.length];
      host.replaceChildren(el('h3','hd-term',term.term.slice(0,80)), el('p','hd-term-def',term.definition.slice(0,400)));
      const links = el('p','hd-links');
      const a = el('a','','Forex glossary →'); a.href = '/learn/forex-glossary';
      const b = el('a','','Test yourself →'); b.href = '/learn/forex-quizzes';
      links.append(a, b); host.append(links);
    } catch { host.replaceChildren(el('p','hd-muted','Today\'s term is unavailable. Browse the glossary instead.')); }
  }


  /* ---------- market map + leaders and laggards (fills the lead column) ---------- */
  function tileColor(change) {
    const strength = Math.min(1, Math.abs(change) / 3);
    return change > 0 ? `rgba(23,129,88,${(0.12 + strength * 0.78).toFixed(2)})` : change < 0 ? `rgba(206,41,52,${(0.12 + strength * 0.78).toFixed(2)})` : 'var(--terminal-panel)';
  }
  function drawMap() {
    const host = doc.getElementById('hdMarketMap'), leaders = doc.getElementById('hdLeaders');
    if (!host) return;
    const rows = SYMBOLS.map(item => ({...item, q:quotes.data[item.symbol]})).filter(r => r.q && r.q.changePercent !== null);
    host.replaceChildren();
    if (rows.length < 8) {
      host.append(el('p','hd-muted', quotes.status === 'loading' ? 'Loading the market map…' : 'The market map needs live quotes, which are unavailable right now.'));
      if (leaders) leaders.replaceChildren();
      return;
    }
    for (const group of ['Stocks','ETFs','Crypto','FX']) {
      const items = rows.filter(r => r.group === group);
      if (!items.length) continue;
      const wrap = el('div','hd-map-group');
      const up = items.filter(r => r.q.changePercent > 0).length;
      const head = el('p','hd-map-label'); head.append(el('span','',group), el('small','',`${up} of ${items.length} up`));
      const grid = el('ul','hd-map');
      for (const r of items) {
        const li = el('li'), a = el('a','hd-tile');
        a.href = '/tools/research-heatmap';
        a.style.background = tileColor(r.q.changePercent);
        if (Math.abs(r.q.changePercent) >= 1.2) a.classList.add('is-strong');
        a.title = `${r.name} · ${price(r.q.price)} · ${pct(r.q.changePercent)} · ${r.q.source || 'Source'} · as of ${new Date(r.q.asOf).toLocaleString()}`;
        a.setAttribute('aria-label', `${r.name} ${pct(r.q.changePercent)}`);
        a.append(el('b','',short(r.symbol)), el('span','',pct(r.q.changePercent)));
        li.append(a); grid.append(li);
      }
      wrap.append(head, grid); host.append(wrap);
    }
    host.append(el('p','hd-note',`${rows.length} instruments · colour shows today's change, darkest at ±3% · ${quotes.fetchedAt ? 'updated ' + clock(quotes.fetchedAt) : ''}${quotes.status === 'stale' ? ' · last received quotes' : ''}`));
    if (!leaders) return;
    leaders.replaceChildren();
    const sorted = rows.slice().sort((a, b) => b.q.changePercent - a.q.changePercent);
    const column = (title, list) => {
      const col = el('div','hd-lead-col'); col.append(el('p','hd-map-label',title));
      const ol = el('ol','hd-lead-list');
      for (const r of list) {
        const li = el('li'); li.title = `${r.name} · as of ${new Date(r.q.asOf).toLocaleString()}`;
        const name = el('span','hd-lead-name'); name.append(el('b','',short(r.symbol)), el('small','',r.name));
        li.append(name, el('span','hd-lead-price',price(r.q.price)), el('b',moveClass(r.q.changePercent),pct(r.q.changePercent)));
        ol.append(li);
      }
      col.append(ol); return col;
    };
    leaders.append(column('Leaders', sorted.slice(0,5)), column('Laggards', sorted.slice(-5).reverse()));
  }

  /* ---------- watchlist in the news (fills the right column) ---------- */
  const NEWS_TERMS = {
    AAPL:/\bApple\b|\bAAPL\b|iPhone/i, MSFT:/Microsoft|\bMSFT\b/i, NVDA:/Nvidia|\bNVDA\b|Jensen Huang/i, AMZN:/Amazon|\bAMZN\b|\bAWS\b/i,
    GOOGL:/Alphabet|Google|\bGOOGL?\b/i, META:/\bMeta\b|Facebook|Instagram/, TSLA:/Tesla|\bTSLA\b|Elon Musk/i, JPM:/JPMorgan|\bJPM\b/i,
    V:/\bVisa\b/, WMT:/Walmart/i, XOM:/Exxon/i, JNJ:/Johnson & Johnson|\bJ&J\b/i, 'BRK-B':/Berkshire|Buffett/i, AVGO:/Broadcom/i,
    COST:/Costco/i, NFLX:/Netflix/i, AMD:/\bAMD\b/, DIS:/Disney/i, KO:/Coca-Cola/i, BAC:/Bank of America/i,
    SPY:/S&P 500|\bSPY\b|Wall Street/i, QQQ:/Nasdaq/i, IWM:/Russell 2000|small[- ]caps?/i, DIA:/\bDow\b/, VTI:/US stocks|stock market/i,
    TLT:/Treasur/i, GLD:/\bgold\b/i, XLF:/bank stocks|bank shares|financial stocks|financials/i, XLK:/tech stocks|technology stocks|chipmakers?|semiconductor/i, XLE:/\boil\b|crude|energy stocks/i,
    'BTC-USD':/Bitcoin|\bBTC\b|crypto/i, 'ETH-USD':/Ethereum|\bEther\b|\bETH\b/i, 'SOL-USD':/Solana/i, 'LTC-USD':/Litecoin/i,
    'EURUSD=X':/\beuro\b|EUR\/USD|\bECB\b|Lagarde/i, 'GBPUSD=X':/\bpound\b|sterling|\bGBP\b|Bank of England/i, 'JPY=X':/\byen\b|Bank of Japan|\bBOJ\b/i,
    'AUDUSD=X':/Aussie|Australian dollar|\bRBA\b/i, 'CAD=X':/Canadian dollar|loonie|Bank of Canada/i, 'CHF=X':/Swiss franc|\bSNB\b/i
  };
  let newsItems = [], newsStatus = 'loading';
  async function loadNews() {
    try {
      const data = await root.FynxTerminalData?.loadBriefing({});
      if (data && Array.isArray(data.items)) { newsItems = data.items; newsStatus = data.items.length ? 'ready' : 'empty'; }
      else newsStatus = newsItems.length ? 'ready' : 'unavailable';
    } catch { newsStatus = newsItems.length ? 'ready' : 'unavailable'; }
    drawNews();
  }
  function drawNews() {
    const host = doc.getElementById('hdNews');
    if (!host) return;
    const title = doc.getElementById('hdNewsTitle');
    host.replaceChildren();
    if (!newsItems.length) { host.append(el('p','hd-muted', newsStatus === 'loading' ? 'Matching headlines to your watchlist…' : 'Headlines are unavailable right now.')); return; }
    const linkFor = item => root.FYNXNewsReaderData?.href?.(item) || item.url;
    // Skip stories the page already shows above.
    const shown = new Set([...doc.querySelectorAll('#homeLeadStory a[href], #homeSecondaryStories a[href], #homeLatestStories a[href]')].map(a => a.getAttribute('href')));
    const valid = newsItems.filter(item => item && item.title);
    let fresh = valid.filter(item => !shown.has(linkFor(item)) && !shown.has(item.url));
    // A short feed may already be on the page; then repeat the watchlist matches rather than leave a gap.
    if (fresh.length < 3) fresh = valid;
    const matched = [], used = new Set();
    for (const item of fresh) {
      const hits = state.watch.filter(symbol => NEWS_TERMS[symbol]?.test(item.title));
      if (hits.length) { matched.push({item, hits}); used.add(item); }
      if (matched.length >= 6) break;
    }
    const extra = fresh.filter(item => !used.has(item)).slice(0, Math.max(0, 6 - matched.length)).map(item => ({item, hits:[]}));
    if (title) title.textContent = matched.length ? 'Your watchlist in the news' : 'More headlines';
    const list = el('ol','hd-news');
    for (const {item, hits} of [...matched, ...extra]) {
      const li = el('li');
      const meta = el('p','hd-news-meta');
      const at = Date.parse(item.publishedAt);
      meta.append(el('time','', Number.isFinite(at) ? clock(at) : ''));
      if (Number.isFinite(at)) meta.lastChild.dateTime = new Date(at).toISOString();
      for (const symbol of hits.slice(0,3)) meta.append(el('span','hd-news-tag',short(symbol)));
      const a = el('a','hd-news-title',String(item.title).slice(0,160)); a.href = linkFor(item);
      li.append(meta, a, el('p','hd-news-source',String(item.source || '').slice(0,60)));
      list.append(li);
    }
    if (!list.children.length) { host.append(el('p','hd-muted','No headlines are available right now.')); return; }
    host.append(list);
    host.append(el('p','hd-note', matched.length ? `Headlines mentioning your watchlist${extra.length ? ', then the next newest stories' : ''}. Edit the watchlist to change the match.` : 'No current headline mentions your watchlist, so these are the next newest stories.'));
  }


  /* ---------- shared with the top "Your FYNX edge" band ---------- */
  function emitDesk() { try { doc.dispatchEvent(new CustomEvent('fynx:desk-state')); } catch {} }
  root.FynxHomeDesk = Object.freeze({
    get state() { return JSON.parse(JSON.stringify(state)); },
    get tone() { return lastTone; },
    get quotes() { return {...quotes, data:{...quotes.data}}; },
    get journal() { return {state:journal.state, trades:journal.trades.slice()}; },
    riskNumbers, localDay, short, symbols:SYMBOLS
  });

  /* ---------- wiring ---------- */
  const bindings = [];
  function syncInputs() { for (const [input, read] of bindings) if (doc.activeElement !== input) input.value = read(); }
  function bindInput(id, read, write) {
    const input = doc.getElementById(id);
    if (!input) return;
    bindings.push([input, read]);
    input.value = read();
    input.addEventListener('input', () => { write(input.value); save(); drawRisk(); emitDesk(); });
    input.addEventListener('change', () => { write(input.value); save(); drawRisk(); });
  }
  function init() {
    if (!doc.getElementById('hdRails')) return;
    bindInput('hdAccount', () => state.risk.account, v => { state.risk.account = v.slice(0,20); });
    bindInput('hdCurrency', () => state.risk.currency, v => { state.risk.currency = CURRENCIES.includes(v) ? v : 'USD'; });
    bindInput('hdDailyPct', () => state.risk.dailyPct, v => { state.risk.dailyPct = v.slice(0,20); });
    bindInput('hdTradePct', () => state.risk.tradePct, v => { state.risk.tradePct = v.slice(0,20); });
    bindInput('hdEntry', () => state.size.entry, v => { state.size.entry = v.slice(0,20); });
    bindInput('hdStop', () => state.size.stop, v => { state.size.stop = v.slice(0,20); });
    doc.getElementById('hdWatchEdit')?.addEventListener('click', () => { editingWatch = !editingWatch; alertMessage = ''; drawWatchlist(); if (editingWatch) doc.getElementById('hdWatchAdd')?.focus(); });
    doc.getElementById('hdCheckEdit')?.addEventListener('click', () => { editingChecklist = !editingChecklist; drawChecklist(); if (editingChecklist) doc.getElementById('hdCheckNew')?.focus(); });
    function receiveJournal(d = {}) {
      journal.state = ['synced','signed-out','unavailable','waiting'].includes(d.state) ? d.state : 'waiting';
      journal.trades = Array.isArray(d.trades) ? d.trades : [];
      drawRisk(); emitDesk();
    }
    doc.addEventListener('fynx:home-journal', e => receiveJournal(e.detail));
    doc.dispatchEvent?.(new CustomEvent('fynx:request-home-journal'));
    root.addEventListener('storage', e => { if (e.key === STORE) { Object.assign(state, loadState()); syncInputs(); drawWatchlist(); drawRisk(); drawChecklist(); drawEvents(); } });
    restoreQuotes();
    drawWatchlist(); drawRisk(); drawChecklist(); drawTone(); drawEvents(); drawTerm(); drawMap();
    setTimeout(loadNews, 1200);
    setInterval(() => { if (doc.visibilityState !== 'hidden') loadNews(); }, 15 * 60000);
    window.addEventListener('fynx:news-updated', () => { if (doc.visibilityState !== 'hidden') loadNews(); });
    loadQuotes(); scheduleQuotes(); loadCalendar(false); restoreFromIndexedDB();
    setInterval(() => { if (doc.visibilityState !== 'hidden') { drawEvents(); if (state.checklist.day !== localDay()) drawChecklist(); } }, 30000);
    setInterval(() => { if (doc.visibilityState !== 'hidden') loadCalendar(false); }, 15 * 60000);
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'visible' && (!quotes.fetchedAt || Date.now() - Date.parse(quotes.fetchedAt) > QUOTE_MS)) loadQuotes();
    });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(window);
