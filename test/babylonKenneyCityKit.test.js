const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
let createBabylonKenneyCityKit;
let createVerifiedKenneyDependencyUrlResolver;
let configureKenneySkyLayerBackground;
let fetchVerifiedKenneyBuildingPresentation;
let fetchVerifiedKenneyCityKitAsset;
let setKenneySkyLayerCameraMode;
let assets;

test.before(async () => {
  ({
    createBabylonKenneyCityKit,
    createVerifiedKenneyDependencyUrlResolver,
    configureKenneySkyLayerBackground,
    fetchVerifiedKenneyBuildingPresentation,
    fetchVerifiedKenneyCityKitAsset,
    KENNEY_CITY_KIT_ASSETS: assets,
    KENNEY_SKY_VERTICAL_OFFSET,
    KENNEY_SKY_VERTICAL_SCALE,
    setKenneySkyLayerCameraMode,
  } = await import("../src/client/babylonKenneyCityKit.mjs"));
});

test("the Kenney sky uses a background layer outside the 3D depth buffer", () => {
  const layer = {
    texture: { isReady: () => true },
    isBackground: false,
    isEnabled: false,
    applyPostProcess: false,
    dispose() {},
  };

  assert.equal(configureKenneySkyLayerBackground(layer), layer);
  assert.equal(layer.isBackground, true);
  assert.equal(layer.isEnabled, true);
  assert.equal(layer.applyPostProcess, true);
  assert.equal(layer.texture.vScale, KENNEY_SKY_VERTICAL_SCALE);
  assert.equal(layer.texture.vOffset, KENNEY_SKY_VERTICAL_OFFSET);
  assert.equal(layer.texture.wrapV, 0);
  assert.equal("mesh" in layer, false);
  assert.equal(setKenneySkyLayerCameraMode(layer, "overview"), layer);
  assert.equal(layer.isEnabled, false);
  assert.equal(setKenneySkyLayerCameraMode(layer, "street"), layer);
  assert.equal(layer.isEnabled, true);
  assert.throws(
    () => setKenneySkyLayerCameraMode(layer, "satellite"),
    /camera mode is invalid/,
  );
});

function sourceBytes(descriptor) {
  return fs.readFileSync(
    path.join(
      projectRoot,
      "src/client/public/vendor/kenney/starter-kit-city-builder",
      descriptor.path,
    ),
  );
}

function runtimeDescriptor({
  id,
  bytes,
  dependencies = [],
  kind = "building",
  mediaType = "model/gltf-binary",
  path: assetPath,
}) {
  const namespace = id.split(":", 1)[0];
  const sourceAssetId = id.slice(namespace.length + 1);
  return {
    id,
    sourceAssetId,
    namespace,
    path: assetPath,
    url: `https://vincity.test/game/vendor/kenney/${namespace}/${assetPath}`,
    kind,
    mediaType,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    dependencies,
    bounds:
      mediaType === "model/gltf-binary"
        ? { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }
        : null,
  };
}

function runtimeCatalogue(descriptors, aliasesById = {}) {
  const namespaces = [
    ...new Set(descriptors.map(({ namespace }) => namespace)),
  ];
  return {
    schemaVersion: 1,
    assets: descriptors,
    assetsById: Object.fromEntries(
      descriptors.map((descriptor) => [descriptor.id, descriptor]),
    ),
    aliasesById,
    registries: namespaces.map((namespace) => ({ namespace })),
  };
}

function starterCatalogueFor(localAssetIds) {
  const requiredLocalIds = [...new Set(["colormap", ...localAssetIds])];
  const descriptors = requiredLocalIds.map((localId) => {
    const registered = assets.find(({ id }) => id === localId);
    const bytes = sourceBytes(registered);
    return runtimeDescriptor({
      id: `starter:${localId}`,
      bytes,
      dependencies:
        registered.mediaType === "model/gltf-binary"
          ? ["starter:colormap"]
          : [],
      kind: localId.includes("tree") ? "tree-cluster" : "building",
      mediaType: registered.mediaType,
      path: registered.path,
    });
  });
  return runtimeCatalogue(
    descriptors,
    Object.fromEntries(
      descriptors.map(({ id, sourceAssetId }) => [sourceAssetId, id]),
    ),
  );
}

function bytesForStarterRuntimeDescriptor(descriptor) {
  return sourceBytes(assets.find(({ id }) => id === descriptor.sourceAssetId));
}

function vector() {
  return {
    x: 0,
    y: 0,
    z: 0,
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
    },
  };
}

function fakeRoot(name) {
  const child = { isPickable: true, receiveShadows: false };
  return {
    name,
    child,
    disposed: false,
    enabled: true,
    position: vector(),
    rotation: vector(),
    rotationQuaternion: {},
    scaling: vector(),
    dispose() {
      this.disposed = true;
    },
    getChildMeshes() {
      return [child];
    },
    isDisposed() {
      return this.disposed;
    },
    setEnabled(value) {
      this.enabled = value;
    },
  };
}

function fakeTemplate(assetId, roots) {
  return {
    rootNodes: [{}],
    removed: 0,
    disposed: 0,
    instantiateModelsToScene(rename) {
      const root = fakeRoot(rename("root"));
      roots.push(root);
      return { rootNodes: [root] };
    },
    removeAllFromScene() {
      this.removed += 1;
    },
    dispose() {
      this.disposed += 1;
    },
    assetId,
  };
}

