/* FYNX "Rates Cross-Asset Impact" box (site-qa run 150).
 * The reader enters two episodes of a rise or fall in a government bond yield.
 * For each: the change in the nominal yield and in the inflation-indexed (real)
 * yield of the same maturity, in basis points, the observation window and,
 * optionally, how a stock index, the home currency and gold moved over the same
 * window, in percent.
 *   Inflation compensation (breakeven) change = nominal change - real change
 *   Driver: the part with the same sign as the nominal move carries it.
 *     real share = real / nominal. >= 2/3 'mostly real yields', <= 1/3 'mostly
 *     inflation compensation', otherwise 'both'. A net move under 3 bp is 'little
 *     net change' (or 'offsetting' when the two parts are each 10 bp or more).
 *   Reaction per 10 bp of nominal yield = asset % / nominal bp x 10, shown only
 *     when the nominal move is at least 5 bp.
 * The split says how much of the move was real yields and how much inflation
 * compensation; it does not say whether real yields moved on growth, policy or a
 * term premium, and breakevens also carry risk and liquidity premiums. Examples are
 * made up. Inputs stay in this browser (localStorage), never in the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxRatesCrossAsset = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-rates-cross-asset-v1';
  const BP_LIMIT = 500;
  const PCT_LIMIT = 50;
  const SMALL = 3; // bp: below this the net nominal move is treated as little change
  const OFFSET = 10; // bp: both parts at least this big while the net is small = offsetting
  const SCALE_MIN = 5; // bp: smallest nominal move a reaction is scaled by
  const WINDOWS = { '1d': 'one day', '1w': 'one week', '1m': 'one month', '3m': 'three months' };
  const ASSETS = [
    { key: 'stocks', label: 'Stock index' },
    { key: 'currency', label: 'Home currency' },
    { key: 'gold', label: 'Gold' },
  ];
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  function parseNumber(text) {
    const s = String(text == null ? '' : text).replace(/−/g, '-').replace(/\s+/g, '').replace(/(bp|%)$/i, '');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }
  const parseOptional = (text) => (String(text == null ? '' : text).trim() === '' ? null : parseNumber(text));

  function validateEpisode(e, name) {
    if (!Number.isFinite(e.nominal) || Math.abs(e.nominal) > BP_LIMIT) return `${name}: enter the change in the nominal yield in basis points, between −500 and 500 (25 means +0.25 percentage points).`;
    if (!Number.isFinite(e.real) || Math.abs(e.real) > BP_LIMIT) return `${name}: enter the change in the real (inflation-indexed) yield in basis points, between −500 and 500.`;
    if (!Object.prototype.hasOwnProperty.call(WINDOWS, e.window)) return `${name}: choose the observation window.`;
    for (const a of ASSETS) {
      const v = e[a.key];
      if (v != null && (!Number.isFinite(v) || Math.abs(v) > PCT_LIMIT)) return `${name}: ${a.label.toLowerCase()} change must be a percentage between −50 and 50, or left blank.`;
    }
    return '';
  }

  function driver(nominal, real) {
    const be = clean(nominal - real);
    if (Math.abs(nominal) < SMALL) {
      if (Math.abs(real) >= OFFSET && Math.abs(be) >= OFFSET && Math.sign(real) !== Math.sign(be)) return 'offsetting';
      return 'flat';
    }
    const share = real / nominal;
    if (share >= 2 / 3) return 'real';
    if (share <= 1 / 3) return 'inflation';
    return 'both';
  }

  const DRIVER_TEXT = {
    real: 'Mostly real yields',
    inflation: 'Mostly inflation compensation',
    both: 'Both parts',
    flat: 'Little net change',
    offsetting: 'Offsetting parts',
  };

  function episode(e) {
    const nominal = clean(e.nominal);
    const real = clean(e.real);
    const breakeven = clean(nominal - real);
    const d = driver(nominal, real);
    const out = { nominal, real, breakeven, driver: d, window: e.window, realShare: Math.abs(nominal) < SMALL ? null : clean(real / nominal) };
    out.reactions = ASSETS.map((a) => {
      const v = e[a.key];
      if (v == null) return { key: a.key, label: a.label, pct: null, per10: null };
      return { key: a.key, label: a.label, pct: clean(v), per10: Math.abs(nominal) >= SCALE_MIN ? clean((v / nominal) * 10) : null };
    });
    return out;
  }

  function analyse(input) {
    const ea = validateEpisode(input.a || {}, 'Episode A');
    if (ea) return { error: ea };
    const eb = validateEpisode(input.b || {}, 'Episode B');
    if (eb) return { error: eb };
    const a = episode(input.a);
    const b = episode(input.b);
    const res = { a, b, sameWindow: a.window === b.window };
    res.similarMove = Math.abs(a.nominal) >= SCALE_MIN && Math.sign(a.nominal) === Math.sign(b.nominal) && Math.abs(a.nominal - b.nominal) <= Math.max(5, 0.25 * Math.max(Math.abs(a.nominal), Math.abs(b.nominal)));
    res.differentDriver = a.driver !== b.driver;
    res.opposite = ASSETS.map((x, i) => {
      const pa = a.reactions[i].pct, pb = b.reactions[i].pct;
      return pa != null && pb != null && Math.abs(pa) >= 0.1 && Math.abs(pb) >= 0.1 && Math.sign(pa) !== Math.sign(pb) ? x.key : null;
    }).filter(Boolean);
    return res;
  }

  const minus = (v) => (v < 0 ? '−' : v > 0 ? '+' : '');
  const bp = (v) => {
    const r = Math.abs(v) < 0.05 ? 0 : v;
    const d = Math.abs(r - Math.round(r)) < 1e-9 ? 0 : 1;
    return (r === 0 ? '0' : minus(r) + Math.abs(r).toFixed(d)) + ' bp';
  };
  const pct = (v, d = 1) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return (r === 0 ? '' : minus(r)) + Math.abs(r).toFixed(d) + '%';
  };

  function shareText(ep) {
    if (ep.realShare == null) return ep.driver === 'offsetting' ? 'the two parts cancel out' : 'net move under 3 bp';
    if (ep.realShare < 0 || ep.realShare > 1) return 'the two parts moved in opposite directions';
    const r = Math.round(ep.realShare * 100);
    return `real yields ${r}% · inflation ${100 - r}%`;
  }

  function describe(ep, name) {
    const dir = ep.nominal > 0 ? 'rose' : 'fell';
    switch (ep.driver) {
      case 'real':
        if (ep.realShare > 1) return `In ${name} the nominal yield ${dir} ${bp(Math.abs(ep.nominal)).replace(/^\+/, '')}: real yields moved even more (${bp(ep.real)}) while inflation compensation went the other way (${bp(ep.breakeven)}). A move led by real yields fits a change in growth expectations, the expected policy path or the term premium; the split alone cannot tell those apart.`;
        return `In ${name} the nominal yield ${dir} ${bp(Math.abs(ep.nominal)).replace(/^\+/, '')} and real yields did most of it (${bp(ep.real)}), with inflation compensation ${bp(ep.breakeven)}. A move led by real yields fits a change in growth expectations, the expected policy path or the term premium; the split alone cannot tell those apart.`;
      case 'inflation':
        if (ep.realShare < 0) return `In ${name} the nominal yield ${dir} ${bp(Math.abs(ep.nominal)).replace(/^\+/, '')} even though real yields went the other way (${bp(ep.real)}): inflation compensation did all of it and more (${bp(ep.breakeven)}). That points to changing inflation expectations or inflation risk premium rather than a change in the inflation-adjusted return.`;
        return `In ${name} the nominal yield ${dir} ${bp(Math.abs(ep.nominal)).replace(/^\+/, '')} but real yields moved only ${bp(ep.real)}; inflation compensation did most of it (${bp(ep.breakeven)}). A move led by inflation compensation points to changing inflation expectations or inflation risk premium rather than a change in the inflation-adjusted return.`;
      case 'both':
        return `In ${name} the nominal yield ${dir} ${bp(Math.abs(ep.nominal)).replace(/^\+/, '')}, shared between real yields (${bp(ep.real)}) and inflation compensation (${bp(ep.breakeven)}).`;
      case 'offsetting':
        return `In ${name} the nominal yield barely moved (${bp(ep.nominal)}) because real yields (${bp(ep.real)}) and inflation compensation (${bp(ep.breakeven)}) moved in opposite directions: an unchanged yield can hide two real changes.`;
      default:
        return `In ${name} the nominal yield barely moved (${bp(ep.nominal)}).`;
    }
  }

  function explain(res) {
    const parts = [describe(res.a, 'Episode A'), describe(res.b, 'Episode B')];
    if (res.similarMove && res.differentDriver) parts.push('The nominal moves are similar in size, but the reasons differ, which is the lesson’s point: the same yield change can come from different drivers, so other assets need not react the same way.');
    const names = { stocks: 'the stock index', currency: 'the home currency', gold: 'gold' };
    if (res.opposite.length) parts.push(`Your two episodes moved ${(() => { const l = res.opposite.map((k) => names[k]); return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0]; })()} in opposite directions.`);
    const goldA = res.a.reactions[2].pct, goldB = res.b.reactions[2].pct;
    if (goldA != null || goldB != null) parts.push('Gold pays no income, so it is often compared with real yields rather than nominal ones; check whether your episodes fit that pattern instead of assuming it.');
    if (!res.sameWindow) parts.push(`The windows differ (${WINDOWS[res.a.window]} vs ${WINDOWS[res.b.window]}): an immediate reaction and a longer repricing are not directly comparable. Use the same window for both.`);
    if (Math.abs(res.a.nominal) < SCALE_MIN || Math.abs(res.b.nominal) < SCALE_MIN) parts.push('Reactions per 10 bp are left out when the nominal move is under 5 bp, because dividing by a tiny move exaggerates them.');
    return parts.join(' ');
  }

  const FIELDS = ['rxNomA', 'rxRealA', 'rxWinA', 'rxStkA', 'rxCurA', 'rxGldA', 'rxNomB', 'rxRealB', 'rxWinB', 'rxStkB', 'rxCurB', 'rxGldB'];
  const PRESETS = {
    worked: ['25', '20', '1m', '1.2', '0.8', '-1.5', '25', '3', '1m', '-1.8', '-0.3', '1.0'],
    windows: ['12', '10', '1d', '0.4', '0.5', '-0.6', '30', '6', '3m', '-3.5', '-1.2', '2.4'],
    offset: ['2', '15', '1w', '-0.9', '0.6', '-1.1', '-20', '-22', '1w', '1.6', '-0.7', '1.4'],
  };

  function mount(doc) {
    const box = doc.getElementById('rxBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('rxStatus'), out = f('rxResult'), body = f('rxBody'), note = f('rxNote');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) {
          const v = saved[id];
          if (typeof v !== 'string' || v.length > 20) continue;
          if (f(id).tagName === 'SELECT' && !Object.prototype.hasOwnProperty.call(WINDOWS, v)) continue;
          f(id).value = v;
        }
      }
    } catch (e) { /* ignore unreadable saved values */ }

    const side = (s) => ({
      nominal: parseNumber(f('rxNom' + s).value),
      real: parseNumber(f('rxReal' + s).value),
      window: f('rxWin' + s).value,
      stocks: parseOptional(f('rxStk' + s).value),
      currency: parseOptional(f('rxCur' + s).value),
      gold: parseOptional(f('rxGld' + s).value),
    });
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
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
      const res = analyse({ a: side('A'), b: side('B') });
      body.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      for (const s of ['A', 'B']) {
        const ep = res[s.toLowerCase()];
        f('rxDriver' + s).textContent = DRIVER_TEXT[ep.driver];
        f('rxDriverSub' + s).textContent = `${bp(ep.nominal)} nominal · ${shareText(ep)}`;
      }
      row('Nominal yield', bp(res.a.nominal), bp(res.b.nominal));
      row('Real yield', bp(res.a.real), bp(res.b.real));
      row('Inflation compensation', bp(res.a.breakeven), bp(res.b.breakeven));
      row('Driver', DRIVER_TEXT[res.a.driver], DRIVER_TEXT[res.b.driver], 'rx-driver');
      row('Window', WINDOWS[res.a.window], WINDOWS[res.b.window], res.sameWindow ? '' : 'rx-warn');
      for (let i = 0; i < ASSETS.length; i++) {
        const ra = res.a.reactions[i], rb = res.b.reactions[i];
        if (ra.pct == null && rb.pct == null) continue;
        row(ASSETS[i].label, ra.pct == null ? '—' : pct(ra.pct), rb.pct == null ? '—' : pct(rb.pct));
        const fmt = (r) => (r.pct == null ? '—' : r.per10 == null ? 'n/a' : pct(r.per10, 2));
        row(`${ASSETS[i].label} per 10 bp`, fmt(ra), fmt(rb), 'rx-sub');
      }
      note.textContent = explain(res);
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-rx-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vals = PRESETS[btn.getAttribute('data-rx-preset')];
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

  return { WINDOWS, PRESETS, FIELDS, parseNumber, parseOptional, validateEpisode, driver, episode, analyse, explain, bp, pct };
});
