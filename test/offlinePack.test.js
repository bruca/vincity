const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function fixture() {
  const artifactBytes = Buffer.from("verified downtown tile", "utf8");
  const manifest = {
    schemaVersion: 1,
    releaseId: "nha-trang-core-v1",
    packId: "nha-trang-downtown-preview",
    artifacts: [
      {
        id: "render-glb",
        url: "objects/example.glb",
        bytes: artifactBytes.length,
        digest: `sha256:${digest(artifactBytes)}`,
      },
    ],
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest), "utf8");
  return { artifactBytes, manifest, manifestBytes };
}

function adapters(options = {}) {
  const data = fixture();
  const puts = [];
  const deleted = [];
  const metadata = new Map();
  const cacheEntries = new Map();
  const fetches = [];
  const controls = {
    corrupt: false,
    failArtifact: false,
    yieldArtifact: false,
    failDeleteNames: new Set(),
    ...options,
  };
  const concurrency = { active: 0, maximum: 0 };
  const fetchImpl = async (url, init) => {
    fetches.push({ url: String(url), init });
    if (String(url).endsWith("manifest.json")) {
      return new Response(data.manifestBytes, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (controls.failArtifact) return new Response("no", { status: 503 });
    concurrency.active += 1;
    concurrency.maximum = Math.max(concurrency.maximum, concurrency.active);
    if (controls.yieldArtifact) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    concurrency.active -= 1;
    const bytes = controls.corrupt
      ? Buffer.from("corrupt", "utf8")
      : data.artifactBytes;
    return new Response(bytes, { status: 200 });
  };
  const cacheStorage = {
    async open(name) {
      if (!cacheEntries.has(name)) cacheEntries.set(name, new Map());
      const entries = cacheEntries.get(name);
      return Object.freeze({
        async put(url, response) {
          const bytes = await response.arrayBuffer();
          puts.push({ name, url: String(url), bytes });
          entries.set(String(url), new Response(bytes, { status: 200 }));
        },
        async match(url) {
          return entries.get(String(url)) || null;
        },
      });
    },
    async delete(name) {
      deleted.push(name);
      if (controls.failDeleteNames.has(name)) {
        throw new Error("cache deletion failed");
      }
      cacheEntries.delete(name);
      return true;
    },
  };
  const metadataStore = {
    async get(id) {
      return metadata.get(id) || null;
    },
    async put(record) {
      metadata.set(record.id, record);
      return record.id;
    },
  };
  return {
    data,
    fetchImpl,
    cacheStorage,
    metadataStore,
    puts,
    deleted,
    metadata,
    cacheEntries,
    controls,
    concurrency,
    fetches,
  };
}

test("offline installer verifies and atomically records a world pack", async () => {
  const { createOfflinePackInstaller } =
    await import("../src/client/offlinePack.mjs");
  const ports = adapters();
  const progress = [];
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });
  const metadata = await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
    (value) => progress.push(value),
  );

  assert.equal(metadata.id, "nha-trang-core-v1:nha-trang-downtown-preview");
  assert.equal(metadata.artifactCount, 1);
  assert.equal(metadata.bytes, ports.data.artifactBytes.length);
  assert.equal(ports.puts.length, 3);
  assert.equal(
    ports.puts.at(-1).url,
    "https://vincity.test/.vincity/offline-pack-ready-v1",
  );
  assert.equal(
    ports.puts.every(({ name }) => name === metadata.cacheName),
    true,
  );
  assert.equal(
    ports.fetches.every(({ init }) => init.cache === "no-store"),
    true,
  );
  assert.equal(ports.deleted.length, 0);
  assert.deepEqual(
    progress.map(({ completed }) => completed),
    [0, 1],
  );
  assert.equal(Object.isFrozen(metadata), true);
});

