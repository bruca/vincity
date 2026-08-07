/* global caches, fetch, self */

// Vite replaces these two markers in the emitted worker. The source values are
// intentionally usable by the development server without a build transform.
const BUILT_SHELL_URLS = "__VINCITY_SHELL_URLS__";
const BUILT_SHELL_VERSION = "__VINCITY_SHELL_VERSION__";
const DEVELOPMENT_SHELL_URLS = ["./", "./index.html", "./manifest.webmanifest"];
const hasBuiltShell = Array.isArray(BUILT_SHELL_URLS);
const shellVersion = hasBuiltShell ? BUILT_SHELL_VERSION : "development";
const SHELL_URLS = hasBuiltShell ? BUILT_SHELL_URLS : DEVELOPMENT_SHELL_URLS;
const SHELL_CACHE_PREFIX = "vincity-shell-v2-";
const RUNTIME_CACHE_PREFIX = "vincity-runtime-v2-";
const SHELL_CACHE = `${SHELL_CACHE_PREFIX}${shellVersion}`;
const RUNTIME_CACHE = `${RUNTIME_CACHE_PREFIX}${shellVersion}`;
const OFFLINE_PACK_CACHE_PREFIX = "vincity-world-pack-v1-";
const OFFLINE_PACK_READY_PATH = "/.vincity/offline-pack-ready-v1";
const SHELL_BATCH_SIZE = 12;
const LEGACY_CACHE_NAMES = new Set(["vincity-shell-v1", "vincity-runtime-v1"]);

async function cacheApplicationShell() {
  const cache = await caches.open(SHELL_CACHE);
  try {
    // Keep browser/network fan-out bounded. Every batch remains strict: one
    // missing emitted module rejects the install and the whole candidate cache
    // is removed below, while the previous content-versioned shell stays live.
    for (
      let offset = 0;
      offset < SHELL_URLS.length;
      offset += SHELL_BATCH_SIZE
    ) {
      await cache.addAll(SHELL_URLS.slice(offset, offset + SHELL_BATCH_SIZE));
    }
  } catch (error) {
    if (hasBuiltShell) await caches.delete(SHELL_CACHE);
    throw error;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    cacheApplicationShell().then(() =>
      hasBuiltShell ? undefined : self.skipWaiting(),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                LEGACY_CACHE_NAMES.has(key) ||
                (!hasBuiltShell && key === RUNTIME_CACHE) ||
                (key.startsWith(SHELL_CACHE_PREFIX) && key !== SHELL_CACHE) ||
                (key.startsWith(RUNTIME_CACHE_PREFIX) && key !== RUNTIME_CACHE),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function matchNamedCache(cacheName, request) {
  const cache = await caches.open(cacheName);
  // Vite preview/CDNs may emit `Vary: Origin`; module-script requests include
  // an Origin header while install-time addAll requests do not. These caches
  // are same-origin and content-versioned, so URL identity is authoritative.
  return cache.match(request, { ignoreVary: true });
}

async function matchCompleteOfflinePack(request) {
  const markerUrl = new URL(OFFLINE_PACK_READY_PATH, self.location.origin).href;
  const cacheNames = (await caches.keys())
    .filter((name) => name.startsWith(OFFLINE_PACK_CACHE_PREFIX))
    .reverse();
  for (const cacheName of cacheNames) {
    const cache = await caches.open(cacheName);
    if (!(await cache.match(markerUrl, { ignoreVary: true }))) continue;
    const response = await cache.match(request, { ignoreVary: true });
    if (response) return response;
  }
  return undefined;
}

async function matchShell(request) {
  return matchNamedCache(SHELL_CACHE, request);
}

async function matchRuntime(request) {
  return matchNamedCache(RUNTIME_CACHE, request);
}

async function cacheSuccessful(cacheName, request, response) {
  if (response.ok && response.type !== "opaque") {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
    } catch {
      // Runtime caching is opportunistic. Quota pressure must not turn a valid
      // network response into a failed game request.
    }
  }
  return response;
}

async function cacheFirst(request) {
  const cached = (await matchShell(request)) || (await matchRuntime(request));
  if (cached) return cached;
  return cacheSuccessful(RUNTIME_CACHE, request, await fetch(request));
}

async function cacheFirstWorldObject(request) {
  const cached =
    (await matchCompleteOfflinePack(request)) || (await matchRuntime(request));
  if (cached) return cached;
  return cacheSuccessful(RUNTIME_CACHE, request, await fetch(request));
}

async function navigationNetworkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) return response;
    return (await matchShell("./index.html")) || response;
  } catch {
    const cached =
      (await matchShell("./index.html")) || (await matchShell("./"));
    if (cached) return cached;
    throw new Error("Vincity's application shell is not available offline.");
  }
}

async function worldManifestNetworkFirst(request) {
  try {
    return await fetch(request);
  } catch {
    const cached = await matchCompleteOfflinePack(request);
    if (cached) return cached;
    throw new Error(
      "Vincity is offline and this world pack has not been downloaded.",
    );
  }
}

async function networkFirst(request) {
  try {
    return await cacheSuccessful(RUNTIME_CACHE, request, await fetch(request));
  } catch {
    const cached = (await matchShell(request)) || (await matchRuntime(request));
    if (cached) return cached;
    throw new Error("Vincity is offline and this resource is not cached.");
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    request.cache === "no-store" ||
    url.origin !== self.location.origin ||
    url.pathname.includes("/api/")
  ) {
    return;
  }
  const immutableWorldObject =
    url.pathname.includes("/worlds/") && url.pathname.includes("/objects/");
  const worldManifest =
    url.pathname.includes("/worlds/") &&
    url.pathname.endsWith("/manifest.json");
  const changingEntry = url.pathname.endsWith("/manifest.webmanifest");
  const explicitlyRevalidated =
    request.cache === "no-cache" || request.cache === "reload";

  if (request.mode === "navigate") {
    event.respondWith(navigationNetworkFirst(request));
  } else if (worldManifest) {
    event.respondWith(worldManifestNetworkFirst(request));
  } else if (immutableWorldObject) {
    event.respondWith(cacheFirstWorldObject(request));
  } else {
    // Vite source URLs stay stable across edits, so development must check the
    // network before falling back to its last known-good offline response.
    // Production integrity loaders explicitly revalidate stable vendor URLs;
    // honoring that intent prevents an older active shell from pairing stale
    // registry/model bytes with a newly fetched content-hashed application.
    event.respondWith(
      !hasBuiltShell || changingEntry || explicitlyRevalidated
        ? networkFirst(request)
        : cacheFirst(request),
    );
  }
});
