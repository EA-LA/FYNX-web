// Verify-email page: shown to email/password accounts until they confirm their address.
// It sends (and re-sends, at most once a minute) the Firebase verification email, notices
// the confirmation by itself, refreshes the ID token so the server sees email_verified,
// and then returns the person to the page they were on.
import {auth, authPersistenceReady} from './firebase.js?v=20261206-clean-urls-1';
import {onAuthStateChanged, sendEmailVerification, signOut} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {needsVerification, sendVerification, resendWait} from '../assets/js/account-security.js?v=20261206-clean-urls-1';
import {safeReturnTo} from '../assets/js/route-utils.js?v=20261206-clean-urls-1';

const $ = id => document.getElementById(id);
const status = $('status'), lead = $('lead'), check = $('check'), resend = $('resend');
const params = new URLSearchParams(location.search);
const target = () => safeReturnTo(params.get('returnTo') || '/home');
const say = (text, kind = '') => { status.textContent = text; if (kind) status.dataset.kind = kind; else delete status.dataset.kind; };
let poll = null, tick = null, finished = false;

function show(...ids) { for (const id of ['steps', 'check', 'resend', 'other']) $(id).hidden = !ids.includes(id); }
function countdown(uid) {
  clearInterval(tick);
  const paint = () => { const wait = resendWait(uid); resend.disabled = wait > 0; resend.textContent = wait ? `Resend in ${wait}s` : 'Resend verification email'; if (!wait) clearInterval(tick); };
  paint(); tick = setInterval(paint, 1000);
}
async function done() {
  if (finished) return; finished = true;
  clearInterval(poll);
  // A fresh token carries email_verified=true, which Firestore rules and account sync require.
  try { await auth.currentUser?.getIdToken(true); } catch {}
  show(); lead.textContent = 'Your email is verified. Taking you back…';
  say('Email verified. Welcome to FYNX.', 'ok');
  setTimeout(() => location.replace(target()), 900);
}
async function refresh(manual) {
  const user = auth.currentUser; if (!user) return;
  try { await user.reload(); } catch (error) { if (manual) say(error?.code === 'auth/network-request-failed' ? 'You seem to be offline. Try again when connected.' : 'We couldn’t check right now. Try again in a moment.', 'error'); return; }
  if (!needsVerification(auth.currentUser)) return done();
  if (manual) say('Not verified yet. Click the link in the email first — it can take a minute to arrive.', 'error');
}
async function send(user, quiet) {
  try {
    const result = await sendVerification({sendEmailVerification}, user, location.origin + '/auth/verify' + location.search);
    if (result.sent && !quiet) say('Verification email sent. Check your inbox and spam folder.', 'ok');
    if (!result.sent && !quiet) say(`You can send another email in ${result.wait} seconds.`, 'error');
  } catch (error) {
    if (!quiet) say(error?.code === 'auth/too-many-requests' ? 'Too many emails were sent. Wait a few minutes, then try again.' : 'The email couldn’t be sent. Try again in a minute.', 'error');
  }
  countdown(user.uid);
}

await authPersistenceReady;
onAuthStateChanged(auth, async user => {
  clearInterval(poll);
  if (!user) {
    lead.textContent = 'Sign in first, then verify your email address.';
    show(); const a = document.createElement('a'); a.className = 'btn primary'; a.textContent = 'Sign in'; a.href = '/auth/login?returnTo=' + encodeURIComponent('/auth/verify' + location.search); check.before(a);
    return;
  }
  if (!needsVerification(user)) return done();
  lead.replaceChildren('We sent a verification link to ', Object.assign(document.createElement('span'), {className: 'email', textContent: user.email || 'your email'}), '. Confirm it to start using your FYNX account.');
  show('steps', 'check', 'resend', 'other');
  // Send automatically once when the person arrives without a recent email (for example, after signing in again).
  if (!resendWait(user.uid) && params.get('sent') !== '1') await send(user, true);
  countdown(user.uid);
  poll = setInterval(() => { if (!document.hidden) refresh(false); }, 5000);
});
check.addEventListener('click', async () => { check.disabled = true; check.textContent = 'Checking…'; await refresh(true); check.disabled = false; check.textContent = 'I’ve verified my email'; });
resend.addEventListener('click', () => { const user = auth.currentUser; if (user) send(user, false); });
$('signout').addEventListener('click', async () => { try { await signOut(auth); } catch {} try { localStorage.removeItem('fynx_auth_email'); } catch {} location.assign('/auth/login'); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
