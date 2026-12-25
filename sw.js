const CACHE_PREFIX = 'netlogo-browser-lab-';
const CACHE_NAME = `${CACHE_PREFIX}v0.1.0-2`;
const BASE = '/netlogo-browser-lab/';
const ASSETS = [BASE, `${BASE}data/v1/models.json`, `${BASE}data/v1/models.meta.json`];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
  );
  self.skipWaiting();
});

// Other apps of the same address keep their caches here too: remove only our own old ones.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      ),
  );
  self.clients.claim();
});

async function fromNetwork(request, options) {
  const response = await fetch(request, options);
  if (response.ok || response.type === 'opaque') {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  // The page and its data come from the network first, so that a new version is seen at once.
  // Without a network, and for the other files, the cache answers.
  const { origin, pathname } = new URL(request.url);
  const changes =
    request.mode === 'navigate' ||
    (origin === self.location.origin && pathname.startsWith(`${BASE}data/`));
  event.respondWith(
    changes
      ? fromNetwork(request, { cache: 'no-cache' }).catch(
          async () => (await caches.match(request)) ?? caches.match(BASE),
        )
      : caches.match(request).then((cached) => cached ?? fromNetwork(request)),
  );
});
