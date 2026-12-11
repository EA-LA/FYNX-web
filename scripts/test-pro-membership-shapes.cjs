'use strict';
// Malformed membership replies must never crash /pro, grant access, or show a paying customer as "Free account".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/pro-workspace.js'), 'utf8');
const start = source.indexOf('function normalizeMembership(raw){');
assert.ok(start >= 0, 'normalizeMembership exists');
const end = source.indexOf('\n}\n', start) + 3;
const normalizeMembership = new Function(source.slice(start, end) + 'return normalizeMembership;')();
const entitledSrc = source.match(/function entitled\(\)\{[^\n]*\}/)[0];
const entitled = (state, selected) => new Function('state', 'selected', entitledSrc + 'return entitled();')(state, selected);

test('refresh normalizes the reply before any product check', () => {
  const body = source.slice(source.indexOf('async function refresh(revision){'));
  assert.ok(body.indexOf('next=normalizeMembership(next);') < body.indexOf("includes('simulation')"));
  assert.equal((source.match(/state\.plans\[state\.tier\]/g) || []).length, 0, 'no unguarded plan lookups');
});

const paid = {tier: 'pro', plans: {pro: {name: 'Pro', products: ['analytics', 'export']}}, hasBillingAccount: true};
const shapes = {
  'missing plans': {tier: null},
  'null plans': {tier: null, plans: null},
  'array plans': {tier: null, plans: []},
  'null reply': null,
  'string reply': 'oops',
  'plan without products': {tier: 'pro', plans: {pro: {name: 'Pro'}}},
  'null products': {tier: 'pro', plans: {pro: {name: 'Pro', products: null}}},
  'object products': {tier: 'pro', plans: {pro: {name: 'Pro', products: {analytics: true}}}},
  'string products': {tier: 'pro', plans: {pro: {name: 'Pro', products: 'analytics,export'}}},
  'paid tier without its plan': {tier: 'pro', plans: {}, hasBillingAccount: true},
};

for (const [label, reply] of Object.entries(shapes)) {
  test(`${label}: no crash and no access`, () => {
    const state = normalizeMembership(reply);
    assert.equal(typeof state.plans, 'object');
    for (const p of Object.values(state.plans)) assert.ok(Array.isArray(p.products));
    for (const tool of ['analytics', 'export', 'journal']) assert.equal(entitled(state, tool), false, tool);
  });
}

test('paid tier without its plan fails closed as unavailable and keeps billing recovery', () => {
  const state = normalizeMembership(shapes['paid tier without its plan']);
  assert.equal(state.tier, null);
  assert.equal(state.billingUnavailable, true);
  assert.equal(state.hasBillingAccount, true);
});

test('a valid paid reply keeps exactly its products', () => {
  const state = normalizeMembership(paid);
  assert.equal(state.tier, 'pro');
  assert.equal(state.billingUnavailable, undefined);
  assert.equal(entitled(state, 'analytics'), true);
  assert.equal(entitled(state, 'export'), true);
  assert.equal(entitled(state, 'journal'), false);
});

test('a free reply stays free', () => {
  const state = normalizeMembership({tier: null, plans: paid.plans});
  assert.equal(state.tier, null);
  assert.notEqual(state.billingUnavailable, true);
  assert.equal(entitled(state, 'analytics'), false);
});
