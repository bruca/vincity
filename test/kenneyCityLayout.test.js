"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

let KENNEY_BUILDING_ASSET_IDS;
let KENNEY_BEACHFRONT_FOCUS_WEIGHT;
let KENNEY_BUILDING_COMPOUND_AREA_TIERS_M2;
let KENNEY_BUILDING_COMPOUND_MAX_HEIGHT_M;
let KENNEY_CITY_ASSET_BOUNDS;
let KENNEY_COASTAL_CORRIDOR_MAX_DISTANCE_M;
let KENNEY_COASTAL_PALM_ASSET_IDS;
let KENNEY_COASTAL_SCENERY_ASSET_IDS;
let KENNEY_COMMERCIAL_ASSET_IDS;
let KENNEY_DIORAMA_SURFACE_RADIUS_CELLS;
let KENNEY_DIORAMA_SURFACE_TOP_Y_M;
let KENNEY_INDUSTRIAL_ASSET_IDS;
let KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M;
let KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE;
let KENNEY_MODULAR_BUILDING_ASSET_IDS;
let KENNEY_MODULAR_HOUSE_ASSET_IDS;
let KENNEY_MODULAR_TOWER_ASSET_IDS;
let KENNEY_MOUNTAIN_SCENERY_ASSET_IDS;
let KENNEY_ROAD_FURNITURE_ASSET_IDS;
let KENNEY_SUBURBAN_ASSET_IDS;
let KENNEY_TREE_ASSET_IDS;
let KENNEY_VISUAL_GRID_CELL_M;
let createKenneyCityLayout;
let createKenneySceneryInstances;
let selectKenneyOverviewFocus;

test.before(async () => {
  ({
    KENNEY_BEACHFRONT_FOCUS_WEIGHT,
    KENNEY_BUILDING_ASSET_IDS,
    KENNEY_BUILDING_COMPOUND_AREA_TIERS_M2,
    KENNEY_BUILDING_COMPOUND_MAX_HEIGHT_M,
    KENNEY_CITY_ASSET_BOUNDS,
    KENNEY_COASTAL_CORRIDOR_MAX_DISTANCE_M,
    KENNEY_COASTAL_PALM_ASSET_IDS,
    KENNEY_COASTAL_SCENERY_ASSET_IDS,
    KENNEY_COMMERCIAL_ASSET_IDS,
    KENNEY_DIORAMA_SURFACE_RADIUS_CELLS,
    KENNEY_DIORAMA_SURFACE_TOP_Y_M,
    KENNEY_INDUSTRIAL_ASSET_IDS,
    KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M,
    KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE,
    KENNEY_MODULAR_BUILDING_ASSET_IDS,
    KENNEY_MODULAR_HOUSE_ASSET_IDS,
    KENNEY_MODULAR_TOWER_ASSET_IDS,
    KENNEY_MOUNTAIN_SCENERY_ASSET_IDS,
    KENNEY_ROAD_FURNITURE_ASSET_IDS,
    KENNEY_SUBURBAN_ASSET_IDS,
    KENNEY_TREE_ASSET_IDS,
    KENNEY_VISUAL_GRID_CELL_M,
    createKenneyCityLayout,
    createKenneySceneryInstances,
    selectKenneyOverviewFocus,
  } = await import("../src/client/kenneyCityLayout.mjs"));
});

function rectangle({ centerX, centerZ, depth, rotationRad = 0, width }) {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const corners = [
    [-width / 2, -depth / 2],
    [width / 2, -depth / 2],
    [width / 2, depth / 2],
    [-width / 2, depth / 2],
  ].map(([x, z]) => ({
    x: centerX + x * cos - z * sin,
    y: 0,
    z: centerZ + x * sin + z * cos,
  }));
  return [...corners, { ...corners[0] }];
}

function building(id, geometry, heightM, properties = {}) {
  return {
    id,
    kind: "building",
    localGeometry: geometry,
    properties: { building: "yes", heightM, ...properties },
    mockProfile: {
      massing: {
        heightM,
      },
    },
  };
}

function greenSpace(id, geometry, properties = {}) {
  return {
    id,
    kind: "green-space",
    localGeometry: geometry,
    properties: { category: "green-space", ...properties },
  };
}

function beach(id, geometry, properties = {}) {
  return {
    id,
    kind: "beach",
    localGeometry: geometry,
    properties: { category: "beach", surface: "sand", ...properties },
  };
}

function road(id, points, properties = {}) {
  return {
    id,
    kind: "road",
    localGeometry: points.map(([x, z]) => ({ x, y: 0, z })),
    properties: { highway: "residential", widthM: 7, ...properties },
  };
}

