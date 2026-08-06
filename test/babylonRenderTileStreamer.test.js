const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const test = require("node:test");

let createBabylonRenderTileStreamer;
let fetchVerifiedRenderTileArtifact;

test.before(async () => {
  ({ createBabylonRenderTileStreamer, fetchVerifiedRenderTileArtifact } =
    await import("../src/client/babylonRenderTileStreamer.mjs"));
});

const manifest = Object.freeze({
  coordinateSystem: {
    origin: {
      crs: "EPSG:32649",
      eastingM: 303_800,
      northingM: 1_353_800,
    },
  },
});

function artifact(id, bytes = Buffer.from(id)) {
  return {
    id,
    mediaType: "model/gltf-binary",
    bytes: bytes.byteLength,
    digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    url: `objects/${id}.glb`,
  };
}

function selected(tileId, index = 0) {
  const descriptor = artifact(`tile-${index}`);
  return {
    residencyKey: `${tileId}/render-street-lod0`,
    tileId,
    product: {
      productKey: "render-street-lod0",
      role: "render",
      lodId: "street-lod0",
      artifactId: descriptor.id,
      localOrigin: {
        crs: "EPSG:32649",
        eastingM: 303_800 + index * 128,
        northingM: 1_353_800 - index * 64,
      },
      estimatedDecodedBytes: 4_096,
      estimatedGpuBytes: 8_192,
    },
    artifact: descriptor,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, reject, resolve };
}

function fakeContainer(name, { invalidRoot = false } = {}) {
  const calls = [];
  return {
    calls,
    name,
    rootNodes: [
      {
        position: invalidRoot ? null : { x: 1, y: 0, z: 2 },
      },
    ],
    addAllToScene() {
      calls.push("add");
    },
    removeAllFromScene() {
      calls.push("remove");
    },
    dispose() {
      calls.push("dispose");
    },
  };
}

test("verified render-tile fetch accepts exact same-origin immutable bytes", async () => {
  const bytes = Buffer.from("verified glb");
  const descriptor = artifact("verified", bytes);
  const requests = [];
  const fetched = await fetchVerifiedRenderTileArtifact({
    manifestUrl: "./world/manifest.json",
    artifact: descriptor,
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    fetchImpl: async (url, options) => {
      requests.push({ options, url });
      return new Response(bytes, { status: 200 });
    },
  });

  assert.deepEqual(Buffer.from(fetched), bytes);
  assert.deepEqual(requests, [
    {
      url: "https://vincity.test/game/world/objects/verified.glb",
      options: { cache: "force-cache" },
    },
  ]);
});

test("verified render-tile fetch rejects unsafe, incomplete, and changed artifacts", async () => {
  const bytes = Buffer.from("known glb");
  const descriptor = artifact("known", bytes);
  const request = (response, overrides = {}) =>
    fetchVerifiedRenderTileArtifact({
      manifestUrl: "https://vincity.test/world/manifest.json",
      artifact: { ...descriptor, ...overrides },
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => response,
    });

  await assert.rejects(
    request(new Response(bytes), { url: "https://other.test/tile.glb" }),
    /same-origin/,
  );
  await assert.rejects(
    request(new Response(null, { status: 503 })),
    /returned 503/,
  );
  await assert.rejects(
    request(new Response(Buffer.from("short"))),
    /byte-size/,
  );
  const changed = Buffer.from("changed!!");
  assert.equal(changed.byteLength, bytes.byteLength);
  await assert.rejects(request(new Response(changed)), /SHA-256/);
  await assert.rejects(
    fetchVerifiedRenderTileArtifact({
      manifestUrl: "manifest.json",
      artifact: { ...descriptor, mediaType: "text/html" },
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(bytes),
    }),
    /descriptor is invalid/,
  );
  await assert.rejects(
    fetchVerifiedRenderTileArtifact({
      manifestUrl: "manifest.json",
      artifact: descriptor,
      baseUrl: null,
      cryptoImpl: {},
      fetchImpl: null,
    }),
    /loading is unavailable/,
  );
});

