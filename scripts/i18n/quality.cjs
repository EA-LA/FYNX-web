'use strict';
const parse5 = require('parse5');
const glossary = require('../../i18n/glossary.json');
const {exponentAfter,scale}=require('./quantities.cjs');
const canonicalDigits = s => s.replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) % 16)).replace(/−/g, '-')
  .replace(/٫/g,'.').replace(/٬/g,',').replace(/[\u061c\u200e\u200f]/gu,'')
  .replace(/(?<=\d)[\u00a0\u202f](?=\d{3}(?!\d))/gu,'');
const financialToken = /([+\-]?)\s*([$€£¥]?)\s*(\d+(?:[.,]\d+)*)(?:\s*(%|٪|[$€£¥]))?/gu;
function quantities(text, locale) {
  const parts = new Intl.NumberFormat(locale || 'en').formatToParts(12345.6);
  const decimal = parts.find(p=>p.type==='decimal')?.value;
  const parse = (n, commaDecimal) => {
    const western = commaDecimal ? n.replace(/[.,]/g, v => v===','?'.':',') : n;
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(western)) return null;
    return western.replace(/,/g,'').replace(/^0+(?=\d)/,'').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/,'');
  };
  const source=canonicalDigits(text);
  return [...source.matchAll(financialToken)].map(match=>{
    const [,sign,unit,n,end]=match;
    const magnitude=exponentAfter(source.slice(match.index+match[0].length),locale);
    return {value:scale(parse(n,false),magnitude),local:scale(parse(n,decimal===','),magnitude),
      unit:sign+unit+(end==='٪'?'%':end||'')};
  });
}
function sameQuantities(en, t, locale) {
  // Korean numeric dates express the month as a number where English uses a name.
  if (locale==='ko' && /\d{4}년\s*\d{1,2}월\s*\d{1,2}일/u.test(t)) {
    const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
    const sourceDates=[], translatedDates=[];
    en=en.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{1,2}), (\d{4})\b/gi,(_,m,d,y)=>{
      sourceDates.push([y,months.indexOf(m.toLowerCase())+1,Number(d)].join('-'));return ' ';
    });
    t=t.replace(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/gu,(_,y,m,d)=>{
      translatedDates.push([y,Number(m),Number(d)].join('-'));return ' ';
    });
    if (sourceDates.sort().join('|')!==translatedDates.sort().join('|')) return false;
  }
  const expected = quantities(en,'en'), actual = quantities(t,locale);
  if (expected.length !== actual.length) return false;
  return expected.every(a => {
    const i = actual.findIndex(b => a.value !== null && a.unit === b.unit && (a.value === b.value || a.value === b.local));
    if (i === -1) return false;
    actual.splice(i,1); return true;
  });
}
const placeholders = /\$?\{\{?[\w.-]+\}?\}|%\d*\$?[sdif]/g;
function meaningChecks(en,t,locale) {
  const errors = [];
  const script={ko:'Hangul',ar:'Arabic',fa:'Arabic',ur:'Arabic',he:'Hebrew',ru:'Cyrillic',uk:'Cyrillic',bg:'Cyrillic',hi:'Devanagari',mr:'Devanagari',bn:'Bengali',el:'Greek',gu:'Gujarati',pa:'Gurmukhi',ta:'Tamil',te:'Telugu',th:'Thai',am:'Ethiopic','zh-CN':'Han','zh-TW':'Han'};
  const target=script[locale];
  const retainedLegalNotice = /^© \d{4} FYNX\. All rights reserved\.$/.test(en) && t===en;
  if (!retainedLegalNotice && en.split(/\s+/).length>=6 && (t===en || (target && !new RegExp('\\p{Script='+target+'}','u').test(t)) ||
      (locale==='ja' && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)))) errors.push('target language mismatch');
  if (!sameQuantities(en,t,locale)) errors.push('numbers changed (value, sign, currency or percent)');
  if ((en.match(placeholders)||[]).sort().join('|') !== (t.match(placeholders)||[]).sort().join('|')) errors.push('placeholder mismatch');
  for (const term of glossary) {
    if (!new RegExp(term.source,'i').test(en)) continue;
    const pattern = term.targets?.[locale];
    if (pattern && !new RegExp(pattern, 'iu').test(t)) errors.push('financial terminology: '+term.concept);
  }
  return errors;
}
function ancestor(node, predicate) {
  for (let n=node; n; n=n.parentNode) if (predicate(n)) return true;
  return false;
}
const value = (n,a)=>n.attrs?.find(x=>x.name===a)?.value;
function classify(s) {
  const n = s.parent || s.node;
  if (s.kind==='title' || s.kind==='meta') return 'metadata';
  if (s.attr === 'alt' || ancestor(n,p=>p.tagName==='figcaption')) return 'media';
  if (ancestor(n,p=>value(p,'id')==='related')) return 'related';
  if (ancestor(n,p=>p.tagName==='h1')) return 'heading';
  if (ancestor(n,p=>['nav','header','footer','button'].includes(p.tagName))) return 'interface';
  return 'main';
}
function inventory(html, C) {
  const doc=parse5.parse(html), groups={}, entries=new Map();
  let hasDescription=false, hasTitle=false, bodyProse=false;
  C.walk(doc,s=>{
    const group=classify(s), k=C.key(s.text);
    (groups[group] ||= new Set()).add(k); entries.set(k,C.norm(s.text));
    if (s.kind==='title') hasTitle=true;
    if (s.id==='description') hasDescription=true;
    if (group==='main' && s.kind==='text' && ancestor(s.parent,n=>n.tagName==='article') && C.norm(s.text).length>=40) bodyProse=true;
  });
  return {groups,entries,hasTitle,hasDescription,bodyProse};
}
function assess(page, dict, kind) {
  const coverage = Object.fromEntries(Object.entries(page.groups).map(([group, keys])=>[group,[...keys].filter(k=>dict[k]?.en===page.entries.get(k) && dict[k].t).length/keys.size]));
  return {coverage, complete:page.hasTitle && page.hasDescription && coverage.heading===1 && coverage.metadata===1 && coverage.main===1 &&
    (coverage.interface??1)===1 && (kind!=='story'||page.bodyProse)};
}
module.exports = {meaningChecks,inventory,assess};
