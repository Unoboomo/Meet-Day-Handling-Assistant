// Offline support for Meet Day Handler.
// Strategy: network first, so updates you push to GitHub show up whenever there's signal.
// If the network hasn't answered within 3 s (venue Wi-Fi that's "connected" but dead),
// serve the cached copy instead. Your plan itself lives in the browser's storage, not here.
// You never need to change VERSION for normal updates; bump it only to wipe old caches.
const VERSION = 'mdh-v3';
// Every file the app needs. If you add a new .js/.css file, add it here too.
const CORE = [
  './', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png',
  './css/styles.css',
  './js/util.js', './js/units.js', './js/storage.js', './js/schedule.js', './js/results.js',
  './js/qualifying.js', './js/csv.js', './js/events.js', './js/morph.js', './js/ui.js',
  './js/view-lifters.js', './js/view-meet.js', './js/view-timeline.js', './js/view-now.js', './js/view-data.js', './js/view-guide.js', './js/device-store.js', './js/view-rulebook.js', './js/view-shots.js',
  './js/report.js', './js/actions.js', './js/main.js',
];

self.addEventListener('install', e => {
  // Cache each file on its own, so one missing icon can't break offline mode.
  e.waitUntil(
    caches.open(VERSION)
      .then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  // Only this site's own files. (The USAPL sheet is fetched and cached by the app itself.)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate';

  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // A fresh Request built from the URL: re-using a navigation request with options throws.
    const net = fetch(new Request(req.url, { cache: 'no-store', credentials: 'same-origin' }))
      .then(res => {
        if (res.ok) cache.put(isPage ? './index.html' : req.url, res.clone()).catch(() => {});
        return res;
      });
    net.catch(() => {}); // avoid "unhandled rejection" noise if we already answered from cache
    const cached = () => cache.match(isPage ? './index.html' : req.url, { ignoreSearch: true })
      .then(r => r || (isPage ? cache.match('./') : null));

    const timedOut = new Promise(resolve => setTimeout(() => resolve('timeout'), 3000));
    try {
      const first = await Promise.race([net, timedOut]);
      if (first !== 'timeout') {
        if (first.ok || first.status === 404) return first;   // 404: e.g. no data.json, let the app see it
        const c = await cached(); return c || first;
      }
      // Slow network: use the cache if we have it, otherwise keep waiting for the network.
      const c = await cached();
      return c || await net;
    } catch (err) {
      const c = await cached();
      return c || new Response('You are offline and this page has not been saved on this device yet.',
        { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
  })());
});
