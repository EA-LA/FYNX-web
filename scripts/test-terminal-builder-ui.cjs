'use strict';
/* Chromium check for the builder page: dark fields under the light theme,
 * a local CodeMirror, run/stop, device save, and account isolation.
 * Safari is not installed in this environment. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
let browserEngines;
try { browserEngines = require('/tmp/builder-tools/node_modules/playwright'); }
catch { browserEngines = require('playwright'); }
const chromium = process.env.FYNX_BROWSER === 'webkit' ? browserEngines.webkit : browserEngines.chromium;

const html = `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="/assets/funded-system.css">
<link rel="stylesheet" href="/assets/css/terminal-all.css">
<link rel="stylesheet" href="/assets/vendor/codemirror/codemirror.css">
<link rel="stylesheet" href="/assets/css/terminal-builder.css">
</head><body class="fx-terminal">
<form class="fx-cmd"><input id="fx-command" value="AAPL"></form>
<div id="fx-page-body"></div>
<script>window.__fxbUser = {uid:'alice'}; window.__fxbDeny = true; window.__fxbDocs = [];</script>
<script src="/assets/vendor/codemirror/codemirror.js"></script>
<script src="/assets/vendor/codemirror/javascript.js"></script>
<script src="/assets/vendor/codemirror/closebrackets.js"></script>
<script src="/assets/vendor/codemirror/matchbrackets.js"></script>
<script src="/assets/vendor/codemirror/searchcursor.js"></script>
<script src="/assets/js/terminal/builder-core.js"></script>
<script src="/assets/js/terminal/builder.js"></script>
<script>
window.__fxbOpen = function () {
  const plugins = window.FynxTerminalPlugins || [];
  const PG = {add(id, name, render) { this.render = render; }, setHead() {}, closeAll() {}, isOpen() { return true; }};
  const T = {
    PANELS: {}, RENDER: {}, PANEL_DESC: {}, EXTRA_GROUPS: [],
    S: {quotes: {SPY: {price: 510.5, changePercent: 0.35}}, deskKey: 'all', sym: null},
    store: {mem: {}, get(k) { return this.mem[k] == null ? null : this.mem[k]; }, set(k, v) { this.mem[k] = v; }},
    getSlots() { return [null, 'mkts', null]; },
    buildGrid() {}, renderAll() {},
    say(text) { document.body.dataset.said = text; },
    openPage() {},
    panel() { return document.createElement('div'); }
  };
  window.__T = T;
  plugins.forEach(fn => fn(T, PG));
  PG.render(document.getElementById('fx-page-body'));
};
</script></body></html>`;

const authMock = `export const app = {name:'test'};
export const auth = {get currentUser() { return globalThis.__fxbUser || null; }};`;
const authStateMock = `export function onAuthStateChanged(auth, cb) {
  globalThis.__fxbSetUser = user => { globalThis.__fxbUser = user; cb(user); };
  cb(globalThis.__fxbUser || null);
  return () => {};
}`;
const firestoreMock = `function denied() { const error = new Error('Missing or insufficient permissions.'); error.code = 'permission-denied'; return error; }
function docs() {
  if (Array.isArray(globalThis.__fxbDocs) && globalThis.__fxbDocs.length) return globalThis.__fxbDocs;
  try {
    const saved = JSON.parse(sessionStorage.getItem('__fxbMockCloud') || '[]');
    if (Array.isArray(saved)) return (globalThis.__fxbDocs = saved);
  } catch (error) {}
  return (globalThis.__fxbDocs = []);
}
function commitDocs(rows) {
  globalThis.__fxbDocs = rows;
  sessionStorage.setItem('__fxbMockCloud', JSON.stringify(rows));
}
export function getFirestore() { return {}; }
export function collection() { return {path: Array.prototype.slice.call(arguments, 1).join('/')}; }
export function doc() { return {path: Array.prototype.slice.call(arguments, 1).join('/')}; }
export function getDocs(ref) {
  if (globalThis.__fxbDeny) return Promise.reject(denied());
  const rows = docs().filter(row => row.path.indexOf(ref.path + '/') === 0);
  return Promise.resolve({docs: rows.map(row => ({id: row.id, data: () => row.data}))});
}
export function getDoc(ref) {
  if (globalThis.__fxbDeny) return Promise.reject(denied());
  const hit = docs().find(row => row.path === ref.path);
  return Promise.resolve({exists: () => !!hit, data: () => hit ? hit.data : {}});
}
// Account-switch regressions hold writes open, switch accounts, then settle them.
function held(ref, kind, apply) {
  if (!globalThis.__fxbHold) return null;
  const deny = !!globalThis.__fxbHoldDeny;
  return new Promise((resolve, reject) => {
    (globalThis.__fxbHeld = globalThis.__fxbHeld || []).push({path: ref.path, kind, settle() {
      if (deny) { reject(denied()); return; }
      apply(); resolve();
    }});
  });
}
export function setDoc(ref, data) {
  const pending = held(ref, 'set', () => setDocNow(ref, data));
  if (pending) return pending;
  return setDocNow(ref, data);
}
function setDocNow(ref, data) {
  if (globalThis.__fxbDeny) return Promise.reject(denied());
  const rows = docs();
  const row = {path: ref.path, id: ref.path.split('/').pop(), data: data};
  const at = rows.findIndex(item => item.path === ref.path);
  if (at >= 0) rows[at] = row; else rows.push(row);
  commitDocs(rows);
  return Promise.resolve();
}
export function deleteDoc(ref) {
  const pending = held(ref, 'delete', () => commitDocs(docs().filter(row => row.path !== ref.path)));
  if (pending) return pending;
  if (globalThis.__fxbDeny) return Promise.reject(denied());
  commitDocs(docs().filter(row => row.path !== ref.path));
  return Promise.resolve();
}`;

function startServer() {
  const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png'};
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/builder-ui.html') {
        res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
        res.end(html);
        return;
      }
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('missing'); return; }
      res.writeHead(200, {'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store'});
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function mockFirebase(page) {
  const fulfill = body => route => route.fulfill({status: 200, contentType: 'text/javascript', body});
  await page.route('**/auth/firebase.js*', fulfill(authMock));
  await page.route('**/firebase-auth.js*', fulfill(authStateMock));
  await page.route('**/firebase-firestore.js*', fulfill(firestoreMock));
}

