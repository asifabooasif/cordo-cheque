// CORDO Cheque :: guard.js  The app lock on this phone, only when the owner turns it on: PIN, fingerprint or face, automatic locking, and an encrypted copy of the cheque list.
import { api as raw, DEMO } from './api.js';

const te = new TextEncoder(), td = new TextDecoder();
const b64 = b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const url = b => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), unurl = s => un64(s.replace(/-/g, '+').replace(/_/g, '/')), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
async function split(pin, salt) { // one PIN makes two keys: one to show the server, one that opens this phone's own copy
  const k = await crypto.subtle.importKey('raw', te.encode('cordo:' + pin), 'PBKDF2', false, ['deriveBits']), b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: 210000 }, k, 512);
  return { key: hex(b.slice(0, 32)), wrap: await crypto.subtle.importKey('raw', b.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
const seal = async (key, bytes) => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return b64(o); };
const unseal = async (key, s) => { const b = un64(s); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12)); };

export const LOCKS = [[0, 'At once'], [1, '1 minute'], [5, '5 minutes'], [15, '15 minutes']];
export const FACE = /iPhone|iPad/.test(navigator.userAgent) ? 'Face ID or Touch ID' : /Android/.test(navigator.userAgent) ? 'fingerprint' : 'fingerprint or face';

