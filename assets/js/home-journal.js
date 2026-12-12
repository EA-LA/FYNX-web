import {auth,app} from '../../auth/firebase.js?v=20261206-clean-urls-1';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {getFirestore,collection,onSnapshot} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';
const status=document.getElementById('homeStatsStatus');
function recordedCurrency(trade){
 const code=typeof trade.currency==='string'?trade.currency.trim().toUpperCase():'';
 return /^[A-Z]{3}$/.test(code)&&code!=='XXX'?code:null;
}
function render(trades,available=false){
 const values=trades.map(t=>t.pl??t.pnl);
 const complete=available&&values.every(value=>(typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isFinite(Number(value)));
 const currencies=trades.map(recordedCurrency);
 const currency=currencies[0];
 const missingCurrency=currencies.includes(null);
 const mixedCurrency=new Set(currencies.filter(Boolean)).size>1;
 // A win is still positive within its own unit, but the amounts cannot be added across units.
 const pnl=complete&&currency&&!missingCurrency&&!mixedCurrency?values.reduce((sum,value)=>sum+Number(value),0):null;
 document.getElementById('homePnl').textContent=Number.isFinite(pnl)
  ?pnl.toLocaleString('en-US',{style:'currency',currency,currencyDisplay:currency==='USD'?'symbol':'code'}):'—';
 document.getElementById('homeTrades').textContent=trades.length;
 document.getElementById('homeWinRate').textContent=complete&&trades.length?(values.filter(value=>Number(value)>0).length/trades.length*100).toFixed(1)+'%':'—';
 if(!complete)return 'Some trades have no recorded realized P/L. Complete those records in Journal to view your results.';
 if(missingCurrency)return 'Some trades have no recorded currency. Combined P/L is unavailable. Review your trades in Journal.';
 if(mixedCurrency)return 'Trades use different currencies. Combined P/L is unavailable. Review your trades in Journal.';
 return null;
}
// Shares the same snapshot with the Home desk rail so it never opens a second subscription.
let latest = {state:'waiting', trades:[]};
function announce() {
 if (typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('fynx:home-journal',{detail:latest}));
}
function share(state,trades=[]){
 latest = {state,trades};
 announce();
}
document.addEventListener?.('fynx:request-home-journal', announce);
const retry = document.getElementById('homeJournalRetry');
let stop, epoch = 0, userForView = null, verifiedUid = null;

function showRetry(visible, loading = false) {
 if (!retry) return;
 retry.hidden = !visible;
 retry.disabled = loading;
 retry.textContent = loading ? 'Reconnecting…' : 'Retry journal sync';
}

function connect(user, manual = false) {
 // Every new subscription invalidates callbacks from the prior user or attempt.
 const request = ++epoch;
 stop?.();
 stop = null;
 showRetry(manual && !!user, manual && !!user);
 // Keep the last verified figures visible during a same-account retry.
 // Clear them immediately on sign-out or whenever the account changes.
 const preserve = !!user && verifiedUid === user.uid;
 if (!preserve) {
  render([]);
  verifiedUid = null;
  if (user) share('waiting');
 }
 if (!user) {
  status.textContent = 'Sign in to load your results.';
  share('signed-out');
  return;
 }
 status.textContent = manual
  ? preserve ? 'Reconnecting to your saved journal… Showing previously synced figures until updated.' : 'Reconnecting to your saved journal…'
  : preserve ? 'Refreshing your saved journal… Showing previously synced figures until updated.' : 'Loading your saved journal…';
 const failed = () => {
  if (request !== epoch) return;
  stop?.();
  stop = null;
  // Preserve the last verified figures, but label them as potentially stale.
  status.textContent = 'Journal sync unavailable. Displayed figures may be out of date. Retry to reconnect.';
  showRetry(true);
  share('unavailable');
 };
 try {
  stop = onSnapshot(
   collection(getFirestore(app), 'users', user.uid, 'trades'),
   snapshot => {
    if (request !== epoch) return;
    const trades = snapshot.docs.map(d => d.data());
    const note = render(trades, true);
    share('synced', trades);
    verifiedUid = user.uid;
    status.textContent = note || (snapshot.empty ? 'Record your first trade in Journal.' : 'Synced with your saved journal');
    showRetry(false);
   },
   failed
  );
 } catch {
  failed();
 }
}

render([]);
showRetry(false);
onAuthStateChanged(auth, user => {
 userForView = user;
 connect(user);
});
retry?.addEventListener('click', () => {
 const user = auth.currentUser;
 if (!user || user.uid !== userForView?.uid) {
  // Do not reconnect the old account while Firebase is changing sessions.
  userForView = user || null;
  connect(userForView);
  return;
 }
 connect(user, true);
});
