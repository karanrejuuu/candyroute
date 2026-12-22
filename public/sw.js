// Keeps the last copy of each page you opened, so the round still opens with no signal.
// Network first: a saved copy is only used when the network fails. Changes (POST) are never cached.
const PAGES = "pages-v1";
const FILES = "files-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(fileFirst(e.request));
  if (e.request.mode === "navigate") return e.respondWith(networkFirst(e.request));
});

async function fileFirst(request) {
  const cache = await caches.open(FILES);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(request);
    // A redirect means signed out. Never store that, or the sign-in page, as a page's content.
    if (res.ok && res.type === "basic" && !new URL(request.url).pathname.startsWith("/login")) await cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request)) ??
      new Response('<!doctype html><meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:32px"><h1>No signal</h1><p>This page was not opened before, so it is not saved on this phone.</p><p><a href="/round">Open today\'s round</a></p>', { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