test("Babylon tile streamer bounds concurrency, deduplicates, and positions roots", async () => {
  const gates = new Map();
  const containers = new Map();
  let active = 0;
  let maximumActive = 0;
  const changes = [];
  const presentationRoot = { name: "compact-city-root" };
  const products = [
    selected("tile-a", 0),
    selected("tile-b", 1),
    selected("tile-c", 2),
  ];
  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    maxConcurrent: 2,
    maxResident: 3,
    onChange: (snapshot) => changes.push(snapshot),
    fetchArtifact: async (product) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      const gate = deferred();
      gates.set(product.residencyKey, gate);
      await gate.promise;
      active -= 1;
      return new Uint8Array([1, 2, 3]).buffer;
    },
    loadContainer: async (_bytes, _scene, product) => {
      const container = fakeContainer(product.residencyKey);
      containers.set(product.residencyKey, container);
      return container;
    },
    configureContainer: (container) => container.calls.push("configure"),
    presentationRoot,
  });

  const firstUpdate = streamer.setDesiredProducts(products);
  const duplicateUpdate = streamer.setDesiredProducts(products);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(gates.size, 2);
  assert.equal(streamer.getSnapshot().pendingCount, 3);
  gates.get(products[0].residencyKey).resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(gates.size, 3);
  gates.get(products[1].residencyKey).resolve();
  gates.get(products[2].residencyKey).resolve();
  await Promise.all([firstUpdate, duplicateUpdate]);

  assert.equal(maximumActive, 2);
  assert.equal(streamer.getSnapshot().state, "ready");
  assert.equal(streamer.getSnapshot().residentCount, 3);
  assert.deepEqual(streamer.getSnapshot().activeLodIds, ["street-lod0"]);
  assert.ok(changes.some(({ state }) => state === "loading"));
  assert.deepEqual(
    containers.get(products[1].residencyKey).rootNodes[0].position,
    { x: 129, y: 0, z: 66 },
  );
  assert.equal(
    containers.get(products[1].residencyKey).rootNodes[0].parent,
    presentationRoot,
  );
  assert.deepEqual(containers.get(products[1].residencyKey).calls, [
    "configure",
    "add",
  ]);
  streamer.dispose();
  assert.equal(
    containers.get(products[1].residencyKey).rootNodes[0].parent,
    null,
  );
});

test("a render-tile presentation failure disposes the untrusted container", async () => {
  const product = selected("tile-style-failure", 0);
  const container = fakeContainer("style-failure");
  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    fetchArtifact: async () => new ArrayBuffer(1),
    loadContainer: async () => container,
    configureContainer: async () => {
      throw new Error("presentation rejected");
    },
  });

  const snapshot = await streamer.setDesiredProducts([product]);
  assert.equal(snapshot.state, "error");
  assert.match(snapshot.lastError.message, /presentation rejected/);
  assert.deepEqual(container.calls, ["remove", "dispose"]);
});

test("tile eviction releases streamed presentation instances and still disposes after cleanup errors", async () => {
  const first = selected("tile-cleanup-first", 0);
  const second = selected("tile-cleanup-second", 1);
  const containers = new Map();
  const releases = [];
  let throwOnRelease = false;
  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    maxResident: 1,
    fetchArtifact: async () => new ArrayBuffer(1),
    loadContainer: async (_bytes, _scene, product) => {
      const container = fakeContainer(product.residencyKey);
      containers.set(product.residencyKey, container);
      return container;
    },
    configureContainer: (_container, product) => () => {
      releases.push(product.residencyKey);
      if (throwOnRelease) throw new Error("cleanup failed");
    },
  });

  await streamer.setDesiredProducts([first]);
  await streamer.setDesiredProducts([second]);
  assert.deepEqual(releases, [first.residencyKey]);
  assert.deepEqual(containers.get(first.residencyKey).calls, [
    "add",
    "remove",
    "dispose",
  ]);

  throwOnRelease = true;
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    streamer.dispose();
  } finally {
    console.error = originalConsoleError;
  }
  assert.deepEqual(releases, [first.residencyKey, second.residencyKey]);
  assert.deepEqual(containers.get(second.residencyKey).calls, [
    "add",
    "remove",
    "dispose",
  ]);
});

test("failed and stale loads retain the current visible geometry", async () => {
  const initial = selected("tile-initial", 0);
  const failed = selected("tile-failed", 1);
  const stale = selected("tile-stale", 2);
  const initialContainer = fakeContainer("initial");
  const staleGate = deferred();
  let failNext = true;
  let staleLoads = 0;
  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    maxConcurrent: 1,
    maxResident: 2,
    fetchArtifact: async (product) => {
      if (product.residencyKey === failed.residencyKey && failNext) {
        failNext = false;
        throw "temporary tile failure";
      }
      if (product.residencyKey === stale.residencyKey) {
        await staleGate.promise;
      }
      return new ArrayBuffer(1);
    },
    loadContainer: async (_bytes, _scene, product) => {
      if (product.residencyKey === stale.residencyKey) staleLoads += 1;
      return product.residencyKey === initial.residencyKey
        ? initialContainer
        : fakeContainer(product.residencyKey);
    },
  });

  await streamer.setDesiredProducts([initial]);
  const failedSnapshot = await streamer.setDesiredProducts([failed]);
  assert.equal(failedSnapshot.state, "degraded");
  assert.deepEqual(failedSnapshot.residentTileIds, ["tile-initial"]);
  assert.deepEqual(initialContainer.calls, ["add"]);

  const staleUpdate = streamer.setDesiredProducts([stale]);
  await new Promise((resolve) => setImmediate(resolve));
  await streamer.setDesiredProducts([initial]);
  staleGate.resolve();
  await staleUpdate;
  assert.equal(staleLoads, 0);
  assert.deepEqual(streamer.getSnapshot().residentTileIds, ["tile-initial"]);

  await streamer.setDesiredProducts([failed]);
  assert.deepEqual(initialContainer.calls, ["add", "remove", "dispose"]);
  assert.deepEqual(streamer.getSnapshot().residentTileIds, ["tile-failed"]);
});

