/* DARTSMIND-Pro – offline nutzbar. Programmteile: erst Netz (damit Updates sofort da sind), sonst Speicher. Stimmen, Schriften, Symbole: erst Speicher. */
const C = 'oche-2', SHELL = ['./', 'style.css', 'vision.js', 'games.js', 'camera.js', 'voice.js', 'app.js', 'manifest.webmanifest', 'icons/192.png', ...['400', '500', '600', 'c500', 'c600', 'c700'].map(f => `fonts/${f}.woff2`)];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('oche-') && x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url); if (q.method !== 'GET' || u.origin !== location.origin || q.headers.has('range')) return;
  const put = r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(q, k)); } return r; }, old = x => caches.match(q, { ignoreSearch: !x });
  if (/\/(voice|fonts|icons)\//.test(u.pathname)) { e.respondWith(old(true).then(r => r || fetch(q).then(put))); return; }
  const net = fetch(new Request(q.url, { cache: 'no-cache' })).then(put), late = new Promise(r => setTimeout(r, 3000)).then(() => old()).then(r => r || net);
  e.respondWith(Promise.race([net, late]).catch(() => old().then(r => r || Response.error())));
});
