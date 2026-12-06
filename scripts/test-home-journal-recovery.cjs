'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {ASSET_VERSIONS, VERSION, rewriteReferences} = require('./build-release-assets.cjs');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'home.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/css/terminal-home.css'), 'utf8');
const source = fs.readFileSync(path.join(root, 'assets/js/home-journal.js'), 'utf8');

function setup() {
 const elements = Object.fromEntries(['homeStatsStatus','homeJournalRetry','homePnl','homeTrades','homeWinRate']
  .map(id => [id, {textContent:'',hidden:false,disabled:false,addEventListener(event, fn) {if (event === 'click') this.click = fn;}}]));
 const auth = {currentUser:null};
 const subscriptions = [];
 let changed, throwOnSubscribe = false;
 const sandbox = {
  auth, app:{},
  document:{getElementById(id) {return elements[id];}},
  onAuthStateChanged(_auth, cb) {changed=cb;},
  getFirestore() {return {};},
  collection(_db, owner, uid, category) {
   assert.equal(owner, 'users');
   assert.equal(category, 'trades');
   if (throwOnSubscribe) throw new Error('Simulated unavailable store');
   return uid;
  },
  onSnapshot(_path, success, failed) {
   const item = {success, failed, unsubscribed:0};
   subscriptions.push(item);
   return () => item.unsubscribed++;
  }
 };
 const plainScript = source.replace(/^import\s+.*;\s*$/gm,'');
 assert.doesNotMatch(plainScript, /^import\s/m, 'Test must load all module source after removing only import declarations');
 vm.runInNewContext(plainScript, sandbox, {filename:'home-journal.js'});
 return {
  elements, auth, subscriptions,
  login(uid) { auth.currentUser = {uid}; changed(auth.currentUser); },
  logout() { auth.currentUser = null; changed(null); },
  clickRetry() { elements.homeJournalRetry.click(); },
  throwOnSubscribe(value) { throwOnSubscribe = value; }
 };
}
const snapshot = values => ({empty:values.length===0,docs:values.map(value=>({data:()=>value}))});

test('Home includes a real accessible, initially hidden, mobile-sized retry action', () => {
 assert.match(html, /id="homeStatsStatus"[^>]*role="status"[^>]*aria-live="polite"/);
 assert.match(html, /<button[^>]*type="button"[^>]*id="homeJournalRetry"[^>]*hidden>/);
 const journalPin = ASSET_VERSIONS['assets/js/home-journal.js'];
 assert.match(journalPin, /^\d{8}-[a-z0-9-]+$/);
 assert.ok(html.includes('home-journal.js?v=' + journalPin));
 assert.equal(rewriteReferences(html, 'home.html', new Set(['assets/js/home-journal.js'])), html, 'the packager keeps the exact Home journal pin');
 assert.ok(html.includes('terminal-home.css?v=' + (ASSET_VERSIONS['assets/css/terminal-home.css'] || VERSION)));
 assert.match(css, /\.nr-actions \.nr-journal-retry\s*\{[^}]*min-height:\s*44px/);
 assert.match(css, /\.nr-journal-retry:focus-visible/);
 assert.match(css, /\.nr-journal-retry\[hidden\]/);
});

test('Home journal action links and retry share readable target sizing and visible keyboard focus', () => {
 const group = html.match(/<div class="nr-actions">([\s\S]*?)<\/div>/)?.[1];
 assert.ok(group);
 assert.match(group, /id="homeJournalRetry"[^>]*hidden/);
 assert.deepEqual([...group.matchAll(/href="([^"]+)"/g)].map(match => match[1]), [
  '/journal', '/tools/trading-journal#worked-example', '/calculator'
 ]);
 assert.match(html, /#fynx-home-content \.nr-actions > a,\s*#fynx-home-content \.nr-actions > \.nr-journal-retry\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*min-height:\s*44px;[^}]*font-size:\s*\.8125rem;[^}]*overflow-wrap:\s*anywhere;/);
 assert.match(html, /#fynx-home-content \.nr-actions > a:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--terminal-text\)/);
});
 
test('Successful journal sync hides retry and shows verified summary', () => {
 const e=setup();
 assert.equal(e.elements.homeJournalRetry.hidden, true);
 e.login('account-a');
 assert.equal(e.subscriptions.length, 1);
 e.subscriptions[0].success(snapshot([{pl:100,currency:'USD'},{pl:-25,currency:'USD'}]));
 assert.equal(e.elements.homeTrades.textContent, 2);
 assert.equal(e.elements.homePnl.textContent, '$75.00');
 assert.equal(e.elements.homeWinRate.textContent, '50.0%');
 assert.match(e.elements.homeStatsStatus.textContent, /Synced with your saved journal/);
 assert.equal(e.elements.homeJournalRetry.hidden, true);
});

test('Subscription failure preserves verified figures, warns that they are stale, and offers retry', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].success(snapshot([{pl:80,currency:'USD'}]));
 e.subscriptions[0].failed(new Error('offline'));
 assert.equal(e.elements.homePnl.textContent,'$80.00');
 assert.match(e.elements.homeStatsStatus.textContent,/may be out of date/);
 assert.equal(e.elements.homeJournalRetry.hidden,false);
 assert.equal(e.elements.homeJournalRetry.disabled,false);
 assert.equal(e.subscriptions[0].unsubscribed,1);
});

