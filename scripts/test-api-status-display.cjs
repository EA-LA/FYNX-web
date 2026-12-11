'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../api/status.html'), 'utf8');
const statusScript = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .find(script => script.includes("const RAW='https://raw.githubusercontent.com/EA-LA/FYNX-web/status-data'"));
assert.ok(statusScript, 'production status renderer must be present');

const minutesAgo = n => new Date(Date.now() - n * 60_000).toISOString();
const hoursAgo = n => minutesAgo(n * 60);

function gateway(updatedAt = minutesAgo(10)) {
  return {
    updated_at: updatedAt,
    uptime_30d: 100,
    uptime_90d: 100,
    components: {
      health: { name: 'API health self-check', ok: true, latency_ms: 120, checked_at: minutesAgo(10) },
      gateway: { name: 'Gateway authentication', ok: true, latency_ms: 150, checked_at: minutesAgo(10) },
    },
    daily: [],
    incidents: [],
  };
}
function products(checkedAt = minutesAgo(12)) {
  return { updated_at: checkedAt, components: {
    markets: { name: 'Market Hours API', ok: true, latency_ms: 450, checked_at: checkedAt },
    indicators: { name: 'Indicators API', ok: true, latency_ms: 450, checked_at: checkedAt },
    portfolio: { name: 'Portfolio API', ok: true, latency_ms: 450, checked_at: checkedAt },
    risk: { name: 'Risk API', ok: true, latency_ms: 450, checked_at: checkedAt },
  }, incidents: [] };
}

async function render(shallow, deep) {
  const nodes = new Map();
  const document = {
    querySelector(selector) {
      if (!nodes.has(selector)) {
        nodes.set(selector, { textContent: '', className: '', innerHTML: '' });
      }
      return nodes.get(selector);
    },
  };
  const fetch = async url => {
    const data = url.includes('api-status-deep.json') ? deep : shallow;
    return data === undefined ? { ok: false } : { ok: true, json: async () => data };
  };
  vm.runInNewContext(statusScript, { document, fetch, Date }, { timeout: 1_000 });
  await new Promise(resolve => setImmediate(resolve));
  const field = selector => nodes.get(selector) || {};
  return {
    banner: field('#status-banner').textContent,
    className: field('#status-banner').className,
    components: field('#components').innerHTML,
    incidents: field('#incidents').innerHTML,
    p50: field('#p50').textContent,
    p95: field('#p95').textContent,
  };
}

test('current gateway and product checks render operational', async () => {
  const page = await render(gateway(), products());
  assert.match(page.banner, /All systems operational/);
  assert.match(page.className, /status-ok/);
  assert.match(page.components, /Risk API/);
  assert.doesNotMatch(page.components, /Stale/);
});

test('old product snapshot does not inherit fresh gateway status', async () => {
  const page = await render(gateway(), products(hoursAgo(25)));
  assert.match(page.banner, /product checks are missing, outdated or unverified/);
  assert.match(page.className, /status-stale/);
  assert.match(page.components, /Risk API.*Stale/);
  assert.doesNotMatch(page.banner, /All systems operational/);
});

test('missing deep check never claims every system is operational', async () => {
  const page = await render(gateway(), null);
  assert.match(page.banner, /product checks are missing/);
  assert.doesNotMatch(page.banner, /All systems operational/);
  assert.match(page.components, /API health self-check/);
});

test('malformed gateway timestamp is not shown as current', async () => {
  const page = await render(gateway('not-a-date'), products());
  assert.match(page.banner, /Status data is stale/);
  assert.match(page.banner, /time unavailable/);
  assert.match(page.className, /status-stale/);
});

test('missing base feed resolves loading placeholders to errors', async () => {
  const page = await render(null, null);
  assert.match(page.banner, /could not be loaded/);
  assert.match(page.components, /Component status unavailable/);
  assert.match(page.incidents, /Incident history unavailable/);
  assert.doesNotMatch(page.components, /Loading/);
});

test('current failing component is labeled degraded', async () => {
  const d = products();
  d.components.risk.ok = false;
  const page = await render(gateway(), d);
  assert.match(page.banner, /Degraded: Risk API/);
  assert.match(page.className, /status-bad/);
  assert.match(page.components, /Risk API.*Failing/);
});

test('empty components do not render an operational success', async () => {
  const s = gateway();
  s.components = {};
  const page = await render(s, null);
  assert.match(page.components, /No verified component checks/);
  assert.doesNotMatch(page.banner, /All systems operational/);
});

test('far-future monitor timestamps are not presented as fresh', async () => {
  const future = minutesAgo(-60);
  const page = await render(gateway(future), products(future));
  assert.match(page.banner, /Status data is stale/);
  assert.match(page.banner, /time unavailable/);
  assert.match(page.components, /Risk API.*Stale/);
});

test('response time today does not reuse a previous UTC day', async () => {
  const s = gateway();
  s.daily = [{ date: hoursAgo(48).slice(0,10), p50_ms: 123, p95_ms: 456, ok: 1, checks: 1 }];
  const page = await render(s, products());
  assert.equal(page.p50, '–');
  assert.equal(page.p95, '–');
});

