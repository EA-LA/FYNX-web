/* FYNX "Understanding Currency Pair Behavior" box (site-qa run 152).
 * The reader sets up two currency-pair positions (pair, buy/sell, size in base
 * units, price and, when needed, a rate that turns the quote currency into the
 * account currency) and one currency that strengthens by a percentage.
 *   Buying BASE/QUOTE = long BASE, short QUOTE. Selling = the reverse.
 *   Pip size = 0.01 when the quote is JPY, otherwise 0.0001.
 *   Pip value (quote) = size x pip size; in the account currency x conversion.
 *   Conversion (1 QUOTE in ACCOUNT): 1 when account = quote, 1 / price when
 *     account = base, otherwise the rate the reader enters.
 *   Scenario: currency X gains p% against every other currency, the others stay
 *     unchanged against each other. f(c) = 1 + p/100 for c = X, else 1.
 *     New price = price x f(base) / f(quote); new conversion = conversion x
 *     f(quote) / f(account). P&L = side x size x (new price - price), in quote,
 *     converted at the new conversion.
 *   Exposure by currency (account currency): base +side x size x price x conv,
 *     quote the same amount with the opposite sign.
 * Examples are made up, not live quotes. Inputs stay in this browser
 * (localStorage), never in the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxPairExposure = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-pair-exposure-v1';
  const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
  const PAIRS = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'USD/CAD', 'AUD/USD', 'NZD/USD', 'EUR/GBP', 'EUR/JPY', 'GBP/JPY', 'EUR/CHF', 'AUD/JPY', 'EUR/AUD', 'GBP/CHF'];
  const SIZE_MAX = 1e9;
  const MOVE_LIMIT = 50;
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  function parseNumber(text) {
    let s = String(text == null ? '' : text).replace(/−/g, '-').replace(/\s+/g, '').replace(/%$/, '');
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }

  function split(pair) {
    const m = /^([A-Z]{3})\/([A-Z]{3})$/.exec(String(pair || ''));
    if (!m || !CURRENCIES.includes(m[1]) || !CURRENCIES.includes(m[2]) || m[1] === m[2]) return null;
    return { base: m[1], quote: m[2] };
  }
  const pipSize = (quote) => (quote === 'JPY' ? 0.01 : 0.0001);

  // How 1 unit of the quote currency is turned into the account currency.
  function conversionMode(base, quote, account) {
    if (account === quote) return 'same';
    if (account === base) return 'inverse';
    return 'rate';
  }

  function validate(p, name, account) {
    const s = split(p.pair);
    if (!s) return `${name}: choose a currency pair.`;
    if (p.side !== 'buy' && p.side !== 'sell') return `${name}: choose buy or sell.`;
    if (!Number.isFinite(p.size) || p.size <= 0 || p.size > SIZE_MAX) return `${name}: enter the size in ${s.base} (base currency units), for example 10000, up to 1,000,000,000.`;
    if (!Number.isFinite(p.price) || p.price <= 0 || p.price >= 100000) return `${name}: enter the price of 1 ${s.base} in ${s.quote}, above 0.`;
    if (conversionMode(s.base, s.quote, account) === 'rate' && (!Number.isFinite(p.rate) || p.rate <= 0 || p.rate >= 100000)) return `${name}: your account is in ${account}, so enter what 1 ${s.quote} is worth in ${account} (above 0).`;
    return '';
  }

  function position(p, account, mover, move) {
    const { base, quote } = split(p.pair);
    const sign = p.side === 'buy' ? 1 : -1;
    const pip = pipSize(quote);
    const mode = conversionMode(base, quote, account);
    const conv = mode === 'same' ? 1 : mode === 'inverse' ? 1 / p.price : p.rate;
    const f = (c) => (c === mover ? 1 + move / 100 : 1);
    const newPrice = p.price * f(base) / f(quote);
    const newConv = conv * f(quote) / f(account);
    const change = newPrice - p.price;
    const pnlQuote = sign * p.size * change;
    const notional = p.size * p.price * conv; // account currency, at today's price
    return {
      pair: p.pair, base, quote, side: p.side, sign, size: p.size, price: p.price, mode,
      pip, conv,
      quoteAmount: clean(p.size * p.price),
      pipValueQuote: clean(p.size * pip),
      pipValueAccount: p.size * pip * conv,
      moverRole: mover === base ? 'base' : mover === quote ? 'quote' : 'neither',
      newPrice, pips: clean(change / pip),
      pnlQuote, pnlAccount: pnlQuote * newConv,
      exposure: [{ ccy: base, value: sign * notional }, { ccy: quote, value: -sign * notional }],
    };
  }

  function analyse(input) {
    const account = input.account, mover = input.mover;
    if (!CURRENCIES.includes(account)) return { error: 'Choose your account currency.' };
    if (!CURRENCIES.includes(mover)) return { error: 'Choose the currency that strengthens.' };
    if (!Number.isFinite(input.move) || input.move <= -MOVE_LIMIT || input.move > MOVE_LIMIT || input.move === 0) return { error: 'Enter how much that currency strengthens in percent, between −50 and 50 but not 0 (a negative number means it weakens).' };
    const ea = validate(input.a || {}, 'Pair A', account);
    if (ea) return { error: ea };
    const eb = validate(input.b || {}, 'Pair B', account);
    if (eb) return { error: eb };
    const a = position(input.a, account, mover, input.move);
    const b = position(input.b, account, mover, input.move);
    const net = {};
    for (const e of a.exposure.concat(b.exposure)) net[e.ccy] = (net[e.ccy] || 0) + e.value;
    const exposure = Object.keys(net)
      .map((ccy) => ({ ccy, value: Math.abs(net[ccy]) < 1e-6 * (a.size + b.size) ? 0 : net[ccy] }))
      .sort((x, y) => Math.abs(y.value) - Math.abs(x.value) || CURRENCIES.indexOf(x.ccy) - CURRENCIES.indexOf(y.ccy));
    const moverExp = exposure.find((e) => e.ccy === mover);
    return {
      account, mover, move: input.move, a, b, exposure,
      moverExposure: moverExp ? moverExp.value : 0,
      total: a.pnlAccount + b.pnlAccount,
      sameWay: a.moverRole !== 'neither' && b.moverRole !== 'neither' && Math.sign(a.pnlAccount) === Math.sign(b.pnlAccount),
    };
  }

  const minus = (v) => (v < 0 ? '−' : '');
  function group(n, d) {
    const [i, f] = Math.abs(n).toFixed(d).split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : '');
  }
  const moneyDigits = (ccy) => (ccy === 'JPY' ? 0 : 2);
  function money(v, ccy, signed) {
    const d = moneyDigits(ccy);
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return (r < 0 ? '−' : signed && r > 0 ? '+' : '') + group(r, d) + ' ' + ccy;
  }
  const priceDigits = (quote) => (quote === 'JPY' ? 3 : 5);
  const price = (v, quote) => v.toFixed(priceDigits(quote));
  function pips(v) {
    const r = Math.abs(v) < 0.05 ? 0 : v;
    return (r < 0 ? '−' : r > 0 ? '+' : '') + group(r, 1) + ' pips';
  }
  const rateText = (v) => {
    const d = v >= 100 ? 2 : v >= 1 ? 4 : Math.min(8, 3 - Math.floor(Math.log10(v)));
    return v.toFixed(d);
  };

  function exposureText(p) {
    const long = p.sign > 0 ? p.base : p.quote, short = p.sign > 0 ? p.quote : p.base;
    const longAmt = p.sign > 0 ? p.size : p.quoteAmount, shortAmt = p.sign > 0 ? p.quoteAmount : p.size;
    return `Long ${group(longAmt, longAmt % 1 ? 2 : 0)} ${long}, short ${group(shortAmt, shortAmt % 1 ? 2 : 0)} ${short}`;
  }
  function conversionText(p, account) {
    if (p.mode === 'same') return `Not needed: P&L is already in ${account}`;
    if (p.mode === 'inverse') return `1 ${p.quote} = 1 ÷ ${price(p.price, p.quote)} = ${rateText(p.conv)} ${account}`;
    return `1 ${p.quote} = ${rateText(p.conv)} ${account} (your rate)`;
  }

  function priceEffect(p, res) {
    const word = res.move > 0 ? 'stronger' : 'weaker';
    if (p.moverRole === 'neither') return `${res.mover} is in neither side of ${p.pair}, so its price does not change here; only the conversion into ${res.account} can.`;
    const up = (p.moverRole === 'base') === (res.move > 0);
    return `${res.mover} is the ${p.moverRole} currency of ${p.pair}, so a ${word} ${res.mover} pushes the price ${up ? 'up' : 'down'} (${price(p.price, p.quote)} → ${price(p.newPrice, p.quote)}).`;
  }

  function explain(res) {
    const parts = [priceEffect(res.a, res), priceEffect(res.b, res)];
    const pct = Math.abs(res.move);
    const word = res.move > 0 ? 'strengthens' : 'weakens';
    if (res.a.pair === res.b.pair && res.a.side === res.b.side) parts.push('Both rows are the same pair in the same direction: they add up to one bigger position.');
    else if (res.sameWay) parts.push(`Both positions ${res.a.pnlAccount < 0 ? 'lose' : 'gain'} when ${res.mover} ${word}: they share the same ${res.mover} exposure, so together they behave like one bigger position, not two separate ideas.`);
    else if (res.a.moverRole !== 'neither' && res.b.moverRole !== 'neither' && Math.sign(res.a.pnlAccount) !== Math.sign(res.b.pnlAccount) && res.a.pnlAccount !== 0 && res.b.pnlAccount !== 0) parts.push(`The two positions react in opposite directions to ${res.mover}, so they partly offset each other on this move.`);
    const me = res.moverExposure;
    if (res.mover !== res.account) {
      if (me !== 0) parts.push(`Net, you are ${me > 0 ? 'long' : 'short'} about ${money(Math.abs(me), res.account)} worth of ${res.mover}; a ${pct}% move in ${res.mover} against the rest is roughly ${money(me * res.move / 100, res.account, true)} before costs.`);
      else parts.push(`Net, your ${res.mover} exposure is about zero, so a move in ${res.mover} alone mostly cancels out.`);
    } else {
      parts.push(`${res.mover} is your account currency: when it ${word}, anything you hold in other currencies is worth ${res.move > 0 ? 'less' : 'more'} in ${res.account}, even in a pair that does not contain ${res.mover}.`);
    }
    if (res.a.mode === 'rate' || res.b.mode === 'rate') parts.push(`The conversion into ${res.account} uses the rate you entered${res.mover === res.account || [res.a.quote, res.b.quote].includes(res.mover) ? ', moved by the same scenario' : ''}; check your broker’s rate.`);
    parts.push('Spread, swap and fees are left out. Check your broker’s contract size and pip convention: some quote a fifth or third decimal (a “pipette”).');
    return parts.join(' ');
  }

  const FIELDS = ['cpAccount', 'cpMover', 'cpMove', 'cpPairA', 'cpSideA', 'cpSizeA', 'cpPriceA', 'cpRateA', 'cpPairB', 'cpSideB', 'cpSizeB', 'cpPriceB', 'cpRateB'];
  const PRESETS = {
    lesson: ['USD', 'USD', '1', 'EUR/USD', 'buy', '10000', '1.1000', '', 'USD/JPY', 'buy', '10000', '150.00', ''],
    same: ['USD', 'USD', '1', 'EUR/USD', 'buy', '10000', '1.1000', '', 'USD/CHF', 'sell', '10000', '0.8800', ''],
    cross: ['EUR', 'JPY', '2', 'GBP/JPY', 'buy', '10000', '190.00', '0.0061', 'AUD/USD', 'sell', '20000', '0.6600', '0.92'],
  };

  function mount(doc) {
    const box = doc.getElementById('cpBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('cpStatus'), out = f('cpResult'), body = f('cpBody'), expBody = f('cpExpBody'), note = f('cpNote');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    const allowed = (el, v) => el.tagName !== 'SELECT' || Array.from(el.options).some((o) => o.value === v);
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) {
          const v = saved[id];
          if (typeof v === 'string' && v.length <= 20 && allowed(f(id), v)) f(id).value = v;
        }
      }
    } catch (e) { /* ignore unreadable saved values */ }

    const side = (s) => ({
      pair: f('cpPair' + s).value,
      side: f('cpSide' + s).value,
      size: parseNumber(f('cpSize' + s).value),
      price: parseNumber(f('cpPrice' + s).value),
      rate: parseNumber(f('cpRate' + s).value),
    });
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
    }
    function labels() {
      const account = f('cpAccount').value;
      for (const s of ['A', 'B']) {
        const sp = split(f('cpPair' + s).value);
        if (!sp) continue;
        f('cpSizeLabel' + s).textContent = `Size (${sp.base})`;
        f('cpPriceLabel' + s).textContent = `Price (${sp.quote} per ${sp.base})`;
        const mode = conversionMode(sp.base, sp.quote, account);
        const wrap = f('cpRateWrap' + s);
        wrap.hidden = mode !== 'rate';
        f('cpRateLabel' + s).textContent = `1 ${sp.quote} in ${account}`;
      }
    }
    function row(tbody, label, a, b, cls) {
      const tr = doc.createElement('tr');
      if (cls) tr.className = cls;
      [label, a, b].forEach((text, i) => {
        if (text === undefined) return;
        const td = doc.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) td.scope = 'row';
        td.textContent = text;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    function render() {
      labels();
      const res = analyse({
        account: f('cpAccount').value,
        mover: f('cpMover').value,
        move: parseNumber(f('cpMove').value),
        a: side('A'),
        b: side('B'),
      });
      body.textContent = '';
      expBody.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const acc = res.account;
      f('cpColA').textContent = res.a.pair;
      f('cpColB').textContent = res.b.pair;
      f('cpPipA').textContent = money(res.a.pipValueAccount, acc);
      f('cpPipASub').textContent = `${res.a.pair}: ${money(res.a.pipValueQuote, res.a.quote)} per ${res.a.pip} pip`;
      f('cpPipB').textContent = money(res.b.pipValueAccount, acc);
      f('cpPipBSub').textContent = `${res.b.pair}: ${money(res.b.pipValueQuote, res.b.quote)} per ${res.b.pip} pip`;
      f('cpTotal').textContent = money(res.total, acc, true);
      f('cpTotalSub').textContent = `if ${res.mover} ${res.move > 0 ? 'strengthens' : 'weakens'} ${Math.abs(res.move)}%`;
      const me = res.moverExposure;
      if (res.mover === acc) {
        const held = res.exposure.filter((e) => e.ccy !== acc).reduce((s, e) => s + e.value, 0);
        f('cpNet').textContent = 'Your account currency';
        f('cpNetSub').textContent = Math.abs(held) < 0.005 ? 'net holdings in other currencies are about zero' : `net ${held > 0 ? 'held in' : 'owed in'} other currencies: ${money(Math.abs(held), acc)}`;
      } else {
        f('cpNet').textContent = me === 0 ? `About 0 ${res.mover}` : `${me > 0 ? 'Long' : 'Short'} ${res.mover}`;
        f('cpNetSub').textContent = me === 0 ? 'the two positions cancel' : `worth ${money(Math.abs(me), acc)}`;
      }
      row(body, 'Base / quote', `${res.a.base} / ${res.a.quote}`, `${res.b.base} / ${res.b.quote}`);
      row(body, 'Position', exposureText(res.a), exposureText(res.b), 'cp-wrap');
      row(body, 'Pip size', String(res.a.pip), String(res.b.pip));
      row(body, 'Pip value (quote)', money(res.a.pipValueQuote, res.a.quote), money(res.b.pipValueQuote, res.b.quote));
      row(body, `Into ${acc}`, conversionText(res.a, acc), conversionText(res.b, acc), 'cp-wrap');
      row(body, `Pip value (${acc})`, money(res.a.pipValueAccount, acc), money(res.b.pipValueAccount, acc));
      row(body, `Price if ${res.mover} ${res.move > 0 ? '+' : '−'}${Math.abs(res.move)}%`, price(res.a.newPrice, res.a.quote), price(res.b.newPrice, res.b.quote));
      row(body, 'Move', pips(res.a.pips), pips(res.b.pips));
      row(body, 'P&L (quote)', money(res.a.pnlQuote, res.a.quote, true), money(res.b.pnlQuote, res.b.quote, true));
      row(body, `P&L (${acc})`, money(res.a.pnlAccount, acc, true), money(res.b.pnlAccount, acc, true), 'cp-total');
      for (const e of res.exposure) row(expBody, e.ccy, e.value === 0 ? 'Flat' : e.value > 0 ? 'Long' : 'Short', money(Math.abs(e.value), acc), e.ccy === res.mover ? 'cp-mover' : '');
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

  return { CURRENCIES, PAIRS, PRESETS, FIELDS, parseNumber, split, pipSize, conversionMode, validate, position, analyse, explain, money, pips, exposureText };
});
