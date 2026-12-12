'use strict';
/* FYNX multilingual pages · shared core.
 *
 * A page is split into "segments": each visible text node, the <title>, the description and social meta tags, and
 * the alt / title / placeholder / aria-label attributes. Each segment is keyed by a hash of its normalised English
 * text, so the same sentence (a menu label, a footer line, a headline that appears on several pages) is translated
 * once and reused everywhere. Translations live in i18n/segments/<lang>.json:
 *     {"<key>": {"en": "<English>", "t": "<translation>", "src": "editorial" | "machine", "at": "<ISO date>"}}
 * Anything inside code, prices, tickers or elements marked translate="no" / .notranslate is never a segment.
 * A machine translation is only stored when validate() confirms every number, ticker, URL and e-mail survived. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const parse5 = require('parse5');

const ROOT = path.resolve(__dirname, '..', '..');
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'config.json'), 'utf8'));
const SKIP_TAGS = new Set(['script', 'style', 'svg', 'code', 'pre', 'kbd', 'samp', 'noscript', 'template', 'textarea', 'math', 'iframe', 'canvas', 'select']);
const PROTECT_CLASS = /(?:^|\s)(?:notranslate|mono|fx-wordmark|company-wordmark|[\w-]*ticker[\w-]*|[\w-]*price[\w-]*|[\w-]*quote[\w-]*|[\w-]*-num\b|[\w-]*numeric[\w-]*|[\w-]*symbol[\w-]*)(?:\s|$)/;
const ATTRS = ['alt', 'title', 'placeholder', 'aria-label'];
const META = new Set(['description', 'og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt']);

const norm = s => String(s).replace(/\s+/g, ' ').trim();
const key = s => crypto.createHash('sha1').update(norm(s)).digest('hex').slice(0, 16);
/** Worth translating: has at least two letters and is not only a number, ticker, URL or symbol list. */
function translatable(text) {
  const t = norm(text);
  if (t.length < 2 || !/\p{L}{2}/u.test(t)) return false;
  if (/^(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.)\S*$/i.test(t)) return false;
  if (/^[A-Z0-9][A-Z0-9./:=^-]{1,15}$/.test(t)) return false;            // EURUSD, XAU/USD, BTC-USD, SPX500
  if (/^[\d\s.,:%+\-−–$€£¥()/×x]+[A-Za-z]{0,3}$/.test(t)) return false;  // 1.25%, $3,500, 12 bp
  if (/^(FYNX|FYNX Finance World|FINANCE WORLD|FYNX TERMINAL)$/i.test(t)) return false;
  return true;
}

const attr = (node, name) => (node.attrs || []).find(a => a.name === name)?.value;
function protectedNode(node) {
  if (!node.attrs) return false;
  if (attr(node, 'translate') === 'no' || attr(node, 'data-no-translate') !== undefined || attr(node, 'data-i18n-skip') !== undefined) return true;
  const cls = attr(node, 'class'); return cls ? PROTECT_CLASS.test(cls) : false;
}

/** Walk the parsed document and call visit(segment) for each translatable piece. */
function walk(doc, visit) {
  const rec = (node, inBody, blocked) => {
    const name = node.nodeName;
    if (name === 'body') inBody = true;
    if (node.tagName && (SKIP_TAGS.has(node.tagName) || protectedNode(node))) blocked = true;
    if (name === 'title' && !blocked) {
      const text = (node.childNodes || []).filter(c => c.nodeName === '#text').map(c => c.value).join('');
      if (translatable(text)) visit({kind: 'title', node, text});
      return;
    }
    if (name === 'meta' && node.attrs) {
      const id = attr(node, 'name') || attr(node, 'property');
      if (META.has(id) && translatable(attr(node, 'content') || '')) visit({kind: 'meta', node, attr: 'content', text: attr(node, 'content'), id});
    }
    if (inBody && !blocked && node.attrs) for (const a of ATTRS) { const v = attr(node, a); if (v && translatable(v)) visit({kind: 'attr', node, attr: a, text: v}); }
    for (const c of node.childNodes || []) {
      if (c.nodeName === '#text') { if (inBody && !blocked && translatable(c.value)) visit({kind: 'text', node: c, parent: node, text: c.value}); }
      else rec(c, inBody, blocked);
    }
    if (node.content) rec(node.content, inBody, blocked);   // <template> content is skipped by SKIP_TAGS
  };
  rec(doc, false, false);
}

