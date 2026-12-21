/* UUUMPIRE service worker: lets the game install to the home screen and open with no network.
   Registered by js/boot.js on the public page only (never on a dev server, never inside the iOS / Android app).

   - The page and version.json: network first, so a deploy shows up at once; the last good copy when offline.
   - Files asked for with ?v=<stamp> (scripts, styles, songs, trivia): cache first. A deploy changes the stamp, so
     it asks for new URLs; the copies of older stamps are dropped when a new version.json arrives.
   - Other files of this site (fonts, icons): the cached copy at once, refreshed in the background.
   Only GET requests to this origin are touched: the leaderboard API always goes straight to the network. */
'use strict';
const CACHE = 'uuumpire-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('uuumpire-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// drop the stamped files of every version but `v`
async function prune(v) {
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) {
    const old = new URL(req.url).searchParams.get('v');
    if (old !== null && old !== v) await cache.delete(req);
  }
}
// the page (whatever its query string: share links carry tracking tags) and version.json, by path alone
async function networkFirst(req, url) {
  const cache = await caches.open(CACHE), key = url.origin + url.pathname;
  try {
    const res = await fetch(req);
    if (res.ok) {
      await cache.put(key, res.clone());
      if (url.pathname.endsWith('/version.json')) res.clone().json().then((j) => j && j.v && prune(String(j.v))).catch(() => {});
    }
    return res;
  } catch (e) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw e;
  }
}
async function cacheFirst(req) {
  const cache = await caches.open(CACHE), hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) await cache.put(req, res.clone());
  return res;
}
async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE), hit = await cache.match(req);
  const fresh = fetch(req).then((res) => { if (res.status === 200) cache.put(req, res.clone()); return res; });
  if (!hit) return fresh;
  fresh.catch(() => {}); // offline: the cached copy stands
  return hit;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/version.json')) e.respondWith(networkFirst(req, url));
  else if (url.searchParams.has('v')) e.respondWith(cacheFirst(req));
  else e.respondWith(staleWhileRevalidate(req));
});