function pointInPolygon(point, closedRing) {
  const ring = closedRing.slice(0, -1);
  let inside = false;
  for (
    let current = 0, previous = ring.length - 1;
    current < ring.length;
    previous = current++
  ) {
    const first = ring[previous];
    const second = ring[current];
    const cross =
      (second.x - first.x) * (point.z - first.z) -
      (second.z - first.z) * (point.x - first.x);
    const onSegment =
      Math.abs(cross) < 1e-5 &&
      point.x >= Math.min(first.x, second.x) - 1e-5 &&
      point.x <= Math.max(first.x, second.x) + 1e-5 &&
      point.z >= Math.min(first.z, second.z) - 1e-5 &&
      point.z <= Math.max(first.z, second.z) + 1e-5;
    if (onSegment) return true;
    const crossesRay =
      first.z > point.z !== second.z > point.z &&
      point.x <
        ((second.x - first.x) * (point.z - first.z)) / (second.z - first.z) +
          first.x;
    if (crossesRay) inside = !inside;
  }
  return inside;
}

function instanceFootprint(instance, assetBounds = KENNEY_CITY_ASSET_BOUNDS) {
  const bounds = assetBounds[instance.assetId];
  const corners = [
    [bounds.min.x, bounds.min.z],
    [bounds.max.x, bounds.min.z],
    [bounds.max.x, bounds.max.z],
    [bounds.min.x, bounds.max.z],
  ];
  const cos = Math.cos(instance.yawRad);
  const sin = Math.sin(instance.yawRad);
  return corners.map(([x, z]) => ({
    x:
      instance.position.x +
      x * instance.uniformScale * cos +
      z * instance.uniformScale * sin,
    z:
      instance.position.z -
      x * instance.uniformScale * sin +
      z * instance.uniformScale * cos,
  }));
}

function convexPolygonsOverlap(left, right) {
  const axes = [left, right].flatMap((polygon) =>
    polygon.map((point, index) => {
      const next = polygon[(index + 1) % polygon.length];
      return { x: -(next.z - point.z), z: next.x - point.x };
    }),
  );
  return axes.every((axis) => {
    const leftProjection = left.map(
      (point) => point.x * axis.x + point.z * axis.z,
    );
    const rightProjection = right.map(
      (point) => point.x * axis.x + point.z * axis.z,
    );
    return (
      Math.min(Math.max(...leftProjection), Math.max(...rightProjection)) -
        Math.max(Math.min(...leftProjection), Math.min(...rightProjection)) >
      1e-5
    );
  });
}

