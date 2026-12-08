/* FYNX "Earnings Trading: Gap, Fade, or Continuation?" reaction worksheet (site-qa run 137).
 * The reader's own hypothetical or historical prices for one earnings reaction:
 *   Gap G = open O - prior close C (up when G > 0), gap % = G / C x 100.
 *   Day change D = later price P - C; from the open F = P - O (a buyer at the open makes F per share,
 *     a short seller at the open makes -F).
 *   Share of the gap given back = (O - P) / (O - C) x 100 (0% = still at the open,
 *     100% = back to the prior close, below 0% = moved further in the gap's direction).
 *   Gap-side edge: the prior high H for an up gap (prior low L for a down gap) when the prior
 *     day's range is entered, otherwise the prior close.
 *   Reading of P for an up gap (mirror for a down gap):
 *     extended  P > O (moved further than the open);
 *     holding   edge < P <= O (still outside the prior range / above the prior close);
 *     inside    C < P <= H (back inside the prior range, gap not filled; only with a range);
 *     filled    P <= C and (no range or P >= L);
 *     reversed  P < L (through the far side of the prior range; only with a range).
 *     A price exactly at the open counts as holding; exactly at the prior close counts as filled.
 *   Opening outside the prior range: for an up gap O > H (otherwise it opened inside the range).
 *   Stop through the gap (optional entry E and stop S held through the release; long when S < E):
 *     planned loss = |E - S| x shares; a long stop is skipped when O <= S (a short one when O >= S)
 *     and fills at the open: loss = |E - O| x shares, extra = |S - O| x shares.
 * Nothing here is a quote, a forecast or a signal. The reaction log stays in this browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxEarningsGap = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const STORE = 'fynx-earnings-gap-log-v1';
  const MAX_LOG = 50;
  const LIMIT = 1e9;
  const has = (v) => v !== null && v !== undefined;

  function parseNumber(text) {
    let raw = String(text == null ? '' : text).trim().replace(/−/g, '-');
    // Allow whitespace around the currency prefix, not inside a number.
    if (raw.startsWith('$')) raw = raw.slice(1).trim();
    if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(raw)) return NaN;
    return Number(raw.replace(/,/g, ''));
  }
  function parseOptional(text) {
    return String(text == null ? '' : text).trim() === '' ? null : parseNumber(text);
  }
  function decimalsOf(...texts) {
    let d = 2;
    for (const t of texts) {
      const m = /\.(\d+)$/.exec(String(t == null ? '' : t).trim());
      if (m) d = Math.max(d, m[1].length);
    }
    return Math.min(d, 4);
  }

  function validate(input) {
    const { close, high, low, open, later, shares, entry, stop } = input;
    const ok = (v) => Number.isFinite(v) && v > 0 && v <= LIMIT;
    if (!ok(close)) return 'Enter the prior close (the last price before the release) as a positive number.';
    if (!ok(open)) return 'Enter the opening price after the release as a positive number.';
    if (!ok(later)) return 'Enter a later price (for example the close) as a positive number.';
    if (has(high) !== has(low)) return 'Enter both the prior high and the prior low, or leave both blank.';
    if (has(high) && (!ok(high) || !ok(low))) return 'Enter the prior high and low as positive numbers.';
    if (has(high) && low > high) return 'The prior low cannot be above the prior high.';
    if (has(high) && (close < low || close > high)) return 'The prior close should sit inside the prior day’s high–low range. Check the three prices.';
    if (!(Number.isInteger(shares) && shares >= 1 && shares <= LIMIT)) return 'Enter the number of shares as a whole number of 1 or more.';
    if (has(entry) !== has(stop)) return 'Enter both an entry and a stop for a position held through the release, or leave both blank.';
    if (has(entry) && (!ok(entry) || !ok(stop))) return 'Enter the entry and stop as positive numbers.';
    if (has(entry) && entry === stop) return 'The stop must differ from the entry (below it for a long, above it for a short).';
    return '';
  }

  function classify(dir, close, open, high, low, price) {
    if (dir === 0) return price > close ? 'above' : price < close ? 'below' : 'flat';
    const up = dir > 0;
    const ranged = has(high);
    const edge = ranged ? (up ? high : low) : close;
    const far = ranged ? (up ? low : high) : null;
    const beyond = (a, b) => (up ? a > b : a < b); // a further in the gap's direction than b
    if (beyond(price, open)) return 'extended';
    if (beyond(price, edge)) return 'holding';
    if (ranged && beyond(price, close)) return 'inside';
    if (far === null || !beyond(far, price)) return 'filled';
    return 'reversed';
  }

  const READING = {
    extended: 'Extended past the open',
    holding: 'Gap holding',
    inside: 'Back inside the prior range',
    filled: 'Gap filled',
    reversed: 'Reversed through the prior range',
    above: 'Above the prior close',
    below: 'Below the prior close',
    flat: 'At the prior close',
  };
  const SHORT = { extended: 'Extended', holding: 'Holding', inside: 'Inside range', filled: 'Filled', reversed: 'Reversed', above: 'Above close', below: 'Below close', flat: 'At close' };

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const { close, high, low, open, later, shares, entry, stop } = input;
    const gap = clean(open - close);
    const dir = gap > 0 ? 1 : gap < 0 ? -1 : 0;
    const gapPct = clean((gap / close) * 100);
    const day = clean(later - close);
    const dayPct = clean((day / close) * 100);
    const fromOpen = clean(later - open);
    const fromOpenPct = clean((fromOpen / open) * 100);
    const buyerPL = clean(fromOpen * shares);
    const givenBack = dir === 0 ? null : clean(((open - later) / (open - close)) * 100);
    const reading = classify(dir, close, open, high, low, later);
    const ranged = has(high);
    const openedOutside = dir === 0 || !ranged ? null : dir > 0 ? open > high : open < low;
    let gapStop = null;
    if (has(entry)) {
      const side = stop < entry ? 'long' : 'short';
      const planned = clean(Math.abs(entry - stop) * shares);
      const skipped = side === 'long' ? open <= stop : open >= stop;
      const openPL = clean((side === 'long' ? open - entry : entry - open) * shares);
      gapStop = {
        side, planned, skipped, openPL,
        fill: skipped ? open : null,
        loss: skipped ? clean(Math.abs(entry - open) * shares) : null,
        extra: skipped ? clean(Math.abs(stop - open) * shares) : null,
        times: skipped ? clean(Math.abs(entry - open) / Math.abs(entry - stop)) : null,
      };
    }
    // Opposite: the move after the open went against the gap (a buyer at the open of an up gap is losing).
    const faded = dir !== 0 && fromOpen !== 0 && Math.sign(fromOpen) !== dir;
    return { gap, dir, gapPct, day, dayPct, fromOpen, fromOpenPct, buyerPL, sellerPL: clean(-buyerPL), givenBack, reading, ranged, openedOutside, gapStop, faded };
  }

  // Later prices worth thinking about before the release: the gap given back in steps, the prior
  // range edges when entered, and the reader's own later price (marked).
  function scenarioRows(input) {
    const r = analyse(input);
    if (r.error || r.dir === 0) return [];
    const { close, high, low, open, later, shares } = input;
    const pts = [];
    const add = (price, label) => {
      if (!(price > 0)) return;
      const p = clean(price);
      const found = pts.find((x) => Math.abs(x.price - p) < 1e-9);
      if (found) { if (!found.labels.includes(label)) found.labels.push(label); return; }
      pts.push({ price: p, labels: [label] });
    };
    add(open + (open - close) * 0.5, 'Half the gap further');
    add(open, 'The open');
    add(open - (open - close) * 0.5, 'Half the gap given back');
    if (has(high)) { add(r.dir > 0 ? high : low, r.dir > 0 ? 'Prior high' : 'Prior low'); }
    add(close, 'Prior close (gap filled)');
    if (has(high)) { add(r.dir > 0 ? low : high, r.dir > 0 ? 'Prior low' : 'Prior high'); }
    add(later, 'Your later price');
    pts.sort((a, b) => (r.dir > 0 ? b.price - a.price : a.price - b.price));
    return pts.map((x) => ({
      price: x.price,
      labels: x.labels,
      yours: x.labels.includes('Your later price'),
      givenBack: clean(((open - x.price) / (open - close)) * 100),
      dayPct: clean(((x.price - close) / close) * 100),
      buyerPL: clean((x.price - open) * shares),
      reading: classify(r.dir, close, open, high, low, x.price),
    }));
  }

  function explain(input, r, money, px) {
    const out = [];
    if (r.dir === 0) {
      out.push('The stock opened exactly at the prior close, so there is no gap to hold or fade; compare the later price with the close instead.');
      return out;
    }
    const upWord = r.dir > 0 ? 'up' : 'down';
    out.push(`The stock gapped ${upWord} ${px(Math.abs(r.gap))} (${Math.abs(r.gapPct).toFixed(2)}%) and the later price is ${READING[r.reading].toLowerCase()}.`);
    if (r.openedOutside === false) out.push(`It opened inside the prior day’s range, so this is a smaller gap than it looks: the prior ${r.dir > 0 ? 'high' : 'low'} was never left behind at the open.`);
    if (r.faded && Math.sign(r.day) === r.dir) out.push(`It is ${r.day > 0 ? 'up' : 'down'} on the day, yet a buyer at the open is ${r.buyerPL < 0 ? 'losing' : 'making'} ${money(Math.abs(r.buyerPL))} before costs: “${r.day > 0 ? 'up' : 'down'} on the day” and “faded from the open” are both true.`);
    else if (r.faded && r.day === 0) out.push('The whole gap has gone: the later price is back exactly at the prior close.');
    else if (r.faded) out.push('The whole gap and more has gone: the later price is on the other side of the prior close.');
    if (r.givenBack !== null) {
      if (r.givenBack < 0) out.push(`It moved a further ${Math.abs(r.givenBack).toFixed(0)}% of the gap past the open, in the gap’s direction.`);
      else out.push(`${r.givenBack.toFixed(0)}% of the gap has been given back.`);
    }
    if (r.gapStop) {
      const g = r.gapStop;
      if (g.skipped) out.push(`The ${g.side} stop at ${px(input.stop)} was skipped: the first price was the open at ${px(input.open)}, so the loss is ${money(g.loss)}, ${g.times.toFixed(1)} times the ${money(g.planned)} you planned.`);
      else out.push(`The ${g.side} stop at ${px(input.stop)} was not hit at the open; the position stood at ${g.openPL >= 0 ? '+' : '−'}${money(Math.abs(g.openPL))} on the opening price.`);
    }
    out.push('One reaction says nothing about the next one: log several and compare the opening move with the later move.');
    return out;
  }

  function summarise(log) {
    const counts = {};
    let faded = 0, back = 0, backN = 0, skipped = 0;
    for (const e of log) {
      counts[e.reading] = (counts[e.reading] || 0) + 1;
      if (e.faded) faded += 1;
      if (e.skipped) skipped += 1;
      if (typeof e.givenBack === 'number' && Number.isFinite(e.givenBack)) { back += e.givenBack; backN += 1; }
    }
    return { n: log.length, counts, faded, skipped, avgGivenBack: backN ? clean(back / backN) : null, backN };
  }

  function toCSV(log) {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    // Quote alone does not stop spreadsheet applications from evaluating a formula.
    const qNote = (s) => {
      const note = String(s || '');
      return q(/^\s*[=+\-@＝＋－＠\t\r\n]/u.test(note) ? "'" + note : note);
    };
    const v = (x) => (x === null || x === undefined ? '' : x);
    const rows = [['reaction', 'prior_close', 'open', 'later', 'gap_pct', 'day_pct', 'from_open_pct', 'gap_given_back_pct', 'reading', 'stop_skipped']];
    for (const e of log) rows.push([qNote(e.note), e.close, e.open, e.later, e.gapPct, e.dayPct, e.fromOpenPct, v(e.givenBack), q(READING[e.reading] || e.reading), e.skipped === null || e.skipped === undefined ? '' : e.skipped ? 'yes' : 'no']);
    return rows.map((r) => r.join(',')).join('\n');
  }

  function loadLog(storage) {
    try {
      const raw = storage && storage.getItem(STORE);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((e) => e && READING[e.reading] && Number.isFinite(e.gapPct) && Number.isFinite(e.dayPct)).slice(-MAX_LOG) : [];
    } catch (e) { return []; }
  }
  function saveLog(storage, log) {
    try { if (!storage) return false; storage.setItem(STORE, JSON.stringify(log.slice(-MAX_LOG))); return true; } catch (e) { return false; }
  }

  const pct = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';

  function mount(doc, storage) {
    const box = doc.getElementById('egBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('egStatus'), out = f('egResult');
    const PRICE_IDS = ['egClose', 'egHigh', 'egLow', 'egOpen', 'egLater', 'egEntry', 'egStop'];
    let log = loadLog(storage);
    let current = null;
    const read = () => ({
      close: parseNumber(f('egClose').value),
      high: parseOptional(f('egHigh').value),
      low: parseOptional(f('egLow').value),
      open: parseNumber(f('egOpen').value),
      later: parseNumber(f('egLater').value),
      shares: parseNumber(f('egShares').value),
      entry: parseOptional(f('egEntry').value),
      stop: parseOptional(f('egStop').value),
    });
    const cell = (tr, tag, text, scope) => { const c = doc.createElement(tag); if (scope) c.scope = scope; c.textContent = text; tr.appendChild(c); return c; };

    function renderLog() {
      const body = f('egLogBody'), sum = f('egLogSummary');
      body.textContent = '';
      f('egLogWrap').hidden = log.length === 0;
      ['egUndo', 'egClear', 'egCopy'].forEach((id) => { f(id).disabled = log.length === 0; });
      log.forEach((e, i) => {
        const tr = doc.createElement('tr');
        cell(tr, 'th', `${i + 1}. ${e.note || 'Reaction'}`, 'row');
        cell(tr, 'td', pct(e.gapPct));
        cell(tr, 'td', pct(e.fromOpenPct));
        cell(tr, 'td', SHORT[e.reading] || e.reading);
        body.appendChild(tr);
      });
      if (!log.length) { sum.textContent = 'No reactions saved yet. Save each one you study to compare the opening move with the later move.'; return; }
      const s = summarise(log);
      const order = ['extended', 'holding', 'inside', 'filled', 'reversed', 'above', 'below', 'flat'];
      const parts = [`${s.n} reaction${s.n === 1 ? '' : 's'} saved: ` + order.filter((k) => s.counts[k]).map((k) => `${s.counts[k]} ${SHORT[k].toLowerCase()}`).join(', ') + '.'];
      parts.push(`${s.faded} of ${s.n} moved against the gap after the open.`);
      if (s.avgGivenBack !== null) parts.push(`On average ${s.avgGivenBack.toFixed(0)}% of the gap was given back.`);
      if (s.skipped) parts.push(`${s.skipped} skipped a stop held through the release.`);
      sum.textContent = parts.join(' ');
    }

    function render() {
      const input = read();
      const res = analyse(input);
      current = null;
      f('egAdd').disabled = !!res.error;
      if (res.error) { status.textContent = res.error; status.hidden = false; out.hidden = true; return; }
      status.hidden = true; out.hidden = false;
      const dp = decimalsOf(...PRICE_IDS.map((id) => f(id).value));
      current = { input, res };
      const px = (v) => v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
      const money = (v) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const sMoney = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
      const sPx = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + px(Math.abs(v));
      const n = input.shares.toLocaleString('en-US');
      f('egReading').textContent = READING[res.reading];
      f('egReadingSub').textContent = res.dir === 0 ? 'No gap at the open.' : `Later price ${px(input.later)}; ${res.ranged ? `prior range ${px(input.low)}–${px(input.high)}` : 'no prior range entered, so the prior close is the edge'}.`;
      f('egGap').textContent = res.dir === 0 ? 'No gap' : `${sPx(res.gap)} (${pct(res.gapPct)})`;
      f('egGapSub').textContent = `Prior close ${px(input.close)}, open ${px(input.open)}${res.openedOutside === null ? '' : res.openedOutside ? ', outside the prior range' : ', inside the prior range'}.`;
      f('egDay').textContent = `${sPx(res.day)} (${pct(res.dayPct)})`;
      f('egDaySub').textContent = 'Later price against the prior close.';
      f('egFromOpen').textContent = `${sMoney(res.buyerPL)}`;
      f('egFromOpenSub').textContent = `${n} share${input.shares === 1 ? '' : 's'} bought at the open, ${sPx(res.fromOpen)} each (${pct(res.fromOpenPct)}) before costs; a short seller at the open has ${sMoney(res.sellerPL)}.`;
      if (res.givenBack !== null) {
        f('egBack').textContent = res.givenBack < 0 ? `${Math.abs(res.givenBack).toFixed(1)}% further` : `${res.givenBack.toFixed(1)}%`;
        f('egBackSub').textContent = res.givenBack < 0 ? 'Moved past the open in the gap’s direction.' : res.givenBack >= 100 ? 'Back to or through the prior close.' : 'Share of the gap given back since the open.';
      } else { f('egBack').textContent = '—'; f('egBackSub').textContent = 'No gap to give back.'; }
      const g = res.gapStop;
      if (g) {
        f('egStopOut').textContent = g.skipped ? `${money(g.loss)} lost` : 'Stop not hit at the open';
        f('egStopSub').textContent = g.skipped ? `${g.side[0].toUpperCase()}${g.side.slice(1)} from ${px(input.entry)}, stop ${px(input.stop)}: filled at the open ${px(input.open)}, not the stop. Planned ${money(g.planned)}, ${money(g.extra)} more (${g.times.toFixed(1)}x).` : `${g.side[0].toUpperCase()}${g.side.slice(1)} from ${px(input.entry)}, stop ${px(input.stop)}: ${sMoney(g.openPL)} at the open; the planned ${money(g.planned)} loss still applies if the stop fills at its price.`;
      } else { f('egStopOut').textContent = 'Not entered'; f('egStopSub').textContent = 'Add an entry and stop held through the release to see whether the gap skipped the stop.'; }

      const tb = f('egRows');
      tb.textContent = '';
      const rows = scenarioRows(input);
      f('egRowsWrap').hidden = rows.length === 0;
      for (const row of rows) {
        const tr = doc.createElement('tr');
        if (row.yours) tr.className = 'eg-yours';
        const th = cell(tr, 'th', px(row.price), 'row');
        const lab = doc.createElement('span'); lab.className = 'eg-row-label'; lab.textContent = row.labels.join(' · '); th.appendChild(lab);
        cell(tr, 'td', row.givenBack < 0 ? `${Math.abs(row.givenBack).toFixed(0)}% further` : `${row.givenBack.toFixed(0)}%`);
        cell(tr, 'td', pct(row.dayPct));
        cell(tr, 'td', sMoney(row.buyerPL));
        cell(tr, 'td', SHORT[row.reading]);
        tb.appendChild(tr);
      }
      f('egNote').textContent = explain(input, res, money, px).join(' ');
    }

    function add() {
      if (!current) return;
      const { input, res } = current;
      const note = String(f('egName').value || '').trim().slice(0, 40);
      log.push({ note, close: input.close, open: input.open, later: input.later, gapPct: res.gapPct, dayPct: res.dayPct, fromOpenPct: res.fromOpenPct, givenBack: res.givenBack, reading: res.reading, faded: res.faded, skipped: res.gapStop ? res.gapStop.skipped : null });
      if (log.length > MAX_LOG) log = log.slice(-MAX_LOG);
      const saved = saveLog(storage, log);
      f('egSaveMsg').textContent = saved ? `Saved reaction ${log.length} in this browser.` : 'Added for this visit only: this browser is not saving data (private mode or storage blocked).';
      renderLog();
    }

    box.addEventListener('input', (e) => { if (e.target.id !== 'egName') render(); });
    box.addEventListener('change', (e) => { if (e.target.id !== 'egName') render(); });
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    f('egAdd').addEventListener('click', add);
    f('egUndo').addEventListener('click', () => { log.pop(); const saved = saveLog(storage, log); f('egSaveMsg').textContent = saved ? 'Removed the last reaction.' : 'Removed for this visit only: browser storage could not be updated.'; renderLog(); });
    f('egClear').addEventListener('click', () => {
      if (typeof confirm === 'function' && !confirm('Clear all saved reactions from this browser?')) return;
      log = []; const saved = saveLog(storage, log); f('egSaveMsg').textContent = saved ? 'Log cleared.' : 'Cleared for this visit only: browser storage could not be updated.'; renderLog();
    });
    f('egCopy').addEventListener('click', () => {
      const csv = toCSV(log);
      const done = () => { f('egSaveMsg').textContent = `Copied ${log.length} reaction${log.length === 1 ? '' : 's'} as CSV.`; };
      const fail = () => { f('egSaveMsg').textContent = 'Could not copy here. Select the table and copy it instead.'; };
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(csv).then(done, fail); else fail(); } catch (e) { fail(); }
    });
    box.querySelectorAll('[data-eg-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [close, high, low, open, later, shares, entry, stop, name] = btn.getAttribute('data-eg-preset').split('|');
        f('egClose').value = close; f('egHigh').value = high; f('egLow').value = low; f('egOpen').value = open; f('egLater').value = later;
        f('egShares').value = shares; f('egEntry').value = entry; f('egStop').value = stop; f('egName').value = name || '';
        render();
      });
    });
    render();
    renderLog();
  }

  if (typeof document !== 'undefined') {
    const go = () => { let s = null; try { s = window.localStorage; } catch (e) { s = null; } mount(document, s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  }

  return { STORE, MAX_LOG, READING, SHORT, parseNumber, parseOptional, decimalsOf, validate, classify, analyse, scenarioRows, explain, summarise, toCSV, loadLog, saveLog };
});
