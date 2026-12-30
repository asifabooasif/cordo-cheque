// CORDO Cheque :: app.js  Screens of the phone app.
import * as L from './logic.js';
import { api as rawApi, DEMO } from './api.js';
import { makeGuard, LOCKS, FACE } from './guard.js';
import { understand, matchName } from './voice.js';
import * as A1 from './assistant.js';
import * as Talk from './talk.js';
import { makeShop, TABS, NAV as SNAV, TITLES, ICONS } from './shopui.js';
import { aboutShop } from './shop.js';
import { makePay, PTABS, PNAV, PTITLES, PAY_ICONS } from './payui.js';
import { aboutPay } from './pay.js';
import { makeBook, BOOK_ICONS } from './bookui.js';
import * as B1 from './book.js';
import * as P1 from './planner.js';

const $ = s => document.querySelector(s), app = $('#app'), sheet = $('#sheet'), scanBox = $('#scan');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { d: null, tab: 'home', off: false, sub: null, q: '', view: 'open', month: '', day: '', form: null };
const today = () => L.localNow().date;
const money = (c, s = true) => L.fmtMoney(c, s);
const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => navigator.standalone === true || ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(m => matchMedia(`(display-mode: ${m})`).matches);

const P = {
  finger: '<path d="M7 19c1-2 1.500-4 1.500-7a3.500 3.500 0 0 1 7 0c0 1 0 2-.100 3M12 12c0 4-1 6.500-2.300 8.500M15 18.500c-.200 1-.500 1.800-.900 2.500M4.500 15.500c.500-1 .700-2.200.700-3.500a6.800 6.800 0 0 1 11-5.300M18.700 10c.200 2.800.100 5-.400 7"/>', back2: '<path d="M9 5h11v14H9l-6-7zM12 9.500l5 5M17 9.500l-5 5"/>', shield: '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/>', plus: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>', home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', list: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h6M7 14h3M16 14h1"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>', photo: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.6"/><path d="m4 17 5-4 3 2 4-4 5 5"/>', turn: '<path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v4.5h-4.5"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16"/>', cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', light: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>', bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 21h4"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', warn: '<path d="M12 4 2.8 19.5h18.4zM12 10v4M12 17v.2"/>', ok: '<path d="m5 13 4 4L19 7"/>', left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>',
};
Object.assign(P, ICONS, BOOK_ICONS, PAY_ICONS);
const ic = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const note = (kind, icon, html) => `<div class="note ${kind}">${ic(icon)}<div class="x">${html}</div></div>`;

// ---------- movement ----------
const calm = matchMedia('(prefers-reduced-motion: reduce)'), SPRING = 'cubic-bezier(.22,1,.36,1)';
const move = (el, frames, ms, o = {}) => el.animate(frames, { duration: calm.matches ? 1 : ms, easing: SPRING, ...o });
const buzz = (n = 8) => { try { navigator.vibrate?.(n); } catch {} };
const isAndroid = /Android/.test(navigator.userAgent);
let toastT, closing;
function toast(text, undo) {
  const t = $('#toast'); (sheet.open && !closing ? sheet : scanBox.open ? scanBox : document.body).append(t);
  t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>Undo</button>' : ''}`; t.classList.add('on'); S.undo = undo || null;
  if (undo) t.querySelector('button').onclick = () => { t.classList.remove('on'); undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), undo ? 7000 : 3600);
}
async function busy(btn, fn) {
  if (btn?.disabled) return; const old = btn?.innerHTML; if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  try { return await fn(); } catch (e) { if (e.status === 401 && S.d) return start(); toast(e.message); if (e.status === 409 && !e.duplicate) load(); }
  finally { if (btn?.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = old; } }
}

// ---------- lock, and calls to the server ----------
const G = makeGuard({ esc, ic, buzz, move, store, blur: () => closeVoice(), signedOut: m => { S.d = null; S.wait = undefined; brain = null; shop.forget(); pay.forget(); S.tab = 'home'; if (scanBox.open) endScan(); if (sheet.open) sheet.close(); start().then(() => m && toast(m)); } });
const api = DEMO ? rawApi : G.api;

// ---------- loading ----------
// cheques added without internet wait here, encrypted, and go out by themselves
const asCheque = b => ({ ...b, status: L.firstStatus(b.dir), givenTo: '', givenFor: '', givenOn: '', closedOn: '', accountName: S.d.accounts.find(a => a.id === b.accountId)?.name || '', muted: 0, wait: true });
async function sendWaiting() {
  S.wait ??= await G.read('cq_wait') || []; if (!S.wait.length) return; let n = 0;
  for (const b of [...S.wait]) { try { await api('cheques', 'POST', b); n++; } catch (e) { if (e.offline || e.status === 401 || e.status >= 500) break; toast(`Cheque ${b.number} was not added: ${e.message}`); } S.wait = S.wait.filter(x => x.id !== b.id); await G.save('cq_wait', S.wait.length ? S.wait : null); }
  if (n) toast(`${n} saved cheque${n > 1 ? 's' : ''} sent.`);
}
const addWaiting = () => { if (!S.wait?.length) return; S.d.cheques = [...S.d.cheques.filter(c => !c.wait), ...S.wait.map(asCheque)].sort((a, b) => a.due.localeCompare(b.due)); };
let loading = 0, since = 0; // while the newest is on its way, a small line says how old the picture is
function netLine() {
  const el = $('#net'), old = S.d?.at && Date.now() - S.d.at > 60000; if (!loading || !S.d || !$('#page')) { el?.remove(); return; } if (el || Date.now() - since < 1200) return;
  const d = document.createElement('div'); d.id = 'net'; d.setAttribute('role', 'status'); const n = old && L.localNow(S.d.at); d.textContent = old ? `Updating. Saved ${n.date === today() ? L.fmtTime(n.time) : L.fmtDate(n.date)}` : 'Updating'; document.body.append(d);
}
setInterval(netLine, 400);
const newest = async () => { if (!loading++) since = Date.now(); try { return { ...await api('state'), at: Date.now() }; } finally { loading--; netLine(); } };
async function load() {
  try { if (!DEMO) await sendWaiting(); S.d = await newest(); S.off = false; S.slow = false; G.save('cq_last', S.d); }
  catch (e) { if (e.status === 401) { G.wipe(); S.d = null; return start(); } if (!e.offline && S.d) toast(e.message); S.off = true; S.slow = !!e.slow; S.d ||= await G.read('cq_last'); if (!S.d) return offline(e.message); }
  addWaiting(); render(); badge();
  if (S.want) { const w = S.want; S.want = null; openCheque(w); }
}
const badge = () => { const n = S.d.cheques.filter(c => L.isOpen(c) && !c.muted && c.due <= today()).length; if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); };
const blank = () => { $('#splash')?.remove(); $('#mic')?.remove(); closeVoice(); S.last = null; };
function offline(m) { blank(); app.innerHTML = `<div class="gate"><h1>Can't connect</h1><p class="mut" style="margin:10px 0 22px">${esc(m)}</p><button class="btn" data-a="retry">Try again</button></div>`; }

