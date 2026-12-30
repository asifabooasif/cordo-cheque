// CORDO Cheque :: sw.js  Opens the app instantly from the phone, updates it quietly, and shows the alerts.
const V = 'cq-8e3047eb40', FILES = ['/', '/app.css', '/theme.js', '/guard.js', '/app.js', '/api.js', '/logic.js', '/voice.js', '/assistant.js', '/talk.js', '/shop.js', '/shopui.js', '/book.js', '/bookui.js', '/planner.js', '/pay.js', '/payui.js', '/reader.js', '/scan-worker.js', '/models.js', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'];
const H = {"/":"bb93702686701e19","/app.css":"51c4c9a2b7dd3b55","/theme.js":"477d71a528de2438","/guard.js":"7670180121328833","/app.js":"7dc20613f9b03c44","/api.js":"6fec921aa8e31cbd","/logic.js":"8d2417e19c68cff7","/voice.js":"d5e817670c93368e","/assistant.js":"4fa768d836b56983","/talk.js":"f55ceb5952206551","/shop.js":"f2c83bc0c6357cd2","/shopui.js":"d56c0ea89d91469f","/book.js":"9c88a21c73c5f796","/bookui.js":"ec1712db13262867","/planner.js":"34a0bedcf776d3ab","/pay.js":"76ea34a0b9a973b0","/payui.js":"55def85cc8dd7790","/reader.js":"d4cae2c2b7607b51","/scan-worker.js":"af7e51ba955c67bc","/models.js":"9748b3d1e7512127","/manifest.webmanifest":"734b64a792a5f249","/icons/icon.svg":"0bd277a1e9204a82","/icons/icon-192.png":"b85cc8aaf0772456"}; // the fingerprint of each file, written before publishing: a file the phone already has is not downloaded again
const print = async r => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
const have = async f => { for (const k of await caches.keys()) if (/^cq-[0-9a-f]{10}$/.test(k) && k !== V) { const r = await (await caches.open(k)).match(f); if (r && await print(r.clone()) === H[f]) return r; } return null; };
const get = () => Promise.all(FILES.map(async f => { const o = await have(f).catch(() => null); if (o) return [f, o]; const r = await fetch(new Request(f, { cache: 'no-cache' })); if (!r.ok) throw new Error(f); return [f, r]; }));
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(async c => { for (const [f, r] of await get()) await c.put(f, r); }).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'cq-share').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname === '/share') return e.respondWith((async () => { // a cheque photo shared from another app: held only until it is read
    try { const f = (await e.request.formData()).get('photo'); if (f?.size) await (await caches.open('cq-share')).put('/shared', new Response(f, { headers: { 'Content-Type': f.type || 'image/jpeg' } })); } catch {} return Response.redirect('/?go=shared', 303);
  })());
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const page = e.request.mode === 'navigate';
  if (page && u.pathname !== '/') return;
  const key = page ? '/' : u.pathname; if (!FILES.includes(key)) return;
  e.respondWith(caches.open(V).then(c => c.match(key)).then(r => r || fetch(e.request)));
});
self.addEventListener('push', e => {
  let n = {}; try { n = e.data.json().notification || {}; } catch {}
  const badge = parseInt(n.app_badge, 10);
  e.waitUntil(Promise.all([
    self.registration.showNotification(n.title || 'Cheque reminder', { body: n.body || 'Open the app to see it.', icon: '/icons/icon-192.png', badge: '/icons/badge.png', tag: n.navigate + '|' + n.title, renotify: true, vibrate: [90, 60, 90], data: { url: n.navigate || '/' } }),
    'setAppBadge' in navigator && badge >= 0 ? navigator.setAppBadge(badge).catch(() => {}) : null ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async l => {
    if (l.length) { l[0].postMessage({ open: url }); return l[0].focus(); }
    return self.clients.openWindow(url);
  }));
});
