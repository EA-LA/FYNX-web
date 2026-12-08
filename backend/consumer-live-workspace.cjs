'use strict';
const functions=require('firebase-functions/v1'),admin=require('firebase-admin'),Stripe=require('stripe');
const {PLANS,run}=require('./consumer-core.cjs');
const {PRODUCT,PRICES,priceMatches,planForSubscription}=require('./consumer-live-policy.cjs');
const {appleValid}=require('./account-sync-membership.cjs');
const {isOwnerRecord,ownerMembership}=require('./owner-access.cjs');
const industries=require('./industry-analytics.cjs');
const SITE='https://www.fynxfinanceworld.com/pro.html';
const TOOLS=new Set(Object.values(PLANS).flatMap(plan=>plan.products));
function returnUrl(tool,outcome){const url=new URL(SITE);url.searchParams.set('tool',TOOLS.has(tool)?tool:'analytics');if(outcome)url.searchParams.set('checkout',outcome);return url.href;}
const fail=(code,message)=>{throw new functions.https.HttpsError(code,message);};
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value;}
function stripe(){const key=(process.env.FYNX_CONSUMER_STRIPE_SECRET_KEY||'').trim();if(!/^(sk|rk)_live_/.test(key))fail('failed-precondition','Live checkout is not configured. Please contact support.');return new Stripe(key,{maxNetworkRetries:2,timeout:12000});}
const root=uid=>admin.firestore().collection('fynxConsumerLive').doc(uid);
async function rateLimit(uid){const ref=root(uid).collection('internal').doc('rate');await admin.firestore().runTransaction(async tx=>{const d=(await tx.get(ref)).data()||{},minute=Math.floor(Date.now()/60000),count=d.minute===minute?(d.count||0)+1:1;if(count>30)fail('resource-exhausted','Please wait a minute before trying again.');tx.set(ref,{minute,count});});}
// Stripe returns at most 100 subscriptions per page. Never treat incomplete history as verified.
async function listSubscriptions(s,customer,expandInvoice=false){
 const params={customer,status:'all',limit:100,...(expandInvoice?{expand:['data.latest_invoice']}:{})};
 const subscriptions=[],seen=new Set();
 for(let pageNumber=0;pageNumber<10;pageNumber++){
  const page=await s.subscriptions.list(params);
  subscriptions.push(...page.data);
  if(!page.has_more)return subscriptions;
  const cursor=page.data[page.data.length-1]?.id;
  if(!cursor||seen.has(cursor))break;
  seen.add(cursor);params.starting_after=cursor;
 }
 fail('unavailable','Subscription history could not be fully verified. Please retry or contact support.');
}
// Inspect every page before expiring or reusing checkout sessions; a partial list is not safe.
async function reconcileOpenCheckout(s,customer,uid,tier){
 const params={customer,status:'open',limit:100},seen=new Set(),sessions=new Map();
 let complete=false;
 for(let pageNumber=0;pageNumber<10;pageNumber++){
  const page=await s.checkout.sessions.list(params);
  for(const session of page.data){
   if(session.metadata?.product!==PRODUCT)continue;
   // Never reuse or expire a FYNX checkout until its live owner and product binding are verified.
   if(typeof session.id!=='string'||!session.id||session.customer!==customer||session.livemode!==true||session.status!=='open'||session.mode!=='subscription'||session.metadata.fynx_uid!==uid||session.client_reference_id!==uid||!Object.hasOwn(PLANS,session.metadata.tier))fail('unavailable','An open checkout could not be verified. Please retry or contact support.');
   sessions.set(session.id,session);
  }
  if(!page.has_more){complete=true;break;}
  const cursor=page.data[page.data.length-1]?.id;
  if(!cursor||seen.has(cursor))break;
  seen.add(cursor);params.starting_after=cursor;
 }
 if(!complete)fail('unavailable','Open checkout history could not be fully verified. Please retry or contact support.');
 const reusable=[...sessions.values()].find(session=>session.metadata.tier===tier&&typeof session.url==='string'&&session.url);
 // Reuse at most one session, but only after expiring all competing unpaid FYNX checkouts.
 for(const session of sessions.values())if(session.id!==reusable?.id)await s.checkout.sessions.expire(session.id);
 return reusable||null;
}
async function entitlement(uid,s){const profile=(await root(uid).get()).data()||{};if(!profile.customer)return {tier:null};const list=await listSubscriptions(s,profile.customer,true);// Select the highest independently verified paid tier, not the provider's list order.
 let sub=null,tier=null;
 for(const candidate of list){
  const verified=planForSubscription(candidate,uid,profile.customer);
  if(verified&&(!tier||PLANS[verified].products.length>PLANS[tier].products.length)){sub=candidate;tier=verified;}
 }
 return {tier,hasBillingAccount:true,subscription:sub?{status:sub.status,cancelAtPeriodEnd:sub.cancel_at_period_end,currentPeriodEnd:sub.items.data[0]?.current_period_end||sub.current_period_end||null}:null};}
