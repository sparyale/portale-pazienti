// Service worker: tiene in cache solo i file dell'app (non i dati dei pazienti, che arrivano da Firebase)
const CACHE = 'portale-v202611281913';
const FILES = ['./', 'index.html', 'portale.css', 'portale.js', 'config.js', 'figura.js', 'esercizi.js', 'manifest.webmanifest', 'icons/icon-192.png', 'fonts/montserrat-normal-latin.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// rete prima (così gli aggiornamenti arrivano subito), cache se offline; le chiamate a Google non passano di qui
// cache: 'no-cache' = chiede sempre al server se il file è cambiato (iPhone altrimenti tiene la copia vecchia)
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
