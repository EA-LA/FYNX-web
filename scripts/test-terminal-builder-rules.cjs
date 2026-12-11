'use strict';
/* Executes the builder rules in the Firestore emulator.
 * Run: firebase emulators:exec --only firestore --project demo-fynx-builder -- node --test scripts/test-terminal-builder-rules.cjs
 * Do not point this at the production project. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Start the Firestore emulator first. This test must not run against production.');
}

function load(specifier) {
  try { return require(specifier); } catch { return require('/tmp/builder-tools/node_modules/' + specifier); }
}
const { initializeTestEnvironment, assertFails, assertSucceeds } = load('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, deleteDoc, serverTimestamp } = load('firebase/firestore');

const rules = fs.readFileSync(path.join(__dirname, '../backend/rules/firestore.rules'), 'utf8');
const id = 'p1234abcd5678';
const project = {
  name: 'Global Market Intelligence',
  description: 'A private snapshot of the S&P 500, gold, and the dollar.',
  category: 'macro',
  version: 1,
  visibility: 'private',
  authorUid: 'alice',
  main: 'function render(root, FYNX) {\n  return null;\n}\n',
  updatedAt: 1700000000000,
  versions: []
};

let env;
test.before(async () => {
  env = await initializeTestEnvironment({projectId: 'demo-fynx-builder', firestore: {rules}});
});
test.after(async () => { if (env) await env.cleanup(); });

test('firestore rules keep builder projects private to the owner', async () => {
  const aliceDb = env.authenticatedContext('alice').firestore();
  const projectRef = doc(aliceDb, 'users/alice/builderProjects/' + id);
  await assertSucceeds(setDoc(projectRef, project));
  await assertSucceeds(getDoc(projectRef));
  await assertSucceeds(setDoc(projectRef, {...project, version: 2, versions: [{version: 1, savedAt: 10, main: project.main}]}));

  const bobDb = env.authenticatedContext('bob').firestore();
  await assertFails(getDoc(doc(bobDb, 'users/alice/builderProjects/' + id)));
  await assertFails(setDoc(doc(bobDb, 'users/alice/builderProjects/' + id), {...project, authorUid: 'bob'}));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users/alice/builderProjects/' + id)));

  await assertFails(setDoc(projectRef, {...project, visibility: 'public'}));
  await assertFails(setDoc(projectRef, {...project, authorUid: 'bob'}));
  await assertFails(setDoc(projectRef, {...project, category: 'games'}));
  await assertFails(setDoc(projectRef, {...project, apiKey: 'secret-value'}));
  await assertFails(setDoc(projectRef, {...project, description: 'short'}));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/builderProjects/mkts'), project));
  await assertFails(setDoc(projectRef, {...project, versions: [{version: 1, savedAt: 1, main: project.main, apiKey: 'x'}]}));

  const install = doc(aliceDb, 'users/alice/builderInstalls/current');
  await assertSucceeds(setDoc(install, {widgets: [{slot: 'mine-' + id, projectId: id, name: project.name, version: 1, enabled: true}]}));
  await assertFails(getDoc(doc(bobDb, 'users/alice/builderInstalls/current')));
  await assertFails(setDoc(install, {widgets: [{slot: 'mkts', projectId: id, name: 'Markets', version: 1, enabled: true}]}));
  await assertFails(setDoc(install, {widgets: [{slot: 'mine-' + id, projectId: 'pabcdef123456', name: 'Wrong', version: 1, enabled: true}]}));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/builderInstalls/other'), {widgets: []}));
  await assertFails(deleteDoc(install));
  const tooMany = Array.from({length: 13}, (_, index) => {
    const projectId = 'p' + String(index).padStart(8, '0');
    return {slot: 'mine-' + projectId, projectId, name: 'Tool', version: 1, enabled: true};
  });
  await assertFails(setDoc(install, {widgets: tooMany}));

  const admin = env.authenticatedContext('root', {admin: true}).firestore();
  await assertSucceeds(getDoc(doc(admin, 'users/alice/builderProjects/' + id)));
  await assertSucceeds(getDoc(projectRef));
});

test('create, save, reload, install, and remove stay inside the owner account', async () => {
  const core = require('../assets/js/terminal/builder-core.js');
  const created = core.validateProject({
    name: 'Global Market Intelligence',
    description: 'A private snapshot of the S&P 500, gold, and the dollar.',
    category: 'macro',
    main: core.TEMPLATE
  });
  assert.equal(created.ok, true);
  const id = 'p9876workflow1';
  const saved = core.withVersion(null, created.project);
  saved.authorUid = 'alice';
  saved.updatedAt = 1700000001000;
  const alice = env.authenticatedContext('alice').firestore();
  const bob = env.authenticatedContext('bob').firestore();
  const projectRef = doc(alice, 'users/alice/builderProjects/' + id);
  await assertSucceeds(setDoc(projectRef, saved));
  const reloaded = await assertSucceeds(getDoc(doc(env.authenticatedContext('alice').firestore(), 'users/alice/builderProjects/' + id)));
  assert.equal(reloaded.exists(), true);
  const view = core.accountView('alice', [{id, ...reloaded.data()}], []);
  assert.equal(view.projects.length, 1);
  assert.equal(view.projects[0].main.includes('function render'), true);
  assert.equal(view.projects[0].visibility, 'private');
  await assertFails(getDoc(doc(bob, 'users/alice/builderProjects/' + id)));

  const slot = core.slotFor(id);
  const widgets = core.sanitizeWidgets([{slot, projectId: id, name: saved.name, version: saved.version, enabled: true}]);
  assert.equal(widgets.length, 1);
  const installRef = doc(env.authenticatedContext('alice').firestore(), 'users/alice/builderInstalls/current');
  await assertSucceeds(setDoc(installRef, {widgets}));
  const installed = core.accountView('alice', [{id, ...reloaded.data()}], widgets);
  assert.equal(installed.installs.length, 1);
  assert.equal(installed.installs[0].slot, slot);
  await assertSucceeds(setDoc(installRef, {widgets: []}));
  const removed = await assertSucceeds(getDoc(installRef));
  assert.deepEqual(removed.data().widgets, []);
  await assertFails(deleteDoc(installRef));
  await assertFails(getDoc(doc(bob, 'users/alice/builderInstalls/current')));

  await assertSucceeds(setDoc(doc(alice, 'users/alice/notifications/n1'), {text: 'desk still saves'}));
  await assertFails(getDoc(doc(bob, 'users/alice/notifications/n1')));
  await assertSucceeds(setDoc(doc(alice, 'users/alice/trades/t1'), {symbol: 'SPY', pl: 1.5}));
  await assertFails(setDoc(doc(bob, 'users/alice/trades/t2'), {symbol: 'SPY', pl: 1}));
});

test('email/password accounts must verify their email before writing their data', async () => {
  const unverified = env.authenticatedContext('carol', {email: 'carol@fynx.test', email_verified: false, firebase: {sign_in_provider: 'password'}}).firestore();
  await assertFails(setDoc(doc(unverified, 'users/carol/builderProjects/' + id), {...project, authorUid: 'carol'}));
  await assertFails(setDoc(doc(unverified, 'users/carol/trades/t1'), {symbol: 'EURUSD', pl: 12}));
  await assertFails(setDoc(doc(unverified, 'communityVotes/2026-12-03/votes/carol'), {side: 'bull', at: serverTimestamp()}));
  const verified = env.authenticatedContext('carol', {email: 'carol@fynx.test', email_verified: true, firebase: {sign_in_provider: 'password'}}).firestore();
  await assertSucceeds(setDoc(doc(verified, 'users/carol/builderProjects/' + id), {...project, authorUid: 'carol'}));
  const google = env.authenticatedContext('dave', {email: 'dave@fynx.test', firebase: {sign_in_provider: 'google.com'}}).firestore();
  await assertSucceeds(setDoc(doc(google, 'users/dave/builderProjects/' + id), {...project, authorUid: 'dave'}));
});

test('community votes for other markets are one owner-written vote per market per day', async () => {
  const {serverTimestamp} = load('firebase/firestore');
  const erin = env.authenticatedContext('erin', {email: 'erin@fynx.test', firebase: {sign_in_provider: 'google.com'}}).firestore();
  const frank = env.authenticatedContext('frank', {email: 'frank@fynx.test', firebase: {sign_in_provider: 'google.com'}}).firestore();
  await assertSucceeds(setDoc(doc(erin, 'communityVotes/2026-12-10/markets/btc/votes/erin'), {side: 'bull', at: serverTimestamp()}));
  await assertSucceeds(setDoc(doc(erin, 'communityVotes/2026-12-10/markets/eurusd/votes/erin'), {side: 'bear', at: serverTimestamp()}));
  await assertSucceeds(getDoc(doc(frank, 'communityVotes/2026-12-10/markets/btc/votes/erin')));
  await assertFails(setDoc(doc(frank, 'communityVotes/2026-12-10/markets/btc/votes/erin'), {side: 'bear', at: serverTimestamp()}));
  await assertFails(setDoc(doc(erin, 'communityVotes/2026-12-10/markets/BTC USD/votes/erin'), {side: 'bull', at: serverTimestamp()}));
  await assertFails(setDoc(doc(erin, 'communityVotes/2026-12-10/markets/btc/votes/erin'), {side: 'sideways', at: serverTimestamp()}));
  await assertFails(setDoc(doc(erin, 'communityVotes/2026-12-10/markets/btc/votes/erin'), {side: 'bull', at: serverTimestamp(), weight: 5}));
});

test('other-market voting requires a verified owner and anonymous readers remain denied', async () => {
  const uid = 'vote-verification';
  const claims = {email: 'vote-verification@fynx.test', firebase: {sign_in_provider: 'password'}};
  const unverified = env.authenticatedContext(uid, {...claims, email_verified: false}).firestore();
  const verified = env.authenticatedContext(uid, {...claims, email_verified: true}).firestore();
  const anonymous = env.unauthenticatedContext().firestore();
  const votePath = 'communityVotes/2026-12-10/markets/btc/votes/' + uid;
  // Valid server timestamps isolate the authorization result from timestamp validation.
  await assertFails(setDoc(doc(unverified, votePath), {side: 'bull', at: serverTimestamp()}));
  await assertFails(setDoc(doc(anonymous, votePath), {side: 'bull', at: serverTimestamp()}));
  await assertSucceeds(setDoc(doc(verified, votePath), {side: 'bull', at: serverTimestamp()}));
  await assertFails(setDoc(doc(unverified, votePath), {side: 'bear', at: serverTimestamp()}));
  await assertFails(getDoc(doc(anonymous, votePath)));
  assert.equal((await assertSucceeds(getDoc(doc(verified, votePath)))).data().side, 'bull');
});

test('other-market vote updates require server time and only the owner can delete', async () => {
  const owner = env.authenticatedContext('vote-owner', {email: 'vote-owner@fynx.test', firebase: {sign_in_provider: 'google.com'}}).firestore();
  const other = env.authenticatedContext('vote-other', {email: 'vote-other@fynx.test', firebase: {sign_in_provider: 'google.com'}}).firestore();
  const votePath = 'communityVotes/2026-12-10/markets/eurusd/votes/vote-owner';
  const ref = doc(owner, votePath);
  await assertSucceeds(setDoc(ref, {side: 'bull', at: serverTimestamp()}));
  await assertSucceeds(setDoc(ref, {side: 'bear', at: serverTimestamp()}));
  assert.equal((await assertSucceeds(getDoc(ref))).data().side, 'bear');
  await assertFails(setDoc(ref, {side: 'bull'}));
  await assertFails(setDoc(ref, {side: 'bull', at: new Date('2000-01-01T00:00:00Z')}));
  await assertFails(setDoc(ref, {side: 'bull', at: new Date('2100-01-01T00:00:00Z')}));
  await assertFails(deleteDoc(doc(other, votePath)));
  assert.equal((await assertSucceeds(getDoc(ref))).data().side, 'bear', 'Rejected writes must preserve the saved vote');
  await assertSucceeds(deleteDoc(ref));
  assert.equal((await assertSucceeds(getDoc(ref))).exists(), false);
});
