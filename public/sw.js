'use strict';

// Service worker de la app instalada. Siempre va primero a la red (así cada deploy se ve enseguida)
// y usa lo guardado solo sin conexión, para que al menos abra la entrada. El juego en sí va por
// WebSocket y no pasa por acá.

const CACHE = 'truco-v1';
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // La página trae los JS y el CSS con ?v=<versión>: se guardan esos mismos para poder abrir sin red.
    const res = await fetch('/', { cache: 'no-store' });
    const html = await res.clone().text();
    const assets = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
    await cache.put('/', res);
    await cache.addAll([...new Set([...SHELL.slice(1), ...assets].map((u) => new URL(u, self.registration.scope).href))]);
  })().catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// Guarda la respuesta y borra las versiones viejas del mismo archivo (otro ?v=).
async function keep(req, res, key) {
  const cache = await caches.open(CACHE);
  const url = new URL(key || req.url);
  for (const old of await cache.keys()) {
    const o = new URL(old.url);
    if (o.pathname === url.pathname && o.search !== url.search) await cache.delete(old);
  }
  await cache.put(key || req, res);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname === '/ws' || url.pathname === '/health') return;
  // Las páginas se guardan sin la consulta: ?sala=XXXX no cambia el HTML.
  const key = req.mode === 'navigate' ? new URL(url.pathname === '/index.html' ? '/' : url.pathname, location.origin).href : null;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') e.waitUntil(keep(req, res.clone(), key));
      return res;
    } catch (err) {
      const hit = (await caches.match(key || req)) || (!key && (await caches.match(req, { ignoreSearch: true })));
      if (hit) return hit;
      throw err;
    }
  })());
});
