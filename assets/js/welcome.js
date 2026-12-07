/* Welcome / thank-you page. Shows the celebration and tour only after the membership service confirms a paid plan.
   A plan query parameter never decides what is unlocked. Membership status does not confirm a new payment. */
(function () {
  'use strict';
  const P = window.FYNXPlan;
  const $ = id => document.getElementById(id);
  const show = id => { for (const s of ['wlChecking', 'wlPending', 'wlGuest', 'wlWelcome']) $(s).hidden = s !== id; };
  if (!P) { show('wlPending'); return; }
  const TOURS = {
    starter: [
      ['Your Pro workspace', 'Journal intelligence, the position risk planner, scenario comparison, trading process review, CSV export and research watchlists are now open in Pro tools. Save up to 25 workspaces.', 'Open Pro tools', '/pro?tool=analytics#workbench', 'PRO TOOLS'],
      ['More room in the Terminal', 'You now get 15 advanced analyses, 12 strategy backtests and 5 AI forecasts a day across the Quant and Strategy labs.', 'Open the QUANT desk', '/terminal?desk=quant', 'TERMINAL'],
      ['Plan every trade', 'Size positions from your stop and account risk before you enter, then compare scenarios side by side.', 'Open position risk', '/pro?tool=risk#workbench', 'RISK'],
      ['Review your process', 'Your Journal now feeds analytics and process reviews. Record trades, then let the review show what is working.', 'Open the Journal', '/journal', 'JOURNAL']
    ],
    plus: [
      ['The QUANT desk', 'Live order flow from the Kraken order book, the 50-stock panic detector, Monte Carlo VaR, volatility clustering, intraday seasonality, factor neutrality and regime momentum, side by side.', 'Open the QUANT desk', '/terminal?desk=quant', 'QUANT LAB'],
      ['Write a strategy in plain English', 'Type “buy when RSI(2) is below 10 and close is above the 200-day average”, then test it bar by bar with costs and an out-of-sample check.', 'Open the backtester', '/terminal#btest', 'BACKTEST'],
      ['Build a better portfolio', 'Minimum variance, maximum Sharpe, risk parity and hierarchical risk parity, compared walk-forward after costs.', 'Open the optimizer', '/terminal#optim', 'STRATEGY LAB'],
      ['Run the Kronos AI model', 'The open-source Kronos foundation model for candlesticks runs on your device and samples many possible futures for any market: a forecast range, checked on past data.', 'Open Kronos', '/terminal#kronos', 'AI'],
      ['Stress test your portfolio', 'Your seventh Pro tool shows how separate positions affect the whole account under price shocks.', 'Open stress testing', '/pro?tool=portfolio#workbench', 'PRO TOOLS']
    ],
    pro: [
      ['No more limits', 'Every analysis, backtest and AI forecast in the Terminal is unlimited. Run as many ideas as you can think of.', 'Open the STRATEGY desk', '/terminal?desk=strategy', 'UNLIMITED'],
      ['The QUANT desk', 'Live order flow, the panic detector, Monte Carlo VaR, volatility, seasonality, factor and momentum labs on one screen.', 'Open the QUANT desk', '/terminal?desk=quant', 'QUANT LAB'],
      ['Drawdown simulation', 'Your eighth Pro tool runs 500 simulated paths to show the drawdowns your rules could produce before you commit risk.', 'Open drawdown simulation', '/pro?tool=simulation#workbench', 'PRO TOOLS'],
      ['Unlimited Kronos AI forecasts', 'Run the open-source Kronos foundation model on any market as often as you like, including the larger Kronos-small and 32-path forecast ranges.', 'Open Kronos', '/terminal#kronos', 'AI'],
      ['Strategy research loop', 'Backtest in plain English, optimise portfolios and check forecasts out of sample, as often as you like.', 'Open the backtester', '/terminal#btest', 'BACKTEST'],
      ['Keep everything', 'Save up to 500 workspaces and come back to any analysis from any device you sign in on.', 'Open Pro tools', '/pro?tool=analytics#workbench', 'WORKSPACES']
    ]
  };
  const LEADS = {
    starter: 'Your Essential plan is active. Your Pro workspace and a bigger daily allowance in the Terminal are ready right now.',
    plus: 'Your Plus plan is active. Every Terminal lab is open with room to work: 60 analyses, 50 backtests and 25 AI forecasts a day.',
    pro: 'Your Professional plan is active. Everything in FYNX is open, with no daily limits anywhere.'
  };
  let step = 0, steps = [], activeMembership = null;
  function paintAllowance() {
    const m = P.meter('analysis');
    $('wlToday').textContent = Number.isFinite(m.limit) ? `${m.left} of ${m.limit} analyses left` : 'Unlimited';
  }
  function renderStep() {
    const host = $('wlSteps'); host.replaceChildren();
    host.setAttribute('role', 'tabpanel');
    host.setAttribute('aria-labelledby', 'wlStepTab' + step);
    host.tabIndex = 0;
    const [title, text, cta, href, tag] = steps[step];
    const d = document.createElement('div'); d.className = 'wl-step';
    const num = document.createElement('div'); num.className = 'num'; const nb = document.createElement('b'); nb.textContent = String(step + 1).padStart(2, '0'); num.append(nb, '/' + String(steps.length).padStart(2, '0'));
    const body = document.createElement('div');
    const t = document.createElement('span'); t.className = 'tag'; t.textContent = tag;
    const h = document.createElement('h3'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = text;
    const a = document.createElement('a'); a.className = 'wl-btn'; a.href = href; a.textContent = cta + ' →';
    body.append(t, h, p, a); d.append(num, body); host.append(d);
    $('wlDots').querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i === step); b.setAttribute('aria-selected', String(i === step)); b.tabIndex = i === step ? 0 : -1; });
    $('wlPrev').disabled = step === 0;
    $('wlNext').textContent = step === steps.length - 1 ? $('wlStart').textContent : 'Next →';
  }
  function paintMembership(membership) {
    const owner = membership.tier === 'pro' && membership.owner === true;
    $('wlPlan').textContent = owner ? P.OWNER_LABEL : P.NAMES[membership.tier];
    $('wlPrice').textContent = owner ? 'Lifetime · complimentary' : P.PRICES[membership.tier] + ' / month';
  }
  function welcome(membership) {
    const {tier, uid} = membership;
    activeMembership = {tier, uid};
    show('wlWelcome');
    const name = P.NAMES[tier];
    document.title = `FYNX Finance World | Welcome to ${name}`;
    $('wlKick').textContent = `${name.toUpperCase()} MEMBERSHIP ACTIVE`;
    $('wlTitle').textContent = `Thank you. Welcome to FYNX ${name}.`;
    $('wlLead').textContent = LEADS[tier];
    paintMembership(membership);
    paintAllowance();
    const perks = $('wlPerks'); perks.replaceChildren();
    P.PERKS[tier].forEach((x, i) => { const li = document.createElement('li'); li.textContent = x; li.style.animationDelay = (i * 90) + 'ms'; perks.append(li); });
    $('wlStart').href = tier === 'starter' ? '/pro?tool=analytics#workbench' : tier === 'pro' ? '/terminal?desk=strategy' : '/terminal?desk=quant';
    $('wlStart').textContent = tier === 'starter' ? 'Open your Pro workspace →' : 'Open your Terminal →';
    steps = TOURS[tier]; step = 0;
    const dots = $('wlDots'); dots.replaceChildren();
    dots.setAttribute('aria-label', 'Membership tour steps');
    steps.forEach(([title], i) => { const b = document.createElement('button'); b.type = 'button'; b.id = 'wlStepTab' + i; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'wlSteps'); b.setAttribute('aria-label', 'Tour step ' + (i + 1) + ': ' + title); b.addEventListener('click', () => { step = i; renderStep(); }); dots.append(b); });
    renderStep();
    try { localStorage.setItem('fynx.welcome.seen', tier); } catch (_) {}
  }
  // Tour step tabs: Left/Right/Home/End move between steps (standard tab-list keys).
  $('wlDots').addEventListener('keydown', e => {
    if (!steps.length) return;
    const to = {ArrowLeft: step - 1, ArrowRight: step + 1, Home: 0, End: steps.length - 1}[e.key];
    if (to === undefined) return;
    e.preventDefault(); step = (to + steps.length) % steps.length; renderStep();
    $('wlDots').querySelectorAll('button')[step].focus();
  });
  $('wlPrev').addEventListener('click', () => { if (step > 0) { step--; renderStep(); } });
  $('wlNext').addEventListener('click', () => { if (step < steps.length - 1) { step++; renderStep(); } else location.href = $('wlStart').href; });
  $('wlTourBtn').addEventListener('click', () => $('wlTour').scrollIntoView({behavior: 'smooth', block: 'start'}));
  // Usage synchronization completes after membership verification. Track identity
  // even while checking: an old response must not reopen a tour after an auth change.
  let latest = null, verification = null;
  const identity = s => s?.signedIn && typeof s.uid === 'string' && s.uid ? s.uid : null;
  const membershipView = s => s?.signedIn ? 'wlPending' : 'wlGuest';
  P.onChange(s => {
    const previous = latest;
    latest = s;
    if (verification?.bound && identity(s) !== verification.uid) {
      verification = null;
      show(membershipView(s));
      return;
    }
    if (!activeMembership) {
      if (!verification && previous && identity(previous) !== identity(s)) show(membershipView(s));
      return;
    }
    if (!s.signedIn || s.verified !== true || s.uid !== activeMembership.uid || s.tier !== activeMembership.tier) {
      activeMembership = null;
      show(membershipView(s));
      return;
    }
    // Owner access and a paid Professional subscription share the same tier.
    // Refresh the displayed billing label even when the tier and account stay the same.
    paintMembership(s);
    paintAllowance();
  });
  async function check() {
    const attempt = {bound: false, uid: null};
    verification = attempt;
    activeMembership = null;
    show('wlChecking');
    const current = () => verification === attempt;
    const finish = id => {
      if (!current()) return;
      verification = null;
      show(id);
    };
    try {
      const initial = await P.ready();
      if (!current()) return;
      // ready() is a cached promise; a newer auth event takes precedence on retry.
      const s = latest || initial;
      if (!latest) latest = s;
      if (!s?.signedIn) { finish('wlGuest'); return; }
      const uid = identity(s);
      if (!uid) { finish('wlPending'); return; }
      attempt.uid = uid;
      attempt.bound = true;
      for (let i = 0; i < 6; i++) {
        if (!current()) return;
        const before = latest;
        const r = await P.refresh();
        if (!current()) return;
        if (!r?.signedIn) { finish('wlGuest'); return; }
        if (identity(r) !== uid) { finish('wlPending'); return; }
        // If an event arrived during the request, its membership must agree with
        // the response. Never use a stale paid result after a newer revocation.
        const confirmed = latest !== before ? latest : r;
        if (r.verified === true && confirmed?.verified === true &&
            identity(confirmed) === uid && confirmed.tier === r.tier &&
            (confirmed.owner === true) === (r.owner === true) &&
            ['starter', 'plus', 'pro'].includes(r.tier)) {
          welcome(confirmed);
          verification = null;
          return;
        }
        await new Promise(res => setTimeout(res, 2500));
      }
      finish('wlPending');
    } catch (_) {
      finish('wlPending');
    }
  }
  $('wlRetry').addEventListener('click', check);
  check();
})();
