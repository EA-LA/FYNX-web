/* Market views storage, shared by /views.html and the Home summary.
 * Signed in: views are researchNotes records in account sync, so the server timestamps
 * every revision and they appear in My workspace on web and iPhone.
 * Signed out: views stay in this browser until the person signs in and moves them. */
(function (root) {
  'use strict';
  const LOCAL = 'fynx.marketViews.v1';
  const DOMAIN = 'researchNotes';
  const DIRECTIONS = ['up', 'down', 'range'];
  const STATUSES = ['active', 'withdrawn', 'closed'];
  const str = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  const pos = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

  function clean(id, data, meta = {}) {
    if (!data || data.kind !== 'view') return null;
    const revisions = Array.isArray(data.revisions) ? data.revisions.filter(r => r && Number.isFinite(r.at)).slice(-60).map(r => ({at:r.at, note:str(r.note, 500), fields:Array.isArray(r.fields) ? r.fields.filter(f => typeof f === 'string').slice(0, 12) : []})) : [];
    const o = data.outcome;
    return {
      id, kind:'view', title:str(data.title, 120) || 'Untitled view', market:str(data.market, 20).toUpperCase(),
      direction:DIRECTIONS.includes(data.direction) ? data.direction : 'up', question:str(data.question, 4000),
      evidence:str(data.evidence, 4000), counterEvidence:str(data.counterEvidence, 4000), nextCheck:str(data.nextCheck, 2000),
      sourceURL:/^https:\/\//.test(data.sourceURL || '') ? str(data.sourceURL, 600) : '',
      horizon:day(data.horizon), reviewOn:day(data.reviewOn), invalidLevel:pos(data.invalidLevel),
      refPrice:pos(data.refPrice), refAt:str(data.refAt, 40), status:STATUSES.includes(data.status) ? data.status : 'active',
      createdAt:Number.isFinite(data.createdAt) ? data.createdAt : 0, revisions,
      outcome:o && ['hit', 'miss'].includes(o.result) && pos(o.price) ? {result:o.result, price:o.price, at:str(o.at, 40), movePct:Number.isFinite(o.movePct) ? o.movePct : 0} : null,
      serverUpdatedAt:Number.isFinite(meta.updatedAt) ? meta.updatedAt : null, serverRevision:Number.isSafeInteger(meta.revision) ? meta.revision : null,
      where:meta.where || 'local'
    };
  }
  const account = () => { const s = root.FynxAccountSync?.sync; return s && s.uid && s.ready ? s : null; };
  function readLocal() { try { const v = JSON.parse(root.localStorage.getItem(LOCAL) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
  function writeLocal(map) { root.localStorage.setItem(LOCAL, JSON.stringify(map)); }
  function list() {
    const s = account(), out = [];
    if (s) for (const row of s.records(DOMAIN)) { const v = clean(row.id, row.data, {updatedAt:row.updatedAt, revision:row.revision, where:'account'}); if (v) out.push(v); }
    else for (const [id, data] of Object.entries(readLocal())) { const v = clean(id, data, {where:'local'}); if (v) out.push(v); }
    return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  const localCount = () => Object.values(readLocal()).filter(v => v?.kind === 'view').length;
  function emit() { try { root.document.dispatchEvent(new CustomEvent('fynx:market-views')); } catch {} }
  function toData(view) {
    const {id, serverUpdatedAt, serverRevision, where, ...data} = view; void id; void serverUpdatedAt; void serverRevision; void where;
    return {...data, kind:'view'};
  }
  async function save(view) {
    const data = toData(view), s = root.FynxAccountSync;
    if (s?.sync?.uid) { await s.save(DOMAIN, view.id, data); emit(); return 'account'; }
    const map = readLocal(); map[view.id] = data;
    try { writeLocal(map); } catch { throw new Error('This browser refused to save. Sign in to keep views in your account.'); }
    emit(); return 'local';
  }
  async function moveLocalToAccount() {
    const s = root.FynxAccountSync; if (!s?.sync?.uid) throw new Error('Sign in first.');
    await s.requireSync();
    const map = readLocal(), entries = Object.entries(map).filter(([, v]) => v?.kind === 'view');
    for (let i = 0; i < entries.length; i += 40) await s.saveMany(entries.slice(i, i + 40).map(([id, data]) => ({domain:DOMAIN, id, data})));
    for (const [id] of entries) delete map[id];
    writeLocal(map); emit();
    return entries.length;
  }
  const newId = () => 'view-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  root.FynxMarketViews = {list, save, newId, clean, localCount, moveLocalToAccount, DIRECTIONS};
  root.addEventListener('fynx:account-sync', emit);
})(window);