test("offline installer downloads a large manifest in strict bounded batches", async () => {
  const { createOfflinePackInstaller, OFFLINE_PACK_LIMITS } =
    await import("../src/client/offlinePack.mjs");
  const ports = adapters({ yieldArtifact: true });
  ports.data.manifest.artifacts = Array.from({ length: 33 }, (_, index) => ({
    id: `render-tile-${index}`,
    url: `objects/tile-${index}.glb`,
    bytes: ports.data.artifactBytes.length,
    digest: `sha256:${digest(ports.data.artifactBytes)}`,
  }));
  ports.data.manifestBytes = Buffer.from(
    JSON.stringify(ports.data.manifest),
    "utf8",
  );
  const progress = [];
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });

  const metadata = await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
    (value) => progress.push(value),
  );

  assert.equal(OFFLINE_PACK_LIMITS.artifactBatchSize, 16);
  assert.equal(ports.concurrency.maximum, 16);
  assert.equal(metadata.artifactCount, 33);
  assert.deepEqual(
    progress.map(({ completed }) => completed),
    Array.from({ length: 34 }, (_, index) => index),
  );
});

test("offline installer omits a tooling-only whole-world GLB when streamed tiles exist", async () => {
  const { createOfflinePackInstaller, OFFLINE_PACK_LIMITS } =
    await import("../src/client/offlinePack.mjs");
  const ports = adapters();
  ports.data.manifest.artifacts.push({
    id: "render-street-lod0-utm49n-s128-e0-n0",
    url: "objects/tile.glb",
    bytes: ports.data.artifactBytes.length,
    digest: `sha256:${digest(ports.data.artifactBytes)}`,
  });
  ports.data.manifestBytes = Buffer.from(
    JSON.stringify(ports.data.manifest),
    "utf8",
  );
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });

  const metadata = await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
  );

  assert.equal(OFFLINE_PACK_LIMITS.compatibilityRenderArtifactId, "render-glb");
  assert.equal(metadata.artifactCount, 1);
  assert.equal(metadata.bytes, ports.data.artifactBytes.length);
  assert.equal(
    ports.fetches.some(({ url }) => url.endsWith("objects/example.glb")),
    false,
  );
  assert.equal(
    ports.fetches.some(({ url }) => url.endsWith("objects/tile.glb")),
    true,
  );
});

test("offline installer deletes a partial cache after integrity or network failure", async () => {
  const { createOfflinePackInstaller } =
    await import("../src/client/offlinePack.mjs");
  for (const options of [{ corrupt: true }, { failArtifact: true }]) {
    const ports = adapters(options);
    const installer = createOfflinePackInstaller({
      ...ports,
      cryptoImpl: webcrypto,
      now: () => "2026-08-02T12:00:00.000Z",
    });
    await assert.rejects(
      installer.install(
        "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
      ),
      (error) =>
        [
          "offline_artifact_integrity_failed",
          "offline_artifact_unavailable",
        ].includes(error?.code),
    );
    assert.equal(ports.deleted.length, 1);
    assert.equal(ports.metadata.size, 0);
  }
});

test("a failed reinstall preserves the previously committed cache and metadata", async () => {
  const { createOfflinePackInstaller } =
    await import("../src/client/offlinePack.mjs");
  const ports = adapters();
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });
  const previous = await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
  );

  ports.controls.failArtifact = true;
  await assert.rejects(
    installer.install(
      "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
    ),
    { code: "offline_artifact_unavailable" },
  );

  assert.deepEqual(ports.metadata.get(previous.id), previous);
  assert.equal(ports.cacheEntries.has(previous.cacheName), true);
  assert.equal(ports.deleted.includes(previous.cacheName), false);
  assert.equal(ports.deleted.length, 1);
});

test("committed metadata survives old-cache cleanup failure", async () => {
  const { createOfflinePackInstaller } =
    await import("../src/client/offlinePack.mjs");
  const ports = adapters();
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });
  const previous = await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
  );
  ports.controls.failDeleteNames.add(previous.cacheName);

  const current = await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
  );

  assert.notEqual(current.cacheName, previous.cacheName);
  assert.deepEqual(ports.metadata.get(current.id), current);
  assert.equal(ports.cacheEntries.has(current.cacheName), true);
  assert.equal(ports.deleted.includes(current.cacheName), false);
});

