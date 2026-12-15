// Keeps the website working offline. Pages come from the network first; unchanged files come from this device.
const CACHE = 'creative-director-' + '__VERSION__', FILES = [/* FILES */];
// Visitors get the main app. The larger maths and 3D engines are kept after their first use, or all at once when someone installs the app.
const EXTRA = /^\.\/(mathjax|cad|seg)\//;
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.filter((f) => !EXTRA.test(f)))).then(() => self.skipWaiting())));
self.addEventListener('message', (e) => { if (e.data === 'keep-everything') e.waitUntil(caches.open(CACHE).then(async (c) => { for (const f of FILES) if (!(await c.match(f))) await c.add(f).catch(() => {}); })); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('creative-director-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(new URL('./', location).pathname)) return;
  const keep = (r) => { if (r.ok && r.status === 200) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; };
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request).then((r) => r || caches.match('./'))));
  else e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then(keep)));
});
