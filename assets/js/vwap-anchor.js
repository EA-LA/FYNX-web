/* FYNX "Institutional Footprints in Equities" box (site-qa run 151).
 * The reader pastes a small table of trades (or bars): one per line as an optional
 * label (such as a time), a price and a volume. The box works out:
 *   VWAP from an anchor row = sum(price x volume) / sum(volume) over the rows from
 *     that anchor to the end of the table (rows with zero volume add nothing).
 *   The running VWAP at every row for two anchors (A and B), so the reader can see
 *     how changing the starting point changes the line.
 *   The simple average of the prices from anchor A, which ignores volume.
 *   Last price relative to each VWAP, in price and percent.
 *   A volume profile over the whole table: volume grouped by price, or by price
 *     bands of a step the reader chooses, and the band with the most volume.
 * VWAP and volume profile describe the trades entered; they do not show who traded
 * or why. Examples are made up. Inputs stay in this browser (localStorage), never in
 * the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxVwapAnchor = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-vwap-anchor-v1';
  const MAX_ROWS = 60;
  const PRICE_LIMIT = 1e7;
  const VOLUME_LIMIT = 1e12;
  const BIG_SHARE = 0.4; // one row carrying this share of the volume from anchor A is called out
  const clean = (v) => Math.round(v * 1e10) / 1e10 || 0;

  function parseNumber(text) {
    const s = String(text == null ? '' : text).replace(/−/g, '-').replace(/\s+/g, '').replace(/^\$/, '');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }
  const decimalsOf = (token) => {
    const m = /\.(\d+)$/.exec(String(token).replace(/^\$/, ''));
    return m ? m[1].length : 0;
  };

  // One trade per line: [label] price volume. Spaces, tabs or semicolons separate the
  // parts; a comma separates them too unless it is a thousands separator (1,000).
  function parseRows(text) {
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    const rows = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw || raw.startsWith('#')) continue;
      let s = raw;
      while (/(\d),(\d{3})(?!\d)/.test(s)) s = s.replace(/(\d),(\d{3})(?!\d)/, '$1$2');
      const parts = s.split(/[\s,;]+/).filter(Boolean);
      const line = i + 1;
      if (parts.length < 2) return { error: `Line ${line}: enter a price and a volume (for example “10:05 101.20 3000”).` };
      const volText = parts[parts.length - 1];
      const priceText = parts[parts.length - 2];
      const price = parseNumber(priceText);
      const volume = parseNumber(volText);
      if (!Number.isFinite(price) || price <= 0 || price > PRICE_LIMIT) return { error: `Line ${line}: the price “${priceText.slice(0, 20)}” must be a number above 0.` };
      if (!Number.isFinite(volume) || volume < 0 || volume > VOLUME_LIMIT) return { error: `Line ${line}: the volume “${volText.slice(0, 20)}” must be a number of 0 or more.` };
      if (rows.length >= MAX_ROWS) return { error: `Enter at most ${MAX_ROWS} trades.` };
      const label = parts.slice(0, -2).join(' ').slice(0, 16) || `Row ${rows.length + 1}`;
      rows.push({ label, price, volume, dp: decimalsOf(priceText) });
    }
    if (!rows.length) return { error: 'Enter at least one trade: a price and a volume on each line.' };
    return { rows };
  }

  function vwapFrom(rows, start) {
    let pv = 0, vol = 0;
    const running = rows.map((r, i) => {
      if (i < start) return null;
      pv += r.price * r.volume;
      vol += r.volume;
      return vol > 0 ? clean(pv / vol) : null;
    });
    return { vwap: vol > 0 ? clean(pv / vol) : null, volume: clean(vol), running };
  }

  function profile(rows, step) {
    const buckets = new Map();
    for (const r of rows) {
      const lo = step ? clean(Math.floor(r.price / step + 1e-9) * step) : r.price;
      const b = buckets.get(lo) || { low: lo, high: step ? clean(lo + step) : lo, volume: 0, rows: 0 };
      b.volume = clean(b.volume + r.volume);
      b.rows += 1;
      buckets.set(lo, b);
    }
    const list = Array.from(buckets.values()).sort((a, b) => b.low - a.low);
    const total = list.reduce((s, b) => s + b.volume, 0);
    const max = list.reduce((m, b) => Math.max(m, b.volume), 0);
    const top = max > 0 ? list.filter((b) => b.volume === max) : [];
    list.forEach((b) => { b.share = total > 0 ? clean(b.volume / total) : 0; b.top = max > 0 && b.volume === max; });
    return { buckets: list, top, total: clean(total) };
  }

  function analyse(input) {
    const parsed = parseRows(input.text);
    if (parsed.error) return { error: parsed.error };
    const rows = parsed.rows;
    const n = rows.length;
    const a = Number(input.anchorA), b = Number(input.anchorB);
    if (!Number.isInteger(a) || a < 1 || a > n) return { error: `Choose anchor A between row 1 and row ${n}.` };
    if (!Number.isInteger(b) || b < 1 || b > n) return { error: `Choose anchor B between row 1 and row ${n}.` };
    let step = null;
    if (input.step != null && String(input.step).trim() !== '') {
      step = parseNumber(input.step);
      if (!Number.isFinite(step) || step <= 0 || step > PRICE_LIMIT) return { error: 'The price step for the volume profile must be a number above 0, or left blank to group by exact price.' };
    }
    const A = vwapFrom(rows, a - 1);
    const B = vwapFrom(rows, b - 1);
    if (A.vwap == null) return { error: `There is no volume from anchor A (row ${a}) onwards, so VWAP is undefined. Move the anchor earlier or add volume.` };
    if (B.vwap == null) return { error: `There is no volume from anchor B (row ${b}) onwards, so VWAP is undefined. Move the anchor earlier or add volume.` };
    const fromA = rows.slice(a - 1);
    const simple = clean(fromA.reduce((s, r) => s + r.price, 0) / fromA.length);
    const last = rows[n - 1].price;
    const rel = (v) => ({ diff: clean(last - v), pct: clean(((last - v) / v) * 100) });
    let big = null;
    fromA.forEach((r, i) => {
      const share = A.volume > 0 ? r.volume / A.volume : 0;
      if (share >= BIG_SHARE && (!big || share > big.share)) big = { row: a + i, label: r.label, price: r.price, share: clean(share) };
    });
    const dp = Math.min(6, Math.max(2, rows.reduce((m, r) => Math.max(m, r.dp), 0) + (rows.some((r) => r.dp > 0) ? 1 : 0)));
    return {
      rows, n, anchorA: a, anchorB: b, step, dp,
      a: { vwap: A.vwap, volume: A.volume, running: A.running, ...rel(A.vwap) },
      b: { vwap: B.vwap, volume: B.volume, running: B.running, ...rel(B.vwap) },
      simple, simpleGap: clean(A.vwap - simple), last, big,
      profile: profile(rows, step),
    };
  }

  const minus = (v) => (v < 0 ? '−' : v > 0 ? '+' : '');
  const num = (v, d) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return (r < 0 ? '−' : '') + Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const signed = (v, d) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return minus(r) + num(Math.abs(r), d);
  };
  const vol = (v) => {
    const d = Math.abs(v - Math.round(v)) < 1e-9 ? 0 : Math.min(4, String(v).split('.')[1] ? String(v).split('.')[1].length : 0);
    return num(v, d);
  };
  const side = (diff) => (Math.abs(diff) < 1e-12 ? 'at' : diff > 0 ? 'above' : 'below');

  function explain(res) {
    const d = res.dp;
    const parts = [];
    const p = (v) => num(v, d);
    if (res.anchorA === res.anchorB) {
      parts.push(`Both anchors start at row ${res.anchorA}, so the two VWAPs are the same (${p(res.a.vwap)}). Move anchor B to a later row, such as the first trade after news, to see how the starting point changes the result.`);
    } else {
      const [early, late] = res.anchorA < res.anchorB ? ['A', 'B'] : ['B', 'A'];
      const e = res[early.toLowerCase()], l = res[late.toLowerCase()];
      const eRow = early === 'A' ? res.anchorA : res.anchorB, lRow = late === 'A' ? res.anchorA : res.anchorB;
      parts.push(`Starting at row ${lRow} instead of row ${eRow} moves VWAP from ${p(e.vwap)} to ${p(l.vwap)} (${signed(l.vwap - e.vwap, d)}, ${signed(((l.vwap - e.vwap) / e.vwap) * 100, 2)}%), because the trades before row ${lRow} no longer count.`);
      const sa = side(res.a.diff), sb = side(res.b.diff);
      if (sa !== sb) parts.push(`The last price, ${p(res.last)}, is ${sa} VWAP from anchor A but ${sb} VWAP from anchor B: the same chart reads differently depending on the anchor, which is why the lesson asks you to write the anchor down before you interpret it.`);
      else parts.push(`The last price, ${p(res.last)}, is ${sa} both VWAPs (${signed(res.a.pct, 2)}% from A, ${signed(res.b.pct, 2)}% from B).`);
    }
    if (Math.abs(res.simpleGap) >= 0.5 * Math.pow(10, -d)) parts.push(`The simple average of the prices from anchor A is ${p(res.simple)}; VWAP is ${p(res.a.vwap)} because it gives more weight to the prices where more volume traded.`);
    else parts.push(`The simple average of the prices from anchor A (${p(res.simple)}) matches VWAP here, which happens when volume is spread evenly or balanced around the average.`);
    if (res.big) parts.push(`Row ${res.big.row} (${res.big.label}) carries ${Math.round(res.big.share * 100)}% of the volume from anchor A, so VWAP is pulled toward ${p(res.big.price)}. A large print shows size, not who traded it or why.`);
    const top = res.profile.top;
    if (top.length === 1) parts.push(`The most volume in the whole table traded ${res.step ? `between ${p(top[0].low)} and ${p(top[0].high)}` : `at ${p(top[0].low)}`} (${Math.round(top[0].share * 100)}% of it). Whether price later accepts or rejects that area is something to observe in the trades that follow, not something the profile proves.`);
    else if (top.length > 1) parts.push(`${top.length} price ${res.step ? 'bands' : 'levels'} tie for the most volume, so there is no single busiest area in this table.`);
    return parts.join(' ');
  }

  const PRESETS = {
    lesson: { text: '100 10\n102 30', a: 1, b: 2, step: '' },
    event: {
      text: '09:30 50.20 4000\n09:45 50.45 2500\n10:00 50.60 2000\n10:15 50.50 1500\n10:30 50.40 1200\n10:45 49.70 9000\n11:00 49.55 6000\n11:15 49.80 3500\n11:30 49.95 2500\n11:45 49.85 2000',
      a: 1, b: 6, step: '0.25',
    },
    block: {
      text: '09:30 20.10 3000\n09:40 20.15 2500\n09:50 20.05 2800\n10:00 19.80 40000\n10:10 20.00 2600\n10:20 20.20 2400\n10:30 20.25 2200',
      a: 1, b: 5, step: '0.1',
    },
  };

  function mount(doc) {
    const box = doc.getElementById('vwBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const text = f('vwTrades'), selA = f('vwAnchorA'), selB = f('vwAnchorB'), stepIn = f('vwStep');
    const status = f('vwStatus'), out = f('vwResult'), body = f('vwBody'), pbody = f('vwProfileBody'), note = f('vwNote'), count = f('vwCount');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    let wantA = PRESETS.event.a, wantB = PRESETS.event.b; // the page starts on the event example
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        if (typeof saved.text === 'string' && saved.text.length <= 4000) text.value = saved.text;
        if (typeof saved.step === 'string' && saved.step.length <= 20) stepIn.value = saved.step;
        if (Number.isInteger(saved.a) && saved.a >= 1 && saved.a <= MAX_ROWS) wantA = saved.a;
        if (Number.isInteger(saved.b) && saved.b >= 1 && saved.b <= MAX_ROWS) wantB = saved.b;
      }
    } catch (e) { /* ignore unreadable saved values */ }

    function fillAnchors(rows) {
      const n = rows ? rows.length : 0;
      for (const [sel, want] of [[selA, wantA], [selB, wantB]]) {
        sel.textContent = '';
        for (let i = 0; i < Math.max(n, 1); i++) {
          const o = doc.createElement('option');
          o.value = String(i + 1);
          o.textContent = n ? `Row ${i + 1}: ${rows[i].label === `Row ${i + 1}` ? num(rows[i].price, Math.max(2, rows[i].dp)) : rows[i].label}` : 'Row 1';
          sel.appendChild(o);
        }
        sel.value = String(Math.min(Math.max(1, want), Math.max(n, 1)));
      }
    }
    function save() {
      if (!storage) return;
      try { storage.setItem(STORE, JSON.stringify({ text: text.value.slice(0, 4000), step: stepIn.value.slice(0, 20), a: wantA, b: wantB })); } catch (e) { /* storage full or blocked */ }
    }
    function cell(tr, textContent, head) {
      const td = doc.createElement(head ? 'th' : 'td');
      if (head) td.scope = 'row';
      td.textContent = textContent;
      tr.appendChild(td);
    }
    function render() {
      const parsed = parseRows(text.value);
      fillAnchors(parsed.rows || null);
      count.textContent = parsed.rows ? `${parsed.rows.length} ${parsed.rows.length === 1 ? 'trade' : 'trades'} read (up to ${MAX_ROWS}).` : `One trade per line: optional label, price, volume (up to ${MAX_ROWS}).`;
      const res = analyse({ text: text.value, anchorA: Number(selA.value), anchorB: Number(selB.value), step: stepIn.value });
      body.textContent = '';
      pbody.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const d = res.dp;
      f('vwA').textContent = num(res.a.vwap, d);
      f('vwASub').textContent = `from row ${res.anchorA} · last ${signed(res.a.pct, 2)}%`;
      f('vwB').textContent = num(res.b.vwap, d);
      f('vwBSub').textContent = `from row ${res.anchorB} · last ${signed(res.b.pct, 2)}%`;
      f('vwSimple').textContent = num(res.simple, d);
      f('vwSimpleSub').textContent = `prices from row ${res.anchorA}, volume ignored`;
      f('vwVol').textContent = vol(res.a.volume);
      f('vwVolSub').textContent = `traded from row ${res.anchorA}`;
      res.rows.forEach((r, i) => {
        const tr = doc.createElement('tr');
        if (i + 1 === res.anchorA || i + 1 === res.anchorB) tr.className = 'vw-anchor';
        const mark = (i + 1 === res.anchorA ? ' ▸A' : '') + (i + 1 === res.anchorB ? ' ▸B' : '');
        cell(tr, (r.label === `Row ${i + 1}` ? r.label : `${i + 1}. ${r.label}`) + mark, true);
        cell(tr, num(r.price, Math.max(d - 1, r.dp, 2)));
        cell(tr, vol(r.volume));
        cell(tr, res.a.running[i] == null ? '—' : num(res.a.running[i], d));
        cell(tr, res.b.running[i] == null ? '—' : num(res.b.running[i], d));
        body.appendChild(tr);
      });
      const bd = Math.max(2, decimalsOf(String(stepIn.value).trim()), res.rows.reduce((m, r) => Math.max(m, r.dp), 0));
      const maxShare = res.profile.buckets.reduce((m, b) => Math.max(m, b.share), 0) || 1;
      for (const b of res.profile.buckets) {
        const tr = doc.createElement('tr');
        if (b.top) tr.className = 'vw-top';
        cell(tr, res.step ? `${num(b.low, bd)}–${num(b.high, bd)}` : num(b.low, bd), true);
        cell(tr, vol(b.volume));
        const td = doc.createElement('td');
        td.className = 'vw-bar-cell';
        const bar = doc.createElement('span');
        bar.className = 'vw-bar';
        bar.style.width = `${Math.round((b.share / maxShare) * 100)}%`;
        bar.setAttribute('aria-hidden', 'true');
        const lbl = doc.createElement('span');
        lbl.textContent = `${Math.round(b.share * 100)}%`;
        td.append(bar, lbl);
        tr.appendChild(td);
        pbody.appendChild(tr);
      }
      note.textContent = explain(res);
    }
    function update(e) {
      if (e && e.target === selA) wantA = Number(selA.value) || 1;
      if (e && e.target === selB) wantB = Number(selB.value) || 1;
      render();
      save();
    }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-vw-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-vw-preset')];
        if (!p) return;
        text.value = p.text;
        stepIn.value = p.step;
        wantA = p.a;
        wantB = p.b;
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { PRESETS, MAX_ROWS, parseNumber, parseRows, vwapFrom, profile, analyse, explain, num };
});
