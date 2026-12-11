'use strict';
/* FYNX Market Memory · event history.
 *
 * Builds events.json, published next to the daily bars on the research-data branch by the hourly
 * "Refresh public market research" job. Every row carries its date, source and source URL.
 *
 *   fomc       Federal Reserve policy decisions, from the statement links on the Fed's own meeting calendars
 *              (federalreserve.gov). Hike, cut or hold comes from the Fed's published target range (upper
 *              limit, FRED series DFEDTARU) before and after the decision; when that series cannot be read the
 *              outcome stays "unknown". Nothing is typed in by hand.
 *   claims     US weekly jobless claims release days (US Department of Labor archive), already collected by the
 *              Edge Radar job and reused here.
 *   releases   A permanent archive of high- and medium-importance calendar releases with their actual, forecast
 *              and previous values, as published each week. It only grows: rows are added and their actual value
 *              filled in when it appears; nothing is removed. This is FYNX's own surprise history.
 *
 * Failure rules: a source that cannot be read keeps its previously published rows. A parse that looks incomplete
 * (fewer meetings than any past year has had) is rejected rather than published. */
const DAY = 86400000;
const FED = 'https://www.federalreserve.gov';
const FED_PAGES = year => year >= 2021 ? `${FED}/monetarypolicy/fomccalendars.htm` : `${FED}/monetarypolicy/fomchistorical${year}.htm`;
const FRED_TARGET = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFEDTARU';
const FIRST_YEAR = 2016;
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);

/** Every FOMC statement press release linked from a Fed calendar page → decision dates (YYYY-MM-DD). */
/** Dates of published FOMC minutes (each scheduled or unscheduled meeting has them). */
function parseFomcMinutes(html) {
  const days = new Set();
  for (const m of String(html).matchAll(/fomcminutes(\d{4})(\d{2})(\d{2})\.htm/g)) days.add(`${m[1]}-${m[2]}-${m[3]}`);
  return days;
}
/** Meeting decision, unscheduled rate action, or another Committee statement (facilities, balance-sheet
 *  operations, framework) that did not set the rate. Recent statements whose minutes are not out yet count as meetings. */
