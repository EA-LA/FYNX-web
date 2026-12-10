'use strict';
// [site-qa] run 146: the 2026-12-06 clean URLs changed links such as /profile.html to /profile, which silently
// stopped CSS rules that matched only a[href="/profile.html"] (News pages scrolled sideways on iPhone SE again).
// Every stylesheet link selector that names a .html page must also name the clean form of the same link.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function cssFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

test('stylesheet .html link selectors also match the clean URL', () => {
  const files = [...cssFiles(path.join(root, 'assets')), path.join(root, 'styles.css')].filter(f => fs.existsSync(f));
  assert(files.length > 10);
  const missing = [];
  for (const file of files) {
    const css = fs.readFileSync(file, 'utf8');
    for (const match of css.matchAll(/\[href([\^*$]?)="([^"]*?)\.html"\]/g)) {
      const [, op, base] = match;
      const clean = base === 'index' ? '/' : base.endsWith('/index') ? base.slice(0, -5) : base;
      if (!clean) continue;
      if (!css.includes(`[href${op}="${clean}"]`)) missing.push(`${path.relative(root, file)}: ${match[0]} has no [href${op}="${clean}"]`);
    }
  }
  assert.deepEqual(missing, []);
});