test("Kenney source bytes are fetched only from their exact same-origin registration", async () => {
  const descriptor = assets.find(({ id }) => id === "building-garage");
  const bytes = sourceBytes(descriptor);
  const requests = [];
  const fetched = await fetchVerifiedKenneyCityKitAsset({
    descriptor,
    baseUrl: "https://vincity.test/play/",
    cryptoImpl: webcrypto,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(bytes);
    },
  });

  assert.deepEqual(Buffer.from(fetched), bytes);
  assert.deepEqual(requests, [
    {
      url: `https://vincity.test/play/vendor/kenney/starter-kit-city-builder/${descriptor.path}`,
      options: { cache: "no-cache" },
    },
  ]);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    descriptor.sha256,
  );

  await assert.rejects(
    fetchVerifiedKenneyCityKitAsset({
      descriptor: { ...descriptor, path: "models/other.glb" },
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(bytes),
    }),
    /not admitted/,
  );
  await assert.rejects(
    fetchVerifiedKenneyCityKitAsset({
      descriptor,
      baseUrl: "file:///game/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(bytes),
    }),
    /same-origin HTTP/,
  );
  await assert.rejects(
    fetchVerifiedKenneyCityKitAsset({
      descriptor,
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(null, { status: 503 }),
    }),
    /returned 503/,
  );
  await assert.rejects(
    fetchVerifiedKenneyCityKitAsset({
      descriptor,
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(bytes.subarray(1)),
    }),
    /byte-size/,
  );
  const changed = Buffer.from(bytes);
  changed[changed.length - 1] ^= 1;
  await assert.rejects(
    fetchVerifiedKenneyCityKitAsset({
      descriptor,
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(changed),
    }),
    /SHA-256/,
  );
});

test("catalogue assets validate decoded bytes after transfer metadata is stripped", async () => {
  const modelBytes = Buffer.from("verified decoded model bytes");
  const descriptor = runtimeDescriptor({
    id: "nature:compressed-model",
    bytes: modelBytes,
    kind: "tree",
    path: "models/compressed-model.glb",
  });
  const requests = [];
  const roots = [];
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue([descriptor]),
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(modelBytes, {
        headers: {
          "content-length": "9",
        },
      });
    },
    createLayout: () => [
      {
        instanceId: "compressed-model-one",
        assetId: descriptor.id,
        featureId: "green-one",
        position: { x: 0, y: 0, z: 0 },
        yawRad: 0,
        uniformScale: 1,
      },
    ],
    loadContainer: async (_bytes, _scene, assetDescriptor) =>
      fakeTemplate(assetDescriptor.id, roots),
  });

  assert.deepEqual(requests, [
    {
      url: descriptor.url,
      options: {
        cache: "no-cache",
        credentials: "same-origin",
        redirect: "error",
      },
    },
  ]);
  assert.equal(adapter.getSnapshot().templateCount, 1);
  assert.equal(adapter.getSnapshot().instanceCount, 1);
  adapter.dispose();
});

test("catalogue asset integrity bypasses one stale service-worker response and remains fail-closed", async (t) => {
  const current = Buffer.from("current verified catalogue model bytes");
  const descriptor = runtimeDescriptor({
    id: "nature:cache-recovery-model",
    bytes: current,
    kind: "tree",
    path: "models/cache-recovery-model.glb",
  });
  const sameSizeTampering = Buffer.from(current);
  sameSizeTampering[sameSizeTampering.length - 1] ^= 1;

  async function loadWith(fetchImpl) {
    const roots = [];
    return createBabylonKenneyCityKit({
      scene: {},
      semantic: { features: [] },
      baseUrl: "https://vincity.test/game/",
      cryptoImpl: webcrypto,
      loadCatalogue: async () => runtimeCatalogue([descriptor]),
      fetchImpl,
      createLayout: () => [
        {
          instanceId: "cache-recovery-model-one",
          assetId: descriptor.id,
          featureId: "green-one",
          position: { x: 0, y: 0, z: 0 },
          yawRad: 0,
          uniformScale: 1,
        },
      ],
      loadContainer: async (_bytes, _scene, assetDescriptor) =>
        fakeTemplate(assetDescriptor.id, roots),
    });
  }

  for (const scenario of [
    {
      name: "truncated cached bytes",
      stale: current.subarray(0, current.length - 1),
    },
    { name: "same-size cached tampering", stale: sameSizeTampering },
  ]) {
    await t.test(scenario.name, async () => {
      const requests = [];
      const adapter = await loadWith(async (url, options) => {
        requests.push({ url, options });
        return new Response(requests.length === 1 ? scenario.stale : current);
      });

      assert.equal(adapter.getSnapshot().templateCount, 1);
      assert.deepEqual(requests, [
        {
          url: descriptor.url,
          options: {
            cache: "no-cache",
            credentials: "same-origin",
            redirect: "error",
          },
        },
        {
          url: descriptor.url,
          options: {
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
          },
        },
      ]);
      adapter.dispose();
    });
  }

  await t.test("two invalid responses", async () => {
    let requestCount = 0;
    await assert.rejects(
      loadWith(async () => {
        requestCount += 1;
        return new Response(
          requestCount === 1
            ? current.subarray(0, current.length - 1)
            : sameSizeTampering,
        );
      }),
      /failed its SHA-256 check/,
    );
    assert.equal(requestCount, 2);
  });

  await t.test("HTTP failure is not retried", async () => {
    let requestCount = 0;
    await assert.rejects(
      loadWith(async () => {
        requestCount += 1;
        return new Response(null, { status: 503 });
      }),
      /returned 503/,
    );
    assert.equal(requestCount, 1);
  });
});

