/* Presentation enhancement for the existing Finance World shell.
 * Existing account, notification, navigation and theme controls keep their nodes
 * and handlers. The original page remains usable if this asset cannot load.
 */
(function () {
  'use strict';

  let clockInterval;
  let quickAddTimer;
  let quickAddAttempts = 0;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function link(label, href, className) {
    const node = element('a', className, label);
    node.href = href;
    return node;
  }

  function searchForm() {
    const form = element('form', 'terminal-header-search');
    form.action = '/explore';
    form.method = 'get';
    form.setAttribute('role', 'search');
    form.setAttribute('aria-label', 'Search Finance World');
    const input = element('input');
    input.type = 'search';
    input.name = 'q';
    input.placeholder = 'Search tools, lessons, market topics';
    input.setAttribute('aria-label', 'Search tools, lessons and market topics');
    const submit = element('button');
    submit.type = 'submit';
    submit.setAttribute('aria-label', 'Search');
    submit.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path></svg>';
    form.append(submit, input);
    return form;
  }

  function quickAdd() {
    const action = link('+ Quick Add', '/journal#quick-add', 'terminal-quick-add');
    action.setAttribute('aria-label', 'Quick Add: add a trade in your journal');
    action.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const nativeAction = document.getElementById('quickAddBtn');
      if (!nativeAction) return;
      event.preventDefault();
      beginQuickAdd();
    });
    return action;
  }

  function yourNews() {
    const action = link('Your News', '/news/your-news', 'terminal-your-news');
    action.setAttribute('aria-label', 'Your News: followed topics and reading history');
    if (location.pathname === '/news/your-news') action.setAttribute('aria-current', 'page');
    return action;
  }

  /* Utility-row entry (Bloomberg "Anywhere" style): same type as API / Pro tools, highlighted amber. */
  function terminalUtility() {
    const action = link('', '/terminal', 'terminal-utility-terminal');
    action.setAttribute('aria-label', 'FYNX Terminal: every market, headline and tool on one live screen');
    const icon = element('span', 'terminal-utility-terminal-icon'); icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg width="13" height="11" viewBox="0 0 13 11" fill="none" stroke="currentColor" stroke-width="1.4"><rect x=".7" y=".7" width="11.6" height="7.2" rx="1"/><path d="M4.5 10.3h4M6.5 7.9v2.4"/></svg>';
    const dot = element('span', 'terminal-utility-terminal-dot'); dot.setAttribute('aria-hidden', 'true');
    action.append(icon, document.createTextNode('FYNX Terminal'), dot);
    if (location.pathname === '/terminal') action.setAttribute('aria-current', 'page');
    return action;
  }

  function cancelQuickAdd() {
    window.clearTimeout(quickAddTimer);
    quickAddTimer = undefined;
    quickAddAttempts = 0;
  }

  function beginQuickAdd() {
    cancelQuickAdd();
    requestQuickAdd();
  }

  function requestQuickAdd() {
    const button = document.getElementById('quickAddBtn');
    const entry = document.getElementById('view-entry');
    if (!button || !entry) return;
    window.clearTimeout(quickAddTimer);
    button.click();
    if (entry.classList.contains('active')) {
      cancelQuickAdd();
      if (typeof entry.scrollIntoView === 'function') entry.scrollIntoView({ block: 'start' });
      return;
    }
    // Journal's native module waits for authentication persistence. Retry its
    // existing action briefly rather than duplicating Journal state or logic.
    if (++quickAddAttempts < 40) quickAddTimer = window.setTimeout(requestQuickAdd, 250);
  }

  function mountTicker(body) {
    const navigation = body.querySelector('.dashboard-container .nav-menu, :scope > .terminal-navigation');
    if (!navigation || body.querySelector('[data-terminal-ticker]')) return;
    const ticker = element('div', 'terminal-ticker-host');
    ticker.dataset.terminalTicker = '';
    ticker.setAttribute('role', 'region');
    ticker.setAttribute('aria-label', 'Market snapshot');
    navigation.after(ticker);
  }

  /* FYNX brand mark (same mark as the FYNX app icon and FYNX Wallet), shown beside the FYNX wordmark. */
  function brandMark(brand) {
    if (!brand || brand.querySelector('.terminal-brand-mark')) return;
    const mark = document.createElement('span');
    mark.className = 'terminal-brand-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML = '<svg viewBox="0 0 44 44" width="34" height="34" focusable="false"><rect width="44" height="44" rx="10" fill="#fff"/><g transform="translate(7 4)" fill="none" stroke="#202122" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 32C3 18 11 3 17 3c9 0 8 15-1 24L7 34M14 5c-3 10 0 20 12 28"/></g></svg>';
    brand.prepend(mark);
    brand.classList.add('terminal-brand-has-mark');
  }
  function utilityBar(dateChip) {
    const bar = element('div', 'terminal-utility');
    bar.setAttribute('role','region');bar.setAttribute('aria-label','Site information');
    const inner = element('div', 'terminal-header-inner');
    const clock = element('div', 'terminal-header-clock');
    const date = dateChip || element('span');
    date.dataset.terminalDate = '';
    const time = element('time');
    time.dataset.terminalTime = '';
    clock.append(date, element('span', 'terminal-clock-separator', '·'), time);
    const sessions = element('div', 'terminal-header-sessions');
    sessions.dataset.terminalSessions = '';
    const actions = element('div', 'terminal-utility-actions');
    actions.append(terminalUtility(), link('API', '/api/'), link('Pro tools & plans', '/pro'));
    if (window.FynxEdition) {
      const label = element('label','terminal-edition');
      const select = element('select'); select.dataset.editionSelect = '';
      select.setAttribute('aria-label','News edition');
      window.FynxEdition.editions.forEach(function (edition) {const option=element('option','',edition.label+' edition');option.value=edition.id;select.append(option);});
      select.value=window.FynxEdition.get();
      // Compact face shown on phones; the real select sits on top (16px text, transparent) so iOS never zooms.
      const face=element('span','terminal-edition-face');face.setAttribute('aria-hidden','true');
      const paint=function(){const e=window.FynxEdition.editions.find(function(x){return x.id===select.value;});face.textContent=e?e.label:'Edition';};
      paint();select.addEventListener('change',paint);document.addEventListener('fynx:edition-change',function(){select.value=window.FynxEdition.get();paint();});
      label.append(face,select);actions.append(label);
    }
    inner.append(clock, sessions, actions);
    bar.append(inner);
    return { bar, actions };
  }

  function mountTopics(body) {
    if (!window.FynxEdition || body.querySelector('.terminal-topic-nav')) return;
    const original=body.querySelector('.dashboard-container .nav-menu, :scope > .terminal-navigation');
    if (!original) return;
    const nav=element('nav','terminal-topic-nav'), inner=element('div','terminal-topic-inner');nav.setAttribute('aria-label','News sections');
    inner.append(link('Newsroom','/news','terminal-topic-home'));
    inner.append(link('Intelligence','/intelligence/','terminal-topic-intel'));
    const personal = yourNews(); personal.classList.add('terminal-topic-personal'); inner.append(personal);
    window.FynxEdition.sections.slice(0,6).forEach(function(section){const a=link(section.label,section.href);if(location.pathname===section.href)a.setAttribute('aria-current','page');inner.append(a);});
    // Feature desks beside the news sections: Businessweek (long reads), Opinion (analysis by topic) and Video (live TV and shows).
    [['Businessweek','/businessweek','terminal-topic-bw'],['Opinion','/opinion','terminal-topic-opinion'],['Video','/video','terminal-topic-video']].forEach(function(item){const a=link(item[0],item[1],item[2]);if(location.pathname.replace(/\.html$/,'')===item[1])a.setAttribute('aria-current','page');inner.append(a);});
    const more=element('details','terminal-topic-more');more.append(element('summary','','More'));
    const menu=element('div','terminal-topic-menu');
    const groups = [
      ['Coverage', [...window.FynxEdition.sections.slice(6).map(s => [s.label, s.href]), ['Opinion', '/opinion'], ['Businessweek', '/businessweek']]],
      ['Watch & listen', [['Video', '/video'], ['Watch & listen', '/news#watch-listen'], ['Official sources', '/news#official-sources']]],
      ['Your workspace', [['Your News', '/news/your-news'], ['Research desk', '/tools/research-desk'], ['Economic calendar', '/calendar'], ['Trading journal', '/journal']]]
    ];
    for (const [title, entries] of groups) {
      const group = element('div', 'terminal-topic-group');
      group.append(element('strong', '', title));
      for (const [label, href] of entries) group.append(link(label, href));
      menu.append(group);
    }
    more.append(menu);inner.append(more);nav.append(inner);original.before(nav);
    function positionMenu() {
      if (!more.open || !window.matchMedia('(max-width:600px)').matches) { menu.style.top=''; return; }
      const bottom = more.querySelector('summary').getBoundingClientRect().bottom;
      menu.style.top = Math.round(bottom) + 'px';
      menu.style.setProperty('--topic-menu-room', Math.max(44, window.innerHeight - bottom - 12) + 'px');
    }
    more.addEventListener('toggle', positionMenu);
    window.addEventListener('resize', positionMenu, {passive:true});
    window.addEventListener('scroll',function(){if(more.open&&window.matchMedia('(max-width:600px)').matches)more.open=false;},{passive:true});
    document.addEventListener('click',function(e){if(more.open&&!more.contains(e.target))more.open=false;});
    // Escape dismisses the expanded news sections without leaving focus inside
    // a hidden disclosure. Keep the handler scoped to this menu.
    more.addEventListener('keydown', function (event) {
      if (event.defaultPrevented || event.key !== 'Escape' || !more.open) return;
      event.preventDefault();
      event.stopPropagation();
      more.open = false;
      more.querySelector('summary').focus();
    });
  }

  // Only warm public navigation documents after intent. Browsers keep normal link
  // handling, history, form submissions and account pages under their own control.
  function warmNavigation() {
    const connection = navigator.connection;
    if (window.matchMedia?.('(prefers-reduced-data: reduce)').matches || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return;
    const destinations = new Set(['/home', '/news', '/video', '/opinion', '/businessweek', '/learn', '/calendar', '/calculator', '/explore', '/intelligence/', '/tools/research-desk',
      ...(window.FynxEdition?.sections || []).map(section => section.href)]);
    const warmed = new Set();
    let timer, candidate;
    const cancel = () => { clearTimeout(timer); candidate = null; };
    function intent(event) {
      const a = event.target.closest?.('.terminal-topic-nav a, .terminal-navigation a, .nav-menu a');
      if (!a || a === candidate) return;
      cancel();
      if (warmed.size >= 3 || a.origin !== location.origin || a.search || a.hash || a.pathname === location.pathname || !destinations.has(a.pathname) || warmed.has(a.href)) return;
      candidate = a;
      timer = setTimeout(() => {
        if (document.hidden) return;
        const hint = document.createElement('link');
        hint.rel = 'prefetch'; hint.href = a.href; hint.as = 'document';
        document.head.append(hint); warmed.add(a.href); candidate = null;
      }, event.type === 'pointerdown' ? 0 : 90);
    }
    document.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') intent(e); }, {passive:true});
    document.addEventListener('pointerout', e => { if (candidate && !candidate.contains(e.relatedTarget)) cancel(); }, {passive:true});
    document.addEventListener('pointerdown', e => { if (e.isPrimary && e.button === 0) intent(e); }, {passive:true});
    document.addEventListener('focusin', intent);
    document.addEventListener('focusout', () => { if (candidate) cancel(); });
  }

  warmNavigation();

  function updateClock() {
    if (document.hidden) return;
    const now = new Date();
    const date = document.querySelector('[data-terminal-date]');
    const time = document.querySelector('[data-terminal-time]');
    if (date) date.textContent = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    if (time) {
      time.dateTime = now.toISOString();
      time.textContent = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
    }
  }

  function startClock() {
    updateClock();
    if (!clockInterval) clockInterval = window.setInterval(updateClock, 30000);
  }

  
  function standardizeHeaderOrder(right) {
    if (!right) return;
    // Desired authenticated order: Your News, Notification bell, Quick Add, Avatar, Profile
    const yourNews = right.querySelector('.terminal-your-news, a[href*="/news/your-news"]');
    const bell = right.querySelector('.icon-btn[title="Notifications"], .terminal-account-bell, button[aria-label="Notifications"]');
    const quick = right.querySelector('.terminal-quick-add, a[href*="quick-add"]');
    const avatar = right.querySelector('#avatarInitials, .user-avatar, .fx-acct');
    const profile = right.querySelector('.terminal-account-profile, a[href*="/profile"], a[href*="/auth/login"]');
    const nodes = [yourNews, bell, quick, avatar, profile].filter(Boolean);
    // Move them to the end in the required order (preserves other chips/links that precede them)
    nodes.forEach(function (node) { if (node.parentElement === right) right.appendChild(node); });
  }

  function enhanceWorkspace(body, topBar) {
    const logo = body.querySelector('.nav-logo');
    const left = topBar.querySelector('.top-bar-left') || element('div', 'top-bar-left');
    const right = topBar.querySelector('.top-bar-right');
    if (!logo || !right) return false;

    const utility = utilityBar(topBar.querySelector('#dateChip'));
    body.querySelector('.dashboard-container').before(utility.bar);
    const api = right.querySelector('a[href="/api/"]');
    if (api) utility.actions.querySelector('a[href="/api/"]').replaceWith(api);
    const accountLinks = topBar.querySelector('#publicAccountLinks');
    if (accountLinks) {
      const pro = accountLinks.querySelector('a[href="/pro"]');
      if (pro) utility.actions.querySelector('a[href="/pro"]').replaceWith(pro);
      right.append(accountLinks);
    }

    const title = topBar.querySelector('.page-title');
    if (title && !left.contains(title)) left.append(title);
    left.append(searchForm());
    if (!left.isConnected) topBar.prepend(left);
    const brand = link('', '/', 'terminal-brand');
    brand.setAttribute('aria-label', 'FYNX Finance World home');
    const existingWordmark = logo.querySelector('h1');
    if (existingWordmark) brand.append(existingWordmark);
    else brand.append(element('strong', '', 'FYNX'));
    brand.append(element('span', 'terminal-brand-subtitle', 'FINANCE WORLD'));
    brandMark(brand);
    logo.append(brand);
    topBar.prepend(logo);
    right.prepend(yourNews());
    right.insertBefore(quickAdd(), right.querySelector('#avatarInitials') || accountLinks || null);
    topBar.classList.add('terminal-masthead');
    body.querySelectorAll('.nav-item.active').forEach(function (item) { item.setAttribute('aria-current', 'page'); });
    standardizeHeaderOrder(right);
    return true;
  }

  /* Same account controls as the workspace pages (bell, photo menu, Profile) for pages
     whose original header has none, so the masthead looks and works the same everywhere. */
  function accountActions() {
    if (document.getElementById('avatarInitials')) return null;
    const box = element('div', 'terminal-account');
    const bell = link('', '/notifications', 'icon-btn terminal-account-bell');
    bell.title = 'Notifications';
    bell.setAttribute('aria-label', 'Notifications');
    bell.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>';
    // Profile and notifications settings page: direct navigation to management UI.
    if (location.pathname === '/profile' || location.pathname === '/notifications') {
      bell.addEventListener('click', function () { location.href = '/notifications'; });
    }
    const avatar = element('div', 'user-avatar');
    avatar.id = 'avatarInitials';
    const account = link('Sign in', '/auth/login?returnTo=' + encodeURIComponent(location.pathname + location.search), 'terminal-account-profile');
    const paint = function () {
      const signedIn = !!(window.FynxIdentity && window.FynxIdentity.uid);
      account.textContent = signedIn ? 'Profile' : 'Sign in';
      account.href = signedIn ? '/profile' : '/auth/login?returnTo=' + encodeURIComponent(location.pathname + location.search);
    };
    paint();
    window.addEventListener('fynx:identity', paint);
    // Same order as the workspace pages' header: Profile, then the bell, then the photo.
    box.append(account, bell, avatar);
    import('/assets/js/account-identity.js?v=20261206-clean-urls-1').catch(function () {});
    if (!document.querySelector('script[data-fx-account-menu]')) {
      const menu = document.createElement('script');
      menu.src = '/assets/js/account-menu.js?v=20261206-clean-urls-1';
      menu.defer = true;
      menu.dataset.fxAccountMenu = '1';
      document.head.append(menu);
    }
    return box;
  }

  function enhancePublic(body, header) {
    const container = header.querySelector('.nav-container') || header;
    const utility = utilityBar();
    if (header.id === 'header') header.prepend(utility.bar);
    else header.before(utility.bar);
    const brand = container.querySelector('.logo, .discovery-brand, .brand');
    if (!brand) return false;
    header.classList.add('terminal-masthead');
    container.classList.add('terminal-public-masthead');
    brand.classList.add('terminal-brand');
    brandMark(brand);
    if (brand.classList.contains('discovery-brand') || brand.classList.contains('brand')) {
      Array.from(brand.childNodes).filter(function (node) { return node.nodeType === 3 && node.textContent.trim(); }).forEach(function (node) {
        node.replaceWith(element('strong', '', node.textContent.replace('↗︎', '').trim()));
      });
      const subtitle = brand.querySelector('span');
      if (subtitle) subtitle.classList.add('terminal-brand-subtitle');
    }
    if (brand.classList.contains('logo')) {
      brand.append(element('small', 'terminal-brand-subtitle', 'FINANCE WORLD'));
      brand.setAttribute('role', 'link');
      brand.setAttribute('tabindex', '0');
      brand.setAttribute('aria-label', 'FYNX Finance World home');
      brand.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') brand.click();
      });
    }
    if(body.classList.contains('edge-page')){const wordmark=brand.querySelector('strong');if(wordmark&&!wordmark.textContent.endsWith(' '))wordmark.append(document.createTextNode(' '));}
    brand.after(searchForm());

    // The landing page's original category dropdowns remain available in the
    // utility row. Their original IDs and click handlers are preserved.
    if (header.id === 'header') {
      const categories = container.querySelector(':scope > nav');
      if (categories) {
        categories.classList.add('terminal-category-links');
        utility.actions.prepend(categories);
        const term = utility.actions.querySelector('.terminal-utility-terminal'); if (term) utility.actions.prepend(term);
        // The utility row already provides API; keep one visible destination.
        categories.querySelectorAll('a[href="/api/"], a[href="api/"], a[href="../../api/"]').forEach(action => { const item = action.closest('li'); if (item) item.remove(); else action.remove(); });
      }
      const quickActions = container.querySelector('.fynx-top-actions');
      if (quickActions) {
        quickActions.querySelectorAll('a.fynx-network-btn').forEach(function (action) {
          const path = new URL(action.href, location.href).pathname;
          if (path === '/home' || path === '/pro') {
            action.classList.add('terminal-utility-native-link');
            utility.actions.append(action);
          }
        });
        quickActions.prepend(yourNews(), quickAdd());
      }
      const refreshMenuPosition = function () {
        document.documentElement.style.setProperty('--header-h', header.getBoundingClientRect().height + 'px');
      };
      refreshMenuPosition();
      if (typeof ResizeObserver === 'function') new ResizeObserver(refreshMenuPosition).observe(header);
    } else {
      const actions = container.querySelector(':scope > nav');
      if (actions) {
        actions.prepend(yourNews(), quickAdd());
        const account = accountActions();
        if (account) actions.append(account);
      }
    }
    standardizeHeaderOrder(container.querySelector(':scope > nav') || container);
    return true;
  }

  function enhance() {
    const body = document.body;
    if (!body || !body.hasAttribute('data-fynx-terminal') || body.classList.contains('terminal-masthead-ready')) return;
    const workspaceHeader = body.querySelector('.dashboard-container .top-bar');
    const publicHeader = body.querySelector('#header, .discovery-header, .pro-nav');
    const ready = workspaceHeader ? enhanceWorkspace(body, workspaceHeader) : publicHeader ? enhancePublic(body, publicHeader) : false;
    if (!ready) return;
    body.classList.add('terminal-masthead-ready');
    const workspaceNav = body.querySelector('.dashboard-container .nav-menu, :scope > .terminal-navigation');
    if (workspaceNav && !workspaceNav.querySelector('a[href="/quant-analyst"]')) {
      const research = workspaceNav.querySelector('a[href="/tools/research-desk"]');
      if (research) { const quant = link('Quant Analyst', '/quant-analyst', research.className.replace(/active/g, '').trim()); quant.append(element('span', 'quant-new-badge', 'NEW')); if (/^\/quant-analyst(?:\.html)?\/?$/.test(location.pathname)) quant.setAttribute('aria-current','page'); research.after(quant); }
    }
    if (workspaceNav && !workspaceNav.querySelector('a[href="/edge-radar/"]')) {
      const quant=workspaceNav.querySelector('a[href="/quant-analyst"]');
      if(quant){const edge=link('Edge Radar','/edge-radar/',quant.className.replace(/active/g,'').trim());edge.append(element('span','quant-new-badge','NEW'));if(location.pathname.startsWith('/edge-radar'))edge.setAttribute('aria-current','page');quant.after(edge);}
    }
    if (workspaceNav && !workspaceNav.querySelector('a[href="/macro-desk"]')) {
      const edge=workspaceNav.querySelector('a[href="/edge-radar/"]');
      if(edge){const macro=link('Macro Desk','/macro-desk',edge.className.replace(/active/g,'').trim());macro.append(element('span','quant-new-badge','NEW'));if(/^\/macro-desk(?:\.html)?\/?$/.test(location.pathname))macro.setAttribute('aria-current','page');edge.after(macro);}
    }
    mountTopics(body);
    mountTicker(body);
    if(body.classList.contains('edge-page')&&window.matchMedia('(max-width:639px)').matches){const current=workspaceNav?.querySelector('[aria-current="page"]');if(current)workspaceNav.scrollLeft=current.offsetLeft-workspaceNav.offsetLeft-workspaceNav.clientWidth/2+current.clientWidth/2;}
    startClock();
    document.addEventListener('visibilitychange', updateClock);
    window.addEventListener('pagehide', function () { window.clearInterval(clockInterval); clockInterval = null; cancelQuickAdd(); });
    window.addEventListener('pageshow', startClock);
    if (location.hash === '#quick-add') beginQuickAdd();
    window.addEventListener('hashchange', function () {
      if (location.hash === '#quick-add') beginQuickAdd();
      else cancelQuickAdd();
    });
    
    // Mount shared notification dropdown only on regular pages.
    // Profile and notifications keep direct navigation (button click handler above).
    // mountNotificationBell itself guards against duplicate mounting via dataset.
    const isSettingsPage = location.pathname === '/profile' || location.pathname === '/notifications';
    if (!isSettingsPage && !document.body.dataset.fynxBellMounted) {
      document.body.dataset.fynxBellMounted = '1';
      import('/assets/js/account-ui.js?v=20261210-account-home-trader-1').then(function (m) {
        if (m.mountNotificationBell) m.mountNotificationBell();
      }).catch(function (err) {
        console.warn('[FYNX] notification dropdown unavailable', err && err.message);
      });
    }
    // Auto news ingestion (uses existing ingestNewsNotifications).
    if (!document.querySelector('script[data-fynx-auto-news]')) {
      const s = document.createElement('script');
      s.src = '/assets/js/auto-news-ingest.js?v=20261210-account-home-trader-1';
      s.defer = true;
      s.dataset.fynxAutoNews = '1';
      document.head.append(s);
    }

    document.dispatchEvent(new CustomEvent('fynx:terminal-header', { bubbles: true }));
  }

  // Deferred scripts execute while readyState is "interactive", before
  // DOMContentLoaded. fynx-nav renders on that event, so both "loading" and
  // "interactive" must wait for it before enhancing the rendered shell.
  function scheduleEnhancement() { queueMicrotask(enhance); }
  if (document.readyState !== 'complete') {
    document.addEventListener('DOMContentLoaded', scheduleEnhancement, { once: true });
    // Also cover a late-injected script after DOMContentLoaded but before load.
    window.addEventListener('load', scheduleEnhancement, { once: true });
  } else scheduleEnhancement();
})();
