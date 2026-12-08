// Site-wide email verification check. Loaded on every page by company-products.js, but only
// when this browser has signed in before, so guests never download the sign-in SDK for it.
// A signed-in email/password account that has not confirmed its address is sent to
// /auth/verify; the server refuses its writes either way (Firestore rules, account sync).
import {auth, authPersistenceReady} from '/auth/firebase.js?v=20261206-clean-urls-1';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {needsVerification, exemptPath, verifyUrl} from '/assets/js/account-security.js?v=20261206-clean-urls-1';

if (!exemptPath()) {
  await authPersistenceReady;
  let checked = false;
  onAuthStateChanged(auth, async user => {
    if (!needsVerification(user)) return;
    // The flag can be stale in this tab if the link was clicked elsewhere; ask Firebase once.
    if (!checked) { checked = true; try { await user.reload(); } catch {} if (!needsVerification(auth.currentUser)) { try { await auth.currentUser.getIdToken(true); } catch {} return; } }
    location.replace(verifyUrl());
  });
}
