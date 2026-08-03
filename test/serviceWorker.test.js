const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const WORKER_PATH = "src/client/public/sw.js";
const ORIGIN = "https://vincity.test";
const WORKER_URL = `${ORIGIN}/game/sw.js`;

function workerHarness({ shellUrls, failAddUrl, fetchImpl } = {}) {
  let source = fs.readFileSync(WORKER_PATH, "utf8");
  if (shellUrls) {
    source = source
      .replace('"__VINCITY_SHELL_URLS__"', JSON.stringify(shellUrls))
      .replace('"__VINCITY_SHELL_VERSION__"', '"test-build"');
  }
  const listeners = new Map();
  const stores = new Map();
  const deleted = [];
  const addBatches = [];
  const matchCalls = [];
  const networkFetch =
    fetchImpl ||
    (async () => {
      throw new Error("offline");
    });

  function keyOf(request) {
    const value = typeof request === "string" ? request : request.url;
    return new URL(value, WORKER_URL).href;
  }

  function createCache() {
    const entries = new Map();
    return {
      entries,
      async addAll(urls) {
        addBatches.push([...urls]);
        if (urls.includes(failAddUrl)) throw new Error("missing shell asset");
        for (const url of urls) {
          entries.set(keyOf(url), new Response(`cached:${url}`));
        }
      },
      async match(request, options) {
        matchCalls.push({ request: keyOf(request), options });
        return entries.get(keyOf(request))?.clone();
      },
      async put(request, response) {
        entries.set(keyOf(request), response.clone());
      },
    };
  }

  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, createCache());
      return stores.get(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      deleted.push(name);
      return stores.delete(name);
    },
  };
  const self = {
    location: new URL(WORKER_URL),
    clients: { async claim() {} },
    async skipWaiting() {},
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
  };
  vm.runInNewContext(source, {
    Array,
    Error,
    Promise,
    Response,
    Set,
    URL,
    caches,
    fetch: networkFetch,
    self,
  });

  async function lifecycle(type) {
    let promise;
    listeners.get(type)({
      waitUntil(value) {
        promise = value;
      },
    });
    return promise;
  }

  function fetchEvent(request) {
    let responsePromise;
    listeners.get("fetch")({
      request,
      respondWith(value) {
        responsePromise = value;
      },
    });
    return responsePromise;
  }

  async function fetchThroughWorker(request) {
    return fetchEvent(request) || networkFetch(request);
  }

  return {
    addBatches,
    caches,
    deleted,
    fetchEvent,
    fetchThroughWorker,
    lifecycle,
    matchCalls,
    stores,
  };
}

function request(pathname, options = {}) {
  return {
    url: new URL(pathname, ORIGIN).href,
    method: "GET",
    mode: "same-origin",
    cache: "default",
    ...options,
  };
}

test("production shell install uses strict bounded batches", async () => {
  const shellUrls = Array.from({ length: 29 }, (_, index) =>
    index === 0 ? "./index.html" : `./assets/chunk-${index}.js`,
  );
  const harness = workerHarness({ shellUrls });

  await harness.lifecycle("install");

  assert.deepEqual(
    harness.addBatches.map((batch) => batch.length),
    [12, 12, 5],
  );
  assert.deepEqual(harness.addBatches.flat(), shellUrls);
});

test("failed shell install removes only its candidate cache", async () => {
  const shellUrls = Array.from({ length: 18 }, (_, index) =>
    index === 0 ? "./index.html" : `./assets/chunk-${index}.js`,
  );
  const harness = workerHarness({
    shellUrls,
    failAddUrl: "./assets/chunk-13.js",
  });
  await harness.caches.open("vincity-shell-v2-previous");

  await assert.rejects(harness.lifecycle("install"), /missing shell asset/);

  assert.equal(harness.stores.has("vincity-shell-v2-test-build"), false);
  assert.equal(harness.stores.has("vincity-shell-v2-previous"), true);
  assert.deepEqual(harness.deleted, ["vincity-shell-v2-test-build"]);
});

test("offline fetch ignores partial packs and uses a finalized pack", async () => {
  const harness = workerHarness({ shellUrls: [] });
  const objectUrl = `${ORIGIN}/worlds/nha-trang/objects/core.glb`;
  const readyCache = await harness.caches.open("vincity-world-pack-v1-ready");
  await readyCache.put(objectUrl, new Response("verified world"));
  await readyCache.put(
    `${ORIGIN}/.vincity/offline-pack-ready-v1`,
    new Response("ready"),
  );
  const partialCache = await harness.caches.open(
    "vincity-world-pack-v1-partial",
  );
  await partialCache.put(objectUrl, new Response("partial world"));

  const response = await harness.fetchEvent(request(objectUrl));

  assert.equal(await response.text(), "verified world");
  assert.equal(
    harness.matchCalls.every(({ options }) => options?.ignoreVary === true),
    true,
  );
});