test('Retry reconnects the same user and recovers on next valid snapshot', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].failed(new Error('network'));
 e.clickRetry();
 assert.equal(e.subscriptions.length,2);
 assert.equal(e.elements.homeJournalRetry.disabled,true);
 assert.equal(e.elements.homeJournalRetry.hidden,false);
 assert.match(e.elements.homeStatsStatus.textContent,/Reconnecting/);
 e.subscriptions[1].success(snapshot([{pl:-10,currency:'USD'},{pl:40,currency:'USD'}]));
 assert.equal(e.elements.homePnl.textContent,'$30.00');
 assert.equal(e.elements.homeJournalRetry.hidden,true);
 assert.equal(e.elements.homeJournalRetry.disabled,false);
});

test('Sign-out clears private figures and hides a previously visible retry', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].success(snapshot([{pl:120,currency:'USD'}]));
 e.subscriptions[0].failed(new Error('offline'));
 e.logout();
 assert.equal(e.elements.homePnl.textContent,'—');
 assert.equal(e.elements.homeTrades.textContent,0);
 assert.equal(e.elements.homeJournalRetry.hidden,true);
 assert.match(e.elements.homeStatsStatus.textContent,/Sign in/);
 e.subscriptions[0].success(snapshot([{pl:300,currency:'USD'}]));
 e.subscriptions[0].failed(new Error('late'));
 assert.equal(e.elements.homePnl.textContent,'—');
 assert.equal(e.elements.homeJournalRetry.hidden,true);
});

test('Callbacks from previous account cannot replace the current account figures', () => {
 const e=setup();
 e.login('account-a');
 e.login('account-b');
 assert.equal(e.subscriptions[0].unsubscribed,1);
 e.subscriptions[1].success(snapshot([{pl:45,currency:'USD'}]));
 e.subscriptions[0].success(snapshot([{pl:9000,currency:'USD'}]));
 e.subscriptions[0].failed(new Error('old'));
 assert.equal(e.elements.homePnl.textContent,'$45.00');
 assert.equal(e.elements.homeJournalRetry.hidden,true);
});

test('Retry never reuses an old user while Firebase account state is changing', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].failed(new Error('offline'));
 e.auth.currentUser = null;
 e.clickRetry();
 assert.equal(e.subscriptions.length,1);
 assert.equal(e.elements.homeJournalRetry.hidden,true);
 assert.match(e.elements.homeStatsStatus.textContent,/Sign in/);
});

test('Synchronous listener setup errors expose the same actionable retry state', () => {
 const e=setup();
 e.throwOnSubscribe(true);
 e.login('account-a');
 assert.equal(e.subscriptions.length,0);
 assert.equal(e.elements.homeJournalRetry.hidden,false);
 assert.match(e.elements.homeStatsStatus.textContent,/Journal sync unavailable/);
 e.throwOnSubscribe(false);
 e.clickRetry();
 assert.equal(e.subscriptions.length,1);
 e.subscriptions[0].success(snapshot([]));
 assert.match(e.elements.homeStatsStatus.textContent,/Record your first trade/);
 assert.equal(e.elements.homeJournalRetry.hidden,true);
});

test('Retry preserves the last verified journal figures through a second outage and replaces them on recovery', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].success(snapshot([{pl:80,currency:'USD'},{pl:-20,currency:'USD'}]));
 e.subscriptions[0].failed(new Error('offline'));
 e.clickRetry();
 assert.equal(e.elements.homePnl.textContent,'$60.00');
 assert.equal(e.elements.homeTrades.textContent,2);
 assert.equal(e.elements.homeWinRate.textContent,'50.0%');
 assert.match(e.elements.homeStatsStatus.textContent,/previously synced figures/);
 e.subscriptions[1].failed(new Error('still offline'));
 assert.equal(e.elements.homePnl.textContent,'$60.00');
 assert.match(e.elements.homeStatsStatus.textContent,/may be out of date/);
 e.clickRetry();
 e.subscriptions[2].success(snapshot([{pl:125,currency:'USD'}]));
 assert.equal(e.elements.homePnl.textContent,'$125.00');
 assert.equal(e.elements.homeTrades.textContent,1);
 assert.equal(e.elements.homeJournalRetry.hidden,true);
});

