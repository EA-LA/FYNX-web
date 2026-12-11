#!/usr/bin/env node
'use strict';
/* Import editorial translations into the segment cache.
 * i18n/seed/<batch>.en.json is an array of English strings; i18n/seed/<batch>.<lang>.json is the same array translated.
 * Each pair goes through the same validation as machine output (numbers, tickers, links, brand); rejected pairs are
 * printed and not stored. Usage: node scripts/i18n/import-seed.cjs [batch] */
const fs = require('node:fs');
const path = require('node:path');
const C = require('./core.cjs');
const dir = path.join(C.ROOT, 'i18n', 'seed');
const only = process.argv[2];
let bad = 0, stored = 0;
for (const f of fs.readdirSync(dir).filter(f => /\.en\.json$/.test(f))) {
  const batch = f.replace(/\.en\.json$/, ''); if (only && batch !== only) continue;
  const en = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const l of C.CONFIG.languages) {
    const file = path.join(dir, `${batch}.${l.code}.json`); if (!fs.existsSync(file)) continue;
    const t = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (t.length !== en.length) { console.error(`${batch}.${l.code}: ${t.length} entries for ${en.length} English strings`); bad++; continue; }
    const rejected = C.addTranslations(l.code, Object.fromEntries(en.map((e, i) => [e, t[i]])), 'editorial');
    stored += en.length - rejected.length;
    for (const r of rejected) { bad++; console.error(`${batch}.${l.code}: "${r.en.slice(0, 60)}" → ${r.problems.join('; ')}`); }
  }
}
console.log(`Imported ${stored} editorial translations${bad ? `, ${bad} problem(s)` : ''}.`);
process.exitCode = bad ? 1 : 0;