function isLight(color) {
  const match = String(color).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
  if (!match) return false;
  if (match[4] != null && Number(match[4]) === 0) return false;
  return Number(match[1]) > 210 && Number(match[2]) > 210 && Number(match[3]) > 210;
}

test('builder stays dark, runs, and keeps a denied account on this browser only', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  const errors = [];
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 800}});
    page.on('pageerror', error => errors.push(String(error)));
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => window.__fxbOpen());
    await page.waitForFunction(() => /refused|browser|Private to your account/.test(document.querySelector('[data-fxb-status]')?.textContent || ''));
    const style = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('.fxb input, .fxb textarea, .fxb select, .fxb .CodeMirror, .fxb .CodeMirror-gutters, .fxb-side, .fxb-editor, .fxb-preview, .fxb-assist, .fxb-bar, .fxb-console, .fxb-cmhost')];
      const light = nodes.filter(node => {
        const bg = getComputedStyle(node).backgroundColor;
        const match = String(bg).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
        if (!match || (match[4] != null && Number(match[4]) === 0)) return false;
        return Number(match[1]) > 210 && Number(match[2]) > 210 && Number(match[3]) > 210;
      }).map(node => node.tagName + '.' + node.className + ' ' + getComputedStyle(node).backgroundColor);
      const command = getComputedStyle(document.querySelector('#fx-command')).backgroundColor;
      const name = getComputedStyle(document.querySelector('[aria-label="Project name"]'));
      const editor = getComputedStyle(document.querySelector('.CodeMirror'));
      const keyword = getComputedStyle(document.querySelector('.cm-keyword') || document.body).color;
      return {
        light,
        command,
        nameBg: name.backgroundColor,
        nameColor: name.color,
        scheme: name.colorScheme,
        editorBg: editor.backgroundColor,
        lines: document.querySelectorAll('.CodeMirror-linenumber').length,
        keyword,
        assistant: getComputedStyle(document.querySelector('[aria-label="Prompt for an external coding assistant"]')).backgroundColor
      };
    });
    assert.deepEqual(style.light, [], JSON.stringify(style.light));
    assert.match(style.command, /rgba?\(0,\s*0,\s*0,\s*0\)/);
    assert.equal(isLight(style.nameBg), false);
    assert.equal(isLight(style.editorBg), false);
    assert.equal(isLight(style.assistant), false);
    assert.equal(style.scheme, 'dark');
    assert.ok(style.lines > 1);
    assert.match(style.keyword, /255,\s*176,\s*0/);
    assert.equal(errors.join('\n'), '');

    await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.setValue('function render(root, FYNX) {'));
    await page.click('.fxb-tools button:text("Run")');
    await page.waitForFunction(() => /Syntax error/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    assert.equal(await page.locator('[data-fxb-preview] iframe').count(), 0);

    await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.setValue('function render(root, FYNX) { throw new Error("Widget exploded"); }'));
    await page.click('.fxb-tools button:text("Run")');
    await page.waitForFunction(() => /Widget exploded/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));

    const core = require(path.join(root, 'assets/js/terminal/builder-core.js'));
    await page.evaluate(template => document.querySelector('.CodeMirror').CodeMirror.setValue(template), core.TEMPLATE);
    await page.click('.fxb-tools button:text("Run")');
    await page.waitForFunction(() => /1 snapshot price/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    assert.equal(await page.locator('[data-fxb-preview] iframe').count(), 1);
    await page.evaluate(() => { window.__T.S.quotes = {}; });
    await page.click('.fxb-tools button:text("Run")');
    await page.waitForFunction(() => /No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    assert.equal(await page.locator('[data-fxb-console]').innerText().then(text => /510\.50|100\.00|invented a/.test(text) && !/Nothing was invented/.test(text)), false);
    await page.click('.fxb-tools button:text("Stop")');
    await page.waitForFunction(() => document.querySelector('[data-fxb-console]')?.textContent === 'Stopped.');

    await page.evaluate(template => {
      document.querySelector('.CodeMirror').CodeMirror.setValue(template.replace('Global Market Intelligence', 'FYNX_MARKER_77'));
      const name = document.querySelector('[aria-label="Project name"]');
      name.value = 'Alice Private Book';
      name.dispatchEvent(new Event('input', {bubbles: true}));
    }, core.TEMPLATE);
    await page.fill('[data-fxb-find]', 'function');
    await page.click('.fxb-find button:text("Find")');
    const found = await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getSelection());
    assert.equal(found, 'function');
    await page.click('.fxb-tools button:text("Save")');
    await page.waitForFunction(() => /this browser only|Not saved to your account/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    const saved = await page.evaluate(() => localStorage.getItem('fx-term-builder-v1:alice'));
    assert.match(saved, /Alice Private Book/);
    assert.match(saved, /FYNX_MARKER_77/);
    assert.equal(await page.evaluate(() => localStorage.getItem('fx-term-builder-v1:bob')), null);

    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => window.__fxbOpen());
    await page.waitForFunction(() => document.querySelector('.CodeMirror')?.CodeMirror?.getValue?.().includes('FYNX_MARKER_77'));
    assert.match(await page.locator('.fxb-side').innerText(), /Alice Private Book/);

    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.click('[data-fxb-install]');
    await page.waitForFunction(() => /this browser only/.test(document.body.dataset.said || ''));
    const said = await page.evaluate(() => document.body.dataset.said);
    assert.match(said, /will not follow you to another device/);
    assert.doesNotMatch(said, /Other people cannot see it/);
    const installed = await page.evaluate(() => ({
      panels: Object.keys(window.__T.PANELS),
      layout: window.__T.store.mem['layout-all']
    }));
    assert.ok(installed.panels.some(key => key.startsWith('mine-p')));
    assert.match(installed.layout, /mine-p/);

    const box = await page.locator('[data-fxb-split="side"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + 30);
    await page.mouse.up();
    const side = await page.evaluate(() => getComputedStyle(document.querySelector('.fxb')).getPropertyValue('--fxb-side').trim());
    assert.ok(parseInt(side, 10) > 248, side);

    await page.setViewportSize({width: 800, height: 900});
    const stacked = await page.evaluate(() => {
      const split = getComputedStyle(document.querySelector('[data-fxb-split="side"]')).display;
      const sideTop = document.querySelector('.fxb-side').getBoundingClientRect().top;
      const editorTop = document.querySelector('.fxb-editor').getBoundingClientRect().top;
      return {split, stacked: editorTop > sideTop};
    });
    assert.equal(stacked.split, 'none');
    assert.equal(stacked.stacked, true);

    await page.evaluate(() => window.__fxbSetUser({uid: 'bob'}));
    await page.waitForFunction(() => !document.querySelector('.fxb-side')?.innerText.includes('Alice Private Book'));
    const keys = await page.evaluate(() => ({
      alice: localStorage.getItem('fx-term-builder-v1:alice'),
      bob: localStorage.getItem('fx-term-builder-v1:bob'),
      editor: document.querySelector('.CodeMirror')?.CodeMirror?.getValue?.() || ''
    }));
    assert.match(keys.alice, /Alice Private Book/);
    assert.equal(keys.bob, null);
    assert.equal(keys.editor.includes('FYNX_MARKER_77'), false);
    assert.equal(errors.join('\n'), '');
  } finally {
    await browser.close();
    server.close();
  }
});