test("a later successful desired tile does not hide a sibling failure", async () => {
  const failed = selected("tile-failed", 0);
  const loaded = selected("tile-loaded", 1);
  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    maxResident: 2,
    fetchArtifact: async (product) => {
      if (product.residencyKey === failed.residencyKey) {
        throw new Error("first tile unavailable");
      }
      return new ArrayBuffer(1);
    },
    loadContainer: async (_bytes, _scene, product) =>
      fakeContainer(product.residencyKey),
  });

  const snapshot = await streamer.setDesiredProducts([failed, loaded]);
  assert.equal(snapshot.state, "degraded");
  assert.equal(snapshot.errorCount, 1);
  assert.equal(snapshot.lastError.residencyKey, failed.residencyKey);
  assert.deepEqual(snapshot.residentTileIds, ["tile-loaded"]);
});

test("streamer disposes malformed, evicted, queued, and resident products", async () => {
  const first = selected("tile-first", 0);
  const second = selected("tile-second", 1);
  const malformed = selected("tile-malformed", 2);
  const containers = [];
  const malformedContainer = fakeContainer("malformed", { invalidRoot: true });
  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    maxResident: 2,
    fetchArtifact: async () => new ArrayBuffer(1),
    loadContainer: async (_bytes, _scene, product) => {
      const container =
        product.residencyKey === malformed.residencyKey
          ? malformedContainer
          : fakeContainer(product.residencyKey);
      containers.push(container);
      return container;
    },
  });

  await streamer.setDesiredProducts([first]);
  await streamer.setDesiredProducts([second]);
  assert.deepEqual(containers[0].calls, ["add", "remove", "dispose"]);
  const malformedSnapshot = await streamer.setDesiredProducts([malformed]);
  assert.equal(malformedSnapshot.state, "degraded");
  assert.deepEqual(malformedContainer.calls, ["remove", "dispose"]);
  assert.deepEqual(malformedSnapshot.residentTileIds, ["tile-second"]);

  const disposedSnapshot = streamer.dispose();
  assert.equal(disposedSnapshot.state, "disposed");
  assert.equal(disposedSnapshot.residentCount, 0);
  assert.deepEqual(containers[1].calls, ["add", "remove", "dispose"]);
  assert.equal(streamer.dispose().state, "disposed");
  await assert.rejects(
    streamer.setDesiredProducts([first]),
    /streamer is disposed/,
  );
});

test("streamer rejects invalid ports, products, duplicates, and residency overflow", async () => {
  assert.throws(
    () =>
      createBabylonRenderTileStreamer({
        scene: {},
        manifest: {},
        manifestUrl: "manifest.json",
      }),
    /scene and UTM origin/,
  );
  assert.throws(
    () =>
      createBabylonRenderTileStreamer({
        scene: {},
        manifest,
        manifestUrl: "manifest.json",
        maxConcurrent: 0,
      }),
    /positive safe integer/,
  );
  assert.throws(
    () =>
      createBabylonRenderTileStreamer({
        scene: {},
        manifest,
        manifestUrl: "manifest.json",
        configureContainer: true,
      }),
    /ports are invalid/,
  );

  const streamer = createBabylonRenderTileStreamer({
    scene: {},
    manifest,
    manifestUrl: "manifest.json",
    maxResident: 2,
    fetchArtifact: async () => new ArrayBuffer(1),
    loadContainer: async () => fakeContainer("unused"),
  });
  const valid = selected("tile-valid", 0);
  await assert.rejects(streamer.setDesiredProducts([]), /At least one/);
  await assert.rejects(
    streamer.setDesiredProducts([
      valid,
      selected("tile-extra", 1),
      selected("tile-overflow", 2),
    ]),
    /exceeds residency/,
  );
  await assert.rejects(
    streamer.setDesiredProducts([valid, valid]),
    /Duplicate desired product/,
  );
  await assert.rejects(
    streamer.setDesiredProducts([
      {
        ...valid,
        residencyKey: "wrong-key",
      },
    ]),
    /selected render-tile product is invalid/,
  );
});