function expansionAssetBounds() {
  const assetBounds = { ...KENNEY_CITY_ASSET_BOUNDS };
  for (const assetId of [
    ...KENNEY_COMMERCIAL_ASSET_IDS,
    ...KENNEY_INDUSTRIAL_ASSET_IDS,
    ...KENNEY_SUBURBAN_ASSET_IDS,
    ...KENNEY_MODULAR_BUILDING_ASSET_IDS,
  ]) {
    assetBounds[assetId] = {
      kind: "building",
      min: { x: -0.5, y: 0, z: -0.5 },
      max: { x: 0.5, y: 2.5, z: 0.5 },
    };
  }
  for (const assetId of KENNEY_COASTAL_PALM_ASSET_IDS) {
    assetBounds[assetId] = {
      kind: "tree-cluster",
      min: { x: -0.52, y: -0.05, z: -0.52 },
      max: { x: 0.52, y: 1.31, z: 0.52 },
    };
  }
  Object.assign(assetBounds, {
    "nature:platform-beach": {
      kind: "coastal-scenery-template",
      min: { x: -0.445000023, y: -0.05, z: -0.3539196 },
      max: { x: 0.4481971, y: 0.0324999958, z: 0.369999975 },
    },
    "nature:rock-large-a": {
      kind: "coastal-scenery-template",
      min: { x: -0.392453343, y: -0.050000000000000294, z: -0.5077307 },
      max: { x: 0.392453343, y: 0.20977596600000004, z: 0.5077307 },
    },
    "nature:rock-large-b": {
      kind: "coastal-scenery-template",
      min: { x: -0.383357555, y: -0.05000000000000059, z: -0.5077307 },
      max: { x: 0.383357555, y: 0.38025400000000004, z: 0.5077307 },
    },
    "nature:cliff-block-slope-rock": {
      kind: "terrain-scenery-template",
      min: { x: -0.599999964, y: -0.050000005021570273, z: -0.5 },
      max: { x: 0.6, y: 0.95, z: 0.5 },
    },
    "nature:cliff-large-rock": {
      kind: "terrain-scenery-template",
      min: { x: -0.5, y: -0.05, z: 0.0814999938 },
      max: { x: 0.5, y: 0.95, z: 0.5 },
    },
    "nature:cliff-top-rock": {
      kind: "terrain-scenery-template",
      min: { x: -0.5, y: -0.05000000000000018, z: 0.231499985 },
      max: { x: 0.5, y: 0.95, z: 0.5 },
    },
    "nature:rock-tall-a": {
      kind: "terrain-scenery-template",
      min: { x: -0.491534442, y: -0.05, z: -0.3416054 },
      max: { x: 0.491534442, y: 0.9459259, z: 0.3416054 },
    },
    "nature:rock-tall-b": {
      kind: "terrain-scenery-template",
      min: { x: -0.382394224, y: -0.050000000000000544, z: -0.3850187 },
      max: { x: 0.382394224, y: 0.8337796, z: 0.3850187 },
    },
  });
  for (const assetId of KENNEY_ROAD_FURNITURE_ASSET_IDS) {
    assetBounds[assetId] = {
      kind: "street-furniture",
      min: { x: -0.025, y: 0, z: -0.2 },
      max: { x: 0.025, y: 0.675, z: 0.025 },
    };
  }
  return assetBounds;
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("layout deterministically binds only exact building and tree asset IDs", () => {
  const buildingGeometry = rectangle({
    centerX: 10,
    centerZ: -5,
    depth: 18,
    rotationRad: 0.37,
    width: 32,
  });
  const greenGeometry = rectangle({
    centerX: 55,
    centerZ: 12,
    depth: 30,
    rotationRad: -0.21,
    width: 42,
  });
  const features = [
    building("building-main", buildingGeometry, 18),
    greenSpace("green-main", greenGeometry),
    road("road-main", [
      [-100, 0],
      [100, 0],
    ]),
    { id: "place-main", kind: "place", localGeometry: { x: 1, y: 0, z: 1 } },
  ];

  const first = createKenneyCityLayout({ features });
  const second = createKenneyCityLayout({ features: [...features].reverse() });

  assert.deepEqual(first, second);
  assert.ok(first.length > 2);
  assert.ok(first.some(({ kind }) => kind === "building"));
  assert.ok(first.some(({ kind }) => kind === "tree-cluster"));
  const allowedAssets = new Set([
    ...KENNEY_BUILDING_ASSET_IDS,
    ...KENNEY_TREE_ASSET_IDS,
    "grass",
    "pavement",
    "pavement-fountain",
  ]);
  for (const instance of first) {
    assert.deepEqual(Object.keys(instance).sort(), [
      "assetId",
      "featureId",
      "instanceId",
      "kind",
      "position",
      "uniformScale",
      "yawRad",
    ]);
    assert.ok(allowedAssets.has(instance.assetId));
    assert.ok(!instance.assetId.includes("road"));
    assert.ok(!instance.assetId.includes("fountain"));
    assert.ok(Number.isFinite(instance.position.x));
    assert.ok(Number.isFinite(instance.position.y));
    assert.ok(Number.isFinite(instance.position.z));
    assert.ok(Number.isFinite(instance.yawRad));
    assert.ok(instance.uniformScale > 0);
    assert.ok(
      instance.uniformScale <=
        (instance.kind === "building"
          ? KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M
          : KENNEY_VISUAL_GRID_CELL_M),
    );
  }
});

test("each ground-level native footprint stays inside its source polygon", () => {
  const narrowTower = building(
    "building-narrow-tower",
    rectangle({
      centerX: -20,
      centerZ: 8,
      depth: 9,
      rotationRad: 0.63,
      width: 8,
    }),
    60,
  );
  const park = greenSpace(
    "green-park",
    rectangle({
      centerX: 25,
      centerZ: 30,
      depth: 24,
      rotationRad: -0.42,
      width: 52,
    }),
  );
  const largeLowRise = building(
    "building-large-low-rise",
    rectangle({ centerX: 90, centerZ: 10, depth: 50, width: 80 }),
    12,
    { building: "garage" },
  );
  const featureById = new Map([
    [narrowTower.id, narrowTower],
    [largeLowRise.id, largeLowRise],
    [park.id, park],
  ]);
  const layout = createKenneyCityLayout({
    features: [narrowTower, largeLowRise, park],
  });

  assert.ok(layout.length > 1);
  assert.equal(
    layout.every(
      ({ position }) =>
        Number.isFinite(position.y) &&
        position.y <= 0.08 &&
        position.y >= -0.64,
    ),
    true,
  );
  for (const instance of layout) {
    if (!new Set(["building", "tree-cluster"]).has(instance.kind)) continue;
    const source = featureById.get(instance.featureId);
    assert.ok(source);
    for (const corner of instanceFootprint(instance)) {
      assert.equal(
        pointInPolygon(corner, source.localGeometry),
        true,
        `${instance.instanceId} escaped its canonical source footprint`,
      );
    }
  }
});

test("layout preserves frozen input and returns deeply frozen descriptors", () => {
  const features = deepFreeze([
    building(
      "building-frozen",
      rectangle({ centerX: 0, centerZ: 0, depth: 20, width: 24 }),
      9.6,
    ),
    greenSpace(
      "green-frozen",
      rectangle({ centerX: 40, centerZ: 0, depth: 20, width: 24 }),
    ),
  ]);
  const before = JSON.stringify(features);
  const layout = createKenneyCityLayout({ features });

  assert.equal(JSON.stringify(features), before);
  assert.equal(Object.isFrozen(layout), true);
  assert.ok(layout.every((instance) => Object.isFrozen(instance)));
  assert.ok(layout.every((instance) => Object.isFrozen(instance.position)));
  assert.throws(() => layout.push({}), TypeError);
  assert.throws(() => {
    layout[0].position.x = 999;
  }, TypeError);
});

test("global cap is exact and round-robin selection does not starve green space", () => {
  const layout = createKenneyCityLayout({
    features: [
      building(
        "a-building",
        rectangle({ centerX: 0, centerZ: 0, depth: 40, width: 60 }),
        30,
      ),
      greenSpace(
        "b-green",
        rectangle({ centerX: 80, centerZ: 0, depth: 40, width: 60 }),
      ),
    ],
    maxInstances: 2,
  });

  assert.equal(layout.length, 2);
  assert.deepEqual(
    new Set(layout.map(({ kind }) => kind)),
    new Set(["building", "tree-cluster"]),
  );
});

test("each large source building uses one coherent, compact miniature model", () => {
  const source = building(
    "building-large",
    rectangle({ centerX: 0, centerZ: 0, depth: 120, width: 160 }),
    120,
  );
  const instances = createKenneyCityLayout({ features: [source] });
  const buildings = instances.filter(({ kind }) => kind === "building");

  assert.equal(buildings.length, 1);
  assert.equal(
    buildings.every(
      ({ position, uniformScale }) =>
        position.y === -0.64 &&
        uniformScale === KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M,
    ),
    true,
  );
  assert.equal(new Set(buildings.map(({ assetId }) => assetId)).size, 1);
});

test("level and height classes choose coherent houses while garages require an explicit tag", () => {
  const footprint = rectangle({
    centerX: 0,
    centerZ: 0,
    depth: 24,
    width: 24,
  });
  const layout = createKenneyCityLayout({
    features: [
      building("building-low", footprint, 4, { buildingLevels: 1 }),
      building(
        "building-tall",
        rectangle({ centerX: 40, centerZ: 0, depth: 24, width: 24 }),
        40,
        { buildingLevels: 8 },
      ),
      building(
        "building-explicit-garage",
        rectangle({ centerX: 80, centerZ: 0, depth: 24, width: 24 }),
        4,
        { building: "garage", buildingLevels: 1 },
      ),
    ],
  });

  assert.ok(layout.length >= 3);
  assert.equal(
    layout.every(
      ({ kind, uniformScale }) =>
        kind !== "building" ||
        uniformScale === KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M,
    ),
    true,
  );
  const assetsByFeature = new Map();
  for (const instance of layout) {
    const assets = assetsByFeature.get(instance.featureId) ?? new Set();
    assets.add(instance.assetId);
    assetsByFeature.set(instance.featureId, assets);
  }
  const lowAssets = [...assetsByFeature.get("building-low")];
  assert.equal(lowAssets.length, 1);
  assert.equal(
    ["building-small-a", "building-small-d"].includes(lowAssets[0]),
    true,
  );
  assert.equal(
    [...assetsByFeature.get("building-tall")].every((assetId) =>
      ["building-small-b", "building-small-c"].includes(assetId),
    ),
    true,
  );
  assert.deepEqual(
    [...assetsByFeature.get("building-explicit-garage")],
    ["building-garage"],
  );
  assert.equal(
    [...assetsByFeature.entries()].every(([, assets]) => assets.size === 1),
    true,
  );
});

test("qualified expansion assets follow source semantics without making generic buildings industrial", () => {
  const assetBounds = expansionAssetBounds();
  const features = [
    building(
      "house-low",
      rectangle({ centerX: -80, centerZ: 0, depth: 24, width: 24 }),
      6.4,
      { building: "house", buildingLevels: 2 },
    ),
    building(
      "hotel-low",
      rectangle({ centerX: -40, centerZ: 0, depth: 24, width: 24 }),
      9.6,
      {
        building: "hotel",
        buildingLevels: 3,
        category: "tourism:hotel",
      },
    ),
    building(
      "office-mid",
      rectangle({ centerX: 0, centerZ: 0, depth: 30, width: 30 }),
      22.4,
      { building: "office", buildingLevels: 7 },
    ),
    building(
      "generic-highrise",
      rectangle({ centerX: 40, centerZ: 0, depth: 30, width: 30 }),
      35.2,
      { building: "yes", buildingLevels: 11 },
    ),
    building(
      "hotel-tower",
      rectangle({ centerX: 80, centerZ: 0, depth: 30, width: 30 }),
      70.4,
      { building: "hotel", buildingLevels: 22 },
    ),
    building(
      "warehouse",
      rectangle({ centerX: 120, centerZ: 0, depth: 32, width: 40 }),
      9.6,
      { building: "warehouse" },
    ),
    building(
      "generic-lowrise",
      rectangle({ centerX: 160, centerZ: 0, depth: 24, width: 24 }),
      9.6,
      { building: "yes", buildingLevels: 3 },
    ),
  ];
  const byFeature = new Map(
    createKenneyCityLayout({ features, assetBounds })
      .filter(({ kind }) => kind === "building")
      .map((instance) => [instance.featureId, instance.assetId]),
  );

  assert.ok(KENNEY_SUBURBAN_ASSET_IDS.includes(byFeature.get("house-low")));
  assert.ok(KENNEY_COMMERCIAL_ASSET_IDS.includes(byFeature.get("hotel-low")));
  assert.ok(KENNEY_COMMERCIAL_ASSET_IDS.includes(byFeature.get("office-mid")));
  assert.ok(
    byFeature
      .get("hotel-tower")
      .startsWith("commercial:commercial-building-skyscraper-"),
  );
  assert.ok(
    KENNEY_MODULAR_TOWER_ASSET_IDS.includes(byFeature.get("generic-highrise")),
  );
  assert.ok(KENNEY_INDUSTRIAL_ASSET_IDS.includes(byFeature.get("warehouse")));
  assert.ok(
    [
      ...KENNEY_BUILDING_ASSET_IDS,
      ...KENNEY_SUBURBAN_ASSET_IDS,
      ...KENNEY_MODULAR_BUILDING_ASSET_IDS,
    ].includes(byFeature.get("generic-lowrise")),
  );
  assert.equal(
    KENNEY_MODULAR_TOWER_ASSET_IDS.includes(byFeature.get("generic-lowrise")),
    false,
  );
  assert.equal(
    [...byFeature.entries()]
      .filter(([featureId]) => featureId !== "warehouse")
      .some(([, assetId]) => KENNEY_INDUSTRIAL_ASSET_IDS.includes(assetId)),
    false,
  );
});

test("unclassified low-rise envelopes get deterministic multi-kit silhouette variety", () => {
  const assetBounds = expansionAssetBounds();
  const features = Array.from({ length: 24 }, (_, index) =>
    building(
      `generic-lowrise-${index}`,
      rectangle({
        centerX: index * 30,
        centerZ: 0,
        depth: 24,
        width: 24,
      }),
      9.6,
      { building: "yes", buildingLevels: 3 },
    ),
  );
  const assetIds = createKenneyCityLayout({ features, assetBounds })
    .filter(({ kind }) => kind === "building")
    .map(({ assetId }) => assetId);

  assert.equal(assetIds.length, features.length);
  assert.equal(
    assetIds.some((assetId) => KENNEY_BUILDING_ASSET_IDS.includes(assetId)),
    true,
  );
  assert.equal(
    assetIds.some((assetId) => KENNEY_SUBURBAN_ASSET_IDS.includes(assetId)),
    true,
  );
  assert.equal(
    assetIds.some((assetId) =>
      KENNEY_MODULAR_HOUSE_ASSET_IDS.includes(assetId),
    ),
    true,
  );
  assert.equal(
    assetIds.some((assetId) => KENNEY_INDUSTRIAL_ASSET_IDS.includes(assetId)),
    false,
  );
});

test("each building compound varies compatible models under one canonical identity", () => {
  const source = building(
    "building-coherent",
    rectangle({ centerX: 0, centerZ: 0, depth: 80, width: 80 }),
    16,
    { buildingLevels: 5 },
  );
  const instances = createKenneyCityLayout({ features: [source] }).filter(
    ({ kind }) => kind === "building",
  );

  assert.equal(instances.length, KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE);
  assert.equal(
    new Set(instances.map(({ assetId }) => assetId)).size,
    KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE,
  );
  assert.deepEqual(
    new Set(instances.map(({ featureId }) => featureId)),
    new Set([source.id]),
  );
  assert.equal(
    instances.every(({ assetId }) => assetId !== "building-garage"),
    true,
  );
  for (const instance of instances) {
    assert.equal(
      instanceFootprint(instance).every((corner) =>
        pointInPolygon(corner, source.localGeometry),
      ),
      true,
    );
  }
  for (let left = 0; left < instances.length; left += 1) {
    for (let right = left + 1; right < instances.length; right += 1) {
      assert.equal(
        convexPolygonsOverlap(
          instanceFootprint(instances[left]),
          instanceFootprint(instances[right]),
        ),
        false,
      );
    }
  }
});

test("large low-rise compounds use deterministic area tiers without duplicating towers", () => {
  const tierCases = [
    { areaM2: 899, expected: 1 },
    { areaM2: 900, expected: 2 },
    { areaM2: 1_800, expected: 3 },
    { areaM2: 3_000, expected: 4 },
  ];
  const features = tierCases.map(({ areaM2 }, index) =>
    building(
      `building-tier-${index}`,
      rectangle({
        centerX: index * 140,
        centerZ: 0,
        depth: 20,
        width: areaM2 / 20,
      }),
      12,
      { building: "garage" },
    ),
  );
  const tall = building(
    "building-tall-single",
    rectangle({ centerX: 600, centerZ: 0, depth: 40, width: 100 }),
    KENNEY_BUILDING_COMPOUND_MAX_HEIGHT_M + 0.1,
    { building: "garage" },
  );
  const first = createKenneyCityLayout({ features: [...features, tall] });
  const second = createKenneyCityLayout({
    features: [tall, ...features].reverse(),
  });

  assert.deepEqual(first, second);
  assert.deepEqual(KENNEY_BUILDING_COMPOUND_AREA_TIERS_M2, [900, 1_800, 3_000]);
  assert.equal(KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE, 4);
  for (let index = 0; index < tierCases.length; index += 1) {
    const components = first.filter(
      ({ featureId, kind }) =>
        kind === "building" && featureId === `building-tier-${index}`,
    );
    assert.equal(components.length, tierCases[index].expected);
    for (let left = 0; left < components.length; left += 1) {
      for (let right = left + 1; right < components.length; right += 1) {
        assert.equal(
          convexPolygonsOverlap(
            instanceFootprint(components[left]),
            instanceFootprint(components[right]),
          ),
          false,
        );
      }
    }
  }
  assert.equal(
    first.filter(
      ({ featureId, kind }) => kind === "building" && featureId === tall.id,
    ).length,
    1,
  );

  const midHeightTower = building(
    "building-mid-height-tower",
    rectangle({ centerX: 0, centerZ: 180, depth: 80, width: 80 }),
    28,
    { buildingLevels: 8 },
  );
  const towerInstances = createKenneyCityLayout({
    features: [midHeightTower],
    assetBounds: expansionAssetBounds(),
  }).filter(
    ({ featureId, kind }) =>
      kind === "building" && featureId === midHeightTower.id,
  );
  assert.equal(towerInstances.length, 1);
  assert.equal(towerInstances[0].assetId.includes("tower"), true);
});

test("Nature palms stay on source green-space near Trần Phú while inland greenery stays Starter", () => {
  const assetBounds = expansionAssetBounds();
  const coastal = greenSpace(
    "green-coastal",
    rectangle({ centerX: 0, centerZ: 18, depth: 12, width: 72 }),
  );
  const inland = greenSpace(
    "green-inland",
    rectangle({ centerX: 0, centerZ: 80, depth: 20, width: 72 }),
    { name: "Trần Phú garden name is not road evidence" },
  );
  const tranPhu = road(
    "road-tran-phu",
    [
      [-70, 0],
      [70, 0],
    ],
    {
      highway: "primary",
      name: "Đường Trần Phú",
      nameEn: "Tran Phu",
      widthM: 14,
    },
  );
  const inlandRoad = road(
    "road-inland",
    [
      [-70, 80],
      [70, 80],
    ],
    { highway: "primary", name: "Nguyễn Thiện Thuật" },
  );
  const focus = building(
    "building-focus",
    rectangle({ centerX: 0, centerZ: 40, depth: 20, width: 20 }),
    9.6,
  );
  const features = [focus, coastal, inland, tranPhu, inlandRoad];
  const first = createKenneyCityLayout({ features, assetBounds });
  const second = createKenneyCityLayout({
    features: [...features].reverse(),
    assetBounds,
  });
  const treesByFeature = new Map();
  for (const instance of first.filter(({ kind }) => kind === "tree-cluster")) {
    const current = treesByFeature.get(instance.featureId) ?? [];
    current.push(instance);
    treesByFeature.set(instance.featureId, current);
  }

  assert.deepEqual(first, second);
  assert.ok(KENNEY_COASTAL_CORRIDOR_MAX_DISTANCE_M < 30);
  assert.ok(treesByFeature.get(coastal.id).length > 0);
  assert.equal(
    treesByFeature
      .get(coastal.id)
      .every(({ assetId }) => KENNEY_COASTAL_PALM_ASSET_IDS.includes(assetId)),
    true,
  );
  assert.ok(treesByFeature.get(inland.id).length > 0);
  assert.equal(
    treesByFeature
      .get(inland.id)
      .every(({ assetId }) => KENNEY_TREE_ASSET_IDS.includes(assetId)),
    true,
  );
  for (const source of [coastal, inland]) {
    for (const instance of treesByFeature.get(source.id)) {
      for (const corner of instanceFootprint(instance, assetBounds)) {
        assert.equal(
          pointInPolygon(corner, source.localGeometry),
          true,
          `${instance.instanceId} escaped its source green-space`,
        );
      }
    }
  }
});

test("source beach keeps sand visible and admits only bounded coastal palms", () => {
  const assetBounds = expansionAssetBounds();
  const sourceBeach = beach(
    "beach-nha-trang",
    rectangle({ centerX: 0, centerZ: 16, depth: 32, width: 64 }),
  );
  const tranPhu = road(
    "road-tran-phu",
    [
      [-70, 0],
      [70, 0],
    ],
    { highway: "primary", name: "Trần Phú", widthM: 14 },
  );
  const focus = building(
    "building-focus",
    rectangle({ centerX: 0, centerZ: 40, depth: 20, width: 20 }),
    9.6,
  );
  const layout = createKenneyCityLayout({
    features: [focus, sourceBeach, tranPhu],
    assetBounds,
  });
  const palms = layout.filter(
    ({ featureId, kind }) =>
      featureId === sourceBeach.id && kind === "tree-cluster",
  );
  assert.ok(palms.length > 0);
  assert.equal(
    palms.every(({ assetId }) =>
      KENNEY_COASTAL_PALM_ASSET_IDS.includes(assetId),
    ),
    true,
  );
  for (const palm of palms) {
    for (const corner of instanceFootprint(palm, assetBounds)) {
      assert.equal(pointInPolygon(corner, sourceBeach.localGeometry), true);
    }
  }
  assert.equal(
    layout.some(
      ({ kind, position }) =>
        kind === "surface" && position.x === 0 && position.z === 16,
    ),
    false,
  );
});

test("registered beach and mountain scenery stays cosmetic and deterministic", () => {
  const assetBounds = expansionAssetBounds();
  const sourceBeach = beach(
    "beach-east",
    rectangle({ centerX: 52, centerZ: 0, depth: 100, width: 16 }),
  );
  const downtown = building(
    "building-west",
    rectangle({ centerX: -70, centerZ: 0, depth: 28, width: 32 }),
    18,
  );
  const first = createKenneySceneryInstances(
    [sourceBeach, downtown],
    assetBounds,
  );
  const second = createKenneySceneryInstances(
    [downtown, sourceBeach],
    assetBounds,
  );
  const coastal = first.filter(({ kind }) => kind === "coastal-scenery");
  const mountains = first.filter(({ kind }) => kind === "mountain-scenery");

  assert.deepEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(coastal.length, KENNEY_COASTAL_SCENERY_ASSET_IDS.length);
  assert.equal(mountains.length, 9);
  assert.equal(
    coastal.every(
      ({ assetId, featureId }) =>
        KENNEY_COASTAL_SCENERY_ASSET_IDS.includes(assetId) &&
        featureId === sourceBeach.id,
    ),
    true,
  );
  for (const instance of coastal) {
    for (const corner of instanceFootprint(instance, assetBounds)) {
      assert.equal(pointInPolygon(corner, sourceBeach.localGeometry), true);
    }
  }
  assert.equal(
    mountains.every(
      ({ assetId, featureId, position }) =>
        KENNEY_MOUNTAIN_SCENERY_ASSET_IDS.includes(assetId) &&
        featureId === "presentation-only-mountain-context" &&
        position.x < 60,
    ),
    true,
  );
  assert.deepEqual(createKenneySceneryInstances([downtown], assetBounds), []);
  assert.deepEqual(createKenneySceneryInstances([sourceBeach], {}), []);
  assert.equal(
    createKenneyCityLayout({
      features: [sourceBeach, downtown],
      assetBounds,
      maxInstances: 1,
    })[0].kind,
    "coastal-scenery",
  );
});

test("qualified multi-pack instances resolve while canonical roads are never replaced by stock tiles", () => {
  const assetBounds = expansionAssetBounds();
  const features = [
    building(
      "house",
      rectangle({ centerX: -80, centerZ: 20, depth: 24, width: 24 }),
      6.4,
      { building: "detached", buildingLevels: 2 },
    ),
    building(
      "restaurant",
      rectangle({ centerX: -40, centerZ: 20, depth: 24, width: 24 }),
      9.6,
      { category: "amenity:restaurant", buildingLevels: 3 },
    ),
    building(
      "tower",
      rectangle({ centerX: 0, centerZ: 20, depth: 24, width: 24 }),
      28.8,
      { building: "yes", buildingLevels: 9 },
    ),
    building(
      "factory",
      rectangle({ centerX: 40, centerZ: 20, depth: 28, width: 32 }),
      9.6,
      { building: "factory" },
    ),
    greenSpace(
      "beach-green",
      rectangle({ centerX: 80, centerZ: 16, depth: 12, width: 40 }),
    ),
    road(
      "tran-phu-source-road",
      [
        [-100, 0],
        [110, 0],
      ],
      { highway: "primary", name: "Trần Phú", widthM: 14 },
    ),
  ];
  const layout = createKenneyCityLayout({ features, assetBounds });
  const furniture = layout.filter(({ kind }) => kind === "street-furniture");

  assert.ok(furniture.length > 0);
  assert.equal(
    furniture.every(
      ({ assetId, featureId }) =>
        KENNEY_ROAD_FURNITURE_ASSET_IDS.includes(assetId) &&
        featureId === "tran-phu-source-road",
    ),
    true,
  );
  assert.equal(
    layout.some(({ assetId }) => assetId.startsWith("roads:road-")),
    false,
  );
  assert.equal(
    layout.every(({ assetId }) => assetBounds[assetId] !== undefined),
    true,
  );
});

test("the detailed +Z façade faces the nearest source road", () => {
  const source = building(
    "building-road-facing",
    rectangle({ centerX: 0, centerZ: 0, depth: 16, width: 24 }),
    12,
    { buildingLevels: 4 },
  );
  const below = road("road-near", [
    [-40, -14],
    [40, -14],
  ]);
  const above = road("road-far", [
    [-40, 35],
    [40, 35],
  ]);

  const [instance] = createKenneyCityLayout({
    features: [above, source, below],
  });
  const facadeDirection = {
    x: Math.sin(instance.yawRad),
    z: Math.cos(instance.yawRad),
  };

  assert.ok(facadeDirection.z < -0.999);
  assert.ok(Math.abs(facadeDirection.x) < 1e-5);
  assert.deepEqual(
    createKenneyCityLayout({ features: [below, source, above] }),
    createKenneyCityLayout({ features: [above, source, below] }),
  );
});

test("malformed features fail closed and caller limits are validated", () => {
  assert.throws(
    () => createKenneyCityLayout({ features: null }),
    /features must be an array/,
  );
  assert.throws(
    () => createKenneyCityLayout({ features: [], maxInstances: -1 }),
    /maxInstances/,
  );
  assert.throws(
    () => createKenneyCityLayout({ features: [], maxInstances: 4_097 }),
    /maxInstances/,
  );
  assert.deepEqual(
    createKenneyCityLayout({
      features: [
        { id: "missing-height", kind: "building", localGeometry: [] },
        {
          id: "not-a-polygon",
          kind: "green-space",
          localGeometry: [{ x: 0, y: 0, z: 0 }],
        },
      ],
    }),
    [],
  );
  const empty = createKenneyCityLayout({ features: [], maxInstances: 0 });
  assert.deepEqual(empty, []);
  assert.equal(Object.isFrozen(empty), true);
});

test("the initial source-backed tabletop is a deterministic 25-cell square", () => {
  const source = building(
    "building-focus",
    rectangle({ centerX: 13, centerZ: -11, depth: 20, width: 20 }),
    12,
  );
  const fountain = {
    id: "fountain-focus",
    kind: "place",
    localGeometry: { x: 8, y: 0, z: -8 },
    properties: { category: "amenity:fountain" },
  };
  const first = createKenneyCityLayout({ features: [source, fountain] });
  const second = createKenneyCityLayout({
    features: [fountain, source],
  });
  const surface = first.filter(({ kind }) => kind === "surface");
  const landmark = first.filter(({ kind }) => kind === "landmark");
  const side = KENNEY_DIORAMA_SURFACE_RADIUS_CELLS * 2 + 1;

  assert.deepEqual(first, second);
  assert.deepEqual(selectKenneyOverviewFocus([source]), {
    x: 13,
    z: -11,
  });
  assert.equal(surface.length, side * side - 1);
  assert.deepEqual(
    landmark.map(({ assetId }) => assetId),
    ["pavement-fountain"],
  );
  assert.equal(
    surface.every(
      ({ position, uniformScale }) =>
        position.x % KENNEY_VISUAL_GRID_CELL_M === 0 &&
        position.z % KENNEY_VISUAL_GRID_CELL_M === 0 &&
        uniformScale === KENNEY_VISUAL_GRID_CELL_M &&
        Math.abs(
          position.y + 0.06 * uniformScale - KENNEY_DIORAMA_SURFACE_TOP_Y_M,
        ) < 1e-6,
    ),
    true,
  );
  assert.ok(KENNEY_DIORAMA_SURFACE_TOP_Y_M < 0.08);
});

test("streamed mode keeps building context for the tabletop while omitting duplicate building instances", () => {
  const source = building(
    "building-streamed-focus",
    rectangle({ centerX: 24, centerZ: -16, depth: 18, width: 18 }),
    9.6,
  );
  const layout = createKenneyCityLayout({
    features: [source],
    includeBuildingInstances: false,
  });

  assert.equal(
    layout.some(({ kind }) => kind === "building"),
    false,
  );
  assert.equal(
    layout.some(({ kind }) => kind === "surface"),
    true,
  );
  assert.deepEqual(selectKenneyOverviewFocus([source]), { x: 24, z: -16 });
  assert.throws(
    () =>
      createKenneyCityLayout({
        features: [source],
        includeBuildingInstances: "no",
      }),
    /must be a boolean/,
  );
});

test("the initial composition stays downtown while including the sourced Trần Phú edge", () => {
  const downtown = building(
    "building-downtown",
    rectangle({ centerX: 0, centerZ: 0, depth: 20, width: 20 }),
    9.6,
  );
  const tranPhu = road(
    "road-tran-phu-focus",
    [
      [100, -50],
      [100, 50],
    ],
    { highway: "primary", name: "Trần Phú", nameEn: "Tran Phu" },
  );

  assert.equal(KENNEY_BEACHFRONT_FOCUS_WEIGHT, 0.62);
  assert.deepEqual(selectKenneyOverviewFocus([downtown, tranPhu]), {
    x: 62,
    z: 0,
  });
  assert.deepEqual(
    selectKenneyOverviewFocus([tranPhu, downtown]),
    selectKenneyOverviewFocus([downtown, tranPhu]),
  );
});
