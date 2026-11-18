// Service worker of the re:Invent session guide. Hand-written: no build step, no dependencies.
// It keeps the pages a visitor opened, the app's own script and style files, and the data files and
// images those pages read, so the session list, the agenda and every session opened before work offline.
// Change VERSION when the caching rules change: old caches are dropped on activation.
const VERSION = "v1";
const PAGES = `ri-pages-${VERSION}`;
const ASSETS = `ri-assets-${VERSION}`;
const DATA = `ri-data-${VERSION}`;
const IMAGES = `ri-img-${VERSION}`;
const KEEP = [PAGES, ASSETS, DATA, IMAGES];
const OFFLINE = "/offline.html";
const MAX_IMAGES = 200;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGES).then((cache) => cache.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("ri-") && !KEEP.includes(name)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// Only complete same-origin answers are stored: no errors, no redirects, no opaque responses.
function storable(response) {
  return Boolean(response) && response.ok && response.type === "basic" && !response.redirected;
}

// Pages: the network first, so a deploy shows at once; the stored copy when the network fails.
async function page(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (storable(response)) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    // Every screen is one static shell per path; the query string is read in the browser.
    const stored = (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }));
    if (stored) return stored;
    if (request.mode === "navigate") {
      const offline = await cache.match(OFFLINE);
      if (offline) return offline;
    }
    throw error;
  }
}

// Build files and images never change under the same address.
async function stored(request, name, limit) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (storable(response)) {
    await cache.put(request, response.clone());
    if (limit) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((key) => cache.delete(key)));
    }
  }
  return response;
}

// Data: answer from the stored copy at once and refresh it behind the scenes.
function data(event) {
  return caches.open(DATA).then(async (cache) => {
    const hit = await cache.match(event.request);
    const update = fetch(event.request).then(async (response) => {
      if (storable(response)) await cache.put(event.request, response.clone());
      return response;
    });
    if (!hit) return update;
    event.waitUntil(update.catch(() => undefined));
    return hit;
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/") || path === "/healthz" || path === "/sw.js") return;
  if (request.mode === "navigate" || request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) {
    event.respondWith(page(request));
  } else if (path.startsWith("/_next/static/") || path.startsWith("/icons/")) {
    event.respondWith(stored(request, ASSETS));
  } else if (path.startsWith("/data/")) {
    event.respondWith(data(event));
  } else if (path.startsWith("/img/")) {
    event.respondWith(stored(request, IMAGES, MAX_IMAGES));
  }
});

// After the first visit the page asks for the main screens and the list data to be stored ahead of time.
async function warm(paths) {
  const pages = await caches.open(PAGES);
  const assets = await caches.open(ASSETS);
  const dataCache = await caches.open(DATA);
  for (const path of paths) {
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) continue;
    try {
      const response = await fetch(path, { credentials: "same-origin" });
      if (!storable(response)) continue;
      if (path.startsWith("/data/")) {
        await dataCache.put(path, response);
        continue;
      }
      const html = await response.clone().text();
      await pages.put(path, response);
      const files = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || [])];
      await Promise.all(files.map(async (file) => {
        if (await assets.match(file)) return;
        const got = await fetch(file);
        if (storable(got)) await assets.put(file, got);
      }));
    } catch {
      // Offline or blocked: the next visit tries again.
    }
  }
}

self.addEventListener("message", (event) => {
  const message = event.data;
  if (message && message.type === "warm" && Array.isArray(message.urls)) event.waitUntil(warm(message.urls.slice(0, 40)));
});