test("cleanup never deletes a cache name supplied by corrupt metadata", async () => {
  const { createOfflinePackInstaller } =
    await import("../src/client/offlinePack.mjs");
  const ports = adapters();
  ports.metadata.set("nha-trang-core-v1:nha-trang-downtown-preview", {
    cacheName: "vincity-shell-v2-live",
  });
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });

  await installer.install(
    "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
  );

  assert.equal(ports.deleted.includes("vincity-shell-v2-live"), false);
});

test("offline installer rejects unsafe manifests and unavailable adapters", async () => {
  const { createOfflinePackInstaller, OFFLINE_PACK_LIMITS } =
    await import("../src/client/offlinePack.mjs");
  assert.equal(OFFLINE_PACK_LIMITS.maxBytes, 64 * 1024 * 1024);
  assert.equal(OFFLINE_PACK_LIMITS.artifactBatchSize, 16);
  assert.equal(OFFLINE_PACK_LIMITS.compatibilityRenderArtifactId, "render-glb");
  assert.throws(
    () =>
      createOfflinePackInstaller({
        fetchImpl: null,
        cacheStorage: null,
        metadataStore: null,
        cryptoImpl: null,
      }),
    { code: "offline_pack_unavailable" },
  );

  const ports = adapters();
  ports.data.manifest.artifacts[0].url = "https://evil.test/object.glb";
  ports.data.manifestBytes = Buffer.from(JSON.stringify(ports.data.manifest));
  const installer = createOfflinePackInstaller({
    ...ports,
    cryptoImpl: webcrypto,
    now: () => "2026-08-02T12:00:00.000Z",
  });
  await assert.rejects(
    installer.install(
      "https://vincity.test/worlds/nha-trang-downtown-preview/manifest.json",
    ),
    { code: "unsafe_offline_artifact_url" },
  );
});

function controlledIndexedDb() {
  const transactions = [];
  const database = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const request = {};
      const transaction = {
        error: null,
        abort() {},
        objectStore() {
          return {
            get() {
              return request;
            },
            put() {
              return request;
            },
          };
        },
      };
      transactions.push({ request, transaction });
      return transaction;
    },
  };
  return {
    transactions,
    indexedDb: {
      open() {
        const request = {};
        queueMicrotask(() => {
          request.result = database;
          request.onsuccess();
        });
        return request;
      },
    },
  };
}

test("IndexedDB metadata writes resolve only after transaction commit", async () => {
  const { createIndexedDbOfflinePackStore } =
    await import("../src/client/offlinePack.mjs");
  const controlled = controlledIndexedDb();
  const store = createIndexedDbOfflinePackStore(controlled.indexedDb);
  let settled = false;
  const write = store.put({ id: "pack" }).then((value) => {
    settled = true;
    return value;
  });
  await new Promise((resolve) => setImmediate(resolve));
  const { request, transaction } = controlled.transactions[0];

  request.result = "pack";
  request.onsuccess();
  await Promise.resolve();
  assert.equal(settled, false);

  transaction.oncomplete();
  assert.equal(await write, "pack");
  assert.equal(settled, true);
});

test("IndexedDB metadata rejects an abort after request success", async () => {
  const { createIndexedDbOfflinePackStore } =
    await import("../src/client/offlinePack.mjs");
  const controlled = controlledIndexedDb();
  const store = createIndexedDbOfflinePackStore(controlled.indexedDb);
  const read = store.get("pack");
  await new Promise((resolve) => setImmediate(resolve));
  const { request, transaction } = controlled.transactions[0];

  request.result = { id: "pack" };
  request.onsuccess();
  transaction.error = new Error("transaction aborted");
  transaction.onabort();

  await assert.rejects(read, /transaction aborted/);
});
