/**
 * JehovahsaysNetworth Local Wiki v1.6.7 — Offline Service Worker (sw.js)
 * Precaches only assets present in this standalone localStorage wiki build.
 */
const CACHE_NAME = 'jsn-local-wiki-v1.6.7';

const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './css.html',
  './less.html',
  './styles.min.css',
  './manifest.json',
  './dompurify.js',
  './js/legacy_check.js',
  './js/config_vars.min.js',
  './js/storage_core.min.js',
  './js/core_functions.min.js',
  './js/event_listeners.min.js',
  './favicon.ico',
  './icon-152.webp',
  './icon-192.webp',
  './apple-touch-icon-180x180.webp',
  './apple-touch-icon.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(ASSETS_TO_CACHE.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key.startsWith('jsn-'))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let reqUrl;
  try {
    reqUrl = new URL(request.url);
  } catch (_) {
    return;
  }
  if (reqUrl.protocol !== 'http:' && reqUrl.protocol !== 'https:') return;
  if (reqUrl.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() =>
            cache.match(request, { ignoreSearch: true })
              .then((cached) => cached || cache.match('./index.html'))
          )
      )
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => Response.error());
      })
    )
  );
});
