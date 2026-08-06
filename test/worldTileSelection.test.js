const test = require("node:test");
const assert = require("node:assert/strict");

const BASE_EASTING_M = 300_000;
const BASE_NORTHING_M = 1_350_000;
const SHA256 = "a".repeat(64);

async function selectionModule() {
  return import("../src/client/worldTileSelection.mjs");
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function point(eastingOffsetM, northingOffsetM) {
  return {
    crs: "EPSG:32649",
    eastingM: BASE_EASTING_M + eastingOffsetM,
    northingM: BASE_NORTHING_M + northingOffsetM,
  };
}

function bounds(minEastingM, minNorthingM, maxEastingM, maxNorthingM) {
  return {
    crs: "EPSG:32649",
    minEastingM: BASE_EASTING_M + minEastingM,
    minNorthingM: BASE_NORTHING_M + minNorthingM,
    maxEastingM: BASE_EASTING_M + maxEastingM,
    maxNorthingM: BASE_NORTHING_M + maxNorthingM,
  };
}

const LODS = Object.freeze([
  {
    id: "street-lod0",
    level: 0,
    minViewDistanceM: 0,
    maxViewDistanceM: 96,
    productRoles: ["render"],
    availability: "generated",
  },
  {
    id: "block-lod1",
    level: 1,
    minViewDistanceM: 72,
    maxViewDistanceM: 384,
    productRoles: ["render"],
    availability: "generated",
  },
  {
    id: "overview-lod2",
    level: 2,
    minViewDistanceM: 320,
    maxViewDistanceM: null,
    productRoles: ["render"],
    availability: "generated",
  },
]);

function tileDefinition(id, tileBounds, neighborTileIds) {
  const estimates = {
    "street-lod0": { decoded: 100, gpu: 200 },
    "block-lod1": { decoded: 60, gpu: 120 },
    "overview-lod2": { decoded: 30, gpu: 60 },
  };
  return {
    id,
    bounds: tileBounds,
    neighborTileIds,
    futureTileField: "ignored",
    products: LODS.map((lod) => ({
      productKey: `render-${lod.id}`,
      role: "render",
      lodId: lod.id,
      artifactId: `${id}-render-${lod.id}`,
      localOrigin: {
        crs: "EPSG:32649",
        eastingM: tileBounds.minEastingM,
        northingM: tileBounds.minNorthingM,
        elevationM: 0,
      },
      estimatedDecodedBytes: estimates[lod.id].decoded,
      estimatedGpuBytes: estimates[lod.id].gpu,
      futureProductField: { ignored: true },
    })),
  };
}

function fixture() {
  const tiles = [
    tileDefinition("tile-center", bounds(0, 0, 100, 100), [
      "tile-east",
      "tile-north",
    ]),
    tileDefinition("tile-east", bounds(100, 0, 200, 100), [
      "tile-center",
      "tile-far",
    ]),
    tileDefinition("tile-far", bounds(200, 0, 300, 100), ["tile-east"]),
    tileDefinition("tile-north", bounds(0, 100, 100, 200), ["tile-center"]),
  ];
  const artifacts = tiles.flatMap((tile) =>
    tile.products.map((product) => ({
      id: product.artifactId,
      mediaType: "model/gltf-binary",
      digest: `sha256:${SHA256}`,
      bytes: 10,
      url: `objects/${product.artifactId}.glb`,
      futureArtifactField: "ignored",
    })),
  );
  return {
    manifest: {
      schemaVersion: 1,
      releaseId: "test-release",
      artifacts,
      futureManifestField: true,
    },
    tileIndex: {
      schemaVersion: 1,
      productKind: "world-tile-index",
      releaseId: "test-release",
      coordinateSystem: {
        crs: "EPSG:32649",
        origin: {
          crs: "EPSG:32649",
          eastingM: BASE_EASTING_M,
          northingM: BASE_NORTHING_M,
        },
      },
      grid: { tileSizeM: 100, processingBufferM: 12 },
      lods: clone(LODS),
      tiles,
      futureIndexField: [],
    },
  };
}

async function catalogFrom(input = fixture()) {
  const { createWorldProductCatalog } = await selectionModule();
  return createWorldProductCatalog(input);
}

function assertCode(operation, code) {
  assert.throws(operation, (error) => error?.code === code);
}

function overviewView(focus, viewBounds) {
  return { mode: "overview", focus, bounds: viewBounds };
}

function streetView(focus) {
  return { mode: "street", focus };
}

function residency(residencyKey, overrides = {}) {
  return {
    residencyKey,
    state: "resident",
    lastUsedGeneration: 0,
    pinned: false,
    ...overrides,
  };
}

test("catalog validation joins tile-scoped products to immutable artifacts", async () => {
  const { createWorldProductCatalog, worldTileProductResidencyKey } =
    await selectionModule();
  const input = fixture();
  input.tileIndex.schemaVersion = 2;
  const catalog = createWorldProductCatalog(input);

  assert.equal(catalog.productKind, "world-render-product-catalog");
  assert.equal(catalog.releaseId, "test-release");
  assert.equal(catalog.tiles.length, 4);
  assert.equal(catalog.products.length, 12);
  assert.equal(catalog.tiles[0].id, "tile-center");
  assert.equal(catalog.tiles[0].products[0].lodId, "street-lod0");
  assert.equal(
    catalog.tiles[0].products[0].residencyKey,
    worldTileProductResidencyKey("tile-center", "render-street-lod0"),
  );
  assert.equal(
    catalog.tiles[0].products[0].artifact.id,
    "tile-center-render-street-lod0",
  );
  assert.equal(catalog.tiles[0].futureTileField, undefined);
  assert.equal(catalog.tiles[0].products[0].futureProductField, undefined);
  assert.equal(Object.isFrozen(catalog), true);
  assert.equal(Object.isFrozen(catalog.products[0].artifact), true);

  const reversed = fixture();
  reversed.manifest.artifacts.reverse();
  reversed.tileIndex.tiles.reverse();
  reversed.tileIndex.lods.reverse();
  for (const tile of reversed.tileIndex.tiles) tile.products.reverse();
  assert.deepEqual(createWorldProductCatalog(reversed), catalog);
});

test("schema-3 catalogues bind immutable building-presentation sidecars to render products", async () => {
  const { createWorldProductCatalog } = await selectionModule();
  const input = fixture();
  input.tileIndex.schemaVersion = 3;
  const sourceProduct = input.tileIndex.tiles[0].products[0];
  const artifactId = "building-presentation-tile-center";
  sourceProduct.buildingPresentation = {
    productKind: "canonical-building-presentation-input",
    artifactId,
    canonicalFeatureCount: 2,
    placementCount: 3,
    ownershipRule: "geometry-vertex-mean-half-open-tile-v1",
  };
  input.manifest.artifacts.push({
    id: artifactId,
    mediaType: "application/vnd.vincity.building-presentation+json",
    digest: `sha256:${SHA256}`,
    bytes: 128,
    url: `objects/${artifactId}.buildings.json`,
  });

  const product = createWorldProductCatalog(input).products.find(
    ({ artifactId: id }) => id === sourceProduct.artifactId,
  );
  assert.equal(product.buildingPresentation.artifact.id, artifactId);
  assert.equal(product.buildingPresentation.canonicalFeatureCount, 2);
  assert.equal(product.buildingPresentation.placementCount, 3);

  const invalid = clone(input);
  invalid.tileIndex.tiles[0].products[0].buildingPresentation.placementCount = 1;
  assertCode(
    () => createWorldProductCatalog(invalid),
    "invalid_world_product_reference",
  );
});

test("catalog validation rejects broken releases, artifacts, LODs, products, and seams", async () => {
  const { createWorldProductCatalog } = await selectionModule();
  const invalidJson = fixture();
  invalidJson.tileIndex.grid.tileSizeM = Number.NaN;
  assertCode(
    () => createWorldProductCatalog(invalidJson),
    "invalid_world_product_catalog",
  );

  const wrongRelease = fixture();
  wrongRelease.tileIndex.releaseId = "other-release";
  assertCode(
    () => createWorldProductCatalog(wrongRelease),
    "invalid_world_product_catalog",
  );

  const duplicateArtifact = fixture();
  duplicateArtifact.manifest.artifacts.push(
    clone(duplicateArtifact.manifest.artifacts[0]),
  );
  assertCode(
    () => createWorldProductCatalog(duplicateArtifact),
    "invalid_world_product_catalog",
  );

  const missingArtifact = fixture();
  missingArtifact.manifest.artifacts.shift();
  assertCode(
    () => createWorldProductCatalog(missingArtifact),
    "invalid_world_product_reference",
  );

  const unknownLod = fixture();
  unknownLod.tileIndex.tiles[0].products[0].lodId = "unknown-lod";
  assertCode(
    () => createWorldProductCatalog(unknownLod),
    "invalid_world_product_reference",
  );

  const duplicateProduct = fixture();
  duplicateProduct.tileIndex.tiles[0].products.push(
    clone(duplicateProduct.tileIndex.tiles[0].products[0]),
  );
  assertCode(
    () => createWorldProductCatalog(duplicateProduct),
    "invalid_world_product_reference",
  );

  const unsafeOrigin = fixture();
  unsafeOrigin.tileIndex.tiles[0].products[0].localOrigin.eastingM = 1;
  assertCode(
    () => createWorldProductCatalog(unsafeOrigin),
    "invalid_world_product_reference",
  );

  const missingEstimate = fixture();
  missingEstimate.tileIndex.tiles[0].products[0].estimatedGpuBytes = 0;
  assertCode(
    () => createWorldProductCatalog(missingEstimate),
    "invalid_world_product_reference",
  );

  const asymmetricNeighbor = fixture();
  asymmetricNeighbor.tileIndex.tiles[1].neighborTileIds = ["tile-far"];
  assertCode(
    () => createWorldProductCatalog(asymmetricNeighbor),
    "invalid_world_product_catalog",
  );
});

test("canonical tile lookup uses half-open ownership at internal and outer boundaries", async () => {
  const { findWorldTileAtPosition } = await selectionModule();
  const catalog = await catalogFrom();

  assert.equal(
    findWorldTileAtPosition(catalog, point(99.999, 50)).id,
    "tile-center",
  );
  assert.equal(
    findWorldTileAtPosition(catalog, point(100, 50)).id,
    "tile-east",
  );
  assert.equal(
    findWorldTileAtPosition(catalog, point(50, 100)).id,
    "tile-north",
  );
  assert.equal(findWorldTileAtPosition(catalog, point(300, 50)), null);
  assert.equal(findWorldTileAtPosition(catalog, point(50, 200)), null);
  assertCode(
    () =>
      findWorldTileAtPosition(catalog, {
        crs: "EPSG:4326",
        eastingM: 1,
        northingM: 2,
      }),
    "invalid_world_tile_selection",
  );
});

test("traversal residency covers the full collision envelope at tile edges and corners", async () => {
  const { createWorldProductCatalog, worldTraversalResidency } =
    await selectionModule();
  const catalog = await catalogFrom();

  assert.equal(
    worldTraversalResidency({
      catalog,
      position: point(50, 50),
      clearanceM: 0.5,
      residentTileIds: ["tile-center"],
    }).covered,
    true,
  );

  const edge = worldTraversalResidency({
    catalog,
    position: point(99.75, 50),
    clearanceM: 0.5,
    residentTileIds: ["tile-center"],
  });
  assert.equal(edge.covered, false);
  assert.deepEqual(edge.requiredTileIds, ["tile-center", "tile-east"]);
  assert.deepEqual(edge.missingTileIds, ["tile-east"]);
  assert.equal(
    worldTraversalResidency({
      catalog,
      position: point(99.75, 50),
      clearanceM: 0.5,
      residentTileIds: ["tile-center", "tile-east"],
    }).covered,
    true,
  );

  const incompleteCorner = worldTraversalResidency({
    catalog,
    position: point(99.75, 99.75),
    clearanceM: 0.5,
    residentTileIds: ["tile-center", "tile-east", "tile-north"],
  });
  assert.equal(incompleteCorner.catalogueCovered, false);
  assert.equal(incompleteCorner.covered, false);

  const completeInput = fixture();
  const northeast = tileDefinition(
    "tile-northeast",
    bounds(100, 100, 200, 200),
    ["tile-east", "tile-north"],
  );
  completeInput.tileIndex.tiles
    .find(({ id }) => id === "tile-east")
    .neighborTileIds.push("tile-northeast");
  completeInput.tileIndex.tiles
    .find(({ id }) => id === "tile-north")
    .neighborTileIds.push("tile-northeast");
  completeInput.tileIndex.tiles.push(northeast);
  completeInput.manifest.artifacts.push(
    ...northeast.products.map((product) => ({
      id: product.artifactId,
      mediaType: "model/gltf-binary",
      digest: `sha256:${SHA256}`,
      bytes: 10,
      url: `objects/${product.artifactId}.glb`,
    })),
  );
  const completeCatalog = createWorldProductCatalog(completeInput);
  const completeCorner = worldTraversalResidency({
    catalog: completeCatalog,
    position: point(99.75, 99.75),
    clearanceM: 0.5,
    residentTileIds: [
      "tile-center",
      "tile-east",
      "tile-north",
      "tile-northeast",
    ],
  });
  assert.equal(completeCorner.catalogueCovered, true);
  assert.equal(completeCorner.covered, true);
  assert.deepEqual(completeCorner.missingTileIds, []);

  assertCode(
    () =>
      worldTraversalResidency({
        catalog,
        position: point(50, 50),
        clearanceM: 0,
        residentTileIds: [],
      }),
    "invalid_world_traversal_residency",
  );
  assertCode(
    () =>
      worldTraversalResidency({
        catalog,
        position: point(50, 50),
        clearanceM: 0.5,
        residentTileIds: ["unknown-tile"],
      }),
    "invalid_world_traversal_residency",
  );
});

test("distance to canonical tile bounds is zero inside and Euclidean outside", async () => {
  const { distanceToWorldTileBounds } = await selectionModule();
  const centerBounds = bounds(0, 0, 100, 100);
  assert.equal(distanceToWorldTileBounds(point(50, 50), centerBounds), 0);
  assert.equal(distanceToWorldTileBounds(point(-10, 50), centerBounds), 10);
  assert.equal(distanceToWorldTileBounds(point(-3, -4), centerBounds), 5);
});

test("LOD selection uses distance to bounds and preserves overlap hysteresis", async () => {
  const { selectWorldTileProducts, worldTileProductResidencyKey } =
    await selectionModule();
  const catalog = await catalogFrom();
  const centerOnly = bounds(0, 0, 100, 100);
  const selectAtWestDistance = (distanceM, activeResidencyKeys = []) =>
    selectWorldTileProducts({
      catalog,
      view: overviewView(point(-distanceM, 50), centerOnly),
      activeResidencyKeys,
    }).required[0];
  const centerLod0 = worldTileProductResidencyKey(
    "tile-center",
    "render-street-lod0",
  );
  const centerLod1 = worldTileProductResidencyKey(
    "tile-center",
    "render-block-lod1",
  );
  const centerLod2 = worldTileProductResidencyKey(
    "tile-center",
    "render-overview-lod2",
  );

  assert.equal(selectAtWestDistance(80).lodId, "street-lod0");
  assert.equal(selectAtWestDistance(80, [centerLod1]).lodId, "block-lod1");
  assert.equal(selectAtWestDistance(71.99, [centerLod1]).lodId, "street-lod0");
  assert.equal(selectAtWestDistance(95, [centerLod0]).lodId, "street-lod0");
  assert.equal(selectAtWestDistance(96.01, [centerLod0]).lodId, "block-lod1");
  assert.equal(selectAtWestDistance(350, [centerLod1]).lodId, "block-lod1");
  assert.equal(
    selectAtWestDistance(384.01, [centerLod1]).lodId,
    "overview-lod2",
  );
  assert.equal(selectAtWestDistance(350, [centerLod2]).lodId, "overview-lod2");
  assert.equal(selectAtWestDistance(319.99, [centerLod2]).lodId, "block-lod1");
});

test("tiles with one generated LOD use it as a bounded fallback at every distance", async () => {
  const { createWorldProductCatalog, selectWorldTileProducts } =
    await selectionModule();
  const input = fixture();
  for (const tile of input.tileIndex.tiles) {
    tile.products = tile.products.filter(
      ({ lodId }) => lodId === "street-lod0",
    );
  }
  input.manifest.artifacts = input.manifest.artifacts.filter(({ id }) =>
    id.endsWith("street-lod0"),
  );
  const catalog = createWorldProductCatalog(input);
  const selected = selectWorldTileProducts({
    catalog,
    view: overviewView(point(-1_000, 50), bounds(0, 0, 100, 100)),
  });
  assert.equal(selected.required[0].lodId, "street-lod0");
});

test("street selection pins the containing tile and prefetches exactly one neighbor ring", async () => {
  const { selectWorldTileProducts } = await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: streetView(point(50, 50)),
  });

  assert.equal(selection.focusTileId, "tile-center");
  assert.deepEqual(
    selection.required.map(({ tileId, reason, pinned }) => ({
      tileId,
      reason,
      pinned,
    })),
    [{ tileId: "tile-center", reason: "street-focus", pinned: true }],
  );
  assert.deepEqual(
    selection.prefetch.map(({ tileId }) => tileId),
    ["tile-east", "tile-north"],
  );
  assert.equal(
    selection.prefetch.some(({ tileId }) => tileId === "tile-far"),
    false,
  );
  assert.deepEqual(selection.pinnedResidencyKeys, [
    selection.required[0].residencyKey,
  ]);
  assert.equal(Object.isFrozen(selection), true);

  const outside = selectWorldTileProducts({
    catalog,
    view: streetView(point(-1, -1)),
  });
  assert.equal(outside.focusTileId, null);
  assert.deepEqual(outside.desired, []);
});

