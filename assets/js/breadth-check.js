/* FYNX breadth confirmation worksheet (site-qa run 144).
 * "Breadth Confirmation Checklist" lesson: for one session, compare the index
 * return with how widely the move was shared — advancing share of members,
 * up-volume share, sectors up, and cap-weighted versus equal-weighted return
 * (the lesson's worked example: index up while 40 members advance and 60
 * decline). Optional second part: daily net advances and index closes build a
 * cumulative advance-decline line and check whether the last day's new high
 * or low in the index was matched by the A/D line.
 * Pure functions are exported for tests; the widget mounts on #brBox.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxBreadthCheck = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'fynx-breadth-check-v1';
  const FIELDS = ['idx', 'adv', 'dec', 'unch', 'eq', 'secUp', 'secAll', 'uv', 'dv', 'net', 'closes'];
  const FLAT = 0.05; // index move (%) treated as flat
  const BAND = 5; // percentage points either side of 50% read as mixed
  const GAP = 0.25; // cap minus equal-weight gap (pp) worth naming
  const MAX_DAYS = 60;

  // Made-up numbers, not market data. Order follows FIELDS.
  const PRESETS = {
    lesson: { label: 'Lesson example: index up, 40 advance, 60 decline', v: ['0.8', '40', '60', '', '-0.3', '4', '11', '', '', '', ''] },
    broad: { label: 'Broad rally', v: ['1.2', '410', '85', '5', '1.5', '10', '11', '3.1', '0.6', '', ''] },
    adline: { label: 'New index high, A/D line lower', v: ['0.4', '210', '285', '5', '-0.2', '5', '11', '1.6', '2.0', '120, 85, -40, 60, -95, -150, 30, -75', '4000, 4032, 4021, 4048, 4040, 4035, 4051, 4067'] },
  };

  function parseNumber(text) {
    const s = String(text == null ? '' : text).trim().replace(/[−–]/g, '-');
    // Remove only a leading currency marker or a trailing percent marker.
    // Commas must form complete thousands groups; never join separated digits.
    const match = s.match(/^([+-]?)\s*(\$?)\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)\s*(%?)$/);
    if (!match || (match[2] && match[4])) return NaN;
    const value = Number(match[1] + match[3].replace(/,/g, ''));
    return Number.isFinite(value) ? value : NaN;
  }

  // "120, -40; 60" or one per line -> numbers, or null when any item is not a number.
  function parseList(text) {
    const parts = String(text == null ? '' : text).replace(/[−–]/g, '-').split(/[\s,;]+/).filter(Boolean);
    const out = parts.map((p) => (/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(p) ? Number(p) : NaN));
    return out.some((v) => !Number.isFinite(v)) ? null : out;
  }

  // Raw field text -> numbers, or { error }.
  function readInputs(raw) {
    const get = (k) => String(raw[k] == null ? '' : raw[k]).trim();
    const count = (k, label, example) => {
      const v = parseNumber(get(k));
      if (!Number.isInteger(v) || v < 0 || v > 1e5) throw new Error(`Enter ${label} as a whole number (0 or more), for example ${example}.`);
      return v;
    };
    const pct = (k, label, example) => {
      const v = parseNumber(get(k));
      if (!Number.isFinite(v) || v <= -100 || v > 1000) throw new Error(`Enter ${label} as a % (above −100), for example ${example}.`);
      return v;
    };
    const vol = (k, label, example) => {
      const v = parseNumber(get(k));
      if (!Number.isFinite(v) || v < 0 || v > 1e15) throw new Error(`Enter ${label} (0 or more, any unit), for example ${example}.`);
      return v;
    };
    try {
      const x = { idx: pct('idx', 'the index return', '0.8'), adv: count('adv', 'the number of advancing members', '40'), dec: count('dec', 'the number of declining members', '60'), unch: 0, eq: null, secUp: null, secAll: null, uv: null, dv: null, net: null, closes: null };
      if (x.adv + x.dec === 0) throw new Error('Enter at least one advancing or declining member.');
      if (get('unch')) x.unch = count('unch', 'unchanged members, or leave it blank', '0');
      if (get('eq')) x.eq = pct('eq', 'the equal-weighted return, or leave it blank', '-0.3');
      if (get('secUp') || get('secAll')) {
        x.secAll = count('secAll', 'how many sectors you counted', '11');
        x.secUp = count('secUp', 'how many of those sectors rose', '4');
        if (x.secAll < 1) throw new Error('Enter how many sectors you counted (at least 1).');
        if (x.secUp > x.secAll) throw new Error('Sectors up cannot be more than the sectors counted.');
      }
      if (get('uv') || get('dv')) {
        x.uv = vol('uv', 'up volume', '1.6');
        x.dv = vol('dv', 'down volume', '2.0');
        if (x.uv + x.dv === 0) throw new Error('Up and down volume cannot both be 0.');
      }
      if (get('net') || get('closes')) {
        const net = parseList(get('net'));
        const closes = parseList(get('closes'));
        if (!net) throw new Error('Daily net advances: enter numbers separated by commas, oldest first, for example 120, -40, 60.');
        if (!closes) throw new Error('Index closes: enter numbers separated by commas, oldest first, for example 4000, 4032, 4021.');
        if (net.length !== closes.length) throw new Error(`Enter one close for each day of net advances (${net.length} net advances, ${closes.length} closes).`);
        if (net.length < 3 || net.length > MAX_DAYS) throw new Error(`Enter between 3 and ${MAX_DAYS} days for the A/D line.`);
        if (closes.some((c) => c <= 0)) throw new Error('Index closes must be above 0.');
        if (net.some((n) => !Number.isInteger(n))) throw new Error('Net advances are whole numbers (advancers minus decliners).');
        x.net = net; x.closes = closes;
      }
      return x;
    } catch (e) {
      return { error: e.message };
    }
  }

  // Reading of one participation share (0-100) against the index direction.
  function readShare(share, dir) {
    if (dir === 0) return share > 50 + BAND ? 'leans up' : share < 50 - BAND ? 'leans down' : 'balanced';
    const s = dir > 0 ? share : 100 - share;
    return s > 50 + BAND ? 'confirms' : s < 50 - BAND ? 'diverges' : 'mixed';
  }

  function adLine(net, closes) {
    const line = [];
    let sum = 0;
    for (const n of net) { sum += n; line.push(sum); }
    const last = closes.length - 1;
    const prevMax = Math.max(...closes.slice(0, last)), prevMin = Math.min(...closes.slice(0, last));
    const adPrevMax = Math.max(...line.slice(0, last)), adPrevMin = Math.min(...line.slice(0, last));
    const idxHigh = closes[last] > prevMax, idxLow = closes[last] < prevMin;
    const adHigh = line[last] > adPrevMax, adLow = line[last] < adPrevMin;
    let kind = 'none';
    if (idxHigh) kind = adHigh ? 'confirmHigh' : 'divergeHigh';
    else if (idxLow) kind = adLow ? 'confirmLow' : 'divergeLow';
    const peakDay = line.indexOf(adPrevMax) + 1, troughDay = line.indexOf(adPrevMin) + 1;
    return {
      line, kind, idxHigh, idxLow, adHigh, adLow,
      idxChange: (closes[last] / closes[0] - 1) * 100,
      adChange: line[last] - line[0],
      belowPeak: adPrevMax - line[last], peakDay,
      abovePeak: line[last] - adPrevMin, troughDay,
      upDays: net.filter((n) => n > 0).length,
    };
  }

  function analyse(x) {
    const dir = Math.abs(x.idx) < FLAT ? 0 : Math.sign(x.idx);
    const total = x.adv + x.dec + x.unch;
    const rows = [];
    const advShare = (x.adv / (x.adv + x.dec)) * 100;
    rows.push({ key: 'adv', share: advShare, reading: readShare(advShare, dir) });
    if (x.uv != null) { const s = (x.uv / (x.uv + x.dv)) * 100; rows.push({ key: 'vol', share: s, reading: readShare(s, dir) }); }
    if (x.secAll != null) { const s = (x.secUp / x.secAll) * 100; rows.push({ key: 'sec', share: s, reading: readShare(s, dir) }); }
    let weight = null;
    if (x.eq != null) {
      const gap = x.idx - x.eq;
      let reading;
      if (dir === 0) reading = Math.abs(gap) < GAP ? 'balanced' : gap > 0 ? 'leans down' : 'leans up';
      else {
        const eqDir = Math.abs(x.eq) < FLAT ? 0 : Math.sign(x.eq);
        if (eqDir === -dir) reading = 'diverges';
        else if (dir * gap >= GAP) reading = 'mixed';
        else reading = eqDir === dir ? 'confirms' : 'mixed';
      }
      weight = { gap, reading };
      rows.push({ key: 'eq', share: null, gap, reading });
    }
    const judged = dir === 0 ? [] : rows;
    const confirms = judged.filter((r) => r.reading === 'confirms').length;
    const diverges = judged.filter((r) => r.reading === 'diverges').length;
    let verdict;
    if (dir === 0) verdict = 'flat';
    else if (diverges === 0 && confirms === judged.length) verdict = 'broad';
    else if (diverges > 0 && confirms === 0) verdict = 'narrow';
    else if (diverges === 0) verdict = 'leaning';
    else verdict = 'split';
    const r = { dir, total, adv: x.adv, dec: x.dec, unch: x.unch, net: x.adv - x.dec, ratio: x.dec ? x.adv / x.dec : null, advShare, advShareAll: (x.adv / total) * 100, rows, weight, confirms, diverges, measures: rows.length, verdict };
    if (x.net) r.ad = adLine(x.net, x.closes);
    return r;
  }

  const fmt = (v, dp) => Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const decimals = (v) => { const s = String(v); const i = s.indexOf('.'); return i < 0 ? 0 : Math.min(4, s.length - i - 1); };
  const pct = (v) => fmt(v, 0) + '%';
  const signed = (v, dp) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), dp);
  const ret = (v) => signed(v, Math.max(1, decimals(v))) + '%';
  const pp = (v) => signed(v, 2) + ' pp';
  const NAMES = { adv: 'Members advancing', vol: 'Up volume', sec: 'Sectors up', eq: 'Equal-weight vs index' };

  function explain(x, r) {
    const out = [];
    const word = r.dir > 0 ? 'rose' : r.dir < 0 ? 'fell' : 'was roughly flat';
    const ratio = r.ratio == null ? 'no decliners' : `an advance/decline ratio of ${fmt(r.ratio, 2)}`;
    out.push(`The index ${word} (${ret(x.idx)}) while ${fmt(x.adv, 0)} members advanced and ${fmt(x.dec, 0)} declined${x.unch ? ` (${fmt(x.unch, 0)} unchanged)` : ''}: net advances ${signed(r.net, 0)}, ${ratio}, ${fmt(r.advShare, 1)}% of the members that moved went up.`);
    if (r.verdict === 'flat') out.push(`With the index within ±${FLAT}% there is no direction to confirm; the readings show which way the members leaned.`);
    else if (r.verdict === 'broad') out.push(`Broad participation: all ${r.measures} measure${r.measures > 1 ? 's' : ''} you entered moved with the index.`);
    else if (r.verdict === 'narrow') out.push(`Narrow participation: ${r.diverges} of ${r.measures} measure${r.measures > 1 ? 's' : ''} went the other way and none clearly confirmed. The index move rests on fewer, probably larger, members.`);
    else if (r.verdict === 'leaning') out.push(`No measure contradicts the index, but ${r.measures - r.confirms} of ${r.measures} sat in the mixed zone (within ${BAND} points of 50%, or a large weighting gap).`);
    else out.push(`Split: ${r.confirms} measure${r.confirms > 1 ? 's' : ''} confirmed and ${r.diverges} diverged. Look at which members and sectors did the work.`);
    if (r.weight) {
      const g = r.weight.gap;
      if (Math.abs(g) >= GAP && r.dir !== 0) out.push(g * r.dir > 0 ? `The cap-weighted index beat the equal-weighted version by ${fmt(Math.abs(g), 2)} percentage points in its own direction, so the largest members did more of the move than the typical member.` : `The equal-weighted version moved ${fmt(Math.abs(g), 2)} points further than the index, so the typical member did at least as much as the largest ones.`);
      else if (r.dir !== 0) out.push(`Cap-weighted and equal-weighted returns are within ${GAP} points of each other, so weighting did not change the picture much.`);
    }
    if (r.ad) {
      const a = r.ad, n = x.closes.length;
      if (a.kind === 'divergeHigh') out.push(`A/D line: the index closed at a new ${n}-day high on the last day, but the A/D line is ${fmt(a.belowPeak, 0)} below its peak from day ${a.peakDay}. Fewer members joined the new high — context, not a date for a reversal.`);
      else if (a.kind === 'confirmHigh') out.push(`A/D line: the index and the A/D line both made new ${n}-day highs on the last day, so participation kept up.`);
      else if (a.kind === 'divergeLow') out.push(`A/D line: the index closed at a new ${n}-day low, but the A/D line is ${fmt(a.abovePeak, 0)} above its low from day ${a.troughDay}: fewer members joined the decline.`);
      else if (a.kind === 'confirmLow') out.push(`A/D line: the index and the A/D line both made new ${n}-day lows on the last day.`);
      else out.push(`A/D line: no new ${n}-day high or low in the index on the last day. Over the window the index moved ${signed(a.idxChange, 2)}% and the A/D line ${signed(a.adChange, 0)} from day 1; net advances were positive on ${a.upDays} of ${n} days.`);
    }
    out.push('These readings come from the same day’s prices, so they are not independent confirmations, and none of them dates a turn. Check that the counts cover the same members as the index.');
    return out;
  }

  function saveState(store, state) {
    try { if (!store) return false; store.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function loadState(store) {
    try {
      const s = store && JSON.parse(store.getItem(KEY));
      if (!s || typeof s !== 'object') return null;
      for (const k of FIELDS) if (typeof s[k] !== 'string' || s[k].length > 1200) return null;
      return s;
    } catch (e) { return null; }
  }

  function mount(doc) {
    const box = doc.getElementById('brBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const id = (k) => 'br' + k.charAt(0).toUpperCase() + k.slice(1);
    let store = null;
    try { store = doc.defaultView.localStorage; } catch (e) { store = null; }
    const saved = loadState(store);
    if (saved) for (const k of FIELDS) f(id(k)).value = saved[k];
    const raw = () => { const o = {}; for (const k of FIELDS) o[k] = f(id(k)).value; return o; };

    function cell(tr, main, sub, tag) {
      const c = doc.createElement(tag || 'td');
      if (tag === 'th') c.scope = 'row';
      c.textContent = main;
      if (sub) { const s = doc.createElement('span'); s.className = 'br-sub'; s.textContent = sub; c.appendChild(s); }
      tr.appendChild(c);
      return c;
    }

    function render(persist) {
      const x = readInputs(raw());
      const status = f('brStatus'), out = f('brResult');
      if (x.error) { status.textContent = x.error; status.hidden = false; out.hidden = true; if (persist) f('brSaveMsg').textContent = 'Current inputs are not saved.'; return; }
      status.hidden = true; out.hidden = false;
      const r = analyse(x);
      f('brShare').textContent = fmt(r.advShare, 1) + '%';
      f('brShareSub').textContent = `${fmt(r.advShareAll, 1)}% of all ${fmt(r.total, 0)} incl. unchanged`;
      f('brNetAdv').textContent = signed(r.net, 0);
      f('brNetSub').textContent = r.ratio == null ? 'no decliners' : `A/D ratio ${fmt(r.ratio, 2)}`;
      const VERDICT = { broad: 'Broad', narrow: 'Narrow', leaning: 'Mostly with the index', split: 'Split', flat: 'Index flat' };
      f('brVerdict').textContent = VERDICT[r.verdict];
      f('brVerdictSub').textContent = r.dir === 0 ? 'no direction to confirm' : `${r.confirms} confirm · ${r.diverges} diverge · ${r.measures} measured`;
      const body = f('brRows');
      body.textContent = '';
      for (const q of r.rows) {
        const tr = doc.createElement('tr');
        if (q.reading === 'diverges') tr.className = 'br-diverge';
        let main, sub;
        if (q.key === 'adv') { main = fmt(q.share, 1) + '%'; sub = `${fmt(x.adv, 0)} of ${fmt(x.adv + x.dec, 0)} moving`; }
        else if (q.key === 'vol') { main = fmt(q.share, 1) + '%'; sub = 'of up + down volume'; }
        else if (q.key === 'sec') { main = pct(q.share); sub = `${x.secUp} of ${x.secAll}`; }
        else { main = ret(x.eq); sub = `index ${ret(x.idx)} · gap ${pp(q.gap)}`; }
        cell(tr, NAMES[q.key], '', 'th');
        cell(tr, main, sub);
        cell(tr, q.reading);
        body.appendChild(tr);
      }
      const adWrap = f('brAdWrap');
      adWrap.hidden = !r.ad;
      if (r.ad) {
        const ab = f('brAdRows');
        ab.textContent = '';
        const last = x.closes.length - 1;
        x.closes.forEach((c, i) => {
          const tr = doc.createElement('tr');
          if (i === last) tr.className = 'lesson-yours';
          cell(tr, String(i + 1), i === last ? 'last' : '', 'th');
          cell(tr, fmt(c, decimals(c)), i ? signed((c / x.closes[i - 1] - 1) * 100, 2) + '%' : '');
          cell(tr, signed(x.net[i], 0));
          cell(tr, fmt(r.ad.line[i], 0));
          ab.appendChild(tr);
        });
      }
      const note = f('brNote');
      note.textContent = '';
      for (const line of explain(x, r)) { const p = doc.createElement('p'); p.textContent = line; note.appendChild(p); }
      if (persist) f('brSaveMsg').textContent = saveState(store, raw()) ? 'Saved in this browser only.' : 'Could not save in this browser (private mode or storage blocked); results still work.';
    }
    box.addEventListener('input', () => render(true));
    box.addEventListener('submit', (e) => { e.preventDefault(); render(true); });
    box.querySelectorAll('[data-br-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-br-preset')];
        if (!p) return;
        FIELDS.forEach((k, i) => { f(id(k)).value = p.v[i]; });
        render(true);
      });
    });
    const clear = f('brClear');
    if (clear) clear.addEventListener('click', () => {
      FIELDS.forEach((k) => { f(id(k)).value = ''; });
      f('brIdx').focus();
      render(false);
      f('brSaveMsg').textContent = saveState(store, raw()) ? 'Saved inputs cleared in this browser.' : 'Inputs cleared on screen only; browser storage could not be updated.';
    });
    render(false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEY, FIELDS, FLAT, BAND, GAP, MAX_DAYS, PRESETS, parseNumber, parseList, readInputs, readShare, adLine, analyse, explain, saveState, loadState };
});
