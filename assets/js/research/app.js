import {$,toast} from './shared.js?v=20261206-clean-urls-1';
import {store} from './store.js?v=20261210-account-home-trader-1';
import {initializeFinancials,renderScreen} from './financials.js?v=20261210-account-home-trader-1';
import {refreshHeatmap} from './markets.js?v=20261210-account-home-trader-1';
import {renderAssistant,checkAI} from './assistant.js?v=20261210-account-home-trader-1';
import './strategy.js?v=20261206-clean-urls-1';
import {renderPortfolio,refreshPortfolio,renderAlerts,checkAlerts} from './personal.js?v=20261210-account-home-trader-1';
import {currentRoute,updatePageIdentity,enableRouteNavigation} from './navigation.js?v=20261210-product-seo-1';
const names=['financials','screener','heatmap','assistant','strategy','portfolio','alerts'];let active=null;
let lastPath=null;
function navigate(){
  const route=currentRoute();
  const fallback=location.hash==='#sources'&&lastPath===location.pathname&&active?active:route.panel;
  const name=names.includes(location.hash.slice(1))?location.hash.slice(1):fallback;
  lastPath=location.pathname;updatePageIdentity(route);
  for(const panel of document.querySelectorAll('.desk-panel'))panel.hidden=panel.id!=='panel-'+name;
  for(const link of document.querySelectorAll('#desk-nav a')){if(link.dataset.panel===name)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
  const changed=active!==name;active=name;
  if(!changed)return;
  if(name==='screener')renderScreen();
  if(name==='heatmap')refreshHeatmap();
  if(name==='assistant'){renderAssistant();checkAI();}
  if(name==='portfolio'){renderPortfolio();refreshPortfolio();}
  if(name==='alerts'){renderAlerts();checkAlerts(true);}
}
addEventListener('hashchange',navigate);
enableRouteNavigation(navigate);
store.initialize().catch(()=>toast('Your local workspace could not open. Public research tools remain available.'));
initializeFinancials();renderPortfolio();renderAlerts();renderAssistant();navigate();
