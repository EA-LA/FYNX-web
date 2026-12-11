'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'security.html'), 'utf8');
const source = fs.readFileSync(path.join(root, 'assets/js/security-session-list.js'), 'utf8');
const modulePromise = import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

// Small DOM contract stub: records exactly which nodes the renderer creates.
class Node {
  constructor(type, ownerDocument, text = '') {
    this.type = type;
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.value = text;
    this.className = '';
  }
  set textContent(text) {
    this.children = [];
    this.value = String(text);
  }
  get textContent() {
    return this.value + this.children.map(child => child.textContent).join('');
  }
  append(...nodes) {
    for (const node of nodes) this.appendChild(node);
  }
  appendChild(node) {
    if (node.type === 'fragment') {
      this.children.push(...node.children);
    } else {
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    this.value = '';
    this.children = [];
    this.append(...nodes);
  }
}
function createContainer() {
  const created = [];
  const doc = {
    createElement(type) {
      created.push(type);
      return new Node(type, doc);
    },
    createTextNode(value) {
      created.push('#text');
      return new Node('#text', doc, value);
    },
    createDocumentFragment() {
      return new Node('fragment', doc);
    },
  };
  return { container: new Node('root', doc), created };
}

test('Security page imports the protected renderer; raw session metadata never reaches innerHTML', () => {
  assert.match(html, /import\s*\{\s*renderSessionMetadata\s*\}\s*from\s*['"]\.\/assets\/js\/security-session-list\.js['"]/);
  assert.match(html, /renderSessionMetadata\(sessionList,\s*sessions\)/);
  assert.doesNotMatch(html, /sessionList\.innerHTML\s*=/);
  assert.doesNotMatch(source, /\.innerHTML\s*=/);
  assert.match(html, /Could not load active sessions\. Reload to try again\./);
});

test('Untrusted session text is rendered literally, never as an element', async () => {
  const { renderSessionMetadata } = await modulePromise;
  const { container, created } = createContainer();
  const payload = '<img src=x onerror=alert(1)>';
  renderSessionMetadata(container, [{ platform: payload, timezone: '<svg/onload=alert(2)>', status: '<script>bad()</script>' }]);
  assert.deepEqual(created, ['div', 'strong', '#text']);
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].children[0].textContent, payload);
  assert.equal(container.textContent, `${payload} • <svg/onload=alert(2)> • <script>bad()</script>`);
  assert.equal(container.children[0].className, 'security-session-row');
});

test('Rerender replaces old entries and supports multiple sessions', async () => {
  const { renderSessionMetadata } = await modulePromise;
  const { container } = createContainer();
  renderSessionMetadata(container, [{platform:'Mac', timezone:'America/Los_Angeles',status:'active'}, {platform:'iPhone',timezone:'UTC',status:'revoked'}]);
  assert.equal(container.children.length, 2);
  assert.match(container.textContent, /Mac • America\/Los_Angeles • active/);
  assert.match(container.textContent, /iPhone • UTC • revoked/);
  renderSessionMetadata(container, [{ platform:'iPad',timezone:'UTC',status:'active' }]);
  assert.equal(container.children.length, 1);
  assert.doesNotMatch(container.textContent, /Mac|iPhone/);
});

test('Missing, non-string and empty session fields display neutral fallbacks', async () => {
  const { renderSessionMetadata } = await modulePromise;
  const { container } = createContainer();
  renderSessionMetadata(container, [{platform:' ', timezone:null, status:123}, {}]);
  assert.equal(container.textContent, 'Device • UTC • activeDevice • UTC • active');
  renderSessionMetadata(container, []);
  assert.equal(container.textContent, 'No session metadata yet');
  assert.equal(container.children.length, 0);
  renderSessionMetadata(container, null);
  assert.equal(container.textContent, 'No session metadata yet');
  renderSessionMetadata(null, [{platform:'safe'}]);
});


// Exercise the actual inline controller with isolated auth/DOM and deferred request adapters.
function makeSessionHarness(markup = html) {
  const script = markup.match(/<script type="module">\s*import \{ onAuthStateChanged[\s\S]*?<\/script>/)[0]
    .replace(/^<script type="module">\s*|<\/script>$/g, '')
    .replace(/^import .*;\s*$/gm, '');
  const auth = { currentUser: null };
  const passwordButton = {};
  const controls = {
    passwordForm: { querySelector: () => passwordButton, addEventListener() {} },
    resendBtn: {}, logoutCurrentBtn: {},
    logoutAllBtn: { disabled: /id="logoutAllBtn"[^>]*\bdisabled\b/.test(markup) },
    verifyStatus: {}, sessionList: { textContent: 'Loading sessions...' },
    sessionActionStatus: { textContent: '' }
  };
  let listener;
  const calls = [];
  const location = {};
  const adapters = {
    getSessions: async uid => [{ sessionId: uid + '-session', platform: uid }],
    revoke: async () => {},
    logout: async () => {}
  };
  const bindings = {
    ...controls, auth, window: { location },
    document: { getElementById: () => null, body: { classList: { toggle() {} } } },
    createLoginAlertsController: () => ({ setAccount() {} }),
    onAuthStateChanged: (_, callback) => { listener = callback; },
    bootstrapAccount: async () => ({ security: { loginAlerts: true } }),
    getSessionMetadata: uid => adapters.getSessions(uid),
    renderSessionMetadata: (node, sessions) => { node.textContent = sessions.map(s => s.platform).join(', '); },
    revokeAllSessions: (uid, sessionId) => { calls.push(['revoke', uid, sessionId]); return adapters.revoke(); },
    logoutCurrentSession: () => { calls.push(['logout']); return adapters.logout(); },
    mountNotificationBell() {}
  };
  new Function(...Object.keys(bindings), script)(...Object.values(bindings));
  return { ...controls, adapters, calls, location,
    switchTo(uid) {
      auth.currentUser = uid ? { uid, emailVerified: true } : null;
      return listener(auth.currentUser);
    }
  };
}

function sessionGate() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

test('Session controls stay disabled until the current account loads; sign-out clears device metadata', async () => {
  const h = makeSessionHarness();
  assert.equal(h.logoutAllBtn.disabled, true);
  await h.switchTo('alpha');
  assert.equal(h.sessionList.textContent, 'alpha');
  assert.equal(h.logoutAllBtn.disabled, false);
  await h.switchTo(null);
  assert.match(h.sessionList.textContent, /Sign in/);
  assert.equal(h.logoutAllBtn.disabled, true);
  await h.logoutAllBtn.onclick();
  assert.deepEqual(h.calls, []);
});

test('Switching accounts clears the old device list immediately and ignores a delayed prior read', async () => {
  const h = makeSessionHarness();
  await h.switchTo('alpha');
  const old = sessionGate(), next = sessionGate();
  h.adapters.getSessions = uid => uid === 'alpha' ? old.promise : next.promise;
  const reload = h.switchTo('alpha');
  await Promise.resolve();
  const loading = h.switchTo('beta');
  assert.match(h.sessionList.textContent, /Loading/);
  assert.equal(h.logoutAllBtn.disabled, true);
  await h.logoutAllBtn.onclick();
  assert.deepEqual(h.calls, []);
  next.resolve([{ platform: 'beta', sessionId: 'beta-session' }]);
  await loading;
  old.resolve([{ platform: 'alpha', sessionId: 'alpha-session' }]);
  await reload;
  assert.equal(h.sessionList.textContent, 'beta');
  assert.equal(h.logoutAllBtn.disabled, false);
});

test('An outstanding revoke cannot trigger a logout in a newly signed-in account', async () => {
  const h = makeSessionHarness();
  await h.switchTo('alpha');
  const pending = sessionGate();
  h.adapters.revoke = () => pending.promise;
  const action = h.logoutAllBtn.onclick();
  assert.equal(h.logoutAllBtn.disabled, true);
  await h.logoutAllBtn.onclick();
  assert.deepEqual(h.calls, [['revoke', 'alpha', 'alpha-session']]);
  await h.switchTo('beta');
  pending.resolve();
  await action;
  assert.deepEqual(h.calls, [['revoke', 'alpha', 'alpha-session']]);
  assert.equal(h.sessionList.textContent, 'beta');
  assert.equal(h.logoutAllBtn.disabled, false);
  assert.equal(h.location.href, undefined);
});

test('Revoke failures display a retryable error only for the current account', async () => {
  const h = makeSessionHarness();
  await h.switchTo('alpha');
  h.adapters.revoke = async () => { throw Error('offline'); };
  await h.logoutAllBtn.onclick();
  assert.match(h.sessionActionStatus.textContent, /Could not log out/);
  assert.equal(h.logoutAllBtn.disabled, false);
  const pending = sessionGate();
  h.adapters.revoke = () => pending.promise;
  const action = h.logoutAllBtn.onclick();
  await h.switchTo('beta');
  pending.reject(Error('old failure'));
  await action;
  assert.equal(h.sessionActionStatus.textContent, '');
  assert.equal(h.logoutAllBtn.disabled, false);
  assert.equal(h.sessionList.textContent, 'beta');
});

test('Current account logout retains the original revoke and redirect sequence', async () => {
  const h = makeSessionHarness();
  await h.switchTo('alpha');
  await h.logoutAllBtn.onclick();
  assert.deepEqual(h.calls, [['revoke', 'alpha', 'alpha-session'], ['logout']]);
  assert.equal(h.location.href, 'auth/login?reason=all-sessions-revoked');
});

test('Failed session reads leave the destructive action unavailable', async () => {
  const h = makeSessionHarness();
  await h.switchTo('alpha');
  h.adapters.getSessions = async () => { throw Error('offline'); };
  await h.switchTo('beta');
  assert.match(h.sessionList.textContent, /Could not load/);
  assert.equal(h.logoutAllBtn.disabled, true);
  await h.logoutAllBtn.onclick();
  assert.deepEqual(h.calls, []);
});