test('an accepted account save is labeled as an account save and stays private', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 800}});
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => /Private to your account|Loading your projects/.test(document.querySelector('[data-fxb-status]')?.textContent || ''));
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    const core = require(path.join(root, 'assets/js/terminal/builder-core.js'));
    await page.evaluate(template => {
      document.querySelector('.CodeMirror').CodeMirror.setValue(template);
      const name = document.querySelector('[aria-label="Project name"]');
      name.value = 'Alice Account Book';
      name.dispatchEvent(new Event('input', {bubbles: true}));
    }, core.TEMPLATE);
    await page.click('.fxb-tools button:text("Save")');
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.click('[data-fxb-install]');
    await page.waitForFunction(() => /Other people cannot see it/.test(document.body.dataset.said || ''));
    const stored = await page.evaluate(() => (window.__fxbDocs || []).map(row => row.path));
    assert.ok(stored.some(path => path.startsWith('users/alice/builderProjects/p')));
    assert.ok(stored.some(path => path === 'users/alice/builderInstalls/current' || path.endsWith('/builderInstalls/current')));
    await page.evaluate(() => window.__fxbSetUser({uid: 'bob'}));
    await page.waitForFunction(() => !document.querySelector('.fxb-side')?.innerText.includes('Alice Account Book'));
    assert.equal(await page.evaluate(() => (document.querySelector('.CodeMirror')?.CodeMirror?.getValue?.() || '').includes('Alice Account Book')), false);
  } finally {
    await browser.close();
    server.close();
  }
});

