/* FYNX "How Markets React to Data Surprises" release worksheet (site-qa run 136).
 * The reader's own hypothetical or historical release numbers, split into what was
 * known before publication and what arrived with it:
 *   Headline surprise S = actual - consensus, in the release's own units
 *     (for a rate in %, that is percentage points, not percent).
 *   Direction: S > 0 is "stronger/hotter" when a higher number means a stronger economy,
 *     "weaker" when a higher number means weaker (e.g. unemployment); S = 0 is in line.
 *   Forecast range [lo, hi]: below if actual < lo, above if actual > hi, else inside
 *     (an edge counts as inside); outsideBy = distance past the nearer edge.
 *   Revision R = revised prior - prior as first published (only when a revision is given).
 *   Change from prior C = actual - (revised prior, else prior as first published).
 *   Two-period read for counts/levels only: S + R (e.g. jobs above plan over two months).
 *   Scaled surprise against the reader's past surprises p1..pn (n >= 3):
 *     sd = sample standard deviation (n - 1), z = S / sd,
 *     biggerThan = count of past |p| strictly below |S|.
 * Nothing here is a quote, a forecast or a signal. The release log stays in this browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxDataSurprise = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const STORE = 'fynx-data-surprise-log-v1';
  const MAX_LOG = 50;
  const LIMIT = 1e12;
  const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const has = (v) => v !== null && v !== undefined;

  function parseNumber(text) {
    let raw = String(text == null ? '' : text).trim().replace(/−/g, '-');
    // Only whitespace before the optional percent suffix is harmless. Never
    // concatenate separated digits or strip a sign before validating the token.
    if (raw.endsWith('%')) raw = raw.slice(0, -1).trimEnd();
    if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(raw)) return NaN;
    return Number(raw.replace(/,/g, ''));
  }
  // Blank -> null (not entered); anything else must parse.
  function parseOptional(text) {
    return String(text == null ? '' : text).trim() === '' ? null : parseNumber(text);
  }
  // A list of past surprises: commas, semicolons or spaces between values (no thousands separators).
  function parseList(text) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return [];
    return raw.replace(/−/g, '-').split(/[\s,;]+/).filter(Boolean).map((t) => {
      return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(t) ? Number(t) : NaN;
    });
  }
  function decimalsOf(...texts) {
    let d = 0;
    for (const t of texts) {
      const m = /\.(\d+)(?:\s*%)?$/.exec(String(t == null ? '' : t).trim());
      if (m) d = Math.max(d, m[1].length);
    }
    return Math.min(d, 4);
  }

  function validate(input) {
    const { unit, higher, consensus, actual, prior, revised, rangeLow, rangeHigh, past } = input;
    if (unit !== 'rate' && unit !== 'level') return 'Choose whether the release is a rate in % or a count/level.';
    if (higher !== 'strong' && higher !== 'weak') return 'Choose what a higher number means for this release.';
    const ok = (v) => Number.isFinite(v) && Math.abs(v) <= LIMIT;
    if (!ok(consensus)) return 'Enter the consensus (the survey median published before the release).';
    if (!ok(actual)) return 'Enter the actual published number.';
    if (has(prior) && !ok(prior)) return 'Enter the prior reading as a number, or leave it blank.';
    if (has(revised) && !ok(revised)) return 'Enter the revised prior as a number, or leave it blank.';
    if (has(revised) && !has(prior)) return 'Enter the prior as first published before its revision.';
    if (has(rangeLow) !== has(rangeHigh)) return 'Enter both ends of the forecast range, or leave both blank.';
    if (has(rangeLow) && (!ok(rangeLow) || !ok(rangeHigh))) return 'Enter the forecast range as two numbers.';
    if (has(rangeLow) && rangeLow > rangeHigh) return 'The lowest forecast cannot be above the highest forecast.';
    if (has(rangeLow) && (consensus < rangeLow || consensus > rangeHigh)) return 'The consensus should sit inside the forecast range. Check the low and high forecasts.';
    if (!Array.isArray(past)) return 'Enter past surprises as numbers separated by commas or spaces.';
    if (past.some((v) => !ok(v))) return 'Past surprises must be plain numbers (actual minus consensus) separated by commas or spaces, without thousands separators.';
    if (past.length > 0 && past.length < 3) return 'Enter at least 3 past surprises to scale this one, or leave the field blank.';
    if (past.length > 200) return 'Enter up to 200 past surprises.';
    return '';
  }

  function stats(past) {
    const n = past.length;
    const mean = past.reduce((s, v) => s + v, 0) / n;
    const sd = Math.sqrt(past.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (n - 1));
    return { n, mean: clean(mean), sd: clean(sd) };
  }
  function sizeWord(z) {
    const a = Math.abs(z);
    if (a < 0.5) return 'small';
    if (a < 1) return 'ordinary';
    if (a < 2) return 'large';
    return 'very large';
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const { unit, higher, consensus, actual, prior, revised, rangeLow, rangeHigh, past } = input;
    const way = higher === 'strong' ? 1 : -1;
    const surprise = clean(actual - consensus);
    const read = (v) => (sign(v) * way > 0 ? 'stronger' : sign(v) * way < 0 ? 'weaker' : 'inline');
    const dir = read(surprise);
    let range = null;
    if (has(rangeLow)) {
      const pos = actual < rangeLow ? 'below' : actual > rangeHigh ? 'above' : 'inside';
      range = { pos, outsideBy: pos === 'below' ? clean(rangeLow - actual) : pos === 'above' ? clean(actual - rangeHigh) : 0, width: clean(rangeHigh - rangeLow) };
    }
    const revision = has(revised) ? clean(revised - prior) : null;
    const base = has(revised) ? revised : has(prior) ? prior : null;
    const change = has(base) ? clean(actual - base) : null;
    const twoPeriod = unit === 'level' && revision !== null ? clean(surprise + revision) : null;
    let scaled = null;
    if (past.length >= 3) {
      const s = stats(past);
      const biggerThan = past.filter((v) => Math.abs(v) < Math.abs(surprise) - 1e-12).length;
      scaled = s.sd > 0 ? { ...s, z: clean(surprise / s.sd), size: sizeWord(surprise / s.sd), biggerThan } : { ...s, z: null, size: null, biggerThan };
    }
    const flags = [];
    if (revision !== null && sign(revision) !== 0 && sign(surprise) !== 0 && sign(revision) !== sign(surprise)) flags.push('mixed-revision');
    if (change !== null && sign(change) !== 0 && sign(surprise) !== 0 && sign(change) !== sign(surprise)) flags.push('beat-vs-prior');
    if (range && range.pos === 'inside' && surprise !== 0) flags.push('inside-range');
    if (range && range.pos !== 'inside') flags.push('outside-range');
    if (twoPeriod !== null && sign(twoPeriod) !== sign(surprise)) flags.push('two-period-flips');
    return { surprise, dir, range, revision, revisionDir: revision === null ? null : read(revision), base, change, twoPeriod, scaled, flags };
  }

  const WORD = { stronger: 'stronger or hotter than expected', weaker: 'weaker or cooler than expected', inline: 'in line with the consensus' };

  // The "how to read it" notes, in plain words. fmt(v) formats a value in the release's units.
  function explain(input, r, fmt, signedFmt) {
    const unitWord = input.unit === 'rate' ? ' percentage points' : '';
    const out = [];
    if (r.surprise === 0) out.push('The actual matched the consensus, so the headline holds no surprise; any reaction has to come from revisions, details or other releases.');
    else {
      out.push(`Headline: ${signedFmt(r.surprise)}${unitWord} against the consensus, ${WORD[r.dir]}.`);
      if (input.unit === 'rate') out.push(`Say "${signedFmt(r.surprise)} percentage points", not "${fmt(Math.abs(r.surprise))}%": the release itself was ${fmt(input.actual)}%.`);
    }
    if (r.flags.includes('outside-range')) out.push(`The number is ${r.range.pos} every forecast in your range, by ${fmt(r.range.outsideBy)}: no surveyed forecaster expected it.`);
    if (r.flags.includes('inside-range')) out.push('It sits inside the forecast range, so some forecasters expected a number like this; dispersion matters as well as the median.');
    if (r.flags.includes('mixed-revision')) out.push(`Mixed message: the prior was revised ${r.revision > 0 ? 'up' : 'down'} by ${fmt(Math.abs(r.revision))}, the other way from the headline surprise. Read both before calling the release strong or weak.`);
    if (r.flags.includes('two-period-flips')) out.push(`Counting the revision, the two periods together come in ${signedFmt(r.twoPeriod)} against plan, ${r.twoPeriod === 0 ? 'with no net surprise' : 'the opposite sign to the headline'}.`);
    if (r.flags.includes('beat-vs-prior')) out.push(`The headline is ${r.surprise > 0 ? 'above' : 'below'} the consensus yet ${r.change > 0 ? 'above' : 'below'} the previous reading: "${r.change > 0 ? 'rose' : 'fell'} from last time" and "${r.surprise > 0 ? 'beat' : 'missed'} expectations" are both true.`);
    if (r.scaled && r.scaled.z !== null) out.push(`Against your ${r.scaled.n} past surprises it is ${r.scaled.size} (${fmtZ(r.scaled.z)} standard deviations), bigger than ${r.scaled.biggerThan} of them. A big surprise still does not guarantee a lasting move.`);
    if (r.scaled && r.scaled.z === null) out.push('Your past surprises are all the same, so this one cannot be scaled against them.');
    return out;
  }
  function fmtZ(z) { return (z > 0 ? '+' : z < 0 ? '−' : '') + Math.abs(z).toFixed(2); }

  function summarise(log) {
    const counts = { stronger: 0, weaker: 0, inline: 0 };
    let mixed = 0, zSum = 0, zN = 0;
    for (const e of log) {
      counts[e.dir] = (counts[e.dir] || 0) + 1;
      if (e.mixed) mixed += 1;
      if (typeof e.z === 'number' && Number.isFinite(e.z)) { zSum += Math.abs(e.z); zN += 1; }
    }
    return { n: log.length, counts, mixed, avgAbsZ: zN ? clean(zSum / zN) : null, zN };
  }

  function toCSV(log) {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const v = (x) => (x === null || x === undefined ? '' : x);
    const rows = [['release', 'unit', 'higher_means', 'consensus', 'actual', 'prior_first', 'prior_revised', 'surprise', 'revision', 'scaled_z', 'reading']];
    for (const e of log) rows.push([q(e.note || ''), e.unit, e.higher === 'strong' ? 'stronger' : 'weaker', e.consensus, e.actual, v(e.prior), v(e.revised), e.surprise, v(e.revision), v(e.z), q(WORD[e.dir])]);
    return rows.map((r) => r.join(',')).join('\n');
  }

  function loadLog(storage) {
    try {
      const raw = storage && storage.getItem(STORE);
      const list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return [];
      return list.filter((e) => e && typeof e.dir === 'string' && Object.prototype.hasOwnProperty.call(WORD, e.dir) && Number.isFinite(e.surprise))
        .slice(-MAX_LOG)
        // Invalid saved precision must not make Intl.NumberFormat throw on page load.
        .map((e) => e.dp === undefined || (Number.isInteger(e.dp) && e.dp >= 0 && e.dp <= 4) ? e : { ...e, dp: 4 });
    } catch (e) { return []; }
  }
  function saveLog(storage, log) {
    try { if (!storage) return false; storage.setItem(STORE, JSON.stringify(log.slice(-MAX_LOG))); return true; } catch (e) { return false; }
  }

  function mount(doc, storage) {
    const box = doc.getElementById('dsBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('dsStatus'), out = f('dsResult');
    const NUM_IDS = ['dsConsensus', 'dsLow', 'dsHigh', 'dsPrior', 'dsActual', 'dsRevised'];
    let log = loadLog(storage);
    let current = null;
    const read = () => ({
      unit: f('dsUnit').value,
      higher: f('dsHigher').value,
      consensus: parseNumber(f('dsConsensus').value),
      actual: parseNumber(f('dsActual').value),
      prior: parseOptional(f('dsPrior').value),
      revised: parseOptional(f('dsRevised').value),
      rangeLow: parseOptional(f('dsLow').value),
      rangeHigh: parseOptional(f('dsHigh').value),
      past: parseList(f('dsPast').value),
    });
    const cell = (tr, tag, text, scope) => { const c = doc.createElement(tag); if (scope) c.scope = scope; c.textContent = text; tr.appendChild(c); };

    function renderLog() {
      const body = f('dsLogBody'), sum = f('dsLogSummary');
      body.textContent = '';
      f('dsLogWrap').hidden = log.length === 0;
      ['dsUndo', 'dsClear', 'dsCopy'].forEach((id) => { f(id).disabled = log.length === 0; });
      log.forEach((e, i) => {
        const d = e.dp || 0;
        const sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + (e.unit === 'rate' ? ' pp' : '');
        const tr = doc.createElement('tr');
        cell(tr, 'th', `${i + 1}. ${e.note || 'Release'}`, 'row');
        cell(tr, 'td', `${sg(e.surprise)} (${e.dir === 'inline' ? 'in line' : e.dir})`);
        cell(tr, 'td', e.revision === null || e.revision === undefined ? '—' : sg(e.revision));
        cell(tr, 'td', typeof e.z === 'number' ? fmtZ(e.z) : '—');
        body.appendChild(tr);
      });
      if (!log.length) { sum.textContent = 'No releases saved yet. Save each one you work through to compare them later.'; return; }
      const s = summarise(log);
      const parts = [`${s.n} release${s.n === 1 ? '' : 's'} saved: ${s.counts.stronger} stronger or hotter, ${s.counts.weaker} weaker or cooler, ${s.counts.inline} in line.`];
      if (s.mixed) parts.push(`${s.mixed} had a prior revision pointing the other way from the headline.`);
      if (s.avgAbsZ !== null) parts.push(`Average size where you entered past surprises: ${s.avgAbsZ.toFixed(2)} standard deviations (${s.zN} release${s.zN === 1 ? '' : 's'}).`);
      sum.textContent = parts.join(' ');
    }

    function render() {
      const input = read();
      const res = analyse(input);
      current = null;
      f('dsAdd').disabled = !!res.error;
      if (res.error) { status.textContent = res.error; status.hidden = false; out.hidden = true; return; }
      status.hidden = true; out.hidden = false;
      const dp = decimalsOf(...NUM_IDS.map((id) => f(id).value));
      current = { input, res, dp };
      const rate = input.unit === 'rate';
      const fmt = (v) => v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
      const signedFmt = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v));
      const u = rate ? ' pp' : '';
      const lvl = (v) => fmt(v) + (rate ? '%' : '');
      f('dsSurprise').textContent = signedFmt(res.surprise) + u;
      f('dsSurprise').setAttribute('data-dir', res.dir);
      f('dsSurpriseSub').textContent = `Actual ${lvl(input.actual)} vs consensus ${lvl(input.consensus)}: ${WORD[res.dir]}${rate && res.surprise !== 0 ? ' (pp = percentage points)' : ''}.`;
      if (res.range) {
        f('dsRange').textContent = res.range.pos === 'inside' ? 'Inside the range' : `${signedFmt(res.range.pos === 'above' ? res.range.outsideBy : -res.range.outsideBy)}${u} ${res.range.pos}`;
        f('dsRangeSub').textContent = `Forecasts ran from ${lvl(input.rangeLow)} to ${lvl(input.rangeHigh)} (width ${fmt(res.range.width)}${u}).`;
      } else { f('dsRange').textContent = 'Not entered'; f('dsRangeSub').textContent = 'Add the lowest and highest forecasts to see whether anyone expected this.'; }
      if (res.revision !== null) {
        f('dsRev').textContent = res.revision === 0 ? 'Unrevised' : signedFmt(res.revision) + u;
        f('dsRevSub').textContent = `Prior ${lvl(input.prior)} as first published, now ${lvl(input.revised)}${res.twoPeriod !== null ? `. Headline plus revision: ${signedFmt(res.twoPeriod)}` : ''}.`;
      } else { f('dsRev').textContent = 'None entered'; f('dsRevSub').textContent = has(input.prior) ? 'Leave blank if the prior was not revised.' : 'Enter the prior first, then any revision published with this release.'; }
      if (res.change !== null) {
        f('dsChange').textContent = signedFmt(res.change) + u;
        f('dsChangeSub').textContent = `From ${lvl(res.base)} (${res.revision !== null ? 'revised' : 'first published'} prior) to ${lvl(input.actual)}.`;
      } else { f('dsChange').textContent = 'Not entered'; f('dsChangeSub').textContent = 'Add the prior reading to compare with last time.'; }
      if (res.scaled && res.scaled.z !== null) {
        f('dsZ').textContent = `${fmtZ(res.scaled.z)} SD`;
        f('dsZSub').textContent = `${res.scaled.size[0].toUpperCase()}${res.scaled.size.slice(1)}: past surprises had a standard deviation of ${fmt(res.scaled.sd)}${u} over ${res.scaled.n} releases; bigger than ${res.scaled.biggerThan} of ${res.scaled.n}.`;
      } else if (res.scaled) { f('dsZ').textContent = 'Cannot scale'; f('dsZSub').textContent = 'Every past surprise is the same, so there is no spread to compare with.'; }
      else { f('dsZ').textContent = 'Not entered'; f('dsZSub').textContent = 'Add 3 or more past surprises (actual minus consensus) to see how unusual this one is.'; }

      const tb = f('dsTimeline');
      tb.textContent = '';
      const row = (when, item, value) => { const tr = doc.createElement('tr'); cell(tr, 'th', when, 'row'); cell(tr, 'td', item); cell(tr, 'td', value); tb.appendChild(tr); };
      row('Before', 'Consensus (survey median)', lvl(input.consensus));
      row('Before', 'Forecast range', res.range ? `${lvl(input.rangeLow)} to ${lvl(input.rangeHigh)}` : 'Not entered');
      row('Before', 'Prior, as first published', has(input.prior) ? lvl(input.prior) : 'Not entered');
      row('Before', 'Past surprises', input.past.length ? `${input.past.length} values, SD ${fmt(res.scaled.sd)}${u}` : 'Not entered');
      row('At release', 'Actual', lvl(input.actual));
      row('At release', 'Prior revised to', has(input.revised) ? lvl(input.revised) : 'No revision entered');
      row('Worked out', 'Surprise (actual − consensus)', signedFmt(res.surprise) + u);
      f('dsNote').textContent = explain(input, res, fmt, signedFmt).join(' ');
    }

    function add() {
      if (!current) return;
      const { input, res, dp } = current;
      const note = String(f('dsName').value || '').trim().slice(0, 40);
      log.push({ note, unit: input.unit, higher: input.higher, consensus: input.consensus, actual: input.actual, prior: input.prior, revised: input.revised, surprise: res.surprise, revision: res.revision, z: res.scaled ? res.scaled.z : null, dir: res.dir, mixed: res.flags.includes('mixed-revision'), dp });
      if (log.length > MAX_LOG) log = log.slice(-MAX_LOG);
      const saved = saveLog(storage, log);
      f('dsSaveMsg').textContent = saved ? `Saved release ${log.length} in this browser.` : 'Added for this visit only: this browser is not saving data (private mode or storage blocked).';
      renderLog();
    }

    box.addEventListener('input', (e) => { if (e.target.id !== 'dsName') render(); });
    box.addEventListener('change', (e) => { if (e.target.id !== 'dsName') render(); });
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    f('dsAdd').addEventListener('click', add);
    f('dsUndo').addEventListener('click', () => { log.pop(); const saved = saveLog(storage, log); f('dsSaveMsg').textContent = saved ? 'Removed the last release.' : 'Removed for this visit only: browser storage could not be updated.'; renderLog(); });
    f('dsClear').addEventListener('click', () => {
      if (typeof confirm === 'function' && !confirm('Clear all saved releases from this browser?')) return;
      log = []; const saved = saveLog(storage, log); f('dsSaveMsg').textContent = saved ? 'Log cleared.' : 'Cleared for this visit only: browser storage could not be updated.'; renderLog();
    });
    f('dsCopy').addEventListener('click', () => {
      const csv = toCSV(log);
      const done = () => { f('dsSaveMsg').textContent = `Copied ${log.length} release${log.length === 1 ? '' : 's'} as CSV.`; };
      const fail = () => { f('dsSaveMsg').textContent = 'Could not copy here. Select the table and copy it instead.'; };
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(csv).then(done, fail); else fail(); } catch (e) { fail(); }
    });
    box.querySelectorAll('[data-ds-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [unit, higher, consensus, actual, prior, revised, low, high, past, name] = btn.getAttribute('data-ds-preset').split('|');
        f('dsUnit').value = unit; f('dsHigher').value = higher;
        f('dsConsensus').value = consensus; f('dsActual').value = actual; f('dsPrior').value = prior; f('dsRevised').value = revised;
        f('dsLow').value = low; f('dsHigh').value = high; f('dsPast').value = past; f('dsName').value = name || '';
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

  return { STORE, MAX_LOG, WORD, parseNumber, parseOptional, parseList, decimalsOf, validate, analyse, explain, summarise, toCSV, loadLog, saveLog, sizeWord };
});
