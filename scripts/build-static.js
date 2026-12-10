const fs = require('fs');
const path = require('path');

const root = process.cwd();
const required = ['index.html', 'styles.css', 'script.js', 'assets/theme.css', 'assets/theme.js'];
const missing = required.filter((file) => !fs.existsSync(path.join(root, file)));
if (missing.length) {
  console.error(`Missing required static assets: ${missing.join(', ')}`);
  process.exit(1);
}

const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
if (!css.includes('FYNX Premium Fintech UI Polish')) {
  console.error('Premium UI stylesheet block was not found.');
  process.exit(1);
}

console.log('Static build check passed: FYNX public assets are ready for deployment.');

require('./build-quant.cjs').build();
require('./build-edge.cjs').build();
require('./build-accounts.cjs').build();

// Every route must load the shared design and use an explicit layout family.
const inventory = JSON.parse(fs.readFileSync(path.join(root, 'scripts/design-inventory.json'), 'utf8'));
for (const { page, layout } of inventory) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  for (const asset of ['funded-system.css', 'site-design.css', 'journal-theme.js', 'site-theme-init.js']) {
    if (html.split(asset).length !== 2) throw new Error(`${page}: expected one ${asset} reference`);
  }
  if (!html.includes(`data-fynx-layout="${layout}"`)) throw new Error(`${page}: missing design layout`);
}
console.log(`Shared design verified on all ${inventory.length} HTML pages.`);

// Keep browser and server research calculations identical.
fs.copyFileSync(path.join(root, 'backend/research-core.cjs'), path.join(root, 'assets/js/research/core.js'));
require('./build-search-metadata.cjs');
require('./build-learning.cjs');
require('./build-research-pages.cjs');
require('./build-news-intelligence.cjs');
require('./build-newsroom.cjs');
require('./build-your-news.cjs');
require('./build-company-products.cjs').buildPage(root);
require('./build-discovery.cjs');
require('./build-search-identity.cjs');

require('./build-advertising.cjs');
require('./build-adsense-verification.cjs').build();
require('./build-terminal-design.cjs');
require('./build-company-products.cjs').inject(root);
require('./build-account-sync.cjs').build(root);
// Cache identities must be finalized after every HTML generator.
require('./normalize-arrows.cjs').run(root);
// Apply URL and document identity after every generator, then refresh browser
// asset identities so cached navigation cannot reintroduce legacy URLs.
// Generators above retain large DOM trees. Run final presentation in a fresh
// process so the complete SEO pass has a bounded heap even on CI workers.
require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'build-site-presentation.cjs')],{cwd:root,stdio:'inherit'});
