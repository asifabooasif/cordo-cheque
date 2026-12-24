// CORDO Cheque :: sw.js  Opens the app instantly from the phone, updates it quietly, and shows the alerts.
const V = 'cq-17', FILES = ['/', '/app.css', '/theme.js', '/guard.js', '/app.js', '/api.js', '/logic.js', '/voice.js', '/assistant.js', '/talk.js', '/shop.js', '/shopui.js', '/reader.js', '/scan-worker.js', '/models.js', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'];
const get = () => Promise.all(FILES.map(async f => { const r = await fetch(new Request(f, { cache: 'no-cache' })); if (!r.ok) throw new Error(f); return [f, r]; }));
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(async c => { for (const [f, r] of await get()) await c.put(f, r); }).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'cq-share').map(x => caches.delete(x)))).then(() => self.clients.claim())));
async function refresh() { // all files change together, so an old screen never runs with new rules
  const c = await caches.open(V), list = await get(); let changed = false;
  for (const [f, r] of list) { const old = await c.match(f); if (!old || (await old.text()) !== (await r.clone().text())) changed = true; }
  if (!changed) return; for (const [f, r] of list) await c.put(f, r);
  for (const w of await self.clients.matchAll({ type: 'window' })) w.postMessage({ fresh: true });
}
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
  if (page) e.waitUntil(new Promise(r => setTimeout(r, 1500)).then(refresh).catch(() => {}));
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
