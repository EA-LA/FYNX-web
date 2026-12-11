// Bridge between the Terminal (classic scripts) and FYNX's account notification system.
// Everything goes through the existing modules: account-system.js (notification engine: Firestore
// users/{uid}/notifications, preferences, de-duplication, burst limit, browser delivery) and account-sync.js
// (the account's private records: watchlists, notification preferences, Research Desk alert rules).
import {
  auth, bootstrapAccount, listenNotifications, markNotificationRead, markAllNotificationsRead, addNotification,
  getNotificationPreferences, saveNotificationPreferences, requestBrowserNotificationPermission
} from '../account-system.js?v=20261210-account-home-trader-1';
import {sync, subscribe, save, accountData, connected} from '../account-sync.js?v=20261210-sync-quota-1';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';

const ID = 'terminal-default';
const userCbs = new Set(), itemCbs = new Set(), accountCbs = new Set();
let user = null, off = null, prefs = null, generation = 0;
const current = (uid, epoch) => !!uid && generation === epoch && user?.uid === uid && auth.currentUser?.uid === uid;
const accountReady = () => !!user && auth.currentUser?.uid === user.uid && sync.uid === user.uid;
function activeUid() { const uid = user?.uid; if (!current(uid, generation)) throw Error('Account changed.'); return uid; }

function accountState() {
  const ready = accountReady();
  const records = ready ? sync.records('newsWatchlists') || [] : [];
  const followed = window.FynxAlertsCore.followedFrom(records);
  const rules = (ready ? accountData('notificationPreferences')?.researchAlerts?.rules || [] : []).filter(r => r && r.enabled);
  return {followed, rules, prefs: user && auth.currentUser?.uid === user.uid ? prefs : null};
}
const emitAccount = () => { const s = accountState(); for (const cb of accountCbs) cb(s); };

onAuthStateChanged(auth, async u => {
  const epoch = ++generation;
  if (off) { off(); off = null; }
  user = u && !u.isAnonymous ? {uid: u.uid} : null; prefs = null;
  const uid = user?.uid;
  for (const cb of userCbs) cb(user);
  for (const cb of itemCbs) cb([]);
  emitAccount();
  if (!uid) return;
  try { await bootstrapAccount(u); } catch { return; }
  if (!current(uid, epoch)) return;
  off = listenNotifications(uid, items => { if (current(uid, epoch)) for (const cb of itemCbs) cb(items); }, 40, () => {});
  let loaded = null;
  try { await connected; if (!current(uid, epoch)) return; loaded = await getNotificationPreferences(uid); } catch {}
  if (!current(uid, epoch)) return;
  prefs = loaded;
  emitAccount();
});
subscribe(() => emitAccount());

window.FynxNotifyBridge = {
  onUser(cb) { userCbs.add(cb); cb(user); },
  onNotifications(cb) { itemCbs.add(cb); },
  onAccount(cb) { accountCbs.add(cb); cb(accountState()); },
  markRead: async id => markNotificationRead(activeUid(), id, true),
  markAllRead: async ids => markAllNotificationsRead(activeUid(), ids),
  emit: async payload => addNotification(activeUid(), payload),
  async savePrefs(patch) {
    const uid = user?.uid, epoch = generation;
    if (!current(uid, epoch)) throw Error('Sign in first.');
    const next = {...(await getNotificationPreferences(uid)), ...patch};
    if (!current(uid, epoch)) throw Error('Account changed.');
    await saveNotificationPreferences(uid, next);
    if (!current(uid, epoch)) throw Error('Account changed.');
    prefs = next; emitAccount(); return next;
  },
  requestDesktop: () => requestBrowserNotificationPermission(),
  terminalList: () => (accountReady() ? accountData('newsWatchlists', ID)?.symbols || [] : []).map(s => String(s).toUpperCase()),
  async saveTerminalList(symbols) {
    const uid = activeUid(), epoch = generation;
    if (!accountReady()) throw Error('Account is still loading.');
    await save('newsWatchlists', ID, {name: 'Terminal watchlist', symbols, influencesNews: true});
    if (current(uid, epoch)) emitAccount();
  }
};
window.dispatchEvent(new Event('fynx:notify-bridge'));
