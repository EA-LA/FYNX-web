/* Five-second strip movement; actual prices refresh at the source/cache cadence. */
(function () {
  'use strict';
  let latest, rendered, renderedAgeKey, refresh, motion;
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const format=q=>q.price.toLocaleString('en-US',{minimumFractionDigits:['EURUSD=X','GBPUSD=X'].includes(q.symbol)?4:2,maximumFractionDigits:['EURUSD=X','GBPUSD=X'].includes(q.symbol)?4:2});
  const change=q=>q.changePercent===null?'—':`${q.changePercent>0?'▲ ':q.changePercent<0?'▼ ':''}${Math.abs(q.changePercent).toFixed(2)}%`;
  // The feed can be fetched recently while an individual exchange quote is hours old.
  // Make its source age visible on touch screens, where hover-only titles do not work.
  const olderSource=(quote,now)=> {
    const time=Date.parse(quote?.asOf);
    return Number.isFinite(time)&&now-time>45*60000;
  };
  function move(direction=1){
    const track=document.querySelector('.terminal-ticker-track');if(!track)return;
    const max=track.scrollWidth-track.clientWidth;
    if(max<=0)return;
    const next=direction>0?(track.scrollLeft>=max-2?0:Math.min(max,track.scrollLeft+185)):(track.scrollLeft<=2?max:Math.max(0,track.scrollLeft-185));
    track.scrollTo({left:next,behavior:reduced?.matches?'auto':'smooth'});
  }
  function render(data) {
    const host=document.querySelector('[data-terminal-ticker]');if(!host)return;
    const now=Date.now();
    // A cached snapshot can cross the source-age threshold without changing identity.
    const ageKey=window.FynxTerminalData.instruments.map(item=>olderSource(data.quotes[item.symbol],now)?'1':'0').join('');
    if(rendered===data&&renderedAgeKey===ageKey&&host.querySelector('.terminal-ticker-track'))return;
    const previous=rendered;rendered=data;renderedAgeKey=ageKey;
    let olderCount=0;
    const track=document.createElement('div');track.className='terminal-ticker-track';track.tabIndex=0;track.setAttribute('aria-label','Global market quotes. Scroll to see more.');
    const inner=document.createElement('div');inner.className='terminal-ticker-inner';
    const label=document.createElement('a');label.href='/tools/research-heatmap.html';label.className='terminal-ticker-label';label.textContent='Global markets';inner.append(label);
    for(const item of window.FynxTerminalData.instruments){
      const q=data.quotes[item.symbol],older=olderSource(q,now),a=document.createElement('a');a.href='/tools/research-heatmap.html';a.className='terminal-ticker-item';
      if(older)olderCount++;
      const name=document.createElement('strong');name.textContent=item.shortName+(item.group==='ETF'?' ETF':'')+(older?' · Older':'');
      const price=document.createElement('span');price.textContent=q?format(q):'Updating…';
      const movement=document.createElement('span');movement.textContent=q?change(q):'—';
      if(q){movement.className=q.changePercent>0?'terminal-up':q.changePercent<0?'terminal-down':'';a.title=`${item.name} · ${q.currency} · ${q.source} · As of ${new Date(q.asOf).toLocaleString()} · ${q.basis}${q.delayed?' · Delayed':' · Indicative'}${data.stale?' · Saved quote':''}${older?' · Older source quote':''}`;
        if(previous?.quotes[item.symbol]&&previous.quotes[item.symbol].price!==q.price)price.classList.add('terminal-price-changed');}
      a.append(name,price,movement);inner.append(a);
    }
    const status=document.createElement('small');status.className='terminal-ticker-status';status.textContent=data.status==='unavailable'?'Reconnecting to market quotes…':`${data.stale?'Saved':'Indicative / may be delayed'}${olderCount?' · '+olderCount+' older source quote'+(olderCount===1?'':'s'):''} · ${data.fetchedAt?new Date(data.fetchedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''} · Checks every minute`;
    inner.append(status);track.append(inner);
    const controls=document.createElement('div');controls.className='terminal-ticker-controls';
    for(const [text,label,action] of [['‹','Previous market quotes',()=>move(-1)],['›','Next market quotes',()=>move(1)]]){
      const button=document.createElement('button');button.type='button';button.textContent=text;button.setAttribute('aria-label',label);
      button.addEventListener('click',action);controls.append(button);
    }
    // Replacing the snapshot must not strand keyboard/VoiceOver users on <body>.
    // The ticker always renders the same focusable slots: track, label,
    // instrument links, then previous/next controls.
    const focusSelector = '.terminal-ticker-track, .terminal-ticker-label, .terminal-ticker-item, .terminal-ticker-controls button';
    const focusedSlot = [...host.querySelectorAll(focusSelector)].indexOf(document.activeElement);
    const left=host.querySelector('.terminal-ticker-track')?.scrollLeft||0;
    host.replaceChildren(track,controls);
    track.scrollLeft=left;
    if(focusedSlot!==-1)host.querySelectorAll(focusSelector)[focusedSlot]?.focus({preventScroll:true});
  }
  function start(){if(document.hidden||!window.FynxTerminalData||!document.body.hasAttribute('data-fynx-terminal'))return;window.FynxTerminalData.loadQuotes().then(data=>{latest=data;render(data);document.dispatchEvent(new CustomEvent('fynx:terminal-quotes',{detail:data}));}).catch(()=>{const status=document.querySelector('.terminal-ticker-status');if(status)status.textContent='Quote refresh unavailable · Previous source times still apply';});}
  function timers(){if(!refresh)refresh=setInterval(start,60000);if(!motion)motion=setInterval(()=>{const host=document.querySelector('[data-terminal-ticker]');if(!document.hidden&&!reduced?.matches&&host&&!host.contains(document.activeElement))move();},5000);}
  document.addEventListener('fynx:terminal-header',()=>{if(latest)render(latest);});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)start();});
  window.addEventListener('pagehide',()=>{clearInterval(refresh);clearInterval(motion);refresh=motion=null;});
  window.addEventListener('pageshow',()=>{timers();start();});
  timers();if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