test("overview selection uses half-open canonical view bounds and deterministic distance order", async () => {
  const { selectWorldTileProducts } = await selectionModule();
  const catalog = await catalogFrom();
  const centerOnly = selectWorldTileProducts({
    catalog,
    view: overviewView(point(50, 50), bounds(0, 0, 100, 100)),
  });
  assert.deepEqual(
    centerOnly.required.map(({ tileId }) => tileId),
    ["tile-center"],
  );
  assert.deepEqual(centerOnly.prefetch, []);

  const eastOnly = selectWorldTileProducts({
    catalog,
    view: overviewView(point(150, 50), bounds(100, 0, 200, 100)),
  });
  assert.deepEqual(
    eastOnly.required.map(({ tileId }) => tileId),
    ["tile-east"],
  );

  const multiple = selectWorldTileProducts({
    catalog,
    view: overviewView(point(95, 95), bounds(0, 0, 200, 200)),
  });
  assert.deepEqual(
    multiple.required.map(({ tileId }) => tileId),
    ["tile-center", "tile-east", "tile-north"],
  );
});

test("selection rejects malformed views and unknown or duplicate active products", async () => {
  const { selectWorldTileProducts, worldTileProductResidencyKey } =
    await selectionModule();
  const catalog = await catalogFrom();
  assertCode(
    () =>
      selectWorldTileProducts({
        catalog,
        view: overviewView(point(0, 0), { crs: "EPSG:32649" }),
      }),
    "invalid_world_tile_selection",
  );
  assertCode(
    () =>
      selectWorldTileProducts({
        catalog,
        view: streetView(point(50, 50)),
        activeResidencyKeys: ["unknown/product"],
      }),
    "invalid_world_tile_selection",
  );
  assertCode(
    () =>
      selectWorldTileProducts({
        catalog,
        view: streetView(point(50, 50)),
        activeResidencyKeys: [
          worldTileProductResidencyKey("tile-center", "render-street-lod0"),
          worldTileProductResidencyKey("tile-center", "render-block-lod1"),
        ],
      }),
    "invalid_world_tile_selection",
  );
});

