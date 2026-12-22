/**
 * JehovahsaysNetworth v1.6.6 — Unified Offline Service Worker (sw.js)
 * Single root-scope worker covering main wiki, Three.js scenes, and survival_pack/.
 * Uses Promise.allSettled so one missing optional file never breaks offline install.
 */
const CACHE_NAME = 'jsn-unified-offline-v1.6.6';

const ASSETS_TO_CACHE = [
  // Root App & Core Pages
  './',
  './index.html',
  './search.html',
  './map.html',
  './streets.html',
  './play.html',
  './gource.html',
  './zoom.html',
  './css.html',
  './less.html',
  './styles.css',
  './styles.min.css',
  './manifest.json',
  './dompurify.js',

  // Modular Core JS
  './js/config_vars.js',
  './js/config_vars.min.js',
  './js/storage_core.js',
  './js/storage_core.min.js',
  './js/core_functions.js',
  './js/core_functions.min.js',
  './js/event_listeners.js',
  './js/event_listeners.min.js',

  // Icons
  './icon-152.webp',
  './icon-192.webp',
  './apple-touch-icon.webp',
  './apple-touch-icon-180x180.webp',

  // Standalone Games & Pages
  './cars.html',
  './eggs.html',
  './police.html',
  './suspect.html',
  './zombies.html',
  './favicon.ico',

  // Three.js Runtime & Imported Addons
  './examples/build/three.core.js',
  './examples/build/three.module.js',
  './examples/build/three.tsl.js',
  './examples/build/three.webgpu.js',
  './examples/jsm/controls/OrbitControls.js',
  './examples/jsm/loaders/GLTFLoader.js',
  './examples/jsm/libs/lil-gui.module.min.js',
  './examples/jsm/libs/stats.module.js',
  './examples/models/gltf/RobotExpressive/RobotExpressive.glb',

  // Offline Survival Suite (survival_pack/)
  './survival_pack/index.html',
  './survival_pack/survival_wiki.html',
  './survival_pack/offline_comms.html',
  './survival_pack/offline_map.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // Prevents a single missing optional asset from aborting the entire install
      Promise.allSettled(ASSETS_TO_CACHE.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key.startsWith('jsn-'))
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        if (cached) return cached;

        return fetch(event.request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(event.request, response.clone());
            }
            return response;
          })
          .catch(() => {
            // Safe offline fallback depending on where the visitor navigated
            if (event.request.url.includes('/survival_pack/')) {
              return cache.match('./survival_pack/index.html');
            }
            return cache.match('./index.html');
          });
      })
    )
  );
});