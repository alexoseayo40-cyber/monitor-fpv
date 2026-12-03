// Offline support.
// - Hashed build files (/assets/...) never change: cache first.
// - Everything else (page, manifest, icon): network first, cache as fallback.
// - A fresh page load drops cached assets so old builds don't pile up; the page re-caches what it uses.
const CACHE = 'monitor-fpv';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const isAsset = (url) => url.pathname.includes('/assets/');

async function networkFirst(req, onFresh) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) {
      if (onFresh) await onFresh(cache);
      await cache.put(req, res.clone());
    }
    return res;
  } catch {
    return (await cache.match(req)) || (req.mode === 'navigate' && (await cache.match('./'))) || Response.error();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

async function dropAssets(cache) {
  const keys = await cache.keys();
  await Promise.all(keys.filter((k) => isAsset(new URL(k.url))).map((k) => cache.delete(k)));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (isAsset(url)) e.respondWith(cacheFirst(req));
  else e.respondWith(networkFirst(req, req.mode === 'navigate' ? dropAssets : null));
});