test("residency planner loads required products first and accounts bounded estimates", async () => {
  const { planWorldTileResidency, selectWorldTileProducts } =
    await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: streetView(point(50, 50)),
  });
  const plan = planWorldTileResidency({
    catalog,
    selection,
    generation: 7,
    budgets: { maxProducts: 3, maxDecodedBytes: 300, maxGpuBytes: 600 },
  });

  assert.equal(plan.generation, 7);
  assert.deepEqual(
    plan.load.map(({ tileId }) => tileId),
    ["tile-center", "tile-east", "tile-north"],
  );
  assert.deepEqual(plan.evictBeforeLoad, []);
  assert.deepEqual(plan.blocked, []);
  assert.deepEqual(plan.skippedPrefetch, []);
  assert.deepEqual(plan.usageAfterPlan, {
    products: 3,
    decodedBytes: 300,
    gpuBytes: 600,
  });
  assert.equal(plan.withinBudget, true);
  assert.equal(plan.requiredReady, true);
});

test("residency eviction is deterministic LRU and resolves ties by composite key", async () => {
  const {
    planWorldTileResidency,
    selectWorldTileProducts,
    worldTileProductResidencyKey,
  } = await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: streetView(point(50, 50)),
  });
  const farLod0 = worldTileProductResidencyKey(
    "tile-far",
    "render-street-lod0",
  );
  const farLod1 = worldTileProductResidencyKey("tile-far", "render-block-lod1");
  const current = [residency(farLod0), residency(farLod1)];
  const plan = planWorldTileResidency({
    catalog,
    selection,
    residency: current,
    budgets: { maxProducts: 3, maxDecodedBytes: 1_000, maxGpuBytes: 2_000 },
  });

  assert.deepEqual(
    plan.evictBeforeLoad.map(({ residencyKey }) => residencyKey),
    [farLod1, farLod0].sort(),
  );
  assert.deepEqual(
    plan.load.map(({ tileId }) => tileId),
    ["tile-center", "tile-east", "tile-north"],
  );
  assert.deepEqual(plan.retain, []);

  const reversed = planWorldTileResidency({
    catalog,
    selection,
    residency: [...current].reverse(),
    budgets: { maxProducts: 3, maxDecodedBytes: 1_000, maxGpuBytes: 2_000 },
  });
  assert.deepEqual(reversed, plan);
});

