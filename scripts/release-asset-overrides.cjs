'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Keep independent releases in separate files so merging one feature does not
// conflict with another feature's cache pins. Conflicting identities fail closed.
function loadOverrides(directory = path.join(__dirname, 'release-asset-overrides')) {
  const versions = {};
  if (!fs.existsSync(directory)) return Object.freeze(versions);
  for (const file of fs.readdirSync(directory).filter(file => file.endsWith('.json')).sort()) {
    const entries = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
    if (!entries || Array.isArray(entries) || typeof entries !== 'object') throw new Error(`Invalid release override map: ${file}`);
    for (const [asset, version] of Object.entries(entries)) {
      if (!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:js|css)$/.test(asset) || asset.split('/').includes('..')) throw new Error(`Invalid release asset: ${asset}`);
      if (typeof version !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(version)) throw new Error(`Invalid release version for ${asset}`);
      if (versions[asset] && versions[asset] !== version) throw new Error(`Conflicting release versions for ${asset}: ${file}`);
      versions[asset] = version;
    }
  }
  return Object.freeze(versions);
}

module.exports = {loadOverrides};
