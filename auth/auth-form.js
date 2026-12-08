/* Bind the form before loading the SDK, so even a blocked SDK has useful feedback. */
(() => {
  const form = document.querySelector('#emailLoginForm, #emailSignupForm, #resetForm');
  if (!form) return;
  const signup = form.id === 'emailSignupForm', reset = form.id === 'resetForm';
  const status = document.createElement('p');
  status.id = 'authStatus'; status.className = 'auth-status';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  form.before(status);
  // Sign-up guidance shown before submitting: the real requirement (8+ characters, checked here and by Firebase),
  // a live check of it, and live confirmation matching. Messages are tied to the fields for screen readers.
  if (signup && form.elements.password && form.elements.confirm) {
    const pw = form.elements.password, cf = form.elements.confirm, em = form.elements.email;
    const rules = document.createElement('p'); rules.id = 'pwRules'; rules.className = 'auth-hint';
    const rule = document.createElement('span'); rule.className = 'auth-rule'; rule.textContent = 'At least 10 characters';
    rules.append(rule, document.createTextNode(' · Mix three of: lowercase, uppercase, numbers and symbols.'));
    const match = document.createElement('p'); match.id = 'pwMatch'; match.className = 'auth-hint'; match.setAttribute('aria-live', 'polite');
    const emailHint = document.createElement('p'); emailHint.id = 'emailHint'; emailHint.className = 'auth-hint'; emailHint.setAttribute('aria-live', 'polite');
    (pw.closest('.field') || pw.parentElement).append(rules); (cf.closest('.field') || cf.parentElement).append(match); if (em) (em.closest('.field') || em.parentElement).append(emailHint);
    pw.setAttribute('aria-describedby', 'pwRules'); cf.setAttribute('aria-describedby', 'pwMatch'); pw.minLength = 10; em?.setAttribute('aria-describedby', 'emailHint');
    const check = () => {
      const ok = pw.value.length >= 10; rule.dataset.ok = ok ? 'yes' : pw.value ? 'no' : '';
      rule.textContent = (ok ? '✓ ' : '') + 'At least 10 characters';
      if (!cf.value) { match.textContent = ''; delete match.dataset.ok; cf.removeAttribute('aria-invalid'); return; }
      const same = cf.value === pw.value; match.textContent = same ? '✓ Passwords match' : 'Passwords don’t match yet'; match.dataset.ok = same ? 'yes' : 'no';
      cf.setAttribute('aria-invalid', same ? 'false' : 'true');
    };
    pw.addEventListener('input', check); cf.addEventListener('input', check);
    em?.addEventListener('blur', () => { const v = em.value.trim(); const ok = !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); emailHint.textContent = ok ? '' : 'Enter a full email address, like name@example.com.'; em.setAttribute('aria-invalid', ok ? 'false' : 'true'); });
  }
  // Every button on the card, including Google/Apple after auth-pro.js moves them; labels are read when an
  // operation starts, so a failed Google or Apple attempt never leaves its button stuck on "Please wait…".
  const allButtons = () => [...document.querySelectorAll('.actions button, form button, .fx-providers button, #loginGoogle, #loginApple, #signupGoogle, #signupApple, #loginApp')];
  let busy = false, sdkPromise;
  const embedded = new URLSearchParams(location.search).get('embed') === '1' && window.parent !== window;
  const messages = {
    'auth/invalid-credential': 'The email or password is incorrect. Please try again or reset your password.',
    'auth/wrong-password': 'The email or password is incorrect. Please try again or reset your password.',
    'auth/user-not-found': 'The email or password is incorrect. Please try again or reset your password.',
    'auth/invalid-email': 'Enter a valid email address, such as you@example.com.',
    'auth/email-already-in-use': 'An account already uses this email. Sign in or reset your password.',
    'auth/weak-password': 'Choose a stronger password with at least 8 characters.',
    'auth/password-does-not-meet-requirements': 'This password does not meet the account requirements. Use a longer password with uppercase and lowercase letters, a number, and a symbol.',
    'auth/network-request-failed': 'We couldn’t connect. Check your internet connection and try again.',
    'auth/too-many-requests': 'Too many attempts. Please wait a few minutes, then try again.',
    'auth/user-disabled': 'This account is unavailable. Please contact FYNX support.',
    'auth/popup-closed-by-user': 'The sign-in window was closed. Try again when you’re ready.',
    'auth/cancelled-popup-request': 'Sign-in was cancelled. Please try again.',
    'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow popups for this site and try again.',
    'auth/account-exists-with-different-credential': 'Use the sign-in method you originally chose for this email.',
    'auth/operation-not-allowed': 'This sign-in method is currently unavailable. Please use email or another method.',
    'auth/unauthorized-domain': 'This sign-in method is currently unavailable on this address. Please use email.',
    'auth/internal-error': 'Sign-in hit a temporary problem. Please try again, or use email and password.',
    'auth/web-storage-unsupported': 'This browser is blocking the storage sign-in needs. Allow site data for fynxfinanceworld.com, or use email and password.',
    'auth/operation-not-supported-in-this-environment': 'This sign-in method doesn’t work in this browser window. Open the full sign-in page and try again.',
    'auth/missing-password': 'Enter your password.',
    'auth/user-token-expired': 'Your session expired. Please sign in again.',
    'auth/requires-recent-login': 'For your security, please sign in again.',
    'auth/invalid-verification-code': 'That code isn’t right. Check your authenticator app and try again.'
  };
  function report(message, success = false) {
    status.textContent = message; status.dataset.kind = success ? 'success' : 'error';
  }
  function loadSdk() {
    if (!sdkPromise) {
      let timer;
      const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject({code: "auth/network-request-failed"}), 15000); });
      sdkPromise = Promise.race([Promise.all([
      import('./firebase.js?v=20261206-clean-urls-1'),
      import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js'),
      import('../assets/js/mfa.js?v=20261206-clean-urls-1'),
      import('../assets/js/route-utils.js?v=20261206-clean-urls-1'),
      import('../assets/js/account-security.js?v=20261206-clean-urls-1')
    ]).then(async ([config, api, mfa, routes, security]) => {
      await config.authPersistenceReady;
      return { auth: config.auth, api, withMfa: mfa.withMfa, safeReturnTo: routes.safeReturnTo, security };
    }), deadline]).finally(() => clearTimeout(timer)).catch(error => { sdkPromise = null; throw error; });
    }
    return sdkPromise;
  }
  // Begin loading without allowing a rejected import to become an unhandled error.
  loadSdk().catch(error => {
    window.FynxMonitor?.report('auth', 'session-bootstrap', error);
    report('Sign-in couldn’t load. Check your connection, then try again or reload this page.');
  });
  const returnTo = new URLSearchParams(location.search).get('returnTo');
  document.querySelectorAll('a[href="./login"], a[href="./signup"], a[href="./forgot"]').forEach(link => {
    if (returnTo) { const url = new URL(link.href); url.searchParams.set('returnTo', returnTo); link.href = url; }
  });
  async function run(button, operation) {
    if (busy) return;
    if (!navigator.onLine) { report('You’re offline. Reconnect to continue.'); return; }
    const buttons = allButtons(), labels = new Map(buttons.map(item => [item, item.innerHTML]));
    busy = true; buttons.forEach(item => item.disabled = true);
    form.setAttribute('aria-busy', 'true'); button.textContent = reset ? 'Sending…' : 'Please wait…';
    status.textContent = '';
    try {
      const sdk = await loadSdk();
      const wait = reset ? 0 : sdk.security?.lockedSeconds?.() || 0;
      if (wait) { report(`Too many failed attempts on this device. Try again in ${wait} seconds, or reset your password.`); return; }
      await operation(sdk);
    } catch (error) {
      window.FynxMonitor?.report('auth', reset ? 'auth-reset' : signup ? 'auth-signup' : 'auth-login', error);
      if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(error?.code)) { try { (await loadSdk()).security?.noteFailedSignIn?.(); } catch {} }
      // Unknown problems name their code, so support can see exactly what went wrong.
      report(messages[error?.code] || error?.fynxMessage || `We couldn’t complete this request. Please try again.${error?.code ? ` (${error.code})` : ''}`);
    } finally {
      busy = false; buttons.forEach(item => { item.disabled = false; if (item.isConnected) item.innerHTML = labels.get(item); });
      form.removeAttribute('aria-busy');
    }
  }
  function enter(sdk) {
    try { localStorage.setItem('mode', 'live'); localStorage.setItem('fynx_auth_email', sdk.auth.currentUser?.email || ''); } catch {}
    sdk.security?.clearFailedSignIns?.();
    // Email accounts confirm their address before they can use FYNX.
    const target = sdk.security?.needsVerification?.(sdk.auth.currentUser) ? sdk.security.verifyUrl(sdk.safeReturnTo(returnTo)) : sdk.safeReturnTo(returnTo);
    // Inside the site-wide sign-in window: continue on the page the reader was on.
    let framed = false; try { framed = window.top !== window && window.top.location.origin === location.origin; } catch {}
    if (framed) { window.top.location.assign(target); return; }
    location.assign(target);
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy) return;
    const email = form.elements.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { report('Enter a valid email address, like name@example.com.'); form.elements.email.setAttribute('aria-invalid', 'true'); form.elements.email.focus(); return; }
    if (!form.reportValidity()) return;
    const password = form.elements.password?.value;
    if (signup && !form.elements.name.value.trim()) { report('Enter your display name.'); form.elements.name.focus(); return; }
    if (signup && password.length < 10) { report('Use at least 10 characters for your password.'); form.elements.password.setAttribute('aria-invalid', 'true'); form.elements.password.focus(); return; }
    if (signup && password !== form.elements.confirm.value) { report('Your passwords don’t match. Please re-enter them.'); form.elements.confirm.focus(); return; }
    run(form.querySelector('[type=submit]'), async sdk => {
      if (reset) {
        try { await sdk.api.sendPasswordResetEmail(sdk.auth, email, { url: 'https://www.fynxfinanceworld.com/auth/login' }); }
        catch (error) { if (error.code !== 'auth/user-not-found') throw error; }
        report('If an account exists for this email, you’ll receive a reset link. Check your inbox and spam folder.', true);
        return;
      }
      if (signup) {
        const emailIssue = sdk.security?.emailProblem?.(email) || '', passwordIssue = sdk.security?.passwordProblem?.(password, email) || '';
        if (emailIssue || passwordIssue) throw {fynxMessage: emailIssue || passwordIssue};
        const credential = await sdk.api.createUserWithEmailAndPassword(sdk.auth, email, password);
        try { await sdk.api.updateProfile(credential.user, { displayName: form.elements.name.value.trim() }); }
        catch { report('Your account was created. You can finish setting your name in Profile.', true); }
        // Same verification email the Terminal sign-up sends; failure to send never blocks the new account.
        // The verify page explains the next step; it re-sends if this first email fails.
        try { if (sdk.security?.sendVerification) await sdk.security.sendVerification(sdk.api, credential.user, location.origin + sdk.security.verifyUrl(sdk.safeReturnTo(returnTo))); else if (sdk.api.sendEmailVerification) await sdk.api.sendEmailVerification(credential.user, {url: location.origin + '/auth/verify'}); } catch {}
      } else await sdk.withMfa(() => sdk.api.signInWithEmailAndPassword(sdk.auth, email, password));
      enter(sdk);
    });
  });
  for (const provider of ['Google', 'Apple']) {
    const button = document.getElementById((signup ? 'signup' : 'login') + provider);
    button?.addEventListener('click', event => {
      // Safari and other browsers restrict sign-in pop-ups opened from inside a frame, so the
      // site-wide sign-in window hands Google and Apple to the full sign-in page.
      if (!embedded) return;
      event.stopImmediatePropagation();
      const full = new URL(location.pathname, location.origin);
      if (returnTo) full.searchParams.set('returnTo', returnTo);
      full.searchParams.set('provider', provider.toLowerCase());
      window.parent.postMessage({fynxAuth: 'navigate', url: full.pathname + full.search}, location.origin);
    }, true);
    button?.addEventListener('click', () => run(button, async sdk => {
      const instance = provider === 'Google' ? new sdk.api.GoogleAuthProvider() : new sdk.api.OAuthProvider('apple.com');
      await sdk.withMfa(() => sdk.api.signInWithPopup(sdk.auth, instance)); enter(sdk);
    }));
  }
  const wanted = new URLSearchParams(location.search).get('provider');
  if (!embedded && ['google', 'apple'].includes(wanted)) {
    const name = wanted === 'google' ? 'Google' : 'Apple', target = document.getElementById((signup ? 'signup' : 'login') + name);
    if (target) { requestAnimationFrame(() => target.focus()); report(`Choose “Continue with ${name}” to finish signing in.`, true); }
  }
  document.getElementById('loginApp')?.addEventListener('click', () => {
    const destination = new URL('../app-return', location.href);
    if (returnTo) destination.searchParams.set('returnTo', returnTo);
    const open = new URL('../open-app', location.href); open.searchParams.set('returnTo', destination.href); location.assign(open);
  });
  for (const input of form.querySelectorAll('input[type=password]')) {
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'password-toggle';
    toggle.textContent = 'Show'; toggle.setAttribute('aria-label', 'Show ' + (input.id === 'confirm' ? 'confirmation password' : 'password'));
    const wrap = document.createElement('div'); wrap.className = 'password-wrap'; input.before(wrap); wrap.append(input, toggle);
    toggle.addEventListener('click', () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; toggle.textContent = show ? 'Hide' : 'Show'; toggle.setAttribute('aria-pressed', String(show)); });
  }
})();