export function makeGuard({ esc, ic, buzz, move, store, blur, signedOut }) {
  const box = document.createElement('dialog'), cover = document.createElement('div'); box.id = 'lock'; box.setAttribute('aria-label', 'App lock'); cover.id = 'cover'; cover.popover = 'manual'; cover.innerHTML = '<img src="/icons/icon.svg" alt="">'; document.body.append(box, cover); box.addEventListener('cancel', e => e.preventDefault());
  let ck = null, busyNow = null, done = null, digits = '', mode = '', hid = 0, last = Date.now(), away = 0, opening = null; const veil = v => { cover.classList.toggle('on', v); try { v ? cover.showPopover() : cover.hidePopover(); } catch {} }; const G = { get on() { return store.get('cq_lock')?.v === 2; }, get unlocked() { return !!ck && !(busyNow && mode === 'enter'); }, get typing() { return digits.length > 0 || mode === 'make'; } };
  const setCk = async s => { ck = await crypto.subtle.importKey('raw', unurl(s), 'AES-GCM', false, ['encrypt', 'decrypt']); };
  // without a lock, the copy is still encrypted, with a key this phone keeps to itself
  const own = () => new Promise(ok => { try { const r = indexedDB.open('cordo', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => ok(null); r.onsuccess = () => { const db = r.result, g = db.transaction('k').objectStore('k').get('own'); g.onerror = () => ok(null); g.onsuccess = async () => { if (g.result) return ok(g.result); try { const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), t = db.transaction('k', 'readwrite'); t.objectStore('k').put(k, 'own'); t.oncomplete = () => ok(k); t.onerror = () => ok(null); } catch { ok(null); } }; }; } catch { ok(null); } });
  G.ready = async () => { if (!G.on && !ck && !DEMO) { if (store.get('cq_lock')) G.wipe(); ck = await own(); } };
  // ---------- the phone's own copy ----------
  G.save = async (k, v) => { if (DEMO) return; if (v === null) return localStorage.removeItem(k + ':x'); if (ck) try { localStorage.setItem(k + ':x', await seal(ck, te.encode(JSON.stringify(v)))); } catch {} };
  G.read = async k => { try { const s = localStorage.getItem(k + ':x'); return s && ck ? JSON.parse(td.decode(await unseal(ck, s))) : null; } catch { return null; } };
  G.wipe = () => { ck = null; for (const k of Object.keys(localStorage)) if (k.endsWith(':x') || ['cq_lock', 'cq_last', 'cq_brain'].includes(k)) localStorage.removeItem(k); };
  // ---------- calls to the server wait for the lock, and continue by themselves after it ----------
  G.api = async (...a) => { if (busyNow) await busyNow; if (opening) await opening; try { return await raw(...a); } catch (e) { if (e.status !== 423 || !e.applock) throw e; await G.lock(e); if (opening) await opening; return raw(...a); } };

  // ---------- the lock screen ----------
  const pad = () => `<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-k="${n}">${n}</button>`).join('')}<button data-k="bio" aria-label="Use ${FACE}" ${mode === 'enter' && store.get('cq_lock')?.bio ? '' : 'hidden'}>${ic('finger')}</button><button data-k="0" style="grid-column:2">0</button><button data-k="del" aria-label="Delete">${ic('back2')}</button></div>`;
  const paint = (title, sub, link = '') => { digits = ''; box.innerHTML = `<div class="lk"><img src="/icons/icon.svg" alt=""><h1 tabindex="-1" autofocus>${title}</h1><p class="ls" role="status">${sub}</p><div class="dots" aria-hidden="true">${'<i></i>'.repeat(6)}</div>${pad()}${link ? `<button class="link" data-k="${link[0]}">${link[1]}</button>` : ''}</div>`; show(); };
  const show = () => { if (!box.open) { document.activeElement?.blur?.(); box.showModal(); } veil(false); }, dots = () => box.querySelectorAll('.dots i').forEach((e, i) => e.classList.toggle('on', i < digits.length)), say = t => { const e = box.querySelector('.ls'); if (e) e.textContent = t; };
  const bad = t => { buzz([40, 60, 40]); say(t); digits = ''; dots(); const d = box.querySelector('.dots'); if (d) move(d, [0, -12, 12, -8, 8, 0].map(x => ({ transform: `translateX(${x}px)` })), 380); };
  const finish = () => { const f = done; done = busyNow = null; hid = 0; mode = ''; last = Date.now(); if (box.open) { const c = box.firstElementChild, a = move(box, [{ opacity: 1 }, { opacity: 0 }], 170); a.onfinish = () => { if (!busyNow) { box.close(); box.innerHTML = ''; } }; c && move(c, [{ transform: 'none' }, { transform: 'scale(1.04)' }], 170); } f?.(); };
  let full = null; // what to do with six digits
  async function key(k) {
    if (k === 'bio') return bio(); if (k === 'forgot') return forgot(); if (k === 'skip') return full?.('skip'); if (k === 'yes') return full?.('yes'); if (k === 'del') { digits = digits.slice(0, -1); return dots(); }
    if (digits.length > 5 || !full) return; buzz(5); digits += k; dots(); if (digits.length === 6) { const d = digits; await new Promise(r => setTimeout(r, 60)); await full(d); }
  }
  box.addEventListener('pointerdown', e => { const b = e.target.closest('[data-k]'); if (!b) return; b.classList.add('tap'); setTimeout(() => b.classList.remove('tap'), 140); if (/^\d$|^del$/.test(b.dataset.k)) { e.preventDefault(); key(b.dataset.k); } });
  box.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('[data-k]'); if (b && (e.detail === 0 || !/^\d$|^del$/.test(b.dataset.k))) key(b.dataset.k); });
  document.addEventListener('keydown', e => { if (!box.open) return; if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('del'); });
  async function forgot() { say('One moment'); try { await raw('logout', 'POST', {}); } catch (e) { if (e.offline) return bad('No internet. Try again when you are online.'); } G.wipe(); finish(); signedOut('Sign in with your password, then choose a new PIN.'); }
  const out = m => { G.wipe(); finish(); signedOut(m); };

  async function tryPin(pin) {
    const L = store.get('cq_lock'); full = null; say('Checking'); const K = await split(pin, L.salt); let mine = null;
    if (L.w) try { mine = td.decode(await unseal(K.wrap, L.w)); } catch {}
    const ask = raw('lock/open', 'POST', { key: K.key }).then(async r => { if (r.none) return; if (!L.w || !mine) { await setCk(r.ck); store.set('cq_lock', { ...L, w: await seal(K.wrap, te.encode(r.ck)), bad: 0 }); } });
    if (mine) { await setCk(mine); if (L.bad) store.set('cq_lock', { ...L, bad: 0 }); opening = ask.catch(e => { if (e.status === 401) out('Please sign in again.'); }).finally(() => { opening = null; }); return finish(); } // open at once; the server agrees behind it
    try { await ask; finish(); } catch (e) {
      if (e.status === 401) return out(e.message); full = tryPin; if (e.offline) { const n = (L.bad || 0) + 1; if (n >= 5) return out('Wrong PIN 5 times. Sign in with your password.'); store.set('cq_lock', { ...L, bad: n }); return bad(`Wrong PIN. ${5 - n} ${5 - n === 1 ? 'try' : 'tries'} left.`); } bad(e.message);
    }
  }
  async function bio(auto) { // one-time question, signed by the phone after the finger or face is right
    try {
      const q = await raw('lock/ask', 'POST', {}); if (!q.ids.length) { store.set('cq_lock', { ...store.get('cq_lock'), bio: false }); return; } away = Date.now() + 90000;
      const c = await navigator.credentials.get({ publicKey: { challenge: unurl(q.v), rpId: location.hostname, allowCredentials: q.ids.map(id => ({ type: 'public-key', id: unurl(id), transports: ['internal'] })), userVerification: 'required', timeout: 60000 } });
      const r = await raw('lock/bio', 'POST', { id: c.id, cd: url(c.response.clientDataJSON), ad: url(c.response.authenticatorData), sig: url(c.response.signature) }); await setCk(r.ck); buzz(12); finish();
    } catch (e) { if (e.status === 401) return out('Please sign in again.'); if (e.offline) say('No internet. Use your PIN.'); else if (!auto && e.status) bad(e.message); else if (busyNow) say('Enter your PIN'); } finally { away = 0; }
  }
  /** Locks the screen; the promise ends when the app is open again. */
  G.lock = info => {
    if (busyNow) return busyNow; const L = store.get('cq_lock'); if (info?.salt && L?.salt !== info.salt) store.set('cq_lock', { mins: 1, ...L, v: 2, salt: info.salt, w: undefined, bio: !!info.bio });
    if (!store.get('cq_lock')) return Promise.resolve(); blur(); busyNow = new Promise(r => (done = r)); mode = 'enter'; full = tryPin; paint('CORDO Cheque', 'Enter your PIN', ['forgot', 'Forgot PIN']); if (store.get('cq_lock').bio && !document.hidden) setTimeout(() => { mode === 'enter' && !digits && bio(true); }, 350); return busyNow;
  };
  const weak = p => /^(\d)\1{5}$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p) || /^(\d\d)\1\1$|^(\d{3})\2$/.test(p);
  /** Choose a PIN (first time, or a change), then offer the fingerprint. */
  G.setup = async old => {
    let r; busyNow = new Promise(f => (done = f)); mode = 'make'; const p = busyNow, next = title => new Promise(f => { full = f; paint(...title, ['skip', 'Cancel']); }), stop = () => { finish(); return false; };
    for (;;) { const a = await next([old ? 'New PIN' : 'Choose a PIN', '6 numbers. You will use it to open the app.']); if (a === 'skip') return stop(); if (weak(a)) { paint('Choose a PIN', ''); bad('Too easy to guess. Choose another.'); await new Promise(z => setTimeout(z, 1100)); continue; } const b = await next(['Type it again', 'To be sure']); if (b === 'skip') return stop(); if (a !== b) { bad('Not the same. Start again.'); await new Promise(z => setTimeout(z, 1100)); continue; }
      say('Saving'); const salt = newSalt(), K = await split(a, salt); try { r = await raw('lock', 'POST', { salt, key: K.key, old }); } catch (e) { if (e.status === 401) { out('Please sign in again.'); return false; } bad(e.message); await new Promise(z => setTimeout(z, 1600)); if (old || e.offline) { finish(); throw e; } continue; }
      await setCk(r.ck); const L = store.get('cq_lock'); store.set('cq_lock', { mins: 1, bio: false, ...L, v: 2, salt, w: await seal(K.wrap, te.encode(r.ck)), bad: 0 }); break; }
    if (!old && await G.canBio()) { full = null; box.innerHTML = `<div class="lk"><span class="bigi">${ic('finger')}</span><h1>Open it faster</h1><p class="ls">Use your ${FACE} instead of the PIN.</p><div class="stack" style="width:100%;margin-top:26px"><button class="btn" data-k="yes">Turn on ${FACE}</button><button class="btn plain" data-k="skip">Not now</button></div></div>`;
      for (;;) { const a = await new Promise(f => (full = f)); if (a === 'skip') break; try { await G.addBio(); break; } catch (e) { say(e.status ? e.message : 'It was not turned on. Try again, or choose Not now.'); } } }
    finish(); await p; return true;
  };
  G.off = async key => { await raw('lock', 'DELETE', { old: key }); localStorage.removeItem('cq_lock'); ck = null; await G.ready(); };
  G.oldPin = () => new Promise(f => { // asked again before the PIN is changed
    if (busyNow) return f(null); busyNow = new Promise(r => (done = r)); mode = 'old'; const L = store.get('cq_lock');
    const check = async d => { if (d === 'skip') { finish(); return f(null); } full = null; const k = await split(d, L.salt); try { await unseal(k.wrap, L.w); } catch { full = check; return bad('That is not your PIN.'); } const r = done; done = busyNow = null; mode = ''; r(); f(k.key); };
    full = check; paint('Your PIN now', 'Enter the PIN you use today', ['skip', 'Cancel']);
  });
  G.canBio = async () => { try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
  G.addBio = async () => {
    const q = await raw('lock/ask', 'POST', {}); away = Date.now() + 90000; try {
      const c = await navigator.credentials.create({ publicKey: { challenge: unurl(q.v), rp: { name: 'CORDO Cheque', id: location.hostname }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'CORDO Cheque', displayName: 'CORDO Cheque' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'discouraged', userVerification: 'required' }, attestation: 'none', timeout: 60000 } }), r = c.response;
      await raw('lock/key', 'POST', { id: c.id, alg: r.getPublicKeyAlgorithm(), pub: url(r.getPublicKey()), cd: url(r.clientDataJSON), ad: url(r.getAuthenticatorData()) }); store.set('cq_lock', { ...store.get('cq_lock'), bio: true }); buzz(14);
    } finally { setTimeout(() => (away = 0), 1500); }
  };
  G.noBio = async () => { await raw('lock/key', 'DELETE'); store.set('cq_lock', { ...store.get('cq_lock'), bio: false }); };
  G.mins = m => { const L = store.get('cq_lock'); if (m !== undefined) store.set('cq_lock', { ...L, mins: m }); return store.get('cq_lock')?.mins ?? 1; };
  G.busy = ms => { away = ms ? Date.now() + ms : 0; }; // the phone's own picker or share screen is open: do not lock for that

  // ---------- locking by itself ----------
  const shut = () => { fetch('/api/lock/now', { method: 'POST', keepalive: true, headers: { 'X-Cordo': '1' } }).catch(() => {}); return G.lock(); };
  G.now = shut;
  document.addEventListener('visibilitychange', () => {
    if (DEMO || !G.on || !ck) return; const L = store.get('cq_lock');
    if (document.hidden) { hid = Date.now(); veil(true); if (!L.mins && hid > away && !busyNow) shut(); return; }
    if (!busyNow && hid && Date.now() - hid > (L.mins || 0) * 60000 && hid > away) shut(); else if (busyNow && mode === 'enter' && L.bio && !digits) setTimeout(() => busyNow && bio(true), 300);
    away = 0; hid = 0; last = Date.now(); veil(false);
  }, true);
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => (last = Date.now()), { passive: true, capture: true });
  setInterval(() => { if (!DEMO && G.on && ck && !busyNow && !document.hidden && Date.now() > away && Date.now() - last > Math.max(5, G.mins()) * 60000 && !document.querySelector('#scan[open]')) shut(); }, 15000); // left open on a table
  return G;
}