async function appleBridge(uid){if(process.env.FYNX_ACCOUNT_MEMBERSHIP_BRIDGE!=='pro-equivalent')return false;return appleValid((await admin.firestore().collection('intelligenceEntitlements').doc(uid).get()).data(),Date.now());}
// Use the Journal's recorded session label, not a session inferred from the trade time.
function journalSessionRows(history,unit){
 const groups=new Map(['Asia','London','Overlap','New York','Other','Unclassified'].map(session=>[session,[]]));
 const aliases=new Map([['asia','Asia'],['london','London'],['overlap','Overlap'],['new york','New York'],['ny','New York'],['other','Other']]);
 for(const trade of history){
  const label=typeof trade?.session==='string'?trade.session.trim().replace(/\s+/g,' ').toLowerCase():'';
  groups.get(aliases.get(label)||'Unclassified').push(trade);
 }
 const rows=[];
 for(const [session,group] of groups){
  if(!group.length)continue;
  // Reuse the same realized P/L validation and win-rate denominator as the headline result.
  const {trades,winRate,netPL}=run('analytics',{},group);
  if(trades)rows.push({session,trades,winRatePercent:winRate,netPL:unit?netPL:null});
 }
 return rows;
}
async function trades(uid){const snap=await admin.firestore().collection('users').doc(uid).collection('trades').orderBy('dateTs','asc').limit(1001).get();if(snap.size>1000)fail('resource-exhausted','This preview supports up to 1,000 dated trades.');// Let Journal Intelligence and CSV apply their distinct realized-P/L policies.
 return snap.docs.map(d=>d.data());}
