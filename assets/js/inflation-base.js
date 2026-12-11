/* FYNX "Trading Around Inflation Data" base-effect box (site-qa run 148).
 * The reader enters 12 monthly percentage changes of a price index (oldest first)
 * and a monthly change to test for next month. With g_i = 1 + m_i / 100:
 *   Annual rate now           = (g_1 x g_2 x ... x g_12 - 1) x 100
 *   Latest month annualised   = (g_12^12 - 1) x 100
 *   Last 3 months annualised  = ((g_10 x g_11 x g_12)^4 - 1) x 100
 *   Next annual rate if next month is x
 *                             = (g_2 x ... x g_12 x (1 + x/100) - 1) x 100
 *     (the oldest month drops out of the 12-month window: the base effect)
 *   The annual rate stays the same exactly when x equals the month dropping out.
 *   Optional target annual rate T: next month needed
 *                             = ((1 + T/100) / (g_2 x ... x g_12) - 1) x 100
 * Chaining rounded, seasonally adjusted monthly changes only approximates an
 * official annual rate, which is computed from index levels (often not seasonally
 * adjusted). Nothing here is a real release, forecast or consensus. Inputs stay in
 * this browser (localStorage) and are never written to the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxInflationBase = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-inflation-base-v1';
  const MONTHS = 12;
  const LIMIT = 10; // largest monthly change accepted, in percent either way
  const EPS = 1e-9;
  const clean = (v) => Math.round(v * 1e10) / 1e10 || 0;

  // Split a list of monthly changes. Numbers use a dot for decimals; they may be
  // separated by spaces, new lines, commas or semicolons. Accepts +, - and the
  // typographic minus sign, and an optional trailing % sign.
  function parseList(text) {
    const raw = String(text == null ? '' : text).replace(/−/g, '-').trim();
    if (raw === '') return { values: [], bad: null };
    const tokens = raw.split(/[\s,;]+/).filter(Boolean);
    const values = [];
    for (const t of tokens) {
      const m = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%?$/.exec(t);
      if (!m) return { values, bad: t };
      values.push(Number(m[1]));
    }
    return { values, bad: null };
  }

  function parseNumber(text) {
    const s = String(text == null ? '' : text).replace(/−/g, '-').trim();
    const m = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%?$/.exec(s);
    return m ? Number(m[1]) : NaN;
  }
  const parseOptional = (text) => (String(text == null ? '' : text).trim() === '' ? null : parseNumber(text));

  const product = (arr) => arr.reduce((p, m) => p * (1 + m / 100), 1);

  function validate(i) {
    if (i.bad != null) return `“${String(i.bad).slice(0, 20)}” is not a number. Enter monthly changes such as 0.3 or -0.1, using a dot for decimals and spaces or commas between months.`;
    if (!Array.isArray(i.months) || i.months.length !== MONTHS) {
      const n = Array.isArray(i.months) ? i.months.length : 0;
      return `Enter exactly 12 monthly changes, oldest first (you entered ${n}).`;
    }
    for (let k = 0; k < MONTHS; k++) {
      const m = i.months[k];
      if (!Number.isFinite(m) || Math.abs(m) > LIMIT) return `Month ${k + 1} is outside −10% to 10%. Enter monthly changes in percent, such as 0.3 for 0.3%.`;
    }
    if (!Number.isFinite(i.next) || Math.abs(i.next) > LIMIT) return 'Enter the monthly change to test for next month, between −10% and 10%.';
    if (i.target != null && (!Number.isFinite(i.target) || i.target <= -100 + EPS || i.target > 1000)) return 'Enter the annual rate to compare in percent, such as 2.5, or leave it blank.';
    return '';
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const m = input.months;
    const kept = m.slice(1);
    const keptGrowth = product(kept);
    const now = clean((product(m) - 1) * 100);
    const nextAnnual = (x) => clean((keptGrowth * (1 + x / 100) - 1) * 100);
    const latest = m[MONTHS - 1];
    const res = {
      annual: now,
      latest,
      latestAnnualised: clean((Math.pow(1 + latest / 100, 12) - 1) * 100),
      threeMonth: clean((Math.pow(product(m.slice(-3)), 4) - 1) * 100),
      dropping: m[0],
      next: input.next,
      nextAnnual: nextAnnual(input.next),
      target: input.target,
      needed: input.target == null ? null : clean(((1 + input.target / 100) / keptGrowth - 1) * 100),
    };
    res.change = clean(res.nextAnnual - now);
    // Sensitivity rows: the tested month, 0.1-point steps either side, no change,
    // and the month dropping out (the value that leaves the annual rate unchanged).
    const xs = [];
    const add = (x, tag) => {
      const v = clean(x);
      if (Math.abs(v) > LIMIT) return;
      const found = xs.find((r) => Math.abs(r.x - v) < 1e-9);
      if (found) { if (tag && !found.tags.includes(tag)) found.tags.push(tag); return; }
      xs.push({ x: v, tags: tag ? [tag] : [] });
    };
    add(input.next, 'test');
    add(input.next - 0.2); add(input.next - 0.1); add(input.next + 0.1); add(input.next + 0.2);
    add(0, 'flat');
    add(m[0], 'same');
    if (res.needed != null) add(res.needed, 'target');
    xs.sort((a, b) => a.x - b.x);
    res.rows = xs.map((r) => ({ x: r.x, tags: r.tags, annual: nextAnnual(r.x), change: clean(nextAnnual(r.x) - now) }));
    return res;
  }

  const sign = (v) => (v < 0 ? '−' : '');
  const pct = (v, d = 2) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return sign(r) + Math.abs(r).toFixed(d) + '%';
  };
  const pts = (v) => {
    const r = Math.abs(v) < 0.005 ? 0 : v;
    return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r).toFixed(2) + ' pts';
  };
  const TAGS = { test: 'your test', flat: 'prices unchanged', same: 'same as the month dropping out', target: 'reaches your target' };

  const FIELDS = ['ibMonths', 'ibNext', 'ibTarget'];

  function mount(doc) {
    const box = doc.getElementById('ibBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('ibStatus'), out = f('ibResult'), body = f('ibBody'), note = f('ibNote');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) if (typeof saved[id] === 'string' && saved[id].length <= 400) f(id).value = saved[id];
      }
    } catch (e) { /* ignore unreadable saved values */ }

    function read() {
      const list = parseList(f('ibMonths').value);
      return { months: list.values, bad: list.bad, next: parseNumber(f('ibNext').value), target: parseOptional(f('ibTarget').value) };
    }
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
    }
    function render() {
      const input = read();
      const res = analyse(input);
      const count = f('ibCount');
      count.textContent = `${input.months.length} of 12 months entered`;
      body.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      f('ibAnnual').textContent = pct(res.annual);
      f('ibAnnualSub').textContent = `12 months chained · latest month ${pct(res.latest, 1)}`;
      f('ibPace').textContent = pct(res.threeMonth);
      f('ibPaceSub').textContent = `Last 3 months annualised · latest month alone ${pct(res.latestAnnualised)}`;
      f('ibNextAnnual').textContent = pct(res.nextAnnual);
      f('ibNextSub').textContent = `If next month is ${pct(res.next, 1)} · ${pts(res.change)} vs now`;
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.tags.includes('test')) tr.className = 'ib-test';
        const label = pct(r.x, Math.abs(r.x * 10 - Math.round(r.x * 10)) < 1e-9 ? 1 : 2) + (r.tags.length ? ` (${r.tags.map((t) => TAGS[t]).join(', ')})` : '');
        [label, pct(r.annual), pts(r.change)].forEach((text, i) => {
          const td = doc.createElement(i === 0 ? 'th' : 'td');
          if (i === 0) td.scope = 'row';
          td.textContent = text;
          tr.appendChild(td);
        });
        body.appendChild(tr);
      }
      const parts = [];
      parts.push(`Chaining the 12 months gives an annual rate of ${pct(res.annual)}.`);
      parts.push(`Next month the oldest month (${pct(res.dropping, 1)}) drops out of the window, so the annual rate rises only if the new month is above ${pct(res.dropping, 1)}, and falls if it is below.`);
      if (res.next > 0 && res.change < -0.005) parts.push(`With your test of ${pct(res.next, 1)}, prices still rise that month, yet the annual rate falls to ${pct(res.nextAnnual)}: a base effect, not falling prices.`);
      else if (res.next <= 0 && res.change < -0.005) parts.push(`With your test of ${pct(res.next, 1)}, the price level does not rise that month and the annual rate falls to ${pct(res.nextAnnual)}.`);
      else if (res.change > 0.005) parts.push(`With your test of ${pct(res.next, 1)}, the annual rate rises to ${pct(res.nextAnnual)} because the new month is bigger than the one it replaces.`);
      else parts.push(`With your test of ${pct(res.next, 1)}, the annual rate stays about ${pct(res.nextAnnual)}.`);
      if (Math.abs(res.threeMonth - res.annual) >= 0.5) parts.push(`The last three months run at ${pct(res.threeMonth)} annualised, ${res.threeMonth > res.annual ? 'faster' : 'slower'} than the 12-month rate, so recent momentum and the annual headline point in different directions.`);
      if (res.needed != null) parts.push(`To print ${pct(res.target)} next month, the new monthly change would need to be about ${pct(res.needed)}${Math.abs(res.needed) > LIMIT ? ', outside a realistic range' : ''}.`);
      note.textContent = parts.join(' ');
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-ib-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vals = btn.getAttribute('data-ib-preset').split('|');
        FIELDS.forEach((id, i) => { f(id).value = vals[i] || ''; });
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { MONTHS, parseList, parseNumber, parseOptional, validate, analyse, pct };
});
