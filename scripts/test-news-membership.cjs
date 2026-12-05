'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), { JSDOM } = require('jsdom');
const { create, normalizeArticle, saveRequest, entitled, DRAFT_KEY } = require('../assets/js/news-membership.js');
const { PLANS } = require('../backend/consumer-core.cjs');
const article = { title: 'Rates and the next session', source: 'Federal Reserve', url: 'https://www.federalreserve.gov/newsevents.htm', publishedAt: '2026-10-20T10:00:00Z' };
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
function harness(options = {}) {
  const dom = new JSDOM('<!doctype html><button id="start">Save research</button>', { url: 'https://www.fynxfinanceworld.com/news/news.html' + (options.query || '') });
  const win = dom.window, calls = []; win.crypto.randomUUID = require('node:crypto').randomUUID; let user = options.user ? { uid: 'owner' } : null, listener, loads = 0;
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  if (options.fastTimeout) { const timer = win.setTimeout.bind(win); win.setTimeout = (fn, ms) => timer(fn, ms === 8500 ? 5 : ms); }
  if (options.draft) win.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(options.draft));
  const services = async () => { loads++; return { getUser: () => user, onAccountChange: fn => { listener = fn; }, call: async data => {
    calls.push(data); if (options.call) { const result = await options.call(data); if (result !== undefined) return result; }
    if (data.action === 'status') return { mode: 'live', features: { researchNotesVersion: 1 }, tier: options.tier || null, plans: PLANS, billingUnavailable: !!options.unavailable };
    return { saved: true, id: 'saved-note' };
  } }; };
  const api = create({ window: win, services });
  return { api, win, doc: win.document, calls, loads: () => loads, changeUser: next => { user = next; listener?.(next); }, open: () => api.saveResearch(article),
    submit: () => win.document.querySelector('form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })), close: () => win.close() };
}
test('initial public rendering never imports account services', async () => {
  const h = harness(); await tick(); assert.equal(h.loads(), 0); assert.equal(h.calls.length, 0); assert.equal(h.doc.querySelector('dialog'), null); h.close();
});
test('guests can read the source and see honest monthly web membership pricing', async () => {
  const h = harness(); await h.open(); assert.equal(h.calls.length, 0);
  assert.match(h.doc.querySelector('.news-member-primary').textContent, /5.99\/month/);
  assert.match(h.doc.body.textContent, /Publisher subscriptions are separate/);
  assert.match(h.doc.body.textContent, /not automatically interchangeable/);
  assert.equal(h.doc.querySelector('.news-member-free').href, article.url);
  assert.equal(h.doc.querySelector('button[form]'), null); h.close();
});
test('server-verified Essential access saves original citation and notes to the current account', async () => {
  const h = harness({ user: true, tier: 'starter' }); await h.open();
  h.doc.querySelector('[name="notes"]').value = 'Watch the release, not a price forecast.';
  h.submit(); await tick(); const payload = h.calls.find(x => x.action === 'save');
  assert.equal(payload.accountUid, 'owner'); assert.equal(payload.product, 'watchlist');
  assert.match(payload.requestId, /^[\da-f-]{36}$/i); assert.deepEqual(payload.input.symbols, ['MARKET NEWS']);
  assert.match(payload.input.notes, /https:\/\/www.federalreserve.gov\/newsevents.htm/);
  assert.match(payload.input.notes, /2026-10-20/); assert.match(payload.input.notes, /Watch the release/);
  assert.match(h.doc.querySelector('[role="status"]').textContent, /Saved to your account/); assert.equal(h.win.sessionStorage.getItem(DRAFT_KEY), null); h.close();
});
test('checkout flags and local status cannot grant access', async () => {
  const h = harness({ user: true, query: '?checkout=complete&paid=true&tier=pro' }); h.win.localStorage.setItem('isPro', 'true'); await h.open();
  assert.equal(h.doc.querySelector('button[form]'), null); h.submit(); await tick(); assert.equal(h.calls.some(c => c.action === 'save'), false); h.close();
});
test('unavailable provider verification leaves access locked and source reading available', async () => {
  const h = harness({ user: true, tier: 'pro', unavailable: true }); await h.open();
  assert.equal(h.doc.querySelector('button[form]'), null); assert.match(h.doc.body.textContent, /Retry membership check/); assert.equal(h.doc.querySelector('.news-member-free').href, article.url); h.close();
});
test('slow account service stops waiting and offers recovery without blocking public coverage', async () => {
  const h = harness({ user: true, fastTimeout: true, call: data => data.action === 'status' ? new Promise(() => {}) : undefined });
  await h.open(); assert.match(h.doc.querySelector('[role="status"]').textContent, /taking too long/); assert.equal(h.doc.querySelector('button[form]'), null); assert.equal(h.doc.querySelector('.news-member-free').href, article.url); h.close();
});
test('late membership response cannot restore access after the account changes', async () => {
  let resolve; const h = harness({ user: true, call: data => data.action === 'status' ? new Promise(r => { resolve = r; }) : undefined });
  const pending = h.open(); await tick(); h.doc.querySelector('[name="notes"]').value='Private note'; h.doc.querySelector('[name="labels"]').value='PRIVATE LABEL'; h.changeUser({ uid: 'other' }); resolve({ mode: 'live', tier: 'pro', plans: PLANS }); await pending;
  assert.equal(h.doc.querySelector('button[form]'), null); assert.match(h.doc.querySelector('[role="status"]').textContent, /account changed/); assert.equal(h.doc.querySelector('[name="notes"]').value,''); assert.equal(h.doc.querySelector('[name="labels"]').value,'Market news'); h.close();
});
test('closing during a request discards a late response and restores focus', async () => {
  let resolve; const h = harness({ user: true, call: data => data.action === 'status' ? new Promise(r => { resolve = r; }) : undefined });
  h.doc.getElementById('start').focus(); const pending = h.open(); await tick(); h.doc.querySelector('.news-member-close').click(); resolve({ mode: 'live', tier: 'pro', plans: PLANS }); await pending;
  assert.equal(h.doc.querySelector('dialog').open, false); assert.equal(h.doc.activeElement.id, 'start'); assert.equal(h.doc.querySelector('button[form]'), null); h.close();
});
test('failed save retry uses the same request ID and preserves the draft', async () => {
  let attempts = 0; const h = harness({ user: true, tier: 'starter', call: data => { if (data.action === 'save' && attempts++ === 0) throw Error('Connection interrupted'); } });
  await h.open(); h.doc.querySelector('[name="notes"]').value = 'My thesis'; h.submit(); await tick();
  assert.match(h.doc.querySelector('[role="status"]').textContent, /Connection interrupted/);
  assert.equal(JSON.parse(h.win.sessionStorage.getItem(DRAFT_KEY)).ownerUid, 'owner'); h.submit(); await tick();
  const saves = h.calls.filter(x => x.action === 'save'); assert.equal(saves.length, 2); assert.equal(saves[0].requestId, saves[1].requestId); h.close();
});
test('plan navigation preserves a tab draft and binds an anonymous draft after sign-in', async () => {
  const h = harness(); await h.open(); h.doc.querySelector('[name="notes"]').value = 'Private draft';
  const link = h.doc.querySelector('.news-member-primary'); link.onclick(); const draft = JSON.parse(h.win.sessionStorage.getItem(DRAFT_KEY));
  assert.equal(draft.notes, 'Private draft'); assert.equal(draft.ownerUid, null); assert.equal(draft.claimOnSignIn, true); h.close();
  const next = harness({ user: true, tier: 'starter', query: '?resumeResearch=1', draft }); await tick(); await tick();
  assert.equal(next.doc.querySelector('[name="notes"]').value, 'Private draft'); assert.equal(JSON.parse(next.win.sessionStorage.getItem(DRAFT_KEY)).ownerUid, 'owner'); next.close();
});
test('a different signed-in account cannot recover another account draft', async () => {
  const h = harness({ user: true, query: '?resumeResearch=1', draft: { article, notes: 'Other private note', labels: 'AAPL', ownerUid: 'other', createdAt: Date.now(), returnPath: '/news.html' } });
  await tick(); await tick(); assert.equal(h.doc.querySelector('dialog'), null); assert.equal(h.win.sessionStorage.getItem(DRAFT_KEY), null); h.close();
});
test('unsafe URLs and oversized notes are rejected and source titles never become HTML', async () => {
  for (const url of ['javascript:alert(1)', 'http://example.com', 'https://user:password@example.com']) assert.throws(() => normalizeArticle({ ...article, url }));
  assert.throws(() => saveRequest(normalizeArticle(article), '', '', 'owner', 'id'), /labels/);
  assert.throws(() => saveRequest(normalizeArticle(article), 'AAPL', 'x'.repeat(2001), 'owner', 'id'), /Shorten/);
  assert.equal(entitled({ mode: 'test', tier: 'pro', plans: PLANS }), false);
  const h = harness(); await h.api.saveResearch({ ...article, title: '<img src=x onerror=alert(1)>' }); assert.equal(h.doc.querySelector('img'), null); h.close();
});


test('revoked membership on save locks the dialog until membership is checked again',async()=>{
 const h=harness({user:true,tier:'starter',call:data=>{if(data.action==='save')throw Object.assign(Error('Membership ended'),{code:'functions/permission-denied'});}});
 await h.open();h.submit();await tick();assert.equal(h.doc.querySelector('button[form]'),null);assert.match(h.doc.body.textContent,/Retry membership check/);h.close();
});


test('an older server cannot enable new research-save promises',async()=>{
 const h=harness({user:true,tier:'starter',call:data=>data.action==='status'?{mode:'live',tier:'starter',plans:PLANS}:undefined});
 await h.open();assert.equal(h.doc.querySelector('button[form]'),null);assert.match(h.doc.querySelector('[role="status"]').textContent,/being updated/);h.close();
});

test('paid note budget matches the existing citation limit and preserves the draft on overflow', async () => {
  const h = harness({ user: true, tier: 'starter' });
  const long = { title: 'T'.repeat(300), source: 'S'.repeat(100), publishedAt: article.publishedAt, url: 'https://example.invalid/' + 'a'.repeat(1176) };
  const normalized = normalizeArticle(long);
  const citation = [normalized.title, 'Source: ' + normalized.source, 'Published: ' + normalized.publishedAt, normalized.url].join('\n');
  const limit = 2000 - citation.length - 9;
  try {
    assert.ok(limit > 0 && limit < 1000);
    await h.api.saveResearch(long);
    const field = h.doc.querySelector('[name="notes"]');
    const budget = h.doc.getElementById('newsMembershipNoteBudget');
    const type = value => { field.value = value; field.dispatchEvent(new h.win.Event('input', { bubbles: true })); };
    assert.equal(field.getAttribute('aria-describedby'), budget.id);
    assert.match(budget.textContent, new RegExp('With the source: ' + limit + ' characters left when saving'));
    const units = '🙂'.repeat(Math.floor(limit / 2)) + 'x'.repeat(limit % 2);
    const draft = '  ' + units + 'x  ';
    type(draft);
    assert.match(budget.textContent, /Saving with the source: shorten by 1 character/);
    h.submit(); await tick();
    assert.equal(h.calls.filter(c => c.action === 'save').length, 0);
    assert.equal(field.value, draft, 'do not cut a pasted or restored note');
    assert.match(h.doc.querySelector('[role="status"]').textContent, new RegExp('Shorten your note to ' + limit));
    type('  ' + units + '  ');
    assert.match(budget.textContent, /With the source: 0 characters left when saving/);
    h.submit(); await tick();
    const save = h.calls.find(c => c.action === 'save');
    assert.deepEqual(save, { action: 'save', accountUid: 'owner', requestId: save.requestId, product: 'watchlist',
      name: normalized.title.slice(0, 100), input: { symbols: ['MARKET NEWS'], notes: citation + '\n\nNote: ' + units } });
    assert.match(h.doc.querySelector('[role="status"]').textContent, /Saved to your account/);
    assert.equal(h.doc.getElementById('newsMembershipNoteBudget'), null, 'save completion no longer offers editing guidance');
  } finally { h.close(); }
});

test('paid note budget respects the existing short-source editor cap and disappears on account change', async () => {
  const h = harness({ user: true, tier: 'starter' });
  try {
    await h.open();
    assert.match(h.doc.getElementById('newsMembershipNoteBudget').textContent, /^Editor: 1000 characters left/);
    assert.equal(h.doc.querySelector('[name="notes"]').maxLength, 1000);
    h.changeUser({ uid: 'another' });
    assert.equal(h.doc.getElementById('newsMembershipNoteBudget'), null);
    assert.equal(h.doc.querySelector('[name="notes"]').hasAttribute('aria-describedby'), false);
    assert.equal(h.calls.filter(c => c.action === 'save').length, 0);
  } finally { h.close(); }
});

test('restored notes get the current citation budget only after paid verification', async () => {
  const draft = { article, notes: '  recovered  ', labels: 'AAPL', ownerUid: 'owner', createdAt: Date.now(), returnPath: '/news.html' };
  for (const options of [{}, {user: true}, {user: true, tier: 'starter'}]) {
    const paid = options.tier === 'starter';
    const h = harness({ ...options, ...(paid ? { query: '?resumeResearch=1', draft } : {}) });
    try {
      if (paid) { await tick(); await tick(); } else await h.open();
      const budget = h.doc.getElementById('newsMembershipNoteBudget');
      if (paid) {
        assert.equal(h.doc.querySelector('[name="notes"]').value, draft.notes);
        assert.match(budget.textContent, /^Editor: 987 characters left/);
      } else {
        assert.equal(budget, null);
        assert.equal(h.doc.querySelector('[name="notes"]').hasAttribute('aria-describedby'), false);
        assert.equal(h.doc.querySelector('.news-member-free').href, article.url);
      }
      assert.equal(h.calls.filter(c => c.action === 'save').length, 0);
    } finally { h.close(); }
  }
});

test('paid note guidance counts raw spaces but preserves a longer restored draft that still fits with its source', async () => {
  const typed = harness({ user: true, tier: 'starter' });
  try {
    await typed.open();
    const field = typed.doc.querySelector('[name="notes"]');
    field.value = 'a'.repeat(999) + ' ';
    field.dispatchEvent(new typed.win.Event('input', { bubbles: true }));
    const budget = typed.doc.getElementById('newsMembershipNoteBudget');
    assert.match(budget.textContent, /^Editor: 0 characters left/);
    assert.match(budget.textContent, /With the source: \d+ characters left when saving/);
    assert.equal(field.value.length, 1000);
  } finally { typed.close(); }

  const notes = 'r'.repeat(1001);
  const draft = { article, notes, labels: 'AAPL', ownerUid: 'owner', createdAt: Date.now(), returnPath: '/news.html' };
  const recovered = harness({ user: true, tier: 'starter', query: '?resumeResearch=1', draft });
  try {
    await tick(); await tick();
    assert.equal(recovered.doc.querySelector('[name="notes"]').value, notes);
    const budget = recovered.doc.getElementById('newsMembershipNoteBudget');
    assert.match(budget.textContent, /^Editor: 1 character over the typing limit\. Existing text is kept\./);
    assert.match(budget.textContent, /With the source: \d+ characters left when saving/);
    assert.doesNotMatch(budget.textContent, /shorten/);
    recovered.submit(); await tick();
    const saves = recovered.calls.filter(c => c.action === 'save');
    assert.equal(saves.length, 1);
    assert.ok(saves[0].input.notes.endsWith('\n\nNote: ' + notes));
  } finally { recovered.close(); }
});

test('paid note save keeps keyboard focus and blocks duplicates while pending', async () => {
  for (const moveFocus of [false, true]) {
    let failSave;
    const h = harness({ user: true, tier: 'starter', call: data => {
      if (data.action === 'save' && !failSave) return new Promise((_, reject) => { failSave = reject; });
    } });
    try {
      await h.open();
      const note = h.doc.querySelector('[name="notes"]');
      note.value = 'Synthetic thesis';
      const save = h.doc.querySelector('button[form="newsMembershipForm"]');
      save.focus();
      h.submit(); await tick();
      assert.equal(h.doc.activeElement, save);
      assert.equal(save.getAttribute('aria-disabled'), 'true');
      h.submit(); await tick();
      assert.equal(h.calls.filter(x => x.action === 'save').length, 1);
      if (moveFocus) note.focus();
      failSave(Error('Temporary interruption')); await tick();
      assert.equal(h.doc.querySelector('button[form="newsMembershipForm"]'), save);
      assert.equal(h.doc.activeElement, moveFocus ? note : save);
      assert.equal(save.hasAttribute('aria-disabled'), false);
      assert.equal(note.value, 'Synthetic thesis');
      assert.match(h.doc.querySelector('[role="status"]').textContent, /Temporary interruption/);
      h.submit(); await tick();
      const saves = h.calls.filter(x => x.action === 'save');
      assert.equal(saves.length, 2);
      assert.equal(saves[0].requestId, saves[1].requestId);
      assert.deepEqual(saves[0].input, saves[1].input);
    } finally { h.close(); }
  }
});

test('paid research save does not mistake edits during a pending request for the saved version', async () => {
  let confirmFirst;
  const h = harness({ user: true, tier: 'starter', call: data => {
    if (data.action === 'save' && !confirmFirst) return new Promise(resolve => { confirmFirst = resolve; });
  } });
  try {
    await h.open();
    const note = h.doc.querySelector('[name="notes"]'), labels = h.doc.querySelector('[name="labels"]');
    const save = h.doc.querySelector('button[form="newsMembershipForm"]');
    const input = (field, value) => { field.value = value; field.dispatchEvent(new h.win.Event('input', { bubbles: true })); };
    const draft = () => JSON.parse(h.win.sessionStorage.getItem(DRAFT_KEY));
    const saves = () => h.calls.filter(x => x.action === 'save');
    input(note, 'Submitted note');
    h.submit(); await tick();
    input(note, 'A later edit');
    input(labels, 'EURUSD');
    note.focus();
    assert.equal(draft().notes, 'A later edit');
    assert.equal(draft().labels, 'EURUSD');
    confirmFirst({ saved: true, id: 'first' }); await tick();
    assert.equal(h.doc.querySelector('button[form="newsMembershipForm"]'), save);
    assert.equal(save.hasAttribute('aria-disabled'), false);
    assert.equal(h.doc.activeElement, note);
    assert.match(h.doc.querySelector('[role="status"]').textContent, /submitted version was saved.*newer edits are still unsaved.*separate research entry/);
    assert.equal(draft().notes, 'A later edit');
    assert.equal(saves().length, 1);
    assert.match(saves()[0].input.notes, /Submitted note$/);
    h.submit(); await tick();
    assert.equal(saves().length, 2);
    assert.notEqual(saves()[0].requestId, saves()[1].requestId);
    assert.match(saves()[1].input.notes, /A later edit$/);
    assert.deepEqual(saves()[1].input.symbols, ['EURUSD']);
    assert.equal(draft(), null);
  } finally { h.close(); }
});

const bookmarkDraft = (overrides = {}) => ({ article, ownerUid: 'owner', requestId: 'original-request', notes: 'Verify the source before London.',
  labels: 'EURUSD, rates', createdAt: Date.now(), returnPath: '/news.html', ...overrides });
const bookmarkPaid = { mode: 'live', tier: 'starter', plans: PLANS, features: { researchNotesVersion: 1 } };
test('paid bookmark reopen restores only after verification and retries with the original citation and request ID', async () => {
  let verify;
  const draft = bookmarkDraft();
  const h = harness({ user: true, draft, call: data => data.action === 'status' ? new Promise(resolve => { verify = resolve; }) : undefined });
  try {
    h.doc.getElementById('start').focus();
    const opened = h.api.saveResearch({ ...article, title: 'Updated story title', source: 'New attribution' });
    await tick();
    const note = h.doc.querySelector('[name="notes"]');
    assert.equal(note.value, '');
    assert.equal(h.doc.querySelector('button[form]'), null);
    verify(bookmarkPaid); await opened;
    assert.equal(note.value, draft.notes);
    assert.equal(h.doc.querySelector('[name="labels"]').value, draft.labels);
    assert.equal(h.doc.querySelector('#newsMembershipSource strong').textContent, article.title);
    assert.match(h.doc.querySelector('[role="status"]').textContent, /Restored the unsaved research draft/);
    assert.equal(h.doc.activeElement, h.doc.querySelector('.news-member-close'));
    assert.deepEqual(h.calls.map(c => c.action), ['status']);
    assert.deepEqual(JSON.parse(h.win.sessionStorage.getItem(DRAFT_KEY)), draft, 'passive restore does not extend expiry');
    h.doc.querySelector('.news-member-close').click();
    assert.equal(h.doc.activeElement.id, 'start');
    const reopened = h.open(); await tick(); verify(bookmarkPaid); await reopened;
    h.submit(); await tick();
    assert.deepEqual(h.calls.at(-1), saveRequest(normalizeArticle(article), draft.labels, draft.notes, 'owner', draft.requestId));
  } finally { h.close(); }
});

for (const scenario of ['retry', 'input before retry', 'input during retry', 'anonymous claim', 'expiry during retry', 'account changes', 'story changes', 'denied', 'guest']) {
  test('bookmark draft restore respects ' + scenario, async () => {
    let resolve, attempts = 0;
    const draft = bookmarkDraft(scenario === 'anonymous claim' ? { ownerUid: null, claimOnSignIn: true } :
      scenario === 'expiry during retry' ? { createdAt: Date.now() - (2 * 60 * 60 * 1000 - 30000) } :
      scenario === 'retry' ? { labels: '' } : {});
    const h = harness({ user: scenario !== 'guest', draft, call: data => {
      if (data.action !== 'status') return;
      if (!attempts++ && /retry|anonymous claim/.test(scenario)) throw Error('Temporary error');
      return new Promise(r => { resolve = r; });
    } });
    const realNow = Date.now;
    try {
      const opened = scenario === 'story changes' ? h.api.saveResearch({ ...article, url: 'https://example.invalid/another-story' }) : h.open();
      await tick();
      const notes = h.doc.querySelector('[name="notes"]');
      const type = () => { notes.focus(); notes.value = 'Newer text'; notes.dispatchEvent(new h.win.Event('input', { bubbles: true })); };
      if (scenario === 'input before retry') type();
      if (/retry|anonymous claim/.test(scenario)) {
        await opened;
        assert.equal(notes.value, scenario === 'input before retry' ? 'Newer text' : '');
        h.doc.querySelector('button.news-member-secondary').click();
        await tick();
      }
      if (scenario === 'guest') {
        await opened;
        assert.equal(notes.value, '');
        assert.equal(h.calls.length, 0);
        assert.equal(h.doc.querySelector('button[form]'), null);
        return;
      }
      if (scenario === 'input during retry') type();
      if (scenario === 'expiry during retry') Date.now = () => realNow() + 60000;
      if (scenario === 'account changes') h.changeUser({ uid: 'different' });
      resolve(scenario === 'denied' ? { ...bookmarkPaid, tier: null } : bookmarkPaid);
      await opened; await tick();
      assert.equal(notes.value, scenario === 'retry' ? draft.notes : scenario.startsWith('input') ? 'Newer text' : '');
      if (scenario === 'retry') assert.equal(h.doc.querySelector('[name="labels"]').value, '', 'intentionally removed labels stay removed');
      if (scenario.startsWith('input')) assert.equal(h.doc.activeElement, notes);
      assert.equal(h.calls.length, /retry|anonymous claim/.test(scenario) ? 2 : 1);
      assert.ok(h.calls.every(c => c.action === 'status'));
      if (scenario === 'denied' || scenario === 'account changes') assert.equal(h.doc.querySelector('button[form]'), null);
    } finally { Date.now = realNow; h.close(); }
  });
}

for (const moveFocus of [false, true]) {
  test('confirmed paid News save ' + (moveFocus ? 'keeps intentionally moved focus' : 'moves focus from removed Save to View saved research'), async () => {
    let confirm;
    const h = harness({ user: true, tier: 'starter', call: data => {
      if (data.action === 'save') return new Promise(resolve => { confirm = resolve; });
    } });
    try {
      const starter = h.doc.getElementById('start');
      starter.focus(); await h.open();
      const save = h.doc.querySelector('button[form]'), note = h.doc.querySelector('[name="notes"]');
      save.focus(); h.submit(); await tick();
      assert.equal(h.doc.activeElement, save);
      if (moveFocus) note.focus();
      confirm({ saved: true, id: 'synthetic' }); await tick();
      const link = h.doc.querySelector('#newsMembershipActions .news-member-primary');
      assert.equal(link.textContent, 'View saved research');
      assert.equal(h.doc.activeElement, moveFocus ? note : link);
      assert.equal(link.getAttribute('href'), '/pro.html?tool=watchlist#workbench');
      assert.deepEqual(h.calls.map(c => c.action), ['status', 'save']);
      h.doc.querySelector('.news-member-close').click();
      assert.equal(h.doc.activeElement, starter);
    } finally { h.close(); }
  });
}

test('confirmed paid News save ignores form submission after the Save action is removed', async () => {
  const h = harness({ user: true, tier: 'pro' });
  try {
    await h.open();
    h.submit(); await tick();
    assert.equal(h.doc.querySelector('button[form]'), null);
    assert.match(h.doc.querySelector('[role="status"]').textContent, /Saved to your account/);
    const labels = h.doc.querySelector('[name="labels"]');
    labels.value = 'EURUSD';
    labels.dispatchEvent(new h.win.Event('input', { bubbles: true }));
    h.submit(); await tick();
    assert.equal(h.calls.filter(call => call.action === 'save').length, 1);
    assert.equal(h.win.sessionStorage.getItem(DRAFT_KEY), null);
    assert.equal(h.doc.querySelector('.news-member-primary').textContent, 'View saved research');
    await h.open();
    assert.ok(h.doc.querySelector('button[form]'));
    h.submit(); await tick();
    assert.equal(h.calls.filter(call => call.action === 'save').length, 2);
  } finally { h.close(); }
});

test('confirmed paid research stays readable but cannot appear editable', async () => {
  let finish;
  const h = harness({ user: true, tier: 'pro', call: data => {
    if (data.action === 'save') return new Promise(resolve => { finish = resolve; });
  } });
  try {
    await h.open();
    const note = h.doc.querySelector('[name="notes"]');
    const labels = h.doc.querySelector('[name="labels"]');
    note.value = 'The saved note stays selectable.';
    h.submit(); await tick();
    assert.equal(note.readOnly, false, 'do not lock newer edits while the save is pending');
    finish({ saved: true }); await tick();
    assert.equal(note.readOnly, true, 'saved copy cannot silently accept unsaved edits');
    assert.equal(labels.readOnly, true);
    assert.equal(note.value, 'The saved note stays selectable.');
    assert.match(h.doc.querySelector('[role="status"]').textContent, /read-only/);
    await h.api.refreshStatus();
    assert.equal(h.doc.querySelector('button[form]'), null);
    assert.deepEqual(h.calls.map(call => call.action), ['status', 'save']);
    h.changeUser({ uid: 'next-synthetic-user' });
    assert.equal(note.value, '');
    assert.equal(note.readOnly, false);
    assert.equal(labels.readOnly, false);
    await h.open();
    assert.equal(note.readOnly, false);
    assert.ok(h.doc.querySelector('button[form]'));
  } finally { h.close(); }
});
