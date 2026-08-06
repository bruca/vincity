const assert = require("node:assert/strict");
const test = require("node:test");

const buildingRegistries = {
  starter: require("../src/client/public/vendor/kenney/starter-kit-city-builder/asset-registry.json"),
  commercial: require("../src/client/public/vendor/kenney/city-kit-commercial/asset-registry.json"),
  industrial: require("../src/client/public/vendor/kenney/city-kit-industrial/asset-registry.json"),
  suburban: require("../src/client/public/vendor/kenney/city-kit-suburban/asset-registry.json"),
  modular: require("../src/client/public/vendor/kenney/modular-buildings/asset-registry.json"),
};

function registeredBounds(assetId) {
  const separator = assetId.indexOf(":");
  const namespace = separator < 0 ? "starter" : assetId.slice(0, separator);
  const sourceAssetId = separator < 0 ? assetId : assetId.slice(separator + 1);
  const asset = buildingRegistries[namespace].assets.find(
    ({ id }) => id === sourceAssetId,
  );
  return {
    min: { x: asset.bounds.min[0], z: asset.bounds.min[2] },
    max: { x: asset.bounds.max[0], z: asset.bounds.max[2] },
  };
}

function source(featureId) {
  return {
    registrySourceId: "test-buildings",
    featureId,
    confidence: "source",
    pipeline: "test-v1",
  };
}

test("building presentation placements are deterministic, complete, and deduplicatable across tile cores", async () => {
  const {
    BUILDING_PRESENTATION_OWNERSHIP_RULE,
    BUILDING_PRESENTATION_TILE_SCHEMA,
    createBuildingPresentationCollisionFootprints,
    createBuildingPresentationTileDocuments,
  } = await import("../src/world/build/buildingPresentationTiles.mjs");
  const { validateJsonSchema } =
    await import("../src/world/generation/jsonSchemaValidation.mjs");
  const origin = {
    crs: "EPSG:32649",
    eastingM: 256,
    northingM: 256,
  };
  const building = {
    id: "building-boundary",
    kind: "building",
    localGeometry: [
      { x: -3, y: 0, z: 60 },
      { x: 2, y: 0, z: 60 },
      { x: 2, y: 0, z: 68 },
      { x: -3, y: 0, z: 68 },
      { x: -3, y: 0, z: 60 },
    ],
    properties: { building: "house", heightM: 6.4, buildingLevels: 2 },
    source: source("upstream-building-boundary"),
  };
  const road = {
    id: "road-context",
    kind: "road",
    localGeometry: [
      { x: -10, y: 0, z: 55 },
      { x: 10, y: 0, z: 55 },
    ],
    properties: { name: "Đường thử nghiệm", highway: "residential" },
    source: source("upstream-road-context"),
  };
  const tileIndex = {
    productKind: "world-tile-index",
    releaseId: "test-release",
    coordinateSystem: { origin },
    grid: { tileSizeM: 128 },
    tiles: [
      {
        id: "tile-west",
        grid: { eastingIndex: 1, northingIndex: 1 },
        featureIds: [building.id, road.id],
        coreFeatureIds: [building.id, road.id],
      },
      {
        id: "tile-east",
        grid: { eastingIndex: 2, northingIndex: 1 },
        featureIds: [building.id, road.id],
        coreFeatureIds: [building.id, road.id],
      },
    ],
  };

  const input = {
    releaseId: "test-release",
    origin,
    features: [road, building],
    tileIndex,
  };
  const first = createBuildingPresentationTileDocuments(input);
  const second = createBuildingPresentationTileDocuments(input);

  assert.deepEqual(first, second);
  assert.equal(first.ownershipRule, BUILDING_PRESENTATION_OWNERSHIP_RULE);
  assert.equal(first.canonicalBuildingCount, 1);
  assert.equal(first.placementCount, 1);
  assert.equal(first.tilePlacementReferenceCount, 2);
  assert.equal(first.documents.length, 2);
  assert.deepEqual(
    first.documents.map(({ featureCount, placementCount }) => ({
      featureCount,
      placementCount,
    })),
    [
      { featureCount: 1, placementCount: 1 },
      { featureCount: 1, placementCount: 1 },
    ],
  );
  assert.deepEqual(
    first.documents[0].document.placements,
    first.documents[1].document.placements,
  );
  const presentationCollision =
    createBuildingPresentationCollisionFootprints(first);
  assert.equal(presentationCollision.length, 1);
  assert.equal(presentationCollision[0].id, building.id);
  assert.equal(
    presentationCollision[0].footprints.length,
    1,
    "duplicate boundary references must produce one gameplay-solid part",
  );
  const [footprint] = presentationCollision[0].footprints;
  assert.equal(footprint.length, 5);
  assert.deepEqual(footprint[0], footprint.at(-1));
  const placement = first.documents[0].document.placements[0];
  const bounds = registeredBounds(placement.assetId);
  const cos = Math.cos(placement.yawRad);
  const sin = Math.sin(placement.yawRad);
  const expectedCorners = [
    [bounds.min.x, bounds.min.z],
    [bounds.max.x, bounds.min.z],
    [bounds.max.x, bounds.max.z],
    [bounds.min.x, bounds.max.z],
  ].map(([x, z]) => ({
    x:
      placement.position.x +
      x * placement.uniformScale * cos +
      z * placement.uniformScale * sin,
    z:
      placement.position.z -
      x * placement.uniformScale * sin +
      z * placement.uniformScale * cos,
  }));
  assert.deepEqual(
    footprint,
    [...expectedCorners, { ...expectedCorners[0] }],
    "collision must use the exact renderer-compatible registered-bounds transform",
  );
  assert.ok(first.documents[0].document.placements[0].uniformScale >= 0.02);
  assert.equal(
    validateJsonSchema(
      BUILDING_PRESENTATION_TILE_SCHEMA,
      first.documents[0].document,
    ).valid,
    true,
  );
  const unknownAsset = structuredClone(first.documents[0].document);
  unknownAsset.placements[0].assetId = "unknown:building";
  assert.equal(
    validateJsonSchema(BUILDING_PRESENTATION_TILE_SCHEMA, unknownAsset).valid,
    false,
  );
  const extraProperty = structuredClone(first.documents[0].document);
  extraProperty.untrusted = true;
  assert.equal(
    validateJsonSchema(BUILDING_PRESENTATION_TILE_SCHEMA, extraProperty).valid,
    false,
  );
});