test('reopening builder preserves the unsaved latest code and independent saved projects', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage();
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    const codeA = 'function render(root, FYNX) { root.textContent = "PROJECT_A_MARKER"; }';
    const codeB = 'function render(root, FYNX) { root.textContent = "PROJECT_B_MARKER"; }';
    const setCodeAndName = async (code, name) => page.evaluate(({code, name}) => {
      document.querySelector('.CodeMirror').CodeMirror.setValue(code);
      const input = document.querySelector('[aria-label="Project name"]');
      input.value = name;
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }, {code, name});
    await setCodeAndName(codeA, 'Independent Project A');
    await page.click('.fxb-tools button:text("Save")');
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    await page.click('button:text("New project")');
    await setCodeAndName(codeB, 'Independent Project B');
    await page.click('.fxb-tools button:text("Run")');
    await page.waitForFunction(() => /PROJECT_B_MARKER/.test(document.querySelector('[data-fxb-preview]')?.textContent || '') ||
      !!document.querySelector('[data-fxb-preview] iframe'));
    await page.waitForFunction(() => /Saved to this browser/.test(document.querySelector('[data-fxb-save]')?.textContent || ''));
    // Regression: remount without signing out or refreshing. Previously the
    // auth-time in-memory draft replaced the latest locally preserved code.
    await page.evaluate(() => window.__fxbOpen());
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeB);
    await page.click('.fxb-tools button:text("Save")');
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    await page.click('button:text("Independent Project A")');
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeA);
    await page.click('button:text("Independent Project B")');
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeB);
    const docs = await page.evaluate(() => (window.__fxbDocs || []).filter(row => row.path.includes('/builderProjects/')));
    assert.equal(docs.length, 2);
    assert.notEqual(docs[0].id, docs[1].id);
    // Installing and uninstalling must not remove the source document.
    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.click('[data-fxb-install]');
    await page.waitForFunction(() => /Other people cannot see it/.test(document.body.dataset.said || ''));
    assert.ok((await page.evaluate(() => window.__T.PANELS)) && await page.locator('[data-fxb-install]').count() === 1);
    await page.click('[data-fxb-install]');
    assert.equal(await page.evaluate(() => (window.__fxbDocs || []).filter(row => row.path.includes('/builderProjects/')).length), 2);
    // Deleting A must not affect B (the legacy implementation permanently
    // deletes; recoverable Trash is deliberately not claimed by this test).
    await page.click('button:text("Independent Project A")');
    page.once('dialog', dialog => dialog.accept());
    await page.click('button:text("Delete project")');
    await page.waitForFunction(() => !document.querySelector('.fxb-list')?.textContent.includes('Independent Project A'));
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeB);
    assert.equal(await page.evaluate(() => (window.__fxbDocs || []).filter(row => row.path.includes('/builderProjects/')).length), 1);
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeB);
    assert.doesNotMatch(await page.locator('.fxb-list').innerText(), /Independent Project A/);
    // Cloud is now down. Account-synced projects must remain available as
    // validated per-user browser backups, never replaced by the starter.
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = true; window.__fxbOpen(); });
    await page.waitForFunction(() => /refused|unavailable/.test(document.querySelector('[data-fxb-status]')?.textContent || ''));
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeB);
    assert.match(await page.locator('.fxb-list').innerText(), /Independent Project B/);
    assert.doesNotMatch(await page.locator('.fxb-list').innerText(), /Independent Project A/);
    // The 30-day browser Trash can restore a deleted cloud document locally,
    // without touching Project B or requiring Firestore while offline.
    await page.click('button:text("Trash (1)")');
    await page.click('button:text("Restore Independent Project A")');
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeA);
    await page.click('button:text("Independent Project B")');
    assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), codeB);
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = true; window.__fxbOpen(); });
    await page.waitForFunction(() => /refused|unavailable/.test(document.querySelector('[data-fxb-status]')?.textContent || ''));
    assert.match(await page.locator('.fxb-list').innerText(), /Independent Project A/);
    assert.match(await page.locator('.fxb-list').innerText(), /Independent Project B/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('template wizard produces executable code and account autosync preserves edits', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage();
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    await page.selectOption('[aria-label="Starting template"]', 'calculator');
    await page.fill('[aria-label="New project name"]', 'Position Calculator Demo');
    await page.click('button:text("Create project")');
    const source = await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue());
    assert.match(source, /function render\(root, FYNX\)/);
    assert.match(source, /Risk at 1%/);
    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => document.querySelector('[data-fxb-preview] iframe'));
    await page.waitForFunction(() => (window.__fxbDocs || []).some(row => row.path.includes('/builderProjects/') && row.data.name === 'Position Calculator Demo'));
    const saved = await page.evaluate(() => (window.__fxbDocs || []).find(row => row.data?.name === 'Position Calculator Demo'));
    assert.equal(saved.data.main, source);
    const modified = source.replace('Risk at 1%', 'Risk allocation at 1%');
    await page.evaluate(code => document.querySelector('.CodeMirror').CodeMirror.setValue(code), modified);
    await page.waitForFunction(() => (window.__fxbDocs || []).some(row => row.data?.main?.includes('Risk allocation at 1%')));
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    assert.match(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), /Risk allocation at 1%/);
    assert.match(await page.locator('.fxb-versions').innerText(), /v1/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('installed code remains pinned until successful preview and explicit update', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage();
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    const source1 = 'function render(root, FYNX) { root.textContent = "PINNED_VERSION_ONE"; }';
    const source2 = 'function render(root, FYNX) { root.textContent = "PINNED_VERSION_TWO"; }';
    await page.evaluate(code => {
      document.querySelector('.CodeMirror').CodeMirror.setValue(code);
      const name = document.querySelector('[aria-label="Project name"]');
      name.value = 'Pinned Market Tool';
      name.dispatchEvent(new Event('input', {bubbles: true}));
    }, source1);
    await page.click('.fxb-bar button:text("Save")');
    await page.waitForFunction(() => /Synced to your account/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    // Installation is blocked until a successful sandbox preview.
    await page.click('[data-fxb-install]');
    assert.match(await page.locator('[data-fxb-console]').innerText(), /Run this saved code successfully/);
    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.click('[data-fxb-install]');
    const slot = await page.evaluate(() => Object.keys(window.__T.RENDER).find(key => key.startsWith('mine-p')));
    assert.ok(slot);
    await page.evaluate(code => document.querySelector('.CodeMirror').CodeMirror.setValue(code), source2);
    await page.waitForFunction(() => (window.__fxbDocs || []).some(row => row.data?.main?.includes('PINNED_VERSION_TWO')));
    await page.waitForFunction(() => /Update installed tool/.test(document.querySelector('[data-fxb-install]')?.textContent || ''));
    await page.evaluate(slot => {
      window.__T.panel = () => {
        let host = document.getElementById('installed-probe');
        if (!host) { host = document.createElement('div'); host.id = 'installed-probe'; document.body.append(host); }
        host.replaceChildren(); return host;
      };
      window.__T.RENDER[slot]();
    }, slot);
    await page.frameLocator('#installed-probe iframe').locator('body').waitFor();
    assert.match(await page.frameLocator('#installed-probe iframe').locator('body').innerText(), /PINNED_VERSION_ONE/);
    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.click('[data-fxb-install]');
    await page.evaluate(slot => window.__T.RENDER[slot](), slot);
    await page.frameLocator('#installed-probe iframe').locator('body').waitFor();
    assert.match(await page.frameLocator('#installed-probe iframe').locator('body').innerText(), /PINNED_VERSION_TWO/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('delete removes the account copy even when the list still says "this browser", and leaves a clean draft', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = true; window.__fxbOpen(); });
    await page.waitForFunction(() => /refused|unavailable/.test(document.querySelector('[data-fxb-status]')?.textContent || ''));
    await page.evaluate(() => {
      document.querySelector('.CodeMirror').CodeMirror.setValue('function render(root, FYNX) { root.textContent = "STALE_MARKER"; }');
      const input = document.querySelector('[aria-label="Project name"]');
      input.value = 'Stale Label Project';
      input.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await page.click('.fxb-tools button:text("Save")');
    await page.waitForFunction(() => /this browser only|Not saved to your account/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    assert.match(await page.locator('.fxb-list').innerText(), /Stale Label Project[\s\S]*this browser/);
    // The same project also reached the account (e.g. an autosave that finished later): the label is stale.
    await page.evaluate(() => {
      const local = JSON.parse(localStorage.getItem('fx-term-builder-v1:alice'));
      const p = local.projects.find(row => row.name === 'Stale Label Project');
      const data = {name: p.name, description: p.description, category: p.category, visibility: 'private', version: p.version, authorUid: 'alice', main: p.main, updatedAt: p.updatedAt, versions: p.versions};
      const rows = [{path: 'users/alice/builderProjects/' + p.id, id: p.id, data}];
      window.__fxbDocs = rows;
      sessionStorage.setItem('__fxbMockCloud', JSON.stringify(rows));
      window.__fxbDeny = false;
    });
    page.once('dialog', dialog => dialog.accept());
    await page.click('button:text("Delete project")');
    await page.waitForFunction(() => !document.querySelector('.fxb-list')?.textContent.includes('Stale Label Project'));
    assert.equal(await page.evaluate(() => (window.__fxbDocs || []).filter(row => row.path.includes('/builderProjects/')).length), 0);
    assert.equal(await page.inputValue('[aria-label="Project name"]'), 'Untitled project');
    assert.doesNotMatch(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), /STALE_MARKER|Global Market Intelligence/);
    assert.match(await page.locator('[data-fxb-console]').innerText(), /Deleted "Stale Label Project"/);
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
    await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
    assert.doesNotMatch(await page.locator('.fxb-list').innerText(), /Stale Label Project/);
    // The per-project ✕ deletes a project without opening it first.
    await page.evaluate(() => {
      document.querySelector('.CodeMirror').CodeMirror.setValue('function render(root, FYNX) { root.textContent = "ROW_DELETE"; }');
      const input = document.querySelector('[aria-label="Project name"]');
      input.value = 'Row Delete Project';
      input.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await page.click('.fxb-tools button:text("Save")');
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.click('[aria-label="Delete Row Delete Project"]');
    await page.waitForFunction(() => !document.querySelector('.fxb-list')?.textContent.includes('Row Delete Project'));
    await page.waitForTimeout(1500);
    assert.match(await page.locator('[data-fxb-console]').innerText(), /Deleted "Row Delete Project"/);
    assert.equal(await page.evaluate(() => (window.__fxbDocs || []).filter(row => row.path.includes('/builderProjects/')).length), 0);
    await page.click('button:text("Trash (2)")');
    await page.click('button:text("Restore Row Delete Project")');
    await page.waitForFunction(() => (window.__fxbDocs || []).some(row => row.path.includes('/builderProjects/') && row.data.name === 'Row Delete Project'));
  } finally {
    await browser.close();
    server.close();
  }
});

test('Builder separators support keyboard resize and persist local pane widths', {timeout: 60000}, async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage({viewport: {width: 1365, height: 850}});
    await mockFirebase(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => window.__fxbOpen());
    const projects = page.getByRole('separator', {name: 'Resize projects'});
    const preview = page.getByRole('separator', {name: 'Resize preview'});
    await projects.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await projects.getAttribute('aria-valuenow'), '280');
    assert.equal(await projects.getAttribute('aria-valuetext'), '280 pixels');
    assert.equal(await projects.getAttribute('aria-controls'), 'fxb-projects-pane');
    assert.equal(await page.locator('#fxb-projects-pane').count(), 1);
    await page.keyboard.press('Home');
    assert.equal(await projects.getAttribute('aria-valuenow'), await projects.getAttribute('aria-valuemin'));
    await page.keyboard.press('ArrowLeft');
    assert.equal(await projects.getAttribute('aria-valuenow'), '200');
    await preview.focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await preview.getAttribute('aria-valuenow'), '400', 'the divider moves left as the right pane grows');
    await page.keyboard.press('End');
    assert.equal(await preview.getAttribute('aria-valuenow'), await preview.getAttribute('aria-valuemax'));
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.evaluate(() => window.__fxbOpen());
    assert.equal(await projects.getAttribute('aria-valuenow'), '200');
    assert.equal(await preview.getAttribute('aria-valuenow'), '700');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('fx-term-builder-panes'))), {side: 200, preview: 700});
    const grip = await projects.boundingBox();
    assert.ok(grip, 'the desktop divider has a pointer target');
    const x = grip.x + grip.width / 2, y = grip.y + 25;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y);
    await page.mouse.up();
    assert.equal(await projects.getAttribute('aria-valuenow'), '240', 'pointer resize also announces width');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fx-term-builder-panes')).side), 240);
    await page.setViewportSize({width: 390, height: 850});
    assert.equal(await projects.count(), 0);
    assert.equal(await preview.count(), 0);
    assert.ok(await page.locator('.fxb-editor').isVisible(), 'the compact page still displays its editor');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

