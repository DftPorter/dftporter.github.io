// halfway: offline shell. Only touches this site's own files; map tiles,
// addresses, places and routes always go straight to the network.
// Bump the version when a font, icon or vendor file changes.
const SHELL = "halfway-shell-v3";
const CODE = ["./", "./index.html", "./styles.css", "./core.js", "./app.js", "./manifest.webmanifest"];
const ASSETS = ["./vendor/leaflet.js", "./vendor/leaflet.css", "./fonts/bricolage-latin.woff2", "./fonts/dmsans-latin.woff2",
  "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png"]
  .concat(["eat", "coffee", "drinks", "shop", "relax", "culture", "outdoors", "play"].map(n => "./icons/" + n + ".webp"));

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(CODE.concat(ASSETS).map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("halfway-") && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const keep = (req, res) => {
  if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
  return res;
};
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const asset = /\/(vendor|fonts|icons)\//.test(url.pathname);
  // Code is network-first, so a deploy lands on the next visit and the page and
  // its scripts never come from different versions.
  e.respondWith(asset
    ? caches.match(req).then(hit => hit || fetch(req).then(res => keep(req, res)))
    : fetch(req).then(res => keep(req, res)).catch(() => caches.match(req, { ignoreSearch: true })
      .then(hit => hit || (req.mode === "navigate" ? caches.match("./index.html") : Response.error()))));
});
