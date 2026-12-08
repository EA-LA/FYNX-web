import { withMfa } from "../assets/js/mfa.js?v=20261206-clean-urls-1";
import { auth, authPersistenceReady } from "./firebase.js?v=20261206-clean-urls-1";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

await authPersistenceReady;

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return withMfa(() => signInWithPopup(auth, provider));
}

export async function loginWithEmail(email, password) {
  return withMfa(() => signInWithEmailAndPassword(auth, email, password));
}

export async function signupWithEmail(email, password) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export async function resetPassword(email) {
  return sendPasswordResetEmail(auth, email, { url: 'https://www.fynxfinanceworld.com/auth/login' });
}
