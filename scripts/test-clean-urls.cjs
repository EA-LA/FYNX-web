'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { canonicalPath, routeManifest, cleanReference, cleanText } = require('./url-routing.cjs');
const { build } = require('./build-clean-urls.cjs');
const root = path.resolve(__dirname, '..');
const routes = routeManifest(root);
const origin = 'https://www.fynxfinanceworld.com';

test('every published legacy URL has one clean, idempotent redirect preserving its query and hash', async () => {
  const {redirectLocation,permanentRedirect,MOVED_ROUTES}=await import('../cloudflare/redirects.mjs');
  assert(Object.keys(routes).length > 800);
  const targets=new Set();
  for(const [source,clean] of Object.entries(routes)) {
    assert(!clean.endsWith('.html'));
    assert.equal(canonicalPath(clean),clean);
    const oldURL=origin+source+'?returnTo=%2Fterminal.html%3Fsymbol%3DBTCUSD&mode=verifyEmail&oobCode=A%2BB#desk';
    const expected=origin+(MOVED_ROUTES[clean] || clean)+'?returnTo=%2Fterminal.html%3Fsymbol%3DBTCUSD&mode=verifyEmail&oobCode=A%2BB#desk';
    assert.equal(redirectLocation(oldURL,routes),expected);
    assert.equal(redirectLocation(expected,routes),null,'canonical routes never redirect back');
    assert(!targets.has(clean),'no source pages collide: '+clean);targets.add(clean);
  }
  assert.equal(redirectLocation(origin+'/markets',routes),origin+'/markets/');
  assert.equal(redirectLocation(origin+'/terminal/',routes),origin+'/terminal');
  for(const unchanged of ['/__/auth/handler?state=abc','/api/market-feed','/missing.html','/assets/js/session-manager.js'])assert.equal(redirectLocation(origin+unchanged,routes),null);
  const response=permanentRedirect(new Request(origin+'/auth/action.html?oobCode=abc',{method:'GET'}),routes);
  assert.equal(response.status,308);assert.equal(response.headers.get('location'),origin+'/auth/action?oobCode=abc');
  assert.equal(permanentRedirect(new Request(origin+'/terminal.html',{method:'POST'}),routes),null);
});

test('URL migration preserves external links and auth query bytes, and resolves relative directory indexes',()=>{
  assert.equal(cleanReference('auth/login.html?reason=inactive','assets/js/session-manager.js',routes),'/auth/login?reason=inactive');
  assert.equal(cleanReference('index.html','assets/js/terminal-pages.js',routes),'/');
  assert.equal(cleanReference('/profile/accounts?tab=activity#latest','profile.html',routes),'/profile/accounts/?tab=activity#latest');
  assert.equal(cleanReference('/learn/?topic=forex','home.html',routes),'/learn?topic=forex');
  assert.equal(cleanReference('./','learn/topic.html',routes),'/learn');
  assert.equal(cleanReference('../','learn/topic.html',routes),'../');
  assert.equal(cleanReference('profile/accounts','home.html',routes),'/profile/accounts/');
  assert.equal(cleanReference('../index.html','auth/login.html',routes),'../');
  assert.equal(cleanReference('/news.html?edition=us#headlines','home.html',routes),'/news?edition=us#headlines');
  assert.equal(cleanReference('https://publisher.example/news.html?x=1','news.html',routes),'https://publisher.example/news.html?x=1');
  assert.equal(cleanReference('/auth/login.html?returnTo=/profile.html#security','home.html',routes),'/auth/login?returnTo=/profile.html#security');
  assert.equal(cleanText("const base='/profile/accounts';",'assets/js/accounts/app.js',routes),"const base='/profile/accounts';");
  assert.equal(cleanText('<a href="/profile/accounts">Accounts</a>','profile.html',routes),'<a href="/profile/accounts/">Accounts</a>');
  const fixture='<a href="/auth/login.html?returnTo=/profile.html">Sign in</a><a href="https://publisher.example/news.html">Source</a><a href="../index.html">Home</a>';
  const migrated=cleanText(fixture,'auth/signup.html',routes);
  assert.match(migrated,/href="\/auth\/login\?returnTo=\/profile\.html"/);
  assert.match(migrated,/https:\/\/publisher.example\/news.html/);
  assert.match(migrated,/href="\.\.\/"/);
  assert.equal(cleanText(migrated,'auth/signup.html',routes),migrated);
});

test('build is idempotent and leaves universal-link and private configuration files alone',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'fynx-clean-url-'));
  try {
    fs.mkdirSync(path.join(temp,'auth'),{recursive:true});fs.mkdirSync(path.join(temp,'.well-known'));
    fs.writeFileSync(path.join(temp,'index.html'),'<a href="/auth/login.html?returnTo=/index.html">Login</a>');
    fs.writeFileSync(path.join(temp,'auth/login.html'),'<a href="../index.html">Home</a>');
    fs.writeFileSync(path.join(temp,'package.json'),'"/auth/login.html"');
    fs.writeFileSync(path.join(temp,'.well-known/apple-app-site-association'),'"/auth/login.html"');
    build(temp);
    const first=fs.readFileSync(path.join(temp,'index.html'),'utf8');
    build(temp);assert.equal(fs.readFileSync(path.join(temp,'index.html'),'utf8'),first);
    assert.equal(fs.readFileSync(path.join(temp,'package.json'),'utf8'),'"/auth/login.html"');
    assert.equal(fs.readFileSync(path.join(temp,'.well-known/apple-app-site-association'),'utf8'),'"/auth/login.html"');
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
});