for (const width of [1365, 390]) {
  test(`Builder no-op replacements keep a saved project and preview at ${width}px`, {timeout: 60000}, async () => {
    const server = await startServer();
    const browser = await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage'],
      ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath:process.env.FYNX_CHROMIUM_PATH} : {})});
    try {
      const phone = width === 390;
      const page = await browser.newPage({viewport:{width,height:880},isMobile:phone,hasTouch:phone});
      await mockFirebase(page);
      await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil:'domcontentloaded'});
      await page.evaluate(() => { window.__fxbDeny = false; window.__fxbOpen(); });
      await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
      await page.getByRole('textbox',{name:'Project name',exact:true}).fill('Replace fixture');
      const save = page.locator('.fxb-tools').getByRole('button',{name:'Save',exact:true});
      await save.click();
      const label = page.locator('[data-fxb-save]'), status = page.locator('[data-fxb-console]');
      await page.waitForFunction(() => /^Synced to your account · v1/.test(document.querySelector('[data-fxb-save]')?.textContent));
      await page.locator('.fxb-tools').getByRole('button',{name:'Run',exact:true}).click();
      await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
      const initial = await page.evaluate(() => JSON.stringify(window.__fxbDocs));
      const find = page.locator('[data-fxb-find]'), replacement = page.locator('[data-fxb-replace]');
      const all = page.getByRole('button',{name:'All',exact:true});
      const replace = page.getByRole('button',{name:'Replace',exact:true});
      const source = () => page.locator('.CodeMirror').evaluate(el => el.CodeMirror.getValue());
      const before = await source();
      await page.evaluate(() => { window.__initialPreview = document.querySelector('[data-fxb-preview] iframe'); });
      await find.fill('__no_such_fixture_match__');
      await replacement.fill('changed');
      await all.click();
      assert.match(await status.textContent(), /No match/);
      assert.equal(await label.textContent(), 'Synced to your account · v1', 'a search with no match is not a source edit');

      await find.fill('render'); await replacement.fill('render');
      await all.click();
      assert.match(await status.textContent(), /already matches the replacement/);
      assert.equal(await label.textContent(), 'Synced to your account · v1');
      await find.press('Enter');
      await replace.click();
      assert.equal(await label.textContent(), 'Synced to your account · v1', 'identical single replacement also leaves it saved');
      assert.equal(await source(), before);
      await page.waitForTimeout(2000); // longer than the existing 1.8s autosave debounce
      assert.equal(await page.evaluate(() => JSON.stringify(window.__fxbDocs)), initial);
      assert.equal(await page.evaluate(() => !!window.__initialPreview &&
        document.querySelector('[data-fxb-preview] iframe') === window.__initialPreview), true);

      await find.fill('root');
      await replacement.fill('fixtureRoot');
      await all.click();
      assert.match(await status.textContent(), /Replaced \d+ matches/);
      assert.equal(await label.textContent(), 'Unsaved changes');
      assert.match(await source(), /function render\(fixtureRoot,/);
      await page.waitForFunction(() => /^Synced to your account · v2/.test(document.querySelector('[data-fxb-save]')?.textContent));
      assert.notEqual(await page.evaluate(() => JSON.stringify(window.__fxbDocs)), initial);
    } finally { await browser.close(); server.close(); }
  });
}

