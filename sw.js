/**
 * JehovahsaysNetworth Unified Offline v1.7.0 — Service Worker (sw.js)
 * Precaches core wiki, icons, and primary game/survival HTML & JS assets.
 * Heavy optional Three.js WASM decoders under examples/jsm/libs/ load and cache on demand.
 */
const CACHE_NAME = 'jsn-unified-offline-v1.7.0';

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
  './apple-touch-icon.webp',
  './play.html',
  './missions.html',
  './missions.js',
  './play_weather_survival_patch.js',
  './map.html',
  './cars.html',
  './eggs.html',
  './police.html',
  './streets.html',
  './suspect.html',
  './zombies.html',
  './zoom.html',
  './survival_pack/index.html',
  './survival_pack/offline_comms.html',
  './survival_pack/offline_map.html',
  './survival_pack/survival_wiki.html'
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
