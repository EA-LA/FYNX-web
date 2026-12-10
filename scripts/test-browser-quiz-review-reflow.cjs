'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const origin='https://www.fynxfinanceworld.com', root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const [width,large,dark] of [[320,true,false],[390,false,true],[1365,false,false]]){
   const phone=width<500;
   const ctx=await browser.newContext({viewport:{width,height:844},isMobile:phone,hasTouch:phone,reducedMotion:'reduce',colorScheme:dark?'dark':'light',serviceWorkers:'block'});
   try{
    const p=await ctx.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await ctx.route('**/*',r=>{
     const u=new URL(r.request().url());
     if(u.origin===origin&&u.pathname==='/trading-quizzes'){
      const html=fs.readFileSync(path.join(root,'trading-quizzes.html'),'utf8');
      const body=html.replace('</body>','<script>window.quizFixtureRead = () => ({q:activeQuestions[currentIndex], i:currentIndex, n:activeQuestions.length});</script></body>');
      return r.fulfill({body,contentType:'text/html'});
     }
     if(u.origin===origin&&u.pathname.endsWith('.css')&&fs.existsSync(path.join(root,u.pathname)))
      return r.fulfill({body:fs.readFileSync(path.join(root,u.pathname)),contentType:'text/css'});
     return r.abort();
    });
    await p.goto(origin+'/trading-quizzes');
    if(large)await p.addStyleTag({content:'html{font-size:200%}'});
    const activate=async el=>{if(phone)await el.tap();else{await el.focus();await p.keyboard.press('Enter');}};
    await activate(p.locator('#startQuizBtn'));
    for(let i=0;i<10;i++){
     const {q,i:index,n}=await p.evaluate(()=>window.quizFixtureRead());
     assert.equal(index,i);assert.equal(n,10);
     await activate(p.locator('#optionsWrap button').nth(i%2===0?q.correctIndex:(q.correctIndex+1)%q.options.length));
     await activate(p.locator('#nextBtn'));
    }
    const cards=p.locator('#reviewList .review-card');
    assert.equal(await cards.count(),10);
    assert.equal(await p.locator('#scoreValue').innerText(),'5/10');
    if(large)assert.ok(await p.locator('html').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=31));
    const geometry=await cards.evaluateAll(list=>list.map(card=>{
      const top=card.querySelector('.review-top'), heading=top.querySelector('h3'), badge=top.querySelector('.review-status');
      const b=badge.getBoundingClientRect(),t=top.getBoundingClientRect();
      const h=heading.getBoundingClientRect();
      return {stacked:b.top>=h.bottom-1,fit:top.scrollWidth<=top.clientWidth+1&&card.scrollWidth<=card.clientWidth+1,ratio:h.width/t.width};
    }));
    if(phone){
      assert.ok(geometry.every(x=>x.stacked&&x.fit&&x.ratio>.95),'each phone question gets the full row and its status stays inside the card');
    }else{
      assert.ok(geometry.every(x=>!x.stacked&&x.fit),'desktop keeps status beside the question');
    }
    const checkbox=p.locator('#reviewMissedOnly');
    await checkbox.check();
    assert.equal(await cards.filter({visible:true}).count(),5);assert.equal(await cards.locator('h3').count(),10);
    assert.equal(await p.locator('#reviewList .review-card.bad:visible').count(),5);
    await checkbox.uncheck();assert.equal(await cards.filter({visible:true}).count(),10);
    assert.deepEqual(errors,[]);
    console.log('PASS quiz review',width,large?'at 200% root text':'at default text');
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
