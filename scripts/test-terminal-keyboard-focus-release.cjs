'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const release = require('./build-release-assets.cjs');

test('Terminal chip keyboard focus ships behind its own scoped cache identity', () => {
  const asset = 'assets/js/terminal/app.js';
  const pin = '20261210-terminal-keyboard-focus-1';
  assert.deepEqual(require('./release-asset-overrides/terminal-keyboard-focus.json'), {[asset]:pin});
  assert.equal(release.SCOPED_ASSET_VERSIONS[asset], pin);
  assert.equal(release.ASSET_VERSIONS[asset], pin);
  assert(release.ASSETS.includes(asset));
  const source = '<script src="/' + asset + '?v=stale"></script>';
  assert.equal(release.rewriteReferences(source, 'terminal.html', new Set(release.ASSETS)), '<script src="/' + asset + '?v=' + pin + '"></script>');
  const html = fs.readFileSync(path.resolve(__dirname, '../terminal.html'), 'utf8');
  assert(html.includes('/' + asset + '?v=' + pin), 'The published Terminal must request the focus-fix release');
});