async function start() {
  if (mustInstall()) return installGuide();
  if (sheet.open) sheet.close(); if (!DEMO) { if (G.on && !G.unlocked) { await G.lock(); if (!G.on) return; } else await G.ready(); }
  S.d = G.unlocked ? await G.read('cq_last') : null;
  if (S.d) { // open at once with what this phone already has, then refresh quietly
    S.wait ??= await G.read('cq_wait') || []; addWaiting(); knownSub(); render(); const go = afterOpen(true); readSub(); await load(); await go; return S.d && !S.off ? readSub() : undefined;
  }
  let h; try { h = await rawApi('hello'); } catch (e) { return offline(e.message); }
  if (h.signedIn) return ready(h.lock);
  G.wipe(); gate(h);
}
async function ready(lock) { // signed in: open the app, through its lock if the owner turned one on
  if (!DEMO) { if (lock && !G.on) { blank(); app.innerHTML = ''; await G.lock(lock); if (!G.on) return; } else await G.ready(); store.set('cq_last', null); store.set('cq_brain', null); }
  await load(); await afterOpen();
}
const mustInstall = () => !installed() && !DEMO; // the app opens only when it is installed, never inside a browser
function installGuide() {
  blank(); if (sheet.open) sheet.close(); S.guide = true; const ua = navigator.userAgent, k = i => `<i class="key">${ic(i)}</i>`, page = (sub, steps, more = '') => { app.innerHTML = `<div class="gate inst"><img src="/icons/icon.svg" alt=""><h1>${S.done ? 'App installed' : 'Install the app'}</h1><p class="mut" style="margin-top:10px">${sub}</p>${steps.length ? `<ol class="steps">${steps.map(x => `<li><span>${x}</span></li>`).join('')}</ol>` : ''}${more}</div>`; };
  const last = 'Open <b>Cheques</b> from your Home Screen.', have = '<p class="sm mut" style="margin-top:14px">Already installed? Open <b>Cheques</b> from your Home Screen.</p>';
  if (S.done) return page(isAndroid ? 'Open Cheques from your Home Screen. It can take a few seconds to appear.' : 'Open Cheques from your apps.', []);
  if (isIOS) return page('CORDO Cheque works only as an installed app.', [...(/Safari\//.test(ua) ? [] : ['Open this page in <b>Safari</b> first.']), `Tap <b>Share</b> ${k('share')} ${/iPhone|iPod/.test(ua) ? 'at the bottom' : 'at the top'} of Safari. If you don't see it, tap <b>•••</b> first.`, `Scroll down and tap <b>Add to Home Screen</b> ${k('plus')}`, 'Keep <b>Open as Web App</b> on, if you see it. Tap <b>Add</b>.', last], have);
  if (S.bip) return page('CORDO Cheque works only as an installed app.', [], `<button class="btn" style="margin-top:24px" data-a="install">Install</button>${isAndroid ? have : ''}`);
  if (isAndroid) return page('CORDO Cheque works only as an installed app.', [...(/; wv\)|FBAN|FBAV|Instagram/.test(ua) || !/Chrome\//.test(ua) ? ['Open this page in <b>Chrome</b> first.'] : []), 'Tap <b>⋮</b> at the top right of Chrome.', 'Tap <b>Add to Home screen</b> or <b>Install app</b>, then <b>Install</b>.', last], have);
  return page('CORDO Cheque works only as an installed app. It is best on your phone.', ['Open this address on your phone, or stay on this computer in <b>Chrome</b> or <b>Edge</b>.', 'On the computer, click the <b>install</b> icon in the address bar, then <b>Install</b>.']);
}
function gate(h, reset) {
  const fresh = !h.setup || reset; S.hello = h; blank();
  app.innerHTML = `<form class="gate" data-f="${fresh ? 'setup' : 'login'}"><img src="/icons/icon.svg" alt=""><h1>${reset ? 'Choose a new password' : fresh ? 'Set up your app' : 'Welcome back'}</h1>
  ${fresh && !h.codeSet ? '<div style="margin-top:18px">' + note('', 'warn', 'This app is not ready yet. Please contact CORDO.') + '</div>' : ''}
  ${fresh ? '<label class="f"><span>Setup code</span><input name="code" type="password" autocomplete="off" required></label>' : ''}
  <input type="text" name="username" value="owner" autocomplete="username" hidden>
  <label class="f"><span>${fresh ? 'New password (10 or more characters)' : 'Password'}</span><input name="pw" type="password" autocomplete="${fresh ? 'new-password' : 'current-password'}" minlength="${fresh ? 10 : 8}" required></label>
  <p class="err" id="err" role="alert"></p><button class="btn" style="margin-top:14px">${fresh ? 'Save and open' : 'Sign in'}</button>
  ${fresh ? (reset ? '<button type="button" class="link" data-a="retry">Back</button>' : '') : '<button type="button" class="link" data-a="forgot" style="margin-top:8px">Forgot password</button>'}</form>`;
}
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function derive(pw, salt) { // the password itself never leaves the phone
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 310000 }, k, 256));
}
function follow(p, quick) { // where an alert, a shortcut or a shared photo leads
  const go = p.get('go'), id = p.get('c'); if (id) { if (byId(id)) openCheque(id); else if (quick) S.want = id; else toast('That cheque is not in the list any more.'); }
  if (go === 'scan') openScan(); else if (go === 'add') chequeForm({ dir: 'in' }); else if (go === 'shared') shared(); else if (go === 'security') security(); else if (ORDER.includes(go)) { S.tab = go; render(); }
  else if (go === 'salary') { S.tab = 'p_over'; render(); pay.open().catch(() => {}); }
  else if (go === 'shop') { S.tab = 's_over'; render(); shop.open().then(() => p.get('sc') && shop.ready() && shop.openOne(p.get('sc'))).catch(() => {}); }
}
async function shared() { // a photo sent here from WhatsApp, Gallery or Files
  try { const c = await caches.open('cq-share'), r = await c.match('/shared'); if (!r) return; const b = await r.blob(); await c.delete('/shared'); if (/^image\//.test(b.type)) return readFile(b); toast('Please share a photo of the cheque.'); } catch { toast('That photo could not be opened.'); }
}
async function afterOpen(quick) {
  const p = new URLSearchParams(location.search); if (!DEMO && location.search) history.replaceState(null, '', '/');
  follow(p, quick); if (!p.get('go') && !p.get('c')) whatsNew();
  if (!quick) await readSub();
}

// ---------- alerts on this phone ----------
const pushAble = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function sendSub(sub) {
  const old = store.get('cq_ep');
  await api('push', 'POST', { endpoint: sub.endpoint, p256dh: b64u(sub.getKey('p256dh')), auth: b64u(sub.getKey('auth')), old, device: isIOS ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Computer' });
  store.set('cq_ep', sub.endpoint); store.set('cq_off', null); S.sub = sub;
}
function knownSub() { // what this phone already knows, before any internet: never ask for something that is already on
  if (DEMO) return; const ok = pushAble() && Notification.permission === 'granted'; if (ok && store.get('cq_ep') && !S.sub) S.sub = { endpoint: store.get('cq_ep') }; S.asked = !ok || !!store.get('cq_off');
}
async function readSub() { // repairs the link by itself if the phone lost or changed its alert address; asks only when the phone has never been allowed
  if (DEMO) return; knownSub(); if (!pushAble()) return; const want = Notification.permission === 'granted' && !store.get('cq_off'); if (!want) { S.sub = null; if (S.d) render(); return; }
  try {
    const r = await navigator.serviceWorker.ready; let s = await r.pushManager.getSubscription();
    if (s && s.options?.applicationServerKey && b64u(s.options.applicationServerKey) !== S.d.pushKey) { await s.unsubscribe(); s = null; }
    if (!s) s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(S.d.pushKey) });
    if (s) { S.sub = s; if (S.at0() && (s.endpoint !== store.get('cq_ep') || !S.d.devices.some(d => s.endpoint.endsWith(d.tail) && d.mine))) { await sendSub(s); await load(); } }
  } catch (e) { console.warn(e); if (!store.get('cq_ep')) { S.sub = null; S.asked = true; } }
  if (S.d) render();
}
S.at0 = () => !S.off && !loading && S.d?.at && Date.now() - S.d.at < 120000; // the list of phones is fresh
async function alertsOn() {
  if (DEMO) { S.sub = { endpoint: 'demo' }; render(); return toast('Preview only. The real app asks iPhone for permission here.'); }
  if (!pushAble()) throw new Error(isIOS && !installed() ? 'Open the app from your Home Screen first. Safari does not allow alerts.' : 'This phone or browser does not support alerts. An iPhone needs iOS 16.4 or newer.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Alerts are blocked. On iPhone: Settings, Notifications, Cheques, Allow Notifications.');
  const r = await navigator.serviceWorker.ready;
  await sendSub(await r.pushManager.getSubscription() || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(S.d.pushKey) }));
  await load(); await api('push/test', 'POST', { endpoint: S.sub.endpoint }); toast('Alerts are on. A test alert is on its way.');
}
async function alertsOff() {
  const ep = S.sub?.endpoint || store.get('cq_ep'); if (!DEMO) { await api('push/off', 'POST', { endpoint: ep }); await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); }
  store.set('cq_ep', null); store.set('cq_off', 1); S.sub = null; S.asked = true; await load(); toast('Alerts are off on this phone.');
}

// ---------- pieces ----------
const kind = c => (c.dir === 'out' ? 'out' : c.status === 'given' ? 'giv' : 'in');
const late = c => L.isOpen(c) && L.bankDay(c.due, S.d.settings.holidays) < today();
function row(c) {
  const open = L.isOpen(c) && !c.wait, hold = open && shop.onHold(c), k = hold ? 'giv' : c.status === 'returned' || late(c) ? 'bad' : open || c.wait ? kind(c) : 'off';
  const who = c.dir === 'out' ? 'To ' + c.party : c.party;
  const sub = c.wait ? 'Waiting for internet' : !open ? L.STATUS[c.status].label : c.status === 'given' ? 'Gave to ' + c.givenTo : c.dir === 'out' ? c.accountName : c.status === 'deposited' ? 'Deposited' : c.bank || 'In my hand';
  const flag = open ? shop.flag(c) : '';
  const h = `<button class="it" data-a="open" data-id="${c.id}"><span class="dt ${k}"><b class="n">${+c.due.slice(8)}</b>${L.fmtDate(c.due).split(' ')[2]}</span><span class="w"><span class="b">${esc(who)}</span><span class="sm mut n">${esc(c.number)} · ${esc(sub)}</span>${flag}</span>
  <span class="r"><span class="b n">${money(c.amount)}</span><span class="sm ${k === 'bad' ? 'cbad' : 'mut'}">${hold ? 'on hold' : open || c.wait ? L.whenText(c.due, today()) : L.fmtDate(c.due)}</span></span></button>`;
  return `<div class="rw" ${open ? `data-swipe="${c.id}"` : ''}>${open ? `<span class="und" aria-hidden="true">Cleared${ic('ok')}</span>` : ''}${h}</div>`;
}
const listOf = a => `<div class="list">${a.map(row).join('')}</div>`;
const sum = a => a.reduce((t, c) => t + c.amount, 0);
const NAV = [['home', 'Home', 'home'], ['list', 'Cheques', 'list'], ['scan', 'Scan', 'scan'], ['cal', 'Calendar', 'cal'], ['set', 'Alerts', 'bell']];
const TITLE = { home: 'Cheques', list: 'Cheques', cal: 'Calendar', set: 'Alerts', ...TITLES, ...PTITLES }, ORDER = ['home', 'list', 'cal', 'set', ...TABS, ...PTABS], scrolls = {};
const inShop = () => TABS.includes(S.tab), inPay = () => PTABS.includes(S.tab), navNow = () => (inShop() ? SNAV : inPay() ? PNAV : NAV);
const navHtml = () => `${navNow().map(([k, t, i]) => (k === 'scan' ? `<button class="go" data-a="scan"><i>${ic(i)}</i>${t}</button>` : `<button data-a="tab" data-t="${k}">${ic(i)}${t}</button>`)).join('')}`;
function shell() { // the bars are drawn once and stay still; only the page inside changes
  if ($('#page')) return; $('#splash')?.remove();
  app.innerHTML = `<header id="bar" aria-hidden="true"><b></b></header><div id="ptr" aria-hidden="true"><i></i></div><main class="wrap" id="page"></main>
  <nav aria-label="Main"><div><em id="pill"></em>${navHtml()}</div></nav>`;
  document.body.append(Object.assign(document.createElement('button'), { id: 'mic', innerHTML: ic('mic') })); $('#mic').dataset.a = 'voice'; $('#mic').setAttribute('aria-label', 'Speak a command');
  onScroll();
}
// ---------- moving between screens: the old page leaves while the new one arrives, and the switch at the top stays in place ----------
let slide = null; const SIDE = () => (inShop() ? 1 : inPay() ? 2 : 0), far = () => Math.min(innerWidth, 720), offX = el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41;
function leave(page, dir) { // the old page is moved, not copied, so even a long list starts at once
  const x = offX(page), css = getComputedStyle(document.body); slide?.stop(); page.getAnimations().forEach(a => a.cancel()); page.style.transform = ''; const old = document.createElement('div'); old.className = 'leaving'; old.setAttribute('aria-hidden', 'true'); old.inert = true;
  for (const v of ['--ac', '--acs']) old.style.setProperty(v, css.getPropertyValue(v)); const w = document.createElement('div'); w.className = 'wrap'; w.style.transform = `translateY(${-scrollY}px)`; w.append(...page.childNodes); old.append(w); page.after(old); return { old, x, dir, y: w.querySelector('.sides')?.getBoundingClientRect().top };
}
function arrive(page, { old, x, dir, y }, was) {
  const W = far(), ms = 380, a = move(page, [{ transform: `translateX(${dir * W + x}px)` }, { transform: 'none' }], ms), b = move(old, [{ transform: `translateX(${x}px)` }, { transform: `translateX(${-dir * W}px)` }], ms, { fill: 'forwards' });
  const me = slide = { a, from: dir * W + x, was, hold: y > 0 && y < innerHeight, stop: () => { b.cancel(); old.remove(); if (slide === me) slide = null; } }; if (me.hold) old.querySelector('.sides').style.visibility = 'hidden'; pinSides(page); a.onfinish = me.stop;
}
function pinSides(page) { // also after the page is drawn again in the middle of the movement
  const s = slide?.hold && page.querySelector('.sides'); if (!s) return; const t = slide.a.startTime, go = (el, from) => { const a = move(el, [{ transform: from }, { transform: getComputedStyle(el).transform === 'none' ? 'none' : getComputedStyle(el).transform }], 380); if (t !== null) a.startTime = t; };
  go(s, `translateX(${-slide.from}px)`); const th = s.querySelector('em'); if (th && slide.was !== SIDE()) go(th, `translateX(${slide.was * 100}%)`);
}
function softly(a, n) { // a filter or a month was changed: only what is under it moves
  const page = $('#page'); let el = page?.querySelector(`[data-a="${a}"]`); while (el && el.parentNode !== page) el = el.parentNode; if (!el) return; const x = n ? n * 34 : 0;
  for (let i = 0, k = el.closest('.stack') ? el : el.nextElementSibling; k && i < 8; k = k.nextElementSibling, i++) move(k, [{ opacity: 0, transform: x ? `translateX(${x}px)` : 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 300);
}
function render() {
  if (!S.d) return;
  shell(); const page = $('#page'), moved = S.last && S.last !== S.tab, dir = Math.sign(ORDER.indexOf(S.tab) - ORDER.indexOf(S.last)) || 1, was = TABS.includes(S.last) ? 1 : PTABS.includes(S.last) ? 2 : 0, out = moved && !document.hidden && !calm.matches ? leave(page, dir) : null;
  const chips = page.querySelector('.scroll')?.scrollLeft, side = inShop(), bar = side ? 's' : inPay() ? 'p' : 'm'; document.body.classList.toggle('shopside', side); document.body.classList.toggle('payside', inPay()); if (($('nav').dataset.k || 'm') !== bar) { $('nav').dataset.k = bar; $('nav > div').innerHTML = `<em id="pill"></em>${navHtml()}`; document.querySelectorAll('nav button').forEach((b, i) => move(b, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 320, { delay: i * 26, fill: 'backwards' })); }
  page.innerHTML = `${S.off ? `<div style="margin-bottom:14px">${note('', 'warn', `${S.slow ? 'The internet is very slow.' : 'No internet.'} You can look, and add new cheques. They are sent when you are online. <button class="link" data-a="retry">Try again</button>`)}</div>` : ''}${({ home, list: cheques, cal: calendar, set: settings }[S.tab] || (inPay() ? pay.page : shop.page))()}`;
  if (chips && !moved) page.querySelector('.scroll').scrollLeft = chips;
  if (S.last !== S.tab) {
    document.querySelectorAll('nav [data-t]').forEach(b => { const on = b.dataset.t === S.tab; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
    $('#pill').style.transform = `translateX(${navNow().findIndex(n => n[0] === S.tab) * 100}%)`; $('#bar b').textContent = TITLE[S.tab];
    scrollTo(0, scrolls[S.tab] || 0); if (out) arrive(page, out, was);
  } else pinSides(page);
  S.last = S.tab;
}
function onScroll() { if (S.tab === S.last) scrolls[S.tab] = scrollY; $('#bar')?.classList.toggle('on', scrollY > 44); }
addEventListener('scroll', onScroll, { passive: true });

// ---------- home ----------
function shortNotes() {
  const t = today(), out = [];
  for (const a of S.d.accounts) {
    if (a.balance === null || a.balance === undefined) continue;
    let left = a.balance;
    for (const c of S.d.cheques.filter(c => c.dir === 'out' && c.status === 'issued' && c.accountId === a.id && c.due <= L.addDays(t, 14))) {
      left -= c.amount;
      if (left < 0) { const all = S.d.cheques.filter(x => x.dir === 'out' && x.status === 'issued' && x.accountId === a.id && x.due <= c.due); out.push(note('bad', 'warn', `<b>${esc(a.name)} will be short by <span class="n">${money(sum(all) - a.balance)}</span></b><br>when cheque ${esc(c.number)} falls due on ${L.fmtDate(c.due)}.`)); break; }
    }
  }
  return out.join('');
}
// ---------- what to do today ----------
const planCx = () => { const more = { held: new Set(S.d.cheques.filter(c => shop.onHold(c)).map(c => c.id)), calls: book.calls(), unpaid: book.acc()?.unpaid || [], missing: shop.missing() }; return { today: today(), time: L.localNow().time, cheques: S.d.cheques, settings: S.d.settings, todos: S.d.todos || [], more }; };
let planned = [], planAll = false;
const planRow = (x, i) => `<div class="it todo ${x.tone}">${x.a === 'todo' ? `<button class="tk" data-a="tododone" data-id="${x.d.id}" aria-label="Done: ${esc(x.title)}">${ic('ok')}</button>` : `<span class="pi">${ic(x.icon)}</span>`}<button class="go2" data-a="plango" data-i="${i}"><span class="w"><span class="b">${esc(x.title)}</span><span class="sm mut">${esc(x.sub)}</span></span>${ic('right')}</button></div>`;
const planRows = n => planned.slice(0, n).map(planRow).join('');
function planCard() {
  planned = P1.plan(planCx()); const n = planned.length, later = (S.d.todos || []).filter(x => !x.done && x.date > today()).length, foot = later ? `<button class="link" data-a="todos">${later} reminder${later > 1 ? 's' : ''} later</button>` : '';
  return `<div class="card plan"><div class="bh"><h2>${n ? 'To do today' : 'All done for today'}</h2><button class="link" data-a="newtodo">Add reminder</button></div>${n ? `<div class="lines">${planRows(planAll ? 99 : 4)}</div>` : `<p class="mut clear">${ic('ok')}Nothing is waiting for you.</p>`}${n > 4 || foot ? `<div class="pf">${n > 4 ? `<button class="link" data-a="planall">${planAll ? 'Show less' : `Show all ${n}`}</button>` : '<span></span>'}${foot}</div>` : ''}</div>`;
}
function todoForm(x = {}) { openSheet(x.id ? 'Reminder' : 'Add a reminder', `<form data-f="todo" data-id="${x.id || ''}"><label class="f"><span>What should I remind you about?</span><input name="text" maxlength="160" required autocomplete="off" placeholder="Call Nimal about the cheque" value="${esc(x.text || '')}"></label><div class="row"><label class="f"><span>Date</span><input name="date" type="date" required min="${today()}" value="${x.date || L.addDays(today(), 1)}"></label><label class="f"><span>Time</span><input name="time" type="time" required value="${x.time || '09:00'}"></label></div><p class="err" id="err" role="alert"></p><button class="btn" style="margin-top:14px">Save</button>${x.id ? `<button type="button" class="btn bad" style="margin-top:10px" data-a="deltodo" data-id="${x.id}">Delete</button>` : ''}</form>`); }
const saveTodo = async x => { const r = await api('todos', 'POST', x); await load(); return r.id; };
function todoList() { const a = (S.d.todos || []).filter(x => !x.done).sort((p, q) => (p.date + p.time).localeCompare(q.date + q.time)); openSheet('Reminders', `${a.length ? `<div class="list lines">${a.map(x => `<div class="it todo in"><button class="tk" data-a="tododone" data-id="${x.id}" aria-label="Done: ${esc(x.text)}">${ic('ok')}</button><button class="go2" data-a="todo" data-id="${x.id}"><span class="w"><span class="b">${esc(x.text)}</span><span class="sm mut">${L.fmtDate(x.date)}, ${L.fmtTime(x.time)}</span></span>${ic('right')}</button></div>`).join('')}</div>` : '<div class="empty"><p>No reminders.</p></div>'}<button class="btn soft" style="margin-top:14px" data-a="newtodo">Add reminder</button>`); }
async function todoDone(id) { const x = (S.d.todos || []).find(x => x.id === id); if (!x) return; x.done = Date.now(); buzz(14); if (sheet.open) todoList(); render(); await api('todos/' + id, 'PUT', { done: true }); toast('Done', () => busy(null, async () => { await api('todos/' + id, 'PUT', { done: false }); await load(); })); }
// ---------- several cheques at once ----------
async function many(list, status) { // one step for all of them, with one undo
  const was = list.map(c => ({ id: c.id, status: c.status, givenTo: c.givenTo, givenFor: c.givenFor, on: c.status === 'given' ? c.givenOn : c.closedOn })); await api('cheques/many', 'POST', { status, list: list.map(c => ({ id: c.id, from: c.status })) }); buzz(14); await load();
  toast(`${list.length} cheque${list.length > 1 ? 's' : ''} ${L.STATUS[status].label.toLowerCase()}`, list.every(c => L.NEXT[c.dir][status].includes(was.find(w => w.id === c.id).status)) ? () => busy(null, async () => { await api('cheques/many', 'POST', { list: was.map(w => ({ ...w, from: status })) }); await load(); }) : null);
}
function tickSheet(title, list, status, lead) {
  S.tick = { list, on: new Set(list.map(c => c.id)), status }; openSheet(title, `${lead || ''}<div class="card slip"><p class="sm mut">Total</p><p class="n bal" id="tt"></p><p class="sm mut" id="tn"></p></div><div class="list lines" style="margin-top:12px">${list.map(c => `<button class="it tick" role="checkbox" aria-checked="true" data-a="mtick" data-id="${c.id}"><i>${ic('ok')}</i><span class="w"><span class="b">${esc(c.party)}</span><span class="sm mut n">${esc(c.number)} · ${esc([c.bank, L.fmtDate(c.due)].filter(Boolean).join(' · '))}</span></span><span class="r b n">${money(c.amount)}</span></button>`).join('')}</div><button class="btn good" style="margin-top:14px" data-a="mdo"></button>`); tickSum();
}
function tickSum() { const t = S.tick, a = t.list.filter(c => t.on.has(c.id)); $('#tt').textContent = money(sum(a), false); $('#tn').textContent = `${a.length} cheque${a.length === 1 ? '' : 's'}`; const b = $('[data-a=mdo]'); b.disabled = !a.length; b.textContent = a.length ? `Mark ${a.length} as ${L.STATUS[t.status].label.toLowerCase()}` : 'Tick a cheque'; }
function bankRun() { const cx = planCx(), a = P1.bankable(cx), day = L.bankDay(cx.today, cx.settings.holidays); if (!a.length) return toast('No cheques are ready for the bank today.'); tickSheet('Take to the bank', a, 'deposited', day !== cx.today ? `<div style="margin-bottom:12px">${note('', 'warn', `The bank is closed today. It opens on <b>${L.fmtDate(day)}</b>.`)}</div>` : ''); }
function clearRun() { const cx = planCx(), a = S.d.cheques.filter(c => L.isOpen(c) && !c.wait && c.status !== 'hand' && !cx.more.held.has(c.id) && L.bankDay(L.addDays(L.bankDay(c.due, cx.settings.holidays), 1), cx.settings.holidays) <= cx.today); if (a.length) tickSheet('Which ones cleared?', a, 'cleared'); }
function home() {
  const t = today(), all = S.d.cheques, open = all.filter(L.isOpen), lateL = open.filter(late), next = open.filter(c => !late(c)), ret = all.filter(c => c.status === 'returned');
  const wk = next.filter(c => c.due <= L.addDays(t, 7)), cin = wk.filter(c => c.dir === 'in' && c.status !== 'given'), cout = wk.filter(c => c.dir === 'out');
  let h = `<div class="top"><div><h1>Cheques</h1><p class="mut">${L.fmtDate(t, true)}</p></div>${S.sub || S.off || !(S.asked || DEMO) ? '' : `<button class="chip on" data-a="on">${ic('bell')}Turn on alerts</button>`}</div>${shop.sw('home')}<div class="stack" style="margin-top:14px">`;
  if (all.length) h += planCard(); h += shop.homeNote() + shortNotes();
  if (!all.length) return h + `<div class="card empty"><h2>Scan your first cheque</h2><p>Point the camera at a cheque. The app reads the number, amount and date, and reminds you ${S.d.settings.days.length ? `from ${S.d.settings.days[0]} days before` : 'before it is due'}.</p><button class="btn" data-a="scan">${ic('scan')}Scan a cheque</button><button class="btn soft" data-a="photo" style="margin-top:10px">${ic('photo')}Choose a photo</button><button class="link" data-a="type" style="margin-top:8px">Type it instead</button></div></div>`;
  const hero = next[0];
  if (hero) h += `<button class="leaf" data-a="open" data-id="${hero.id}"><span class="t"><span>Next: ${hero.due < t ? '' : 'due '}${L.whenText(hero.due, t)}</span><span>${L.fmtDate(hero.due)}</span></span><span class="a n" style="display:block">${money(hero.amount)}</span><span class="p" style="display:block">${hero.dir === 'out' ? 'You pay ' + esc(hero.party) : hero.status === 'given' ? `${esc(hero.party)}, given to ${esc(hero.givenTo)}` : 'From ' + esc(hero.party)}</span><span class="m"><span class="n">${esc(hero.number)}</span><span>${esc(hero.dir === 'out' ? hero.accountName : hero.bank)}</span></span></button>`;
  h += `<div class="tot"><div class="card"><span class="sm mut">Coming in, 7 days</span><b class="n cin">${money(sum(cin))}</b><span class="sm mut">${cin.length} received</span></div><div class="card"><span class="sm mut">Going out, 7 days</span><b class="n cout">${money(sum(cout))}</b><span class="sm mut">${cout.length} of my own</span></div></div></div>`;
  const sec = (title, a, extra = '') => (a.length ? `<div class="sec"><h2>${title}</h2><span class="sm mut n">${extra}</span></div>${listOf(a)}` : '');
  h += sec('Did these clear?', lateL, 'Swipe left if cleared') + sec('Returned, still to settle', ret, money(sum(ret)));
  const soon = next.filter(c => c.due <= L.addDays(t, 3)), week = next.filter(c => c.due > L.addDays(t, 3) && c.due <= L.addDays(t, 7)), rest = next.filter(c => c.due > L.addDays(t, 7));
  h += sec('Next 3 days', soon) + sec('Later this week', week) + sec('After that', rest.slice(0, 6));
  if (rest.length > 6) h += `<button class="btn soft" style="margin-top:10px" data-a="tab" data-t="list">See all ${open.length} open cheques</button>`;
  if (!open.length && !ret.length) h += `<div class="card empty" style="margin-top:12px"><h2>Nothing is due</h2><p>Every cheque is finished.</p></div>`;
  return h;
}

// ---------- cheque list ----------
const VIEWS = { open: ['All open', L.isOpen], hand: ['In my hand', c => c.status === 'hand' || c.status === 'deposited'], given: ['Given on', c => c.status === 'given'], issued: ['My cheques', c => c.status === 'issued'], returned: ['Returned', c => c.status === 'returned'], done: ['Finished', c => ['cleared', 'settled', 'cancelled'].includes(c.status)] };
function found() {
  const q = S.q.trim().toLowerCase(), qn = q.replace(/[,\s]|rs\.?/g, '');
  const a = S.d.cheques.filter(c => (q ? [c.party, c.givenTo, c.bank, c.number, c.accountName, c.note, L.fmtDate(c.due, true)].some(x => String(x || '').toLowerCase().includes(q)) || (/^\d+(\.\d+)?$/.test(qn) && (c.amount / 100).toFixed(2).startsWith(qn)) : VIEWS[S.view][1](c)));
  return S.view === 'done' && !q ? a.reverse() : a;
}
const results = () => { const a = found(); return a.length ? `<div class="sec"><span class="sm mut">${a.length} cheque${a.length > 1 ? 's' : ''}</span><span class="sm b n">${[['in', 'In'], ['out', 'Out']].map(([d, t]) => { const x = a.filter(c => c.dir === d); return x.length ? `<span class="c${d}">${t} ${money(sum(x))}</span>` : ''; }).filter(Boolean).join(' &nbsp; ')}</span></div>${listOf(a)}` : `<div class="empty"><h2>${S.q ? 'No cheque matches' : 'Nothing here'}</h2><p>${S.q ? 'Try a name, cheque number or amount.' : 'Cheques will show here when they reach this step.'}</p></div>`; };
const cheques = () => { const top = '<div class="top"><h1>Cheques</h1><button class="link" data-a="type">Type one in</button></div>'; return book.V.list === 'people' ? book.people(top) : `${top}${book.listSeg()}<input class="inp" type="search" id="q" placeholder="Name, number or amount" aria-label="Search cheques" value="${esc(S.q)}">
  <div class="scroll" style="margin-top:12px">${Object.entries(VIEWS).map(([k, v]) => `<button class="chip ${S.view === k && !S.q ? 'on' : ''}" data-a="view" data-v="${k}">${v[0]}<span class="n">${S.d.cheques.filter(v[1]).length}</span></button>`).join('')}</div><div id="res">${results()}</div>`; };

// ---------- calendar ----------
function calendar() {
  const t = today(), hol = S.d.settings.holidays; S.month ||= t.slice(0, 7); S.day ||= t;
  const first = S.month + '-01', pad = (L.weekday(first) + 6) % 7, days = new Date(Date.UTC(+S.month.slice(0, 4), +S.month.slice(5), 0)).getUTCDate();
  const by = {}; for (const c of S.d.cheques) if (L.isOpen(c)) (by[c.due] ||= []).push(c);
  let g = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<small>${x}</small>`).join('') + '<span></span>'.repeat(pad);
  for (let i = 1; i <= days; i++) { const d = `${S.month}-${String(i).padStart(2, '0')}`, a = by[d] || [];
    g += `<button data-a="day" data-d="${d}" class="n ${L.closedReason(d, hol) ? 'shutday' : ''} ${d === t ? 'now' : ''} ${d === S.day ? 'on' : ''}" aria-label="${L.fmtDate(d)}, ${a.length} cheques">${i}<span>${[...new Set(a.map(kind))].map(k => `<i class="${k}"></i>`).join('')}</span></button>`; }
  const a = S.d.cheques.filter(c => c.due === S.day), why = L.closedReason(S.day, hol), m = S.d.cheques.filter(c => L.isOpen(c) && c.due.startsWith(S.month));
  const title = new Date(first + 'T00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `<div class="top"><h1>${title}</h1><div style="display:flex;gap:8px"><button class="cls" data-a="mon" data-n="-1" aria-label="Previous month">${ic('left')}</button><button class="cls" data-a="mon" data-n="1" aria-label="Next month">${ic('right')}</button></div></div>
  <div class="card" style="padding:10px"><div class="cal">${g}</div></div>
  <p class="sm mut" style="margin:12px 4px"><span class="cin b n">In ${money(sum(m.filter(c => c.dir === 'in' && c.status !== 'given')))}</span> &nbsp; <span class="cout b n">Out ${money(sum(m.filter(c => c.dir === 'out')))}</span> &nbsp; Grey days: bank closed</p>
  ${S.month + '-31' > L.HOLIDAYS_KNOWN_TO ? note('', 'warn', 'Bank holidays for this year are not in the app yet, so only weekends are grey.') : ''}
  <div class="sec"><h2>${L.fmtDate(S.day)}</h2><span class="sm mut">${why ? `${esc(why)}. Bank opens ${L.fmtDate(L.bankDay(S.day, hol))}` : ''}</span></div>${a.length ? listOf(a) : '<div class="card mut">No cheques on this day.</div>'}`;
}

// ---------- alerts and settings ----------
async function tellSave(v) { // at once on the screen; put back if it could not be saved
  buzz(6); const was = S.d.tell; S.d.tell = { ...was, ...v }; render(); try { if (!DEMO) S.d.tell = (await api('tell', 'PUT', v)).tell; G.save('cq_last', S.d); } catch (e) { S.d.tell = was; render(); if (e.status === 401) return start(); toast(e.message); }
}
const sw = (k, on, title, sub) => `<button class="sw" role="switch" aria-checked="${!!on}" data-a="sw" data-k="${k}"><span><span class="b" style="display:block">${title}</span>${sub ? `<span class="sm mut">${sub}</span>` : ''}</span><i></i></button>`;
function settings() {
  const s = S.d.settings, now = L.localNow(), nx = L.nextAlert(S.d.cheques, s, now), alive = S.d.alive !== false || Date.now() - (S.d.at || 0) > 120000 || DEMO; // said by the server at the moment it answered, so an old copy can never raise a false alarm
  const times = (k, a) => `<div class="chips">${a.map(t => `<button class="chip on" data-a="deltime" data-k="${k}" data-v="${t}" aria-label="Remove ${L.fmtTime(t)}">${L.fmtTime(t)} ${ic('x').replace('class="ic"', 'class="ic" style="width:16px;height:16px"')}</button>`).join('')}${a.length < 6 ? `<button class="chip" data-a="addtime" data-k="${k}">Add a time</button>` : ''}</div>`;
  return `<div class="top"><h1>Alerts</h1></div><div class="stack">
  ${S.sub ? note('ok', 'ok', `<b>Alerts are on for this phone</b><br>${nx ? `Next: ${L.whenText(nx.date, now.date)}, ${L.fmtTime(nx.time)}. ${esc(nx.count > 1 ? nx.count + ' alerts' : nx.first.title)}` : 'No alerts are waiting.'}<div class="row"><button class="btn soft" data-a="test">Send a test</button><button class="btn plain" data-a="off">Turn off</button></div>`)
    : !(S.asked || DEMO) ? '' : note('info', 'bell', `<b>Get alerts on this phone</b><br>They arrive on the lock screen even when the app is closed.<button class="btn" data-a="on">Turn on alerts</button>`)}
  ${alive || S.off ? '' : note('bad', 'warn', `<b>Alerts are paused</b><br>${S.d.beat ? `It last ran ${new Date(S.d.beat).toLocaleString('en-GB', { timeZone: L.TZ })}.` : 'If you just installed the app, wait up to 15 minutes.'} Please contact CORDO if this stays.`)}
  ${S.d.devices.length ? `<div class="card"><h2>Phones with alerts on</h2><ul class="ev" style="margin-top:6px">${S.d.devices.map(d => `<li><span>${esc(d.device)}${S.sub?.endpoint?.endsWith(d.tail) ? ' (this one)' : ''}</span><span class="mut">Added ${L.fmtDate(L.localNow(d.created).date)}</span></li>`).join('')}</ul><button class="btn soft" style="margin-top:10px" data-a="testall">${S.d.devices.length > 1 ? `Send a test to all ${S.d.devices.length}` : 'Send a test'}</button></div>` : ''}
  ${S.d.shop ? `<div class="card flow"><h2>Instant messages</h2><p class="sm mut">They come by themselves, usually within 2 or 3 minutes, day and night.</p>
    <div class="fl"><span class="fi s">${ic('list')}</span><span class="w"><span class="b">Shop</span><span class="sm mut">New, approved, cleared, bounced, held or changed cheques, and bank changes</span></span></div>
    <div class="seg" role="group" aria-label="Shop messages">${[['all', 'Everything'], ['mine', 'Only mine'], ['off', 'Off']].map(([v, t]) => `<button data-a="tellshop" data-v="${v}" class="${(S.d.tell?.shop || 'all') === v ? 'on' : ''}" aria-pressed="${(S.d.tell?.shop || 'all') === v}">${t}</button>`).join('')}</div>
    <button class="fl sw" role="switch" aria-checked="${S.d.tell?.pay !== false}" data-a="tellpay"><span class="fi p">${ic('cash')}</span><span class="w"><span class="b">Salary</span><span class="sm mut">Paid salaries, loans, advances, workers, pay rates and attendance</span></span><i></i></button></div>` : ''}
  <div class="sec"><h2>My cheques</h2><span class="sm mut">At the times you set</span></div>
  <div class="card"><h2>When</h2><p class="sm mut" style="margin-top:12px">Days before the due date</p><div class="chips">${[7, 5, 4, 3, 2, 1, 0].map(n => `<button class="chip ${s.days.includes(n) ? 'on' : ''}" aria-pressed="${s.days.includes(n)}" data-a="dayn" data-n="${n}">${n ? n + (n > 1 ? ' days' : ' day') : 'Due day'}</button>`).join('')}</div>
  <p class="sm mut" style="margin-top:16px">Time on each of those days</p>${times('times', s.times)}<p class="sm mut" style="margin-top:16px">Extra alerts on the due day only</p>${times('dueTimes', s.dueTimes)}</div>
  <div class="card"><h2>What</h2>${sw('received', s.received, 'Cheques I received', 'In my hand or deposited')}${sw('given', s.given, 'Cheques I gave on', 'Used to pay a supplier or an expense')}${sw('issued', s.issued, 'My own cheques', 'So money is ready in the account')}${sw('overdue', s.overdue, 'Ask until I mark it', 'Daily reminder for cheques past their date')}</div>
  <div class="card"><h2>How</h2>${sw('style', s.style === 'summary', 'One alert for all cheques', 'Off: a separate alert for each cheque')}${sw('hideAmounts', s.hideAmounts, 'Hide amounts on the lock screen')}</div>
  ${readerCard()}
  <div class="card"><h2>Voice</h2>${sw('quiet', !store.get('cq_quiet'), 'Speak the answers', 'Turn off to only read them')}<p class="sm mut" style="margin-top:16px">Speed</p><div class="chips">${[[.85, 'Slow'], [1, 'Normal'], [1.15, 'Fast']].map(([v, n]) => `<button class="chip ${(store.get('cq_rate') || 1) === v ? 'on' : ''}" data-a="rate" data-v="${v}">${n}</button>`).join('')}</div><div class="row" style="margin-top:14px"><button class="btn plain" data-a="voicepick">Change voice</button><button class="btn soft" data-a="voicetry">Try it</button></div><p class="sm mut" style="margin-top:12px">Your recording is turned into words on the CORDO server, and is not saved.</p></div>
  <div class="card"><h2>Extra bank holidays</h2><p class="sm mut" style="margin-top:4px">Sri Lanka bank holidays for 2027 are already in. Add any special closing day.</p><div class="chips">${s.holidays.map(d => `<button class="chip on" data-a="delhol" data-v="${d}" aria-label="Remove ${L.fmtDate(d, true)}">${L.fmtDate(d, true)}</button>`).join('')}<button class="chip" data-a="addhol">Add a day</button></div></div>
  ${S.d.sent.length ? `<div class="card"><h2>Last messages</h2><ul class="ev" style="margin-top:6px">${S.d.sent.slice(0, 10).map(x => `<li><span>${esc(x.title)}${x.body ? `<br><span class="mut">${esc(x.body)}</span>` : ''}</span><span class="mut" style="white-space:nowrap">${{ sent: 'Sent', wait: 'Sending', failed: 'Failed', gone: 'Phone removed' }[x.state]} ${new Date(x.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: L.TZ })}</span></li>`).join('')}</ul></div>` : ''}
  </div><div class="sec"><h2>My bank accounts</h2><button class="link" data-a="acct">Add</button></div>
  <div class="list">${S.d.accounts.map(a => { const o = S.d.cheques.filter(c => c.accountId === a.id && c.status === 'issued'); return `<button class="it" style="grid-template-columns:1fr auto" data-a="acct" data-id="${a.id}"><span class="w"><span class="b">${esc(a.name)}</span><span class="sm mut">${esc(a.bank)}${a.last4 ? ` ···${esc(a.last4)}` : ''}</span></span><span class="r"><span class="b n">${money(sum(o))}</span><span class="sm mut">${o.length} still to clear</span></span></button>`; }).join('') || '<div class="empty">Add the account you write cheques from.</div>'}</div>
  <div class="sec"><h2>Security</h2></div><div class="list"><button class="it plainrow" data-a="security"><span class="dt in">${ic('shield')}</span><span class="w"><span class="b">Security</span><span class="sm mut">App lock, phones, password</span></span><span class="r mut">${ic('right')}</span></button></div>
  <div class="sec"><h2>Look</h2></div><div class="seg">${[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Automatic']].map(([v, n]) => `<button data-a="theme" data-v="${v}" class="${(store.get('cq_theme') || 'light') === v ? 'on' : ''}">${n}</button>`).join('')}</div>
  <div class="sec"><h2>More</h2></div><div class="stack"><button class="btn plain" data-a="csv">Download all cheques (Excel / CSV)</button>${DEMO ? '' : '<button class="btn plain" data-a="signout">Sign out</button>'}</div>`;
}
async function saveSettings(patch) { const old = S.d.settings, s = L.cleanSettings({ ...old, ...patch }); S.d.settings = s; render(); try { await api('settings', 'PUT', s); } catch (e) { S.d.settings = old; render(); toast(e.message); } }

// ---------- security ----------
const agoText = t => { const n = Math.round((Date.now() - t) / 60000); return n < 6 ? 'active now' : n < 60 ? `${n} min ago` : n < 1440 ? `${Math.round(n / 60)} h ago` : L.fmtDate(L.localNow(t).date); };
async function security() {
  const lockCard = b => `<div class="card"><h2>App lock</h2>${sw('applock', G.on, 'Lock this app', 'Ask for a PIN when it opens')}${!G.on ? '</div>' : `${b ? sw('bio', store.get('cq_lock')?.bio, `Open with ${FACE}`, 'Your PIN always works too') : ''}<p class="sm mut" style="margin-top:14px">Lock when I leave the app</p><div class="chips">${LOCKS.map(([n, t]) => `<button class="chip ${G.mins() === n ? 'on' : ''}" data-a="lockmins" data-n="${n}">${t}</button>`).join('')}</div><div class="row" style="margin-top:16px"><button class="btn plain" data-a="newpin">Change PIN</button><button class="btn soft" data-a="locknow">Lock now</button></div></div>`}`;
  const draw = (b, d) => openSheet('Security', `<div class="stack">${lockCard(b)}${d ? `<div class="card"><h2>Phones signed in</h2><ul class="ev dev" style="margin-top:6px">${d.devices.map(x => `<li><span><b>${esc(x.device)}${x.me ? ' (this one)' : ''}</b><br><span class="mut">${[x.place, agoText(x.seen), x.alerts ? 'alerts on' : ''].filter(Boolean).map(esc).join(', ')}</span></span>${x.me ? '' : `<button class="link cbad" data-a="kick" data-id="${x.id}">Sign out</button>`}</li>`).join('')}</ul>${d.devices.length > 2 ? '<button class="btn bad" style="margin-top:10px" data-a="kick" data-id="others">Sign out all other phones</button>' : ''}<p class="sm mut" style="margin-top:10px">A phone you sign out also stops getting alerts.</p></div>
    <button class="btn plain" data-a="newpw">Change password</button><div class="card"><h2>What happened</h2><ul class="ev" style="margin-top:6px">${d.log.slice(0, 12).map(x => `<li><span>${esc(x.text)}<br><span class="mut">${esc(x.device)}</span></span><span class="mut" style="white-space:nowrap">${new Date(x.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: L.TZ })}</span></li>`).join('') || '<li class="mut">Nothing yet</li>'}</ul></div>` : S.off ? note('', 'warn', 'Phones and password can be changed when you are online.') : '<div class="card"><i class="spin"></i></div>'}</div>`);
  const b = await G.canBio(); if (!sheet.querySelector('.dev')) draw(b); try { const d = await api('lock/devices'); if (sheet.open && !S.form && sheet.querySelector('h2')?.textContent === 'Security') { const y = sheet.scrollTop; draw(b, d); sheet.scrollTop = y; } } catch (e) { if (e.status === 401) return start(); if (!e.offline) toast(e.message); }
}
async function resave() { await G.save('cq_last', { ...S.d, cheques: S.d.cheques.filter(c => !c.wait), at: Date.now() }); await G.save('cq_wait', S.wait?.length ? S.wait : null); if (brain) await G.save('cq_brain', brain); } // the phone's copy, sealed again with the new key
const lockOn = async () => { if (!await G.setup()) return false; await resave(); return true; };
const NEWS = 'finger'; // something new is told once on each phone, when the app is open and nothing else is going on
async function whatsNew() {
  if (DEMO || store.get('cq_told') === NEWS || (G.on && store.get('cq_lock')?.bio) || !await G.canBio()) return; await wait(1100);
  if (!S.d || S.off || S.form || S.tab !== 'home' || document.hidden || sheet.open || scanBox.open || $('#voice') || G.typing || (G.on && !G.unlocked)) return; store.set('cq_told', NEWS);
  openSheet('New', `<div class="newf"><span class="fp" aria-hidden="true"><i></i><i></i>${ic('finger')}</span><h3>Open with your ${FACE}</h3><p class="mut">Only you can open your cheques and salaries.${G.on ? '' : ' You choose a 6-number PIN first, for the times it cannot read you.'}</p><button class="btn" data-a="finger">Turn it on</button><button class="btn plain" data-a="close">Not now</button><p class="sm mut">You can turn it on later in Alerts, under Security.</p></div>`);
}
async function finger() {
  closeSheet(); try { if (G.on) await G.addBio(); else if (!await lockOn()) return; toast(store.get('cq_lock')?.bio ? `${FACE[0].toUpperCase() + FACE.slice(1)} is on` : 'App lock is on, with your PIN'); } catch (e) { toast(e.status || e.offline ? e.message : 'It was not turned on. You can try again in Security.'); }
}
function theme(v) { if (v) store.set('cq_theme', v === 'light' ? null : v); window.cqTheme?.(); }
// hold a cheque to see what you can do with it
function quick(c) {
  const nx = L.NEXT[c.dir][c.status], b = (s, cls = 'plain') => (nx.includes(s) ? `<button class="btn ${cls}" data-a="${s === 'given' ? 'give' : 'status'}" data-s="${s}" data-id="${c.id}">${DO[s]}</button>` : '');
  openSheet(`${esc(c.party)}, ${money(c.amount)}`, `<div class="stack">${b('cleared', 'good')}${b('deposited')}${b('given')}${b('returned', 'bad')}<div class="row"><button class="btn soft" data-a="open" data-id="${c.id}">Details</button><button class="btn soft" data-a="edit" data-id="${c.id}">Edit</button></div></div>`);
}

// ---------- sheets ----------
function openSheet(title, html) {
  if (closing) { closing.cancel(); closing = null; } sheet.classList.remove('bye'); document.body.append($('#toast')); const vo = $('#voice'); if (vo) document.body.append(vo);
  sheet.innerHTML = `<div class="sh">${S.form ? '' : '<span class="grab"></span>'}<h2>${title}</h2><span style="flex:1"></span><button class="cls" data-a="voice" aria-label="Speak a command">${ic('mic')}</button><button class="cls" data-a="close" aria-label="Close">${ic('x')}</button></div>${html}`;
  sheet.classList.toggle('stay', !!S.form); sheet.scrollTop = 0;
  if (vo) sheet.append(vo);
  if (!sheet.open) { sheet.showModal(); document.documentElement.classList.add('hold'); if (innerWidth < 700) move(sheet, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 420); else move(sheet, [{ transform: 'scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220); }
  sheet.scrollTop = 0; // a sheet that was closed can come back scrolled down
}
function closeSheet(from = 0) {
  if (!sheet.open || closing) return; sheet.classList.add('bye'); S.form = null;
  const a = closing = move(sheet, innerWidth < 700 ? [{ transform: `translateY(${from}px)` }, { transform: 'translateY(100%)' }] : [{ opacity: 1 }, { opacity: 0 }], 230, { easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' });
  a.onfinish = () => { if (closing !== a) return; closing = null; sheet.close(); a.cancel(); };
}
sheet.addEventListener('cancel', e => { e.preventDefault(); closeSheet(); }); // Android back button and Escape
sheet.addEventListener('close', () => { if (sheet.open) return; closing = null; document.body.append($('#toast')); if ($('#voice')) document.body.append($('#voice')); sheet.innerHTML = ''; sheet.className = ''; sheet.style.transform = ''; document.documentElement.classList.remove('hold'); });
sheet.addEventListener('click', e => { if (e.target === sheet && !S.form) closeSheet(); });

const DO = { deposited: 'Deposited', given: 'Give to someone', cleared: 'Cleared', returned: 'Returned', settled: 'Settled in cash', cancelled: 'Cancelled', hand: 'Back in my hand', issued: 'Back to issued' };
function openCheque(id) {
  const c = S.d.cheques.find(x => x.id === id); S.current = c?.id; if (!c) return toast('That cheque is not in the list any more.');
  if (c.wait) return openSheet('Waiting for internet', `<div class="stack"><div class="card"><p class="mut">${c.dir === 'out' ? 'To' : 'From'} <b style="color:var(--ink)">${esc(c.party)}</b></p><p class="n bal" style="margin-bottom:4px">${money(c.amount, false)}</p><p>Cheque ${esc(c.number)}, ${L.fmtDate(c.due, true)}</p></div><p class="mut">It is saved on this phone, and goes out by itself when you are online. Alerts for it start after that.</p><button class="btn soft" data-a="retry">Send now</button><button class="btn bad" data-a="unwait" data-id="${c.id}">Remove it</button></div>`);
  const open = L.isOpen(c), why = open && L.closedReason(c.due, S.d.settings.holidays), t = today(), nx = L.NEXT[c.dir][c.status];
  const btn = (s, cls) => (nx.includes(s) ? `<button class="btn ${cls}" data-a="${s === 'given' ? 'give' : 'status'}" data-s="${s}" data-id="${id}">${DO[s]}</button>` : '');
  const main = open ? `<button class="btn good" data-a="status" data-s="cleared" data-id="${id}">${ic('ok')}Cleared</button><div class="row">${c.status === 'hand' ? btn('deposited', 'soft') + btn('given', 'soft') : ''}</div><div class="row">${btn('returned', 'bad')}${btn('settled', 'plain')}</div><div class="row">${btn('cancelled', 'plain')}${c.status !== 'hand' ? btn('hand', 'plain') : ''}</div>`
    : `<p class="sm mut">${c.status === 'returned' ? 'What happened next?' : 'Marked by mistake? Change it back.'}</p>` + nx.filter(s => s !== 'given' || c.givenTo).map(s => `<button class="btn ${s === 'cleared' || s === 'settled' ? 'good' : 'plain'}" data-a="status" data-s="${s}" data-id="${id}">${s === 'given' ? 'Still with ' + esc(c.givenTo) : DO[s]}</button>`).join('');
  openSheet(c.dir === 'out' ? 'My cheque' : 'Received cheque', `<div class="stack">
    <div class="card"><p class="mut">${c.dir === 'out' ? 'To' : 'From'} <b style="color:var(--ink)">${esc(c.party)}</b></p><p class="n" style="font-size:32px;font-weight:700;letter-spacing:-.025em;margin:2px 0 6px;overflow-wrap:anywhere">${money(c.amount, false)}</p><p class="b ${late(c) || c.status === 'returned' ? 'cbad' : ''}">${open ? `${c.due < t ? '' : 'Due '}${L.whenText(c.due, t)}, ${L.fmtDate(c.due, true)}` : `${L.STATUS[c.status].label}${c.closedOn ? ' on ' + L.fmtDate(c.closedOn, true) : ''}`}</p></div>
    ${why ? note('', 'warn', `The bank is closed that day (${esc(why)}). It opens on <b>${L.fmtDate(L.bankDay(c.due, S.d.settings.holidays))}</b>.`) : ''}
    ${c.acPayee && c.status === 'given' ? note('', 'warn', `This cheque is crossed <b>A/C Payee Only</b>, so ${esc(c.givenTo)} may not be able to bank it.`) : ''}
    ${book.trouble(c) ? '' : shop.shopSide(c)}${book.give(c)}${main}
    <div class="card"><dl class="dl" style="margin:0"><dt>Cheque number</dt><dd class="n">${esc(c.number)}</dd><dt>Bank</dt><dd>${esc(c.dir === 'out' ? `${c.accountName} (${c.bank})` : [c.bank, c.branch].filter(Boolean).join(', ') || 'Not entered')}</dd><dt>Status</dt><dd>${L.STATUS[c.status].label}</dd>${!open ? `<dt>Cheque date</dt><dd>${L.fmtDate(c.due, true)}</dd>` : ''}${c.givenTo ? `<dt>Given to</dt><dd>${esc(c.givenTo)}, ${{ supplier: 'supplier payment', expense: 'expense', other: 'other' }[c.givenFor]}${c.givenOn ? ', ' + L.fmtDate(c.givenOn) : ''}</dd>` : ''}${c.received ? `<dt>${c.dir === 'out' ? 'Written on' : 'Received on'}</dt><dd>${L.fmtDate(c.received, true)}</dd>` : ''}${c.acPayee ? '<dt>Crossing</dt><dd>A/C Payee Only</dd>' : ''}${c.note ? `<dt>Note</dt><dd>${esc(c.note)}</dd>` : ''}</dl></div>
    ${open ? `<div class="card" style="padding:4px 16px">${sw('mute:' + id, !c.muted, 'Alerts for this cheque')}</div>` : ''}
    <div class="card" id="hist" hidden></div>
    <div class="row"><button class="btn soft" data-a="edit" data-id="${id}">Edit</button><button class="btn plain" data-a="del" data-id="${id}">Delete</button></div></div>`);
  api('cheques/' + id).then(r => { const h = $('#hist'); if (h && r.events?.length) { h.hidden = false; h.innerHTML = `<h2>History</h2><ul class="ev" style="margin-top:6px">${r.events.map(e => `<li><span>${esc(e.text)}</span><span class="mut" style="white-space:nowrap">${new Date(e.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: L.TZ })}</span></li>`).join('')}</ul>`; } }).catch(() => {});
}
async function setStatus(c, s, extra = {}) { // the screen changes at once; the server confirms behind it
  const was = { ...c }, on = extra.on || today(); buzz(s === 'cleared' ? 14 : 8);
  if (S.off) throw new Error('No internet connection. Nothing was changed.');
  Object.assign(c, { status: s, closedOn: L.STATUS[s].open ? '' : on }, s === 'given' ? { givenTo: extra.givenTo || c.givenTo, givenFor: extra.givenFor || c.givenFor || 'other', givenOn: on } : s === 'hand' ? { givenTo: '', givenFor: '', givenOn: '' } : {});
  closeSheet(); render(); badge();
  const sent = api(`cheques/${c.id}/status`, 'POST', { status: s, from: was.status, ...extra });
  toast(`${c.number}: ${s === 'given' ? 'given to ' + c.givenTo : L.STATUS[s].label.toLowerCase()}`, L.NEXT[c.dir][s].includes(was.status) ? () => busy(null, async () => { await sent; await api(`cheques/${c.id}/status`, 'POST', { status: was.status, from: s, givenTo: was.givenTo, givenFor: was.givenFor, on: was.status === 'given' ? was.givenOn : was.closedOn }); await load(); }) : null);
  try { await sent; await load(); } catch (e) { Object.assign(c, was); render(); badge(); throw e; }
}
const people = f => [...S.d.cheques.reduce((m, c) => { const v = f(c); if (v) m.set(v, (m.get(v) || 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1]).map(x => x[0]);
const pick = (name, a) => (a.length ? `<div class="chips">${a.slice(0, 5).map(v => `<button type="button" class="chip" data-a="fill" data-n="${name}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>` : '');
function giveForm(c) {
  openSheet('Give this cheque', `<form data-f="give" data-id="${c.id}"><p class="mut">${money(c.amount, false)}, due ${L.fmtDate(c.due)}</p>
  ${c.acPayee ? `<div style="margin-top:12px">${note('', 'warn', 'This cheque is crossed <b>A/C Payee Only</b>. The bank normally pays it only to the name written on it, so the other person may not be able to use it.')}</div>` : ''}
  <label class="f"><span>Who are you giving it to?</span><input name="givenTo" maxlength="80" required autocomplete="off"></label>${pick('givenTo', people(x => x.givenTo))}
  <div class="f"><span>What for?</span><div class="seg" data-seg="givenFor"><button type="button" class="on" data-v="supplier">Supplier</button><button type="button" data-v="expense">Expense</button><button type="button" data-v="other">Other</button></div></div>
  <label class="f"><span>Date given</span><input name="on" type="date" value="${today()}" required></label><button class="btn" style="margin-top:20px">Save</button></form>`);
}

// ---------- add / edit form (also the "check what was read" step after a scan) ----------
function chequeForm(o) { // o: {id?, dir, values, doubts, checks, photo(blob), scanned}
  S.form = { ...o, doubts: o.doubts || {} }; const v = o.values || {};
  const ed = !!o.id, D = S.form.doubts, dir = o.dir;
  const fld = (k, label, input, cls = '') => `<label class="f ${cls} ${D[k] ? 'doubt' : ''}" data-k="${k}"><span>${label}</span>${input}${D[k] ? `<em>${esc(D[k])}</em>` : ''}</label>`;
  const url = o.photo ? URL.createObjectURL(o.photo) : '';
  const n = Object.keys(D).length;
  openSheet(ed ? 'Edit cheque' : o.scanned ? 'Check and save' : 'New cheque', `<form data-f="cheque" novalidate>
  ${url ? `<img class="pic" src="${url}" alt="Your cheque photo"><p class="sm mut" style="margin:6px 2px 0">Only for checking. The photo is not saved.</p>` : ''}
  ${(o.checks || []).map(x => `<div style="margin-top:12px">${note('bad', 'warn', esc(x))}</div>`).join('')}
  ${o.same ? `<div style="margin-top:12px">${note('info', 'list', `<b>This cheque is already in your list</b><br>${esc(L.STATUS[o.same.status].label)}, ${money(o.same.amount)}, ${L.fmtDate(o.same.due, true)}<button type="button" class="btn" data-a="open" data-id="${o.same.id}">Open it</button>`)}</div>` : ''}
  ${o.scanned ? `<div style="margin-top:12px">${o.match === 'same' && !n ? note('ok', 'ok', '<b>Matches the shop\'s record</b><br>Number, amount and date are the same. You can save it.') : o.match ? note('', 'warn', `<b>Amount and date are from the shop's record</b><br>Compare them with your cheque before saving.`) : n ? note('', 'warn', `<b>Check ${n === 1 ? 'the marked box' : `the ${n} marked boxes`}</b> against your cheque before saving.`) : note('ok', 'ok', o.by === 'ai' ? 'Google AI: figures and words match. Compare once with the cheque, then save.' : 'Compare the amount and date with the cheque, then save.')}</div>` : ''}
  ${o.scanned && o.scan ? `<div class="row" style="margin-top:10px"><button type="button" class="btn plain" data-a="boxes">Fix the boxes</button>${S.d.ai && o.by !== 'ai' ? '<button type="button" class="btn soft" data-a="askai">Ask Google AI</button>' : ''}</div>` : ''}
  ${ed ? '' : `<div class="seg" data-seg="dir" style="margin-top:14px"><button type="button" data-v="in" class="${dir === 'in' ? 'on' : ''}">I received it</button><button type="button" data-v="out" class="${dir === 'out' ? 'on' : ''}">I wrote it</button></div>`}
  ${fld('amount', 'Amount (Rs)', `<input name="amount" class="n" inputmode="decimal" autocomplete="off" value="${v.amount ? money(v.amount, false).slice(3) : ''}">`, 'big')}
  ${fld('due', 'Cheque date', `<input name="due" type="date" value="${v.due || ''}">`)}<p class="sm mut" id="dhint" style="margin:6px 2px 0"></p>
  ${fld('number', 'Cheque number', `<input name="number" class="n" inputmode="numeric" autocomplete="off" maxlength="12" value="${esc(v.number)}">`)}
  <div id="side">${sideFields(dir, v, D)}</div>
  <details ${v.note || ed ? 'open' : ''} style="margin-top:16px"><summary class="link" style="padding:10px 2px">More details</summary>
  <label class="f"><span>${dir === 'out' ? 'Written on' : 'Received on'}</span><input name="received" type="date" value="${v.received ?? today()}"></label>
  <label class="f"><span>Note</span><textarea name="note" maxlength="500">${esc(v.note)}</textarea></label>
  <div class="card" style="padding:2px 16px;margin-top:14px">${sw('form:acPayee', v.acPayee, 'Crossed A/C Payee Only', 'Only the named person can bank it')}</div></details>
  <p class="err" id="err" role="alert"></p><button class="btn" name="go" value="save" style="margin-top:12px">${ed ? 'Save changes' : 'Save cheque'}</button>${o.scanned && !ed ? '<button class="btn soft" name="go" value="next" style="margin-top:10px">Save and scan the next one</button>' : ''}</form>`);
  S.form.acPayee = !!v.acPayee; dueHint();
}
function sideFields(dir, v, D) {
  const f = (k, l, i) => `<label class="f ${D[k] ? 'doubt' : ''}" data-k="${k}"><span>${l}</span>${i}${D[k] ? `<em>${esc(D[k])}</em>` : ''}</label>`;
  if (dir === 'out') return f('payee', 'Written to', `<input name="party" maxlength="80" autocomplete="off" value="${esc(v.party ?? v.payee)}">`) + pick('party', people(c => c.dir === 'out' && c.party)) +
    (S.d.accounts.length ? `<label class="f"><span>From my account</span><select name="accountId">${S.d.accounts.length > 1 ? '<option value="">Choose</option>' : ''}${S.d.accounts.map(a => `<option value="${a.id}" ${a.id === v.accountId ? 'selected' : ''}>${esc(a.name)} (${esc(a.bank)})</option>`).join('')}</select></label>`
      : `<div style="margin-top:14px">${note('info', 'bell', 'First add the account you write cheques from.')}</div><label class="f"><span>Account name</span><input name="acName" maxlength="40" placeholder="NDB private" autocomplete="off"></label><label class="f"><span>Bank</span><input name="acBank" list="banks" value="${esc(v.bank)}" autocomplete="off"></label>${bankList()}`);
  return f('drawer', 'Who gave it to you', `<input name="party" maxlength="80" autocomplete="off" value="${esc(v.party ?? v.drawer)}">`) + pick('party', people(c => c.dir === 'in' && c.party)) +
    f('bank', 'Bank', `<input name="bank" maxlength="60" list="banks" autocomplete="off" value="${esc(v.bank)}">`) + bankList() + `<label class="f"><span>Branch</span><input name="branch" maxlength="60" autocomplete="off" value="${esc(v.branch)}"></label>`;
}
const bankList = () => `<datalist id="banks">${Object.values(L.BANKS).sort().map(b => `<option value="${b}">`).join('')}</datalist>`;
function dueHint() {
  const f = sheet.querySelector('form[data-f=cheque]'), h = $('#dhint'); if (!f || !h) return; const d = f.due.value, s = S.d.settings;
  if (!L.validDate(d)) { h.textContent = ''; return; }
  const why = L.closedReason(d, s.holidays), nx = L.nextAlert([{ id: 'x', dir: S.form.dir, status: L.firstStatus(S.form.dir), due: d, amount: 1, number: '', party: '', bank: '' }], s, L.localNow());
  h.textContent = `${L.fmtDate(d, true)}, ${L.whenText(d, today())}.${why ? ` Bank closed (${why}), opens ${L.fmtDate(L.bankDay(d, s.holidays))}.` : ''}${nx ? ` First alert ${L.fmtDate(nx.date)}, ${L.fmtTime(nx.time)}.` : ''}`;
}
async function saveCheque(form, go, allowDuplicate) {
  const o = S.form, g = n => form.elements[n]?.value ?? '', err = $('#err'); err.textContent = '';
  const body = { id: o.id || (o.newId ||= crypto.randomUUID()), dir: o.dir, number: g('number'), amount: L.parseMoney(g('amount')), due: g('due'), party: g('party'), bank: g('bank'), branch: g('branch'), accountId: g('accountId'), received: g('received'), note: g('note'), acPayee: o.acPayee, muted: o.values?.muted, scanned: o.scanned, spoken: o.spoken, allowDuplicate };
  try {
    if (o.dir === 'out' && !S.d.accounts.length) {
      if (!g('acName').trim() || !g('acBank').trim()) throw new Error('Enter your account name and bank.');
      const chk = L.cleanCheque({ ...body, accountId: 'x' }, [{ id: 'x', bank: 'x' }]); if (chk.error) throw new Error(chk.error);
      const a = await api('accounts', 'POST', { name: g('acName'), bank: g('acBank') }); S.d.accounts.push({ id: a.id, name: g('acName'), bank: g('acBank'), last4: '' }); o.madeAccount = body.accountId = a.id;
    }
    if (!body.accountId && o.madeAccount) body.accountId = o.madeAccount;
    const v = L.cleanCheque(body, S.d.accounts); if (v.error) throw new Error(v.error);
    const r = await api(o.id ? 'cheques/' + o.id : 'cheques', o.id ? 'PUT' : 'POST', body), id = o.id || r.id;
    if (o.scan) learn(o, body).catch(e => console.warn(e));
    closeSheet(); if (!o.id && !inShop() && !inPay()) S.tab = 'home'; buzz(14); await load();
    const c = S.d.cheques.find(x => x.id === id), nx = c && L.isOpen(c) && !o.id && L.nextAlert([c], S.d.settings, L.localNow());
    toast((o.id ? 'Changes saved.' : `Saved.${nx ? ` First alert ${L.fmtDate(nx.date)}, ${L.fmtTime(nx.time)}.` : ''}`));
    if (go === 'next') openScan();
  } catch (e) {
    if (e.status === 401) return start();
    if (e.offline && !o.id && body.party && !DEMO && (o.dir === 'in' || body.accountId)) { S.wait = [...(S.wait || []), body]; await G.save('cq_wait', S.wait); S.off = true; addWaiting(); closeSheet(); S.tab = 'home'; render(); buzz(14); toast('No internet. Saved on this phone, and it will be sent later.'); if (go === 'next') openScan(); return; }
    if (e.duplicate) { err.innerHTML = `${esc(e.message)}<button type="button" class="btn plain" data-a="dup" data-go="${go}" style="margin-top:10px">It is a different cheque, save it</button>`; }
    else err.textContent = e.message;
    err.scrollIntoView({ block: 'center' });
  }
}

// ---------- scanner ----------
let cam, scanRun = 0; document.body.insertAdjacentHTML('beforeend', '<input type="file" accept="image/*" id="homef" hidden>');
const stopCam = () => { awake?.release().catch(() => {}); awake = null; cam?.getTracks().forEach(t => t.stop()); cam = null; };
const FILES = `<input type="file" accept="image/*" capture="environment" id="snap" hidden><input type="file" accept="image/*" id="pickf" hidden>`;
// the reader works beside the screen; where that is not possible it works on the screen itself
let wk, wn = 0; const wq = new Map();
async function job(j, move = []) {
  if (wk === undefined && !DEMO) try { wk = new Worker('/scan-worker.js', { type: 'module' }); wk.onmessage = e => { const f = wq.get(e.data.id); wq.delete(e.data.id); f && (e.data.bad ? f[1](new Error(e.data.bad)) : f[0](e.data.ok)); }; wk.onerror = () => { wk = null; for (const f of wq.values()) f[1](new Error('worker')); wq.clear(); }; } catch { wk = null; }
  if (!wk) { const R = await reader(); await wait(20); return R.scanJob(j); }
  const id = ++wn; return new Promise((ok, no) => { wq.set(id, [ok, no]); wk.postMessage({ id, job: j }, move); }).catch(async e => { if (e.message !== 'worker' || move.length) throw e; const R = await reader(); return R.scanJob(j); });
}
async function findIn(c, size, quick) { const [data, w, h] = pixels(c, Math.round(c.width * Math.min(1, size / Math.max(c.width, c.height)))); const again = () => job({ op: 'find', data: pixels(c, w)[0], w, h, quick }); try { return await job({ op: 'find', data, w, h, quick }, wk ? [data.buffer] : []); } catch (e) { if (e.message !== 'worker') throw e; return again(); } }
async function openCam() { // prefer the camera that can also focus very near (iPhone Pro and newer), in full detail
  const ask = v => navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 3840 }, height: { ideal: 2160 }, ...v } }); let st = await ask({ facingMode: { ideal: 'environment' } });
  try { const now = st.getVideoTracks()[0], list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), best = list.find(d => /back triple/i.test(d.label)) || list.find(d => /back dual wide/i.test(d.label)); if (best && best.label !== now.label) { now.stop(); try { st = await ask({ deviceId: { exact: best.deviceId } }); } catch { st = await ask({ facingMode: { ideal: 'environment' } }); } } } catch {}
  const t = st.getVideoTracks()[0], cap = t.getCapabilities?.() || {}; if (cap.focusMode?.includes?.('continuous')) t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); return st;
}
async function openScan(spoken) {
  if (spoken !== true) { closeVoice(); S.viaVoice = false; } S.crop = null;
  const run = ++scanRun; if (S.d.shop && !shop.ready()) shop.open().catch(() => {}); if (!scanBox.open) { scanBox.showModal(); move(scanBox, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 380); }
  scanBox.innerHTML = `<div class="stop"><b>Scan a cheque</b><span style="display:flex;gap:10px"><button class="cls" data-a="lens" aria-label="Wide view" hidden>1×</button><button class="cls" data-a="torch" aria-label="Light" aria-pressed="false" hidden>${ic('light')}</button><button class="cls" data-a="endscan" aria-label="Close">${ic('x')}</button></span></div><video playsinline muted autoplay></video><svg class="live" aria-hidden="true"><polygon/></svg><p class="say" role="status"><span>Point at the cheque. Any side up is fine.</span></p>
  <div class="sbot"><button class="side" data-a="pickf">${ic('photo')}Choose photo</button><button class="shut" data-a="shoot" aria-label="Take the photo" disabled></button><button class="side" data-a="typescan">${ic('pen')}Type it</button></div>${FILES}`;
  try {
    const st = await openCam();
    if (run !== scanRun || !scanBox.open) return st.getTracks().forEach(t => t.stop());
    stopCam(); cam = st; const v = scanBox.querySelector('video'); v.srcObject = st; await v.play().catch(() => {});
    for (let i = 0; i < 30 && !v.videoWidth; i++) await wait(150); if (run !== scanRun || !scanBox.open) return; if (!v.videoWidth) { stopCam(); throw new Error('no picture'); }
    const b = scanBox.querySelector('.shut'); if (b) b.disabled = false; const cap = st.getVideoTracks()[0].getCapabilities?.() || {};
    if (cap.torch) scanBox.querySelector('[data-a=torch]').hidden = false; if (cap.zoom && cap.zoom.max > cap.zoom.min) { scanBox.querySelector('[data-a=lens]').hidden = false; if (cap.zoom.min < 1) zoomTo(1); }
    live(run, v);
  } catch (e) {
    if (run !== scanRun || !scanBox.open) return;
    scanBox.querySelector('.live').remove(); scanBox.querySelector('video').remove(); const blocked = e?.name === 'NotAllowedError', none = e?.name === 'NotFoundError', say = scanBox.querySelector('.say'); say.className = 'nocam'; say.innerHTML = `<b>${blocked ? 'The camera is blocked for this app' : none ? 'No camera was found' : 'The camera did not open here'}</b><span>You can still take a photo with your phone camera, or choose one you already have.</span><button class="btn" data-a="snap">${ic('scan')}Take a photo</button><button class="btn soft" data-a="pickf">${ic('photo')}Choose a photo</button><button class="link" data-a="typescan">Type it instead</button>`; scanBox.querySelector('.sbot').remove();
  }
}
const lenses = () => { const z = cam?.getVideoTracks()[0]?.getCapabilities?.().zoom; return z ? [z.min < 1 ? z.min : null, 1, 2].filter(v => v != null && v >= Math.min(z.min, 1) && v <= z.max) : []; };
let zoomNow = 1; const zoomTo = async z => { try { await cam.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: z }] }); zoomNow = z; const b = scanBox.querySelector('[data-a=lens]'); if (b) b.textContent = `${+z.toFixed(1)}×`; } catch {} };
const frame = v => { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return c; }; // the whole camera picture, also the part outside the screen
let awake; const stayOn = async () => { try { awake ||= await navigator.wakeLock?.request('screen'); awake?.addEventListener('release', () => (awake = null)); } catch {} };
async function live(run, v) { stayOn(); // looks at the camera picture all the time; takes the photo itself when two looks agree
  let last = null, miss = 0, n = 0; const say = t => { const e = scanBox.querySelector('.say span'); if (e && e.textContent !== t) e.textContent = t; };
  while (run === scanRun && scanBox.open && v.isConnected) {
    if (document.hidden || v.readyState < 2) { await wait(300); continue; } const t0 = performance.now(), c = frame(v); let F = []; try { F = await findIn(c, 1600, true); } catch (e) { console.warn(e); return; }
    if (run !== scanRun || !scanBox.open) return; n++; const mid = f => Math.hypot(f.q.reduce((t, p) => t + p[0], 0) / 4 - .5, f.q.reduce((t, p) => t + p[1], 0) / 4 - .5), g = F.sort((a, b) => mid(a) - mid(b))[0], p = scanBox.querySelector('.live polygon');
    if (g) { miss = 0; const b = v.getBoundingClientRect(), k = Math.max(b.width / v.videoWidth, b.height / v.videoHeight), ox = (b.width - v.videoWidth * k) / 2, oy = (b.height - v.videoHeight * k) / 2; p.setAttribute('points', g.q.map(q => `${q[0] * v.videoWidth * k + ox},${q[1] * v.videoHeight * k + oy}`).join(' ')); p.classList.add('on');
      const same = last && g.number && last.number === g.number && last.bank === g.bank, still = same && Math.max(...g.q.map((q, i) => Math.hypot(q[0] - last.q[i][0], q[1] - last.q[i][1]))) < .05; say(L.BANKS[g.bank] ? `${L.BANKS[g.bank]}${g.number ? ' ' + g.number : ''}. Hold still.` : 'Hold still.');
      if (same && still && g.p > .8) { p.classList.add('ok'); buzz(18); say(`${L.BANKS[g.bank]} ${g.number}`); const more = []; for (let i = 0; i < 2; i++) { await wait(150); if (run !== scanRun) return; more.push(frame(v)); } stopCam(); return autoRead(c, g.number, more); } last = g; }
    else if (++miss > 1) { last = null; p.classList.remove('on'); say(n > 5 ? (n % 12 < 6 ? 'Show the number line at the bottom of the cheque.' : 'Move closer, or tap the round button.') : 'Point at the cheque. Any side up is fine.'); }
    await wait(Math.max(40, 260 - (performance.now() - t0)));
  }
}
async function autoRead(c, number, more) { // sharp second look at the full picture, then read
  const run = ++scanRun; showStill(c); try { const F = await findIn(c, 3200), g = F.find(f => f.number === number) || F[0]; if (run !== scanRun) return; if (g) return await readPhoto(c, g.q, g, more); } catch (e) { console.warn(e); if (e.status === 401) { endScan(); return start(); } } if (run === scanRun) showCrop(c);
}
scanBox.addEventListener('cancel', e => { e.preventDefault(); endScan(); });
function endScan() { scanRun++; stopCam(); if (scanBox.open) scanBox.close(); }
scanBox.addEventListener('close', () => { scanRun++; stopCam(); document.body.append($('#toast')); scanBox.innerHTML = ''; });
function shoot() { const v = scanBox.querySelector('video'); if (!v?.videoWidth) return; buzz(12); const c = frame(v); stopCam(); showCrop(c); }
async function readFile(file) {
  const u = URL.createObjectURL(file), i = new Image(); i.src = u;
  try { await i.decode(); } catch { URL.revokeObjectURL(u); return toast('That picture could not be opened. Try another one.'); }
  const k = Math.min(1, 3200 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = i.naturalWidth * k; c.height = i.naturalHeight * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); stopCam(); showCrop(c);
}
const jpeg = (src, max, ql) => new Promise((ok, no) => { const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); c.toBlob(b => (b ? ok(b) : no(new Error('The photo could not be prepared.'))), 'image/jpeg', ql); });
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });
// ---------- CORDO's own reader ----------
let RD, brain; const reader = async () => (RD ||= await import('./reader.js'));
async function getBrain(fresh) { if (brain && !fresh) return brain; try { brain = await api('brain'); G.save('cq_brain', brain); } catch (e) { if (e.status === 401) throw e; brain ||= await G.read('cq_brain') || { layouts: {}, drawers: {}, head: null, marks: [], samples: 0 }; } return brain; }
const drawerKey = async (bank, acc) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cordo:${bank}:${acc}`)));
const SURE = 0.97; // below this the box is marked for checking
const scanTop = t => `<div class="stop"><b>${t}</b><button class="cls" data-a="endscan" aria-label="Close">${ic('x')}</button></div>`;
const showStill = c => { scanBox.innerHTML = `${scanTop('Reading your cheque')}<img class="still" src="${c.toDataURL('image/jpeg', .7)}" alt="Your cheque"><div class="beam"></div><div class="read" role="status"><b>Reading number, date and amount</b><p style="opacity:.8;margin-top:4px">On this phone. The photo is not sent or saved.</p></div>`; };
async function readPhoto(c, q, found, more = []) { // q: the corners of the cheque in the photo
  const run = ++scanRun; if (!scanBox.open) scanBox.showModal(); showStill(c);
  try {
    const B = await getBrain(), [data, w0, h0] = pixels(c, c.width), out = await job({ op: 'read', data, w: w0, h: h0, q, found: found && { ...found }, brain: B, today: today() }); if (run !== scanRun) return;
    await confirmScan(out.res, more, B, run); if (run !== scanRun) return;
    const { res, flat: { w, h } } = out, f = Object.assign(document.createElement('canvas'), { width: w, height: h }); f.getContext('2d').putImageData(new ImageData(out.flat.data, w, h), 0, 0);
    const photo = await jpeg(f, 1200, .72), ai = await jpeg(f, 1800, .86), vx = Math.round(w * .46), z = Object.assign(document.createElement('canvas'), { width: w - vx, height: h }); z.getContext('2d').drawImage(f, -vx, 0); if (run !== scanRun) return;
    const scan = { res, photo, ai, w, h, vx, url: z.toDataURL('image/jpeg', .85) }; // the date and amount are on the right side, so that part is shown large
    if (!res.shop && (!(res.known || res.found) || !(res.amount.value && res.amount.p > .55) || !(res.date.value && res.date.p > .35))) return showBoxes(scan); endScan(); await formFrom(scan);
  } catch (e) {
    if (run !== scanRun) return; if (e.status === 401) { endScan(); return start(); } console.warn(e);
    scanBox.querySelector('.beam')?.remove(); const rd = scanBox.querySelector('.read'); if (rd) rd.innerHTML = `<p style="margin-bottom:14px">This photo could not be read. Try more light, or type it.</p><div class="row"><button class="btn soft" data-a="scan">Scan again</button><button class="btn" data-a="typescan">Type it</button></div>`;
  }
}
/** Makes the reading surer: first the shop's own record of this cheque, then the extra camera pictures. */
async function confirmScan(res, more, B, run) {
  const M = res.micr, list = shop.records().filter(c => !M?.bank || !c.bank || L.sameBank(c.bank, L.BANKS[M.bank])), ask = async () => { if (!M?.number || !list.length) return; const k = await job({ op: 'known', res: { micr: { number: M.number, p: M.p }, amount: { strip: res.amount.strip }, date: { strip: res.date.strip } }, cands: list, head: B.head }); if (k) res.shop = { ...list.find(c => c.id === k.id), ...k }; };
  try { await ask(); } catch (e) { console.warn(e); } if (res.shop && run === scanRun) return useRecord(res);
  const R = await reader(), all = { date: [res.date], amount: [res.amount] }, unsure = () => ['date', 'amount'].some(k => !res[k].value || res[k].p < SURE); if (!M?.number) return;
  const t0 = performance.now(); for (const c of more) { if (!unsure() || run !== scanRun || performance.now() - t0 > 2500) break; try { const [data, w, h] = pixels(c, Math.min(c.width, 3200)), r = await job({ op: 'again', data, w, h, number: M.number, brain: B, today: today() }, wk ? [data.buffer] : []); if (!r) continue; M.p = Math.max(M.p, r.p); for (const k of ['date', 'amount']) { all[k].push(r[k]); const f = R.fuse(all[k]); res[k] = { ...res[k], value: f.value, p: f.p, odds: f.odds, strip: f.strip || res[k].strip }; } } catch (e) { console.warn(e); break; } }
}
function useRecord(res) { // the shop wrote this cheque, so its record says what must be on it; a clear difference is shown, never hidden
  const s = res.shop; res.own = { amount: res.amount.value, due: res.date.value }; s.sure = s.amount !== null && s.amount < 4 && s.date !== null && s.date < 4; const far = (k, gap) => gap !== null && gap > 12 && res[k].value && res[k].p > .8; s.diff = [];
  if (far('amount', s.amount)) s.diff.push('amount'); else res.amount = { ...res.amount, value: s.a, p: 1 }; if (far('date', s.date)) s.diff.push('due'); else res.date = { ...res.date, value: s.d, p: 1 }; res.micr.p = Math.max(res.micr.p, s.exact ? .99 : .9); if (!s.exact) res.micr.number = s.n.replace(/\D/g, '').padStart(6, '0');
}
// ---------- cut the cheque out of a photo ----------
const wait = ms => new Promise(r => setTimeout(r, ms)), lim = (v, a, b) => Math.max(a, Math.min(b, v));
const step = (title, stage, foot) => { scanBox.innerHTML = `<div class="step"><div class="stp"><b>${title}</b><button class="cls" data-a="endscan" aria-label="Close">${ic('x')}</button></div><div class="stage"><div class="pad">${stage}</div></div><div class="foot">${foot}</div></div>`; };
function fitPad(w, h) { const s = scanBox.querySelector('.stage'), p = s?.firstElementChild; if (!p) return; p.dataset.w = w; p.dataset.h = h; const cs = getComputedStyle(s), W = s.clientWidth - parseFloat(cs.paddingLeft) * 2, H = s.clientHeight - parseFloat(cs.paddingTop) * 2, k = Math.min(W / w, H / h); p.style.width = Math.floor(w * k) + 'px'; p.style.height = Math.floor(h * k) + 'px'; } // the whole picture always fits on the screen
const refit = () => { const p = scanBox.querySelector('.stage>.pad'); if (!p) return; fitPad(+p.dataset.w, +p.dataset.h); S.crop && scanBox.querySelector('.cn') ? drawCrop() : drawBoxes(); };
addEventListener('resize', refit);
const turned = (c, n) => { const o = document.createElement('canvas'), odd = n % 2; o.width = odd ? c.height : c.width; o.height = odd ? c.width : c.height; const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(n * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return o; };
const pixels = (c, w) => { const h = Math.round(c.height * w / c.width), x = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w, h); return [x.getImageData(0, 0, w, h).data, w, h]; };
const plain = c => { const r = c.width / c.height; if (r > 1.7 && r < 2.7) return [[.02, .05], [.98, .05], [.98, .9], [.02, .9]]; const w = Math.min(.92, .8 * 2.05 / r), h = w * r / 2.05; return [[.5 - w / 2, .5 - h / 2], [.5 + w / 2, .5 - h / 2], [.5 + w / 2, .5 + h / 2], [.5 - w / 2, .5 + h / 2]]; };
async function showCrop(c, again) {
  const run = ++scanRun; if (!scanBox.open) scanBox.showModal();
  S.crop = { c, q: plain(c), found: [], at: -1, touched: false, run }; step('Cut out the cheque', `<img src="${c.toDataURL('image/jpeg', .8)}" alt="Your photo" draggable="false"><svg class="cut" preserveAspectRatio="none" viewBox="0 0 1 1"><path fill-rule="evenodd"/><polygon vector-effect="non-scaling-stroke"/></svg><div class="tags"></div>${[0, 1, 2, 3].map(i => `<i class="cn" data-i="${i}" role="slider" aria-label="Corner ${i + 1}"></i>`).join('')}<canvas class="lens" width="240" height="240" hidden></canvas>`, `<p class="msg" role="status"></p><div class="row three"><button class="btn soft" data-a="turn" aria-label="Turn the photo">${ic('turn')}Turn</button><button class="btn soft" data-a="pickf">${ic('photo')}Other</button><button class="btn" data-a="cropok">Read it</button></div>${FILES}`); fitPad(c.width, c.height); drawCrop();
  const msg = t => { const m = scanBox.querySelector('.msg'); if (m) m.innerHTML = t; }; msg('Looking for the cheque…'); await wait(60);
  let f = []; try { f = await findIn(c, 3200); } catch (e) { console.warn(e); } if (run !== scanRun || S.crop?.touched) return;
  if (!f.length) return msg('Drag the four corners onto <b>one cheque</b>.');
  S.crop.found = f; S.crop.at = 0; S.crop.q = f[0].q; drawCrop(); const name = L.BANKS[f[0].bank];
  if (f.length > 1) return msg(`<b>${f.length} cheques found.</b> Tap the one you want, then <b>Read it</b>.`);
  msg(`${esc(name)}${f[0].number ? ' <b class="n">' + f[0].number + '</b>' : ''}. If the lines are off, drag the corners.`);
  if (!again && f[0].p > .8 && f[0].number) { await wait(650); if (run === scanRun && !S.crop?.touched) readPhoto(c, f[0].q, f[0]); } // clear enough: no need to ask
}
function drawCrop() {
  const { q, found, at, c } = S.crop, P = q.map(p => p.map(v => v.toFixed(4)).join(' ')); scanBox.querySelector('.cut path').setAttribute('d', `M-1 -1H2V2H-1ZM${P.join('L')}Z`); scanBox.querySelector('.cut polygon').setAttribute('points', P.join(' '));
  scanBox.querySelectorAll('.cn').forEach((e, i) => { e.style.left = lim(q[i][0], 0, 1) * 100 + '%'; e.style.top = lim(q[i][1], 0, 1) * 100 + '%'; });
  scanBox.querySelector('.tags').innerHTML = found.length > 1 ? found.map((f, i) => { const m = [0, 1].map(k => lim(f.q.reduce((t, p) => t + p[k], 0) / 4, .08, .92) * 100); return `<button data-a="which" data-i="${i}" aria-pressed="${i === at}" style="left:${m[0]}%;top:${m[1]}%">${i + 1}</button>`; }).join('') : '';
}
function lens(x, y) { const l = scanBox.querySelector('.lens'); if (!l) return; if (x == null) { l.hidden = true; return; } const { c } = S.crop, p = l.parentNode.clientWidth, r = c.width / p * 22, g = l.getContext('2d'); l.hidden = false; l.style.left = x < .5 ? 'auto' : '6px'; l.style.right = x < .5 ? '6px' : 'auto'; l.style.top = y < .5 ? 'auto' : '6px'; l.style.bottom = y < .5 ? '6px' : 'auto'; g.fillStyle = '#16162a'; g.fillRect(0, 0, 240, 240); g.drawImage(c, x * c.width - r, y * c.height - r, 2 * r, 2 * r, 0, 0, 240, 240); g.strokeStyle = '#8b7cff'; g.lineWidth = 4; g.beginPath(); g.moveTo(120, 88); g.lineTo(120, 152); g.moveTo(88, 120); g.lineTo(152, 120); g.stroke(); }
const near = (a, b) => a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < .2); // small corrections keep what was already read
async function cropDone() {
  const { c, q } = S.crop, n = q.map((p, i) => { const a = q[(i + 1) % 4], b = q[(i + 2) % 4]; return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]); }); let area = 0; q.forEach((p, i) => { const a = q[(i + 1) % 4]; area += p[0] * a[1] - a[0] * p[1]; });
  if (n.some(v => v <= 0) || area / 2 < .01) return toast('Put the four corners on the four corners of one cheque.');
  const g = S.crop.found[S.crop.at]; await readPhoto(c, q, g && S.crop.q === g.q ? g : g && near(q, g.q) ? g : null);
}
// ---------- show where the date and amount are ----------
function showBoxes(scan, keep) {
  S.scan = scan; S.keepForm = keep || null; S.crop = null; const bank = L.BANKS[scan.res.micr?.bank]; S.bx = Object.fromEntries(['date', 'amount'].map(k => [k, { ang: 0, ...scan.res.box[k] }]));
  const V = { w: scan.w - scan.vx, h: scan.h }; for (const k in S.bx) { const b = S.bx[k]; if (!(b.x > scan.vx - b.w * .3 && b.y > 0 && b.x + b.w < scan.w * 1.05 && b.y < scan.h * .9)) Object.assign(b, { x: scan.vx + V.w * .42, y: V.h * (k === 'date' ? .15 : .37), w: V.w * .44, h: V.h * (k === 'date' ? .06 : .11), ang: 0 }); }
  if (!scanBox.open) scanBox.showModal();
  step(bank ? esc(bank) : 'Show the boxes', `<img src="${scan.url}" alt="Your cheque" draggable="false">${['date', 'amount'].map(k => `<div class="bx ${k}" data-k="${k}"><b>${k === 'date' ? 'Date' : 'Amount'}</b><i data-g="l"></i><i data-g="r"></i><i data-g="h"></i></div>`).join('')}`, `<p class="msg">Put <b>Date</b> on the date and <b>Amount</b> on the amount in numbers. Drag the middle to move, the <b>side dots</b> to stretch or tilt, the bottom dot for height.</p><div class="row"><button class="btn soft" data-a="scan">Scan again</button><button class="btn" data-a="boxok">Read it</button></div>`);
  fitPad(V.w, V.h); drawBoxes();
}
function drawBoxes() { const s = S.scan, p = scanBox.querySelector('.pad'); if (!s || !p) return; const k = p.clientWidth / (s.w - s.vx); for (const e of p.querySelectorAll('.bx')) { const b = S.bx[e.dataset.k]; Object.assign(e.style, { left: (b.x - s.vx) * k + 'px', top: b.y * k + 'px', width: b.w * k + 'px', height: b.h * k + 'px', transform: `rotate(${b.ang}rad)` }); } }
let grip = null;
scanBox.addEventListener('pointerdown', e => {
  const n = e.target.closest('.cn'), b = e.target.closest('.bx'); if (!n && !b) return; e.preventDefault(); const p = scanBox.querySelector('.pad'); (n || b).setPointerCapture(e.pointerId);
  if (n) { const i = +n.dataset.i, q = S.crop.q[i]; S.crop.touched = true; grip = { i, x: e.clientX, y: e.clientY, sx: lim(q[0], 0, 1), sy: lim(q[1], 0, 1), W: p.clientWidth, H: p.clientHeight }; lens(grip.sx, grip.sy); }
  else { const o = { ...S.bx[b.dataset.k] }; grip = { k: b.dataset.k, g: e.target.dataset.g, x: e.clientX, y: e.clientY, o, s: (S.scan.w - S.scan.vx) / p.clientWidth }; }
});
scanBox.addEventListener('pointermove', e => {
  if (!grip) return; const g = grip, dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (g.i != null) { const x = lim(g.sx + dx / g.W, 0, 1), y = lim(g.sy + dy / g.H, 0, 1); S.crop.q = S.crop.q.map((p, i) => (i === g.i ? [x, y] : p)); drawCrop(); return lens(x, y); }
  const { o, s } = g, b = S.bx[g.k], X = dx * s, Y = dy * s, c = Math.cos(o.ang), n = Math.sin(o.ang), Z = S.scan, min = (Z.w - Z.vx) * .1;
  if (!g.g) { b.x = lim(o.x + X, Z.vx - o.w * .3, Z.w - o.w * .5); b.y = lim(o.y + Y, 0, Z.h - o.h); }
  else if (g.g === 'h') b.h = lim(o.h - n * X + c * Y, Z.h * .025, Z.h * .4);
  else { // the two side dots sit on the middle line of the box; moving one keeps the other in place
    let l = [o.x - n * o.h / 2, o.y + c * o.h / 2], r = [l[0] + c * o.w, l[1] + n * o.w]; if (g.g === 'l') l = [l[0] + X, l[1] + Y]; else r = [r[0] + X, r[1] + Y];
    const w = Math.hypot(r[0] - l[0], r[1] - l[1]), a = Math.atan2(r[1] - l[1], r[0] - l[0]); if (w < min || Math.abs(a) > .7) return; Object.assign(b, { w, ang: a, x: l[0] + Math.sin(a) * o.h / 2, y: l[1] - Math.cos(a) * o.h / 2 }); }
  drawBoxes();
});
for (const ev of ['pointerup', 'pointercancel']) scanBox.addEventListener(ev, () => { if (grip?.i != null) lens(); grip = null; });
for (const ev of ['gesturestart', 'dblclick']) scanBox.addEventListener(ev, e => e.preventDefault()); // no page zoom while placing the corners
async function boxesDone() {
  const scan = S.scan, R = await reader(), M = scan.res.micr, B = await getBrain(), hd = B.head?.v === R.VERSION ? B.head : null, box = structuredClone(S.bx);
  scan.res.box = box; scan.taught = !!M?.bank && ['date', 'amount'].every(k => Math.abs(box[k].ang - M.ang) < .06); // a bent cheque is no good example for the next one
  for (const k of ['date', 'amount']) { scan.res[k] = R.readBox(scan.res.I, box[k], k, hd, today(), true); if (scan.res[k].box.framed) box[k] = scan.res[k].box; }
  if (scan.taught) { const layout = { date: R.toLocal(M, box.date), amount: R.toLocal(M, box.amount) }; B.layouts[M.bank] = layout; G.save('cq_brain', B); api('brain', 'POST', { bank: M.bank, layout }).catch(() => {}); }
  endScan(); await formFrom(scan, S.keepForm);
}
async function formFrom(scan, keep) {
  const { res } = scan, M = res.micr, B = await getBrain(), v = { number: M?.number || '', bank: L.BANKS[M?.bank] || '', branch: M?.branch || '', amount: res.amount.value, due: res.date.value || '' }, d = {}; let dir = 'in';
  if (M?.account && M.p >= .8) { scan.key = await drawerKey(M.bank, M.account); const mine = S.d.accounts.find(a => a.last4 && M.account.endsWith(a.last4) && L.sameBank(a.bank, v.bank)); if (mine) { dir = 'out'; v.accountId = mine.id; } else if (B.drawers[scan.key]) v.party = B.drawers[scan.key]; }
  const rec = res.shop, checks = [], same = v.number && S.d.cheques.find(c => c.id !== keep?.id && c.number.replace(/^0+/, '') === v.number.replace(/^0+/, '') && (!v.bank || !c.bank || L.sameBank(c.bank, v.bank))); if (rec) { if (dir === 'in') v.party ||= rec.who; if (rec.dead) checks.push(`The shop marked this cheque as ${rec.dead.toLowerCase()}. Do not bank it.`); else if (rec.h) checks.push(`The shop asked to hold this cheque${rec.h === 'yes' ? '' : ` until ${L.fmtDate(rec.h, true)}`}.`); }
  if (!v.number) d.number = 'Not read. Type or say it.'; else if (M.p < SURE || v.number.length !== 6) d.number = 'Not fully sure. Please check.';
  if (!v.amount) d.amount = 'Not read. Type or say it.'; else if (rec?.diff.includes('amount')) d.amount = `The shop's record says ${money(rec.a)}. Please check the cheque.`; else if (res.amount.p < SURE) d.amount = 'Not sure about the handwriting. Please check.';
  if (!v.due) d.due = 'Not read. Type or say it.'; else if (rec?.diff.includes('due')) d.due = `The shop's record says ${L.fmtDate(rec.d, true)}. Please check the cheque.`; else if (res.date.p < SURE) d.due = 'Not sure about the handwriting. Please check.'; else if (v.due < today()) d.due = `This date has passed (${L.whenText(v.due, today())})`;
  scan.read = { number: v.number, amount: res.own ? res.own.amount : v.amount, due: res.own ? res.own.due : v.due }; if (keep) for (const k of ['party', 'payee', 'note', 'received', 'accountId']) if (keep.values?.[k]) v[k] = keep.values[k];
  chequeForm({ dir: keep?.dir || dir, values: v, doubts: d, checks, same: keep?.id ? null : same, match: rec && !rec.diff.length ? (rec.sure ? 'same' : 'filled') : '', photo: scan.photo, scanned: true, scan, by: 'cordo' });
  if (S.viaVoice) { S.viaVoice = false; hands = true; answer(`I read it. ${missing()}${Object.keys(d).length ? ' Please check the marked boxes.' : ''}`); }
}
async function askAI(btn) { // only when the owner taps it, for this one cheque
  const o = S.form, scan = o?.scan; if (!scan) return;
  await busy(btn, async () => { const r = await api('scan', 'POST', await b64(scan.ai), 'text/plain'); if (S.form !== o) return; if (scan.res.micr?.number && r.fields.number && r.fields.number !== scan.res.micr.number) r.doubts.number ||= `CORDO read ${scan.res.micr.number}. Please check.`; chequeForm({ ...o, dir: r.dir === 'out' ? 'out' : o.dir, values: { ...r.fields, party: o.values.party, accountId: r.fields.accountId || o.values.accountId }, doubts: r.doubts, checks: r.checks, by: 'ai' }); });
}
async function learn(o, saved) { // every checked cheque teaches the reader
  const R = await reader(), { res, key, read } = o.scan, samples = [R.sampleFrom(res.amount.strip, 'amount', saved.amount), R.sampleFrom(res.date.strip, 'date', saved.due)].filter(Boolean);
  await api('brain', 'POST', { samples, drawer: o.dir === 'in' && key ? { k: key, party: saved.party } : undefined, bank: res.micr?.bank, layout: res.moved && read.amount === saved.amount && read.due === saved.due ? { date: R.toLocal(res.micr, res.box.date), amount: R.toLocal(res.micr, res.box.amount) } : undefined, mark: { number: read.number === saved.number, amount: read.amount === saved.amount, due: read.due === saved.due } });
  const B = await getBrain(true); if (B.samples >= 8 && B.samples - (B.taught?.n || 0) >= Math.max(4, B.samples * .08) && !S.teaching) { S.teaching = true; try { const { samples: all } = await api('brain/samples'), t = await R.teach(all); if (t) await api('brain/head', 'PUT', { head: t.better ? t.head : null, n: B.samples, before: t.before, after: t.after }); await getBrain(true); } finally { S.teaching = false; } }
}
function readerCard() {
  const B = brain; if (!B) { getBrain().then(() => S.tab === 'set' && !sheet.open && render()).catch(() => {}); return ''; }
  const m = B.marks, pct = i => Math.round(m.reduce((t, x) => t + x[i], 0) / m.length * 100), banks = Object.keys(B.layouts);
  return `<div class="card"><h2>Cheque reader</h2><p class="sm mut" style="margin-top:4px">It reads on the phone and learns each time you save a scan.</p>${m.length ? `<dl class="dl" style="margin:14px 0 0"><dt>Number read right</dt><dd class="n">${pct(0)}%</dd><dt>Amount read right</dt><dd class="n">${pct(1)}%</dd><dt>Date read right</dt><dd class="n">${pct(2)}%</dd></dl><p class="sm mut" style="margin-top:8px">Your last ${m.length} scan${m.length > 1 ? 's' : ''}, before your corrections.</p>` : '<p style="margin-top:12px">No scans yet.</p>'}
  <p class="sm mut" style="margin-top:8px">Banks it knows: ${banks.length ? banks.map(b => esc(L.BANKS[b])).join(', ') : 'none yet'}. Handwriting examples: ${B.samples}.${B.taught ? ` Test on writing it had not seen: ${B.taught.before} right before learning, ${B.taught.after} after${B.taught.on ? '' : ', so the original stays in use'}.` : ''}</p></div>`;
}

