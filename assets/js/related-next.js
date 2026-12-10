/* "Continue your research · Useful next steps": turns the plain related-links block (generated into every resource
   page) into a clear set of next steps. It keeps the page's own related links (they stay in the HTML for search engines
   and readers without JavaScript), labels each one, and adds a few FYNX features that fit this page so people find
   tools they did not know existed. Links only; nothing is tracked or saved. */
(function () {
  'use strict';
  const section = document.querySelector('.resource-related');
  if (!section || section.dataset.enhanced || document.documentElement.classList.contains('fynx-embedded')) return;
  section.dataset.enhanced = '1';
  const path = location.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
  const F = {
    trader: ['/terminal#trader', 'Terminal', 'Your trading overview', 'Win rate, expectancy, drawdown and best markets from your own journal.'],
    validator: ['/terminal#tvalid', 'Terminal', 'Check a trade before you take it', 'Test entry, stop and size against your own rules and today’s events.'],
    risk: ['/terminal#trisk', 'Terminal', 'Size any position', 'Forex lots, shares, coins or futures contracts at your exact risk.'],
    plan: ['/terminal#tplan', 'Terminal', 'Write today’s trading plan', 'Limits, markets to avoid and a checklist that the validator enforces.'],
    quant: ['/quant-analyst', 'Quant Analyst', 'Backtest a strategy', 'Run your rules on years of daily data, with costs and an honest verdict.'],
    edge: ['/edge-radar/', 'Edge Radar', 'See today’s market regimes', 'Trend, volatility, event risk and positioning for 17 markets.'],
    macro: ['/macro-desk', 'Macro Desk', 'Follow central banks and rates', 'Decisions, rate paths and the macro story behind the moves.'],
    journal: ['/journal', 'Journal', 'Log a trade in 30 seconds', 'Your records power every statistic, score and review on FYNX.'],
    calendar: ['/calendar', 'Calendar', 'See this week’s releases', 'High-impact events by currency, with forecasts and previous values.'],
    alerts: ['/tools/calendar-alerts', 'Alerts', 'Get reminded before big releases', 'Browser reminders ahead of CPI, payrolls and central-bank decisions.'],
    backtest: ['/tools/strategy-backtester', 'Tool', 'Plain-English backtester', 'Describe a strategy in words and test it with costs included.'],
    quiz: ['/trading-quizzes', 'Learn', 'Test yourself in 2 minutes', 'Short quizzes that find the gaps in your trading knowledge.'],
    psych: ['/trading-psychology', 'Learn', 'Trade with discipline', 'Recognise revenge trading, overtrading and fear of missing out.'],
    research: ['/tools/research-desk', 'Research', 'Ask the Research Desk', 'Questions answered with sources, evidence and counter-evidence.'],
    intel: ['/intelligence/', 'Intelligence', 'Read FYNX Intelligence', 'Positioning, bias and market stories, updated through the day.']
  };
  const pick = (
    /^\/edge-radar/.test(path) ? ['validator', 'quant', 'calendar', 'macro'] :
    /^\/(calendar|tools\/(economic-calendar|market-hours|market-holidays|calendar-alerts))/.test(path) ? ['alerts', 'plan', 'edge', 'macro'] :
    /^\/tools\/(position-size|risk-reward|atr-stop|margin|pip|lot|leverage|drawdown|breakeven|stop)/.test(path) ? ['validator', 'risk', 'journal', 'plan'] :
    /^\/tools\//.test(path) ? ['risk', 'validator', 'journal', 'edge'] :
    /^\/(learn|trading-|risk-management|lessons)/.test(path) ? ['quiz', 'plan', 'journal', 'psych'] :
    /^\/(news|intelligence|markets)/.test(path) ? ['edge', 'macro', 'calendar', 'research'] :
    /^\/(quant-analyst|macro-desk)/.test(path) ? ['backtest', 'edge', 'trader', 'calendar'] :
    ['trader', 'edge', 'quant', 'journal']
  ).map(k => F[k]).filter(f => f[0].split('#')[0].replace(/\/$/, '') !== path.replace(/\/$/, ''));

  const kindOf = href => /^\/tools\//.test(href) ? 'Tool' : /^\/edge-radar/.test(href) ? 'Edge Radar' : /^\/(learn|lessons|trading-)/.test(href) ? 'Learn' :
    /^\/intelligence/.test(href) ? 'Intelligence' : /^\/(news|markets)/.test(href) ? 'Markets' : /^\/explore/.test(href) ? 'Library' : 'Resource';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  function card(href, kind, title, desc, featured) {
    const a = el('a', 'rn-card' + (featured ? ' is-featured' : '')); a.href = href;
    const top = el('span', 'rn-kind', kind); if (featured) top.append(el('em', 'rn-new', 'FYNX tool'));
    a.append(top, el('strong', 'rn-title', title), el('span', 'rn-desc', desc), el('span', 'rn-go', 'Open →'));
    return a;
  }
  const existing = [...section.querySelectorAll('.resource-related-links a[href]')].map(a => ({href: a.getAttribute('href'), title: a.querySelector('strong')?.textContent.trim() || a.textContent.trim(), desc: a.querySelector('span')?.textContent.trim() || ''}));
  const explore = existing.find(x => /^\/explore/.test(x.href));
  const seen = new Set(pick.map(f => f[0].split('#')[0]));
  const related = existing.filter(x => x !== explore && !seen.has(x.href.replace(/\.html$/, '')) && !/basic-calculator/.test(x.href)).slice(0, 3);

  const grid = el('div', 'rn-grid');
  pick.slice(0, Math.max(3, 6 - related.length)).forEach(f => grid.append(card(f[0], f[1], f[2], f[3], true)));
  related.forEach(x => grid.append(card(x.href, kindOf(x.href), x.title.replace(/\s*→$/, ''), x.desc, false)));
  const head = section.querySelector(':scope > div:first-child');
  if (head && !head.querySelector('.rn-lede')) head.append(el('p', 'rn-lede', 'Picked for this page: FYNX tools that take you from reading to a plan, plus related guides.'));
  const foot = el('div', 'rn-foot'), all = el('a', 'rn-all', 'Explore the full FYNX library: tools, guides and research →'); all.href = explore?.href || '/explore';
  foot.append(all);
  const links = section.querySelector('.resource-related-links');
  if (links) links.replaceWith(grid, foot); else section.append(grid, foot);
  section.classList.add('rn-ready');
})();
