/**
 * SEREIN service worker.
 *
 * Rules, in order (first match wins):
 * 1. Non-GET or cross-origin requests pass straight through — never cached.
 * 2. /api/* is network-only. Private data never enters the cache.
 * 3. Private prefixes (/account, /admin, /staff, /login, /register, /cart,
 *    /checkout) are network-only and never stored — no cached HTML of a
 *    signed-in page, ever.
 * 4. Navigations are network-first: fresh HTML when online, a previously
 *    cached copy when the network fails, and /offline.html as the last
 *    resort.
 * 5. /_nuxt/* is cache-first — those filenames are content-hashed, so a
 *    cached copy is always the right one.
 * 6. Any other same-origin GET (images, fonts, the manifest) uses
 *    stale-while-revalidate: answer from cache immediately, refresh the
 *    entry in the background.
 *
 * Old caches are deleted on activate; the new worker calls skipWaiting() on
 * install and clients.claim() on activate.
 */
const CACHE = 'serein-v1';
const OFFLINE = '/offline.html';
const PRIVATE_PREFIXES = ['/account', '/admin', '/staff', '/login', '/register', '/cart', '/checkout'];

const isPrivate = (pathname) =>
  PRIVATE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([OFFLINE]))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      return await fetch(OFFLINE);
    } catch {
      return new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) {
    event.waitUntil(
      fetch(request)
        .then((response) => {
          if (response && response.ok) return cache.put(request, response.clone());
          return undefined;
        })
        .catch(() => undefined),
    );
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (isPrivate(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (url.pathname.startsWith('/_nuxt/')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(event, request));
});
