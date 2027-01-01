// Keeps the app opening when the connection drops. Always asks the network first,
// so a new version shows up at once; the saved copy is only used offline.
// Recipes themselves come from Supabase (another site) and are never cached here.
const CACHE = 'recipe-book-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req.mode === 'navigate' ? './' : req, res.clone());
      return res;
    } catch {
      return (await cache.match(req.mode === 'navigate' ? './' : req)) ?? Response.error();
    }
  })());
});
