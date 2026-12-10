'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {create} = require('../assets/js/campaign-attribution.js');
const campaign = {utm_source:'newsletter',utm_medium:'email',utm_campaign:'public-tools',utm_content:'calculator'};
const config = {enabled:true,allowedPaths:['/calculator','/pro','/journal','/auth/login','/profile/accounts/'],campaigns:[campaign]};
const landing = 'https://www.fynxfinanceworld.com/calculator?'+new URLSearchParams(campaign);

test('production campaign measurement is off and not attached to production HTML', () => {
  const root = path.resolve(__dirname,'..');
  const production = require('../config/campaign-attribution.json');
  assert.equal(production.enabled,false);
  assert.deepEqual(production.campaigns,[]);
  const tracker = create(production); tracker.setConsent({analytics:true});
  assert.equal(tracker.capture(landing),null);
  for (const file of ['index.html','news.html','pro.html','journal.html','auth/login.html']) assert.ok(!fs.readFileSync(path.join(root,file),'utf8').includes('campaign-attribution.js'));
});
test('explicit opt-in captures only registered campaign fields; revocation immediately clears memory', () => {
  const tracker = create(config);
  assert.equal(tracker.capture(landing),null);
  tracker.setConsent(true); assert.equal(tracker.capture(landing),null);
  tracker.setConsent({analytics:true});
  const value = tracker.capture(landing+'&email=person%40example.com&balance=2000&gclid=private-click#private-note');
  assert.deepEqual(value,{path:'/calculator',...campaign});
  assert.ok(Object.isFrozen(value));
  assert.deepEqual(tracker.event('product_open'),{event:'product_open',path:'/calculator',...campaign});
  assert.equal(tracker.event('trade_saved'),null);
  tracker.setConsent({analytics:false});
  assert.equal(tracker.current(),null);assert.equal(tracker.event('landing_view'),null);
});
test('private paths, external origins and arbitrary campaign input cannot be captured', () => {
  const tracker = create(config);tracker.setConsent({analytics:true});
  for (const url of [landing.replace('/calculator','/journal'),landing.replace('/calculator','/auth/login'),landing.replace('/calculator','/profile/accounts/'),landing.replace('/calculator','/%6Aournal'),landing.replace('www.fynxfinanceworld.com','example.org'),landing.replace('newsletter','customer-name'),landing+'&utm_campaign=private-note',landing.replace('public-tools','person%40example.com')]) assert.equal(tracker.capture(url),null,url);
});
test('GPC and Do Not Track suppress and clear previously consented context', () => {
  const nav = {}, tracker = create(config,{navigator:nav});tracker.setConsent({analytics:true});
  assert.ok(tracker.capture(landing));nav.globalPrivacyControl=true;
  assert.equal(tracker.current(),null);assert.equal(tracker.capture(landing),null);
  nav.globalPrivacyControl=false;nav.doNotTrack='1';assert.equal(tracker.capture(landing),null);
});
test('browser module has no network or storage side effects even when opted in', () => {
  const denied = new Proxy({}, {get(){throw Error('Persistent storage must not be accessed');}});
  const context = {URL,navigator:{},localStorage:denied,sessionStorage:denied,document:denied,fetch(){throw Error('No network');},XMLHttpRequest(){throw Error('No network');},setTimeout(){throw Error('No timer');}};
  vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets/js/campaign-attribution.js'),'utf8'),context);
  const tracker = context.FynxCampaignAttribution.create(config);tracker.setConsent({analytics:true});
  assert.ok(tracker.capture(landing));assert.ok(tracker.event('landing_view'));tracker.clear();assert.equal(tracker.current(),null);
});