test("verified building sidecars require the pinned building registries and admitted prefab IDs", async () => {
  const { PINNED_KENNEY_REGISTRIES } =
    await import("../src/client/kenneyAssetCatalogue.mjs");
  const origin = {
    crs: "EPSG:32649",
    eastingM: 303_800,
    northingM: 1_353_800,
  };
  const registryIds = PINNED_KENNEY_REGISTRIES.filter(({ namespace }) =>
    ["starter", "commercial", "industrial", "suburban", "modular"].includes(
      namespace,
    ),
  )
    .map(({ registryId }) => registryId)
    .sort();
  const placement = {
    instanceId: "building-one::building-small-a::0",
    assetId: "building-small-a",
    featureId: "building-one",
    kind: "building",
    position: { x: 10, y: 0, z: 12 },
    yawRad: 0.5,
    uniformScale: 8,
  };
  const document = (overrides = {}) => ({
    schemaVersion: 1,
    productKind: "canonical-building-presentation-input",
    releaseId: "nha-trang-downtown-v3",
    tileId: "tile-one",
    coordinateSystem: {
      crs: "EPSG:32649-local",
      localAxes: "X=east, Y=up, -Z=north",
      origin,
    },
    ownershipRule: "geometry-vertex-mean-half-open-tile-v1",
    tileReferenceRule: "canonical-core-intersection-v1",
    canonicalFeatureCount: 1,
    placementCount: 1,
    assetSelectionRule: "kenney-complete-prefab-in-footprint-v2",
    minimumUniformScaleM: 0.02,
    lowConfidenceScaleRule: "source-sliver-uniform-prefab-reduction-v1",
    lowConfidenceScaleFeatureIds: [],
    assetCatalogueRegistryIds: registryIds,
    placements: [placement],
    limitations: [],
    ...overrides,
  });
  const request = (inputDocument) => {
    const bytes = Buffer.from(`${JSON.stringify(inputDocument)}\n`);
    const artifact = {
      id: "building-presentation-tile-one",
      mediaType: "application/vnd.vincity.building-presentation+json",
      bytes: bytes.length,
      digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
      url: "objects/building-presentation-tile-one.buildings.json",
    };
    return fetchVerifiedKenneyBuildingPresentation({
      presentation: {
        productKind: "canonical-building-presentation-input",
        artifactId: artifact.id,
        artifact,
        canonicalFeatureCount: inputDocument.canonicalFeatureCount,
        placementCount: inputDocument.placementCount,
        ownershipRule: "geometry-vertex-mean-half-open-tile-v1",
      },
      manifestUrl: "https://vincity.test/world/manifest.json",
      baseUrl: "https://vincity.test/game/",
      releaseId: "nha-trang-downtown-v3",
      tileId: "tile-one",
      origin,
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(bytes),
    });
  };

  assert.deepEqual(await request(document()), document());
  await assert.rejects(
    request(document({ assetCatalogueRegistryIds: ["untrusted-registry"] })),
    /incompatible/,
  );
  await assert.rejects(
    request(
      document({
        placements: [{ ...placement, assetId: "nature:tree-palm-tall" }],
      }),
    ),
    /placement is invalid/,
  );
});