/* Issue #205: Builder saves, installs and deletes that are still in flight when the Firebase account changes
 * must never mark success, change installs, or write the previous user's project into the new account's state. */
async function openBuilderAs(page, server, uid) {
  await mockFirebase(page);
  await page.goto(`http://127.0.0.1:${server.address().port}/builder-ui.html`, {waitUntil: 'domcontentloaded'});
  await page.evaluate(id => { window.__fxbUser = {uid: id}; window.__fxbDeny = false; window.__fxbOpen(); }, uid);
  await page.waitForFunction(() => document.querySelector('[data-fxb-status]')?.textContent === 'Private to your account');
}
async function saveNamed(page, name) {
  const core = require(path.join(root, 'assets/js/terminal/builder-core.js'));
  await page.evaluate(([template, label]) => {
    document.querySelector('.CodeMirror').CodeMirror.setValue('// ' + label + '\n' + template);
    const input = document.querySelector('[aria-label="Project name"]');
    input.value = label; input.dispatchEvent(new Event('input', {bubbles: true}));
  }, [core.TEMPLATE, name]);
  await page.click('.fxb-tools button:text("Save")');
}
const snapshot = page => page.evaluate(() => ({
  bob: localStorage.getItem('fx-term-builder-v1:bob'),
  console: document.querySelector('[data-fxb-console]')?.textContent || '',
  save: document.querySelector('[data-fxb-save]')?.textContent || '',
  list: document.querySelector('.fxb-side')?.innerText || '',
  said: document.body.dataset.said || '',
  panels: Object.keys(window.__T.PANELS),
  editor: document.querySelector('.CodeMirror')?.CodeMirror?.getValue() || ''
}));
const settleHeld = page => page.evaluate(async () => {
  const rows = (window.__fxbHeld || []).splice(0);
  window.__fxbHold = false;
  rows.forEach(row => row.settle());
  await new Promise(r => setTimeout(r, 400));
  return rows.map(row => row.kind + ' ' + row.path);
});
async function withBrowser(fn) {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(process.env.FYNX_CHROMIUM_PATH ? {executablePath: process.env.FYNX_CHROMIUM_PATH} : {})});
  try { const page = await browser.newPage({viewport: {width: 1280, height: 800}}); await fn(page, server); }
  finally { await browser.close(); server.close(); }
}