function statementKind(d, minutes) {
  if (minutes.has(d.date)) return 'meeting';
  if (d.changeBp) return 'unscheduled';
  const latest = [...minutes].sort().at(-1);
  return latest && d.date > latest ? 'meeting' : 'other';
}
function parseFomcStatements(html, sourceURL) {
  const found = new Map();
  for (const m of String(html).matchAll(/\/newsevents\/pressreleases\/monetary(\d{4})(\d{2})(\d{2})a\.htm/g)) {
    const date = `${m[1]}-${m[2]}-${m[3]}`, t = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(t) || isoDay(t) !== date) continue;
    if (!found.has(date)) found.set(date, {date, statementURL: `${FED}/newsevents/pressreleases/monetary${m[1]}${m[2]}${m[3]}a.htm`, calendarURL: sourceURL});
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** FRED graph CSV (observation_date,SERIES) → sorted [{date, value}] with missing values dropped. */
function parseFredCsv(text) {
  const lines = String(text).trim().split(/\r?\n/);
  if (lines.length < 2 || !/^(observation_date|DATE),/i.test(lines[0])) throw new Error('Unexpected FRED CSV header.');
  const rows = [];
  for (const line of lines.slice(1)) {
    const [date, raw] = line.split(',');
    const value = Number(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && raw !== '.' && Number.isFinite(value)) rows.push({date, value});
  }
  if (!rows.length) throw new Error('FRED CSV has no observations.');
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

/** Outcome of each decision from the target range's upper limit: last value before the decision day and the
 *  first value within the following 7 days (a change takes effect the next day). */
function classify(decisions, target) {
  return decisions.map(d => {
    const before = [...target].reverse().find(r => r.date < d.date);
    const limit = isoDay(Date.parse(d.date) + 7 * DAY);
    const after = target.find(r => r.date > d.date && r.date <= limit && r.value !== before?.value) || target.filter(r => r.date > d.date && r.date <= limit).at(-1);
    if (!before || !after) return {...d, decision: 'unknown', upperBefore: before?.value ?? null, upperAfter: null, changeBp: null};
    const changeBp = Math.round((after.value - before.value) * 100);
    return {...d, decision: changeBp > 0 ? 'hike' : changeBp < 0 ? 'cut' : 'hold', upperBefore: before.value, upperAfter: after.value, changeBp};
  });
}

/** A New York wall-clock time on a date, in UTC (handles daylight saving). */
function nyTimeUTC(date, hour, minute = 0) {
  for (const offset of [4, 5]) {
    const t = Date.parse(`${date}T${String(hour + offset).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false}).formatToParts(t);
    const h = Number(parts.find(p => p.type === 'hour').value) % 24, m = Number(parts.find(p => p.type === 'minute').value);
    if (h === hour && m === minute) return new Date(t).toISOString();
  }
  return null;
}
/** 2:00 p.m. New York on the decision day: the regular FOMC statement time. */
const statementTimeUTC = date => nyTimeUTC(date, 14);

/** Reject a parse that misses meetings: every complete year since 2016 had at least 8 FOMC statements. */
function checkCompleteness(decisions, nowYear) {
  for (let y = FIRST_YEAR; y < nowYear; y++) {
    const n = decisions.filter(d => d.date.startsWith(y + '-')).length;
    if (n < 8) throw new Error(`FOMC calendar parse looks incomplete: ${n} statements in ${y}.`);
  }
}

/** Add newly published calendar rows to the permanent archive and fill in actual values as they appear. */
function archiveReleases(previous, calendar, observedAt) {
  const rows = new Map((Array.isArray(previous) ? previous : []).map(r => [r.id, r]));
  const source = calendar?.source || null, sourceURL = 'https://www.forexfactory.com/calendar';
  for (const e of Array.isArray(calendar?.all) ? calendar.all : []) {
    if (!['high', 'medium'].includes(e.impact) || !/^[A-Z]{3}$/.test(e.currency || '') || !e.title || !Number.isFinite(Date.parse(e.time))) continue;
    const id = e.stableEventID || e.id, old = rows.get(id);
    const row = {id, time: e.time, title: String(e.title).slice(0, 160), currency: e.currency, impact: e.impact,
      actual: e.actual ?? old?.actual ?? null, forecast: e.forecast ?? old?.forecast ?? null, previous: e.previous ?? old?.previous ?? null,
      firstSeenAt: old?.firstSeenAt || observedAt, updatedAt: observedAt, source, sourceURL};
    if (!old || JSON.stringify({...old, updatedAt: 0, firstSeenAt: 0}) !== JSON.stringify({...row, updatedAt: 0, firstSeenAt: 0})) rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => a.time.localeCompare(b.time) || a.currency.localeCompare(b.currency));
}

async function fetchText(url, timeout = 25000) {
  const res = await fetch(url, {headers: {'User-Agent': 'Mozilla/5.0 (compatible; FYNXFinanceWorld research; +https://www.fynxfinanceworld.com/market-memory)', Accept: 'text/html,text/csv,*/*'}, signal: AbortSignal.timeout(timeout)});
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  return res.text();
}

async function fomc(previous, {now = Date.now(), fetcher = fetchText} = {}) {
  const year = new Date(now).getUTCFullYear(), pages = new Set();
  for (let y = FIRST_YEAR; y <= year; y++) pages.add(FED_PAGES(Math.min(y, 2021)));
  const lists = [], minutes = new Set();
  for (const url of pages) { const html = await fetcher(url); lists.push(...parseFomcStatements(html, url)); for (const d of parseFomcMinutes(html)) minutes.add(d); }
  const byDate = new Map(); for (const d of lists) if (!byDate.has(d.date)) byDate.set(d.date, d);
  const decisions = [...byDate.values()].filter(d => d.date >= `${FIRST_YEAR}-01-01` && Date.parse(d.date) <= now).sort((a, b) => a.date.localeCompare(b.date));
  checkCompleteness(decisions, year);
  if (!minutes.size) throw new Error('No FOMC minutes links found; cannot tell meetings from other statements.');
  let target = null, targetError = null;
  try { target = parseFredCsv(await fetcher(FRED_TARGET)); } catch (e) { targetError = e.message; }
  const prevByDate = new Map((previous?.events || []).map(e => [e.date, e]));
  const events = (target ? classify(decisions, target) : decisions.map(d => ({...d, decision: prevByDate.get(d.date)?.decision || 'unknown', upperBefore: prevByDate.get(d.date)?.upperBefore ?? null, upperAfter: prevByDate.get(d.date)?.upperAfter ?? null, changeBp: prevByDate.get(d.date)?.changeBp ?? null})))
    .map(d => {
      const day = new Date(d.date + 'T12:00:00Z').getUTCDay();
      // Weekend actions (March 15, 2020) were unscheduled and not released at 2 p.m.; keep the date only.
      return {...d, time: day === 0 || day === 6 ? null : statementTimeUTC(d.date), weekend: day === 0 || day === 6, kind: statementKind(d, minutes)};
    });
  return {status: 'available', updatedAt: new Date(now).toISOString(), from: events[0]?.date || null, to: events.at(-1)?.date || null, count: events.length,
    source: 'Federal Reserve Board, FOMC meeting calendars and statements', sourceURL: `${FED}/monetarypolicy/fomccalendars.htm`,
    outcomeSource: 'Federal Reserve target range upper limit (FRED series DFEDTARU)', outcomeSourceURL: 'https://fred.stlouisfed.org/series/DFEDTARU',
    kindNote: 'kind: meeting (scheduled or unscheduled meeting with minutes), unscheduled (a rate change outside a meeting), other (a Committee statement that did not set the rate, such as facilities or balance-sheet operations).',
    outcomeStatus: target ? 'available' : 'unavailable', outcomeNote: target ? 'Hike, cut or hold compares the target range upper limit before the decision with its value in the following week.' : `Outcomes not refreshed: ${targetError}`,
    events};
}

/** Build the full events document. Each source fails independently and keeps its previous rows. */
async function buildEvents({previous, calendar, releaseDays, now = Date.now(), fetcher} = {}) {
  const observedAt = new Date(now).toISOString(), notes = [];
  let fomcDoc = previous?.fomc || {status: 'unavailable', events: []};
  try { fomcDoc = await fomc(previous?.fomc, {now, fetcher}); } catch (e) { notes.push(`FOMC: ${e.message} Keeping ${fomcDoc.events?.length || 0} previously published decisions.`); if (fomcDoc.events?.length) fomcDoc = {...fomcDoc, status: 'delayed'}; }
  const claims = (Array.isArray(releaseDays) && releaseDays.length ? releaseDays : previous?.claims?.events || []).filter(d => d.type === 'Unemployment Claims' || !d.type)
    .map(d => ({date: d.date, time: nyTimeUTC(d.date, 8, 30), source: d.source, sourceURL: d.sourceURL}));
  const releases = archiveReleases(previous?.releases?.events, calendar, observedAt);
  return {version: 1, generatedAt: observedAt, notes,
    fomc: fomcDoc,
    claims: {status: claims.length ? 'available' : 'unavailable', count: claims.length, from: claims[0]?.date || null, to: claims.at(-1)?.date || null,
      source: 'US Department of Labor, weekly claims press releases', sourceURL: 'https://oui.doleta.gov/unemploy/archive.asp', releaseTimeNote: 'Released at 8:30 a.m. New York time.', events: claims},
    releases: {status: releases.length ? 'collecting' : 'unavailable', count: releases.length, from: releases[0]?.time?.slice(0, 10) || null, to: releases.at(-1)?.time?.slice(0, 10) || null,
      collectingSince: previous?.releases?.collectingSince || (releases.length ? observedAt : null),
      source: 'Forex Factory weekly calendar, archived by FYNX each hour', sourceURL: 'https://www.forexfactory.com/calendar',
      note: 'High- and medium-importance releases with actual, forecast and previous values as published. The archive grows from the date collection began; earlier history is not back-filled.', events: releases}
  };
}

module.exports = {parseFomcStatements, parseFomcMinutes, statementKind, parseFredCsv, classify, statementTimeUTC, nyTimeUTC, checkCompleteness, archiveReleases, fomc, buildEvents, FED_PAGES, FRED_TARGET};
