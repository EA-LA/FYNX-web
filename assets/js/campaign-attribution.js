/* Optional first-party campaign context. No transport, cookies, identifiers,
 * automatic capture, or persistent storage. Not loaded by production pages. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxCampaignAttribution = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const FIELDS = Object.freeze(['utm_source','utm_medium','utm_campaign','utm_content']);
  const EVENTS = new Set(['landing_view','product_open','signup_start']);
  const token = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
  const PRIVATE = /^\/(?:auth|profile|home|journal|workspace|account-settings|shared-profile|security|notifications|preferences|welcome|app-return|open-app|owner|views|dashboard|api\/workspace|news\/your-news)(?:\/|$)/;
  function create(config = {}, environment = {}) {
    let consent = false, attribution = null;
    const enabled = config.enabled === true;
    const paths = new Set((Array.isArray(config.allowedPaths) ? config.allowedPaths : []).filter(p => typeof p === 'string' && /^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*\/?$/.test(p) && !PRIVATE.test(p)));
    const campaigns = (Array.isArray(config.campaigns) ? config.campaigns : []).filter(c => c && ['utm_source','utm_medium','utm_campaign'].every(k=>token(c[k])) && (!c.utm_content || token(c.utm_content))).map(c => Object.freeze(Object.fromEntries(FIELDS.filter(k=>c[k]).map(k=>[k,c[k]]))));
    const suppressed = () => {
      const nav = environment.navigator || (typeof navigator === 'object' ? navigator : {});
      return nav.globalPrivacyControl === true || ['1','yes'].includes(nav.doNotTrack);
    };
    const permitted = () => {
      if (enabled && consent && !suppressed()) return true;
      attribution = null;
      return false;
    };
    function setConsent(choice) {
      // Integrators must obtain an explicit analytics choice from their consent
      // interface. A visit, dismissal, or elapsed time is never consent.
      consent = choice?.analytics === true;
      if (!permitted()) attribution = null;
    }
    function capture(value) {
      attribution = null;
      if (!permitted()) return null;
      let url;
      try { url = new URL(value,'https://www.fynxfinanceworld.com'); } catch { return null; }
      if (url.origin !== 'https://www.fynxfinanceworld.com' || url.username || url.password || !paths.has(url.pathname) || PRIVATE.test(url.pathname)) return null;
      // Only pre-registered campaign values may enter memory. Arbitrary query
      // text, search terms, click IDs, emails, balances and workspace data never do.
      if (FIELDS.some(k=>url.searchParams.getAll(k).length>1)) return null;
      const registered = campaigns.find(c=>FIELDS.every(k=>(url.searchParams.get(k)||null)===(c[k]||null)));
      if (!registered) return null;
      attribution = Object.freeze({path:url.pathname,...registered});
      return attribution;
    }
    function current() { return permitted() ? attribution : null; }
    function event(name) {
      const value = current();
      return value && EVENTS.has(name) ? Object.freeze({event:name,...value}) : null;
    }
    return Object.freeze({setConsent,capture,current,event,clear(){attribution=null;}});
  }
  return Object.freeze({create,FIELDS});
});
