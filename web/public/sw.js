// Service worker of the re:Invent session guide. Hand-written: no build step, no dependencies.
// It keeps the pages a visitor opened, the app's own script and style files, and the data files and
// images those pages read, so the session list, the agenda, What's New and the sessions opened lately
// work offline.
// Change VERSION when the caching rules change: old caches are dropped on activation.
const VERSION = "v2";
const PAGES = `ri-pages-${VERSION}`;
const ASSETS = `ri-assets-${VERSION}`;
const DATA = `ri-data-${VERSION}`;
const IMAGES = `ri-img-${VERSION}`;
const SHELL = `ri-shell-${VERSION}`; // the offline notice and the list of warmed addresses; never trimmed
const KEEP = [SHELL, PAGES, ASSETS, DATA, IMAGES];
const OFFLINE = "/offline.html";
const LIMITS = { [PAGES]: 300, [ASSETS]: 600, [DATA]: 400, [IMAGES]: 200 };
// The addresses the warm messages named, newest last, kept in SHELL under this key so that they survive a
// restart of the worker. WARMED_MAX stays below the limit of DATA, so trimming can always reach that limit.
const WARMED_KEY = "/sw-warmed.json";
const WARMED_MAX = 200;
const PAGE_WAIT_MS = 4000; // on a stalled connection a stored page is shown after this long

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.add(OFFLINE)).catch(() => undefined).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("ri-") && !KEEP.includes(name)).map((name) => caches.delete(name))))
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  );
});

// Only complete same-origin answers are stored: no errors, no redirects, no opaque responses.
function storable(response) {
  return Boolean(response) && response.ok && response.type === "basic" && !response.redirected;
}

// Storing never decides what the visitor gets: a full or blocked cache must not break a good answer.
// Resolves to whether the answer was stored.
async function keep(name, key, response) {
  let kept = false;
  try {
    const cache = await caches.open(name);
    await cache.put(key, response);
    kept = true;
    const keys = await cache.keys();
    const extra = keys.length - LIMITS[name];
    if (extra > 0) {
      // Oldest first, but never what offline use depends on: the main screens, and of the data files the
      // ones the warm messages named. Every other data file (a session or an announcement opened once) goes.
      const warmed = name === DATA ? new Set(await warmedList()) : null;
      const loose = keys.filter((request) => (warmed ? !warmed.has(pathOf(request.url)) : warmable(request.url) === null));
      await Promise.all(loose.slice(0, extra).map((old) => cache.delete(old)));
    }
  } catch {
    // No room or no access: the answer was still delivered.
  }
  return kept;
}

// The path and query of a stored address; a warmed address never has a query.
function pathOf(url) {
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
}

let warmedRead = null; // the list of warmed addresses, read from SHELL once per start of the worker
let warmedSteps = Promise.resolve(); // changes to that list, one after the other

function warmedList() {
  if (!warmedRead) {
    warmedRead = lookup(SHELL, WARMED_KEY)
      .then((stored) => (stored ? stored.json() : []))
      .then((list) => (Array.isArray(list) ? list.filter((path) => typeof path === "string") : []))
      .catch(() => []);
  }
  return warmedRead;
}

// Adds the addresses of one warm message (moved to the end when already there) and stores the list.
function rememberWarmed(paths) {
  const step = warmedSteps.then(async () => {
    const before = await warmedList();
    const list = [...before.filter((path) => !paths.includes(path)), ...paths].slice(-WARMED_MAX);
    warmedRead = Promise.resolve(list);
    try {
      const cache = await caches.open(SHELL);
      await cache.put(WARMED_KEY, new Response(JSON.stringify(list), { headers: { "content-type": "application/json" } }));
    } catch {
      // Not stored: this run of the worker still protects them.
    }
  });
  warmedSteps = step.catch(() => undefined);
  return step;
}

async function lookup(name, key) {
  try {
    return await (await caches.open(name)).match(key);
  } catch {
    return undefined;
  }
}

