#!/usr/bin/env node
'use strict';
/* FYNX translation pipeline (GitHub Actions, every 2 hours; see .github/workflows/translate-i18n.yml).
 *
 * Reads the built English site (dist/), finds every text segment of the configured pages and of recent FYNX
 * Intelligence stories that a language does not have yet, and translates it with the Google Gemini API.
 *
 * Cost: designed for the Gemini API free tier (a key from a project without billing cannot be charged; when the
 * daily limit is reached the API answers 429 and this run stops, to continue next time). Each request translates one
 * batch of segments into all 11 languages at once, and a run makes at most I18N_MAX_REQUESTS requests (default 18).
 * Unchanged text is never sent again: the cache is keyed by the English text.
 *
 * Quality: every translation is checked by core.validate() (numbers, market symbols, currency codes, links, brand).
 * A failed segment is retried in later runs and skipped after 3 failed attempts (listed in i18n/status.json).
 * Editorial translations in the cache are never replaced.
 *
 * Usage: GEMINI_API_KEY=… node scripts/i18n/translate.cjs [distDir]    (without a key it only updates the status) */
const fs = require('node:fs');
const path = require('node:path');
const C = require('./core.cjs');

const DIST = path.resolve(process.argv[2] || path.join(C.ROOT, 'dist'));
const KEY = process.env.GEMINI_API_KEY || '';
const MODELS = (process.env.GEMINI_MODEL || 'gemini-2.5-flash,gemini-2.5-flash-lite').split(',').map(s => s.trim()).filter(Boolean);
const MAX_REQUESTS = Number(process.env.I18N_MAX_REQUESTS || 18);
const BATCH_CHARS = 2600, BATCH_MAX = 30, MIN_GAP_MS = 7000;
const STATUS = process.env.I18N_STATUS_FILE || path.join(C.ROOT, 'i18n', 'status.json');
const LANGS = C.CONFIG.languages;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function routeFile(route) { return require('../build-i18n-pages.cjs').routeFile(DIST, route); }
/** Work list in priority order: the configured pages, then stories from the last few days, newest first. */
function sources() {
  const out = [];
  let articles = [];
  try { articles = JSON.parse(fs.readFileSync(path.join(C.ROOT, 'intelligence', 'data', 'articles.json'), 'utf8')).articles || []; } catch {}
  const since = Date.now() - C.CONFIG.stories.recentDays * 86400000;
  const byId = new Map(articles.map(a => [a.id.slice(0, 6), a]));
  const dir = path.join(DIST, C.CONFIG.stories.dir);
  if (fs.existsSync(dir)) {
    const stories = fs.readdirSync(dir).filter(d => /-[0-9a-f]{6}$/.test(d) && fs.existsSync(path.join(dir, d, 'index.html')))
      .map(d => ({route: `/${C.CONFIG.stories.dir}/${d}/`, at: Date.parse(byId.get(d.slice(-6))?.publishedAt || 0)}))
      .filter(s => s.at >= since).sort((a, b) => b.at - a.at);
    out.push(...stories.map(s => ({...s, kind: 'story'})));
  }
  // Core pages first (they rarely change and carry the most search value), then stories, newest first.
  out.unshift(...C.CONFIG.pages.map(p => ({route: p.route, kind: 'page'})));
  return out.filter(s => fs.existsSync(routeFile(s.route)));
}

const PROMPT = (langs, items) => `You are the professional financial translator for FYNX Finance World, a financial news and markets website.
Translate each English item into these languages: ${langs.map(l => `${l.code} (${l.english})`).join(', ')}.
Rules:
- Translate meaning faithfully for a general audience, in natural news style for each language. Do not add, remove or summarise information.
- Keep every number exactly as written, using Western digits 0-9 (never Arabic-Indic, Persian or Devanagari digits). You may change only the decimal/thousands separators to the language's convention.
- Keep unchanged: FYNX, FYNX Finance World, FYNX Terminal, ticker and market symbols (e.g. EURUSD, XAU/USD, SPX500, NVDA, BTC), currency codes (USD, EUR…), URLs, e-mail addresses, product names in Latin script such as "Edge Radar".
- Keep official names accurate; translate institution names (Federal Reserve, European Central Bank) the usual way in each language.
- Short UI labels stay short. Keep the same punctuation role (questions stay questions, arrows → stay).
- Output JSON only, matching the schema: one object per input item in the same order, with one key per language code.
Items:
${JSON.stringify(items)}`;