test("pinned and loading residents cannot be evicted and fail required loads closed", async () => {
  const {
    planWorldTileResidency,
    selectWorldTileProducts,
    worldTileProductResidencyKey,
  } = await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: streetView(point(50, 50)),
  });
  const far = worldTileProductResidencyKey("tile-far", "render-street-lod0");
  for (const protectedResident of [
    residency(far, { pinned: true }),
    residency(far, { state: "loading" }),
  ]) {
    const plan = planWorldTileResidency({
      catalog,
      selection,
      residency: [protectedResident],
      budgets: {
        maxProducts: 1,
        maxDecodedBytes: 1_000,
        maxGpuBytes: 2_000,
      },
    });
    assert.deepEqual(plan.evictBeforeLoad, []);
    assert.deepEqual(plan.retain, [far]);
    assert.equal(plan.blocked.length, 1);
    assert.equal(plan.blocked[0].tileId, "tile-center");
    assert.equal(plan.skippedPrefetch.length, 2);
    assert.equal(plan.requiredReady, false);
  }
});

test("LOD replacement loads before evicting its resident fallback", async () => {
  const {
    planWorldTileResidency,
    selectWorldTileProducts,
    worldTileProductResidencyKey,
  } = await selectionModule();
  const catalog = await catalogFrom();
  const oldLod = worldTileProductResidencyKey(
    "tile-center",
    "render-block-lod1",
  );
  const selection = selectWorldTileProducts({
    catalog,
    view: overviewView(point(50, 50), bounds(0, 0, 100, 100)),
    activeResidencyKeys: [oldLod],
  });
  assert.equal(selection.required[0].lodId, "street-lod0");

  const plan = planWorldTileResidency({
    catalog,
    selection,
    residency: [residency(oldLod)],
    budgets: { maxProducts: 2, maxDecodedBytes: 200, maxGpuBytes: 400 },
  });
  assert.deepEqual(plan.evictBeforeLoad, []);
  assert.equal(plan.load.length, 1);
  assert.deepEqual(plan.evictAfterLoad, [
    {
      residencyKey: oldLod,
      replacementResidencyKey: selection.required[0].residencyKey,
      reason: "lod-replaced",
    },
  ]);
  assert.equal(plan.peakUsage.products, 2);
  assert.equal(plan.usageAfterPlan.products, 1);

  const noSwapCapacity = planWorldTileResidency({
    catalog,
    selection,
    residency: [residency(oldLod)],
    budgets: { maxProducts: 1, maxDecodedBytes: 1_000, maxGpuBytes: 2_000 },
  });
  assert.deepEqual(noSwapCapacity.load, []);
  assert.deepEqual(noSwapCapacity.evictBeforeLoad, []);
  assert.deepEqual(noSwapCapacity.retain, [oldLod]);
  assert.equal(noSwapCapacity.blocked.length, 1);
});

