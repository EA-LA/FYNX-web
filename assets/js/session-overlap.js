/* FYNX London / New York session clock (site-qa run 145).
 * "London and New York Session Playbook" lesson: the lesson's point is that a
 * fixed UTC schedule is wrong for part of the year because the UK and the US
 * change clocks on different dates. For two dates of your choice this turns a
 * London session, a New York session and a New York release time (each in its
 * own local time) into UTC and into your own time zone, shows the overlap, and
 * lists the weeks of the year when London and New York are 4 hours apart
 * instead of 5. Time zone rules come from the browser (Intl), not a hard-coded
 * table. Session hours are the user's own convention, not an official schedule.
 * Pure functions are exported for tests; the widget mounts on #soBox.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxSessionOverlap = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'fynx-session-overlap-v1';
  const FIELDS = ['d1', 'd2', 'ls', 'le', 'ns', 'ne', 'rel', 'tz'];
  const LON = 'Europe/London';
  const NY = 'America/New_York';
  const MIN = 60000;
  const DAY = 86400000;
  // Offered in the "Your time zone" list; '' means this device's own zone.
  const ZONES = [
    ['Europe/London', 'London'], ['America/New_York', 'New York'], ['UTC', 'UTC'],
    ['America/Chicago', 'Chicago'], ['America/Los_Angeles', 'Los Angeles'], ['America/Sao_Paulo', 'São Paulo'],
    ['Europe/Berlin', 'Berlin / Paris'], ['Africa/Lagos', 'Lagos'], ['Africa/Johannesburg', 'Johannesburg'],
    ['Asia/Dubai', 'Dubai'], ['Asia/Karachi', 'Karachi'], ['Asia/Kolkata', 'India'],
    ['Asia/Singapore', 'Singapore / Hong Kong'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney'],
  ];

  // Example dates and conventional session hours, not market data. Order follows FIELDS (tz kept as is).
  const PRESETS = {
    lesson: { label: 'Lesson example: 08:30 New York release, January vs mid-March', v: ['2026-01-14', '2026-03-18', '08:00', '17:00', '08:00', '17:00', '08:30'] },
    autumn: { label: 'Late October vs early November', v: ['2026-10-28', '2026-11-04', '08:00', '17:00', '08:00', '17:00', '08:30'] },
    seasons: { label: 'Summer vs winter', v: ['2026-07-15', '2026-12-09', '08:00', '17:00', '08:00', '17:00', '10:00'] },
  };

  function parseDate(text) {
    const m = /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s*$/.exec(String(text == null ? '' : text));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1) return null;
    if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
    return { y, m: mo, d };
  }

  // "8", "8:30", "08.30", "0830" -> minutes after midnight, or NaN.
  function parseTime(text) {
    const s = String(text == null ? '' : text).trim();
    let m = /^(\d{1,2})(?:[:.h](\d{2}))?$/.exec(s) || /^(\d{2})(\d{2})$/.exec(s);
    if (!m) return NaN;
    const h = +m[1], mi = m[2] == null ? 0 : +m[2];
    if (h > 23 || mi > 59) return NaN;
    return h * 60 + mi;
  }

  function validZone(tz) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; }
  }

  const fmtCache = {};
  function partsFormatter(tz) {
    if (!fmtCache[tz]) fmtCache[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    return fmtCache[tz];
  }

  // Wall-clock fields of instant t (ms) in zone tz.
  function wall(t, tz) {
    const o = {};
    for (const p of partsFormatter(tz).formatToParts(new Date(t))) if (p.type !== 'literal') o[p.type] = +p.value;
    if (o.hour === 24) o.hour = 0;
    return o;
  }

  // Minutes the zone is ahead of UTC at instant t.
  function offsetAt(t, tz) {
    const w = wall(t, tz);
    const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
    return Math.round((asUtc - Math.floor(t / MIN) * MIN) / MIN);
  }

  // UTC instant of local wall time (date, minutes) in tz. A time skipped by a
  // spring-forward change is moved forward by the gap and flagged.
  function zonedToUtc(date, minutes, tz) {
    const guess = Date.UTC(date.y, date.m - 1, date.d) + minutes * MIN;
    let t = guess - offsetAt(guess, tz) * MIN;
    const t2 = guess - offsetAt(t, tz) * MIN;
    const matches = (instant) => {
      const w = wall(instant, tz);
      return w.year === date.y && w.month === date.m && w.day === date.d && w.hour * 60 + w.minute === minutes;
    };
    // Use a real matching wall time when an offset changes between guesses.
    // Only move forward when neither candidate represents the requested time.
    if (t2 !== t && !matches(t)) t = matches(t2) ? t2 : Math.max(t, t2);
    const shifted = !matches(t);
    return { t, shifted };
  }

  function readInputs(raw, deviceZone) {
    const get = (k) => String(raw[k] == null ? '' : raw[k]).trim();
    try {
      const d1 = parseDate(get('d1'));
      if (!d1) throw new Error('Enter the first date as YYYY-MM-DD, for example 2026-01-14.');
      const d2txt = get('d2');
      const d2 = d2txt ? parseDate(d2txt) : null;
      if (d2txt && !d2) throw new Error('Enter the second date as YYYY-MM-DD, for example 2026-03-18, or leave it blank.');
      const time = (k, label, ex) => {
        const v = parseTime(get(k));
        if (!Number.isFinite(v)) throw new Error(`Enter ${label} as a 24-hour time, for example ${ex}.`);
        return v;
      };
      const x = {
        dates: d2 ? [d1, d2] : [d1],
        lon: [time('ls', 'the London session start (London time)', '08:00'), time('le', 'the London session end (London time)', '17:00')],
        ny: [time('ns', 'the New York session start (New York time)', '08:00'), time('ne', 'the New York session end (New York time)', '17:00')],
        rel: null,
        tz: get('tz') || deviceZone || 'UTC',
        deviceTz: !get('tz'),
      };
      if (x.lon[0] === x.lon[1]) throw new Error('The London session needs different start and end times.');
      if (x.ny[0] === x.ny[1]) throw new Error('The New York session needs different start and end times.');
      if (get('rel')) x.rel = time('rel', 'the release time (New York time), or leave it blank', '08:30');
      if (!validZone(x.tz)) throw new Error('Pick a time zone from the list.');
      // Moving a skipped spring-forward time ahead can collapse or reverse a session.
      for (const date of x.dates) {
        for (const [label, span, zone] of [['London', x.lon, LON], ['New York', x.ny, NY]]) {
          const interval = session(date, span, zone);
          if (interval.end <= interval.start) {
            throw new Error(`The ${label} session ends at or before its start after the clock change on ${dayText(date)}. Adjust the session hours.`);
          }
        }
      }
      return x;
    } catch (e) {
      return { error: e.message };
    }
  }

  // A session in its own zone on one date -> UTC interval. An end at or before
  // the start runs past midnight into the next local day.
  function session(date, span, tz) {
    const a = zonedToUtc(date, span[0], tz);
    const endDate = span[1] > span[0] ? date : nextDay(date);
    const b = zonedToUtc(endDate, span[1], tz);
    return { start: a.t, end: b.t, shifted: a.shifted || b.shifted };
  }

  function nextDay(date) {
    const t = new Date(Date.UTC(date.y, date.m - 1, date.d) + DAY);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  }

  function oneDate(x, date) {
    const noon = Date.UTC(date.y, date.m - 1, date.d, 12);
    const lon = session(date, x.lon, LON);
    const ny = session(date, x.ny, NY);
    const os = Math.max(lon.start, ny.start), oe = Math.min(lon.end, ny.end);
    const r = {
      date,
      offsets: { lon: offsetAt(noon, LON), ny: offsetAt(noon, NY), you: offsetAt(noon, x.tz) },
      lon, ny,
      overlap: oe > os ? { start: os, end: oe, minutes: (oe - os) / MIN } : null,
    };
    r.gap = (r.offsets.lon - r.offsets.ny) / 60;
    if (x.rel != null) {
      const rel = zonedToUtc(date, x.rel, NY);
      r.rel = { t: rel.t, shifted: rel.shifted, inLon: rel.t >= lon.start && rel.t < lon.end, inOverlap: !!r.overlap && rel.t >= r.overlap.start && rel.t < r.overlap.end };
    }
    return r;
  }

  // Runs of days in the year when London and New York are not 5 hours apart
  // (checked at 12:00 UTC, after both zones' early-morning clock changes).
  function mismatchWeeks(year) {
    const out = [];
    let cur = null;
    for (let t = Date.UTC(year, 0, 1, 12); t < Date.UTC(year + 1, 0, 1); t += DAY) {
      const gap = (offsetAt(t, LON) - offsetAt(t, NY)) / 60;
      const d = new Date(t);
      const day = { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
      if (gap !== 5) {
        if (cur && cur.gap === gap) cur.to = day;
        else { cur = { from: day, to: day, gap }; out.push(cur); }
      } else cur = null;
    }
    return out;
  }

  function analyse(x) {
    const days = x.dates.map((d) => oneDate(x, d));
    const years = Array.from(new Set(x.dates.map((d) => d.y))).sort();
    return { days, mismatch: years.map((y) => ({ year: y, runs: mismatchWeeks(y) })) };
  }

  // ---- formatting ----
  const pad = (n) => String(n).padStart(2, '0');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayText = (d) => `${WEEKDAYS[new Date(Date.UTC(d.y, d.m - 1, d.d)).getUTCDay()]} ${d.d} ${MONTHS[d.m - 1]} ${d.y}`;
  const shortDay = (d) => `${d.d} ${MONTHS[d.m - 1]}`;
  const hm = (mins) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
  // Clock time of t in tz, with a day marker relative to the chosen date.
  function clock(t, tz, date) {
    const w = wall(t, tz);
    const diff = Math.round((Date.UTC(w.year, w.month - 1, w.day) - Date.UTC(date.y, date.m - 1, date.d)) / DAY);
    return { text: `${pad(w.hour)}:${pad(w.minute)}`, day: diff };
  }
  const dayMark = (n) => (n === 0 ? '' : n > 0 ? `+${n}d` : `${n}d`);
  function utcLabel(mins) {
    if (mins === 0) return 'UTC';
    const s = mins > 0 ? '+' : '−', a = Math.abs(mins);
    return `UTC${s}${Math.floor(a / 60)}${a % 60 ? ':' + pad(a % 60) : ''}`;
  }
  const hours = (mins) => { const h = mins / 60; return Number.isInteger(h) ? `${h} h` : `${Math.floor(h)} h ${mins % 60} min`; };
  function zoneName(tz) {
    const z = ZONES.find((q) => q[0] === tz);
    return z ? z[1] : tz.replace(/^.*\//, '').replace(/_/g, ' ');
  }

  function explain(x, r) {
    const out = [];
    const [a, b] = r.days;
    const datedClock = (t, tz, date) => {
      const c = clock(t, tz, date);
      return c.text + (c.day ? ` (${dayMark(c.day)})` : '');
    };
    const ov = (q) => (q.overlap ? `${hours(q.overlap.minutes)} (${datedClock(q.overlap.start, 'UTC', q.date)}–${datedClock(q.overlap.end, 'UTC', q.date)} UTC)` : 'no overlap');
    const relativeTimes = (q) => {
      const midnight = Date.UTC(q.date.y, q.date.m - 1, q.date.d);
      return [q.lon.start, q.lon.end, q.ny.start, q.ny.end].map(t => t - midnight);
    };
    const gapText = (q) => `${q.gap} hours apart (London ${utcLabel(q.offsets.lon)}, New York ${utcLabel(q.offsets.ny)})`;
    if (!b) {
      out.push(`On ${dayText(a.date)} London and New York are ${gapText(a)}. With your session hours the overlap is ${ov(a)}. Add a second date in another month to see what moves.`);
    } else if (a.gap === b.gap && a.offsets.ny === b.offsets.ny) {
      if (relativeTimes(a).every((t, i) => t === relativeTimes(b)[i])) {
        out.push(`Both dates have London and New York ${gapText(a)}, and the sessions and the overlap (${ov(a)}) sit at the same UTC times. Try a date between mid-March and early April, or the last week of October, to see a change.`);
      } else {
        out.push(`At noon UTC on both dates London and New York are ${gapText(a)}, but a clock change affects the session times. The overlap goes from ${ov(a)} to ${ov(b)}.`);
      }
    } else {
      out.push(`On ${dayText(a.date)} London and New York are ${gapText(a)}; on ${dayText(b.date)} they are ${gapText(b)}. The overlap goes from ${ov(a)} to ${ov(b)}.`);
      if (a.gap !== b.gap) out.push('Each city keeps its own local hours, but the two clocks change on different dates, so a schedule written once in UTC (or in only one city’s time) is out by an hour on one of these dates.');
    }
    if (x.rel != null) {
      const relTexts = r.days.map((q) => `${datedClock(q.rel.t, 'UTC', q.date)} UTC (${datedClock(q.rel.t, LON, q.date)} London)`);
      const same = r.days.length === 2 && relTexts[0] === relTexts[1];
      out.push(`A release at ${hm(x.rel)} New York time stays at ${hm(x.rel)} in New York but is ${same ? relTexts[0] + ' on both dates' : relTexts.join(' on the first date and ') + (r.days.length === 2 ? ' on the second' : '')}.${r.days.some((q) => q.rel.shifted) ? ' That time does not exist on a spring-forward date in New York, so it is shown one hour later.' : ''}`);
      r.days.forEach((q) => {
        if (q.rel.inOverlap) return;
        const inNy = q.rel.t >= q.ny.start && q.rel.t < q.ny.end;
        const location = q.rel.inLon ? 'inside London hours but outside the overlap'
          : inNy ? 'inside New York hours but outside the overlap' : 'outside both sessions';
        out.push(`On ${shortDay(q.date)} the release falls ${location}.`);
      });
    }
    if (!x.deviceTz || x.tz !== LON) {
      const you = r.days.map((q) => utcLabel(q.offsets.you));
      out.push(`Your time zone (${zoneName(x.tz)}) is ${you[0]}${you[1] && you[1] !== you[0] ? ` on the first date and ${you[1]} on the second: your own clock changes too, on its own dates` : you[1] ? ' on both dates' : ''}.`);
    }
    if (r.days.some((q) => q.lon.shifted || q.ny.shifted)) out.push('One of your session times falls in an hour skipped by a clock change on that date, so it is shown one hour later.');
    out.push('Session hours are a convention you choose; currencies trade around the clock and banks, holidays and early closes vary. Check the market-hours page for holidays before building a schedule.');
    return out;
  }

  function saveState(store, state) {
    try { if (!store) return false; store.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function loadState(store) {
    try {
      const s = store && JSON.parse(store.getItem(KEY));
      if (!s || typeof s !== 'object') return null;
      for (const k of FIELDS) if (typeof s[k] !== 'string' || s[k].length > 40) return null;
      return s;
    } catch (e) { return null; }
  }

  function deviceZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
  }

  function mount(doc) {
    const box = doc.getElementById('soBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const id = (k) => 'so' + k.charAt(0).toUpperCase() + k.slice(1);
    const dz = deviceZone();
    const sel = f('soTz');
    if (sel && sel.options.length <= 1) {
      sel.options[0].textContent = `This device (${zoneName(dz)})`;
      for (const [v, label] of ZONES) { const o = doc.createElement('option'); o.value = v; o.textContent = label; sel.appendChild(o); }
    }
    let store = null;
    try { store = doc.defaultView.localStorage; } catch (e) { store = null; }
    const saved = loadState(store);
    if (saved) for (const k of FIELDS) {
      if (k === 'tz' && saved.tz && !ZONES.some((z) => z[0] === saved.tz)) continue;
      f(id(k)).value = saved[k];
    }
    const raw = () => { const o = {}; for (const k of FIELDS) o[k] = f(id(k)).value; return o; };

    function cell(tr, main, sub, tag) {
      const c = doc.createElement(tag || 'td');
      if (tag === 'th') c.scope = 'row';
      c.textContent = main;
      if (sub) { const s = doc.createElement('span'); s.className = 'so-sub'; s.textContent = sub; c.appendChild(s); }
      tr.appendChild(c);
    }
    const range = (s, e, tz, date) => {
      const a = clock(s, tz, date), b = clock(e, tz, date);
      const mark = (c) => (c.day ? ` (${dayMark(c.day)})` : '');
      return [`${a.text}${mark(a)}–\u200b${b.text}${mark(b)}`, ''];
    };

    function render(persist) {
      const x = readInputs(raw(), dz);
      const status = f('soStatus'), out = f('soResult');
      if (x.error) {
        status.textContent = x.error; status.hidden = false; out.hidden = true;
        f('soSaveMsg').textContent = 'Current entries are not saved. Correct the error to save them.';
        return;
      }
      status.hidden = true; out.hidden = false;
      const r = analyse(x);
      const [a, b] = r.days;
      f('soGap').textContent = b ? `${a.gap} h → ${b.gap} h` : `${a.gap} h`;
      f('soGapSub').textContent = 'London ahead of New York';
      const ovText = (q) => (q.overlap ? hours(q.overlap.minutes) : 'none');
      f('soOv').textContent = b ? `${ovText(a)} → ${ovText(b)}` : ovText(a);
      f('soOvSub').textContent = b ? `${shortDay(a.date)} → ${shortDay(b.date)}` : shortDay(a.date);
      if (x.rel != null) {
        const t = r.days.map((q) => clock(q.rel.t, x.tz, q.date));
        f('soRel2').textContent = t.map((c) => c.text + (c.day ? ' ' + dayMark(c.day) : '')).join(' → ');
        f('soRelSub').textContent = `your time · ${hm(x.rel)} New York`;
      } else { f('soRel2').textContent = '—'; f('soRelSub').textContent = 'no release time entered'; }
      f('soYouHead').textContent = `You (${zoneName(x.tz)})`;
      const body = f('soRows');
      body.textContent = '';
      r.days.forEach((q, i) => {
        const head = doc.createElement('tr');
        head.className = 'so-date';
        const th = doc.createElement('th');
        th.scope = 'rowgroup'; th.colSpan = 5;
        th.textContent = `${dayText(q.date)} · London ${utcLabel(q.offsets.lon)}, New York ${utcLabel(q.offsets.ny)}`;
        head.appendChild(th);
        body.appendChild(head);
        const rows = [['London session', q.lon.start, q.lon.end], ['New York session', q.ny.start, q.ny.end]];
        if (q.overlap) rows.push(['Overlap', q.overlap.start, q.overlap.end]);
        for (const [label, s, e] of rows) {
          const tr = doc.createElement('tr');
          if (label === 'Overlap') tr.className = 'lesson-yours';
          cell(tr, label, label === 'Overlap' ? hours(q.overlap.minutes) : '', 'th');
          for (const tz of [LON, NY, 'UTC', x.tz]) { const [m, sub] = range(s, e, tz, q.date); cell(tr, m, sub); }
          body.appendChild(tr);
        }
        if (!q.overlap) { const tr = doc.createElement('tr'); cell(tr, 'Overlap', '', 'th'); const td = doc.createElement('td'); td.colSpan = 4; td.textContent = 'The two sessions do not overlap'; tr.appendChild(td); body.appendChild(tr); }
        if (q.rel) {
          const tr = doc.createElement('tr');
          cell(tr, 'Release', q.rel.inOverlap ? 'in overlap' : '', 'th');
          for (const tz of [LON, NY, 'UTC', x.tz]) { const c = clock(q.rel.t, tz, q.date); cell(tr, c.text, dayMark(c.day)); }
          body.appendChild(tr);
        }
      });
      const mm = f('soMismatch');
      mm.textContent = '';
      for (const yr of r.mismatch) {
        const li = doc.createElement('li');
        li.textContent = yr.runs.length
          ? `${yr.year}: ` + yr.runs.map((run) => `${shortDay(run.from)} – ${shortDay(run.to)} (${run.gap} h apart)`).join('; ')
          : `${yr.year}: no weeks found (5 hours apart all year)`;
        mm.appendChild(li);
      }
      const note = f('soNote');
      note.textContent = '';
      for (const line of explain(x, r)) { const p = doc.createElement('p'); p.textContent = line; note.appendChild(p); }
      if (persist) f('soSaveMsg').textContent = saveState(store, raw()) ? 'Saved in this browser only.' : 'Could not save in this browser (private mode or storage blocked); results still work.';
    }
    box.addEventListener('input', () => render(true));
    box.addEventListener('change', () => render(true));
    box.addEventListener('submit', (e) => { e.preventDefault(); render(true); });
    box.querySelectorAll('[data-so-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-so-preset')];
        if (!p) return;
        p.v.forEach((v, i) => { f(id(FIELDS[i])).value = v; });
        render(true);
      });
    });
    const today = f('soToday');
    if (today) today.addEventListener('click', () => {
      const w = wall(Date.now(), dz);
      f('soD1').value = `${w.year}-${pad(w.month)}-${pad(w.day)}`;
      render(true);
    });
    render(false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEY, FIELDS, ZONES, PRESETS, LON, NY, parseDate, parseTime, validZone, offsetAt, zonedToUtc, readInputs, oneDate, mismatchWeeks, analyse, explain, clock, utcLabel, saveState, loadState };
});
