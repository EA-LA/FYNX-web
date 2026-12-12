/* FYNX reading tools for news stories (FYNX Intelligence stories and the /news/article reader).
 *
 *   Listen            Reads the story aloud with the browser's own speech (no server, no recording); pause, stop, speed.
 *   Text size         Standard / Large / Extra large, remembered in this browser (Intelligence stories; the reader
 *                     already has its own size control, which is left as it is).
 *   Simple / Full     Simple shows the plain-language parts (overview, what happened, why it matters, how this affects
 *                     you, what to watch); Full adds the market data, analysis and method sections.
 *   How this affects you
 *                     General, plain-language context for the kind of news in the story (rates, inflation, jobs,
 *                     energy, currencies, stocks, housing, trade, crypto), chosen from the story's own title and
 *                     "Why it matters" text. Labelled as general context, never personal advice, and left out when the
 *                     story does not clearly fit a topic. */
(function () {
  'use strict';
  if (window.FynxReadingTools) return;
  const TOPICS = [
    {id: 'rates', re: /\b(fed|fomc|federal reserve|interest rates?|rate (?:cut|hike|decision)s?|central bank|treasur(?:y|ies)|yields?|bonds?|ecb|bank of england|boe|boj|bank of japan)\b/gi, title: 'Borrowing and saving',
      points: ['Central bank rates and government bond yields feed through to what lenders charge for mortgages, car loans and credit cards, usually with a delay.', 'They also move what savings accounts and certificates of deposit pay.', 'If you have a variable-rate loan, check when its rate next resets; fixed-rate loans you already hold do not change.']},
    {id: 'inflation', re: /\b(inflation|cpi|consumer prices?|pce|price index|cost of living|prices rose|prices fell)\b/gi, title: 'Everyday prices',
      points: ['Inflation measures how fast the prices of everyday goods and services are rising on average.', 'When prices rise faster than pay, the same income buys less; cash savings also lose buying power.', 'Your own costs can differ from the average depending on what you spend most on (rent, food, fuel).']},
    {id: 'jobs', re: /\b(jobs?|payrolls?|unemployment|jobless|labou?r market|hiring|layoffs?|wages?|employment)\b/gi, title: 'Jobs and pay',
      points: ['Jobs reports show whether employers are hiring or cutting, which affects how easy it is to find or change work.', 'A strong job market can push wages up; a weakening one can mean fewer openings and slower raises.', 'These figures are often revised in later months.']},
    {id: 'energy', re: /\b(oil|crude|brent|wti|gasoline|petrol|diesel|natural gas|opec|energy prices?|fuel)\b/gi, title: 'Fuel and energy bills',
      points: ['Oil and gas prices feed into petrol and diesel prices, usually within days to weeks.', 'They also affect heating and electricity bills and the cost of transporting goods.', 'Pump prices also depend on local taxes, refining and distribution, so they do not move one-for-one with crude.']},
    {id: 'currency', re: /\b(dollar|euro|yen|pound|sterling|yuan|currenc(?:y|ies)|exchange rates?|forex)\b/gi, title: 'Travel, imports and money abroad',
      points: ['A stronger home currency makes foreign travel and imported goods cheaper; a weaker one makes them dearer.', 'It changes the value of money sent or received from abroad.', 'Companies that sell overseas can see profits rise or fall with currency moves.']},
    {id: 'stocks', re: /\b(stocks?|shares|s&p ?500|nasdaq|dow|equit(?:y|ies)|earnings|wall street)\b/gi, title: 'Savings and retirement accounts',
      points: ['Many pensions, 401(k)s and investment funds hold shares, so stock market moves change their value.', 'Day-to-day swings matter most for money you need soon; long-term savings are usually spread over years.', 'A single day’s move says little about long-term returns.']},
    {id: 'housing', re: /\b(housing|home prices?|house prices?|mortgages?|rents?|real estate|home sales)\b/gi, title: 'Homes and rent',
      points: ['Mortgage rates and home prices decide how much buying a home costs each month.', 'Rents tend to follow local supply and demand more than national headlines.', 'If you plan to buy or refinance, compare offers from several lenders.']},
    {id: 'trade', re: /\b(tariffs?|trade war|trade deal|imports?|exports?|sanctions|customs duties)\b/gi, title: 'Prices of imported goods',
      points: ['Tariffs are taxes on imports; part of the cost is often passed on to shoppers.', 'They can affect jobs in industries that export or rely on imported parts.', 'Effects usually build over months, not overnight.']},
    {id: 'crypto', re: /\b(bitcoin|crypto(?:currenc(?:y|ies))?|ethereum|stablecoins?)\b/gi, title: 'Crypto holdings',
      points: ['Crypto prices can move sharply in hours, so values can change a lot even when nothing else has.', 'Most crypto is not covered by bank deposit insurance.', 'Only risk money you can afford to lose.']}
  ];
  function topicsFor(title, body) {
    const scored = TOPICS.map(t => {
      const inTitle = (String(title).match(t.re) || []).length, inBody = (String(body).match(t.re) || []).length;
      return {t, score: inTitle * 3 + inBody};
    }).filter(x => x.score >= 3).sort((a, b) => b.score - a.score);
    return scored.slice(0, 2).map(x => x.t);
  }
  function affectsSection(topics, cls = '') {
    const s = document.createElement('section'); s.className = ('rt-affects ' + cls).trim(); s.setAttribute('aria-labelledby', 'rt-affects-h'); s.dataset.rtEssential = '';
    s.innerHTML = '<h2 id="rt-affects-h">How this affects you</h2><p class="rt-affects-note">General context about this kind of news, not personal financial advice.</p>';
    for (const t of topics) {
      const b = document.createElement('div'); b.className = 'rt-affects-topic';
      const h = document.createElement('h3'); h.textContent = t.title; b.append(h);
      const ul = document.createElement('ul'); t.points.forEach(p => { const li = document.createElement('li'); li.textContent = p; ul.append(li); }); b.append(ul);
      s.append(b);
    }
    return s;
  }

  /* ---- read aloud ---- */
  const synth = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null;
  const listening = new WeakMap();
  function speakable(root) {
    if (!root || root.hidden || root.getAttribute('aria-busy') === 'true') return [];
    const parts = [];
    const skip = el => el.closest('[data-rt-skip], .rt-bar, .rt-listen, nav, table, figure, script, style, [hidden], [aria-hidden="true"]');
    for (const el of root.querySelectorAll('h1, h2, h3, p, li')) {
      if (skip(el) || el.offsetParent === null) continue;
      const text = el.innerText.replace(/\s+/g, ' ').trim(); if (text.length > 1) parts.push(text);
    }
    return parts;
  }
  function listenControls(getRoot) {
    if (!synth) return null;
    const wrap = document.createElement('div'); wrap.className = 'rt-listen';
    const play = document.createElement('button'); play.type = 'button'; play.className = 'rt-btn'; play.textContent = '▶ Listen';
    const stop = document.createElement('button'); stop.type = 'button'; stop.className = 'rt-btn'; stop.textContent = '■ Stop'; stop.hidden = true;
    const rate = document.createElement('select'); rate.className = 'rt-rate'; rate.setAttribute('aria-label', 'Reading speed');
    for (const [v, l] of [['0.85', 'Slower'], ['1', 'Normal'], ['1.2', 'Faster']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; rate.append(o); }
    rate.value = '1';
    const status = document.createElement('span'); status.className = 'rt-listen-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
    let queue = [], state = 'idle', generation = 0, active = null;
    const paint = () => { play.textContent = state === 'playing' ? '❚❚ Pause' : state === 'paused' ? '▶ Resume' : '▶ Listen'; stop.hidden = state === 'idle'; play.setAttribute('aria-pressed', String(state === 'playing')); };
    const reset = message => {
      // Invalidate callbacks before cancel(), which can synchronously or later
      // dispatch end/error events for a previous utterance.
      const wasActive = state !== 'idle';
      generation++; queue = []; active = null; state = 'idle';
      try { synth.cancel(); } catch {}
      if (message && wasActive) status.textContent = message;
      paint();
    };
    const failed = () => { reset(); status.textContent = 'Audio could not play. Select Listen to try again.'; };
    const next = () => {
      if (state !== 'playing' || active) return;
      if (!queue.length) { state = 'idle'; status.textContent = 'Finished reading.'; paint(); return; }
      try {
        const run = generation, u = new SpeechSynthesisUtterance(queue.shift());
        active = u; // Keep the current utterance alive until its callback arrives.
        u.lang = document.documentElement.lang || 'en'; u.rate = Number(rate.value) || 1;
        const current = () => run === generation && active === u;
        u.onend = () => {
          if (!current()) return;
          active = null;
          // If a paragraph finishes while paused, resume will start the next
          // one; there may no longer be an active platform utterance to resume.
          if (state === 'playing') next();
        };
        u.onerror = () => { if (current()) failed(); };
        synth.speak(u);
      } catch { failed(); }
    };
    play.addEventListener('click', () => {
      try {
        if (state === 'playing') { state = 'paused'; status.textContent = 'Reading paused.'; synth.pause(); }
        else if (state === 'paused') { state = 'playing'; status.textContent = 'Reading aloud.'; synth.resume(); next(); }
        else {
          reset(); queue = speakable(getRoot());
          if (!queue.length) { status.textContent = 'There is no readable story text available yet.'; return; }
          state = 'playing'; status.textContent = 'Reading aloud.';
          // Some engines retain their paused flag after cancel().
          synth.resume(); next();
        }
      } catch { failed(); }
      paint();
    });
    stop.addEventListener('click', () => reset('Reading stopped.'));
    rate.addEventListener('change', () => {
      const name = rate.selectedOptions[0]?.textContent || 'Normal';
      status.textContent = state === 'idle' ? 'Reading speed: ' + name + '.' : 'Reading speed: ' + name + '. Applies to the next paragraph.';
    });
    addEventListener('pagehide', () => reset('Reading stopped. Select Listen to start again.'));
    listening.set(wrap, reset);
    wrap.append(play, stop, rate, status);
    paint();
    return wrap;
  }

  const SIZE_KEY = 'fynx.readingSize.v1', MODE_KEY = 'fynx.readingMode.v1';
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

  /* ---- FYNX Intelligence story pages ---- */
  function intelligence(article) {
    if (article.querySelector('.rt-bar')) return;
    const title = article.dataset.intelTitle || document.querySelector('h1')?.textContent || '';
    const why = document.getElementById('why-h')?.closest('section');
    const overview = document.getElementById('overview-h')?.closest('section');
    const happened = document.getElementById('what-happened-h')?.closest('section');
    const body = [why, overview, happened].filter(Boolean).map(s => s.innerText).join(' ');
    const topics = topicsFor(title, body);
    if (topics.length && why) why.after(affectsSection(topics, why.className));   // same card style as the story's sections
    // Plain-language sections stay in Simple view; data-heavy ones are Full view only.
    for (const id of ['impact-h', 'analysis-h', 'method-h']) document.getElementById(id)?.closest('section')?.setAttribute('data-rt-full', '');
    for (const id of ['related-h', 'sources-h', 'method-h']) document.getElementById(id)?.closest('section')?.setAttribute('data-rt-skip', '');
    const bar = document.createElement('div'); bar.className = 'rt-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Reading tools');
    const size = document.createElement('div'); size.className = 'rt-seg'; size.setAttribute('role', 'group'); size.setAttribute('aria-label', 'Text size');
    const applySize = v => { document.documentElement.dataset.readingSize = v; size.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); };
    for (const [v, l, a] of [['standard', 'A', 'Standard text'], ['large', 'A+', 'Large text'], ['larger', 'A++', 'Extra large text']]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'rt-btn'; b.dataset.v = v; b.textContent = l; b.setAttribute('aria-label', a);
      b.addEventListener('click', () => { applySize(v); set(SIZE_KEY, v); }); size.append(b);
    }
    const mode = document.createElement('div'); mode.className = 'rt-seg'; mode.setAttribute('role', 'group'); mode.setAttribute('aria-label', 'Reading view');
    const applyMode = v => { document.documentElement.dataset.readingMode = v; mode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); };
    for (const [v, l, t] of [['simple', 'Simple', 'The essentials in plain language'], ['full', 'Full', 'Everything, including market data and analysis']]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'rt-btn'; b.dataset.v = v; b.textContent = l; b.title = t;
      b.addEventListener('click', () => {
        if (document.documentElement.dataset.readingMode !== v) listening.get(listen)?.('Reading view changed. Select Listen to read this view.');
        applyMode(v); set(MODE_KEY, v);
      }); mode.append(b);
    }
    const label = (text, node) => { const w = document.createElement('div'); w.className = 'rt-group'; const s = document.createElement('span'); s.textContent = text; w.append(s, node); return w; };
    const listen = listenControls(() => article);
    if (listen) bar.append(label('Listen', listen));
    bar.append(label('Text', size), label('View', mode));
    const h1 = article.querySelector('h1'); const anchor = h1?.closest('header') || h1;
    if (anchor) anchor.after(bar); else article.prepend(bar);
    applySize(['standard', 'large', 'larger'].includes(get(SIZE_KEY)) ? get(SIZE_KEY) : 'standard');
    applyMode(get(MODE_KEY) === 'simple' ? 'simple' : 'full');
  }

  /* ---- /news/article reader (content arrives after load) ---- */
  function reader(main) {
    const content = main.querySelector('[data-reader-content]'); if (!content) return;
    let lastContent = null;
    const add = () => {
      if (content.getAttribute('aria-busy') === 'true' || content.hidden) return false;
      const title = content.querySelector('h1')?.textContent || '';
      if (!title.trim()) return false;
      // Accepted revisions can retain their headline. Match the source text,
      // excluding this enhancement's own generated context and live controls.
      const body = Array.from(content.querySelectorAll('[data-reader-summary], [data-reader-points], [data-reader-context]')).map(el => el.innerText).join(' ').slice(0, 6000);
      const contentKey = JSON.stringify([title, body]);
      if (lastContent === contentKey) return true;
      lastContent = contentKey;
      content.dataset.rtTitle = title; delete content.dataset.rtNone;
      content.querySelector('.rt-affects')?.remove();
      const topics = topicsFor(title, body);
      const after = document.getElementById('reader-key-points') || document.getElementById('reader-brief');
      if (topics.length && after) after.after(affectsSection(topics)); else content.dataset.rtNone = title;
      const tools = main.querySelector('[data-reader-text-size]')?.closest('label')?.parentElement;
      if (tools && !tools.querySelector('.rt-listen')) { const l = listenControls(() => content); if (l) tools.prepend(l); }
      return true;
    };
    add();
    const sourceParts = '[data-reader-title], [data-reader-summary], [data-reader-points], [data-reader-context], [data-reader-questions], [data-reader-numbers], [data-reader-terms]';
    const mo = new MutationObserver(records => {
      const changed = records.some(record => {
        const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (target === content) {
          if (record.type === 'attributes') return true;
          return [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 ? !node.matches('[data-rt-skip], .rt-bar, .rt-affects') : !!node.textContent?.trim());
        }
        return !!target?.closest(sourceParts);
      });
      if (!changed) return;
      // Pending update notifications are outside the article, so playback only
      // stops when a revision is accepted or the source text becomes unavailable.
      listening.get(main.querySelector('.rt-listen'))?.('The story changed. Select Listen to read the current version.');
      add();
    });
    mo.observe(content, {attributes: true, attributeFilter: ['aria-busy', 'hidden'], childList: true, characterData: true, subtree: true});
  }

  function boot() {
    if (!document.getElementById('fynx-rt-css')) { const l = document.createElement('link'); l.id = 'fynx-rt-css'; l.rel = 'stylesheet'; l.href = '/assets/css/reading-tools.css?v=20261211-reading-guide-1'; document.head.append(l); }
    const article = document.querySelector('article.fx-article[data-intel-id]'); if (article) intelligence(article);
    const main = document.querySelector('[data-news-reader]'); if (main) reader(main);
  }
  window.FynxReadingTools = {topicsFor, TOPICS};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once: true}); else boot();
})();
