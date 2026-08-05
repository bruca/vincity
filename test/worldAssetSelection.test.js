const test = require("node:test");
const assert = require("node:assert/strict");

function building(id, x, heightM = 9.6) {
  return {
    id,
    kind: "building",
    localGeometry: [
      { x, z: 0 },
      { x: x + 10, z: 0 },
      { x: x + 10, z: 10 },
      { x, z: 10 },
      { x, z: 0 },
    ],
    properties: { name: "Nhà mẫu", building: "yes", heightM },
    source: {
      registrySourceId: "osm-fixture",
      featureId: `way/${id}`,
      confidence: "sourced",
    },
  };
}

test("semantic picking returns the nearest stable source feature", async () => {
  const { selectWorldAssetFromRay } =
    await import("../src/client/worldAssetSelection.mjs");
  const selected = selectWorldAssetFromRay(
    [building("far", 20), building("near", 0)],
    {
      origin: { x: 5, y: 40, z: 5 },
      direction: { x: 0, y: -1, z: 0 },
    },
  );
  assert.deepEqual(selected, {
    schemaVersion: 2,
    featureId: "near",
    kind: "building",
    targetFeatureId: "near",
    targetKind: "building",
    name: "Nhà mẫu",
    nameEn: null,
    nameBasis: "source-feature-name",
    category: "yes",
    placeAnchors: [],
    mockProfile: null,
    visualProfile: null,
    observationSource: {
      registrySourceId: "osm-fixture",
      featureId: "way/near",
      confidence: "sourced",
      pipeline: null,
    },
    buildingMassingSource: {
      registrySourceId: "osm-fixture",
      featureId: "way/near",
      confidence: "sourced",
      pipeline: null,
    },
  });
});

test("semantic picking supports point assets and safely misses invalid rays", async () => {
  const { selectWorldAssetFromRay, WORLD_ASSET_SELECTION } =
    await import("../src/client/worldAssetSelection.mjs");
  const tree = {
    id: "tree-1",
    kind: "tree",
    localGeometry: { x: 4, z: -3 },
    properties: { name: null, category: "tree" },
    source: {},
  };
  assert.equal(
    selectWorldAssetFromRay([tree], {
      origin: { x: 4, y: 20, z: -3 },
      direction: { x: 0, y: -1, z: 0 },
    }).featureId,
    "tree-1",
  );
  assert.equal(selectWorldAssetFromRay([tree], null), null);
  assert.equal(
    selectWorldAssetFromRay([tree], {
      origin: { x: 4, y: 20, z: -3 },
      direction: { x: 0, y: 0, z: 0 },
    }),
    null,
  );
  assert.deepEqual(WORLD_ASSET_SELECTION.kinds, [
    "building",
    "green-space",
    "place",
    "tree",
  ]);
});

test("an unnamed host building stays neutral while a place resolves to that building", async () => {
  const { describeWorldAsset, selectWorldAssetFromRay } =
    await import("../src/client/worldAssetSelection.mjs");
  const feature = building("cafe-building", 0);
  feature.properties.name = null;
  feature.mockProfile = {
    placeAnchors: [
      {
        featureId: "cafe-place",
        name: "Cà phê Mẫu",
        nameEn: "Sample Cafe",
        category: "amenity:cafe",
        relationship: "source-place-anchor-within-footprint",
      },
    ],
  };
  feature.visualProfile = {
    styleFamily: "compact-low-poly-city-builder",
    formArchetype: "rowhouse",
    metricContract: { metresPerRenderUnit: 1 },
  };
  const place = {
    id: "cafe-place",
    kind: "place",
    localGeometry: { x: 5, z: 5 },
    properties: {
      name: "Cà phê Mẫu",
      nameEn: "Sample Cafe",
      category: "amenity:cafe",
    },
    source: {
      registrySourceId: "osm-fixture",
      featureId: "node/cafe-place",
      confidence: "sourced",
    },
  };
  const selected = selectWorldAssetFromRay([feature, place], {
    origin: { x: 5, y: 40, z: 5 },
    direction: { x: 0, y: -1, z: 0 },
  });
  assert.equal(selected.featureId, "cafe-building");
  assert.equal(selected.name, null);
  assert.equal(selected.nameBasis, "unnamed");
  assert.equal(
    selected.placeAnchors[0].relationship,
    "source-place-anchor-within-footprint",
  );

  const placeSelection = describeWorldAsset([feature, place], "cafe-place");
  assert.equal(placeSelection.featureId, "cafe-place");
  assert.equal(placeSelection.name, "Cà phê Mẫu");
  assert.equal(placeSelection.targetFeatureId, "cafe-building");
  assert.equal(placeSelection.targetKind, "building");
  assert.equal(placeSelection.observationSource.featureId, "node/cafe-place");
  assert.equal(
    placeSelection.buildingMassingSource.featureId,
    "way/cafe-building",
  );
  assert.equal(placeSelection.mockProfile.massing, undefined);
  assert.equal(
    placeSelection.visualProfile.styleFamily,
    "compact-low-poly-city-builder",
  );
});