test("exact templates replace legacy building cosmetics in overview and street modes", async () => {
  const loaded = [];
  const roots = [];
  const revoked = [];
  const presentationRoot = { name: "compact-city-root" };
  const catalogue = starterCatalogueFor([
    "building-small-a",
    "grass-trees",
    "pavement",
  ]);
  const layout = [
    {
      instanceId: "building-one-0",
      assetId: "building-small-a",
      featureId: "building-one",
      kind: "building",
      position: { x: 12, y: 0.08, z: -5 },
      yawRad: 0.5,
      uniformScale: 9,
    },
    {
      instanceId: "park-one-0",
      assetId: "grass-trees",
      featureId: "park-one",
      kind: "tree-cluster",
      position: { x: 20, y: 0.08, z: 4 },
      yawRad: 0,
      uniformScale: 8,
    },
    {
      instanceId: "surface-one-0",
      assetId: "pavement",
      featureId: "diorama-surface:0:0",
      kind: "surface",
      position: { x: 0, y: -0.46, z: 0 },
      yawRad: 0,
      uniformScale: 8,
    },
  ];
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => catalogue,
    createLayout: ({ assetBounds }) => {
      assert.equal(assetBounds["building-small-a"].max.y, 1);
      assert.equal(
        assetBounds["building-small-a"],
        assetBounds["starter:building-small-a"],
      );
      return layout;
    },
    createObjectUrl: () => "blob:verified-colormap",
    revokeObjectUrl: (url) => revoked.push(url),
    fetchAsset: async (descriptor) =>
      bytesForStarterRuntimeDescriptor(descriptor),
    loadContainer: async (_bytes, _scene, descriptor, context) => {
      assert.equal(context.textureObjectUrl, "blob:verified-colormap");
      assert.deepEqual(
        [...context.dependencyObjectUrls.entries()],
        [
          [
            "https://vincity.test/game/vendor/kenney/starter/models/Textures/colormap.png",
            "blob:verified-colormap",
          ],
        ],
      );
      assert.match(context.modelUrl, new RegExp(`${descriptor.path}$`));
      const template = fakeTemplate(descriptor.id, roots);
      loaded.push(template);
      return template;
    },
    presentationRoot,
  });

  assert.deepEqual(adapter.getSnapshot(), {
    schemaVersion: 1,
    state: "ready",
    commit: "4535092b740b378b700efd9df9e27a631815b84a",
    instanceCount: 3,
    natureInstanceCount: 0,
    skyState: "unavailable",
    templateCount: 3,
    visualGridCellM: 8,
    mode: "overview",
  });
  assert.deepEqual(
    roots.map(({ position, scaling, rotation }) => ({
      position: { x: position.x, y: position.y, z: position.z },
      rotationY: rotation.y,
      scale: [scaling.x, scaling.y, scaling.z],
    })),
    [
      { position: { x: 12, y: 0.08, z: -5 }, rotationY: 0.5, scale: [9, 9, 9] },
      { position: { x: 20, y: 0.08, z: 4 }, rotationY: 0, scale: [8, 8, 8] },
      { position: { x: 0, y: -0.46, z: 0 }, rotationY: 0, scale: [8, 8, 8] },
    ],
  );
  assert.equal(
    roots.every(({ child }) => !child.isPickable),
    true,
  );
  assert.equal(
    roots.every(({ child }) => child.receiveShadows === false),
    true,
  );
  assert.equal(
    roots.every(({ parent }) => parent === presentationRoot),
    true,
  );

  const procedural = {
    material: { name: "dioramaFacadeOrange" },
    visibility: 1,
    isDisposed: () => false,
  };
  const road = {
    material: { name: "dioramaAsphalt" },
    visibility: 1,
    isDisposed: () => false,
  };
  const placeBeacon = {
    material: { name: "dioramaPlaceCafe" },
    visibility: 1,
    isDisposed: () => false,
  };
  const ground = {
    material: { name: "dioramaGround" },
    visibility: 1,
    isDisposed: () => false,
  };
  const proceduralTree = {
    material: { name: "dioramaTreeFoliage" },
    visibility: 1,
    isDisposed: () => false,
  };
  const proceduralLamp = {
    material: { name: "dioramaStreetLight" },
    visibility: 1,
    isDisposed: () => false,
  };
  adapter.prepareRenderTile({
    meshes: [
      procedural,
      placeBeacon,
      ground,
      proceduralTree,
      proceduralLamp,
      road,
    ],
  });
  assert.equal(procedural.visibility, 0);
  assert.equal(placeBeacon.visibility, 0);
  assert.equal(ground.visibility, 0);
  assert.equal(proceduralTree.visibility, 0);
  assert.equal(proceduralLamp.visibility, 0);
  assert.equal(road.visibility, 1);

  assert.equal(adapter.setMode("street").mode, "street");
  assert.deepEqual(
    roots.map(({ scaling }) => [scaling.x, scaling.y, scaling.z]),
    [
      [9, 9, 9],
      [8, 8, 8],
      [8, 8, 8],
    ],
  );
  assert.equal(procedural.visibility, 0);
  assert.equal(placeBeacon.visibility, 0);
  assert.equal(ground.visibility, 1);
  assert.equal(proceduralTree.visibility, 0);
  assert.equal(proceduralLamp.visibility, 0);
  assert.equal(road.visibility, 1);
  assert.deepEqual(
    roots.map(({ enabled }) => enabled),
    [true, true, false],
  );
  assert.equal(adapter.setMode("overview").mode, "overview");
  assert.deepEqual(
    roots.map(({ scaling }) => [scaling.x, scaling.y, scaling.z]),
    [
      [9, 9, 9],
      [8, 8, 8],
      [8, 8, 8],
    ],
  );
  assert.equal(procedural.visibility, 0);
  assert.equal(ground.visibility, 0);
  assert.equal(
    roots.every(({ enabled }) => enabled),
    true,
  );
  assert.throws(() => adapter.setMode("cinematic"), /Unknown Kenney/);

  const disposed = adapter.dispose();
  assert.equal(disposed.state, "disposed");
  assert.equal(disposed.instanceCount, 0);
  assert.equal(
    roots.every(({ disposed: value }) => value),
    true,
  );
  assert.equal(
    loaded.every(
      ({ removed, disposed: value }) => removed === 1 && value === 1,
    ),
    true,
  );
  assert.deepEqual(revoked, ["blob:verified-colormap"]);
  assert.throws(
    () => adapter.prepareRenderTile({ meshes: [] }),
    /presentation is disposed/,
  );
  assert.equal(adapter.dispose().state, "disposed");
});

test("a release can retain canonical streamed shells beneath bounded Kenney instances", async () => {
  const roots = [];
  const catalogue = starterCatalogueFor(["building-small-a"]);
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: {
      features: [],
      presentation: { canonicalBuildingShells: "retain" },
    },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => catalogue,
    createLayout: () => [
      {
        instanceId: "bounded-building-art",
        assetId: "building-small-a",
        featureId: "source-building",
        kind: "building",
        position: { x: 0, y: 0.08, z: 0 },
        yawRad: 0,
        uniformScale: 8,
      },
    ],
    createObjectUrl: () => "blob:retained-shell-colormap",
    revokeObjectUrl() {},
    fetchAsset: async (descriptor) =>
      bytesForStarterRuntimeDescriptor(descriptor),
    loadContainer: async (_bytes, _scene, descriptor) =>
      fakeTemplate(descriptor.id, roots),
  });
  const canonicalShell = {
    material: { name: "dioramaFacadeOrange" },
    visibility: 1,
    receiveShadows: true,
    isDisposed: () => false,
  };

  adapter.prepareRenderTile({ meshes: [canonicalShell] });
  assert.equal(canonicalShell.visibility, 1);
  assert.equal(canonicalShell.receiveShadows, false);
  adapter.setMode("street");
  assert.equal(canonicalShell.visibility, 1);
  adapter.dispose();
});

