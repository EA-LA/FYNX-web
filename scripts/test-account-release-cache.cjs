'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {ASSET_VERSIONS, SCOPED_ASSET_VERSIONS, VERSION, rewriteReferences, ASSETS} = require('./build-release-assets.cjs');
const {publicSiteFiles} = require('./public-site-files.cjs');
const root = path.resolve(__dirname, '..');

test('quota-safe account sync refreshes its actual importers and document entry points', () => {
  const pins = {...require('./release-asset-overrides/account-workspace-trader.json'), ...require('./release-asset-overrides/account-home-trader.json')};
  assert.equal(pins['assets/js/account-sync.js'], '20261210-sync-quota-1');
  // The portfolio importer's pin moved to its own release file (#1103); it must still carry a refreshed identity.
  Object.assign(pins, {'assets/js/terminal/portfolio.js': require('./release-asset-overrides/portfolio-tick-coverage.json')['assets/js/terminal/portfolio.js']});
  for (const asset of ['fynx-nav.js', 'assets/js/account-system.js', 'assets/js/shared-story.js', 'assets/js/research/app.js', 'assets/js/terminal/portfolio.js']) {
    assert.ok(pins[asset], `Cached importer must refresh: ${asset}`);
    assert.notEqual(pins[asset], VERSION);
  }
  const managed = new Set(ASSETS);
  for (const file of publicSiteFiles(root, {extensions:['.html', '.js'], exclude:['assets/vendor']})) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(rewriteReferences(source, file, managed), source, `Unpublished cache identity in ${file}`);
  }
  for (const [asset, version] of Object.entries(pins)) assert.equal(ASSET_VERSIONS[asset], version, asset);
});

test('returning visitors refresh every account importer, including transitive and dynamic imports', () => {
  const affected = new Set([
    ...Object.keys(require('./release-asset-overrides/account-workspace-trader.json')),
    ...Object.keys(require('./release-asset-overrides/account-home-trader.json'))
  ]);
  const sources = publicSiteFiles(root, {extensions:['.js'], exclude:['assets/vendor']})
    .map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]);
  let added;
  do {
    added = false;
    for (const [file, source] of sources) {
      if (affected.has(file)) continue;
      for (const match of source.matchAll(/(["'])([^"'\\\s<>]+)\1/g)) {
        if (/\brequire\s*\(\s*$/.test(source.slice(Math.max(0, match.index - 40), match.index))) continue;
        const value = match[2];
        if (!/\.js$/.test(value.split(/[?#]/, 1)[0]) || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)) continue;
        const dependency = new URL(value, 'https://cache-check.invalid/' + file).pathname.slice(1);
        if (!affected.has(dependency)) continue;
        assert.ok(SCOPED_ASSET_VERSIONS[file], `Account importer needs an explicit cache identity: ${file} -> ${dependency}`);
        affected.add(file);
        added = true;
        break;
      }
    }
  } while (added);

  // These identities may already be cached from prior releases. A correct
  // import URL inside a file cannot help a browser that still has its old bytes.
  // The reader's revision release originally imported the pre-quota sync module;
  // the later i18n saved-settings release already contains the quota-safe import.
  const cachedImporters = {
    'assets/js/account-system.js': VERSION,
    'assets/js/account-ui.js': VERSION,
    'assets/js/auto-news-ingest.js': VERSION,
    'assets/js/edge/app.js': VERSION,
    'assets/js/newsroom-media.js': VERSION,
    'assets/js/research/app.js': VERSION,
    'assets/js/research/assistant.js': VERSION,
    'assets/js/research/financials.js': VERSION,
    'assets/js/research/markets.js': VERSION,
    'assets/js/research/personal.js': VERSION,
    'assets/js/shared-story.js': VERSION,
    'assets/js/site-theme-init.js': VERSION,
    'assets/js/terminal/notify-bridge.js': VERSION,
    'fynx-nav.js': VERSION,
    'assets/js/terminal-header.js': '20261210-brand-mark-1',
    'assets/js/news-reader.js': '20261210-reader-revision-1'
  };
  for (const [file, cachedVersion] of Object.entries(cachedImporters)) {
    assert(affected.has(file), `Warm-cache regression no longer reaches ${file}`);
    assert.notEqual(ASSET_VERSIONS[file], cachedVersion, `Changed importer reuses its cached URL: ${file}`);
  }
  for (const file of ['assets/js/news-reader.js', 'assets/js/saved-settings.js', 'assets/js/terminal-header.js']) {
    assert(affected.has(file), `Importer traversal missed ${file}`);
  }
});
