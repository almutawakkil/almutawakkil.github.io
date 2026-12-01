/* Al-Mutawakkil: offline access for adhkar only. */
const CACHE = 'almutawakkil-adhkar-v1';
const PAGES = [
  'adhkar.html', 'afterprayer.html', 'morning.html', 'evening.html',
  'sleep.html', 'quranicduas.html', 'propheticduas.html',
  'scholarlyduas.html', 'ruqyah.html'
].map(path => new URL(path, self.registration.scope).href);
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&display=swap';
let refreshing;

async function refreshCollection() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(PAGES.map(async url => {
      const response = await fetch(url, {cache: 'no-cache'});
      if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
        await cache.put(url, response);
      }
    }));
    try {
      const css = await fetch(FONT_CSS, {mode: 'cors', cache: 'no-cache'});
      if (!css.ok) return;
      const text = await css.clone().text();
      const urls = [...new Set([...text.matchAll(/url\((['"]?)(https:\/\/fonts\.gstatic\.com\/[^)'"\s]+)\1\)/g)].map(m => m[2]))];
      if (!urls.length) return;
      await Promise.all(urls.map(async url => {
        if (await cache.match(url, {ignoreVary: true})) return;
        const font = await fetch(url, {mode: 'cors'});
        if (!font.ok) throw new Error('Font unavailable');
        await cache.put(url, font);
      }));
      await cache.put(FONT_CSS, css);
    } catch (error) {
      // Keep existing cached fonts; the reader also has a serif fallback.
    }
  })().finally(() => { refreshing = undefined; });
  return refreshing;
}

self.addEventListener('install', event => {
  event.waitUntil(refreshCollection().then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('message', event => {
  if (event.data === 'REFRESH_ADHKAR') event.waitUntil(refreshCollection());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const canonical = new URL(url.pathname, url.origin).href;
  if (request.mode === 'navigate' && PAGES.includes(canonical)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, {cache: 'no-cache'});
        if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
          await cache.put(canonical, response.clone());
        }
        return response;
      } catch (error) {
        return (await cache.match(canonical)) || Response.error();
      }
    })());
    return;
  }
  // Only serve font resources to an adhkar reader, not unrelated site pages.
  if (url.href !== FONT_CSS && url.origin !== 'https://fonts.gstatic.com') return;
  event.respondWith((async () => {
    const client = event.clientId && await self.clients.get(event.clientId);
    if (!client || !PAGES.includes(new URL(new URL(client.url).pathname, new URL(client.url).origin).href)) return fetch(request);
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request.url, {ignoreVary: true});
    if (cached) return cached;
    return fetch(request);
  })());
});