test('private page gating recognizes clean and legacy URLs before and after publishing',()=>{
  const source=fs.readFileSync(path.join(root,'assets/js/auth-gate.js'),'utf8');
  for(const code of [source,cleanText(source,'assets/js/auth-gate.js',routes)])for(const pathname of ['/profile','/profile.html','/security','/account-settings','/notifications','/preferences']) {
    const classes=new Set();const context={location:{pathname,search:'?tab=security',hash:'#sessions'},setTimeout:()=>1,clearTimeout(){},document:{documentElement:{classList:{add:x=>classes.add(x)}},head:{appendChild(){}},createElement:()=>({})}};context.window=context;
    vm.runInNewContext(code,context);assert(classes.has('fynx-auth-pending'),pathname);
    const login=new URL(context.FynxAuthGate.loginUrl(),origin);assert.equal(login.searchParams.get('returnTo'),pathname+'?tab=security#sessions');
  }
});

test('per-account saved drafts survive file and index alias migrations without exposing another account',()=>{
  const source=cleanText(fs.readFileSync(path.join(root,'assets/js/session-manager.js'),'utf8'),'assets/js/session-manager.js',routes)
    .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g,'').replace(/export /g,'').replace(/let currentAuth/g,'var currentAuth').replace(/let pageStateOwner/g,'var pageStateOwner');
  for(const [legacy,clean] of [['/journal.html','/journal'],['/markets/index.html','/markets/'],['/index.html','/'],['/profile/accounts/index.html','/profile/accounts/']]) {
    const dom=new JSDOM('<textarea id="note"></textarea>',{url:origin+legacy,runScripts:'outside-only'});const w=dom.window;
    w.eval(source);w.eval('currentAuth={currentUser:{uid:"A"}};pageStateOwner="A";');w.document.getElementById('note').value='Existing saved workspace';w.FynxSession.savePageState();
    dom.reconfigure({url:origin+clean});w.document.getElementById('note').value='';w.FynxSession.restorePageState();assert.equal(w.document.getElementById('note').value,'Existing saved workspace',legacy);
    w.eval('currentAuth.currentUser={uid:"B"};pageStateOwner="B";');assert.equal(w.FynxSession.getPageState(),null);dom.window.close();
  }
});

test('universal links retain the legacy paths and add matching clean paths',()=>{
  const doc=JSON.parse(fs.readFileSync(path.join(root,'.well-known/apple-app-site-association'),'utf8'));
  const components=doc.applinks.details[0].components;
  for(const route of ['/intelligence/story','/news/article','/tools/economic-calendar']){
    const old=components.find(x=>x['/']===route+'.html');const clean=components.find(x=>x['/']===route);assert(old);assert(clean);assert.deepEqual(old['?'],clean['?']);
  }
});

test('existing forwarding pages go directly to final clean destinations with original suffixes', async()=>{
 const {redirectLocation,MOVED_ROUTES}=await import('../cloudflare/redirects.mjs');
 for(const [old,destination] of Object.entries(MOVED_ROUTES))for(const suffix of ['', '.html', '/']) {
   assert.equal(redirectLocation(origin+old+suffix+'?amount=500&term=12#result',routes),origin+destination+'?amount=500&term=12#result');
 }
});

test('new publisher articles receive a permanent redirect only after the clean origin page is verified',async()=>{
 const {routeRequest}=await import('../cloudflare/redirects.mjs');
 const request=new Request(origin+'/intelligence/newly-published-story/index.html?edition=us#sources',{headers:{Authorization:'Bearer test-only',Cookie:'test-only=1'}});
 const calls=[];
 const published=await routeRequest(request,{},async req=>{calls.push(req);return new Response(null,{status:200});});
 assert.equal(published.status,308);assert.equal(published.headers.get('location'),origin+'/intelligence/newly-published-story/?edition=us#sources');
 assert.equal(calls.length,1);assert.equal(calls[0].method,'HEAD');assert.equal(calls[0].url,origin+'/intelligence/newly-published-story/');assert.equal(calls[0].credentials,'omit');assert.equal(calls[0].headers.has('Authorization'),false);assert.equal(calls[0].headers.has('Cookie'),false);
 for(const status of [404,500]){
   const seen=[];const missing=await routeRequest(request,{},async req=>{seen.push(req);return new Response(null,{status});});
   assert.equal(missing.status,status);assert.deepEqual(seen.map(req=>req.method),['HEAD','GET']);assert.equal(seen[1],request);
 }
 const unknown=new Request(origin+'/not-published.html');let count=0;
 assert.equal((await routeRequest(unknown,{},async req=>{count++;assert.equal(req,unknown);return new Response(null,{status:404});})).status,404);assert.equal(count,1);
});

test('authentication and app-handoff redirects remain permanent without caching token-bearing locations',async()=>{
 const {permanentRedirect}=await import('../cloudflare/redirects.mjs');
 for(const route of ['/auth/action.html?oobCode=test-code','/auth/login.html?returnTo=%2Fterminal','/auth/login/?returnTo=%2Fjournal','/app-return.html?ticket=test-ticket','/open-app.html?returnTo=private']){
   const response=permanentRedirect(new Request(origin+route),routes);
   assert.equal(response.status,308);assert.equal(response.headers.get('cache-control'),'private, no-store');
   assert.equal(new URL(response.headers.get('location')).search,new URL(origin+route).search);
 }
 assert.equal(permanentRedirect(new Request(origin+'/terminal.html'),routes).headers.get('cache-control'),'public, max-age=86400');
});