test("building presentation rejects duplicate IDs and missing tile ownership", async () => {
  const { createBuildingPresentationTileDocuments } =
    await import("../src/world/build/buildingPresentationTiles.mjs");
  const origin = {
    crs: "EPSG:32649",
    eastingM: 256,
    northingM: 256,
  };
  const building = {
    id: "duplicate-building",
    kind: "building",
    localGeometry: [
      { x: 2, z: 2 },
      { x: 4, z: 2 },
      { x: 4, z: 4 },
      { x: 2, z: 4 },
    ],
    properties: { heightM: 6.4 },
    source: source("duplicate-source"),
  };
  const tileIndex = {
    productKind: "world-tile-index",
    releaseId: "test-release",
    coordinateSystem: { origin },
    grid: { tileSizeM: 128 },
    tiles: [
      {
        id: "owning-tile",
        grid: { eastingIndex: 2, northingIndex: 1 },
        featureIds: [building.id],
        coreFeatureIds: [building.id],
      },
    ],
  };

  assert.throws(
    () =>
      createBuildingPresentationTileDocuments({
        releaseId: "test-release",
        origin,
        features: [building, building],
        tileIndex,
      }),
    /Duplicate canonical building presentation ID/,
  );
  assert.throws(
    () =>
      createBuildingPresentationTileDocuments({
        releaseId: "test-release",
        origin,
        features: [building],
        tileIndex: {
          ...tileIndex,
          tiles: [
            {
              id: "unrelated-tile",
              grid: { eastingIndex: 9, northingIndex: 9 },
              featureIds: [],
              coreFeatureIds: [],
            },
          ],
        },
      }),
    /has no owning render tile/,
  );
});
