/* Shared account security rules for the website sign-in pages, the Terminal gate and the
   verify-email page, so every entry point applies exactly the same checks.
   These run in the browser for fast feedback; the server side enforces the same outcome:
   Firestore rules and account sync refuse writes from email accounts that are not verified. */

// Email/password accounts must prove they own the address. Google and Apple verify it themselves.
export function needsVerification(user) {
  if (!user || user.isAnonymous || user.emailVerified) return false;
  return (user.providerData || []).some(p => p?.providerId === 'password');
}

// Throwaway inbox services used to create fake accounts. Kept short and well known on purpose.
const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'sharklasers.com', 'grr.la',
  '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.net', 'tempmailo.com',
  'throwawaymail.com', 'yopmail.com', 'yopmail.net', 'yopmail.fr', 'getnada.com', 'nada.email', 'dispostable.com',
  'trashmail.com', 'trashmail.de', 'mailnesia.com', 'maildrop.cc', 'mintemail.com', 'mohmal.com', 'emailondeck.com',
  'fakeinbox.com', 'fakemail.net', 'spamgourmet.com', 'mytemp.email', 'tempinbox.com', 'mailcatch.com', 'moakt.com',
  'burnermail.io', 'inboxkitten.com', 'discard.email', 'tmpmail.org', 'tmpmail.net', 'tmails.net', 'emailfake.com',
  'mail.tm', 'mail.gw', 'linshiyouxiang.net', 'byom.de', 'mailpoof.com', 'getairmail.com', 'spambox.us', 'example.com',
  'example.org', 'example.net', 'test.com'
]);
export function emailProblem(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return 'Enter a full email address, like name@example.com.';
  const domain = value.split('@').pop();
  if (DISPOSABLE.has(domain) || [...DISPOSABLE].some(d => domain.endsWith('.' + d))) return 'Use a permanent email address. Temporary inboxes can’t be verified for a FYNX account.';
  return '';
}

const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop', 'iloveyou', 'letmein123', 'welcome123', 'admin123', 'abc12345', 'fynx1234', 'fynxfinance', 'trading123', 'forex123']);
// At least 10 characters, 3 of 4 character types, not a common password, not built from the email.
export function passwordProblem(password, email = '') {
  const pw = String(password || '');
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 128) return 'Use 128 characters or fewer.';
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
  if (kinds < 3) return 'Mix at least three of: lowercase, uppercase, numbers and symbols.';
  const lower = pw.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z0-9]/g, ''))) return 'That password is too common. Choose something unique.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'Don’t include your email name in your password.';
  if (/(.)\1{3,}/.test(pw)) return 'Avoid repeating the same character four or more times.';
  return '';
}
export const PASSWORD_HINT = 'At least 10 characters, mixing three of: lowercase, uppercase, numbers and symbols.';

// Repeated wrong passwords on this device lock the form for a growing time (Firebase also limits per account).
const LOCK_KEY = 'fynx.auth.lock';
function lockState() { try { return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}'); } catch { return {}; } }
export function noteFailedSignIn() {
  const s = lockState(), now = Date.now();
  if (!s.first || now - s.first > 3600000) { s.first = now; s.fails = 0; }
  s.fails = (s.fails || 0) + 1;
  if (s.fails >= 5) s.until = now + Math.min(900, 30 * 2 ** (s.fails - 5)) * 1000;
  try { localStorage.setItem(LOCK_KEY, JSON.stringify(s)); } catch {}
}
export function clearFailedSignIns() { try { localStorage.removeItem(LOCK_KEY); } catch {} }
export function lockedSeconds() { const until = lockState().until || 0; return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0; }

// One verification email per minute per account from this device.
const RESEND_KEY = 'fynx.auth.verifySent';
export function resendWait(uid) { try { const at = JSON.parse(localStorage.getItem(RESEND_KEY) || '{}')[uid] || 0; return Math.max(0, Math.ceil((at + 60000 - Date.now()) / 1000)); } catch { return 0; } }
export async function sendVerification(api, user, continueUrl) {
  const wait = resendWait(user.uid);
  if (wait) return {sent:false, wait};
  await api.sendEmailVerification(user, {url:continueUrl});
  try { const map = JSON.parse(localStorage.getItem(RESEND_KEY) || '{}'); map[user.uid] = Date.now(); localStorage.setItem(RESEND_KEY, JSON.stringify(map)); } catch {}
  return {sent:true, wait:60};
}

// Pages an unverified account can still open: the verify page itself, sign-in pages and legal/help pages.
export function exemptPath(path = location.pathname) {
  return /^\/auth\//.test(path) || /^\/(terms|privacy|contact|cookies|legal)(\.html)?$/.test(path);
}
export function verifyUrl(returnTo = location.pathname + location.search + location.hash) {
  const url = new URL('/auth/verify.html', location.origin);
  if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') && !/^\/auth\//.test(returnTo)) url.searchParams.set('returnTo', returnTo);
  return url.pathname + url.search;
}
