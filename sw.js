// Works offline after the first visit. App files come from the network first, so an update shows
// on the next open; the large models and fonts never change and come from the cache.
const CACHE = 'net-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => n.startsWith('net-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
const keep = async (request, response) => { if (response.ok) await (await caches.open(CACHE)).put(request, response.clone()); return response; };
self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET' || !url.protocol.startsWith('http')) return;
  const fixed = url.pathname.includes('/vendor/') || url.hostname.startsWith('fonts.');
  e.respondWith(fixed
    ? caches.match(request).then(hit => hit ?? fetch(request).then(r => keep(request, r)))
    : fetch(request, { cache: 'no-cache' }).then(r => keep(request, r)).catch(async () => await caches.match(request, { ignoreSearch: true }) ?? Response.error()));
});
