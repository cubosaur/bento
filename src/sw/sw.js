// The service worker: Bento opens without a connection. vite.config.ts fills in the names of the
// files of this build and writes this file as /sw.js.
//
//  - The page itself: from the server when it answers within a few seconds (also its sign-in), else
//    the one that was kept.
//  - The files of the page (/assets/): each build has names of its own, so a kept one is right.
//  - The pictures (/api/media/): never change under their address; the ones that were seen are kept.
//
// The data is not here: the page keeps its own copy (src/lib/store.ts), and what waits to be sent
// (src/lib/outbox.ts).
const FILES = __FILES__;
const APP = 'bento-app-__BUILD__';
const MEDIA = 'bento-media';
const WAIT_MS = 4000;
const MOST_PICTURES = 1000;

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(APP);
      const page = await fetch('/', { credentials: 'same-origin', cache: 'reload' });
      // (The sign-in ended: its page is not Bento. This is tried again at the next start.)
      if (!page.ok || page.redirected || !(page.headers.get('Content-Type') || '').startsWith('text/html')) throw new Error('the page could not be kept');
      await cache.put('/', page);
      await cache.addAll(FILES);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // The build before this one stays: a window that is still open asks for its files.
      const old = (await caches.keys()).filter((k) => k.startsWith('bento-app-') && k !== APP);
      await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function page(request) {
  const asked = fetch(request);
  const late = new Promise((r) => setTimeout(r, WAIT_MS, null));
  try {
    const res = await Promise.race([asked, late]);
    // (5xx: a server that is starting, or a tunnel with nothing behind it.)
    if (res && res.status < 500) return res;
  } catch {
    /* no connection */
  }
  return (await caches.match('/', { cacheName: APP })) ?? asked;
}

async function file(request) {
  return (await caches.match(request, { ignoreVary: true })) ?? fetch(request);
}

async function picture(request) {
  const cache = await caches.open(MEDIA);
  const kept = await cache.match(request, { ignoreVary: true });
  if (kept) return kept;
  const res = await fetch(request);
  if (res.ok && (res.headers.get('Content-Type') || '').startsWith('image/')) {
    const copy = res.clone();
    void cache.put(request, copy).then(async () => {
      const all = await cache.keys();
      if (all.length > MOST_PICTURES) await Promise.all(all.slice(0, all.length - MOST_PICTURES).map((k) => cache.delete(k)));
    }).catch(() => undefined);
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith('/api/media/')) e.respondWith(picture(request));
  else if (path.startsWith('/api/') || path.startsWith('/cdn-cgi/')) return;
  else if (request.mode === 'navigate') e.respondWith(page(request));
  else if (path.startsWith('/assets/') || FILES.includes(path)) e.respondWith(file(request));
});