// Pages: the network first, so a deploy shows at once; the stored copy when the network fails or stalls.
// Every screen is one static shell per path and reads its query string in the browser, so a page is
// stored under its path alone. That keeps one copy per screen however many searches were made.
async function page(event) {
  const request = event.request;
  const key = new URL(request.url).pathname;
  const network = fetch(request).then((response) => {
    if (storable(response) && (response.headers.get("content-type") || "").startsWith("text/html")) {
      event.waitUntil(keep(PAGES, key, response.clone()));
    }
    return response;
  });
  network.catch(() => undefined); // handled below; this only keeps the console quiet
  const copy = await lookup(PAGES, key);
  if (copy) {
    // A stored copy exists: do not let a connection that is up but stalled keep the visitor waiting.
    const slow = new Promise((resolve) => setTimeout(() => resolve(null), PAGE_WAIT_MS));
    const first = await Promise.race([network.catch(() => null), slow]);
    if (first && first.status < 500) return first; // a server error is no better than no answer
    event.waitUntil(network.catch(() => undefined));
    return copy;
  }
  try {
    return await network;
  } catch (error) {
    const offline = await lookup(SHELL, OFFLINE);
    if (offline) return offline;
    throw error;
  }
}

// Build files and images never change under the same address.
async function stored(event, name) {
  const hit = await lookup(name, event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (storable(response)) event.waitUntil(keep(name, event.request, response.clone()));
  return response;
}

// What tells one file from another: what the server says of it, else its text.
function mark(response) {
  const said = response.headers.get("etag") || response.headers.get("last-modified");
  return said ? Promise.resolve(said) : response.clone().text().catch(() => "");
}

// Stores the new answer of a data file. When the page was given another file, the open windows are told the
// address, but only once the new file is stored: a page that read the old copy again would be told again.
async function renew(request, given, fresh) {
  const changed = given !== null && (await given) !== (await mark(fresh));
  if (!(await keep(DATA, request, fresh)) || !changed) return;
  const windows = await self.clients.matchAll({ type: "window" });
  for (const client of windows) client.postMessage({ type: "data", path: pathOf(request.url) });
}

// Data: answer from the stored copy at once and refresh it behind the scenes. A page keeps what it was given
// for as long as it is open, so when the network then gave another file the page is told and reads it again
// (keepFresh in lib/data.ts). Without that a visitor who comes back after a week sees the files of that week.
async function data(event) {
  const hit = await lookup(DATA, event.request);
  // Of the copy the page gets, not of what the cache holds later: a warm-up may store the new file meanwhile.
  const given = hit ? mark(hit) : null;
  const update = fetch(event.request).then((response) => {
    if (storable(response)) event.waitUntil(renew(event.request, given, response.clone()));
    return response;
  });
  if (!hit) return update;
  event.waitUntil(update.catch(() => undefined));
  return hit;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/") || path.startsWith("/downloads/") || path === "/healthz" || path === "/sw.js") return;
  // The framework's own payload requests (RSC) are left to the network: when one fails offline the
  // framework loads the whole page instead, and that load is answered from the stored pages.
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;
  if (request.mode === "navigate") {
    event.respondWith(page(event));
  } else if (path.startsWith("/_next/static/") || path.startsWith("/icons/")) {
    event.respondWith(stored(event, ASSETS));
  } else if (path.startsWith("/data/")) {
    event.respondWith(data(event));
  } else if (path.startsWith("/img/")) {
    event.respondWith(stored(event, IMAGES));
  }
});

// After the first visit the page asks for the main screens and the list data to be stored ahead of time.
// Only this site's own screens and data files are accepted, whatever the message says.
function warmable(path) {
  if (typeof path !== "string") return null;
  let url;
  try {
    url = new URL(path, self.location.origin);
  } catch {
    return null;
  }
  if (url.origin !== self.location.origin || url.search || url.hash) return null;
  const name = url.pathname;
  if (/^\/data\/[\w./-]+\.json$/.test(name) && !name.includes("..")) return name;
  if (/^\/(ko|en)(\/\d{4}(\/(sessions|agenda|whats-new|map))?)?$/.test(name)) return name;
  return null;
}

async function warm(given) {
  const paths = [...new Set(given.map(warmable).filter(Boolean))];
  // Named before they are fetched, so that a trim running meanwhile does not take them.
  await rememberWarmed(paths).catch(() => undefined);
  for (const path of paths) {
    try {
      const response = await fetch(path, { credentials: "same-origin" });
      if (!storable(response)) continue;
      if (path.startsWith("/data/")) {
        await keep(DATA, path, response);
        continue;
      }
      const html = await response.clone().text();
      await keep(PAGES, path, response);
      const files = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || [])];
      await Promise.all(files.map(async (file) => {
        if (await lookup(ASSETS, file)) return;
        const got = await fetch(file);
        if (storable(got)) await keep(ASSETS, file, got);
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