function pageSegments(html) {
  const entries = new Map(), title = new Set(), description = new Set();
  walk(parse5.parse(html), s => {
    const k = key(s.text);
    if (!entries.has(k)) entries.set(k, norm(s.text));
    if (s.kind === 'title') title.add(k);
    if (s.kind === 'meta' && s.id === 'description') description.add(k);
  });
  return {entries, title, description};
}

function segments(html) {
  return pageSegments(html).entries;
}

/* ---- validation: nothing factual may change in translation ---- */
// Market symbols that must survive translation exactly: pairs (EURUSD, XAU/USD), symbols with digits (SPX500, US30),
// currency codes, and well-known tickers. Ordinary acronyms (CPI, ECB, GDP) may be localised (IPC, BCE, PIB).
const CCY = 'USD|EUR|GBP|JPY|CHF|CAD|AUD|NZD|CNY|CNH|HKD|SGD|SEK|NOK|DKK|MXN|BRL|INR|KRW|TRY|ZAR|RUB|XAU|XAG|BTC|ETH|USDT|USDC|XRP|SOL|BNB|ADA|DOGE';
const TICKER = new RegExp(`\\b(?:(?:${CCY})\\/?(?:${CCY})|[A-Z]{2,5}\\d{2,4}|(?:${CCY})|AAPL|NVDA|TSLA|MSFT|AMZN|GOOGL?|META|NFLX|AMD|INTC|SPY|QQQ|DIA|IWM|TLT|GLD|VIX|DXY|S&P 500)\\b`, 'g');
const URLISH = /(?:https?:\/\/|www\.)[^\s)]+|[\w.+-]+@[\w-]+\.[\w.]+/g;
/** Same numbers (ignoring thousands/decimal separator style), same tickers and acronyms, same URLs, no markup. */
function validate(en, t, locale = 'de') {
  const problems = [];
  if (typeof t !== 'string' || !t.trim()) return ['empty'];
  if (/<\/?[a-z][^>]*>/i.test(t)) problems.push('markup added');
  problems.push(...require('./quality.cjs').meaningChecks(en,t,locale));
  const tick = new Set((String(en).match(TICKER) || []).filter(x => !/^(I|A|AM|PM|OK|TV)$/.test(x)));
  for (const x of tick) if (!(t.match(TICKER)||[]).includes(x)) problems.push(`ticker/acronym ${x} missing`);
  for (const u of String(en).match(URLISH) || []) if (!t.includes(u)) problems.push(`link ${u} missing`);
  if (/FYNX/.test(en) && !/FYNX/.test(t)) problems.push('brand FYNX missing');
  if (t.length > en.length * 4 + 40) problems.push('too long');
  return problems;
}

