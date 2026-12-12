'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {ASSET_VERSIONS,rewriteReferences}=require('./build-release-assets.cjs');

test('public reader keeps revision styling and refreshes its account importer',()=>{
  const pins=require('./release-asset-overrides/reader-revision.json');
  assert.deepEqual(pins,{
    'assets/js/news-reader.js':'20261211-reader-account-import-1',
    'assets/css/news-reader.css':'20261210-reader-revision-1'
  });
  const source=fs.readFileSync(path.join(__dirname,'../news/article.html'),'utf8');
  for(const [asset,pin] of Object.entries(pins)){
    assert.equal(ASSET_VERSIONS[asset],pin);
    assert(source.includes('/'+asset+'?v='+pin),asset+' checked-in URL');
  }
  assert.equal(rewriteReferences(source,'news/article.html',new Set(Object.keys(pins))),source,'Subsequent release builds preserve the reader cache identity');
});
