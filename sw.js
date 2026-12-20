// Guarda o app no celular para abrir sem internet (versão 6d9faf774e)
const CACHE = 'porquinho-6d9faf774e';
const ARQS = ['./', 'index.html', 'leitor.js', 'celular.js', 'manifest.webmanifest', 'icone.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;  // Pluggy e afins: direto pela rede
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request.mode === 'navigate' ? 'index.html' : e.request, c)); return r; })
    .catch(() => caches.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true })));
});