/* ---- cache ---- */
const SEG_DIR = process.env.I18N_SEGMENTS_DIR || path.join(ROOT, 'i18n', 'segments');   // overridable for tests
const segFile = code => path.join(SEG_DIR, `${code}.json`);
function loadSegments(code) {
  return fs.existsSync(segFile(code)) ? JSON.parse(fs.readFileSync(segFile(code), 'utf8')) : {};
}
function usableSegments(code) {
  return Object.fromEntries(Object.entries(loadSegments(code)).filter(([id, entry]) =>
    typeof entry.en === 'string' && key(entry.en) === id && !validate(entry.en, entry.t, code).length));
}
function writeJson(file, value) {
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1) + '\n');
  fs.renameSync(temporary, file);
}
function saveSegments(code, data) {
  fs.mkdirSync(path.dirname(segFile(code)), {recursive: true});
  const sorted = Object.fromEntries(Object.entries(data).sort(([a], [b]) => a.localeCompare(b)));
  writeJson(segFile(code), sorted);
}
/** Add translations ({english: translation}) to a language cache. Machine entries never replace human ones. */
function addTranslations(code, pairs, src, {at = new Date().toISOString()} = {}) {
  const data = loadSegments(code), rejected = [];
  for (const [en, t] of Object.entries(pairs)) {
    const k = key(en), old = data[k];
    if (old && old.src === 'editorial' && src !== 'editorial') continue;   // machine output never replaces editorial text
    const problems = validate(en, t, code);
    if (problems.length) { rejected.push({en, t, problems}); continue; }
    data[k] = {en: norm(en), t: norm(t), src, at};
  }
  saveSegments(code, data);
  return rejected;
}

/* ---- localisation of one page ---- */
const lang = code => CONFIG.languages.find(l => l.code === code || l.path === code);
const localUrl = (l, route) => `${CONFIG.site}/${l.path}${route === '/' ? '/' : route}`;
const enUrl = route => `${CONFIG.site}${route}`;
function hreflangLinks(route, available) {
  const links = [`<link rel="alternate" hreflang="en" href="${enUrl(route)}">`];
  for (const l of CONFIG.languages) if (available.includes(l.code)) links.push(`<link rel="alternate" hreflang="${l.hreflang}" href="${localUrl(l, route)}">`);
  links.push(`<link rel="alternate" hreflang="x-default" href="${enUrl(route)}">`);
  return links.join('\n');
}

const setAttr = (node, name, value) => { const a = (node.attrs ||= []).find(x => x.name === name); if (a) a.value = value; else node.attrs.push({name, value}); };
const findAll = (node, test, out = []) => { if (test(node)) out.push(node); for (const c of node.childNodes || []) findAll(c, test, out); if (node.content) findAll(node.content, test, out); return out; };

/**
 * localize(html, {code, route, available, routes}) → {html, coverage, chars, done, missing, core}
 *   routes: map of English route → true for every page that has a localized version in this language, so internal
 *   links point to the same language where it exists.
 */
