'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {build,VERSION,SHARED_NEWS_VERSION,SCOPED_ASSET_VERSIONS,ASSET_VERSIONS,rewriteReferences,ASSETS}=require('./build-release-assets.cjs');
const {publicSiteFiles,isPublicSitePath,PUBLIC_DIRECTORIES}=require('./public-site-files.cjs');

test('public traversal includes published routes and excludes test, private, hidden and unrecognized source directories',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fynx-public-traversal-'));
  const canary='<script src="/fynx-nav.js?v=fixture-original"></script>';
  const publicFiles=['index.html','api/index.html','edge-radar/eurusd/index.html','profile/accounts/index.html','profile/accounts/connect/file/index.html','auth/login.html','learn/lessons/forex/example.html','intelligence/example-article/index.html','assets/js/example.js'];
  const privateFiles=['tests/accounts/fixtures/mt4-statement.html','tests/accounts/example.js','backend/private.html','lib/source.js','content/template.html','config/private.html','docs/guide.html','scripts/example.html','functions/source.js','new-private-service/example.html','.accounts-data/records.html','.edge-data/private.html','.quant-data/private.html','.git/private.html','node_modules/example/index.html','dist/index.html','output/preview.html','tools/fixtures/statement.html','assets/__tests__/example.js','assets/.private/example.js','assets/vendor/example.js'];
  try {
    for(const file of [...publicFiles,...privateFiles]){fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),canary);}
    fs.symlinkSync(path.join(root,'tests/accounts/fixtures/mt4-statement.html'),path.join(root,'tools/linked.html'));
    fs.symlinkSync(path.join(root,'tests/accounts'),path.join(root,'tools/linked-directory'));
    const expectedHTML=publicFiles.filter(file=>file.endsWith('.html')).sort();
    assert.deepEqual(publicSiteFiles(root).sort(),expectedHTML);
    assert(isPublicSitePath('profile/accounts/connect/ea/index.html'));
    for(const file of ['../private.html','/tests/private.html','tools/../../private.html','tools\\private.html','tests/accounts/fixtures/mt4-statement.html','assets/.private/example.js'])assert.equal(isPublicSitePath(file),false,file);
    const packagedDirectories=fs.readFileSync(path.join(__dirname,'package-static.cjs'),'utf8').match(/const directories = (\[[^;]+\]);/)[1];
    // Association documents are packaged intentionally but contain no page/module
    // asset references; hidden-directory traversal remains disabled.
    assert.deepEqual(vm.runInNewContext(packagedDirectories).filter(directory=>directory!=='.well-known').join(','),PUBLIC_DIRECTORIES.join(','),'Page traversal must match public packaging roots apart from association documents');
    const result=build(root);
    assert.deepEqual(result.changed.sort(),publicFiles.slice().sort());
    for(const file of privateFiles)assert.equal(fs.readFileSync(path.join(root,file),'utf8'),canary,'Build mutated non-public source: '+file);
    assert.equal(fs.readFileSync(path.join(root,'tools/linked.html'),'utf8'),canary,'Build followed a private symlink');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('cache versioning reaches module importers without touching runtime expressions, selectors or external paths',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fynx-release-assets-'));
  const write=(file,source)=>fs.writeFileSync(path.join(root,file),source);
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  try {
    for(const dir of ['assets/js','auth','tools','scripts','output','vendor'])fs.mkdirSync(path.join(root,dir),{recursive:true});
    write('index.html','<script src="assets/js/entry.js?v=old"></script><script src="fynx-nav.js?mode=reader&amp;v=old#anchor"></script><script src="https://cdn.example/fynx-nav.js?v=old"></script><script src="vendor/fynx-nav.js?v=old"></script>');
    write('assets/js/entry.js',"import './session-bootstrap.js?v=old';");
    write('assets/js/session-bootstrap.js','import {bootstrapSession} from "./session-manager.js?v=old";');
    const runtime="const selector='#dateChip';const other='#file.js';const color='#24332b';const fragment='#';const query='?';const lookalike='?file.js';const kind='a';const conditional=kind==='a'?'b':'c'; const nodeOnly=typeof module==='object'?require('./session-manager.js'):null;";
    write('assets/js/terminal-home.js',runtime);
    write('auth/login.html','<script src="./auth-form.js?v=old"></script>');
    write('tools/nested.html','<script src="../fynx-nav.js"></script>');
    write('scripts/example.html','<script src="/fynx-nav.js?v=old"></script>');
    write('output/preview.html','<script src="/fynx-nav.js?v=old"></script>');
    const first=build(root);
    assert(first.assets.includes('assets/js/session-bootstrap.js'));assert(first.assets.includes('assets/js/entry.js'));
    assert(read('assets/js/entry.js').includes('./session-bootstrap.js?v='+ASSET_VERSIONS['assets/js/session-bootstrap.js']));assert(read('assets/js/session-bootstrap.js').includes('./session-manager.js?v='+ASSET_VERSIONS['assets/js/session-manager.js']));
    assert(read('index.html').includes('assets/js/entry.js?v='+VERSION));assert(read('index.html').includes('mode=reader&amp;v='+ASSET_VERSIONS['fynx-nav.js']+'#anchor'));
    assert(read('index.html').includes('https://cdn.example/fynx-nav.js?v=old'));assert(read('index.html').includes('vendor/fynx-nav.js?v=old'));
    assert(read('auth/login.html').includes('./auth-form.js?v='+ASSET_VERSIONS['auth/auth-form.js']));assert(read('tools/nested.html').includes('../fynx-nav.js?v='+ASSET_VERSIONS['fynx-nav.js']));
    assert(read('scripts/example.html').includes('?v=old'));assert(read('output/preview.html').includes('?v=old'));
    assert.equal(read('assets/js/terminal-home.js'),runtime);assert.doesNotThrow(()=>new vm.Script(read('assets/js/terminal-home.js')));
    assert.equal(build(root).changed.length,0);
    write('index.html','<script src="assets/js/entry.js?v=regenerated"></script>');
    assert.deepEqual(build(root).changed,['index.html']);assert(read('index.html').includes('?v='+VERSION));
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('workspace validation release changes only its asset cache identity',()=>{
 const source=`<script src="/assets/js/shared-workspace.js?v=old"></script><script src="/assets/js/account-sync.js?v=${VERSION}"></script>`;
 const updated=rewriteReferences(source,'workspace.html',new Set(ASSETS));
 assert(updated.includes('shared-workspace.js?v='+ASSET_VERSIONS['assets/js/shared-workspace.js']));
 assert(updated.includes('account-sync.js?v='+ASSET_VERSIONS['assets/js/account-sync.js']));
 assert.equal(rewriteReferences(updated,'workspace.html',new Set(ASSETS)),updated);
});


test('reader uses the shared news script version and its independent stylesheet version',()=>{
 const targets=new Set(['assets/js/news-reader.js','assets/css/news-reader.css']);
 const source='<script src="/assets/js/news-reader.js?v=old"></script><link href="/assets/css/news-reader.css?v=old"><script src="/assets/js/news-reader-links.js?v=preserved"></script>';
 const rewritten=rewriteReferences(source,'news/article.html',targets);
 assert.equal(ASSET_VERSIONS['assets/js/news-reader.js'],SCOPED_ASSET_VERSIONS['assets/js/news-reader.js'] || SHARED_NEWS_VERSION);
 assert.equal(ASSET_VERSIONS['assets/css/news-reader.css'],SCOPED_ASSET_VERSIONS['assets/css/news-reader.css'] || '20261120-news-in-site-1');
 for(const asset of targets){assert(rewritten.includes(asset+'?v='+ASSET_VERSIONS[asset]));}
 assert(rewritten.includes('news-reader-links.js?v=preserved'));assert.equal(rewriteReferences(rewritten,'news/article.html',targets),rewritten);
 const page=fs.readFileSync(path.join(__dirname,'../news/article.html'),'utf8');
 assert.equal(rewriteReferences(page,'news/article.html',targets),page,'The checked-in reader page uses the release manifest versions');
});

const TERMINAL_QUEUE_PIN = '20261208-terminal-queue-1';
const TERMINAL_QUEUE_PLUGINS = [
 'quantlab-research','earnings','optlab','kronos','analyst','comply','prime','orderflow',
 'factorloop','heatmaps','quantlab-strategy','portfolio','satellite-map','alerts','builder'
];
const TERMINAL_MANIFEST_OVERRIDES = new Set(['alerts','builder','heatmaps','kronos','portfolio','quantlab-strategy']
 .map(name=>'assets/js/terminal/'+name+'.js'));

test('Terminal backlog refresh pins only selected build-managed assets and rewrites only the targeted boot URLs',()=>{
 const page=fs.readFileSync(path.join(__dirname,'../terminal.html'),'utf8');
 const managed=new Set(ASSETS);
 const overrides=Object.keys(ASSET_VERSIONS).filter(asset=>ASSET_VERSIONS[asset]===TERMINAL_QUEUE_PIN).sort();
 assert.deepEqual(overrides,[...TERMINAL_MANIFEST_OVERRIDES].filter(asset=>!SCOPED_ASSET_VERSIONS[asset]).sort());
 const scripts=html=>[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(match=>match[1]);
 const loaded=scripts(page);
 const expected=TERMINAL_QUEUE_PLUGINS.map(name=>'/assets/js/terminal/'+name+'.js?v='+(SCOPED_ASSET_VERSIONS['assets/js/terminal/'+name+'.js'] || TERMINAL_QUEUE_PIN)).sort();
 const pinnedBoot = [
  ['/assets/js/terminal/earnings.js?v=20261208-terminal-queue-1',
   '/assets/js/terminal/earnings.js?v=20261210-earnings-csv-1'],
  ['/assets/js/terminal/strength.js?v=20261208-strength-controls-1',
   '/assets/js/terminal/strength.js?v=20261210-strength-partial-1'],
  ['/assets/js/terminal/market-memory.js?v=20261210-memory-1',
   '/assets/js/terminal/market-memory.js?v=20261211-memory-focus-1']
 ];
 // Site Quality runs build:site before testing; Release Asset Regression tests
 // the checked-out shell. Verify both states without accepting arbitrary pins.
 const rawCount=pinnedBoot.filter(([oldUrl])=>loaded.includes(oldUrl)).length;
 const builtCount=pinnedBoot.filter(([,newUrl])=>loaded.includes(newUrl)).length;
 assert.ok((rawCount===pinnedBoot.length&&builtCount===0)||(rawCount===0&&builtCount===pinnedBoot.length),
  'Terminal must contain either all source boot pins or all published boot pins');
 let source=page,published=page;
 for(const [oldUrl,newUrl] of pinnedBoot){
  const asset=oldUrl.split('?')[0];
  assert.equal(loaded.filter(url=>url.split('?')[0]===asset).length,1,asset);
  source=source.replace(`src="${newUrl}"`,`src="${oldUrl}"`);
  published=published.replace(`src="${oldUrl}"`,`src="${newUrl}"`);
 }
 const sourceScripts=scripts(source);
 assert.deepEqual(scripts(published).filter(src=>expected.includes(src)).sort(),expected);
 for(const src of expected){
  const asset=src.split('?')[0];
  assert.equal(sourceScripts.filter(url=>url.split('?')[0]===asset).length,1,asset);
 }
 assert.equal(rewriteReferences(source,'terminal.html',managed),published,'Packaging only refreshes the selected Terminal boot URLs');
 assert.equal(rewriteReferences(published,'terminal.html',managed),published,'Packaging is idempotent');
});

test('clean URL cache migration refreshes dependency importers while keeping scoped Terminal overrides',()=>{
 const root=path.join(__dirname,'..');
 const routingAssets=new Set(require('./routing-assets.json'));
 const discoveryPin='20261208-discovery-index-1';
 assert.equal(ASSET_VERSIONS['assets/js/discovery.js'],discoveryPin);
 const productOverrides=new Set(['assets/js/company-products-data.js','assets/js/research/navigation.js','assets/js/research/routes.js']);
 for(const asset of routingAssets)assert.equal(ASSET_VERSIONS[asset],SCOPED_ASSET_VERSIONS[asset] || (productOverrides.has(asset)?'20261210-product-seo-1':asset==='assets/js/discovery.js'?discoveryPin:TERMINAL_MANIFEST_OVERRIDES.has(asset)?TERMINAL_QUEUE_PIN:VERSION),asset);
 for(const asset of ['assets/css/product-seo.css','assets/css/news-intelligence.css'])assert.equal(ASSET_VERSIONS[asset],'20261210-product-seo-1',asset);
 for(const file of publicSiteFiles(root,{extensions:['.js'],exclude:['assets/vendor']})){
  const source=fs.readFileSync(path.join(root,file),'utf8');
  for(const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)(["'])([^"']+)\1/g)){
   const reference=match[2];
   if(!reference.startsWith('.'))continue;
   const dependency=new URL(reference,'https://cache-check.invalid/'+file).pathname.slice(1);
   if(routingAssets.has(dependency))assert(routingAssets.has(file),'Importer must refresh with its migrated dependency: '+file+' → '+dependency);
  }
 }
});

// Multiple feature branches can add pins without editing the central manifest.
test('scoped release manifests combine independent assets and reject conflicting identities',()=>{
 const {loadOverrides}=require('./release-asset-overrides.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fynx-release-pins-'));
 try {
  fs.writeFileSync(path.join(dir,'reader.json'),JSON.stringify({'assets/js/news-reader.js':'reader-1'}));
  fs.writeFileSync(path.join(dir,'reminder.json'),JSON.stringify({'assets/js/cloud-reminders.js':'reminder-1'}));
  assert.deepEqual(loadOverrides(dir),{'assets/js/news-reader.js':'reader-1','assets/js/cloud-reminders.js':'reminder-1'});
  fs.writeFileSync(path.join(dir,'shared.json'),JSON.stringify({'assets/js/news-reader.js':'reader-1'}));
  assert.equal(loadOverrides(dir)['assets/js/news-reader.js'],'reader-1');
  fs.writeFileSync(path.join(dir,'shared.json'),JSON.stringify({'assets/js/news-reader.js':'different'}));
  assert.throws(()=>loadOverrides(dir),/Conflicting release versions/);
  fs.writeFileSync(path.join(dir,'shared.json'),JSON.stringify({'../private.js':'bad'}));
  assert.throws(()=>loadOverrides(dir),/Invalid release asset/);
  fs.writeFileSync(path.join(dir,'shared.json'),JSON.stringify({'assets/js/example.js':'bad&query=1'}));
  assert.throws(()=>loadOverrides(dir),/Invalid release version/);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