test("decoded and GPU budgets independently block oversized required products", async () => {
  const { planWorldTileResidency, selectWorldTileProducts } =
    await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: overviewView(point(50, 50), bounds(0, 0, 100, 100)),
  });
  for (const budgets of [
    { maxProducts: 10, maxDecodedBytes: 99, maxGpuBytes: 1_000 },
    { maxProducts: 10, maxDecodedBytes: 1_000, maxGpuBytes: 199 },
  ]) {
    const plan = planWorldTileResidency({
      catalog,
      selection,
      budgets,
    });
    assert.deepEqual(plan.load, []);
    assert.equal(plan.blocked.length, 1);
    assert.equal(plan.blocked[0].reason, "budget-exceeded");
    assert.equal(plan.requiredReady, false);
  }
});

test("planner sheds stale LRU products when current residency starts over budget", async () => {
  const {
    planWorldTileResidency,
    selectWorldTileProducts,
    worldTileProductResidencyKey,
  } = await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: overviewView(point(-50, -50), bounds(-200, -200, -100, -100)),
  });
  assert.deepEqual(selection.desired, []);
  const older = worldTileProductResidencyKey(
    "tile-far",
    "render-overview-lod2",
  );
  const newer = worldTileProductResidencyKey(
    "tile-east",
    "render-overview-lod2",
  );
  const plan = planWorldTileResidency({
    catalog,
    selection,
    residency: [
      residency(newer, { lastUsedGeneration: 4 }),
      residency(older, { lastUsedGeneration: 1 }),
    ],
    budgets: { maxProducts: 1, maxDecodedBytes: 100, maxGpuBytes: 200 },
  });
  assert.deepEqual(plan.evictBeforeLoad, [
    { residencyKey: older, reason: "budget-lru" },
  ]);
  assert.deepEqual(plan.retain, [newer]);
  assert.equal(plan.withinBudget, true);
});

test("planner rejects unknown residents, duplicate state, invalid budgets, and foreign selections", async () => {
  const { planWorldTileResidency, selectWorldTileProducts } =
    await selectionModule();
  const catalog = await catalogFrom();
  const selection = selectWorldTileProducts({
    catalog,
    view: streetView(point(50, 50)),
  });
  assertCode(
    () =>
      planWorldTileResidency({
        catalog,
        selection,
        residency: [residency("unknown/product")],
      }),
    "invalid_world_tile_residency",
  );
  assertCode(
    () =>
      planWorldTileResidency({
        catalog,
        selection,
        residency: [
          residency(selection.required[0].residencyKey),
          residency(selection.required[0].residencyKey),
        ],
      }),
    "invalid_world_tile_residency",
  );
  assertCode(
    () =>
      planWorldTileResidency({
        catalog,
        selection,
        budgets: { maxProducts: 0, maxDecodedBytes: 1, maxGpuBytes: 1 },
      }),
    "invalid_world_tile_budget",
  );
  const foreignSelection = clone(selection);
  foreignSelection.releaseId = "other-release";
  assertCode(
    () => planWorldTileResidency({ catalog, selection: foreignSelection }),
    "invalid_world_tile_residency",
  );
});
