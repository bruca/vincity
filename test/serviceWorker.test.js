const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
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

test("production revalidation does not mix a new bundle with stale stable asset bytes", async () => {
  const registryPath = "./vendor/kenney/car-kit/asset-registry.json";
  const registryUrl = `${ORIGIN}/game/vendor/kenney/car-kit/asset-registry.json`;
  const networkRequests = [];
  const harness = workerHarness({
    shellUrls: ["./index.html", registryPath],
    fetchImpl: async (input) => {
      networkRequests.push(input.url);
      return new Response("current-registry");
    },
  });
  await harness.lifecycle("install");

  const response = await harness.fetchThroughWorker(
    request(registryUrl, { cache: "no-cache" }),
  );

  assert.equal(await response.text(), "current-registry");
  assert.deepEqual(networkRequests, [registryUrl]);
  assert.equal(
    await (
      await harness.stores
        .get("vincity-runtime-v2-test-build")
        .match(registryUrl)
    ).text(),
    "current-registry",
  );
});

test("Vite shell collection includes emitted files and rejects unsafe paths", async () => {
  const viteConfigModule = await import("../vite.config.mjs");
  const {
    BABYLON_DEVELOPMENT_ENTRYPOINTS,
    CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES,
    MAX_CLIENT_JAVASCRIPT_CHUNK_BYTES,
    collectOfflineShellUrls,
    findOversizedJavaScriptChunks,
    worldPublicDirectoryForMode,
  } = viteConfigModule;
  const developmentConfig = viteConfigModule.default({
    command: "build",
    mode: "development-preview",
  });
  assert.equal(CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES, 440_000);
  assert.equal(MAX_CLIENT_JAVASCRIPT_CHUNK_BYTES, 500_000);
  assert.equal(
    developmentConfig.build.rolldownOptions.output.strictExecutionOrder,
    true,
  );
  assert.equal(
    developmentConfig.build.rolldownOptions.output.codeSplitting.maxSize,
    CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES,
  );
  assert.deepEqual(
    developmentConfig.build.rolldownOptions.output.codeSplitting.groups.map(
      ({ name, priority }) => ({ name, priority }),
    ),
    [
      { name: "babylon-core", priority: 30 },
      { name: "babylon-loaders", priority: 20 },
      { name: "vincity-babylon-adapters", priority: 10 },
    ],
  );
  assert.deepEqual(
    findOversizedJavaScriptChunks(
      {
        "assets/small.js": {
          type: "chunk",
          fileName: "assets/small.js",
          code: "x".repeat(20),
        },
        "assets/large.js": {
          type: "chunk",
          fileName: "assets/large.js",
          code: "x".repeat(21),
        },
        "assets/large.js.map": {
          type: "asset",
          fileName: "assets/large.js.map",
          source: "x".repeat(1_000),
        },
      },
      20,
    ),
    [{ fileName: "assets/large.js", bytes: 21 }],
  );
  assert.equal(BABYLON_DEVELOPMENT_ENTRYPOINTS.length, 20);
  assert.equal(new Set(BABYLON_DEVELOPMENT_ENTRYPOINTS).size, 20);
  assert.equal(
    BABYLON_DEVELOPMENT_ENTRYPOINTS.every(
      (entrypoint) =>
        entrypoint.startsWith("@babylonjs/core/") ||
        entrypoint === "@babylonjs/loaders/glTF/index.js",
    ),
    true,
  );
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
    collectOfflineShellUrls(
      {
        "index.html": {
          file: "assets/index-abc.js",
          css: ["assets/index-abc.css"],
          assets: ["assets/logo-abc.png"],
        },
      },
      ["vendor/kenney/example/asset-registry.json"],
    ),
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
      "./vendor/kenney/example/asset-registry.json",
    ],
  );
  assert.throws(
    () => collectOfflineShellUrls({ entry: { file: "../secret.js" } }),
    /Unsafe Vite shell asset path/,
  );
});

test("Vite offline shell discovers every registered Kenney pack and retained evidence", async () => {
  const { collectKenneyOfflineShellEntries } =
    await import("../vite.config.mjs");
  const vendorRoot = path.resolve("src/client/public/vendor/kenney");
  const packNames = fs
    .readdirSync(vendorRoot, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(vendorRoot, entry.name, "asset-registry.json")),
    )
    .map((entry) => entry.name)
    .sort();
  const expectedPaths = new Set();

  for (const packName of packNames) {
    const registry = JSON.parse(
      fs.readFileSync(
        path.join(vendorRoot, packName, "asset-registry.json"),
        "utf8",
      ),
    );
    const prefix = `vendor/kenney/${packName}/`;
    expectedPaths.add(`${prefix}asset-registry.json`);
    for (const asset of registry.assets)
      expectedPaths.add(`${prefix}${asset.path}`);

    const rightsSections = [
      registry.rights,
      ...Object.values(registry.rights || {}),
    ];
    for (const section of rightsSections) {
      if (section?.evidence?.path) {
        expectedPaths.add(`${prefix}${section.evidence.path}`);
      }
      if (section?.licenseTextPath) {
        expectedPaths.add(`${prefix}${section.licenseTextPath}`);
      }
    }
    if (registry.documentation?.path) {
      expectedPaths.add(`${prefix}${registry.documentation.path}`);
    }
  }

  const result = await collectKenneyOfflineShellEntries(vendorRoot);

  assert.equal(result.registryCount, packNames.length);
  assert.deepEqual(result.paths, [...expectedPaths].sort());
  assert.ok(result.totalBytes > 0);
  assert.match(result.fingerprint, /^[a-f0-9]{64}$/);
  for (const file of result.files) {
    const bytes = fs.readFileSync(path.join("src/client/public", file.path));
    assert.equal(file.bytes, bytes.length);
    assert.equal(file.sha256, createHash("sha256").update(bytes).digest("hex"));
  }
});

test("Vite Kenney discovery rejects traversal before reading a registered file", async (t) => {
  const { collectKenneyOfflineShellEntries } =
    await import("../vite.config.mjs");
  const vendorRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-kenney-shell-"),
  );
  t.after(() => fs.rmSync(vendorRoot, { force: true, recursive: true }));
  const packRoot = path.join(vendorRoot, "unsafe-pack");
  fs.mkdirSync(packRoot);
  fs.writeFileSync(
    path.join(packRoot, "asset-registry.json"),
    JSON.stringify({
      schemaVersion: 1,
      registryId: "unsafe-pack-v1",
      assets: [
        {
          path: "../outside.glb",
          bytes: 1,
          sha256: "a".repeat(64),
        },
      ],
    }),
  );

  await assert.rejects(
    collectKenneyOfflineShellEntries(vendorRoot),
    /Unsafe unsafe-pack registered asset path/,
  );
});