test("registered mountain instances never claim a source feature", async () => {
  const roots = [];
  const modelBytes = Buffer.from("verified-presentation-only-mountain");
  const descriptor = runtimeDescriptor({
    id: "nature:rock-tall-a",
    bytes: modelBytes,
    kind: "terrain-scenery-template",
    path: "models/rock_tallA.glb",
  });
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue([descriptor]),
    createLayout: () => [
      {
        instanceId: "presentation-only-mountain:west:1:nature:rock-tall-a",
        assetId: descriptor.id,
        featureId: "presentation-only-mountain-context",
        kind: "mountain-scenery",
        position: { x: -100, y: 1.5, z: 0 },
        yawRad: 0.25,
        uniformScale: 30,
      },
    ],
    createObjectUrl: () => "blob:unused",
    revokeObjectUrl() {},
    fetchAsset: async () => modelBytes,
    loadContainer: async (_bytes, _scene, assetDescriptor) =>
      fakeTemplate(assetDescriptor.id, roots),
  });

  assert.equal(roots.length, 1);
  assert.deepEqual(roots[0].metadata, {
    vincityPresentation: "kenney-city-world",
    vincityPresentationKind: "mountain-scenery",
    instanceId: "presentation-only-mountain:west:1:nature:rock-tall-a",
    sourceFeatureId: null,
    presentationFeatureId: "presentation-only-mountain-context",
    geographicTruth: false,
    collision: "none",
  });
  assert.equal(roots[0].isPickable, false);
  assert.equal(roots[0].child.isPickable, false);
  adapter.dispose();
});

test("a verified Kenney daylight panorama is hidden in overview and shown at street level", async () => {
  const skyBytes = Buffer.from("verified-daylight-panorama");
  const skyDescriptor = runtimeDescriptor({
    id: "skybox:skybox-day",
    bytes: skyBytes,
    kind: "environment-texture",
    mediaType: "image/png",
    path: "textures/skybox-day.png",
  });
  skyDescriptor.pixelDimensions = {
    width: 4_096,
    height: 2_048,
    bitDepth: 8,
    colorType: "indexed",
  };
  const catalogue = starterCatalogueFor(["building-small-a"]);
  catalogue.assets.push(skyDescriptor);
  catalogue.assetsById[skyDescriptor.id] = skyDescriptor;
  catalogue.registries.push({ namespace: "skybox" });
  const created = [];
  const revoked = [];
  const roots = [];
  const skyDome = {
    disposed: false,
    isEnabled: true,
    dispose() {
      this.disposed = true;
    },
  };

  const adapter = await createBabylonKenneyCityKit({
    scene: { marker: "same-scene" },
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => catalogue,
    createLayout: () => [
      {
        instanceId: "building-one",
        assetId: "building-small-a",
        featureId: "building-one",
        kind: "building",
        position: { x: 0, y: 0, z: 0 },
        yawRad: 0,
        uniformScale: 8,
      },
    ],
    fetchAsset: async (descriptor) =>
      descriptor.id === skyDescriptor.id
        ? skyBytes
        : bytesForStarterRuntimeDescriptor(descriptor),
    createObjectUrl: () => {
      const url = `blob:verified-kenney-${created.length + 1}`;
      created.push(url);
      return url;
    },
    revokeObjectUrl: (url) => revoked.push(url),
    loadSkyDome: async (url, scene, descriptor) => {
      assert.equal(url, "blob:verified-kenney-2");
      assert.equal(scene.marker, "same-scene");
      assert.equal(descriptor.id, "skybox:skybox-day");
      return skyDome;
    },
    loadContainer: async (_bytes, _scene, descriptor) =>
      fakeTemplate(descriptor.id, roots),
  });

  assert.equal(adapter.getSnapshot().skyState, "ready");
  assert.equal(skyDome.isEnabled, false);
  assert.equal(adapter.setMode("street").skyState, "ready");
  assert.equal(skyDome.isEnabled, true);
  assert.equal(adapter.setMode("overview").skyState, "ready");
  assert.equal(skyDome.isEnabled, false);
  assert.equal(skyDome.disposed, false);
  assert.equal(adapter.dispose().skyState, "disposed");
  assert.equal(skyDome.disposed, true);
  assert.deepEqual(revoked, created);
});

test("a changed daylight panorama is never decoded and leaves the city usable", async () => {
  const skyBytes = Buffer.from("registered-daylight-panorama");
  const skyDescriptor = runtimeDescriptor({
    id: "skybox:skybox-day",
    bytes: skyBytes,
    kind: "environment-texture",
    mediaType: "image/png",
    path: "textures/skybox-day.png",
  });
  const catalogue = starterCatalogueFor(["building-small-a"]);
  catalogue.assets.push(skyDescriptor);
  catalogue.assetsById[skyDescriptor.id] = skyDescriptor;
  catalogue.registries.push({ namespace: "skybox" });
  const roots = [];
  let skyDecodeCount = 0;

  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => catalogue,
    createLayout: () => [
      {
        instanceId: "building-one",
        assetId: "building-small-a",
        featureId: "building-one",
        kind: "building",
        position: { x: 0, y: 0, z: 0 },
        yawRad: 0,
        uniformScale: 8,
      },
    ],
    fetchAsset: async (descriptor) =>
      descriptor.id === skyDescriptor.id
        ? Buffer.from("changed-daylight-panorama!")
        : bytesForStarterRuntimeDescriptor(descriptor),
    createObjectUrl: () => "blob:verified-colormap",
    loadSkyDome: async () => {
      skyDecodeCount += 1;
      throw new Error("Changed sky bytes reached the decoder.");
    },
    loadContainer: async (_bytes, _scene, descriptor) =>
      fakeTemplate(descriptor.id, roots),
  });

  assert.equal(adapter.getSnapshot().state, "ready");
  assert.equal(adapter.getSnapshot().instanceCount, 1);
  assert.equal(adapter.getSnapshot().skyState, "error");
  assert.equal(skyDecodeCount, 0);
  adapter.dispose();
});