// Daily allowances counted on the server (audit Phase 5). The day is the server's UTC date, so changing the device clock,
// clearing browser storage or switching devices does not reset it. Limits mirror assets/js/fynx-plan.js (signed-in tiers).
// Professional (null) is unlimited and is not written. Repeating the same analysis key on the same day is free.
const USAGE_LIMITS={analysis:{free:5,starter:15,plus:60,pro:null},ai:{free:2,starter:5,plus:25,pro:null},backtest:{free:4,starter:12,plus:50,pro:null}};
async function usage(uid,tier,data){
 const t=['starter','plus','pro'].includes(tier)?tier:'free',op=data?.op===undefined?'charge':data.op;
 if(!['read','charge'].includes(op))fail('invalid-argument','Unknown usage request.');
 const all=op==='read'&&data?.cat==='all';
 if(!all&&!Object.prototype.hasOwnProperty.call(USAGE_LIMITS,data?.cat))fail('invalid-argument','Unknown usage category.');
 if(data?.key!==undefined&&(typeof data.key!=='string'||data.key.length>300))fail('invalid-argument','Invalid usage key.');
 const now=new Date(),day=now.toISOString().slice(0,10),resetAt=Date.parse(day+'T00:00:00.000Z')+86400000,ref=root(uid).collection('usage').doc(day);
 const limits=Object.fromEntries(Object.entries(USAGE_LIMITS).map(([k,v])=>[k,v[t]]));
 return admin.firestore().runTransaction(async tx=>{
  const d=(await tx.get(ref)).data()||{},counts={...(d.counts||{})},keys={...(d.keys||{})};
  if(all)return {tier:t,day,resetAt,limits,counts:Object.fromEntries(Object.keys(USAGE_LIMITS).map(k=>[k,Number(counts[k])||0]))};
  const cat=data.cat,limit=limits[cat],used=Number(counts[cat])||0,seen=Array.isArray(keys[cat])?keys[cat]:[],key=data.key||'',base={cat,tier:t,limit,day,resetAt};
  if(op==='read')return {...base,used,allowed:limit===null||used<limit};
  if(key&&seen.includes(key))return {...base,used,allowed:true,repeat:true};
  if(limit===null)return {...base,used,allowed:true};
  if(used>=limit)return {...base,used,allowed:false};
  counts[cat]=used+1;if(key)keys[cat]=[...seen,key].slice(-400);
  tx.set(ref,{counts,keys,updatedAt:now.getTime()},{merge:true});
  return {...base,used:used+1,allowed:true};
 });
}
async function handler(data,ctx){
 if(!ctx.auth)fail('unauthenticated','Sign in to use your optional Pro workspace.');const uid=ctx.auth.uid;
 if(data?.accountUid!==undefined&&data.accountUid!==uid)fail('unauthenticated','Your account changed. Reopen this research note before saving.');
 const user=await admin.auth().getUser(uid);if(user.disabled)fail('permission-denied','This account is disabled.');
 const signedIn=ctx.auth.token?.auth_time;
 if(!Number.isSafeInteger(signedIn)||signedIn<=0||signedIn>Math.floor(Date.now()/1000)+60||Date.parse(user.tokensValidAfterTime)>signedIn*1000)fail('unauthenticated','Session expired. Sign in again.');
 if(!['status','checkout','portal','list','delete','run','save','usage','industries'].includes(data?.action))fail('invalid-argument','Unknown action.');
 await rateLimit(uid);
 // The FYNX owner's verified account (owner-access.cjs) is entitled without Stripe: no customer, subscription or payment.
 const owner=isOwnerRecord({...user,uid},process.env);
 const ref=root(uid);
 // Payment-method updates and cancellation must not depend on entitlement reads.
 if(data?.action==='portal'){
  const customer=(await ref.get()).data()?.customer;if(!customer)fail('failed-precondition',owner?'Owner access is complimentary and has no billing account.':'No billing account yet.');
  const s=stripe();
  const config=await s.billingPortal.configurations.create({business_profile:{headline:'FYNX membership billing'},features:{invoice_history:{enabled:true},payment_method_update:{enabled:true},subscription_cancel:{enabled:true,mode:'at_period_end'}}},{idempotencyKey:'fynx-consumer-live-portal-v1'});
  return {url:(await s.billingPortal.sessions.create({customer,configuration:config.id,return_url:returnUrl(data.tool)})).url,mode:'live'};
 }
 let state,s;const appleAccess=owner?false:await appleBridge(uid);
 // Independently verified Apple access does not depend on Stripe configuration or uptime.
 // Preserve the existing Stripe configuration requirement for accounts without Apple access.
 if(!owner&&!appleAccess)s=stripe();
 if(owner)state={...ownerMembership(),hasBillingAccount:!!(await ref.get()).data()?.customer};
 else try{s??=stripe();state=await entitlement(uid,s);}catch(error){
  if(data.action!=='status'&&!appleAccess)throw error;
  state={tier:null,hasBillingAccount:!!(await ref.get()).data()?.customer,billingUnavailable:true};
 }
 if(appleAccess){
  const {billingUnavailable,...verified}=state;
  state={...verified,tier:'pro',accessProvider:'apple',stripeTier:state.tier,...(billingUnavailable?{stripeBillingUnavailable:true}:{})};
 }
 if(data?.action==='status')return {mode:'live',...state,plans:PLANS,features:{researchNotesVersion:1}};
 if(data?.action==='usage')return {...await usage(uid,state.tier,data),...(owner?{owner:true}:{})};
 // Advanced industry analytics are computed here, so only an entitled account ever receives them.
 if(data?.action==='industries'){if(!PLANS[state.tier])fail('permission-denied','Advanced industry analytics are part of FYNX Pro membership.');return industries.analyticsFor(data);}
 if(data?.action==='checkout'){
  await admin.firestore().runTransaction(async tx=>{const d=(await tx.get(ref)).data()||{};if(d.checkoutLockUntil>Date.now())fail('aborted','Checkout is already opening. Please retry shortly.');tx.set(ref,{checkoutLockUntil:Date.now()+120000},{merge:true});});
  try {
  const tier=data.tier,plan=Object.hasOwn(PLANS,tier)?PLANS[tier]:null;if(!plan)fail('invalid-argument','Choose a valid monthly plan.');
  if(owner)fail('already-exists','Owner access is lifetime and complimentary. No checkout is needed.');
  if(state.tier)fail('already-exists','A subscription is already active. Manage it before starting another.');
  const price=await s.prices.retrieve(PRICES[tier]);if(!priceMatches(price,tier)||!price.active)fail('failed-precondition','This plan is temporarily unavailable. No payment was taken.');
  if(!user.email)fail('failed-precondition','An active account with an email is required.');
  let customer=(await ref.get()).data()?.customer;
  if(!customer){const c=await s.customers.create({email:user.email,metadata:{product:PRODUCT,fynx_uid:uid}},{idempotencyKey:'fynx-consumer-live-customer-'+uid});customer=c.id;await ref.set({customer},{merge:true});}
  const subs=await listSubscriptions(s,customer);if(subs.some(x=>x.metadata?.product===PRODUCT&&['active','trialing','past_due','unpaid','incomplete','paused'].includes(x.status)))fail('already-exists','Manage your existing subscription before opening a new one.');
  const reusable=await reconcileOpenCheckout(s,customer,uid,tier);
  const tool=TOOLS.has(data.tool)?data.tool:'analytics';
  let attempt=(await ref.get()).data()?.checkoutAttempt;
  if(attempt?.session){
   const previous=await s.checkout.sessions.retrieve(attempt.session,{expand:['subscription']});
   // Only Stripe's documented checkout states can justify replacing a tracked attempt.
   if(!['open','complete','expired'].includes(previous?.status))fail('unavailable','An existing checkout status could not be verified. Please retry or contact support.');
   // Verify the tracked session itself, not just its reported status or linked subscription.
   if(previous.id!==attempt.session||previous.customer!==customer||previous.livemode!==true||previous.mode!=='subscription'||previous.client_reference_id!==uid||previous.metadata?.product!==PRODUCT||previous.metadata.fynx_uid!==uid||!Object.hasOwn(PLANS,attempt.tier)||previous.metadata.tier!==attempt.tier)fail('unavailable','An existing checkout could not be verified. Please retry or contact support.');
   // A checkout can complete after the subscription list was read. Verify its linked subscription
   // before reusing another open checkout or creating a new one; only terminal states permit retry.
   if(previous.status==='complete'){
    const linked=previous.subscription;
    if(!linked||typeof linked!=='object'||linked.livemode!==true||linked.customer!==customer||linked.metadata?.product!==PRODUCT||linked.metadata.fynx_uid!==uid)fail('unavailable','A completed checkout could not be verified. Please retry or contact support.');
    if(!['canceled','incomplete_expired'].includes(linked.status))fail('already-exists','A checkout has already completed. Refresh membership or manage your existing subscription before opening another.');
   }
   // A tracked checkout that is still open must not be replaced on inconsistent list results.
   if(previous.status==='open'&&reusable?.id!==attempt.session)fail('unavailable','An existing checkout could not be reconciled. Please retry or contact support.');
   if(previous.status!=='open'){
    if(reusable?.id===attempt.session)fail('unavailable','Checkout status changed. Please retry.');
    attempt=null;
   }
  }
  if(reusable){
   // A recovered checkout may have been created before its ID was persisted (e.g. a timeout).
   // Record it before returning the URL so subsequent attempts verify any completed payment.
   if(attempt?.session!==reusable.id)await ref.set({checkoutAttempt:{tier,at:Date.now(),session:reusable.id}},{mergeFields:['checkoutAttempt']});
   return {url:reusable.url,mode:'live'};
  }
  if(!attempt||attempt.tier!==tier||Date.now()-attempt.at>23*60*60*1000){attempt={tier,tool,at:Date.now(),key:'fynx-consumer-live-checkout-'+require('crypto').randomUUID()};// Replace the attempt map: a merged write would retain an expired session from the previous attempt.
   await ref.set({checkoutAttempt:attempt},{mergeFields:['checkoutAttempt']});}
  // Keep retry payloads identical, including attempts created before tool returns existed.
  const outcomeUrl=outcome=>Object.hasOwn(attempt,'tool')?returnUrl(attempt.tool,outcome):SITE+'?checkout='+outcome;
  const meta={product:PRODUCT,fynx_uid:uid,tier};
  const session=await s.checkout.sessions.create({mode:'subscription',customer,client_reference_id:uid,success_url:outcomeUrl('complete'),cancel_url:outcomeUrl('cancelled'),metadata:meta,subscription_data:{metadata:meta},payment_method_types:['card'],line_items:[{quantity:1,price:PRICES[tier]}]},{idempotencyKey:attempt.key});
  await ref.set({checkoutAttempt:{...attempt,session:session.id}},{mergeFields:['checkoutAttempt']});
  return {url:session.url,mode:'live'};
  } finally { await ref.set({checkoutLockUntil:0},{merge:true}); }
 }
 const plan=PLANS[state.tier];if(!plan)fail('permission-denied','Choose a plan to unlock these advanced tools. The public website remains free.');
 const saved=ref.collection('saved');
 if(data?.action==='list'){
  // Keep older saved records discoverable after a downgrade without disclosing out-of-tier inputs/results.
  const snap=await saved.orderBy('createdAt','desc').get();
  return {items:snap.docs.map(d=>{
   const item=d.data();
   if(!plan.products.includes(item.product))return {id:d.id,name:item.name,product:item.product,createdAt:item.createdAt,locked:true};
   const record={id:d.id,...item};
   // The Trade Review scorer counts literal true only, while HTML checkboxes coerce truthy values.
   // Reopen old or new saved notes with the same flags used by the scorer, without rewriting storage.
   if(item.product==='review'&&item.input&&typeof item.input==='object'&&!Array.isArray(item.input)){
    const input={...item.input};
    for(const key of ['plan','risk','event','execution','review'])if(Object.hasOwn(input,key))input[key]=input[key]===true;
    record.input=input;
   }
   return record;
  }),limit:plan.saved};
 }
 if(data?.action==='delete'){if(typeof data.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(data.id))fail('invalid-argument','Invalid saved item.');await admin.firestore().runTransaction(async tx=>{const item=saved.doc(data.id),snap=await tx.get(item),counter=(await tx.get(ref)).data()?.savedCount||0;if(snap.exists){tx.delete(item);tx.set(ref,{savedCount:Math.max(0,counter-1)},{merge:true});}});return {deleted:true};}
 const product=data?.product;if(!plan.products.includes(product))fail('permission-denied','This tool requires a higher plan.');
 if(!['run','save'].includes(data?.action))fail('invalid-argument','Unknown action.');
 // Missing or null inputs remain compatible with parameterless tools. Reject other non-record values before calculation or persistence.
 if(data.input!=null&&(typeof data.input!=='object'||Array.isArray(data.input)))fail('invalid-argument','Workspace inputs must be an object.');
 const input=data.input??{};if(JSON.stringify(input).length>15000)fail('invalid-argument','Input is too large.');
 const calculate=async()=>{
  try{
   const history=['analytics','export'].includes(product)?await trades(uid):[];
   const result=run(product,input,history);
   if(product!=='analytics'||!result.trades)return result;
   return {...result,rows:journalSessionRows(history,result.journalCurrency.unit),notice:result.notice+' Session rows use recorded Journal labels, not trade times. Missing or unrecognized labels are Unclassified.'};
  }catch(e){if(e instanceof functions.https.HttpsError)throw e;fail('invalid-argument',e.message);}
 };
 if(data.action==='save'){
  const name=typeof data.name==='string'?data.name.trim():'';if(!name||name.length>100)fail('invalid-argument','Use a name of 1–100 characters.');if(product==='export')fail('invalid-argument','Download the export instead of saving it.');
  const requestId=data.requestId;
  if(requestId!==undefined&&(typeof requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)))fail('invalid-argument','Invalid save request. Reopen this research note.');
  const fingerprint=require('crypto').createHash('sha256').update(JSON.stringify(stable({name,product,input}))).digest('hex');
  const item=requestId?saved.doc('request-'+requestId.toLowerCase()):saved.doc();
  const replay=existing=>{if(existing.requestFingerprint!==fingerprint)fail('already-exists','This save request was already used for another note. Reopen the note before changing it.');return existing.result;};
  // A committed retry must not depend on the current Journal or calculator inputs being readable.
  // Entitlement and fingerprint checks still apply; the transaction rechecks concurrent saves.
  if(requestId){const existing=(await item.get()).data();if(existing)return {saved:true,id:item.id,result:replay(existing)};}
  const result=await calculate();
  const savedResult=await admin.firestore().runTransaction(async tx=>{
   const existing=requestId?(await tx.get(item)).data():null;
   if(existing)return replay(existing);
   const d=(await tx.get(ref)).data()||{},count=d.savedCount||0;if(count>=plan.saved)fail('resource-exhausted','Saved workspace limit reached. Delete an item before adding another.');
   tx.create(item,{name,product,input,result,createdAt:Date.now(),...(requestId?{requestFingerprint:fingerprint}:{})});tx.set(ref,{savedCount:count+1},{merge:true});
   return result;
  });return {saved:true,id:item.id,result:savedResult};
 }
 return {result:await calculate(),mode:'live'};
}
exports.consumerLiveWorkspace=functions.runWith({secrets:['FYNX_CONSUMER_STRIPE_SECRET_KEY'],timeoutSeconds:60,memory:'256MB',maxInstances:3}).https.onCall(handler);
exports._test={handler,USAGE_LIMITS};
exports.entitlement=entitlement;
exports.stripe=stripe;
exports.root=root;