let UI_LIST;
// Labels drawn by JavaScript (header, menus, footer) that are not in the static HTML.
function uiStrings(code, dict) {
  if (UI_LIST === undefined) { try { UI_LIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/ui.json'), 'utf8')); } catch { UI_LIST = []; } }
  const out = {};
  for (const en of UI_LIST) { const hit = dict[key(en)]; if (hit && hit.t && norm(hit.en) === norm(en) && norm(hit.t) !== norm(en)) out[norm(en)] = hit.t; }
  return out;
}

function localize(html, {code, route, available = [], routes = new Set(), dict = loadSegments(code)}) {
  const l = lang(code); if (!l) throw new Error('Unknown language ' + code);
  const doc = parse5.parse(html);
  let total = 0, done = 0; const core = {title: false, description: false, h1: false}; const missing = new Set();
  const parentState = new Map();
  walk(doc, s => {
    const k = key(s.text), hit = dict[k], weight = norm(s.text).length;
    if (s.kind === 'text') { total += weight; const st = parentState.get(s.parent) || {t: 0, n: 0}; st.n++; parentState.set(s.parent, st); }
    if (!hit) { if (s.kind === 'text') missing.add(norm(s.text)); return; }
    if (s.kind === 'text') {
      done += weight;
      const lead = s.node.value.match(/^\s*/)[0], trail = s.node.value.match(/\s*$/)[0];
      s.node.value = lead + hit.t + trail;
      parentState.get(s.parent).t++;
      if (s.parent.tagName === 'h1') core.h1 = true;
    } else if (s.kind === 'title') { const t = s.node.childNodes.find(c => c.nodeName === '#text'); if (t) t.value = hit.t; core.title = true; }
    else { setAttr(s.node, s.attr, hit.t); if (s.id === 'description') core.description = true; }
  });
  // Elements whose text is all translated are kept away from the in-browser translator; untranslated ones say they are English.
  for (const [el, st] of parentState) {
    if (!el.attrs) continue;
    if (st.t === st.n) { setAttr(el, 'translate', 'no'); const cls = attr(el, 'class') || ''; if (!/\bnotranslate\b/.test(cls)) setAttr(el, 'class', (cls + ' notranslate').trim()); }
    else if (st.t === 0 && el.tagName !== 'body' && el.tagName !== 'main') setAttr(el, 'lang', 'en');
  }
  const htmlEl = findAll(doc, n => n.tagName === 'html')[0];
  setAttr(htmlEl, 'lang', l.hreflang); setAttr(htmlEl, 'dir', l.dir); setAttr(htmlEl, 'data-fynx-localized', l.code);
  const head = findAll(doc, n => n.tagName === 'head')[0];
  const self = localUrl(l, route);
  for (const n of findAll(head, n => n.tagName === 'link' && attr(n, 'rel') === 'canonical')) setAttr(n, 'href', self);
  for (const n of findAll(head, n => n.tagName === 'meta')) {
    const p = attr(n, 'property') || attr(n, 'name');
    if (p === 'og:url' || p === 'twitter:url') setAttr(n, 'content', self);
    if (p === 'og:locale') setAttr(n, 'content', l.ogLocale);
  }
  // Structured data: page URL and language, and translated headline/name/description where the cache has them.
  for (const s of findAll(doc, n => n.tagName === 'script' && attr(n, 'type') === 'application/ld+json')) {
    const t = s.childNodes?.[0]; if (!t) continue;
    try {
      const data = JSON.parse(t.value);
      const visit = o => {
        if (Array.isArray(o)) return o.forEach(visit);
        if (!o || typeof o !== 'object') return;
        for (const [k2, v] of Object.entries(o)) {
          if (typeof v === 'string') {
            if (['headline', 'description', 'alternativeHeadline', 'name', 'abstract'].includes(k2) && o['@type'] !== 'Organization' && o['@type'] !== 'Person' && dict[key(v)]) o[k2] = dict[key(v)].t;
            if ((k2 === 'url' || k2 === 'item' || k2 === '@id' || k2 === 'mainEntityOfPage') && v.split('#')[0] === enUrl(route)) o[k2] = v.replace(enUrl(route), self);
          } else visit(v);
        }
        if (['WebPage', 'NewsArticle', 'Article', 'CollectionPage', 'ItemList'].includes(o['@type'])) o.inLanguage = l.hreflang;
      };
      visit(data); t.value = JSON.stringify(data).replace(/</g, '\\u003c');
    } catch {}
  }
  // The localized file lives one folder deeper, so relative URLs are pinned to what they meant on the English page.
  const RELATIVE_ATTRS = ['href', 'src', 'poster', 'action', 'data-src', 'data-href'];
  const isRelative = v => v && !/^(?:[a-z][a-z0-9+.-]*:|\/|#|\?|\{|\$)/i.test(v.trim());
  const pin = v => { try { const u = new URL(v.trim(), CONFIG.site + route); return u.pathname + u.search + u.hash; } catch { return v; } };
  for (const n of findAll(doc, x => x.attrs && x.attrs.length)) {
    for (const name of RELATIVE_ATTRS) { const v = attr(n, name); if (isRelative(v)) setAttr(n, name, pin(v)); }
    const set = attr(n, 'srcset');
    if (set) setAttr(n, 'srcset', set.split(',').map(part => { const [u, ...rest] = part.trim().split(/\s+/); return [isRelative(u) ? pin(u) : u, ...rest].join(' '); }).join(', '));
  }
  // Internal links go to the same language where that page exists.
  for (const a of findAll(doc, n => n.tagName === 'a' && attr(n, 'href'))) {
    const href = attr(a, 'href'); let u;
    try { u = new URL(href, CONFIG.site + route); } catch { continue; }
    if (u.origin !== CONFIG.site && u.origin !== 'https://fynxfinanceworld.com') continue;
    const p = u.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
    if (routes.has(p)) setAttr(a, 'href', `/${l.path}${p === '/' ? '/' : p}${u.search}${u.hash}`);
  }
  // Preserve the order of Latin market identifiers and signed values inside RTL prose.
  if (l.dir === 'rtl') {
    const tokens = /(?:[+−-]?[$€£¥]?\d+(?:[.,:]\d+)*(?:%|٪)?|\b[A-Z]{2,8}(?:\/[A-Z]{2,5})?\b)/g;
    for (const n of findAll(doc, n => n.nodeName==='#text' && n.parentNode?.tagName)) {
      const parent=n.parentNode;
      if (!['p','td','th','li','dd','b','i','span','time','h1'].includes(parent.tagName)) continue;
      if (!/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(n.value)) continue;
      const parts=[];let start=0;
      for (const match of n.value.matchAll(tokens)) {
        if (match.index>start) parts.push({nodeName:'#text',value:n.value.slice(start,match.index),parentNode:parent});
        const bdi={nodeName:'bdi',tagName:'bdi',attrs:[{name:'dir',value:'ltr'}],namespaceURI:'http://www.w3.org/1999/xhtml',parentNode:parent,childNodes:[]};
        bdi.childNodes.push({nodeName:'#text',value:match[0],parentNode:bdi});parts.push(bdi);start=match.index+match[0].length;
      }
      if(start) {parts.push({nodeName:'#text',value:n.value.slice(start),parentNode:parent});parent.childNodes.splice(parent.childNodes.indexOf(n),1,...parts);}
    }
  }
  for (const n of findAll(doc, n => n.attrs)) {
    for (const a of ['data-intel-title','data-story-title']) {
      const source = attr(n,a);
      if (source && dict[key(source)]) setAttr(n,a,dict[key(source)].t);
    }
    if (attr(n,'data-intel-url') === enUrl(route)) setAttr(n,'data-intel-url',self);
    if (attr(n,'data-search') !== undefined) {
      const labels = findAll(n,c=>c.nodeName==='#text').map(c=>c.value).join(' ');
      setAttr(n,'data-search',attr(n,'data-search')+' '+labels);
    }
  }
  let out = parse5.serialize(doc);
  const ui = uiStrings(code, dict);
  const uiTag = Object.keys(ui).length ? `\n<script type="application/json" id="fynx-ui-strings">${JSON.stringify(ui).replace(/</g, '\\u003c')}</script>` : '';
  // A physical left:-9999px skip link creates a 10,000px scroll range in RTL.
  const rtlStyle = l.dir === 'rtl' ? '<style>html[dir=rtl] .fx-skip:not(:focus),html[dir=rtl] .fx-sr{left:auto;right:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}html[dir=rtl] .fx-skip:focus{left:auto;right:12px}</style>' : '';
  const tags = `${rtlStyle}${hreflangLinks(route, available)}\n<meta name="fynx-page-language" content="${l.code}">${uiTag}`;
  out = out.replace(/<\/head>/i, () => tags + '\n</head>');
  return {html: '<!DOCTYPE html>' + out.replace(/^<!DOCTYPE html>/i, ''), coverage: total ? done / total : 0, chars: total, done, missing: [...missing], core};
}

module.exports = {walk, writeJson, ROOT, CONFIG, norm, key, translatable, segments, pageSegments, validate, loadSegments, usableSegments, saveSegments, addTranslations, localize, hreflangLinks, localUrl, enUrl, lang};