test("verified catalogues load each model's exact textures across multiple Kenney packs", async () => {
  const payloads = new Map([
    ["commercial:wall-color", Buffer.from("commercial-wall")],
    ["commercial:window-color", Buffer.from("commercial-window")],
    ["commercial:tower", Buffer.from("commercial-model")],
    ["suburban:house-color", Buffer.from("suburban-color")],
    ["suburban:house", Buffer.from("suburban-model")],
  ]);
  const descriptors = [
    runtimeDescriptor({
      id: "commercial:wall-color",
      bytes: payloads.get("commercial:wall-color"),
      mediaType: "image/png",
      path: "models/Textures/wall.png",
    }),
    runtimeDescriptor({
      id: "commercial:window-color",
      bytes: payloads.get("commercial:window-color"),
      mediaType: "image/png",
      path: "models/Textures/window.png",
    }),
    runtimeDescriptor({
      id: "commercial:tower",
      bytes: payloads.get("commercial:tower"),
      dependencies: ["commercial:wall-color", "commercial:window-color"],
      path: "models/tower.glb",
    }),
    runtimeDescriptor({
      id: "suburban:house-color",
      bytes: payloads.get("suburban:house-color"),
      mediaType: "image/png",
      path: "models/Textures/color.png",
    }),
    runtimeDescriptor({
      id: "suburban:house",
      bytes: payloads.get("suburban:house"),
      dependencies: ["suburban:house-color"],
      path: "models/house.glb",
    }),
  ];
  const catalogue = runtimeCatalogue(descriptors);
  const bytesByUrl = new Map(
    descriptors.map((descriptor) => [
      descriptor.url,
      payloads.get(descriptor.id),
    ]),
  );
  const requests = [];
  const created = [];
  const revoked = [];
  const contexts = new Map();
  const roots = [];
  const layout = [
    {
      instanceId: "tower-one",
      assetId: "commercial:tower",
      featureId: "building-tower",
      position: { x: 1, y: 0, z: 2 },
      yawRad: 0,
      uniformScale: 1,
    },
    {
      instanceId: "house-one",
      assetId: "suburban:house",
      featureId: "building-house",
      position: { x: 3, y: 0, z: 4 },
      yawRad: 0,
      uniformScale: 1,
    },
  ];

  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => catalogue,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(bytesByUrl.get(url));
    },
    createLayout: ({ assetBounds }) => {
      assert.deepEqual(assetBounds["commercial:tower"].min, {
        x: -0.5,
        y: 0,
        z: -0.5,
      });
      assert.equal(assetBounds["suburban:house"].max.y, 1);
      return layout;
    },
    createObjectUrl: () => {
      const url = `blob:verified-texture-${created.length + 1}`;
      created.push(url);
      return url;
    },
    revokeObjectUrl: (url) => revoked.push(url),
    loadContainer: async (_bytes, _scene, descriptor, context) => {
      contexts.set(descriptor.id, context);
      return fakeTemplate(descriptor.id, roots);
    },
  });

  assert.equal(adapter.getSnapshot().templateCount, 2);
  assert.equal(adapter.getSnapshot().instanceCount, 2);
  assert.equal(created.length, 3);
  assert.deepEqual(
    new Set(requests.map(({ url }) => url)),
    new Set(bytesByUrl.keys()),
  );
  for (const { options } of requests) {
    assert.deepEqual(options, {
      cache: "no-cache",
      credentials: "same-origin",
      redirect: "error",
    });
  }
  assert.equal(contexts.get("commercial:tower").dependencyObjectUrls.size, 2);
  assert.equal(contexts.get("suburban:house").dependencyObjectUrls.size, 1);
  assert.equal(
    contexts
      .get("commercial:tower")
      .dependencyObjectUrls.has(
        "https://vincity.test/game/vendor/kenney/commercial/models/Textures/wall.png",
      ),
    true,
  );

  adapter.dispose();
  assert.deepEqual(new Set(revoked), new Set(created));
});

test("a texture-free Nature model loads without creating an object URL", async () => {
  const palmBytes = Buffer.from("normalized-palm-model");
  const palm = runtimeDescriptor({
    id: "nature:tree-palm-tall",
    bytes: palmBytes,
    dependencies: [],
    kind: "tree",
    path: "models/tree_palmTall.glb",
  });
  let objectUrlCount = 0;
  let loaderContext = null;
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue([palm]),
    fetchAsset: async () => palmBytes,
    createLayout: () => [
      {
        instanceId: "coastal-palm-one",
        assetId: "nature:tree-palm-tall",
        featureId: "green-tran-phu",
        position: { x: 0, y: 0.08, z: 0 },
        yawRad: 0,
        uniformScale: 6,
      },
    ],
    createObjectUrl: () => {
      objectUrlCount += 1;
      return "blob:unexpected";
    },
    loadContainer: async (_bytes, _scene, descriptor, context) => {
      loaderContext = context;
      return fakeTemplate(descriptor.id, []);
    },
  });

  assert.equal(objectUrlCount, 0);
  assert.equal(loaderContext.textureObjectUrl, null);
  assert.equal(loaderContext.dependencyObjectUrls.size, 0);
  assert.equal(adapter.getSnapshot().instanceCount, 1);
  assert.equal(adapter.getSnapshot().natureInstanceCount, 1);
  adapter.dispose();
});