for (const [label, switchTo, deny] of [
  ['A → B', [{uid: 'bob'}], false],
  ['A → sign-out', [null], false],
  ['A → B → A', [{uid: 'bob'}, {uid: 'alice'}], false],
  ['A → B with a denied save', [{uid: 'bob'}], true]
]) {
  test(`a delayed save from ${label} never lands in the newer session`, {timeout: 60000}, async () => {
    await withBrowser(async (page, server) => {
      await openBuilderAs(page, server, 'alice');
      await page.evaluate(d => { window.__fxbHold = true; window.__fxbHoldDeny = d; }, deny);
      await saveNamed(page, 'Alice Private Ledger');
      await page.waitForFunction(() => (window.__fxbHeld || []).length === 1);
      for (const user of switchTo) await page.evaluate(u => window.__fxbSetUser(u), user);
      await page.waitForTimeout(200);
      const before = await snapshot(page);
      const settled = await settleHeld(page);
      const after = await snapshot(page);
      assert.deepEqual(settled, ['set users/alice/builderProjects/' + settled[0].split('/').pop()], 'the write targets the original account only');
      assert.equal(after.bob, before.bob, "no write to the other account's browser copy");
      assert.doesNotMatch(after.bob || '', /Alice Private Ledger/);
      assert.doesNotMatch(after.console, /Synced to your account|Autosaved to your account|Not saved to your account/, 'no stale success or failure feedback');
      assert.doesNotMatch(after.save, /Synced to your account|sync failed/);
      if (switchTo.at(-1)?.uid === 'bob') assert.doesNotMatch(after.list + after.editor, /Alice Private Ledger/);
    });
  });
}

