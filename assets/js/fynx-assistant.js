/* FYNX Assistant: the site's own help and market-information assistant. No outside AI service is used.
 * It answers from FYNX's own data only:
 *   - site pages          /assets/resource-index.json (every public FYNX page, tool, lesson and resource)
 *   - definitions         /assets/data/forex_glossary.json
 *   - prices              FYNX market proxy (fn/market.js: delayed public quotes for any listed market)
 *   - headlines           FYNX newsroom (FYNXMarketIntelligenceData), opened as FYNX briefs
 *   - economic calendar   FynxCalendar (same feed as the Economic Calendar page)
 *   - videos              FYNX TV (FynxTV)
 * Optional AI explanations: when a free AI key is set on the server (fn/assistant.js: Groq or Google Gemini), open questions
 *   (why/how/explain, or anything FYNX's own data can't answer) get a short AI answer that is given FYNX's quotes, headlines and calendar as context.
 *   With no key, or if the AI is busy, the assistant answers from FYNX data exactly as before.
 * It never tells anyone to buy, sell or hold: those questions get the facts (price, news, calendar) instead.
 * Results reuse the site's existing rail panels (fynx-rail.css) and link only to FYNX pages. */
(function () {
  'use strict';
  if (window.FynxAssistant || window.top !== window.self) return;

  /* ------------------------------------------------------------------ helpers */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const num = v => typeof v === 'number' && isFinite(v);
  const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
  const STOP = new Set('a an and are about any at be can could do does for from get give how i in into is it its me my of on or please show tell that the this to today what whats what\'s when where which who why with you your now right current currently latest info information find page'.split(' '));
  const words = s => norm(s).replace(/[^a-z0-9&$/.\- ]/g, ' ').split(' ').filter(w => w && !STOP.has(w));
  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise(resolve => { const s = document.createElement('script'); s.src = src; s.defer = true; s.onload = () => resolve(); s.onerror = () => { delete loaded[src]; s.remove(); resolve(); }; document.head.append(s); });
    return loaded[src];
  }
  function loadCss(href) { if (document.querySelector('link[href^="' + href.split('?')[0] + '"]')) return; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l); }
  const jsonCache = {};
  function getJSON(url) {
    if (!jsonCache[url]) {
      jsonCache[url] = fetch(url, {credentials: 'omit', signal: window.AbortSignal?.timeout?.(8000)}).then(r => r.ok ? r.json() : null).catch(() => null).then(data => {
        // Do not permanently cache a transient network, HTTP or parse failure.
        if (data === null) delete jsonCache[url];
        return data;
      });
    }
    return jsonCache[url];
  }

  /* ------------------------------------------------------------------ markets */
  const ALIASES = [
    [/\bgold\b|\bxau\b/, 'GC=F', 'Gold'], [/\bsilver\b|\bxag\b/, 'SI=F', 'Silver'], [/\bcopper\b/, 'HG=F', 'Copper'], [/\bplatinum\b/, 'PL=F', 'Platinum'],
    [/\bbrent\b/, 'BZ=F', 'Brent crude'], [/\b(wti|crude|oil)\b/, 'CL=F', 'WTI crude oil'], [/\bnatural gas\b|\bnat ?gas\b/, 'NG=F', 'Natural gas'],
    [/\bbitcoin\b|\bbtc\b/, 'BTC-USD', 'Bitcoin'], [/\bethereum\b|\bether\b|\beth\b/, 'ETH-USD', 'Ethereum'], [/\bsolana\b|\bsol\b/, 'SOL-USD', 'Solana'], [/\bxrp\b|\bripple\b/, 'XRP-USD', 'XRP'], [/\bdogecoin\b|\bdoge\b/, 'DOGE-USD', 'Dogecoin'],
    [/\bs&p ?500\b|\bs&p\b|\bspx\b|\bsp500\b/, '^GSPC', 'S&P 500'], [/\bnasdaq\b/, '^IXIC', 'Nasdaq Composite'], [/\bdow( jones)?\b/, '^DJI', 'Dow Jones'], [/\brussell( 2000)?\b/, '^RUT', 'Russell 2000'],
    [/\bvix\b|\bvolatility index\b/, '^VIX', 'VIX'], [/\b10[- ]?(year|yr|y)\b|\btreasury yields?\b|\btnx\b/, '^TNX', 'US 10-year yield'], [/\bdollar index\b|\bdxy\b/, 'DX-Y.NYB', 'US dollar index'],
    [/\bnikkei\b/, '^N225', 'Nikkei 225'], [/\bftse\b/, '^FTSE', 'FTSE 100'], [/\bdax\b/, '^GDAXI', 'DAX'], [/\bhang seng\b/, '^HSI', 'Hang Seng'],
    [/\beuro\b(?! area)/, 'EURUSD=X', 'EUR/USD'], [/\byen\b/, 'JPY=X', 'USD/JPY'], [/\b(pound|sterling|cable)\b/, 'GBPUSD=X', 'GBP/USD']
  ];
  const CCY = 'USD|EUR|GBP|JPY|CHF|CAD|AUD|NZD|CNY|CNH|HKD|SGD|SEK|NOK|MXN|ZAR|INR|TRY|BRL|KRW';
  const NOT_TICKERS = new Set(('CPI PPI PCE NFP GDP PMI FOMC ECB BOE BOJ RBA SNB FED IMF BLS BEA ETF ETFS AI FX US USA UK EU IPO CEO CFO API FAQ PRO PLUS OK ' + CCY.replace(/\|/g, ' ')).split(' '));
  function findMarkets(text) {
    const out = [], t = norm(text), seen = new Set();
    const add = (symbol, name) => { if (!seen.has(symbol)) { seen.add(symbol); out.push({symbol, name}); } };
    const pair = String(text).toUpperCase().match(new RegExp('\\b(' + CCY + ')\\s*[/-]?\\s*(' + CCY + ')\\b'));
    if (pair && pair[1] !== pair[2]) add(pair[1] === 'USD' ? pair[2] + '=X' : pair[1] + pair[2] + '=X', pair[1] + '/' + pair[2]);
    for (const [re, symbol, name] of ALIASES) if (re.test(t)) add(symbol, name);
    // Explicit tickers: $NVDA, or an all-caps word of 1–5 letters typed as such (AAPL, SAP.DE).
    for (const m of String(text).matchAll(/(?:^|[\s(,])\$?([A-Z]{1,5}(?:\.[A-Z]{1,2})?)(?=$|[\s),.?!])/g)) if (!NOT_TICKERS.has(m[1]) && (m[1].length > 1 || /\$/.test(m[0]))) add(m[1], m[1]);
    return out.slice(0, 3);
  }
  const MARKET_FNS = ['/fn/market.js', 'https://fynxfinanceworld.vercel.app/fn/market.js'];
  let marketFn = null;
  async function market(params) {
    const qs = '?' + new URLSearchParams(params), order = marketFn ? [marketFn, ...MARKET_FNS.filter(u => u !== marketFn)] : MARKET_FNS;
    let last;
    for (const base of order) {
      try {
        const r = await fetch(base + qs, {signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined, credentials: 'omit', headers: {Accept: 'application/json'}});
        if (!/json/.test(r.headers.get('content-type') || '')) throw new Error('not here');
        const d = await r.json(); marketFn = base;
        if (!r.ok) throw Object.assign(new Error(d?.error || 'HTTP ' + r.status), {final: true});
        return d;
      } catch (e) { last = e; if (e.final) throw e; }
    }
    throw last;
  }
  async function resolveByName(term) {
    if (!term || term.length < 2 || term.length > 40) return null;
    const d = await market({op: 'search', q: term}).catch(() => null);
    const q = (d?.quotes || []).find(x => /^(EQUITY|ETF|INDEX|CRYPTOCURRENCY|FUTURE|CURRENCY|MUTUALFUND)$/.test(x.type || '')) || d?.quotes?.[0];
    return q ? {symbol: q.symbol, name: q.name || q.symbol} : null;
  }

  /* ------------------------------------------------------------------ site knowledge */
  const FAQ = [
    {re: /\b(price|pricing|cost|plans?|subscription|upgrade|pro|plus|premium|membership|billing|cancel)\b/, title: 'FYNX plans', text: 'News, FYNX TV, the economic calendar, lessons and most calculators are free. FYNX Plus and Pro add saved research, journal intelligence and portfolio tools. Plans and billing are on the Pro page.', links: [['/pro#plans', 'Compare plans'], ['/account-settings', 'Account & billing']]},
    {re: /\b(sign ?in|log ?in|login|sign ?up|register|account|password|reset|email change|delete (my )?account)\b/, title: 'Your account', text: 'You can sign in or create a free account from the top of any page. Password, email, security and data controls live in Account settings.', links: [['/account-settings', 'Account settings'], ['/profile', 'Profile']]},
    {re: /\b(contact|support|help ?desk|email (you|fynx)|report (a )?(bug|problem)|feedback|customer service)\b/, title: 'Contact FYNX', text: 'The FYNX team reads every message. Use the contact page for support, bugs, data corrections or partnership questions.', links: [['/contact', 'Contact FYNX'], ['/data-sources', 'Data sources']]},
    {re: /\b(privacy|cookies?|terms|legal|gdpr|my data)\b/, title: 'Privacy & terms', text: 'How FYNX handles your data and the site rules are set out on these pages.', links: [['/privacy', 'Privacy policy'], ['/cookie-policy', 'Cookie policy'], ['/terms', 'Terms']]},
    {re: /\b(journal|trade log|log (my )?trades?)\b/, title: 'Trading journal', text: 'Record trades, notes and screenshots in the FYNX Journal and review your statistics over time.', links: [['/journal', 'Open the Journal'], ['/trader-journal', 'How the journal works']]},
    {re: /\b(app|iphone|ios|android|mobile|download)\b/, title: 'FYNX on your phone', text: 'FYNX is available as an iOS app, and the website works on any phone browser.', links: [['/open-app', 'Get the app'], ['/products', 'All FYNX products']]},
    {re: /\b(where (do|does|can) (the )?data|data sources?|delayed|real[- ]?time)\b/, title: 'Where FYNX data comes from', text: 'Each FYNX page shows its data source and time. Market quotes are delayed public data; news credits and links its original publisher inside each FYNX brief.', links: [['/data-sources', 'Data sources']]}
  ];
  let index = null, glossary = null;
  async function knowledge() {
    [index, glossary] = await Promise.all([getJSON('/assets/resource-index.json'), getJSON('/assets/data/forex_glossary.json')]);
    if (!Array.isArray(index)) index = []; if (!Array.isArray(glossary)) glossary = [];
  }
  function searchPages(text, limit = 5, stories = false) {
    const ws = words(text).filter(w => w.length > 1);
    if (!ws.length || !index?.length) return [];
    return index.map(p => {
      const title = norm(p.title), desc = norm(p.description), url = norm(p.url);
      let s = 0;
      for (const w of ws) { const re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); if (re.test(title)) s += 3; if (re.test(desc)) s += 1; if (url.includes(w)) s += 1; }
      if (title.includes(ws.join(' '))) s += 4;
      if (/\/intelligence\//.test(p.url)) { if (!stories) return [0, p]; s -= 1; } // dated stories only as a last resort
      return [s, p];
    }).filter(x => x[0] >= Math.max(2, ws.length)).sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
  }
  function define(text) {
    const m = norm(text).match(/(?:what(?:'s| is| are| does)|define|definition of|meaning of|explain)\s+(?:an?\s+|the\s+)?(.+?)(?:\s+mean)?\??$/);
    const term = m ? m[1].replace(/\b(in (trading|forex|finance))\b/, '').trim() : '';
    if (!term || !glossary?.length) return null;
    return glossary.find(g => norm(g.term) === term) || glossary.find(g => norm(g.term).startsWith(term) || term.startsWith(norm(g.term)) && norm(g.term).length > 2) || glossary.find(g => norm(g.term).split(/[\s(/-]+/).includes(term));
  }

  /* ------------------------------------------------------------------ data from FYNX pages */
  async function headlines(filterRe, limit = 4) {
    if (!window.FYNXMarketIntelligenceData) {
      await Promise.all([loadScript('/assets/js/market-intelligence-data.js?v=20261211-polish-1'), loadScript('/assets/js/news-reader-links.js?v=20261206-clean-urls-1')]);
    }
    const D = window.FYNXMarketIntelligenceData; if (!D) return [];
    const edition = window.FynxEdition?.get?.() || 'us';
    const cached = D.getCachedHeadlines?.('all', {edition});
    const r = cached?.items?.length ? cached : await Promise.resolve(D.loadHeadlines('all', {edition, timeoutMs: 8000})).catch(() => null);
    const items = (r?.items || []).filter(i => i && i.title && i.kind !== 'official-release');
    return (filterRe ? items.filter(i => filterRe.test(i.title)) : items).slice(0, limit);
  }
  const briefHref = i => window.FYNXNewsReaderData?.href?.(i) || '/news#headlines';
  async function calendar() {
    if (!window.FynxCalendar) await loadScript('/assets/js/fynx-calendar.js?v=20261206-clean-urls-1');
    return window.FynxCalendar?.load ? await window.FynxCalendar.load().catch(() => null) : null;
  }
  async function videos(filterRe, limit = 2) {
    if (!window.FynxTV) { await loadScript('/assets/js/fynx-tv.js?v=20261212-international-1'); }
    const tv = window.FynxTV; if (!tv) return [];
    const d = tv.cached('videos') || await tv.load('videos');
    return (d?.items || []).filter(v => !filterRe || filterRe.test(v.title)).slice(0, limit);
  }

  /* ------------------------------------------------------------------ rendering (existing rail styles) */
  const section = (title, body) => '<section class="fr-panel"><h3 class="fr-title">' + esc(title) + '</h3>' + body + '</section>';
  const linkRow = (href, title, sub) => '<a class="fr-row fr-head" href="' + esc(href) + '"><span>' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></a>';
  function fmtPrice(sym, v) { const d = /=X$/.test(sym) ? (v < 20 ? 4 : 2) : v >= 1000 ? 2 : v < 1 ? 4 : 2; return v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}) + (sym === '^TNX' ? '%' : ''); }
  function quoteRows(quotes, wanted) {
    return wanted.map(w => {
      const q = quotes[w.symbol]; if (!q || !num(q.price)) return '';
      const ch = q.changePercent, cls = num(ch) ? (ch >= 0 ? 'fr-pos' : 'fr-neg') : '';
      const at = Date.parse(q.asOf || q.time || '');
      return '<a class="fr-row fr-quote" href="/terminal?sym=' + encodeURIComponent(w.symbol) + '"><span class="fr-name">' + esc(w.name !== w.symbol ? w.name : q.name || w.symbol) + '<small>' + esc(w.symbol) + (q.currency ? ' · ' + esc(q.currency) : '') + (Number.isFinite(at) ? ' · ' + esc(new Date(at).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})) : '') + '</small></span><span class="fr-px">' + esc(fmtPrice(w.symbol, q.price)) + '</span><span class="fr-ch ' + cls + '">' + (num(ch) ? (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%' : '—') + '</span></a>';
    }).join('');
  }
  const pageRows = pages => pages.map(p => linkRow(p.url, p.title, p.category)).join('');
  const newsRows = items => items.map(i => linkRow(briefHref(i), i.title, (i.source || '') + (Number.isFinite(Date.parse(i.publishedAt)) ? ' · ' + new Date(i.publishedAt).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : ''))).join('');
  const videoRows = list => list.filter(v => /^[\w-]{11}$/.test(v.id)).map(v => '<a class="fr-row fr-video" href="/video?v=' + esc(v.id) + '"><span class="fr-thumb"><img src="https://i.ytimg.com/vi/' + esc(v.id) + '/mqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"></span><span>' + esc(v.title) + '<small>' + esc(v.show || v.publisher) + '</small></span></a>').join('');
  const eventRows = list => list.map(e => '<a class="fr-row fr-event' + (e.impact === 'high' ? ' is-high' : '') + '" href="/tools/economic-calendar' + (/^[a-f0-9]{64}$/.test(String(e.stableEventID || '')) ? '?event=' + e.stableEventID : '') + '"><span class="fr-when">' + esc(new Date(e.time).toLocaleString([], {weekday: 'short', hour: 'numeric', minute: '2-digit'})) + '</span><span class="fr-what"><b>' + esc(e.currency) + '</b> ' + esc(e.title) + (e.forecast || e.previous ? '<small>' + (e.forecast ? 'Forecast ' + esc(e.forecast) : '') + (e.forecast && e.previous ? ' · ' : '') + (e.previous ? 'Previous ' + esc(e.previous) : '') + '</small>' : '') + '</span></a>').join('');

  /* ------------------------------------------------------------------ answering */
  const ADVICE = /\b(should i|shall i|do you recommend|recommend(ed)?|is it (a )?good (time|idea|investment)|worth (buying|selling|it)|buy or sell|sell or (buy|hold)|good (buy|investment)|will (it|.+) (go up|go down|rise|fall|crash|moon)|predict(ion)?|price target|which (stock|coin|crypto) (to|should)|what (should|to) (i )?(buy|invest)|financial advice|all in)\b/;
  const CAL = /\b(calendar|cpi|ppi|pce|nfp|non[- ]?farm|payrolls?|jobs report|fomc|fed (meeting|decision)|rate decision|gdp|pmi|retail sales|unemployment rate|economic (events?|data|releases?)|release(s|d)?|this week|next week|tomorrow|data out)\b/;
  const HOURS = /\b(market hours|trading hours|is the (market|stock market|forex market) open|when (does|do) .*(open|close)|sessions?|holiday|closed today)\b/;
  const NEWS = /\b(news|headlines?|what'?s (happening|going on|moving)|latest|stories|today in markets)\b/;
  const PRICE = /\b(price|prices|quote|trading at|how much|worth|value|chart|doing|performance|up or down|today|stock|shares|rate)\b/;
  const GREET = /^(hi|hello|hey|yo|good (morning|afternoon|evening)|thanks|thank you|thx)\b/;

  async function answerLocal(text) {
    const t = norm(text), out = {text: '', blocks: [], chips: [], kind: 'pages', ctx: {}};
    if (!t) return out;
    if (GREET.test(t) && t.split(' ').length <= 4) {
      out.text = /thank/.test(t) ? 'You’re welcome. Ask me anything else about FYNX or the markets.' : 'Hi! I can find any page on FYNX, show the latest price and FYNX headlines for a market, look up the economic calendar, or explain a trading term.';
      out.chips = ['Gold price and news', 'When is the next CPI?', 'Is the forex market open?', 'Where is the position size calculator?'];
      return out;
    }
    const advice = ADVICE.test(t);
    const definitionRequest = /^(what(?:'s| is| are| does)|define|definition|meaning|explain)\b/.test(t) && !PRICE.test(t);
    if (definitionRequest) await knowledge();
    const asksDefinition = definitionRequest && define(text);
    let markets = asksDefinition ? [] : findMarkets(text);
    const notes = [];
    if (advice) notes.push('FYNX doesn’t give buy, sell or hold advice. Here is the information to help you make your own decision.');

    // 1. Markets: price + FYNX headlines + FYNX TV + related FYNX pages.
    if (!markets.length && (PRICE.test(t) || advice) && !CAL.test(t) && !HOURS.test(t)) {
      const term = words(text).filter(w => !/^(price|prices|quote|stock|stocks|shares|chart|today|doing|how|much|worth|value|trading|buy|sell|hold|should|good|time|invest|investment|rate|performance|up|down)$/.test(w)).join(' ');
      const found = await resolveByName(term);
      if (found) markets = [found];
    }
    if (markets.length) {
      const [d, coverage, library] = await Promise.all([
        market({op: 'quotes', symbols: markets.map(m => m.symbol).join(',')}).catch(() => null),
        headlines(null, Infinity).catch(() => []), videos(null, Infinity).catch(() => []), knowledge()
      ]);
      const rows = d ? quoteRows(d.quotes || {}, markets) : '';
      const label = markets.map(m => m.name !== m.symbol ? m.name : d?.quotes?.[m.symbol]?.name || m.symbol).join(', ');
      const keys = markets.flatMap(m => [m.name, m.symbol.replace(/[=^].*|-USD$|\.\w+$/g, ''), ...(d?.quotes?.[m.symbol]?.name || '').split(/[\s,.]+/).slice(0, 1)]).filter(k => k && k.length > 2);
      const re = keys.length ? new RegExp('\\b(' + [...new Set(keys)].map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i') : null;
      const news = re ? coverage.filter(item => re.test(item.title)).slice(0, 4) : [];
      const vids = re ? library.filter(item => re.test(item.title)).slice(0, 2) : [];
      out.kind = 'market';
      out.ctx.quotes = markets.map(m => { const q = d?.quotes?.[m.symbol]; return q && num(q.price) ? {name: m.name !== m.symbol ? m.name : q.name || m.symbol, price: q.price, changePct: q.changePercent, time: q.asOf || q.time || ''} : null; }).filter(Boolean);
      out.ctx.headlines = news.map(i => ({title: i.title, source: i.source, time: i.publishedAt}));
      out.text = (rows ? 'Here’s the latest on ' + label + '.' : 'Here’s what FYNX has on ' + label + '. The live quote is refreshing; open it in FYNX Terminal for the full chart.');
      if (rows) out.blocks.push(section('Price', rows + '<p class="fr-note">Delayed public quote. Select it to open the full chart in FYNX Terminal.</p>'));
      out.blocks.push(section('FYNX headlines', news.length ? newsRows(news) : '<p class="fr-wait">No FYNX headlines mention ' + esc(label) + ' in the past 24 hours.</p>'));
      if (vids.length) out.blocks.push(section('On FYNX TV', videoRows(vids)));
      const pages = searchPages(markets.map(m => m.name).join(' '), 3);
      if (pages.length) out.blocks.push(section('Related on FYNX', pageRows(pages)));
      out.chips = ['Economic calendar this week', 'Latest market news', 'Is the market open?'];
    }
    // 2. Definitions from the FYNX glossary ("what is NFP?" is a definition, "when is NFP?" is the calendar).
    else if (asksDefinition) {
      const g = define(text);
      out.kind = 'define';
      out.text = g.term + ': ' + g.definition;
      const pages = searchPages(g.term, 3);
      out.blocks.push(section('Learn more on FYNX', pageRows([{url: '/trading-glossary', title: 'Trading glossary', category: 'Every term, explained'}, ...pages])));
      out.chips = ['What is leverage?', 'Where are the lessons?'];
    }
    // 3. Economic calendar.
    else if (CAL.test(t)) {
      const cal = await calendar(), now = Date.now();
      const list = (cal?.list || []).filter(e => e.currency !== 'All');
      const kw = (t.match(/\b(cpi|ppi|pce|nfp|non[- ]?farm|payrolls?|fomc|gdp|pmi|retail sales|unemployment|rate decision|interest rate|jobless claims|consumer sentiment)\b/) || [])[1];
      const kre = kw && new RegExp({nfp: 'non-farm', 'non farm': 'non-farm', payroll: 'non-farm', payrolls: 'non-farm', fomc: 'fomc|federal funds|fed', 'rate decision': 'rate|fomc', unemployment: 'unemployment'}[kw.replace('-', ' ')] || kw, 'i');
      const ccy = (String(text).toUpperCase().match(new RegExp('\\b(' + CCY + ')\\b')) || [])[1];
      let pick = list.filter(e => (!kre || kre.test(e.title)) && (!ccy || e.currency === ccy));
      const upcoming = pick.filter(e => Date.parse(e.time) > now), past = pick.filter(e => Date.parse(e.time) <= now).reverse();
      const show = (kre ? [...upcoming.slice(0, 3), ...past.slice(0, 2)] : upcoming.filter(e => e.impact === 'high').slice(0, 6));
      out.kind = 'calendar';
      out.ctx.events = show.map(e => ({title: e.title, currency: e.currency, time: e.time, forecast: e.forecast, previous: e.previous}));
      out.text = !cal ? 'The economic calendar is loading. Open the calendar for every release this week.' : show.length ? (kre ? 'Here’s ' + kw.toUpperCase() + ' on the FYNX economic calendar' + (ccy ? ' for ' + ccy : '') + '.' : 'Here are the next high-impact releases on the FYNX economic calendar.') : 'No matching release is on this week’s calendar. Next week’s schedule appears as soon as it is published.';
      if (show.length) out.blocks.push(section('Economic calendar', eventRows(show) + '<p class="fr-note">Times are in your time zone. Select a release for its details.</p>'));
      out.blocks.push(section('On FYNX', pageRows([{url: '/calendar', title: 'Economic calendar', category: 'Every release this week'}, {url: '/tools/calendar-alerts', title: 'Event reminder planner', category: 'Set reminders before releases'}])));
      out.chips = ['Gold price and news', 'Is the forex market open?', 'What is NFP?'];
    }
    // 3. Market hours and sessions.
    else if (HOURS.test(t)) {
      const S = [['Sydney', 'Australia/Sydney', 7, 16], ['Tokyo', 'Asia/Tokyo', 9, 18], ['London', 'Europe/London', 8, 17], ['New York', 'America/New_York', 8, 17]];
      const loc = z => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: z, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'}).formatToParts(new Date()).map(x => [x.type, x.value])); return {day: p.weekday, m: +p.hour * 60 + +p.minute}; };
      const nyse = loc('America/New_York');
      const rows = S.map(s => { const l = loc(s[1]), open = !['Sat', 'Sun'].includes(l.day) && l.m >= s[2] * 60 && l.m < s[3] * 60; return '<div class="fr-row fr-session' + (open ? ' is-open' : '') + '"><span class="fr-dot"></span><span class="fr-name">' + esc(s[0]) + ' forex session<small>' + String(Math.floor(l.m / 60)).padStart(2, '0') + ':' + String(l.m % 60).padStart(2, '0') + ' local</small></span><span class="fr-state">' + (open ? 'In window' : 'Outside window') + '</span></div>'; }).join('');
      const weekday = !['Sat', 'Sun'].includes(nyse.day) || (nyse.day === 'Sun' && nyse.m >= 17 * 60);
      const fx = 'Forex is ' + (weekday && !(nyse.day === 'Fri' && nyse.m >= 17 * 60) ? 'within its usual weekly trading window' : 'outside its usual weekly trading window') + ' (Sunday 17:00 to Friday 17:00 New York time). Holidays and broker schedules can differ.';
      const stocks = 'US stocks (NYSE/Nasdaq) normally trade 9:30–16:00 New York time on weekdays. This answer does not verify live exchange status, holidays or early closures; check Market hours and Market holidays below.';
      out.kind = 'hours';
      out.text = /\b(forex|fx|currenc)/.test(t) ? fx + ' ' + stocks : stocks + ' ' + fx;
      out.blocks.push(section('Indicative forex session windows (not live market status)', rows));
      out.blocks.push(section('On FYNX', pageRows([{url: '/tools/market-hours', title: 'Market hours', category: 'Every exchange, in your time zone'}, {url: '/tools/market-holidays', title: 'Market holidays', category: 'Closures and early closes'}])));
      out.chips = ['Next high-impact release', 'Latest market news'];
    }
    // 5. News.
    else if (NEWS.test(t)) {
      const topic = words(text).filter(w => !/^(news|headlines?|happening|going|moving|latest|stories|markets?)$/.test(w));
      const re = topic.length ? new RegExp('\\b(' + topic.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'i') : null;
      const items = await headlines(re, 6);
      out.kind = 'news';
      out.ctx.headlines = items.map(i => ({title: i.title, source: i.source, time: i.publishedAt}));
      out.text = items.length ? 'Here are the latest FYNX headlines' + (re ? ' on ' + topic.join(' ') : '') + '. Each opens as a FYNX brief.' : 'No FYNX headlines match that in the past 24 hours. Try a broader word, or open the newsroom.';
      if (items.length) out.blocks.push(section('FYNX headlines', newsRows(items)));
      out.blocks.push(section('On FYNX', pageRows([{url: '/news', title: 'Newsroom', category: 'Headlines, FYNX TV and podcasts'}, {url: '/news/your-news', title: 'Your News', category: 'Your topics and markets'}])));
      out.chips = ['Gold price and news', 'Bitcoin price', 'Economic calendar this week'];
    }
    // 6. Site help and page search.
    if (!out.text) {
      if (!definitionRequest) await knowledge();
      const faq = FAQ.find(f => f.re.test(t));
      let pages = searchPages(text, 5);
      if (!pages.length && !faq) pages = searchPages(text, 5, true);
      if (faq) { out.text = faq.text; out.blocks.push(section(faq.title, faq.links.map(([h, l]) => linkRow(h, l)).join(''))); }
      if (pages.length) { if (!out.text) out.text = 'Here’s what I found on FYNX.'; out.blocks.push(section(faq ? 'Related pages' : 'Pages on FYNX', pageRows(pages))); }
      if (!out.text) {
        out.kind = 'miss';
        out.text = 'I couldn’t find that on FYNX yet. Try a market name (like gold or NVDA), a tool (like position size), a release (like CPI), or a trading term.';
        out.chips = ['Gold price and news', 'Position size calculator', 'When is the next CPI?', 'Contact support'];
      }
    }
    if (notes.length) out.text = notes.join(' ') + ' ' + out.text;
    out.advice = advice;
    return out;
  }

  /* ------------------------------------------------------------------ AI explanations (fn/assistant.js) */
  const AI_URL = /(^|\.)vercel\.app$/.test(location.hostname) ? '/fn/assistant.js' : 'https://fynxfinanceworld.vercel.app/fn/assistant.js';
  const EXPLAIN = /^(why|how|explain|teach|help me (understand|with)|tell me (about|how|why)|can you explain|what (happens|would|if|causes|drives|moves|makes|affects)|what does .+ mean|what('s| is) the difference|is it (risky|safe|better|worth)|compare|should)\b|\b(vs\.?|versus|difference between|pros and cons|strateg(y|ies)|how (to|do|does|can|should|much should)|why (is|are|did|do|does|has|have)|impact of|affect(s|ed)? (the )?(market|price|stocks?|dollar|gold|rates?))\b/;
  let aiState = null, retryAiAfter = 0, aiProbe;
  function aiEnabled() {
    if (aiState === true || Date.now() < retryAiAfter) return Promise.resolve(aiState === true);
    try { if (sessionStorage.getItem('fynx_ai_enabled') === '1') return Promise.resolve(true); } catch {}
    if (!aiProbe) {
      aiProbe = fetch(AI_URL, {credentials:'omit', signal:window.AbortSignal?.timeout?.(4000)})
        .then(r => r.ok ? r.json() : null).catch(() => null).then(data => {
          aiState = !!data?.enabled;
          if (aiState) { try { sessionStorage.setItem('fynx_ai_enabled', '1'); } catch {} }
          else retryAiAfter = Date.now() + 60000;
          return aiState;
        }).finally(() => { aiProbe = null; });
    }
    return aiProbe;
  }
  async function askAI(question, ctx, history) {
    const ctl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(25000) : undefined;
    const r = await fetch(AI_URL, {method: 'POST', credentials: 'omit', headers: {'Content-Type': 'application/json'}, signal: ctl,
      body: JSON.stringify({question, history, context: {...(ctx || {}), page: document.title.replace(/\s*\|.*$/, '')}})});
    if (r.status === 503) { aiState = false; retryAiAfter = Date.now() + 60000; try { sessionStorage.removeItem('fynx_ai_enabled'); } catch {} }
    if (!r.ok) return null;
    const d = await r.json().catch(() => null);
    return d?.text ? String(d.text) : null;
  }
  async function answer(text, history = [], current = () => true) {
    const local = await answerLocal(text), t = norm(text);
    const wants = local.kind === 'miss' || EXPLAIN.test(t) || (local.advice && local.kind === 'market');
    if (!wants || local.kind === 'hours' || !current() || !(await aiEnabled()) || !current()) return local;
    const ai = await askAI(text, local.ctx, history).catch(() => null);
    if (!ai) return local;
    const out = {...local, text: ai, ai: true};
    if (local.kind === 'miss') { out.blocks = []; out.chips = ['Explain it more simply', 'Which FYNX tool helps with this?', 'What are the risks?']; }
    else if (!out.chips?.length) out.chips = ['Explain it more simply', 'What are the risks?'];
    return out;
  }
  /** Minimal, safe formatting for AI text: paragraphs, "- " lists and **bold**. Everything is escaped first. */
  function rich(text) {
    const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    const out = []; let list = null;
    for (const raw of String(text).replace(/\r/g, '').split('\n')) {
      const line = raw.trim(), item = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (item) { if (!list) { list = []; out.push(list); } list.push(inline(item[1])); continue; }
      list = null;
      if (line) out.push('<p>' + inline(line.replace(/^#+\s*/, '')) + '</p>');
    }
    return out.map(x => Array.isArray(x) ? '<ul>' + x.map(i => '<li>' + i + '</li>').join('') + '</ul>' : x).join('');
  }

  /* ------------------------------------------------------------------ chat UI */
  const KEY = 'fynx_assistant_log_v1';
  let log = [];
  try { log = JSON.parse(sessionStorage.getItem(KEY) || '[]').slice(-20); } catch {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(log.slice(-20))); } catch {} };
  let root, body, input, sendButton, openPanel, turn = 0, busy = false;
  function syncSend() {
    sendButton.disabled = busy || !input.value.trim();
  }
  function welcome() {
    const path = location.pathname;
    const prompts = path.startsWith('/news') || path === '/video'
      ? ['Latest market news', 'When is the next CPI?', 'Why do rate cuts move stocks?']
      : /calculator|journal|learn/.test(path)
        ? ['Where is the position size calculator?', 'What is leverage?', 'Market hours']
        : ['Gold price and news', 'When is the next CPI?', 'Where is the position size calculator?'];
    const intro = document.createElement('div'); intro.className = 'fa-welcome';
    const heading = document.createElement('h2'); heading.textContent = 'What would you like to explore?';
    const choices = document.createElement('div'); choices.className = 'fa-chips';
    for (const prompt of prompts) {
      const button = document.createElement('button'); button.type = 'button';
      button.dataset.faAsk = prompt; button.textContent = prompt; choices.append(button);
    }
    intro.append(heading, choices); body.append(intro);
  }
  function bubble(m) {
    const html = m.who === 'you' ? '<div class="fa-msg fa-you">' + esc(m.text) + '</div>'
      : '<div class="fa-msg fa-bot' + (m.ai ? ' fa-ai' : '') + '">' + (m.ai ? '<span class="fa-ai-tag">✦ FYNX AI</span><div class="fa-rich">' + rich(m.text) + '</div><div class="fa-ai-foot"><span>AI answer · check important facts</span><button type="button" class="fa-copy" data-fa-copy>Copy</button></div>' : '<p>' + esc(m.text) + '</p>') + (m.blocks?.length ? '<div class="fr-rail fa-blocks">' + m.blocks.join('') + '</div>' : '') + (m.chips?.length ? '<div class="fa-chips">' + m.chips.map(c => '<button type="button" data-fa-ask="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' : '') + '</div>';
    body.insertAdjacentHTML('beforeend', html);
  }
  function scrollEnd() { body.scrollTop = body.scrollHeight; }
  async function ask(q) {
    q = String(q || '').trim().slice(0, 500); if (!q || busy) return;
    const request = ++turn;
    busy = true; input.value = ''; syncSend(); body.querySelector('.fa-welcome')?.remove();
    const history = log.slice(-6).map(m => ({role: m.who === 'you' ? 'user' : 'assistant', text: m.text}));
    const you = {who: 'you', text: q}; log.push(you); bubble(you);
    body.insertAdjacentHTML('beforeend', '<div class="fa-msg fa-bot fa-typing" aria-label="Thinking"><i></i><i></i><i></i><span>Checking FYNX data…</span></div>'); scrollEnd();
    let a;
    try { a = await answer(q, history, () => turn === request); } catch { a = {text: 'Something went wrong while searching FYNX. Please try again.', blocks: [], chips: []}; }
    if (turn !== request) return;
    body.querySelector('.fa-typing')?.remove();
    const bot = {who: 'bot', ...a}; log.push(bot); bubble(bot); save();
    const reply = body.lastElementChild;
    if (reply && root.classList.contains('is-open')) {
      body.scrollTop += reply.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
    }
    busy = false; syncSend();
  }
  function build() {
    if (root) return;
    loadCss('/assets/css/fynx-assistant.css?v=20261211-reader-1');
    root = document.createElement('div'); root.className = 'fa-root';
    root.innerHTML = '<button type="button" class="fa-launch" aria-expanded="false" aria-controls="fa-panel"><span aria-hidden="true">✦</span> Ask FYNX</button>'
      + '<dialog id="fa-panel" class="fa-panel" aria-labelledby="fa-title" hidden><div class="fa-head"><div><strong id="fa-title">FYNX Assistant</strong><small>Markets, news and site help</small></div><div class="fa-head-actions"><button type="button" class="fa-new" aria-label="Start a new chat" title="New chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><button type="button" class="fa-close" aria-label="Close assistant" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div></div>'
      + '<div class="fa-body" role="log" aria-label="Conversation" aria-live="polite"></div>'
      + '<form class="fa-form"><label class="fa-sr" for="fa-input">Ask FYNX</label><input id="fa-input" autocomplete="off" maxlength="500" placeholder="Ask about markets, finance or FYNX…" enterkeyhint="send"><button type="submit" aria-label="Send">↑</button></form>'
      + '<p class="fa-foot">For information only. Check AI answers against their sources.</p></dialog>';
    document.body.append(root);
    body = root.querySelector('.fa-body'); input = root.querySelector('#fa-input');
    const panel = root.querySelector('.fa-panel'), launch = root.querySelector('.fa-launch');
    const phone = window.matchMedia?.('(max-width:560px)');
    const closeButton = panel.querySelector('.fa-close');
    const viewport = window.visualViewport;
    function fitViewport() {
      if (!phone?.matches || !root.classList.contains('is-open') || !viewport) return;
      panel.style.setProperty('--fa-visible-height', viewport.height + 'px');
      panel.style.setProperty('--fa-visible-top', viewport.offsetTop + 'px');
    }
    function open() {
      if (panel.open) return;
      loadCss('/assets/css/fynx-rail.css?v=20261204-rail-3');
      panel.hidden = false; root.classList.add('is-open'); launch.setAttribute('aria-expanded', 'true');
      if (!body.childElementCount) { if (log.length) log.forEach(bubble); else welcome(); }
      if (phone?.matches) {
        closeButton.autofocus = true; input.autofocus = false; panel.showModal();
      } else {
        closeButton.autofocus = false; input.autofocus = true; panel.show();
        input.focus({preventScroll: true});
      }
      fitViewport(); scrollEnd();
    }
    openPanel = open;
    sendButton = root.querySelector('.fa-form button');
    input.addEventListener('input', syncSend); syncSend();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    panel.addEventListener('close', () => {
      if (panel.open) return;
      root.classList.remove('is-open'); launch.setAttribute('aria-expanded', 'false'); panel.hidden = true;
      launch.focus({preventScroll: true});
    });
    phone?.addEventListener('change', () => {
      if (panel.open) { panel.close(); open(); }
    });
    // Never sit on top of the floating "Download FYNX" app card: lift the launcher just above it while it is showing.
    const lift = () => {
      const d = document.getElementById('fynxDownload');
      const r = d && !d.classList.contains('is-hidden') && getComputedStyle(d).display !== 'none' && getComputedStyle(d).visibility !== 'hidden' ? d.getBoundingClientRect() : null;
      root.style.setProperty('--fa-lift', r && r.height > 0 ? Math.round(window.innerHeight - r.top + 12) + 'px' : '');
    };
    const card = document.getElementById('fynxDownload');
    if (card) { new MutationObserver(lift).observe(card, {attributes: true, attributeFilter: ['class', 'style']}); window.addEventListener('resize', lift, {passive: true}); lift(); setTimeout(lift, 1500); }
    launch.addEventListener('click', open);
    closeButton.addEventListener('click', () => panel.close());
    root.querySelector('.fa-new').addEventListener('click', () => { ++turn; busy = false; input.value = ''; syncSend(); log = []; save(); body.replaceChildren(); welcome(); });
    root.addEventListener('keydown', e => { if (e.key === 'Escape' && panel.open) { e.preventDefault(); panel.close(); } });
    root.querySelector('.fa-form').addEventListener('submit', e => { e.preventDefault(); ask(input.value); });
    body.addEventListener('click', e => {
      const c = e.target.closest('[data-fa-ask]'); if (c) return ask(c.dataset.faAsk);
      const cp = e.target.closest('[data-fa-copy]');
      if (cp) { const txt = cp.closest('.fa-msg')?.querySelector('.fa-rich')?.innerText || ''; navigator.clipboard?.writeText(txt).then(() => { cp.textContent = 'Copied'; setTimeout(() => { cp.textContent = 'Copy'; }, 1500); }).catch(() => {}); }
    });
  }
  window.FynxAssistant = {answer, answerLocal, rich, findMarkets, searchPages: (t, n) => searchPages(t, n), ask: q => { if (!root) build(); openPanel(); return ask(q); }, _advice: ADVICE};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build, {once: true}); else build();
})();