test("asset verification is bounded while Babylon decoding stays serial", async () => {
  const modelBytes = new Map();
  const descriptors = Array.from({ length: 8 }, (_, index) => {
    const id = `nature:model-${index}`;
    const bytes = Buffer.from(`bounded-model-${index}`);
    modelBytes.set(id, bytes);
    return runtimeDescriptor({
      id,
      bytes,
      dependencies: [],
      kind: "tree",
      path: `models/model-${index}.glb`,
    });
  });
  const roots = [];
  const templates = [];
  let activeFetches = 0;
  let peakFetches = 0;
  let activeDecodes = 0;
  let peakDecodes = 0;
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic: { features: [] },
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue(descriptors),
    fetchAsset: async ({ id }) => {
      activeFetches += 1;
      peakFetches = Math.max(peakFetches, activeFetches);
      await new Promise((resolve) => setTimeout(resolve, 8));
      activeFetches -= 1;
      return modelBytes.get(id);
    },
    createLayout: () =>
      descriptors.map(({ id }, index) => ({
        instanceId: `instance-${index}`,
        assetId: id,
        featureId: `green-${index}`,
        position: { x: index, y: 0, z: 0 },
        yawRad: 0,
        uniformScale: 1,
      })),
    loadContainer: async (_bytes, _scene, descriptor) => {
      activeDecodes += 1;
      peakDecodes = Math.max(peakDecodes, activeDecodes);
      await new Promise((resolve) => setTimeout(resolve, 1));
      activeDecodes -= 1;
      const template = fakeTemplate(descriptor.id, roots);
      templates.push(template);
      return template;
    },
  });

  assert.equal(peakFetches, 4);
  assert.equal(peakDecodes, 1);
  assert.equal(adapter.getSnapshot().templateCount, 8);
  assert.equal(adapter.getSnapshot().instanceCount, 8);
  assert.equal(adapter.getSnapshot().natureInstanceCount, 8);
  adapter.dispose();
  assert.equal(
    templates.every(({ removed, disposed }) => removed === 1 && disposed === 1),
    true,
  );
});

test("Babylon dependency URL resolution rejects anything a model did not register", async () => {
  const modelUrl =
    "https://vincity.test/game/vendor/kenney/commercial/models/tower.glb";
  const textureUrl =
    "https://vincity.test/game/vendor/kenney/commercial/models/Textures/color.png";
  const resolver = createVerifiedKenneyDependencyUrlResolver({
    descriptor: { id: "commercial:tower" },
    modelUrl,
    dependencyObjectUrls: new Map([[textureUrl, "blob:verified-color"]]),
  });

  assert.equal(await resolver("Textures/color.png"), "blob:verified-color");
  await assert.rejects(
    resolver("Textures/unregistered.png"),
    /unregistered external resource/,
  );
  await assert.rejects(
    resolver("https://attacker.invalid/color.png"),
    /unregistered external resource/,
  );

  const textureFreeResolver = createVerifiedKenneyDependencyUrlResolver({
    descriptor: { id: "nature:tree-palm-short" },
    modelUrl: "https://vincity.test/game/vendor/kenney/nature/models/tree.glb",
    dependencyObjectUrls: new Map(),
  });
  await assert.rejects(
    textureFreeResolver("Textures/color.png"),
    /unregistered external resource/,
  );
});

test("verification failure revokes every dependency object URL before model parsing", async () => {
  const firstTextureBytes = Buffer.from("texture-one");
  const secondTextureBytes = Buffer.from("texture-two");
  const modelBytes = Buffer.from("model-original");
  const descriptors = [
    runtimeDescriptor({
      id: "commercial:texture-one",
      bytes: firstTextureBytes,
      mediaType: "image/png",
      path: "models/Textures/one.png",
    }),
    runtimeDescriptor({
      id: "commercial:texture-two",
      bytes: secondTextureBytes,
      mediaType: "image/png",
      path: "models/Textures/two.png",
    }),
    runtimeDescriptor({
      id: "commercial:tower",
      bytes: modelBytes,
      dependencies: ["commercial:texture-one", "commercial:texture-two"],
      path: "models/tower.glb",
    }),
  ];
  const bytesById = new Map([
    ["commercial:texture-one", firstTextureBytes],
    ["commercial:texture-two", secondTextureBytes],
    ["commercial:tower", Buffer.from("model-tampered")],
  ]);
  const created = [];
  const revoked = [];
  let parseCount = 0;

  await assert.rejects(
    createBabylonKenneyCityKit({
      scene: {},
      semantic: { features: [] },
      baseUrl: "https://vincity.test/game/",
      cryptoImpl: webcrypto,
      loadCatalogue: async () => runtimeCatalogue(descriptors),
      fetchAsset: async ({ id }) => bytesById.get(id),
      createLayout: () => [
        {
          instanceId: "tower-one",
          assetId: "commercial:tower",
          featureId: "building-one",
          position: { x: 0, y: 0, z: 0 },
          yawRad: 0,
          uniformScale: 1,
        },
      ],
      createObjectUrl: () => {
        const url = `blob:texture-${created.length + 1}`;
        created.push(url);
        return url;
      },
      revokeObjectUrl: (url) => revoked.push(url),
      loadContainer: async () => {
        parseCount += 1;
      },
    }),
    /failed its SHA-256 check/,
  );
  assert.equal(parseCount, 0);
  assert.deepEqual(created, ["blob:texture-1", "blob:texture-2"]);
  assert.deepEqual(revoked, created);
});

