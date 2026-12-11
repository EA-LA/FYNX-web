/* FYNX "Understanding Currency Pair Behavior" box (site-qa run 151).
 * The reader enters two currency pairs, each with a price, a position size in
 * units of the base currency and the pip size, plus one account currency.
 *   Exposure: long `units` of the base, short `units x price` of the quote.
 *   Pip value in the quote currency = units x pip size.
 *   Account conversion (value of 1 unit of the quote currency in the account):
 *     account = quote -> 1; account = base -> 1 / price; otherwise the reader
 *     enters the rate (it is not looked up: no live quote is used).
 *   Spread cost = spread in pips x pip value.
 *   "Currency X strengthens by s%" against the other currency of the pair:
 *     X is the base  -> new price = price x (1 + s/100)
 *     X is the quote -> new price = price / (1 + s/100)
 *     X not in pair  -> no direct effect (a cross moves on the other two).
 *   Result of a long position = units x (new price - price), in the quote
 *   currency, converted at the rate after the move (account = base uses
 *   1 / new price; an entered rate is held unchanged, an approximation).
 * Examples are made up. Inputs stay in this browser (localStorage), never in
 * the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxPairPip = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-pair-pip-v1';
  const PIPS = ['auto', '0.0001', '0.01'];
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  function parseNumber(text) {
    const s = String(text == null ? '' : text).replace(/−/g, '-').replace(/[\s,]+/g, '').replace(/%$/, '');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }
  const parseOptional = (text) => (String(text == null ? '' : text).trim() === '' ? null : parseNumber(text));

  function parseCode(text) {
    const s = String(text == null ? '' : text).trim().toUpperCase();
    return /^[A-Z]{3}$/.test(s) ? s : '';
  }

  function parsePair(text) {
    const s = String(text == null ? '' : text).trim().toUpperCase().replace(/\s+/g, '');
    const m = /^([A-Z]{3})[/\-_.]?([A-Z]{3})$/.exec(s);
    if (!m || m[1] === m[2]) return null;
    return { base: m[1], quote: m[2], name: `${m[1]}/${m[2]}` };
  }

  // Conventional pip: 0.01 when the quote currency is the Japanese yen, otherwise 0.0001.
  function pipSize(pair, choice) {
    if (choice === '0.0001') return 0.0001;
    if (choice === '0.01') return 0.01;
    return pair && pair.quote === 'JPY' ? 0.01 : 0.0001;
  }

  // How the account conversion works for this pair: 'quote', 'base' or 'rate' (reader-entered).
  function conversionKind(pair, account) {
    if (!pair || !account) return 'rate';
    if (account === pair.quote) return 'quote';
    if (account === pair.base) return 'base';
    return 'rate';
  }

  function validatePair(p, name, account) {
    if (!p.pair) return `${name}: enter a currency pair as two three-letter codes, such as EUR/USD.`;
    if (!Number.isFinite(p.price) || p.price <= 0 || p.price > 1e6) return `${name}: enter the price of ${p.pair.name}, a positive number.`;
    if (!Number.isFinite(p.units) || p.units <= 0 || p.units > 1e9) return `${name}: enter the position size in units of ${p.pair.base}, a positive number (10,000 units is a mini lot).`;
    if (!PIPS.includes(p.pipChoice)) return `${name}: choose the pip size.`;
    if (conversionKind(p.pair, account) === 'rate' && (!Number.isFinite(p.rate) || p.rate <= 0 || p.rate > 1e6)) {
      return `${name}: your account is in ${account}, which is not in ${p.pair.name}. Enter what 1 ${p.pair.quote} is worth in ${account}, from your broker or a source you trust.`;
    }
    if (p.spread != null && (!Number.isFinite(p.spread) || p.spread < 0 || p.spread > 1000)) return `${name}: spread must be between 0 and 1,000 pips, or left blank.`;
    return '';
  }

  function strengthEffect(pair, ccy, pct) {
    if (!ccy || pct == null) return { role: 'none' };
    if (ccy === pair.base) return { role: 'base', factor: 1 + pct / 100 };
    if (ccy === pair.quote) return { role: 'quote', factor: 1 / (1 + pct / 100) };
    return { role: 'absent' };
  }

  function pairResult(p, account, ccy, pct) {
    const pip = pipSize(p.pair, p.pipChoice);
    const kind = conversionKind(p.pair, account);
    const conv = kind === 'quote' ? 1 : kind === 'base' ? 1 / p.price : p.rate;
    const pipQuote = clean(p.units * pip);
    const pipAccount = clean(pipQuote * conv);
    const out = {
      pair: p.pair,
      price: p.price,
      units: p.units,
      pip,
      pipChoice: p.pipChoice,
      kind,
      conv: clean(conv),
      quoteAmount: clean(p.units * p.price),
      pipQuote,
      pipAccount,
      spread: p.spread,
      spreadAccount: p.spread == null ? null : clean(p.spread * pipAccount),
      effect: strengthEffect(p.pair, ccy, pct),
    };
    if (out.effect.factor) {
      const newPrice = p.price * out.effect.factor;
      const convAfter = kind === 'base' ? 1 / newPrice : conv;
      out.newPrice = clean(newPrice);
      out.movePips = clean((newPrice - p.price) / pip);
      out.longQuote = clean(p.units * (newPrice - p.price));
      out.longAccount = clean(p.units * (newPrice - p.price) * convAfter);
    }
    return out;
  }

  function analyse(input) {
    const account = parseCode(input.account);
    if (!account) return { error: 'Enter your account currency as a three-letter code, such as USD.' };
    const ccy = input.strong == null || String(input.strong).trim() === '' ? '' : parseCode(input.strong);
    if (input.strong != null && String(input.strong).trim() !== '' && !ccy) return { error: 'Enter the currency that strengthens as a three-letter code, such as USD, or leave it blank.' };
    let pct = null;
    if (ccy) {
      pct = parseNumber(input.pct);
      if (!Number.isFinite(pct) || pct === 0 || Math.abs(pct) > 20) return { error: `Enter how much ${ccy} strengthens, in percent, between −20 and 20 (negative means it weakens), not 0.` };
    }
    const sides = { a: input.a, b: input.b };
    for (const [k, name] of [['a', 'Pair A'], ['b', 'Pair B']]) {
      const err = validatePair(sides[k], name, account);
      if (err) return { error: err };
    }
    return { account, ccy, pct, a: pairResult(sides.a, account, ccy, pct), b: pairResult(sides.b, account, ccy, pct) };
  }

  const group = (v, dp) => {
    const s = Math.abs(v).toFixed(dp);
    const [i, d] = s.split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? '.' + d : '');
  };
  // Money: 2 decimals, or 0 for large yen-style amounts over 10,000.
  function money(v, code) {
    const dp = Math.abs(v) >= 10000 ? 0 : 2;
    return `${v < 0 ? '−' : ''}${group(v, dp)} ${code}`;
  }
  const signedMoney = (v, code) => (v > 0 ? '+' : '') + money(v, code);
  function priceText(v, pip) {
    const dp = pip >= 0.01 ? 3 : 5;
    return group(v, dp);
  }
  const pipsText = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${group(v, 1)} pips`;

  function explain(res) {
    const parts = [];
    if (res.ccy) {
      const verb = res.pct > 0 ? 'strengthens' : 'weakens';
      const amount = `${group(res.pct, 2).replace(/\.?0+$/, '')}%`;
      const say = (r) => {
        if (r.effect.role === 'base') return `${r.pair.name} ${res.pct > 0 ? 'rises' : 'falls'} because ${res.ccy} is its base currency`;
        if (r.effect.role === 'quote') return `${r.pair.name} ${res.pct > 0 ? 'falls' : 'rises'} because ${res.ccy} is its quote currency`;
        return `${r.pair.name} has no ${res.ccy} in it, so it only moves if ${r.pair.base} and ${r.pair.quote} react differently to the ${res.ccy} move`;
      };
      parts.push(`If ${res.ccy} ${verb} by ${amount} against the other currency: ${say(res.a)}; ${say(res.b)}.`);
    }
    const ra = res.a, rb = res.b;
    if (ra.pipAccount > 0 && rb.pipAccount > 0) {
      const big = ra.pipAccount >= rb.pipAccount ? ra : rb;
      const small = big === ra ? rb : ra;
      const ratio = big.pipAccount / small.pipAccount;
      if (ratio >= 1.05) parts.push(`One pip is worth ${group(ratio, 2)} times as much in ${big.pair.name} as in ${small.pair.name} at these sizes, so the same stop in pips risks different money.`);
      else parts.push(`At these sizes one pip is worth about the same in both pairs.`);
    }
    if (ra.kind === 'rate' || rb.kind === 'rate') parts.push(`The ${res.account} conversion you entered is held fixed; in practice it moves too, so check it when you size a trade.`);
    if (ra.kind === 'base' || rb.kind === 'base') parts.push(`When your account currency is the base, a pip is worth 1 ÷ price of the account currency, so its value changes as the price moves.`);
    return parts.join(' ');
  }

  const FIELDS = ['cpAcct', 'cpStrong', 'cpPct', 'cpPairA', 'cpPriceA', 'cpUnitsA', 'cpPipA', 'cpRateA', 'cpSpreadA', 'cpPairB', 'cpPriceB', 'cpUnitsB', 'cpPipB', 'cpRateB', 'cpSpreadB'];
  const PRESETS = {
    worked: ['USD', 'USD', '1', 'EUR/USD', '1.1000', '10000', 'auto', '', '0.8', 'USD/JPY', '150.00', '10000', 'auto', '', '1.2'],
    eur: ['EUR', 'USD', '1', 'EUR/USD', '1.1000', '10000', 'auto', '', '0.8', 'GBP/JPY', '190.00', '10000', 'auto', '0.0061', '2.5'],
    cross: ['USD', 'USD', '1', 'EUR/GBP', '0.8500', '10000', 'auto', '1.27', '1.0', 'GBP/USD', '1.2700', '10000', 'auto', '', '1.0'],
  };

  function mount(doc) {
    const box = doc.getElementById('cpBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('cpStatus'), out = f('cpResult'), body = f('cpBody'), note = f('cpNote');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) {
          const v = saved[id];
          if (typeof v !== 'string' || v.length > 20) continue;
          if (f(id).tagName === 'SELECT' && !PIPS.includes(v)) continue;
          f(id).value = v;
        }
      }
    } catch (e) { /* ignore unreadable saved values */ }

    const side = (s) => ({
      pair: parsePair(f('cpPair' + s).value),
      price: parseNumber(f('cpPrice' + s).value),
      units: parseNumber(f('cpUnits' + s).value),
      pipChoice: f('cpPip' + s).value,
      rate: parseNumber(f('cpRate' + s).value),
      spread: parseOptional(f('cpSpread' + s).value),
    });
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
    }
    // Show the conversion field only where the account currency is not in the pair.
    function syncRates() {
      const account = parseCode(f('cpAcct').value);
      for (const s of ['A', 'B']) {
        const pair = parsePair(f('cpPair' + s).value);
        const wrap = f('cpRateWrap' + s);
        const kind = conversionKind(pair, account);
        wrap.hidden = !(pair && account && kind === 'rate');
        if (pair && account) f('cpRateLabel' + s).textContent = `1 ${pair.quote} in ${account}`;
      }
    }
    function row(label, a, b, cls) {
      const tr = doc.createElement('tr');
      if (cls) tr.className = cls;
      [label, a, b].forEach((text, i) => {
        const td = doc.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) td.scope = 'row';
        td.textContent = text;
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
    function render() {
      syncRates();
      const res = analyse({
        account: f('cpAcct').value,
        strong: f('cpStrong').value,
        pct: f('cpPct').value,
        a: side('A'),
        b: side('B'),
      });
      body.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const acct = res.account;
      for (const s of ['A', 'B']) {
        const r = res[s.toLowerCase()];
        f('cpHead' + s).textContent = r.pair.name;
        f('cpPipVal' + s).textContent = money(r.pipAccount, acct);
        f('cpPipSub' + s).textContent = `per pip · ${money(r.pipQuote, r.pair.quote)} before conversion`;
      }
      const a = res.a, b = res.b;
      row('Long position', `${group(a.units, 0)} ${a.pair.base}`, `${group(b.units, 0)} ${b.pair.base}`);
      row('Short position', money(a.quoteAmount, a.pair.quote), money(b.quoteAmount, b.pair.quote));
      row('Pip size', String(a.pip), String(b.pip));
      row('Pip value (quote currency)', money(a.pipQuote, a.pair.quote), money(b.pipQuote, b.pair.quote));
      const convText = (r) => (r.kind === 'quote' ? 'none (account = quote)' : r.kind === 'base' ? `÷ price (account = base)` : `× ${r.conv} (your rate)`);
      row(`Conversion to ${acct}`, convText(a), convText(b), 'cp-sub');
      row(`Pip value (${acct})`, money(a.pipAccount, acct), money(b.pipAccount, acct), 'cp-key');
      row(`10 pips (${acct})`, money(a.pipAccount * 10, acct), money(b.pipAccount * 10, acct));
      if (a.spread != null || b.spread != null) {
        const sp = (r) => (r.spread == null ? '—' : `${money(r.spreadAccount, acct)} (${group(r.spread, 1)} pips)`);
        row(`Spread cost (${acct})`, sp(a), sp(b));
      }
      if (res.ccy) {
        const word = `${res.ccy} ${res.pct > 0 ? '+' : '−'}${group(Math.abs(res.pct), 2).replace(/\.?0+$/, '')}%`;
        const np = (r) => (r.effect.factor ? priceText(r.newPrice, r.pip) : 'no direct effect');
        const mv = (r) => (r.effect.factor ? pipsText(r.movePips) : '—');
        const pl = (r) => (r.effect.factor ? signedMoney(r.longAccount, acct) : '—');
        row(`If ${word}: price`, np(a), np(b), 'cp-head');
        row('Move in pips', mv(a), mv(b), 'cp-sub');
        row(`Long result (${acct})`, pl(a), pl(b), 'cp-sub');
      }
      note.textContent = explain(res);
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-cp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vals = PRESETS[btn.getAttribute('data-cp-preset')];
        if (!vals) return;
        FIELDS.forEach((id, i) => { f(id).value = vals[i]; });
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { PRESETS, FIELDS, parseNumber, parseCode, parsePair, pipSize, conversionKind, validatePair, strengthEffect, pairResult, analyse, explain, money, priceText };
});
