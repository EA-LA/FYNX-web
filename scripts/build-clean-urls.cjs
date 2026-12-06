'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { publicFiles, routeManifest, cleanText } = require('./url-routing.cjs');
function build(root = path.resolve(__dirname, '..')) {
  const routes = routeManifest(root);
  let changed = 0;
  for (const file of publicFiles(root)) {
    if (!/\.(?:html|js|json|xml|webmanifest)$/.test(file) || file.startsWith('assets/vendor/') || file.startsWith('.well-known/') || file === 'assets/config/url-routes.json' || (!file.includes('/') && file.endsWith('.json'))) continue;
    const filename = path.join(root, file);
    const original = fs.readFileSync(filename, 'utf8');
    const clean = cleanText(original, file, routes);
    if (clean !== original) { fs.writeFileSync(filename, clean); changed++; }
  }
  fs.mkdirSync(path.join(root, 'assets/config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets/config/url-routes.json'), JSON.stringify(routes, null, 2) + '\n');
  console.log(`Clean URL references: ${Object.keys(routes).length} routes, ${changed} updated browser files.`);
  return routes;
}
if (require.main === module) build();
module.exports = { build };
