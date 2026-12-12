'use strict';
// The small picker registry is embedded so an English visit requires no extra resource request.
const fs=require('node:fs'),path=require('node:path');
const {registry}=require('./catalog.cjs');
const target=path.resolve(__dirname,'../../assets/js/site-translate.js');
const previous=fs.readFileSync(target,'utf8');
const generated='/* registry:start */\n  const LANGS = '+JSON.stringify(registry())+';\n  /* registry:end */';
const next=previous.replace(/\/\* registry:start \*\/[\s\S]*?\/\* registry:end \*\//,generated);
if (process.argv.includes('--check')) {
  if (!previous.includes(generated)) throw Error('Run node scripts/i18n/sync-registry.cjs after changing i18n/config.json');
} else fs.writeFileSync(target,next);