test("offline navigation falls back to the installed application shell", async () => {
  const harness = workerHarness({
    shellUrls: ["./", "./index.html", "./manifest.webmanifest"],
  });
  await harness.lifecycle("install");

  const response = await harness.fetchEvent(
    request("/game/deep-link", { mode: "navigate" }),
  );

  assert.equal(await response.text(), "cached:./index.html");
  assert.equal(harness.matchCalls[0].options.ignoreVary, true);
});

test("development activation purges stale runtime bytes and preserves its offline shell", async () => {
  const harness = workerHarness();
  await harness.caches.open("vincity-shell-v1");
  await harness.caches.open("vincity-runtime-v1");
  await harness.caches.open("vincity-shell-v2-development");
  await harness.caches.open("vincity-runtime-v2-development");
  await harness.caches.open("vincity-world-pack-v1-ready");
  await harness.caches.open("another-app-cache");

  await harness.lifecycle("activate");

  assert.equal(harness.stores.has("vincity-shell-v1"), false);
  assert.equal(harness.stores.has("vincity-runtime-v1"), false);
  assert.equal(harness.stores.has("vincity-shell-v2-development"), true);
  assert.equal(harness.stores.has("vincity-runtime-v2-development"), false);
  assert.equal(harness.stores.has("vincity-world-pack-v1-ready"), true);
  assert.equal(harness.stores.has("another-app-cache"), true);
});

test("no-store pack downloads bypass service-worker runtime caching", () => {
  const harness = workerHarness();
  const response = harness.fetchEvent(
    request("/worlds/nha-trang/manifest.json", { cache: "no-store" }),
  );

  assert.equal(response, undefined);
});

test("development application modules always use changing network bytes instead of stale runtime entries", async () => {
  const moduleUrl = `${ORIGIN}/src/client/babylonWorld.mjs`;
  const networkRequests = [];
  let sourceVersion = "module-v1";
  const harness = workerHarness({
    fetchImpl: async (input) => {
      networkRequests.push(input.url);
      return new Response(sourceVersion);
    },
  });
  const developmentRuntime = await harness.caches.open(
    "vincity-runtime-v2-development",
  );
  await developmentRuntime.put(moduleUrl, new Response("stale-module"));

  const first = await harness.fetchThroughWorker(request(moduleUrl));
  sourceVersion = "module-v2";
  const second = await harness.fetchThroughWorker(request(moduleUrl));

  assert.equal(await first.text(), "module-v1");
  assert.equal(await second.text(), "module-v2");
  assert.deepEqual(networkRequests, [moduleUrl, moduleUrl]);
  assert.equal(
    await (await developmentRuntime.match(moduleUrl)).text(),
    "module-v2",
  );
});

test("production application modules remain content-versioned cache first", async () => {
  const modulePath = "./assets/app-test.js";
  const moduleUrl = `${ORIGIN}/game/assets/app-test.js`;
  const networkRequests = [];
  let sourceVersion = "network-v1";
  const harness = workerHarness({
    shellUrls: ["./index.html", modulePath],
    fetchImpl: async (input) => {
      networkRequests.push(input.url);
      return new Response(sourceVersion);
    },
  });
  await harness.lifecycle("install");

  const first = await harness.fetchThroughWorker(request(moduleUrl));
  sourceVersion = "network-v2";
  const second = await harness.fetchThroughWorker(request(moduleUrl));

  assert.equal(await first.text(), `cached:${modulePath}`);
  assert.equal(await second.text(), `cached:${modulePath}`);
  assert.deepEqual(networkRequests, []);
});

test("Vite shell collection includes emitted files and rejects unsafe paths", async () => {
  const { collectOfflineShellUrls, worldPublicDirectoryForMode } =
    await import("../vite.config.mjs");
  assert.equal(
    worldPublicDirectoryForMode("production"),
    "data/generated/client/public",
  );
  assert.equal(
    worldPublicDirectoryForMode("development-preview"),
    "data/generated/development/public",
  );
  assert.equal(
    worldPublicDirectoryForMode("curator-review"),
    "data/generated/curator-preview/public",
  );
  assert.deepEqual(
    collectOfflineShellUrls({
      "index.html": {
        file: "assets/index-abc.js",
        css: ["assets/index-abc.css"],
        assets: ["assets/logo-abc.png"],
      },
    }),
    [
      "./",
      "./THIRD_PARTY_SOFTWARE_LICENSES.md",
      "./THIRD_PARTY_SOFTWARE_NOTICES.md",
      "./asset-manifest.json",
      "./assets/index-abc.css",
      "./assets/index-abc.js",
      "./assets/logo-abc.png",
      "./index.html",
      "./manifest.webmanifest",
    ],
  );
  assert.throws(
    () => collectOfflineShellUrls({ entry: { file: "../secret.js" } }),
    /Unsafe Vite shell asset path/,
  );
});
