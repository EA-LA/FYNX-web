'use strict';
// Shared sign-in security rules used by the website sign-in pages, the Terminal gate and the verify page.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const store = new Map();
global.localStorage = {getItem:k => store.has(k) ? store.get(k) : null, setItem:(k, v) => store.set(k, String(v)), removeItem:k => store.delete(k)};
global.location = {pathname:'/home.html', search:'', hash:'', origin:'https://www.fynxfinanceworld.com'};
const load = () => import(pathToFileURL(path.join(__dirname, '../assets/js/account-security.js')).href);

test('only unverified email/password accounts need verification', async () => {
  const s = await load();
  assert.equal(s.needsVerification(null), false);
  assert.equal(s.needsVerification({emailVerified:false, isAnonymous:true, providerData:[]}), false);
  assert.equal(s.needsVerification({emailVerified:false, providerData:[{providerId:'google.com'}]}), false);
  assert.equal(s.needsVerification({emailVerified:true, providerData:[{providerId:'password'}]}), false);
  assert.equal(s.needsVerification({emailVerified:false, providerData:[{providerId:'password'}]}), true);
});

test('throwaway and malformed emails are refused at sign-up', async () => {
  const s = await load();
  assert.match(s.emailProblem('not-an-email'), /full email/);
  assert.match(s.emailProblem('x@mailinator.com'), /permanent email/);
  assert.match(s.emailProblem('x@eu.yopmail.com'), /permanent email/);
  assert.equal(s.emailProblem('trader@gmail.com'), '');
});

test('passwords need length, variety and must not be common or built from the email', async () => {
  const s = await load();
  assert.match(s.passwordProblem('Short1!'), /10 characters/);
  assert.match(s.passwordProblem('alllowercaseletters'), /three of/);
  assert.match(s.passwordProblem('Password123'), /common|three of/);
  assert.match(s.passwordProblem('Elhamtrader2026', 'elhamtrader@gmail.com'), /email name/);
  assert.match(s.passwordProblem('Aaaaaa1!xyz'), /repeating/);
  assert.equal(s.passwordProblem('Blue-Harbor-77', 'trader@gmail.com'), '');
});

test('five wrong passwords lock the form for a growing time, and success clears it', async () => {
  const s = await load();
  s.clearFailedSignIns();
  for (let i = 0; i < 4; i++) s.noteFailedSignIn();
  assert.equal(s.lockedSeconds(), 0);
  s.noteFailedSignIn();
  assert.ok(s.lockedSeconds() > 20 && s.lockedSeconds() <= 30);
  s.noteFailedSignIn();
  assert.ok(s.lockedSeconds() > 50);
  s.clearFailedSignIns();
  assert.equal(s.lockedSeconds(), 0);
});

test('verification emails are limited to one a minute and the verify link keeps a safe return path', async () => {
  const s = await load();
  let sent = 0;
  const api = {sendEmailVerification:async () => { sent++; }};
  assert.equal((await s.sendVerification(api, {uid:'u1'}, 'https://x/auth/verify.html')).sent, true);
  const again = await s.sendVerification(api, {uid:'u1'}, 'https://x/auth/verify.html');
  assert.equal(again.sent, false); assert.ok(again.wait > 50); assert.equal(sent, 1);
  assert.equal(s.verifyUrl('/terminal.html'), '/auth/verify.html?returnTo=%2Fterminal.html');
  assert.equal(s.verifyUrl('//evil.example/x'), '/auth/verify.html');
  assert.equal(s.verifyUrl('/auth/login.html'), '/auth/verify.html');
  assert.equal(s.exemptPath('/auth/verify.html'), true);
  assert.equal(s.exemptPath('/journal.html'), false);
});
