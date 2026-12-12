'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'assets/js/fx-desks.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'video.html'), 'utf8');
const clip = (id, title) => ({id, title, publishedAt:new Date().toISOString(), publisher:'Publisher'});
const replay = clip('AbCdEfGhIj1', 'Closing markets replay');
const stream = {...clip('AbCdEfGhIj2', 'Morning markets'), live:true};
const story = clip('AbCdEfGhIj3', 'Latest earnings');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup(t, {age = 0, url = '/video', fail = false} = {}) {
  const dom = new JSDOM(html, {url:'https://example.vercel.app'+url, runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  t.after(() => w.close());
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  let finishLive, unavailable = fail;
  const live = new Promise(resolve => { finishLive = resolve; });
  w.FynxTV = {load: kind => kind === 'live' ? live : Promise.resolve(null)};
  w.fetch = async () => ({ok:!unavailable, json:async () => ({items:[story]})});
  w.eval(script);
  await tick();
  return {w, doc, recover:() => {unavailable = false;}, finish:() => finishLive(fail ? null : {
    fetchedAt:new Date(Date.now()-age).toISOString(), items:[stream], broadcasts:[replay]
  })};
}

test('a slow live feed leaves the library usable, preserves the selected filter and keeps replays outside Live', async t => {
  const {doc, finish} = await setup(t);
  assert.equal(doc.querySelector('.fxv-hero-title').textContent, story.title);
  assert.equal(doc.querySelector('.fxv-hero iframe'), null);
  const live = [...doc.querySelectorAll('.fxv-chip')].find(b => b.textContent === 'Live');
  live.click(); finish(); await tick();
  const cards = () => [...doc.querySelectorAll('[data-video-results] .fxv-title')].map(n => n.textContent);
  assert.deepEqual(cards(), [stream.title]);
  assert.equal(doc.querySelector('section[aria-label="Latest broadcasts"] .fxv-title').textContent, replay.title);
  const search = doc.querySelector('#video-search'); search.value = 'unmatched';
  search.form.dispatchEvent(new doc.defaultView.Event('submit', {cancelable:true}));
  assert.deepEqual(cards(), []);
});

test('stale live flags expire, shared video metadata resolves, and Watch later responds to changes in another tab', async t => {
  const {doc, w, finish} = await setup(t, {age:86400000, url:'/video?v='+replay.id});
  finish(); await tick();
  assert.equal(doc.querySelector('section[aria-label="Live now"]'), null);
  assert.equal(doc.querySelector('dialog .fxv-info h2').textContent, replay.title);
  assert.equal(doc.querySelectorAll('.fxv-stage iframe').length, 1);
  doc.querySelector('.fxv-actions button[aria-pressed]').click();
  assert.equal(JSON.parse(w.localStorage.getItem('fynx_video_watch_later_v1'))[0].id, replay.id);
  doc.querySelector('.fxv-close').click();
  assert.equal(doc.querySelector('.fxv-stage iframe'), null);
  [...doc.querySelectorAll('.fxv-chip')].find(b => b.textContent === 'Watch later').click();
  assert.equal(doc.querySelector('[data-video-results] .fxv-title').textContent, replay.title);
  w.localStorage.removeItem('fynx_video_watch_later_v1');
  w.dispatchEvent(new w.StorageEvent('storage', {key:'fynx_video_watch_later_v1'}));
  assert.equal(doc.querySelector('[data-video-results] .fxv-card'), null);
});

test('retry recovers an empty feed without a page reload', async t => {
  const {doc, finish, recover} = await setup(t, {fail:true});
  finish(); await tick();
  const retry = doc.querySelector('[data-video-hero] button');
  assert.equal(retry.textContent, 'Retry video feed');
  recover(); retry.click(); await tick();
  assert.equal(doc.querySelector('.fxv-hero-title').textContent, story.title);
  assert.equal(doc.querySelector('.fxv-hero iframe'), null);
});