test('Retry cannot expose another account’s journal while switching users', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].success(snapshot([{pl:200,currency:'USD'}]));
 e.subscriptions[0].failed(new Error('offline'));
 e.clickRetry();
 assert.equal(e.elements.homePnl.textContent,'$200.00');
 e.login('account-b');
 assert.equal(e.elements.homePnl.textContent,'—');
 assert.equal(e.elements.homeTrades.textContent,0);
 e.subscriptions[1].success(snapshot([{pl:9000,currency:'USD'}]));
 e.subscriptions[1].failed(new Error('old user error'));
 assert.equal(e.elements.homePnl.textContent,'—');
 e.subscriptions[2].success(snapshot([{pl:55,currency:'USD'}]));
 assert.equal(e.elements.homePnl.textContent,'$55.00');
 e.logout();
 assert.equal(e.elements.homePnl.textContent,'—');
 assert.equal(e.elements.homeJournalRetry.hidden,true);
});


test('Mixed, partly unlabeled, and wholly unlabeled records never produce a combined currency amount', () => {
 const e=setup();
 e.login('account-a');
 for (const [rows,reason] of [
  [[{pl:100,currency:'USD'},{pl:-100,currency:'JPY'}], /different currencies/],
  [[{pl:100,currency:'USD'},{pl:-100}], /no recorded currency/],
  [[{pl:100},{pnl:'-100',currency:'XXX'}], /no recorded currency/],
  [[{pl:100,currency:' US '},{pnl:-100,currency:' '}], /no recorded currency/]
 ]) {
  e.subscriptions[0].success(snapshot(rows));
  assert.equal(e.elements.homePnl.textContent,'—');
  assert.equal(e.elements.homeTrades.textContent,2);
  assert.equal(e.elements.homeWinRate.textContent,'50.0%');
  assert.match(e.elements.homeStatsStatus.textContent,reason);
  assert.equal(e.elements.homeJournalRetry.hidden,true);
 }
});

test('A single recorded currency formats its own amounts including real zero', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].success(snapshot([{pnl:'-100',currency:' jpy '}]));
 assert.match(e.elements.homePnl.textContent,/^-JPY\s100$/);
 assert.equal(e.elements.homeWinRate.textContent,'0.0%');
 e.subscriptions[0].success(snapshot([{pl:100,currency:'JPY'},{pl:-100,currency:'jpy'}]));
 assert.match(e.elements.homePnl.textContent,/^JPY\s0$/);
 assert.match(e.elements.homeStatsStatus.textContent,/Synced with your saved journal/);
});

test('Missing amounts cannot produce a total or a win rate, even with known currencies', () => {
 const e=setup();
 e.login('account-a');
 e.subscriptions[0].success(snapshot([{pl:100,currency:'USD'},{pl:' ',currency:'USD'}]));
 assert.equal(e.elements.homeTrades.textContent,2);
 assert.equal(e.elements.homePnl.textContent,'—');
 assert.equal(e.elements.homeWinRate.textContent,'—');
 assert.match(e.elements.homeStatsStatus.textContent,/no recorded realized P\/L/);
});

test('Home Journal links to the existing public, hypothetical sample without replacing real Journal actions', () => {
 const card = html.match(/<section class="nr-journal">[\s\S]*?<\/section>/)?.[0];
 assert.ok(card);
 assert.match(card, /href="\/journal">Open journal/);
 assert.match(card, /class="nr-primary" href="\/journal">Review your journal/);
 assert.match(card, /href="\/calculator">Plan a position/);
 assert.match(card, /class="nr-journal-example" href="\/tools\/trading-journal#worked-example">See a sample trade \(no sign-in\)<\/a>/);
 assert.match(html, /\.nr-journal-example\s*\{[^}]*min-height:\s*44px/);
 assert.match(html, /\.nr-journal-example:focus-visible/);

 const guide = fs.readFileSync(path.join(root, 'tools/trading-journal.html'), 'utf8');
 const guideCopy = require('../content/product-guides.cjs').journal;
 const example = guide.match(/<section id="worked-example"[^>]*>[\s\S]*?<\/section>/)?.[0];
 assert.match(example, /Hypothetical data, separate from your account/);
 assert.match(example, /\$75/);
 assert.match(guideCopy.limitations, /worked example without signing in/);
 assert.ok(guide.includes(guideCopy.limitations));
 assert.doesNotMatch(guide, /Guests see an empty journal/);
});