test('a delayed save with no account change still reports the account sync', {timeout: 60000}, async () => {
  await withBrowser(async (page, server) => {
    await openBuilderAs(page, server, 'alice');
    await page.evaluate(() => { window.__fxbHold = true; window.__fxbHoldDeny = false; });
    await saveNamed(page, 'Alice Steady Save');
    await page.waitForFunction(() => (window.__fxbHeld || []).length === 1);
    await settleHeld(page);
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
  });
});

test('an install in flight across A → B does not change the new account desk', {timeout: 60000}, async () => {
  await withBrowser(async (page, server) => {
    await openBuilderAs(page, server, 'alice');
    await saveNamed(page, 'Alice Desk Tool');
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    await page.click('.fxb-bar button:text("Run")');
    await page.waitForFunction(() => /snapshot price|No prices are in this terminal snapshot/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    await page.evaluate(() => { window.__fxbHold = true; window.__fxbHoldDeny = false; window.__T.say(''); document.body.dataset.said = ''; });
    page.once('dialog', dialog => dialog.accept());
    await page.click('[data-fxb-install]');
    await page.waitForFunction(() => (window.__fxbHeld || []).length === 1);
    await page.evaluate(() => window.__fxbSetUser({uid: 'bob'}));
    await page.waitForTimeout(200);
    const before = await snapshot(page);
    const settled = await settleHeld(page);
    const after = await snapshot(page);
    assert.deepEqual(settled, ['set users/alice/builderInstalls/current']);
    assert.equal(after.bob, before.bob);
    assert.deepEqual(after.panels, before.panels, 'no widget registered for the new account');
    assert.doesNotMatch(after.said, /Other people cannot see it|Added to this desk/);
  });
});

test('a project deletion in flight across A → B leaves the new account untouched', {timeout: 60000}, async () => {
  await withBrowser(async (page, server) => {
    await openBuilderAs(page, server, 'alice');
    await saveNamed(page, 'Alice Disposable');
    await page.waitForFunction(() => /Synced to your account as version/.test(document.querySelector('[data-fxb-console]')?.textContent || ''));
    await page.evaluate(() => { window.__fxbHold = true; window.__fxbHoldDeny = false; });
    page.once('dialog', dialog => dialog.accept());
    await page.click('button:text("Delete project")');
    await page.waitForFunction(() => (window.__fxbHeld || []).length === 1);
    await page.evaluate(() => window.__fxbSetUser({uid: 'bob'}));
    await page.waitForTimeout(200);
    const before = await snapshot(page);
    const settled = await settleHeld(page);
    const after = await snapshot(page);
    assert.equal(settled.length, 1);
    assert.match(settled[0], /^delete users\/alice\/builderProjects\/p/);
    assert.equal(after.bob, before.bob);
    assert.equal(after.editor, before.editor, "bob's editor is not replaced");
    assert.doesNotMatch(after.console, /Deleted "Alice Disposable"|Not deleted/);
  });
});
