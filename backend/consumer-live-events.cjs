'use strict';
const functions=require('firebase-functions/v1');
const logger=require('firebase-functions/logger');
const {stripe,root,entitlement}=require('./consumer-live-workspace.cjs');
const EVENTS=new Set(['checkout.session.completed','invoice.paid','invoice.payment_failed','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted']);
async function processEvent(event,s){
 if(event.livemode!==true||!EVENTS.has(event.type))return 'ignored';
 const object=event.data?.object,customerId=typeof object?.customer==='string'?object.customer:object?.customer?.id;
 if(!customerId)return 'ignored';
 const customer=await s.customers.retrieve(customerId);
 if(customer.deleted||customer.livemode!==true||customer.metadata?.product!=='fynx_consumer_live')return 'ignored';
 const uid=customer.metadata.fynx_uid;
 if(typeof uid!=='string'||!uid||uid.includes('/'))return 'ignored';
 const ref=root(uid),profile=(await ref.get()).data();
 if(profile?.customer!==customerId)return 'ignored';
 const eventRef=ref.collection('billingEvents').doc(event.id);
 if((await eventRef.get()).exists)return 'duplicate';
 const state=await entitlement(uid,s);
 // Commit the observation and event marker together. Concurrent deliveries can
 // both reach Stripe, but only one may write; recheck the customer binding too.
 return ref.firestore.runTransaction(async tx=>{
  const current=(await tx.get(ref)).data();
  if(current?.customer!==customerId)return 'ignored';
  if((await tx.get(eventRef)).exists)return 'duplicate';
  const now=Date.now();
  tx.set(ref,{billingObservedAt:now,billingTier:state.tier,billingSubscription:state.subscription||null},{merge:true});
  tx.set(eventRef,{type:event.type,stripeCreated:event.created,processedAt:now});
  return 'processed';
 });
}
async function webhook(req,res){
 if(req.method!=='POST')return res.status(405).send('Method not allowed');
 let event,s;
 try{s=stripe();event=s.webhooks.constructEvent(req.rawBody,req.get('stripe-signature'),process.env.FYNX_CONSUMER_STRIPE_WEBHOOK_SECRET);}catch{return res.status(400).send('Invalid signature');}
 try{const result=await processEvent(event,s);logger.info('Consumer billing event',{eventId:event.id,type:event.type,result});return res.status(200).json({received:true});}
 catch{logger.error('Consumer billing event processing failed',{eventId:event.id,type:event.type});return res.status(500).send('Retry later');}
}
exports.consumerLiveWebhook=functions.runWith({secrets:['FYNX_CONSUMER_STRIPE_SECRET_KEY','FYNX_CONSUMER_STRIPE_WEBHOOK_SECRET'],timeoutSeconds:60,memory:'256MB',maxInstances:3}).https.onRequest(webhook);
exports._test={processEvent,webhook};