async function gemini(langs, items) {
  const schema = {type: 'ARRAY', items: {type: 'OBJECT', properties: Object.fromEntries(langs.map(l => [l.code, {type: 'STRING'}])), required: langs.map(l => l.code)}};
  let last;
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': KEY},
        body: JSON.stringify({contents: [{role: 'user', parts: [{text: PROMPT(langs, items)}]}], generationConfig: {temperature: 0.1, responseMimeType: 'application/json', responseSchema: schema}}),
        signal: AbortSignal.timeout(120000)
      }).catch(e => ({ok: false, status: 0, text: async () => e.message}));
      if (res.ok) {
        const body = await res.json();
        const text = body?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
        const arr = JSON.parse(text);
        if (!Array.isArray(arr) || arr.length !== items.length) throw new Error(`${model}: expected ${items.length} items, got ${Array.isArray(arr) ? arr.length : typeof arr}`);
        return {arr, model};
      }
      last = `${model} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`;
      if (res.status === 429) break;                           // daily or per-minute limit: try the next model
      if (res.status >= 500 || res.status === 0) { await sleep(2000 * (attempt + 1) ** 2); continue; }
      throw Object.assign(new Error(last), {fatal: res.status === 400 || res.status === 401 || res.status === 403});
    }
  }
  throw Object.assign(new Error(last || 'Gemini unavailable'), {quota: /HTTP 429/.test(last || '')});
}

function readStatus() { try { return JSON.parse(fs.readFileSync(STATUS, 'utf8')); } catch { return {}; } }

async function main() {
  if (!fs.existsSync(DIST)) throw new Error(`${DIST} not found. Build the site first (npm run build:site && node scripts/package-static.cjs).`);
  const prev = readStatus(), failures = prev.failures || {};
  const dicts = Object.fromEntries(LANGS.map(l => [l.code, C.loadSegments(l.code)]));
  const work = sources().map(s => ({...s, segs: C.segments(fs.readFileSync(routeFile(s.route), 'utf8'))})), pending = new Map();
  for (const s of work) for (const [k, en] of s.segs) if (LANGS.some(l => !dicts[l.code][k]) && (failures[k]?.attempts || 0) < 3 && !pending.has(k)) pending.set(k, en);
  const coverageNow = () => Object.fromEntries(work.map(s => {
    let total = 0; const done = Object.fromEntries(LANGS.map(l => [l.code, 0]));
    for (const [k, en] of s.segs) { total += en.length; for (const l of LANGS) if (dicts[l.code][k]) done[l.code] += en.length; }
    return [s.route, Object.fromEntries(LANGS.map(l => [l.code, total ? Math.round(done[l.code] / total * 1000) / 1000 : 0]))];
  }));
  const stats = {requests: 0, translated: 0, rejected: 0, model: null, stopped: null};
  if (!KEY) stats.stopped = 'GEMINI_API_KEY is not set; nothing translated.';
  const queue = [...pending];
  let lastCall = 0;
  while (KEY && queue.length && stats.requests < MAX_REQUESTS) {
    const batch = []; let chars = 0;
    while (queue.length && batch.length < BATCH_MAX && chars + queue[0][1].length <= BATCH_CHARS || (queue.length && !batch.length)) { const x = queue.shift(); batch.push(x); chars += x[1].length; }
    const langs = LANGS.filter(l => batch.some(([k]) => !dicts[l.code][k]));
    const wait = lastCall + MIN_GAP_MS - Date.now(); if (wait > 0) await sleep(wait);
    lastCall = Date.now(); stats.requests++;
    let out;
    try { out = await gemini(langs, batch.map(([, en]) => en)); }
    catch (e) {
      if (e.quota) { stats.stopped = 'Free-tier limit reached; continuing next run.'; break; }
      if (e.fatal) { stats.stopped = e.message; break; }
      for (const [k] of batch) failures[k] = {attempts: (failures[k]?.attempts || 0) + 1, error: e.message.slice(0, 160)};
      continue;
    }
    stats.model = out.model;
    for (const l of langs) {
      const pairs = {};
      batch.forEach(([k, en], i) => { if (!dicts[l.code][k] && out.arr[i]?.[l.code]) pairs[en] = out.arr[i][l.code]; });
      const rejected = C.addTranslations(l.code, pairs, 'machine');
      stats.translated += Object.keys(pairs).length - rejected.length; stats.rejected += rejected.length;
      for (const r of rejected) { const k = C.key(r.en); failures[k] = {attempts: (failures[k]?.attempts || 0) + 1, lang: l.code, error: r.problems.join('; ').slice(0, 160)}; }
      dicts[l.code] = C.loadSegments(l.code);
    }
    for (const [k] of batch) if (LANGS.every(l => dicts[l.code][k])) delete failures[k];
  }
  const counts = Object.fromEntries(LANGS.map(l => { const d = dicts[l.code]; const v = Object.values(d); return [l.code, {segments: v.length, editorial: v.filter(x => x.src === 'editorial').length, machine: v.filter(x => x.src === 'machine').length}]; }));
  const status = {updatedAt: new Date().toISOString(), engine: KEY ? `Google Gemini API (${MODELS.join(' → ')})` : 'not configured', lastRun: stats,
    pendingSegments: queue.length, languages: counts, coverage: coverageNow(), failures};
  fs.writeFileSync(STATUS, JSON.stringify(status, null, 1) + '\n');
  console.log(`Translation run: ${stats.requests} request(s), ${stats.translated} translations stored, ${stats.rejected} rejected by checks, ${queue.length} segment(s) still pending.${stats.stopped ? ' ' + stats.stopped : ''}`);
}
module.exports = {sources, main};
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