test("Kenney adapter rejects invalid layouts and cleans partially loaded templates", async () => {
  const catalogue = starterCatalogueFor(["building-small-a"]);
  await assert.rejects(
    createBabylonKenneyCityKit({ scene: null, semantic: { features: [] } }),
    /ports are invalid/,
  );
  await assert.rejects(
    createBabylonKenneyCityKit({
      scene: {},
      semantic: { features: [] },
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      loadCatalogue: async () => catalogue,
      createLayout: () => null,
    }),
    /layout is invalid/,
  );
  let unknownAssetFetchCount = 0;
  await assert.rejects(
    createBabylonKenneyCityKit({
      scene: {},
      semantic: { features: [] },
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      loadCatalogue: async () => catalogue,
      fetchAsset: async () => {
        unknownAssetFetchCount += 1;
        throw new Error("An unknown layout asset reached the fetch port.");
      },
      createLayout: () => [{ assetId: "unknown-template" }],
    }),
    /unknown asset/,
  );
  assert.equal(unknownAssetFetchCount, 0);

  const template = fakeTemplate("building-small-a", []);
  const revoked = [];
  await assert.rejects(
    createBabylonKenneyCityKit({
      scene: {},
      semantic: { features: [] },
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      loadCatalogue: async () => catalogue,
      createLayout: () => [
        {
          instanceId: "one",
          assetId: "building-small-a",
          featureId: "building-one",
          position: { x: 0, y: 0, z: 0 },
          yawRad: 0,
          uniformScale: 1,
        },
      ],
      createObjectUrl: () => "blob:texture",
      revokeObjectUrl: (url) => revoked.push(url),
      fetchAsset: async (descriptor) =>
        bytesForStarterRuntimeDescriptor(descriptor),
      loadContainer: async () => ({
        ...template,
        rootNodes: [],
      }),
    }),
    /reusable template/,
  );
  assert.deepEqual(revoked, ["blob:texture"]);
});

test("streamed building tiles deduplicate boundary instances and reject mismatched shell fallback", async () => {
  const roots = [];
  const fetchedAssetIds = [];
  const catalogue = starterCatalogueFor([
    "building-small-a",
    "building-small-b",
  ]);
  const semantic = {
    releaseId: "nha-trang-downtown-v3",
    coordinateSystem: {
      origin: {
        crs: "EPSG:32649",
        eastingM: 303_800,
        northingM: 1_353_800,
      },
    },
    presentation: {
      canonicalBuildingShells: "replace-streamed-kenney-v1",
    },
    features: [
      {
        id: "canonical-building",
        kind: "building",
        localGeometry: [
          { x: 0, y: 0, z: 0 },
          { x: 8, y: 0, z: 0 },
          { x: 8, y: 0, z: 8 },
          { x: 0, y: 0, z: 8 },
        ],
      },
    ],
  };
  const placement = {
    instanceId: "canonical-building::building-small-a::0",
    assetId: "building-small-a",
    featureId: "canonical-building",
    kind: "building",
    position: { x: 4, y: 0, z: 4 },
    yawRad: 0,
    uniformScale: 6,
  };
  let requestedDocument = {
    canonicalFeatureCount: 1,
    placements: [placement],
  };
  const adapter = await createBabylonKenneyCityKit({
    scene: {},
    semantic,
    manifestUrl: "https://vincity.test/world/manifest.json",
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    loadCatalogue: async () => catalogue,
    createLayout: ({ features, includeBuildingInstances }) => {
      assert.equal(features, semantic.features);
      assert.equal(includeBuildingInstances, false);
      return [];
    },
    fetchBuildingPresentation: async () => requestedDocument,
    createObjectUrl: () => "blob:verified-colormap",
    revokeObjectUrl() {},
    fetchAsset: async (descriptor) => {
      fetchedAssetIds.push(descriptor.id);
      return bytesForStarterRuntimeDescriptor(descriptor);
    },
    loadContainer: async (_bytes, _scene, descriptor) =>
      fakeTemplate(descriptor.id, roots),
  });
  assert.equal(fetchedAssetIds.includes("starter:building-small-a"), false);
  assert.equal(fetchedAssetIds.includes("starter:building-small-b"), false);

  const containerA = {
    meshes: [
      {
        visibility: 1,
        receiveShadows: true,
        material: { name: "dioramaFacadeBlue" },
      },
      {
        visibility: 1,
        receiveShadows: true,
        material: { name: "dioramaTreeFoliage" },
      },
    ],
  };
  const containerB = {
    meshes: [
      {
        visibility: 1,
        receiveShadows: true,
        material: { name: "dioramaRoof" },
      },
    ],
  };
  const product = (tileId) => ({
    residencyKey: `${tileId}/render-street-lod0`,
    tileId,
    buildingPresentation: {},
  });
  const releaseA = await adapter.prepareRenderTile(
    containerA,
    product("tile-a"),
  );
  assert.equal(fetchedAssetIds.includes("starter:building-small-a"), true);
  assert.equal(fetchedAssetIds.includes("starter:building-small-b"), false);
  const buildingRoot = roots[0];
  const releaseB = await adapter.prepareRenderTile(
    containerB,
    product("tile-b"),
  );

  assert.equal(roots.length, 1);
  assert.equal(containerA.meshes[0].visibility, 0);
  assert.equal(containerA.meshes[1].visibility, 1);
  assert.equal(containerB.meshes[0].visibility, 0);
  assert.equal(adapter.getSnapshot().streamedBuildingInstanceCount, 1);
  releaseA();
  assert.equal(buildingRoot.disposed, false);
  releaseB();
  assert.equal(buildingRoot.disposed, true);
  assert.equal(adapter.getSnapshot().streamedBuildingInstanceCount, 0);

  requestedDocument = {
    canonicalFeatureCount: 1,
    placements: [{ ...placement, assetId: "unknown-building" }],
  };
  const fallbackMesh = {
    visibility: 1,
    receiveShadows: true,
    material: { name: "dioramaFacadeCoral" },
  };
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      adapter.prepareRenderTile(
        { meshes: [fallbackMesh] },
        product("tile-fallback"),
      ),
      /unknown-building/,
    );
    assert.equal(fallbackMesh.visibility, 1);
    assert.equal(adapter.getSnapshot().buildingPresentationErrorCount, 1);
  } finally {
    console.error = originalConsoleError;
  }
  adapter.dispose();
});