// ---------- the talking assistant ----------
// ears and mouth: talk.js   answers: assistant.js   changes: voice.js, then act() below. Every change is confirmed first.
const N = n => `\u0001${n}\u0002`, plainText = h => h.replace(/<br>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, 'and').replace(/\s+/g, ' ').trim();
S.memo = {}; let vt = 0, hands = false, missed = 0; // vt: every new step makes older ones stop
const canHear = () => window.SpeechRecognition || window.webkitSpeechRecognition, srWorks = () => canHear() && !(isIOS && installed());
const SAY = ['What should I do today?', 'What is due this week?', 'Remind me to call the shop tomorrow at 10', 'Which cheques can I bank today?', 'Compare this month with last month', 'Who owes me the most?', 'Do I have enough money in the bank?', 'What does the shop owe me?', 'Who is not paid this month?', 'How much do the workers owe?', 'Mark cheque 4521 as cleared', 'Scan a cheque', 'Add a cheque from City Shoe Shop, 1 lakh 25 thousand, due 5 January', 'How do I turn on alerts?'];
const examples = () => (S.form ? '<p class="sm mut ex">Say: “amount 45 thousand”, “date 5 January”, “number 4521”, “from City Shoe Shop”, “save”.</p>' : `<div class="scroll ex">${SAY.map(t => `<button class="chip" data-a="saythis" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>`);
const askButtons = () => '<div class="row" style="margin:12px 0 0"><button class="btn plain" data-a="vno">No</button><button class="btn" data-a="vyes">Yes</button></div>';
const HINT = { idle: 'Tap to talk', wait: 'If your phone asks, tap Allow', hear: 'Listening', blind: 'Speak, then tap when you finish', think: 'One moment', talk: 'Tap to interrupt' };
function closeVoice() { vt++; hands = false; Talk.drop(); Talk.hush(); S.ask = S.pend = S.queue = null; S.lead = ''; const v = $('#voice'); if (v) { v.watcher?.destroy(); v.remove(); S.chat = []; } }
function panel() {
  let v = $('#voice'); if (v) return v; S.chat = []; v = document.createElement('section'); v.id = 'voice'; v.setAttribute('aria-label', 'CORDO assistant');
  v.innerHTML = `<div class="vt"><b>CORDO</b><button class="cls" data-a="hush" aria-label="Close the assistant">${ic('x')}</button></div><div class="vlog" role="log" aria-live="polite"></div><div class="vex"></div>
  <div class="vorb"><button class="orb" data-a="listen" aria-label="Talk"><i></i><i></i><span>${ic('mic')}</span></button><p class="vh"></p></div><form data-f="say"><input name="say" class="inp" placeholder="Or type to me" aria-label="Type to the assistant" autocomplete="off" enterkeyhint="send"></form>`;
  (sheet.open && !closing ? sheet : document.body).append(v); move(v, [{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320); mood('idle'); if ('CloseWatcher' in window) try { const w = new CloseWatcher(); w.onclose = () => closeVoice(); v.watcher = w; } catch {} return v;
}
function mood(m) { const v = $('#voice'); if (!v) return; v.dataset.m = m; v.querySelector('.vh').textContent = HINT[m]; v.style.setProperty('--lv', 0); v.querySelector('.orb').setAttribute('aria-label', m === 'hear' ? 'Finish speaking' : m === 'talk' ? 'Interrupt' : 'Talk'); }
function line(html, me) { const v = panel(); S.chat.push(`<p class="${me ? 'mine' : 'bot'}">${html}</p>`); S.chat = S.chat.slice(-8); const l = v.querySelector('.vlog'); l.innerHTML = S.chat.join(''); l.scrollTop = l.scrollHeight; }
function voiceBox(msg, extra = '') { const v = panel(); if (msg) { v.querySelector('.vh').textContent = plainText(A1.shown(msg)); } v.querySelector('.vex').innerHTML = extra; return v; }
async function answer(html, extra = '', say, o = {}) { // shows it, speaks it, then listens again while the conversation is on
  if (S.lead) { html = `${esc(S.lead)} ${html}`; if (say) say = `${S.lead} ${say}`; S.lead = ''; }
  const me = ++vt; Talk.drop(); const v = panel(); line(A1.shown(html)); const vx = v.querySelector('.vex'); vx.innerHTML = extra; vx.scrollTop = 0; S.memo.text = o.keep ? S.memo.text : plainText(html); mood('talk');
  const words = A1.spoken(plainText(say || html)); if (store.get('cq_quiet')) await wait(500); else await Talk.say(words, { voice: store.get('cq_voice'), rate: store.get('cq_rate') || 1 });
  if (me !== vt || !$('#voice')) return; if (o.end) { await wait(250); if (me === vt) closeVoice(); return; } if (hands && !document.hidden && !scanBox.open) { await wait(180); if (me === vt) return listen(true); } mood('idle');
}
let watching = false;
const watchMic = () => { if (watching) return; watching = true; Talk.allowed(st => { if (st === 'granted' && $('#voice') && $('#voice').dataset.m === 'idle' && !document.hidden) { S.chat = []; $('#voice .vex').innerHTML = ''; answer('Thank you. I can hear you now. What do you need?'); hands = true; } }); };
async function listen(auto) {
  watchMic();
  const v = panel(), m = v.dataset.m; if (!auto) { buzz(8); Talk.unlock(); missed = 0; } if (m === 'hear' || m === 'blind') { if (!auto) Talk.finish(); return; } if (m === 'think' || (m === 'wait' && !auto)) return;
  Talk.hush(); hands = true; const me = ++vt; if (!S.chat.length && !v.querySelector('.vex').innerHTML) v.querySelector('.vex').innerHTML = examples();
  if (!S.d.talk || !Talk.canRecord() || S.srOnly) return srWorks() ? browserEar(me) : typeOnly(S.d.talk || DEMO ? 'I can speak, but I cannot listen here. Please type to me.' : 'Listening is not switched on yet. Please type to me.');
  mood('wait'); const r = await Talk.record({ onLevel: x => v.style.setProperty('--lv', x.toFixed(2)), onState: s => me === vt && mood(s === 'blind' ? 'blind' : 'hear') }); if (me !== vt || !$('#voice')) return;
  if (r.error) { hands = false; console.warn(r.detail); return micHelp(r); }
  if (r.nothing) { if (!r.dropped) { hands = false; mood('idle'); if (!auto) voiceBox('I did not hear you. Tap and try again', examples()); } return; }
  mood('think'); let t; try { t = (await api('hear', 'POST', r.audio, 'text/plain')).text; } catch (e) { if (me !== vt) return; if (e.status === 401) return start(); if (e.status === 429 || e.status === 409 || e.status === 502) { if (srWorks()) { S.srOnly = true; return answer('Please say that once more.'); } } hands = false; return answer(esc(e.message)); }
  if (me !== vt) return; if (!t) { if (++missed > 1) { hands = false; return answer('I still can\'t hear you clearly. Move closer to the phone, and tap me again.'); } return answer('Sorry, I did not catch that. Say it again.'); }
  missed = 0; return obey([t]);
}
const HOST = location.host;
function micHelp({ error, detail }) { S.chat = []; // says exactly which permission is missing, and how to give it
  const steps = a => `<ol class="how">${a.map(x => `<li>${x}</li>`).join('')}</ol><p class="sm mut" style="margin:10px 0 0">Until then, tap the box below and use the microphone on your keyboard. I will still answer aloud.</p><div class="row" style="margin-top:12px"><button class="btn" data-a="miccheck">Check again</button></div><p class="sm mut" style="margin:10px 0 0">${esc(detail || '')}</p>`;
  if (error === 'none') return answer('I can\'t find a microphone on this device.'); if (error === 'busy') return answer('Another app is using the microphone. End any call or recording, and tap me again.', steps(['End calls, recordings and voice messages.', 'Close this app fully and open it again.']));
  if (error === 'dismissed') return answer('The question was closed before you chose Allow. Tap Check again, and then tap Allow.', steps(['Tap <b>Check again</b>.', 'When the phone asks, tap <b>Allow</b>.']));
  if (isIOS) return answer('The iPhone is blocking the microphone for this app. The steps are on the screen.', steps(['Open iPhone <b>Settings</b>, then <b>Apps</b>, then <b>Safari</b>, then <b>Microphone</b>.', 'Choose <b>Allow</b>.', 'Close this app fully and open it again.']));
  if (error === 'phone') return answer('This site is allowed, but the phone is not giving the microphone to Chrome. The steps are on the screen.', steps(['Open phone <b>Settings</b>, <b>Apps</b>, <b>Chrome</b>, <b>Permissions</b>, <b>Microphone</b>.', 'Choose <b>Allow only while using the app</b>.', 'In phone Settings, search <b>Microphone access</b> and make sure it is on.', 'Close Chrome and this app fully, and open the app again.']));
  return answer('Chrome is blocking the microphone for this one site. The steps are on the screen.', steps(['Open <b>Chrome</b>, tap <b>⋮</b>, then <b>Settings</b>.', 'Tap <b>Site settings</b>, then <b>Microphone</b>.', `Under Blocked, tap <b>${esc(HOST)}</b> and choose <b>Allow</b>.`, 'Close this app fully and open it again.']));
}
const typeOnly = msg => { hands = false; line(esc(msg)); voiceBox('', examples()); mood('idle'); $('#voice input').focus(); };
function browserEar(me) { // Chrome on Android can also listen by itself; used when Cloudflare cannot
  const SR = canHear(), r = new SR(); let heard = '', done = false, wd; r.lang = 'en-IN'; r.interimResults = true; r.maxAlternatives = 4; mood('hear'); const end = f => { if (done) return; done = true; clearTimeout(wd); try { r.stop(); } catch {} if (me === vt) f(); };
  r.onresult = e => { const q = e.results[e.results.length - 1]; heard = [...e.results].map(x => x[0].transcript).join(' '); $('#voice .vh').textContent = heard; if (q.isFinal) end(() => obey(e.results.length === 1 ? [...q].map(a => a.transcript) : [heard])); };
  r.onerror = e => end(() => { hands = false; if (e.error === 'no-speech' || e.error === 'aborted') return mood('idle'); answer(e.error === 'not-allowed' ? 'The microphone is not allowed for this app yet. Allow it in your phone settings, and open the app again.' : 'I cannot listen on this phone right now. Please type to me.'); }); r.onend = () => end(() => (heard ? obey([heard]) : (hands = false, mood('idle')))); wd = setTimeout(() => end(() => { hands = false; mood('idle'); }), 9000); try { r.start(); } catch { end(() => typeOnly('I cannot listen on this phone. Please type to me.')); }
}
const names = () => [...new Set(S.d.cheques.flatMap(c => [c.party, c.givenTo]).filter(Boolean))];
function vctx() { const pc = planCx(), s = S.d.settings, now = L.localNow(), nx = L.nextAlert(S.d.cheques, s, now); return { todos: pc.todos, more: pc.more, people: book.folk(), today: today(), time: now.time, cheques: S.d.cheques, accounts: S.d.accounts, names: names(), settings: s, alertsOn: !!S.sub || DEMO, nextAlert: nx ? `The next alert is ${L.whenText(nx.date, now.date)}, at ${L.fmtTime(nx.time)}. ${nx.count > 1 ? `There will be ${nx.count} alerts.` : nx.first.title.replace('·', 'for')}` : 'No alerts are waiting.', form: !!S.form, asking: !!S.ask, current: sheet.open ? S.current : null }; }
const remember = r => { const m = S.memo; if (r.list) m.list = r.list.map(c => c.id); if (r.one) m.one = r.one.id; else if (r.list) m.one = r.list.length === 1 ? r.list[0].id : null; if (r.spec) { m.spec = r.spec; m.how = r.how; } m.at = r.at; };
function reply(r) { if (!r.keep) remember(r); if (r.plan) { planned = P1.plan(planCx()); return answer(esc(r.text), planned.length ? `<div class="card plan" style="margin-top:12px"><div class="lines">${planRows(6)}</div></div>` : ''); } if (r.bank) return answer(esc(r.text), `<div class="list vl">${r.list.slice(0, 5).map(row).join('')}</div><button class="btn" style="margin-top:10px" data-a="bankrun">Open the bank list</button>`); const a = r.guide || r.end ? [] : r.list || (r.one ? [r.one] : []); return answer(esc(r.text), r.help ? examples() : a.length ? `<div class="list vl">${a.slice(0, 5).map(row).join('')}</div>` : '', '', { end: r.end, keep: r.keep }); }
async function several(parts) { // "mark 4521 as cleared and tell me what is due tomorrow": answers are joined, changes are confirmed one by one
  const said = []; for (let i = 0; i < parts.length; i++) { const d = decide(parts[i]), txt = d?.say?.text || d?.shop?.text || d?.pay?.text || (d?.book && d.text); if (txt) { if (d.say && !d.say.keep) remember(d.say); said.push(txt); continue; } S.queue = parts.slice(i + 1); S.lead = said.join(' '); if (d?.act) return act(d.act, parts[i]); return obey([parts[i]], 1); }
  return answer(esc(said.join(' ')), S.memo.list?.length ? `<div class="list vl">${S.memo.list.map(byId).filter(Boolean).slice(0, 5).map(row).join('')}</div>` : '');
}
const done = msg => { const q = S.queue?.shift(); if (!q) return answer(`${msg} Anything else?`); S.lead = msg; return obey([q]); }; // go on with the rest of the sentence
const CHANGE = new Set(['status', 'add', 'delete', 'edit', 'scan', 'undo', 'time', 'day', 'hide', 'test', 'alertson', 'alertsoff', 'mute', 'csv', 'refresh', 'tab', 'account', 'open', 'fill', 'dir', 'save']);
async function obey(alts, deep = 0) {
  const text = alts[0]; if (!deep) line(esc(text), true); const i = $('#voice input'); if (i) i.value = '';
  try {
    if (S.ask) { const y = understand(A1.strip(text), { ...vctx(), asking: true }); if (y.do === 'yes' || y.do === 'no') return await act(y, text); S.ask = S.queue = null; }
    alts = alts.map(P1.fixed); const parts = deep || S.form ? [] : P1.split(alts[0]); if (parts.length > 1) return await several(parts);
    let best = null; for (const a of alts) { const x = decide(a); if (x && (!best || x.p > best.p)) best = x; if (best?.p === 2) break; }
    if (best) { if (best.book) { S.memo.one = null; S.memo.list = []; return answer(esc(best.text), `<div class="row" style="margin:12px 0 0"><button class="btn soft" data-a="k_show" data-v="${best.book}">Show me</button></div>`); } if (best.pay) { S.memo.one = null; S.memo.list = []; const x = best.pay; return answer(esc(x.text), `<div class="row" style="margin:12px 0 0"><button class="btn soft" data-a="pv_show" data-t="p_${x.pay}" data-id="${esc(x.one || '')}">Show me</button></div>`); } if (best.shop) { S.memo.one = null; S.memo.list = []; const x = best.shop; return answer(esc(x.text), `<div class="row" style="margin:12px 0 0"><button class="btn soft" data-a="s_show" data-t="s_${x.shop}" data-id="${esc(x.one || '')}">Show me</button></div>`); } if (best.say) return reply(best.say); if (deep && ['time', 'day', 'hide', 'mute'].includes(best.act.do)) return ask(`Do you want me to ${text.replace(/[.?]$/, '')}?`, () => act(best.act, text)); return await act(best.act, text); }
    if (!deep && S.d.talk && text.trim().split(/\s+/).length > 1) { const me = ++vt; mood('think'); let r = null; try { r = await api('assist', 'POST', { text, before: S.memo.text || '' }); } catch (e) { if (e.status === 401) return start(); if (e.status === 429) return answer(esc(e.message)); } if (me !== vt) return; if (r?.command) return obey([r.command], 1); if (r?.say) return answer(esc(r.say)); }
    return answer('Sorry, I did not understand that. Say it another way, or try one of these.', examples(), 'Sorry, I did not understand that. Please say it another way.');
  } catch (e) { if (e.status === 401) return start(); answer(esc(e.message)); }
}
function decide(text) { // a question to answer, or something to do
  const t = A1.strip(text), cx = vctx(), ref = A1.refer(t, S.memo, cx); if (ref && !cx.current) cx.current = ref.id;
  if (S.pend) { const p = S.pend; S.pend = null; const c = ref || (p.list.length && A1.refer(t.replace(/ $/, ' one '), { list: p.list.map(c => c.id) }, cx)); if (c && p.list.includes(c)) return { act: { ...p, list: [c] }, p: 2 }; }
  if (ref && / (?:open|show(?: me)?|see) (?:it|that|this|the cheque)(?: cheque)? /.test(t) && !A1.isQuestion(t)) return { act: { do: 'open', list: [ref] }, p: 2 };
  if (/^ (?:open|show|show me|go to|take me to|switch to) (?:the |my )?(?:shop|shop side|shop app|shop screen|cheque manager|shop summary) $/.test(t)) return { act: { do: 'shop' }, p: 2 }; if (inShop() && / (?:my app|my cheques|own cheques) /.test(t) && !A1.isQuestion(t)) return { act: { do: 'tab', tab: 'home' }, p: 2 };
  if (/^ (?:open|show|show me|go to|take me to|switch to) (?:the |my )?(?:salary|salaries|payroll|workers?|staff|salary (?:side|screen|system|section|summary)|loans?|loans and advances) $/.test(t)) return { act: { do: 'pay', tab: / loan/.test(t) ? 'p_loan' : / (?:worker|workers|staff) /.test(t) ? 'p_work' : 'p_over' }, p: 2 }; if (inPay() && / (?:my app|my cheques|own cheques) /.test(t) && !A1.isQuestion(t)) return { act: { do: 'tab', tab: 'home' }, p: 2 };
  if (!S.form && !S.ask && (aboutPay(t) || inPay()) && !/^ (?:add|mark|give|delete|edit|scan|remind|save|call|deposit|undo|turn|send|whatsapp) /.test(t) && !/ (?:cheques?|shop) /.test(t) && !/^ how (?:do|can|to) /.test(t)) { const r = pay.talk(t); if (r) return { pay: r, p: 2 }; }
  const sk = !S.form && P1.skill(text, cx, S.memo); if (sk) return sk.say ? { say: sk.say, p: 2 } : { act: sk.act, p: 2 };
  const nb = !S.form && B1.heardEntry(t); if (nb) return { act: { do: 'bill', ...nb }, p: 2 };
  if (!S.form) { const b = book.talk(t); if (b) return { ...b, p: 2 }; }
  const who = matchName(t, cx.names), bare = who ? t.replace(L.tidyName(who), ' ') : t, said = aboutShop(bare); if (!S.form && (said || (inShop() && !/ (?:my app|my cheques) /.test(t) && A1.isQuestion(t))) && !/^ (?:add|mark|give|delete|edit|scan|remind|save|call|deposit|undo|turn|send) /.test(t) && !(said && A1.guide(t) && /^ (?:how (?:do|can|to)|what is the) /.test(t) && / (?:connect|link|pin|key|lock) /.test(t))) { const r = shop.talk(bare, A1.period(bare, cx.today), said); if (r) return { shop: r, p: 2 }; }
  const a = understand(t, cx), does = CHANGE.has(a.do) && !(a.list && !a.list.length && !a.number); if (S.form && ['fill', 'dir', 'save', 'close'].includes(a.do)) return { act: a, p: 2 }; if (does && !A1.isQuestion(t)) return { act: a, p: 2 };
  const q = A1.think(text, cx, S.memo); if (q) return { say: q, p: 2 }; if (does || a.do === 'close' || CHANGE.has(a.do)) return { act: a, p: 1 }; return null;
}
const one = c => `${N(c.number)}, ${c.party}, ${money(c.amount)}`;
const ask = (q, yes, extra = '') => { S.ask = yes; return answer(esc(q), extra + askButtons()); };
async function act(r, heard) {
  const st = S.d.settings, single = (what, f) => { if (r.list.length === 1) { S.memo.one = r.list[0].id; return f(r.list[0]); } if (r.list.length) { S.pend = r; remember({ list: r.list }); const a = r.list.slice(0, 4); return answer(`${r.list.length} cheques match. ${a.map((c, i) => `${i + 1}: ${money(c.amount)}, ${esc(c.party)}, ${L.fmtDate(c.due)}`).join('. ')}. Which one? Say the first, or the second.`, `<div class="list vl">${r.list.slice(0, 5).map(row).join('')}</div>`); } return answer(r.number ? `I can't find cheque ${N(esc(r.number))}.` : `Which cheque? Say its number, for example, ${what} cheque ${N('4521')}.`); };
  if (r.do !== 'yes' && r.do !== 'no') S.ask = null;
  switch (r.do) {
    case 'yes': { const f = S.ask; S.ask = null; return f ? f() : null; }
    case 'no': S.ask = null; return S.queue?.length ? done('OK, not changed.') : answer('OK, nothing was changed.');
    case 'todo': { const id = await saveTodo({ text: r.text, date: r.date, time: r.time }); S.undo = async () => { await api('todos/' + id, 'DELETE'); await load(); }; return done(`I will remind you ${P1.todoWhen(r, today())}: ${esc(r.text)}.${S.sub || DEMO ? '' : ' Turn on alerts on this phone, so it can ring.'}`); }
    case 'tododone': await api('todos/' + r.item.id, 'PUT', { done: true }); await load(); S.undo = async () => { await api('todos/' + r.item.id, 'PUT', { done: false }); await load(); }; return done(`Good. I ticked off: ${esc(r.item.text)}.`);
    case 'call': { const p = book.folk().find(p => p.name === r.name); if (!p) return answer(`I have no number for ${esc(r.name)}. Save it under Cheques, People.`); if (!p.phone) return answer(`I have no phone number for ${esc(p.name)} yet. Tap to add it.`, `<button class="btn soft" style="margin-top:12px" data-a="k_add" data-k="${esc(p.k)}">${ic('phone')}Add a phone number</button>`); hands = false; return answer(`${r.wa ? 'Tap WhatsApp to write to' : 'Tap Call to ring'} ${esc(p.name)}.`, `<div style="margin-top:12px">${book.reach(p, p.call.map(x => x.w.msg).join('\n\n'))}</div>`); }
    case 'bulk': { const a = r.list; if (!a.length) return answer(r.later ? `Those cheques are dated later, so the bank will not take them yet.` : `There are no cheques to mark as ${L.STATUS[r.status].label.toLowerCase()}.`); if (a.length === 1) return act({ do: 'status', status: r.status, list: a }); remember({ list: a }); return ask(`Mark ${a.length} cheques, ${money(sum(a))} in total, as ${L.STATUS[r.status].label.toLowerCase()}?${r.later ? ` ${r.later} dated later ${r.later > 1 ? 'are' : 'is'} left out.` : ''}`, async () => { voiceBox('Saving'); await many(a, r.status); done('Done.'); }, `<div class="list vl">${a.slice(0, 6).map(row).join('')}</div>`); }
    case 'change': return single('change', c => { let due = r.due; if (r.by) { if (r.by.u === 'month') { const [y, m, d] = c.due.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + r.by.n + 1, 0)).getUTCDate(); due = new Date(Date.UTC(y, m - 1 + r.by.n, Math.min(d, last))).toISOString().slice(0, 10); } else due = L.addDays(c.due, r.by.n * (r.by.u === 'week' ? 7 : 1)); } const shut = due && L.closedReason(due, st.holidays); return ask(`Change cheque ${one(c)}, to ${due ? A1.longDate(due, today()) : money(r.amount)}?${shut ? ` The bank is closed that day.` : ''}`, async () => { voiceBox('Saving'); const old = { ...c }; await api('cheques/' + c.id, 'PUT', { ...c, ...(due ? { due } : { amount: r.amount }) }); await load(); toast('Cheque changed', () => busy(null, async () => { await api('cheques/' + c.id, 'PUT', old); await load(); })); done('Done.'); }); });
    case 'help': return reply(A1.think('help', vctx(), S.memo));
    case 'undo': if (!S.undo) return answer('There is nothing to undo.'); { const u = S.undo; S.undo = null; $('#toast').classList.remove('on'); await u(); return answer('Undone.'); }
    case 'close': if (sheet.open) { closeSheet(); return answer('Closed. Anything else?'); } hands = false; return answer('OK.', '', '', { end: true });
    case 'tab': if (sheet.open) closeSheet(); if (S.tab !== r.tab) goTab(r.tab); return answer({ cal: 'Here is your calendar.', set: 'Here are your alerts and accounts.', home: 'Here is the home screen.', list: 'Here are your cheques.' }[r.tab]);
    case 'bill': if (!S.d.shop || !(S.d.ledger || []).some(x => x.kind === 'start')) return answer('First start the shop account, under Shop, To me, Account. Then I can add it.'); hands = false; closeVoice(); book.entry(r.kind, r.x); return;
    case 'shop': if (sheet.open) closeSheet(); if (!inShop()) goTab('s_over'); if (!S.d.shop) return answer('The shop section is coming soon.'); if (!shop.ready()) { await wait(900); if (!shop.ready()) return answer(shop.K.lock ? 'Here is the shop. Enter your PIN to open it.' : 'Here is the shop. I am still reading it.'); } return answer(esc(shop.talk(' shop summary ', null, true).text));
    case 'pay': { if (sheet.open) closeSheet(); if (S.tab !== r.tab) goTab(r.tab); if (!pay.ready()) await wait(900); return answer(esc(pay.talk(r.tab === 'p_loan' ? ' loans and advances ' : ' salary summary ').text)); }
    case 'scan': closeVoice(); if (sheet.open) closeSheet(); S.viaVoice = true; if (!store.get('cq_quiet')) Talk.say('Point at the cheque.', { voice: store.get('cq_voice') }); return openScan(true);
    case 'list': if (sheet.open) closeSheet(); S.tab = 'list'; S.q = r.q || ''; if (r.view) S.view = r.view; render(); return answer('Here they are.');
    case 'open': return single('open', c => { openCheque(c.id); return reply(A1.about(c, ' ', vctx())); });
    case 'edit': return single('edit', c => { chequeForm({ id: c.id, dir: c.dir, values: c }); return answer('What should I change? Say, for example, amount 45 thousand, or date 5 January. Then say save.'); });
    case 'delete': return single('delete', c => ask(`Delete cheque ${one(c)}?`, async () => { await removeCheque(c.id); S.queue?.length ? done('Deleted.') : answer('Deleted. Say undo to bring it back.'); }));
    case 'status': return single(r.status === 'given' ? 'give' : 'mark', c => {
      if (r.status === 'given' && !r.to) { openCheque(c.id); return answer(`Who are you giving cheque ${N(c.number)} to? Say, give it to, and the name.`); } if (c.status === r.status) return answer(`Cheque ${esc(c.number)} is already ${L.STATUS[c.status].label.toLowerCase()}.`); if (!L.NEXT[c.dir][c.status].includes(r.status)) return answer(`Cheque ${esc(c.number)} is ${L.STATUS[c.status].label.toLowerCase()}, so it can't be changed to ${L.STATUS[r.status].label.toLowerCase()}.`);
      return ask(r.status === 'given' ? `Give cheque ${one(c)}, to ${r.to}, ${r.why === 'supplier' ? 'supplier payment' : r.why}?${c.acPayee ? ' It is crossed account payee only, so they may not be able to bank it.' : ''}` : `Mark cheque ${one(c)}, as ${L.STATUS[r.status].label.toLowerCase()}?`, async () => { voiceBox('Saving'); await setStatus(c, r.status, r.status === 'given' ? { givenTo: r.to, givenFor: r.why } : {}); done('Done.'); }); });
    case 'mute': return single('turn off alerts for', c => ask(`Turn alerts ${r.on ? 'on' : 'off'} for cheque ${one(c)}?`, async () => { await api('cheques/' + c.id, 'PUT', { ...c, muted: !r.on }); await load(); done('Done.'); }));
    case 'account': acctForm(); hands = false; return answer('Fill in your account here, and tap Save.');
    case 'add': { const n = Object.keys(r.fields).length; chequeForm({ dir: r.dir, values: { ...r.fields }, spoken: true }); const miss = missing(); return answer(n ? miss : `Tell me about the cheque. ${miss}`); }
    case 'fill': fillForm(r.fields); return answer(missing());
    case 'dir': sheet.querySelector(`[data-seg=dir] [data-v=${r.dir}]`)?.click(); return answer(missing());
    case 'save': { const m = missing(true); if (m) return answer(m); const f = sheet.querySelector('form[data-f=cheque]'); voiceBox('Saving'); await saveCheque(f, r.next ? 'next' : 'save'); if (S.form) return answer(esc($('#err')?.textContent || 'Please check the form.')); if (r.next) return closeVoice(); return done('Saved. I will remind you before the date.'); }
    case 'time': { const k = r.due ? 'dueTimes' : 'times', has = st.times.includes(r.time) || st.dueTimes.includes(r.time); if (!r.on) { if (!has) return answer(`There is no alert at ${L.fmtTime(r.time)}.`); if (st.times.length + st.dueTimes.length < 2) return answer('Keep at least one alert time. Add another one first.'); await saveSettings({ times: st.times.filter(x => x !== r.time), dueTimes: st.dueTimes.filter(x => x !== r.time) }); return answer(`Alert at ${L.fmtTime(r.time)} removed.`); } await saveSettings({ [k]: [...st[k], r.time] }); return answer(`Alert added at ${L.fmtTime(r.time)}${r.due ? ', on the due day only' : ''}.`); }
    case 'day': if (r.n > 30) return answer('Choose 30 days or less.'); await saveSettings({ days: r.on ? [...st.days, r.n] : st.days.filter(d => d !== r.n) }); return answer(`${r.on ? 'You will get' : 'You will not get'} an alert ${r.n ? `${r.n} day${r.n > 1 ? 's' : ''} before` : 'on the due day'}.`);
    case 'hide': await saveSettings({ hideAmounts: r.on }); return answer(r.on ? 'Amounts are hidden on the lock screen.' : 'Amounts show on the lock screen.');
    case 'test': if (/\b(?:all|every|everyone|everybody|phones|devices|users)\b/i.test(heard || '')) return answer(esc(await testAll())); if (!S.sub) return answer('Turn on alerts for this phone first.'); if (!DEMO) await api('push/test', 'POST', { endpoint: S.sub.endpoint }); return answer('Test alert sent.');
    case 'alertson': case 'alertsoff': goTab('set'); return answer(r.do === 'alertson' ? 'Tap Turn on alerts. The phone needs your tap for this.' : 'Tap Turn off if you are sure.');
    case 'csv': closeVoice(); return csv();
    case 'refresh': await load(); return answer('Up to date.');
    default: return answer('Sorry, I did not understand that. Try one of these.', examples());
  }
}
function missing(strict) {
  const f = sheet.querySelector('form[data-f=cheque]'); if (!f) return ''; const g = n => f.elements[n]?.value?.trim(), m = []; if (!L.parseMoney(g('amount'))) m.push('the amount'); if (!g('due')) m.push('the date'); if (!g('number')) m.push('the cheque number'); if (!g('party')) m.push(S.form.dir === 'out' ? 'who it is to' : 'who gave it'); if (S.form.dir === 'out' && f.elements.accountId && !g('accountId')) m.push('which account');
  return m.length ? `I still need ${m.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : strict ? '' : `Cheque ${N(esc(g('number')))}, Rs ${esc(g('amount'))}, ${L.fmtDate(g('due'), true)}, ${S.form.dir === 'out' ? 'to' : 'from'} ${esc(g('party'))}. Say save if that is right.`;
}
function fillForm(v) {
  const f = sheet.querySelector('form[data-f=cheque]'); if (!f) return; const set = (n, x) => { const el = f.elements[n]; if (!el || x === undefined) return; el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); move(el, [{ background: '#d9f3e6' }, { background: '#fff' }], 900); };
  if (v.amount) set('amount', money(v.amount, false).slice(3)); set('due', v.due); set('number', v.number); set('party', v.party); set('bank', v.bank); set('branch', v.branch); set('accountId', v.accountId); set('note', v.note);
}

// ---------- small forms ----------
function acctForm(id) {
  const a = S.d.accounts.find(x => x.id === id) || {}, used = S.d.cheques.some(c => c.accountId === id);
  openSheet(id ? 'Edit account' : 'Add my account', `<form data-f="acct" data-id="${id || ''}"><label class="f"><span>Name you use for it</span><input name="name" maxlength="40" required placeholder="NDB private" value="${esc(a.name)}" autocomplete="off"></label>
  <label class="f"><span>Bank</span><input name="bank" list="banks" maxlength="60" required value="${esc(a.bank)}" autocomplete="off"></label>${bankList()}
  <label class="f"><span>Last 4 digits of the account number</span><input name="last4" class="n" inputmode="numeric" maxlength="4" value="${esc(a.last4)}" autocomplete="off"></label><p class="sm mut" style="margin:6px 2px 0">The scanner uses these to recognise your own cheques.</p>
  <label class="f"><span>Balance today, if you want low-balance warnings (Rs)</span><input name="balance" class="n" inputmode="decimal" value="${a.balance != null ? money(a.balance, false).replace('Rs ', '') : ''}" autocomplete="off"></label><p class="sm mut" style="margin:6px 2px 0">${a.balanceAt ? `Typed on ${new Date(a.balanceAt).toLocaleDateString('en-GB', { timeZone: L.TZ })}. ` : ''}It goes down when you mark your cheque as cleared. It does not read your bank, so type it again after deposits.</p>
  <p class="err" id="err" role="alert"></p><button class="btn" style="margin-top:12px">Save</button>${id && !used ? `<button type="button" class="btn plain" style="margin-top:10px" data-a="delacct" data-id="${id}">Delete account</button>` : ''}</form>`);
}
const pickVoice = () => { const l = Talk.voices(), cur = Talk.bestVoice(store.get('cq_voice')); openSheet('Choose the voice', l.length ? `<div class="list">${l.map(v => `<button class="it" style="grid-template-columns:1fr auto" data-a="usevoice" data-v="${esc(v.name)}"><span class="w"><span class="b">${esc(v.name)}</span><span class="sm mut">${esc(v.lang)}</span></span><span class="r">${cur?.name === v.name ? ic('ok') : ''}</span></button>`).join('')}</div><p class="sm mut" style="margin-top:12px">${isIOS ? 'For a more natural voice, open iPhone Settings, then Accessibility, then Read and Speak (or Spoken Content), then Voices, and download an Enhanced or Premium English voice.' : 'For more voices, open your phone settings and search for text to speech.'}</p>` : '<p>No voices were found on this phone.</p>'); };
const askOne = (title, f, k, type, label, val) => openSheet(title, `<form data-f="${f}" data-k="${k}"><label class="f"><span>${label}</span><input name="v" type="${type}" value="${val}" required></label><button class="btn" style="margin-top:20px">Add</button></form>`);
function csv() {
  if (DEMO) return toast('Preview only. The real app downloads the file here.');
  const q = v => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const rows = [['Type', 'Status', 'Cheque number', 'Amount', 'Cheque date', 'Name', 'Bank', 'Branch', 'My account', 'Given to', 'Given for', 'Given on', 'Received / written on', 'Finished on', 'Note'], ...S.d.cheques.map(c => [c.dir === 'out' ? 'My cheque' : 'Received', L.STATUS[c.status].label, c.number, (c.amount / 100).toFixed(2), c.due, c.party, c.bank, c.branch, c.accountName, c.givenTo, c.givenFor, c.givenOn, c.received, c.closedOn, c.note])];
  const file = new File(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], `cheques-${today()}.csv`, { type: 'text/csv' });
  if (isIOS && navigator.canShare?.({ files: [file] })) return G.busy(240000), navigator.share({ files: [file] }).catch(() => {});
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- events ----------
async function removeCheque(id) { const c = byId(id); await api('cheques/' + id, 'DELETE'); closeSheet(); await load(); toast(`Cheque ${c.number} deleted`, () => busy(null, async () => { await api(`cheques/${id}/restore`, 'POST', {}); await load(); })); }
function goTab(t) {
  buzz(5); if (t === S.tab) return scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  if (isAndroid && !DEMO) { if (S.tab === 'home') history.pushState({ tab: 1 }, ''); } // so the back button returns to Home first
  scrolls[S.tab] = scrollY; scrolls[t] = 0; S.tab = t; S.q = ''; if (t === 'home') pay.reset(); render(); if (inShop() || inPay()) (inPay() ? pay : shop).open().catch(e => e.status === 401 && start());
}
addEventListener('popstate', () => { if (S.d && S.tab !== 'home') { S.tab = 'home'; S.q = ''; render(); } });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.bip = e; if (S.guide) installGuide(); });
addEventListener('appinstalled', () => { S.bip = null; S.done = true; if (S.guide) installGuide(); });
const byId = id => S.d.cheques.find(c => c.id === id);
const shop = makeShop({ S, $, esc, money, ic, note, api, toast, busy, render: () => render(), goTab, openSheet, closeSheet, chequeForm, setStatus, load, derive, hex, today, listOf, keep: (k, v) => G.save(k, v), kept: k => G.read(k), book: () => book, unlocked: () => { pay.forget(); if (inPay()) pay.open().catch(() => {}); }, locked: () => pay.forget() });
const pay = makePay({ S, $, esc, money, ic, note, api, toast, busy, render: () => render(), goTab, openSheet, today, keep: (k, v) => G.save(k, v), kept: k => G.read(k), shop });
const book = makeBook({ S, $, esc, money, ic, note, api, toast, busy, render: () => render(), goTab, openSheet, closeSheet, listOf, load, today, shop });
const testAll = async () => { const r = DEMO ? { sent: 1 } : await api('push/all', 'POST', {}); if (r.gone) load(); return [r.sent ? `Test sent to ${r.sent} phone${r.sent > 1 ? 's' : ''}.` : '', r.later ? `${r.later} more will get it in a few minutes.` : '', r.gone ? `${r.gone} old phone${r.gone > 1 ? 's' : ''} removed.` : '', r.failed ? `${r.failed} did not accept it. Try again later.` : ''].filter(Boolean).join(' '); };
const A = {
  security: () => security(), theme: e => { theme(e.dataset.v); render(); }, lockmins: e => { G.mins(+e.dataset.n); buzz(6); e.parentNode.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === e)); }, locknow: () => { closeSheet(); G.now(); },
  finger, newpin: async () => { const k = await G.oldPin(); if (!k) return; try { if (await G.setup(k)) toast('PIN changed'); } catch (e) { toast(e.message); } }, newpw: () => openSheet('Change password', `<form data-f="newpw"><input type="text" name="username" value="owner" autocomplete="username" hidden><label class="f"><span>Your password now</span><input name="old" type="password" autocomplete="current-password" required></label><label class="f"><span>New password (10 or more characters)</span><input name="pw" type="password" autocomplete="new-password" minlength="10" required></label><p class="sm mut" style="margin:8px 2px 0">All other phones will be signed out.</p><p class="err" id="err" role="alert"></p><button class="btn" style="margin-top:14px">Save</button></form>`),
  kick: e => { const id = e.dataset.id; if (e.dataset.sure !== '1') { e.dataset.sure = '1'; e.textContent = 'Tap again to sign out'; return; } busy(e, async () => { const r = await api('lock/devices', 'DELETE', { id }); toast(`${r.n} signed out`); await security(); load(); }); },
  unwait: async e => { S.wait = S.wait.filter(b => b.id !== e.dataset.id); await G.save('cq_wait', S.wait.length ? S.wait : null); S.d.cheques = S.d.cheques.filter(c => c.id !== e.dataset.id); closeSheet(); render(); },
  plango: e => { const x = planned[+e.dataset.i]; if (!x) return; const b = { dataset: x.d }; ({ bankrun: bankRun, cleared: clearRun, todo: () => todoForm(S.d.todos.find(t => t.id === x.d.id)), view: () => { S.view = x.d.v; book.V.list = 'cheques'; goTab('list'); } }[x.a] || (() => { if ($('#voice')) { hands = false; closeVoice(); } A[x.a](b); }))(); }, planall: () => { planAll = !planAll; render(); }, newtodo: () => todoForm(), todos: todoList, todo: e => todoForm(S.d.todos.find(t => t.id === e.dataset.id)), tododone: e => busy(null, () => todoDone(e.dataset.id)), deltodo: e => busy(e, async () => { const x = S.d.todos.find(t => t.id === e.dataset.id); await api('todos/' + x.id, 'DELETE'); closeSheet(); await load(); toast('Reminder deleted', () => busy(null, () => saveTodo(x))); }),
  bankrun: () => { if ($('#voice')) { hands = false; closeVoice(); } bankRun(); }, mtick: e => { const t = S.tick, k = e.dataset.id, h = t.on.has(k); h ? t.on.delete(k) : t.on.add(k); e.setAttribute('aria-checked', !h); buzz(5); tickSum(); }, mdo: e => busy(e, async () => { const t = S.tick, a = t.list.filter(c => t.on.has(c.id)); await many(a, t.status); closeSheet(); }),
  testall: e => busy(e, async () => toast(await testAll())),  ...shop.A, ...pay.A, ...book.A, pv_show: e => { hands = false; closeVoice(); if (sheet.open) closeSheet(); if (S.tab !== e.dataset.t) goTab(e.dataset.t); if (e.dataset.id) setTimeout(() => pay.ready() && pay.openWorker(e.dataset.id), 260); }, k_add: e => { hands = false; closeVoice(); book.A.k_phone(e); }, k_show: e => { hands = false; closeVoice(); if (sheet.open) closeSheet(); book.A[e.dataset.v === 'account' ? 'k_go' : 'k_people'](); }, s_show: e => { hands = false; closeVoice(); if (sheet.open) closeSheet(); if (S.tab !== e.dataset.t) goTab(e.dataset.t); if (e.dataset.id) setTimeout(() => shop.ready() && shop.openOne(e.dataset.id), 260); },
  usevoice: e => { store.set('cq_voice', e.dataset.v); pickVoice(); A.voicetry(); }, retry: () => { if (sheet.open) closeSheet(); return S.d ? load() : start(); }, forgot: () => gate(S.hello, true),
  tab: e => goTab(e.dataset.t), view: e => { S.view = e.dataset.v; S.q = ''; render(); }, day: e => { S.day = e.dataset.d; render(); },
  mon: e => { buzz(5); const d = new Date(Date.UTC(+S.month.slice(0, 4), +S.month.slice(5) - 1 + +e.dataset.n, 1)).toISOString().slice(0, 10); S.month = d.slice(0, 7); S.day = S.month === today().slice(0, 7) ? today() : d; render(); move($('.cal'), [{ transform: `translateX(${e.dataset.n * 40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 280); },
  open: e => openCheque(e.dataset.id), close: () => closeSheet(), scan: openScan, endscan: endScan, shoot, snap: () => { G.busy(240000); $('#snap').click(); }, pickf: () => { G.busy(240000); $('#pickf').click(); },
  torch: async e => { const on = e.getAttribute('aria-pressed') !== 'true'; try { await cam.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); e.setAttribute('aria-pressed', on); } catch { e.hidden = true; } },
  install: async () => { const p = S.bip; S.bip = null; if (p) { p.prompt(); await p.userChoice; } if (S.guide) installGuide(); },
  type: () => chequeForm({ dir: 'in' }), typescan: () => { const photo = S.pending; S.pending = null; endScan(); chequeForm({ dir: 'in', photo }); },
  on: e => busy(e, alertsOn), off: e => busy(e, alertsOff), test: e => busy(e, async () => { if (!DEMO) await api('push/test', 'POST', { endpoint: S.sub.endpoint }); toast(DEMO ? 'Preview only. The real app sends an alert here.' : 'Test alert sent. It should arrive in a few seconds.'); }),
  status: e => busy(e, () => setStatus(byId(e.dataset.id), e.dataset.s)), give: e => giveForm(byId(e.dataset.id)),
  edit: e => { const c = byId(e.dataset.id); chequeForm({ id: c.id, dir: c.dir, values: c }); },
  del: e => busy(e, () => removeCheque(e.dataset.id)),
  voice: () => listen(), listen: () => listen(), miccheck: () => { mood('idle'); listen(); }, voicepick: () => pickVoice(), voicetry: () => { Talk.unlock(); Talk.say('Hello. I am CORDO. You have two cheques due this week.', { voice: store.get('cq_voice'), rate: store.get('cq_rate') || 1 }); }, rate: e => { store.set('cq_rate', +e.dataset.v); A.voicetry(); render(); }, hush: () => closeVoice(), saythis: e => { Talk.unlock(); vt++; Talk.drop(); obey([e.dataset.v]); }, vyes: () => { vt++; Talk.drop(); Talk.hush(); obey(['yes']); }, vno: () => { vt++; Talk.drop(); Talk.hush(); obey(['no']); },
  boxes: () => { const o = S.form; closeSheet(); showBoxes(o.scan, o); }, boxok: e => busy(e, boxesDone), cropok: e => busy(e, cropDone), turn: () => showCrop(turned(S.crop.c, 1), true), lens: () => { const l = lenses(); zoomTo(l[(l.findIndex(z => Math.abs(z - zoomNow) < .05) + 1) % l.length]); }, which: e => { const i = +e.dataset.i; S.crop.touched = true; S.crop.at = i; S.crop.q = S.crop.found[i].q; drawCrop(); },
  photo: () => { G.busy(240000); $('#homef').click(); }, askai: e => askAI(e),
  dup: e => busy(e, () => saveCheque(sheet.querySelector('form'), e.dataset.go, true)),
  fill: e => { const i = sheet.querySelector(`[name=${e.dataset.n}]`); i.value = e.dataset.v; i.closest('.f')?.classList.remove('doubt'); },
  dayn: e => { const n = +e.dataset.n, d = S.d.settings.days; saveSettings({ days: d.includes(n) ? d.filter(x => x !== n) : [...d, n] }); },
  deltime: e => { const k = e.dataset.k, s = S.d.settings; if (s.times.length + s.dueTimes.length < 2) return toast('Keep at least one alert time. Add another one first.'); saveSettings({ [k]: s[k].filter(t => t !== e.dataset.v) }); },
  addtime: e => askOne('Add an alert time', 'time', e.dataset.k, 'time', 'Time', e.dataset.k === 'dueTimes' ? '09:00' : '08:00'), addhol: () => askOne('Add a bank holiday', 'hol', '', 'date', 'Date', today()), delhol: e => saveSettings({ holidays: S.d.settings.holidays.filter(d => d !== e.dataset.v) }),
  acct: e => acctForm(e.dataset.id), delacct: e => busy(e, async () => { await api('accounts/' + e.dataset.id, 'DELETE'); closeSheet(); await load(); toast('Account deleted'); }), csv,
  signout: e => busy(e, async () => { if (S.sub) { await alertsOff(); store.set('cq_off', null); } await api('logout', 'POST', {}); G.wipe(); S.d = null; S.wait = undefined; brain = null; shop.forget(); pay.forget(); S.tab = 'home'; closeVoice(); start(); }),
  tellshop: e => tellSave({ shop: e.dataset.v }), tellpay: e => tellSave({ pay: e.getAttribute('aria-checked') !== 'true' }),
  sw: e => {
    buzz(6);
    const k = e.dataset.k, on = e.getAttribute('aria-checked') !== 'true';
    if (k === 'applock') return (async () => { try { if (on ? await lockOn() : await G.oldPin().then(async p => p && (await G.off(p), true))) { if (!on) await resave(); toast(on ? 'App lock is on' : 'App lock is off'); } } catch (x) { toast(x.message); } if (S.d) security(); })();
    if (k === 'bio') { e.setAttribute('aria-checked', on); return busy(null, async () => { try { await (on ? G.addBio() : G.noBio()); toast(on ? `${FACE[0].toUpperCase() + FACE.slice(1)} is on` : 'Only the PIN is used now'); } catch (x) { e.setAttribute('aria-checked', !on); throw x.status ? x : new Error('It was not turned on. Please try again.'); } }); }
    if (k === 'quiet') { store.set('cq_quiet', on ? null : 1); return render(); }
    if (k.startsWith('form:')) { S.form.acPayee = on; return e.setAttribute('aria-checked', on); }
    if (k.startsWith('mute:')) { const c = byId(k.slice(5)); e.setAttribute('aria-checked', on); return busy(null, async () => { try { await api('cheques/' + c.id, 'PUT', { ...c, muted: !on }); } catch (x) { e.setAttribute('aria-checked', !on); throw x; } await load(); toast(on ? 'Alerts on for this cheque' : 'Alerts off for this cheque'); }); }
    saveSettings({ [k]: k === 'style' ? (on ? 'summary' : 'each') : on });
  },
};
document.addEventListener('click', e => {
  const s = e.target.closest('[data-seg] button');
  if (s) {
    s.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === s));
    if (s.parentNode.dataset.seg === 'dir') { const f = sheet.querySelector('form'), v = { ...S.form.values, bank: f.bank?.value ?? S.form.values?.bank, branch: f.branch?.value ?? S.form.values?.branch }; S.form.dir = s.dataset.v; S.form.values = v; $('#side').innerHTML = sideFields(s.dataset.v, v, S.form.doubts); dueHint(); }
    return;
  }
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const a = b.dataset.a, on = S.tab, soft = b.closest('#page') && a !== 'tab' && a !== 'theme' && (b.closest('.scroll,.mstep,.mbars') || (b.closest('.seg') && b.role === 'tab')) && !b.classList.contains('on'), n = a === 'p_mon' ? +b.dataset.n : 0; A[a](b); if (soft && S.tab === on && !b.isConnected) softly(a, n);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { S.q = e.target.value; $('#res').innerHTML = results(); document.querySelectorAll('[data-a=view]').forEach(b => b.classList.toggle('on', !S.q && b.dataset.v === S.view)); }
  if (e.target.dataset.i) (inPay() ? pay : shop).input(e.target); if (e.target.name === 'due') dueHint();
  const f = e.target.closest('.f.doubt'); if (f) { f.classList.remove('doubt'); f.querySelector('em')?.remove(); }
});
document.addEventListener('change', e => {
  if (['snap', 'pickf', 'homef'].includes(e.target.id) && e.target.files[0]) { const f = e.target.files[0]; e.target.value = ''; readFile(f); }
  if (e.target.name === 'amount' || e.target.name === 'balance') { const c = L.parseMoney(e.target.value); if (c) e.target.value = money(c, false).slice(3); }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, k = f.dataset.f, btn = e.submitter || f.querySelector('.btn'), g = n => f.elements[n].value;
  if (k.startsWith('s_k')) return busy(btn, async () => { try { await book.F[k](f, btn.value); } catch (x) { if (x.status === 401) throw x; const el = f.querySelector('.err'); if (el) el.textContent = x.message; } });
  if (k.startsWith('s_')) return busy(btn, () => shop.submit(f)); if (k === 'setup' || k === 'login') return busy(btn, async () => {
    try {
      if (k === 'setup' && /^(.)\1+$|password|12345678|qwerty/i.test(g('pw'))) throw new Error('That password is too easy to guess. Choose another.'); if (k === 'setup') { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); await api('setup', 'POST', { code: g('code'), salt, key: await derive(g('pw'), salt) }); }
      else await api('login', 'POST', { key: await derive(g('pw'), S.hello.salt) });
      await ready();
    } catch (x) { const el = $('#err'); if (el) el.textContent = x.message; }
  });
  if (k === 'newpw') return busy(btn, async () => { try { const h = await api('hello'), salt = hex(crypto.getRandomValues(new Uint8Array(16))); if (/^(.)\1+$|password|12345678|qwerty/i.test(g('pw'))) throw new Error('That password is too easy to guess. Choose another.'); const r = await api('lock/password', 'POST', { old: await derive(g('old'), h.salt), salt, key: await derive(g('pw'), salt) }); closeSheet(); toast(`Password changed.${r.n ? ` ${r.n} other phone${r.n > 1 ? 's' : ''} signed out.` : ''}`); } catch (x) { if (x.status === 401 && /sign in/i.test(x.message)) throw x; $('#err').textContent = x.message; } });
  if (k === 'cheque') return busy(btn, () => saveCheque(f, btn.value));
  if (k === 'say') { const v = g('say').trim(); if (v) { Talk.unlock(); vt++; Talk.drop(); Talk.hush(); hands = false; f.elements.say.blur(); obey([v]); } return; }
  if (k === 'give') return busy(btn, () => setStatus(byId(f.dataset.id), 'given', { givenTo: g('givenTo').trim(), givenFor: f.querySelector('[data-seg] .on').dataset.v, on: g('on') }));
  if (k === 'todo') return busy(btn, async () => { try { await saveTodo({ id: f.dataset.id || undefined, text: g('text'), date: g('date'), time: g('time').slice(0, 5) }); } catch (x) { if (x.status === 401) throw x; $('#err').textContent = x.message; return; } closeSheet(); toast(S.sub || DEMO ? 'Reminder saved' : 'Saved. Turn on alerts so it can ring.'); });
  if (k === 'time') { const n = f.dataset.k; closeSheet(); return saveSettings({ [n]: [...S.d.settings[n], g('v').slice(0, 5)] }); }
  if (k === 'hol') { closeSheet(); return saveSettings({ holidays: [...S.d.settings.holidays, g('v')] }); }
  if (k === 'acct') return busy(btn, async () => {
    const t = g('balance').trim(), neg = t.startsWith('-'), z = /^0+(\.0+)?$/.test(t), p = z ? 0 : L.parseMoney(t.replace(/^-/, ''));
    if (t && p === null) { $('#err').textContent = 'Type the balance as a number, for example 250,000.'; return; }
    try { await api('accounts', 'POST', { id: f.dataset.id || undefined, name: g('name'), bank: g('bank'), last4: g('last4'), balance: t ? (neg ? -p : p) : null }); } catch (x) { if (x.status === 401) throw x; $('#err').textContent = x.message; return; }
    closeSheet(); await load(); toast('Account saved');
  });
});
// come back to the app: refresh, and follow a tapped alert
let seen = Date.now();
document.addEventListener('visibilitychange', () => { if (document.hidden && S.fresh && !S.form && !scanBox.open && !sheet.open && !$('#voice')) location.reload(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && $('#voice')) { vt++; hands = false; Talk.drop(); Talk.hush(); mood('idle'); } if (!document.hidden && S.d && !scanBox.open && !S.form && Date.now() - seen > 15000) { seen = Date.now(); load(); } });
if (!DEMO && 'serviceWorker' in navigator) {
  // a new version arrives by itself: at once when nothing has been touched yet, otherwise the next time the app is left
  const had = !!navigator.serviceWorker.controller, updated = () => {
    let last = 0; try { last = +sessionStorage.getItem('cq_new') || 0; } catch {}
    const calm = !S.touched && !S.form && !scanBox.open && !sheet.open && !$('#voice') && !G.typing && !(G.on && G.unlocked) && document.activeElement?.tagName !== 'INPUT';
    if (!calm || Date.now() - last < 60000) { S.fresh = true; return; } try { sessionStorage.setItem('cq_new', Date.now()); } catch {} location.reload();
  };
  addEventListener('pointerdown', () => (S.touched = true), { once: true, capture: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => had && updated());
  navigator.serviceWorker.register('/sw.js').then(reg => { let t = Date.now(); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - t > 1800000) { t = Date.now(); reg.update().catch(() => {}); } }); }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', async e => { if (!e.data?.open || !S.d) return; await load(); if (!S.d || S.form) return; endScan(); const p = new URL(e.data.open, location.href).searchParams; if (!p.get('c')) { closeSheet(); S.tab = 'home'; render(); } follow(p); });
}
// ---------- fingers: drag a sheet down, swipe a cheque, pull to refresh, swipe the month ----------
let T0 = null, swiped = 0, holdT; addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea')) e.preventDefault(); });
addEventListener('touchstart', e => {
  if (e.touches.length > 1) { T0 = null; return; }
  const t = e.touches[0], el = e.target; T0 = { x: t.clientX, y: t.clientY, at: e.timeStamp, dx: 0, dy: 0, kind: '' };
  if (el.closest('#voice')) { T0 = null; return; }
  if (el.closest('#sheet')) { T0.el = sheet; T0.can = !el.closest('input,select,textarea') && (sheet.scrollTop <= 0 || !!el.closest('.sh')) ? 'sheet' : ''; }
  else if (el.closest('dialog,#voice')) T0 = null;
  else if ($('#page')) { T0.row = el.closest('[data-swipe]'); if (T0.row) { const q = T0; clearTimeout(holdT); holdT = setTimeout(() => { if (T0 !== q || q.kind) return; T0 = null; swiped = Date.now() + 400; const c = byId(q.row.dataset.swipe); if (c && !sheet.open) { buzz(18); quick(c); } }, 480); } T0.cal = el.closest('.cal'); T0.top = scrollY <= 0; T0.tab = t.clientX > 26 && t.clientX < innerWidth - 26 && !el.closest('.scroll,.mbars,input,textarea,nav'); }
}, { passive: true });
addEventListener('touchmove', e => {
  if (!T0) return; const t = e.touches[0], q = T0; q.px = q.lx ?? q.x; q.py = q.ly ?? q.y; q.pt = q.lt ?? q.at; q.lx = t.clientX; q.ly = t.clientY; q.lt = e.timeStamp; q.dx = t.clientX - q.x; q.dy = t.clientY - q.y;
  if (!q.kind) {
    if (Math.hypot(q.dx, q.dy) < 8) return; clearTimeout(holdT); const side = Math.abs(q.dx) > Math.abs(q.dy) * 1.2;
    const near = d => { const a = navNow().map(n => n[0]).filter(k => k !== 'scan' && (k !== 'home' || navNow() === NAV)); return a[a.indexOf(S.tab) + d]; };
    q.kind = q.can === 'sheet' && !side && q.dy > 0 ? 'sheet' : q.row && side && q.dx < 0 ? 'row' : q.cal && side ? 'cal' : side && q.tab ? 'tab' : q.top && !side && q.dy > 0 && !q.el ? 'pull' : 'none'; if (q.kind === 'tab') q.near = near;
    if (q.kind === 'none') { T0 = null; return; } if (q.kind === 'row') { q.w = q.row.offsetWidth; q.it = q.row.querySelector('.it'); q.row.classList.add('sl'); }
  }
  if (e.cancelable) e.preventDefault();
  if (q.kind === 'sheet') sheet.style.transform = `translateY(${S.form ? Math.sqrt(q.dy) * 2 : Math.max(0, q.dy)}px)`;
  if (q.kind === 'row') { const x = Math.min(0, q.dx), go = -x > q.w * .38; q.it.style.transform = `translateX(${x}px)`; if (go !== !!q.go) { q.go = go; buzz(10); q.row.classList.toggle('go', go); } }
  if (q.kind === 'tab') { q.to = q.near(q.dx < 0 ? 1 : -1); $('#page').style.transform = `translateX(${q.to ? q.dx : q.dx * .22}px)`; }
  if (q.kind === 'pull') { q.p = Math.min(110, q.dy * .45); $('#page').style.transform = `translateY(${q.p}px)`; const r = $('#ptr'); r.style.opacity = Math.min(1, q.p / 60); r.firstChild.style.transform = `rotate(${q.p * 4}deg)`; if (q.p > 62 !== !!q.go) { q.go = q.p > 62; buzz(8); } }
}, { passive: false });
async function lift(e) {
  clearTimeout(holdT);
  const q = T0; T0 = null; if (!q || !q.kind) return; swiped = Date.now(); const stop = e.type === 'touchcancel', v = q.lt > q.pt ? (q.ly - q.py) / (q.lt - q.pt) : 0;
  if (q.kind === 'sheet') { const at = Math.max(0, q.dy); if (!stop && !S.form && (at > 130 || (v > .55 && at > 30))) { sheet.style.transform = `translateY(${at}px)`; return closeSheet(at); } const from = sheet.style.transform; sheet.style.transform = ''; move(sheet, [{ transform: from }, { transform: 'none' }], 380); }
  if (q.kind === 'row') {
    const from = q.it.style.transform, c = byId(q.row.dataset.swipe);
    if (!stop && q.go && c && L.isOpen(c) && !S.off) {
      await move(q.it, [{ transform: from }, { transform: 'translateX(-100%)' }], 180, { fill: 'forwards' }).finished; q.row.style.overflow = 'hidden'; await move(q.row, [{ height: q.row.offsetHeight + 'px' }, { height: 0 }], 200, { fill: 'forwards' }).finished; return busy(null, () => setStatus(c, 'cleared'));
    }
    q.it.style.transform = ''; await move(q.it, [{ transform: from }, { transform: 'none' }], 360).finished; q.row.classList.remove('sl', 'go');
  }
  if (q.kind === 'tab') {
    const p = $('#page'), vx = q.lt > q.pt ? (q.lx - q.px) / (q.lt - q.pt) : 0; if (!stop && q.to && (Math.abs(q.dx) > innerWidth * .3 || (Math.abs(q.dx) > 28 && vx * Math.sign(q.dx) > .35))) return goTab(q.to);
    const from = p.style.transform; p.style.transform = ''; move(p, [{ transform: from }, { transform: 'none' }], 340);
  }
  if (q.kind === 'cal' && !stop && Math.abs(q.dx) > 45) A.mon({ dataset: { n: q.dx < 0 ? 1 : -1 } });
  if (q.kind === 'pull') {
    const p = $('#page'), r = $('#ptr'), from = p.style.transform;
    if (q.go && !stop) { r.classList.add('spin'); p.style.transform = 'translateY(52px)'; move(p, [{ transform: from }, { transform: 'translateY(52px)' }], 220); await Promise.all([load(), inShop() && shop.open(true).catch(() => {}), inPay() && pay.open(true).catch(() => {}), new Promise(z => setTimeout(z, 500))]); }
    const p2 = $('#page'), now = p.style.transform; r.classList.remove('spin'); r.style.opacity = 0; if (p2) { p2.style.transform = ''; move(p2, [{ transform: now }, { transform: 'none' }], 320); }
  }
}
addEventListener('touchend', lift); addEventListener('touchcancel', lift);
addEventListener('click', e => { if (Date.now() - swiped < 350 && e.target.closest('#page,#sheet')) { e.stopPropagation(); e.preventDefault(); } }, true);
start();
