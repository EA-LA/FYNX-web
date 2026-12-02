'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Unsplash=require('./news-unsplash.cjs');
const env={UNSPLASH_ACCESS_KEY:'unit-test-only',FYNX_UNSPLASH_APPROVED_USE:'true',FYNX_UNSPLASH_PRODUCTION_APPROVED:'true'};
const photo={id:'examplePhoto',width:1600,height:900,alt_description:'Oil refinery infrastructure',urls:{regular:'https://images.unsplash.com/photo-example?ixid=issued-reference&w=1080'},links:{download_location:'https://api.unsplash.com/photos/examplePhoto/download'},user:{name:'Example Photographer',links:{html:'https://unsplash.com/@example'}}};
const response=(body,status=200,headers={})=>({ok:status>=200&&status<300,status,headers:{get:key=>headers[key]},text:async()=>JSON.stringify(body)});
test('a credential alone cannot activate automatic illustrative photography',async()=>{
 for(const config of [{},{UNSPLASH_ACCESS_KEY:'unit-test-only'},{...env,FYNX_UNSPLASH_APPROVED_USE:'false'},{...env,FYNX_UNSPLASH_PRODUCTION_APPROVED:'false'}]){
  const service=Unsplash.createService({env:config,request:()=>{throw Error('Must not call provider');}});assert.equal(service.enabled(),false);assert.equal((await service.resolve({title:'Oil prices'})).error,'unsplash_not_configured');
 }
});
test('approved matching fallback hotlinks exact returned URL and includes required attribution',async()=>{
 const calls=[],service=Unsplash.createService({env,request:async(url,options)=>{calls.push({url,options});return response(url.includes('/search/')?{results:[photo]}:{url:'ignored-download-url'});}});
 const result=await service.resolve({title:'Oil prices climb'});assert.equal(result.url,photo.urls.regular);assert.equal(result.kind,'illustrative');assert.equal(result.provider,'unsplash');assert.equal(result.credit,'Example Photographer');assert.match(result.photographerURL,/utm_source=fynx/);assert.match(result.providerURL,/utm_medium=referral/);assert.equal(calls.length,2);assert(calls.every(x=>!x.url.includes('unit-test-only')));assert.equal(calls[0].options.headers.Authorization,'Client-ID unit-test-only');
});
test('working provider selection reuses query metadata and does not repeat selection tracking',async()=>{
 let calls=0;const service=Unsplash.createService({env,request:async url=>{calls++;return response(url.includes('/search/')?{results:[photo]}:{});}});
 const first=await service.resolve({title:'Oil market'});await service.resolve({title:'Oil market'},{previous:{photoID:first.photoID}});assert.equal(calls,2);
});
test('unrelated image and unsupported subject never fill the story',async()=>{
 const service=Unsplash.createService({env,request:async()=>response({results:[{...photo,alt_description:'A cat on a sofa'}]})});
 assert.equal((await service.resolve({title:'Oil price'})).error,'unsplash_no_relevant_photo');assert.equal((await service.resolve({title:'Historic baseball contract'})).error,'unsplash_no_relevant_subject');
});
test('rate limits back off without making repeated API calls',async()=>{
 let calls=0;const service=Unsplash.createService({env,request:async()=>{calls++;return response({},429);}});
 assert.equal((await service.resolve({title:'Oil market'})).error,'unsplash_rate_limited');assert.equal((await service.resolve({title:'Oil market'})).error,'unsplash_rate_limited');assert.equal(calls,1);
});
test('provider unavailable is an explicit failure rather than unrelated imagery',async()=>{
 const service=Unsplash.createService({env,request:async()=>response({},503)});assert.equal((await service.resolve({title:'Oil market'})).error,'unsplash_unavailable');
});
test('foreign image URLs, missing tracking reference, or forged attribution cannot be used',async()=>{
 for(const invalid of [{urls:{regular:'https://attacker.example/image.jpg?ixid=x'}},{urls:{regular:'https://images.unsplash.com/photo-example'}},{user:{name:'Someone',links:{html:'https://unsplash.com.attacker.example/@person'}}}]){
  const service=Unsplash.createService({env,request:async()=>response({results:[{...photo,...invalid}]})});assert.equal((await service.resolve({title:'Oil market'})).error,'unsplash_no_relevant_photo');
 }
});
test('download tracking destination is validated and cannot send credentials to another host',async()=>{
 const calls=[],service=Unsplash.createService({env,request:async url=>{calls.push(url);return response({results:[{...photo,links:{download_location:'https://attacker.example/photos/examplePhoto/download'}}]});}});
 assert.equal((await service.resolve({title:'Oil market'})).error,'unsplash_unavailable');assert.equal(calls.length,1);
});
