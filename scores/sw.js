const VERSION = 'the-score-v31';
const SHELL = ['./', './index.html', './nfl-week.html', './nba-day.html', './shared.js', './scores.js', './dashboard.js', './league.js',
  './dashboard.css', './manifest.json', './icon.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  // 'reload' skips the browser's own cache, so an update can't mix old files with new.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page asks for the running version to display in its footer. Answering from
// the constant here means the readout is whatever code is actually serving the
// page, with no second copy to keep in sync.
self.addEventListener('message', e => {
  if (e.data !== 'version') return;
  const msg = { version: VERSION };
  // Reply down the transferred port when the page opened one; fall back to
  // messaging the client directly for any caller that didn't.
  if (e.ports && e.ports[0]) e.ports[0].postMessage(msg);
  else e.source?.postMessage(msg);
});

// App shell: cache-first, refreshed in the background. Everything else
// (ESPN, RSS, fonts) goes straight to the network — stale scores are worse
// than no scores.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.match(req).then(hit => {
      const live = fetch(req).then(res => {
        // Clone before returning: by the time the cache opens, the page has
        // already consumed the body and cloning would throw.
        if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || live;
    })
  );
});
