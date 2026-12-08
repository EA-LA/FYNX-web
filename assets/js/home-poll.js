// Daily community vote: "Where will the S&P 500 close today?"
// One vote per signed-in account per New York trading day, changeable until the day ends.
// Counts come from Firestore aggregate queries; results feed the FYNX Mood Index.
import {auth, app} from '../../auth/firebase.js?v=20261206-clean-urls-1';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {getFirestore, collection, doc, getDoc, setDoc, serverTimestamp, query, where, getCountFromServer} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';

const host = document.getElementById('heVote');
const db = getFirestore(app);
const nyDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
let user = null, mine = null, counts = null, state = 'loading', message = '', epoch = 0, loadedDay = null;

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; };
function countsIncludeMine() {
  // Own document and aggregate queries are independent snapshots. Never imply a
  // split when the totals do not yet include the signed-in user's vote.
  return counts && (!mine || ((mine === 'bull' || mine === 'bear') && counts[mine] > 0));
}
function share() {
  const detail = countsIncludeMine() ? {available: true, bull: counts.bull, bear: counts.bear, total: counts.bull + counts.bear, mine} : {available: false};
  try { document.dispatchEvent(new CustomEvent('fynx:community-poll', {detail})); } catch {}
}

async function load() {
  const request = ++epoch, day = nyDay();
  if (!user) { state = 'guest'; loadedDay = null; counts = null; mine = null; message = ''; draw(); share(); return; }
  // A different New York day or account must never inherit the old selection.
  if (loadedDay !== day) {
    loadedDay = day; counts = null; mine = null; message = ''; share();
  }
  state = 'loading'; draw();
  try {
    const votes = collection(db, 'communityVotes', day, 'votes');
    const [own, bull, bear] = await Promise.all([
      getDoc(doc(votes, user.uid)),
      getCountFromServer(query(votes, where('side', '==', 'bull'))),
      getCountFromServer(query(votes, where('side', '==', 'bear')))
    ]);
    if (request !== epoch) return;
    if (day !== nyDay()) return load();
    mine = own.exists() ? own.data().side : null;
    counts = {bull: bull.data().count, bear: bear.data().count};
    state = 'ready'; message = '';
  } catch (error) {
    if (request !== epoch) return;
    if (day !== nyDay()) return load();
    counts = null; mine = null;
    state = error?.code === 'permission-denied' ? 'closed' : 'error';
  }
  draw(); share();
}

async function vote(side) {
  if (!user || state !== 'ready') return;
  const day = nyDay(), previous = mine;
  // The visible buttons may have been rendered before midnight ET.
  if (day !== loadedDay) return load();
  const request = ++epoch;
  state = 'saving'; draw();
  try {
    await setDoc(doc(db, 'communityVotes', day, 'votes', user.uid), {side, at: serverTimestamp()});
    if (request !== epoch) return;
    if (day !== nyDay()) return load();
    message = previous && previous !== side ? 'Vote changed.' : 'Vote counted.';
    await load();
  } catch {
    if (request !== epoch) return;
    if (day !== nyDay()) return load();
    state = 'ready'; message = 'Your vote could not be saved. Try again.'; draw();
  }
}

function draw() {
  if (!host) return;
  host.replaceChildren();
  host.append(el('p', 'he-vote-q', 'Where will the S&P 500 close today?'));
  if (state === 'guest') {
    const p = el('p', 'he-muted'), a = el('a', 'he-inline', 'Sign in');
    a.href = '/auth/login?returnTo=%2Fhome.html';
    p.append(a, document.createTextNode(' to vote and see how FYNX traders lean today. One vote per account per day.'));
    host.append(p); return;
  }
  if (state === 'closed') { host.append(el('p', 'he-muted', 'Community voting is being switched on. Check back shortly.')); return; }
  if (state === 'error') {
    const p = el('p', 'he-muted', 'The vote could not load. '), b = el('button', 'he-text-btn', 'Retry');
    b.type = 'button'; b.addEventListener('click', load); p.append(b); host.append(p); return;
  }
  const buttons = el('div', 'he-vote-buttons');
  for (const [side, label] of [['bull', 'Higher ▲'], ['bear', 'Lower ▼']]) {
    const b = el('button', 'he-vote-btn he-vote-' + side + (mine === side ? ' is-mine' : ''), label);
    b.type = 'button'; b.disabled = state !== 'ready'; b.setAttribute('aria-pressed', String(mine === side));
    b.addEventListener('click', () => vote(side));
    buttons.append(b);
  }
  host.append(buttons);
  if (state === 'loading' && !counts) { host.append(el('p', 'he-muted', 'Loading today\'s vote…')); return; }
  if (counts) {
    const total = counts.bull + counts.bear;
    if (!mine) host.append(el('p', 'he-muted', total ? `${total} vote${total === 1 ? '' : 's'} so far. Vote to see the split.` : 'Be the first to vote today.'));
    else if (!countsIncludeMine()) {
      host.append(el('p', 'he-note', 'Your vote is recorded. Community totals are temporarily unavailable; check back shortly.'));
    } else {
      const bullPct = Math.round(counts.bull / total * 100);
      const bar = el('div', 'he-split'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `${bullPct}% higher, ${100 - bullPct}% lower`);
      const b1 = el('span', 'bull'); b1.style.width = bullPct + '%'; const b2 = el('span', 'bear'); b2.style.width = (100 - bullPct) + '%';
      bar.append(b1, b2);
      const legend = el('p', 'he-split-legend'); legend.append(el('b', 'terminal-up', `Higher ${bullPct}%`), el('b', 'terminal-down', `Lower ${100 - bullPct}%`));
      host.append(bar, legend, el('p', 'he-note', `${total} vote${total === 1 ? '' : 's'} today (New York day). You can change your vote until midnight ET.`));
    }
  }
  if (message) { const m = el('p', 'he-note'); m.setAttribute('role', 'status'); m.textContent = message; host.append(m); }
}

draw();
onAuthStateChanged(auth, u => {
  const next = u && !u.isAnonymous ? u : null;
  if (user?.uid !== next?.uid) loadedDay = null;
  else if (state === 'saving') return;
  user = next;
  load();
});
// Never let a polling read supersede an in-flight write for the same session.
setInterval(() => { if (!document.hidden && user && state !== 'saving') load(); }, 120000);
