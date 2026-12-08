/* Two-point Fibonacci levels. All calculations run locally. */
(function () {
  function checkSwing(high, low, direction) {
    if (!Number.isFinite(high) || !Number.isFinite(low) || low <= 0 || high <= low) {
      throw new Error('Enter a positive swing low and a swing high greater than the low.');
    }
    if (!['up', 'down'].includes(direction)) throw new Error('Choose an uptrend or downtrend.');
  }
  function retracementPrice(high, low, direction, ratio) {
    const end = direction === 'up' ? high : low;
    const start = direction === 'up' ? low : high;
    if (ratio === 0) return end;
    if (ratio === 1) return start;
    return end + (start - end) * ratio;
  }
  function customPullbackPrice({ high, low, direction = 'up', percent }) {
    checkSwing(high, low, direction);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error('Choose a percentage from 0 to 100.');
    return retracementPrice(high, low, direction, percent / 100);
  }
  function calculate({ high, low, direction = 'up', entry = null }) {
    checkSwing(high, low, direction);
    if (entry !== null && (!Number.isFinite(entry) || entry <= 0)) throw new Error('Enter a positive entry price, or leave it blank.');
    const range = high - low;
    const retracements = [0.236, 0.382, 0.5, 0.618, 0.786].map(ratio => ({
      ratio, price: retracementPrice(high, low, direction, ratio),
    }));
    const extensions = [1.272, 1.618, 2].map(ratio => ({
      ratio, price: direction === 'up' ? low + range * ratio : high - range * ratio,
    }));
    if (![...retracements, ...extensions].every(level => Number.isFinite(level.price))) throw new Error('The price range is too large. Use smaller finite inputs.');
    const nearest = entry === null ? null : retracements.reduce((a, b) => Math.abs(a.price - entry) <= Math.abs(b.price - entry) ? a : b);
    return { range, retracements, extensions, nearest };
  }
  // Where an entry sits inside the swing, plus a reference stop and targets in R multiples.
  // Stop defaults to the start of the swing (100%); targets are the swing end (0%) and the 127.2% / 161.8% extensions.
  function plan({ high, low, direction = 'up', entry, stop = null }) {
    if (!Number.isFinite(entry) || entry <= 0) throw new Error('Enter a positive entry price to create a plan.');
    const base = calculate({ high, low, direction, entry });
    const up = direction === 'up';
    const range = base.range;
    const start = up ? low : high; // 100%
    const end = up ? high : low;   // 0%
    const depth = up ? (high - entry) / range : (entry - low) / range;
    const ladder = [{ ratio: 0, price: end }, ...base.retracements, { ratio: 1, price: start }];
    let zone;
    // Display rounding must not change the entry's position in a tight swing.
    // Permit floating-point noise only for a nearby internal level.
    const noise = Math.min(high * Number.EPSILON * 2, range * 1e-8);
    const exact = ladder.find(level => level.price === entry);
    const near = entry > low && entry < high && Math.abs(base.nearest.price - entry) <= noise;
    const at = exact || (near ? base.nearest : null);
    if (at) zone = { kind: 'at', level: at };
    else if (depth < 0) zone = { kind: 'beyondEnd' };
    else if (depth > 1) zone = { kind: 'beyondStart' };
    else {
      let i = 0;
      while (i < ladder.length - 1 && ladder[i + 1].ratio < depth) i++;
      zone = { kind: 'between', shallow: ladder[i], deep: ladder[i + 1] };
    }
    let stopPrice = start; let stopSource = 'swing';
    if (stop !== null) {
      if (!Number.isFinite(stop) || stop <= 0) throw new Error('Enter a positive stop price, or leave it blank to use the swing start.');
      stopPrice = stop; stopSource = 'custom';
    }
    if (up ? stopPrice >= entry : stopPrice <= entry) {
      throw new Error(up
        ? (stopSource === 'custom' ? 'For an uptrend (buy) the stop must be below the entry price.' : 'The entry is at or below the swing low, so there is no room for a stop at the swing start. Enter your own stop below the entry.')
        : (stopSource === 'custom' ? 'For a downtrend (sell) the stop must be above the entry price.' : 'The entry is at or above the swing high, so there is no room for a stop at the swing start. Enter your own stop above the entry.'));
    }
    const risk = Math.abs(entry - stopPrice);
    const targets = [{ label: 'swing end', ratio: 0, price: end }, base.extensions[0], base.extensions[1]].map(t => {
      const reward = up ? t.price - entry : entry - t.price;
      return { label: t.label || 'extension', ratio: t.ratio, price: t.price, reward, r: reward / risk };
    });
    return { depth, zone, stop: { price: stopPrice, source: stopSource, risk }, targets };
  }
  // Which retracement rows of the levels table to mark for an entry: the level it sits at,
  // or the two levels it sits between (0% / 100% are not table rows). Outside the swing: none.
  function entryMarks(zone) {
    const marks = new Map();
    if (!zone) return marks;
    const inTable = level => level && level.ratio > 0 && level.ratio < 1;
    if (zone.kind === 'at' && inTable(zone.level)) marks.set(zone.level.ratio, 'Your entry');
    if (zone.kind === 'between') for (const level of [zone.shallow, zone.deep]) if (inTable(level)) marks.set(level.ratio, 'Entry zone');
    return marks;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { calculate, plan, entryMarks, customPullbackPrice };
  if (typeof document === 'undefined') return;
  const el = id => document.getElementById(id);
  // A number field can have an empty value while the browser flags unfinished input.
  // Only a genuinely blank optional field should fall back to null.
  const optionalPrice = input => input.value.trim() === '' && !input.validity?.badInput ? null : input.valueAsNumber;
  function renderCustom() {
    const input = el('customPullback');
    const output = el('customPullbackResult');
    if (!input || !output) return null;
    const button = el('useCustomEntry');
    let entryValue = null;
    const percent = input.valueAsNumber;
    let text = '';
    let invalid = false;
    if (input.value !== '' || input.validity?.badInput) {
      invalid = !Number.isFinite(percent) || percent < 0 || percent > 100 || percent !== Number(percent.toFixed(3));
      if (invalid) {
        text = 'Enter a pullback from 0 to 100%, with up to 3 decimal places.';
      } else {
        try {
          const price = customPullbackPrice({ high: el('swingHigh').valueAsNumber, low: el('swingLow').valueAsNumber, direction: el('trendDirection').value, percent });
          const displayed = price.toFixed(Number(el('pricePrecision').value));
          text = `${percent}% pullback: ${displayed}`;
          if (Number(displayed) > 0 && Number.isFinite(Number(displayed))) entryValue = displayed;
          else text += '. Increase price precision to use this as an entry.';
        } catch (error) {
          text = error.message;
        }
      }
    }
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (output.textContent !== text) output.textContent = text;
    if (button) button.disabled = entryValue === null;
    return entryValue;
  }
  function render() {
    renderCustom();
    try {
      const entry = optionalPrice(el('entryPrice'));
      const result = calculate({ high: el('swingHigh').valueAsNumber, low: el('swingLow').valueAsNumber, direction: el('trendDirection').value, entry });
      const precision = Number(el('pricePrecision').value);
      const price = value => value.toFixed(precision);
      const percent = ratio => `${Number((ratio * 100).toFixed(1))}%`;
      el('fibError').hidden = true;
      el('zoneChip').textContent = 'Calculated';
      el('zoneTitle').textContent = el('trendDirection').value === 'up' ? 'Uptrend reference levels' : 'Downtrend reference levels';
      el('zoneDesc').textContent = 'Levels reflect your selected swing. They do not indicate the probability of a reversal.';
      el('rangeValue').textContent = price(result.range);
      el('goldenZoneValue').textContent = [result.retracements[2].price, result.retracements[3].price].sort((a,b) => a-b).map(price).join(' – ');
      el('nearestValue').textContent = result.nearest ? `${percent(result.nearest.ratio)} · ${price(result.nearest.price)}` : 'No entry provided';
      el('fibLevels').replaceChildren();
      let marks = new Map();
      if (entry !== null) {
        const up = el('trendDirection').value === 'up';
        // Stand-in stop: only the zone is needed here, so a stop error must not hide the marks.
        try { marks = entryMarks(plan({ high: el('swingHigh').valueAsNumber, low: el('swingLow').valueAsNumber, direction: el('trendDirection').value, entry, stop: up ? entry / 2 : entry * 2 }).zone); } catch (_) { marks = new Map(); }
      }
      for (const [type, levels] of [['Retracement', result.retracements], ['Extension', result.extensions]]) {
        for (const level of levels) {
          const row = document.createElement('tr');
          const mark = type === 'Retracement' ? marks.get(level.ratio) : undefined;
          const cells = [type, percent(level.ratio), price(level.price)].map(text => {
            const cell = document.createElement('td'); cell.textContent = text; row.append(cell); return cell;
          });
          if (mark) {
            row.className = 'is-entry-zone';
            const tag = document.createElement('span'); tag.className = 'fib-entry-tag'; tag.textContent = mark;
            cells[1].append(tag);
          }
          el('fibLevels').append(row);
        }
      }
      const exportLink = el('fibLevelsExport');
      if (exportLink) {
        const rows = ['Type,Ratio (%),Price'];
        for (const [type, levels] of [['Retracement', result.retracements], ['Extension', result.extensions]]) {
          for (const level of levels) rows.push([type, Number((level.ratio * 100).toFixed(1)), price(level.price)].join(','));
        }
        exportLink.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\r\n') + '\r\n');
        exportLink.hidden = false;
      }
      renderPlan(entry, precision, price, percent);
    } catch (error) {
      const exportLink = el('fibLevelsExport');
      if (exportLink) {
        exportLink.hidden = true;
        exportLink.removeAttribute('href');
      }
      el('fibPlan').hidden = true;
      el('fibError').textContent = error.message; el('fibError').hidden = false;
      el('zoneChip').textContent = 'Check inputs'; el('zoneTitle').textContent = 'No valid calculation';
      el('zoneDesc').textContent = error.message;
      for (const id of ['rangeValue', 'goldenZoneValue', 'nearestValue']) el(id).textContent = '—';
      el('fibLevels').replaceChildren();
    }
  }
  function renderPlan(entry, precision, price, percent) {
    const box = el('fibPlan');
    if (entry === null) { box.hidden = true; return; }
    box.hidden = false;
    const up = el('trendDirection').value === 'up';
    const stop = optionalPrice(el('stopPrice'));
    const name = level => level.ratio === 0 ? `the swing ${up ? 'high' : 'low'} (0%)`
      : level.ratio === 1 ? `the swing ${up ? 'low' : 'high'} (100%)` : `${percent(level.ratio)} (${price(level.price)})`;
    const pull = d => `${Number((d * 100).toFixed(1))}%`;
    let p = null; let err = '';
    try {
      p = plan({ high: el('swingHigh').valueAsNumber, low: el('swingLow').valueAsNumber, direction: el('trendDirection').value,
        entry, stop });
    } catch (e) { err = e.message; }
    if (!p) {
      // Still describe where the entry sits, using the swing start as a harmless stop stand-in.
      try { p = plan({ high: el('swingHigh').valueAsNumber, low: el('swingLow').valueAsNumber, direction: el('trendDirection').value, entry, stop: up ? entry / 2 : entry * 2 }); } catch (_) { p = null; }
    }
    let zone = '';
    if (p) {
      const z = p.zone; const e = price(entry);
      if (z.kind === 'at') zone = `Your entry ${e} is at ${z.level.ratio === 0 || z.level.ratio === 1 ? name(z.level) : `the ${name(z.level)} level`}.`;
      else if (z.kind === 'between') zone = `Your entry ${e} is a ${pull(p.depth)} pullback, between ${name(z.shallow)} and ${name(z.deep)}.`;
      else if (z.kind === 'beyondEnd') zone = `Your entry ${e} is ${up ? 'above the swing high' : 'below the swing low'}: price has not pulled back into this swing yet.`;
      else zone = `Your entry ${e} is ${up ? 'below the swing low' : 'above the swing high'}: the whole swing has been retraced (${pull(p.depth)}).`;
    }
    if (p?.zone.kind === 'between' && price(p.zone.shallow.price) === price(p.zone.deep.price)) {
      zone += ' Increase Price Precision to tell the displayed levels apart.';
    }
    el('fibPlanZone').textContent = zone;
    el('fibPlanError').textContent = err; el('fibPlanError').hidden = !err;
    el('fibPlanTable').hidden = !!err;
    el('fibPlanRows').replaceChildren();
    if (err || !p) return;
    const signed = v => { const r = Number(v.toFixed(precision)); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(precision); };
    const addRow = (cells, cls) => {
      const row = document.createElement('tr'); if (cls) row.className = cls;
      cells.forEach((text, i) => { const c = document.createElement(i === 0 ? 'th' : 'td'); if (i === 0) c.scope = 'row'; c.textContent = text; row.append(c); });
      el('fibPlanRows').append(row);
    };
    addRow([p.stop.source === 'custom' ? 'Your stop' : `Stop (swing ${up ? 'low' : 'high'})`, price(p.stop.price), signed(p.stop.price - entry), '−1R'], 'is-stop');
    for (const t of p.targets) {
      const label = t.ratio === 0 ? `Swing ${up ? 'high' : 'low'}` : `${percent(t.ratio)} ext`;
      addRow([label, price(t.price), signed(t.price - entry), t.reward > 0 ? `${t.r.toFixed(2)}R` : 'passed'], t.reward > 0 ? '' : 'is-passed');
    }
  }
  el('useCustomEntry')?.addEventListener('click', () => {
    const entryValue = renderCustom();
    if (entryValue === null) return;
    el('entryPrice').value = entryValue;
    render();
    el('customPullbackResult').textContent += '. Entry price updated.';
  });
  el('calculateBtn').addEventListener('click', render);
  el('resetBtn').addEventListener('click', () => {
    for (const [id, value] of Object.entries({ swingHigh: '1.1200', swingLow: '1.1000', entryPrice: '1.1124', stopPrice: '', trendDirection: 'up', pricePrecision: '4' })) el(id).value = value;
    const custom = el('customPullback');
    if (custom) custom.value = '';
    render();
  });
  for (const event of ['input', 'change']) el('customPullback')?.addEventListener(event, renderCustom);
  // Number inputs emit `input` before blur (including on iPhone); keep visible levels in sync.
  // `change` is retained for dropdowns and keyboard behavior.
  for (const id of ['swingHigh', 'swingLow', 'entryPrice', 'stopPrice']) el(id).addEventListener('input', render);
  for (const id of ['swingHigh', 'swingLow', 'entryPrice', 'stopPrice', 'trendDirection', 'pricePrecision']) {
    el(id).addEventListener('change', render);
    el(id).addEventListener('keydown', event => { if (event.key === 'Enter') render(); });
  }
  render();
})();
