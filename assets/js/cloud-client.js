import { app, auth } from '../../auth/firebase.js?v=20261206-clean-urls-1';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js';
const functions = getFunctions(app, 'us-central1');
export async function cloudCall(name, data, { expectedUid } = {}) {
  await auth.authStateReady();
  if (!auth.currentUser) throw new Error('Sign in to use cloud sync.');
  if (expectedUid && auth.currentUser.uid !== expectedUid) throw new Error('Your account changed. Reload your progress before saving.');
  try { return (await httpsCallable(functions, name, {timeout:30000})(data)).data; }
  catch(error) { window.FynxMonitor?.report('save','cloud-save',error); throw error; }
}
export { auth };
