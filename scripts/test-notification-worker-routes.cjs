'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { cleanText, routeManifest } = require('./url-routing.cjs');
const root = path.resolve(__dirname, '..');
const origin = 'https://www.fynxfinanceworld.com';
const source = fs.readFileSync(path.join(root, 'firebase-messaging-sw.js'), 'utf8');

function worker(code) {
  const handlers = new Map(), notifications = [], opened = [];
  vm.runInNewContext(code, {
    URL,
    self: {
      location: { origin },
      addEventListener: (event, listener) => handlers.set(event, listener),
      registration: { showNotification: async (title, options) => notifications.push({ title, ...options }) }
    },
    clients: { matchAll: async () => [], openWindow: async url => opened.push(url) }
  });
  async function emit(event, payload) {
    let pending;
    handlers.get(event)({ ...payload, waitUntil: promise => { pending = promise; } });
    await pending;
  }
  return { emit, notifications, opened };
}

for (const [variant, code] of [
  ['source', source],
  ['after clean URL generation', cleanText(source, 'firebase-messaging-sw.js', routeManifest(root))]
]) {
  test(`${variant}: newly delivered and previously saved notifications preserve clean and legacy destinations`, async () => {
    const w = worker(code);
    for (const [incoming, expected] of [
      ['/news/article.html?id=story&edition=us&category=finance#sources', '/news/article?id=story&edition=us&category=finance#sources'],
      ['/news/article?id=story&edition=us&category=finance#sources', '/news/article?id=story&edition=us&category=finance#sources'],
      ['/notifications.html?tab=unread#latest', '/notifications?tab=unread#latest'],
      ['/notifications?tab=unread#latest', '/notifications?tab=unread#latest']
    ]) {
      await w.emit('push', { data: { json: () => ({ title: 'FYNX', url: incoming }) } });
      assert.equal(w.notifications.at(-1).data.url, origin + expected);
      let closed = false;
      await w.emit('notificationclick', { notification: { data: { url: incoming }, close: () => { closed = true; } } });
      assert.equal(closed, true);
      assert.equal(w.opened.at(-1), origin + expected);
    }
  });

  test(`${variant}: notification URL normalization preserves the destination allowlist`, async () => {
    const w = worker(code);
    for (const url of [
      'https://publisher.example/news/article.html?id=story',
      '//publisher.example/notifications',
      'javascript:alert(1)',
      '/auth/login.html?returnTo=/news/article',
      '/news/article.html/other',
      '/news/article.html.html',
      '/notifications-untrusted'
    ]) {
      await w.emit('notificationclick', { notification: { data: { url }, close() {} } });
      assert.equal(w.opened.at(-1), origin + '/notifications', url);
    }
  });
}
