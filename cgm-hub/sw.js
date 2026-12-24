/* Glyco Quest offline cache.
 * Keeps a copy of the app's own files (this site only) so it opens with no internet.
 * Online it always asks the network first, so updates show up straight away; the copy is only used
 * when the network fails or takes longer than a few seconds.
 * Never touches Nightscout, food search, Claude or any other site: those requests pass straight through,
 * and no keys or readings are stored here (they stay in the app's own phone storage). */
'use strict';
const CACHE = 'gq-app-v1';
const SCOPE = self.registration.scope; // e.g. https://hdixon67.github.io/glyco-quest/
const PAGE = SCOPE + 'index.html';
const WAIT_MS = 4000;

// Ask for the page as a page (Accept: text/html) so the Android app adds its native bridge to it.
const pageRequest = () => new Request(PAGE, { headers: { Accept: 'text/html' }, cache: 'no-store' });

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(pageRequest());
      if (!res.ok) return;
      const html = await res.clone().text();
      await cache.put(PAGE, res);
      // everything the page loads from this site: scripts, styles, pictures
      const files = new Set(['manifest.webmanifest', 'icon.svg']);
      for (const m of html.matchAll(/\b(?:src|href)="([^"#?]+)"/g)) {
        const f = m[1];
        if (!/^(?:[a-z]+:|\/\/|\/)/i.test(f)) files.add(f);
      }
      await Promise.all([...files].map((f) => cache.add(SCOPE + f).catch(() => { /* missing file: skip */ })));
    } catch (e) { /* offline during install: the page caches itself on the next visit */ }
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('gq-app-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// network first; the saved copy if the network fails or is slow (and keep the copy up to date)
async function networkFirst (request, key) {
  const cache = await caches.open(CACHE);
  const net = fetch(request).then((res) => {
    if (res && res.ok && res.type === 'basic') cache.put(key, res.clone()).catch(() => {});
    return res;
  });
  const slow = new Promise((resolve) => setTimeout(resolve, WAIT_MS, 'slow'));
  try {
    const first = await Promise.race([net, slow]);
    if (first !== 'slow') return first;
    const saved = await cache.match(key);
    return saved || await net;
  } catch (e) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !req.url.startsWith(SCOPE)) return; // other sites: hands off
  if (url.pathname.endsWith('/sw.js')) return;
  if (req.mode === 'navigate') {
    // every page of the app is the same index.html
    event.respondWith(networkFirst(req, PAGE));
    return;
  }
  event.respondWith(networkFirst(req, url.origin + url.pathname));
});