test('response time today selects the matching UTC day regardless of order', async () => {
  const s = gateway();
  s.daily = [{ date: hoursAgo(48).slice(0,10), p50_ms: 123, p95_ms: 456, ok: 1, checks: 1 },
    { date: new Date().toISOString().slice(0,10), p50_ms: 200, p95_ms: 400, ok: 1, checks: 1 }];
  const page = await render(s, products());
  assert.equal(page.p50, '200 ms');
  assert.equal(page.p95, '400 ms');
});

test('stale gateway rows cannot borrow the longer product freshness window', async () => {
  const s = gateway(hoursAgo(8));
  s.components.health.checked_at = hoursAgo(8);
  s.components.gateway.checked_at = hoursAgo(8);
  s.components.gateway.ok = false;
  const page = await render(s, products(hoursAgo(10)));
  assert.match(page.banner, /Status data is stale/);
  assert.match(page.className, /status-stale/);
  assert.match(page.components, /API health self-check<\/td><td>[^<]*<span[^>]*><\/span>Stale/);
  assert.match(page.components, /Gateway authentication<\/td><td>[^<]*<span[^>]*><\/span>Stale/);
  assert.match(page.components, /Risk API<\/td><td>[^<]*<span[^>]*><\/span>Operational/);
});

test('fresh snapshot with an older gateway component cannot claim all systems operational', async () => {
  const s = gateway();
  s.components.health.checked_at = hoursAgo(7);
  const page = await render(s, products());
  assert.match(page.banner, /gateway or product checks are missing/);
  assert.match(page.components, /API health self-check<\/td><td>[^<]*<span[^>]*><\/span>Stale/);
  assert.doesNotMatch(page.banner, /All systems operational/);
});

test('gateway and product checks retain their distinct valid freshness windows', async () => {
  const s = gateway(hoursAgo(5));
  s.components.health.checked_at = hoursAgo(5);
  s.components.gateway.checked_at = hoursAgo(5);
  const page = await render(s, products(hoursAgo(17)));
  assert.match(page.banner, /All systems operational/);
  assert.doesNotMatch(page.components, /Stale/);
});

test('missing gateway records cannot be masked by fresh product checks', async () => {
  const s = gateway();
  delete s.components.gateway;
  const page = await render(s, products());
  assert.match(page.banner, /gateway or product checks are missing/);
  assert.match(page.className, /status-stale/);
  assert.match(page.components, /Risk API/);
  assert.doesNotMatch(page.banner, /All systems operational/);
});
test('malformed daily data clears partial success', async () => {
  const s = gateway();
  s.daily = {};
  const page = await render(s, products());
  assert.match(page.banner, /could not be loaded/);
  assert.match(page.className, /status-stale/);
  assert.match(page.components, /Component status unavailable/);
  assert.match(page.incidents, /Incident history unavailable/);
  assert.equal(page.p50, '–');
  assert.equal(page.p95, '–');
});
test('malformed incident record clears partially rendered status', async () => {
  const s = gateway();
  s.incidents = [null];
  const page = await render(s, products());
  assert.match(page.banner, /could not be loaded/);
  assert.match(page.className, /status-stale/);
  assert.match(page.components, /Component status unavailable/);
  assert.match(page.incidents, /Incident history unavailable/);
});
test('non-object gateway snapshot is unavailable, not current status', async () => {
  const page = await render('invalid snapshot', products());
  assert.match(page.banner, /could not be loaded/);
  assert.match(page.components, /Component status unavailable/);
});

test('every expected product check is required for all-operational', async () => {
  for (const key of ['markets', 'indicators', 'portfolio', 'risk']) {
    const d = products();
    delete d.components[key];
    const page = await render(gateway(), d);
    assert.match(page.banner, /gateway or product checks are missing/);
    assert.match(page.className, /status-stale/);
    assert.doesNotMatch(page.banner, /All systems operational/);
  }
});

test('deep record cannot hide a failing gateway check', async () => {
  const s = gateway(), d = products();
  s.components.gateway.ok = false;
  d.components.gateway = { ...s.components.gateway, ok: true, name: 'Duplicate gateway' };
  const page = await render(s, d);
  assert.match(page.banner, /Degraded: Gateway authentication/);
  assert.match(page.components, /Gateway authentication.*Failing/);
  assert.doesNotMatch(page.components, /Duplicate gateway/);
});

test('deep record cannot supply a missing gateway check', async () => {
  const s = gateway(), d = products();
  d.components.gateway = s.components.gateway;
  delete s.components.gateway;
  const page = await render(s, d);
  assert.match(page.banner, /gateway or product checks are missing/);
  assert.doesNotMatch(page.components, /Gateway authentication/);
  assert.doesNotMatch(page.banner, /All systems operational/);
});

test('conflicting healthy records remain unverified rather than all-operational', async () => {
  const s = gateway(), d = products();
  d.components.health = { ...s.components.health, name: 'Duplicate health' };
  const page = await render(s, d);
  assert.match(page.banner, /gateway or product checks are missing/);
  assert.match(page.className, /status-stale/);
  assert.doesNotMatch(page.components, /Duplicate health/);
});
