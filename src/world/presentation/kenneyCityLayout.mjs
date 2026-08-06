// @ts-check

// Renderer-neutral, deterministic presentation placement rules shared by the
// offline world builder and browser adapters. This module intentionally owns
// no Babylon, DOM, network, storage, or cloud objects.

const DEFAULT_MAX_INSTANCES = 1_024;
const MAX_SUPPORTED_INSTANCES = 4_096;
/** Maximum bounded Kenney building instances decoded for one streamed tile. */
export const KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE =
  MAX_SUPPORTED_INSTANCES;
/** Maximum cosmetic massing parts attached to one canonical building ID. */
export const KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE = 4;
/** Source-footprint areas that unlock the second, third, and fourth part. */
export const KENNEY_BUILDING_COMPOUND_AREA_TIERS_M2 = Object.freeze([
  900, 1_800, 3_000,
]);
/** Tall source buildings retain one coherent tower silhouette. */
export const KENNEY_BUILDING_COMPOUND_MAX_HEIGHT_M = 32;
const MAX_TREE_INSTANCES_PER_FEATURE = 12;
const MAX_STREETLIGHT_INSTANCES_PER_FEATURE = 2;
const MAX_COASTAL_SCENERY_INSTANCES = 12;
const MAX_COASTAL_SCENERY_PER_FEATURE = 3;
const MOUNTAIN_SCENERY_INSTANCES_PER_SIDE = 3;
const MIN_SCENIC_CONTEXT_SPAN_M = 120;
/** One upstream 1-unit grid cell represented in the miniature Nha Trang view. */
export const KENNEY_VISUAL_GRID_CELL_M = 8;
/**
 * Building art may occupy one-and-a-half cosmetic cells when its canonical
 * source envelope has room. Surface tiles, trees, and street furniture stay on
 * the original eight-metre grid; this larger building-only ceiling reduces the
 * false vacant-lot inset without moving or stretching source geography.
 */
export const KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M =
  KENNEY_VISUAL_GRID_CELL_M * 1.5;
/** Half-width of the source-backed tabletop dressing around the initial focus. */
export const KENNEY_DIORAMA_SURFACE_RADIUS_CELLS = 12;
/** Maximum source-geometry gap for beachfront palm presentation. */
export const KENNEY_COASTAL_CORRIDOR_MAX_DISTANCE_M = 24;
/** Keep the first tabletop view anchored in downtown while including its beach edge. */
export const KENNEY_BEACHFRONT_FOCUS_WEIGHT = 0.62;
const TARGET_TREE_TEMPLATE_SCALE_M = KENNEY_VISUAL_GRID_CELL_M;
const TARGET_STREETLIGHT_TEMPLATE_SCALE_M = KENNEY_VISUAL_GRID_CELL_M;
const MIN_TEMPLATE_SCALE_M = 0.35;
// A handful of source building slivers are smaller than the general prop
// floor. They remain canonical collision/geometry exceptions, but a complete
// prefab may still be uniformly reduced inside them instead of exposing the
// old façade shell in an otherwise asset-dressed tile.
const MIN_BUILDING_TEMPLATE_SCALE_M = 0.02;
const FIT_MARGIN = 0.94;
const GEOMETRY_EPSILON = 1e-7;
const CANONICAL_ROAD_SURFACE_Y_M = 0.08;
/**
 * Keep the overview-only tabletop safely below canonical road and sidewalk
 * products. Matching the asphalt elevation caused coplanar depth flicker.
 */
export const KENNEY_DIORAMA_SURFACE_TOP_Y_M = 0.02;
const STARTER_CELL_TOP_UNITS = 0.06;
const MIN_STREETLIGHT_ROAD_LENGTH_M = 12;
const TARGET_STREETLIGHT_SPACING_M = 52;
const STARTER_CELL_ASSET_IDS = new Set([
  "building-garage",
  "building-small-a",
  "building-small-b",
  "building-small-c",
  "building-small-d",
  "grass",
  "grass-trees",
  "grass-trees-tall",
  "pavement",
  "pavement-fountain",
]);
const DIORAMA_SURFACE_CELL_ASSET_IDS = new Set([
  "grass",
  "pavement",
  "pavement-fountain",
]);

/**
 * Native bounds come from the exact, pinned Starter Kit City Builder GLBs.
 * They are presentation metadata only and never replace source-derived geometry.
 */
export const KENNEY_CITY_ASSET_BOUNDS = deepFreeze({
  "building-garage": {
    kind: "building",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 0.550000011920929, z: 0.5 },
  },
  "building-small-a": {
    kind: "building",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 0.949999988079071, z: 0.5 },
  },
  "building-small-b": {
    kind: "building",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 1.626499891281128, z: 0.5 },
  },
  "building-small-c": {
    kind: "building",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 1.7500001192092896, z: 0.5 },
  },
  "building-small-d": {
    kind: "building",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 1, z: 0.5499999523162842 },
  },
  "grass-trees": {
    kind: "tree-cluster",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 0.6359213590621948, z: 0.5 },
  },
  "grass-trees-tall": {
    kind: "tree-cluster",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: {
      x: 0.571933925151825,
      y: 0.7596422433853149,
      z: 0.5061644315719604,
    },
  },
  grass: {
    kind: "surface",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 0.06000000238418579, z: 0.5 },
  },
  pavement: {
    kind: "surface",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 0.06000000238418579, z: 0.5 },
  },
  "pavement-fountain": {
    kind: "landmark",
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 0.5360000133514404, z: 0.5 },
  },
});

export const KENNEY_BUILDING_ASSET_IDS = Object.freeze([
  "building-garage",
  "building-small-a",
  "building-small-b",
  "building-small-c",
  "building-small-d",
]);

export const KENNEY_COMMERCIAL_ASSET_IDS = Object.freeze([
  "commercial:commercial-building-i",
  "commercial:commercial-building-j",
  "commercial:commercial-building-k",
  "commercial:commercial-building-l",
  "commercial:commercial-building-m",
  "commercial:commercial-building-n",
  "commercial:commercial-building-skyscraper-a",
  "commercial:commercial-building-skyscraper-c",
  "commercial:commercial-building-skyscraper-e",
]);

export const KENNEY_INDUSTRIAL_ASSET_IDS = Object.freeze([
  "industrial:industrial-building-a",
  "industrial:industrial-building-b",
  "industrial:industrial-building-c",
  "industrial:industrial-building-q",
  "industrial:industrial-building-r",
  "industrial:industrial-building-s",
  "industrial:industrial-building-t",
]);

export const KENNEY_SUBURBAN_ASSET_IDS = Object.freeze([
  "suburban:building-type-a",
  "suburban:building-type-e",
  "suburban:building-type-h",
  "suburban:building-type-l",
  "suburban:building-type-q",
  "suburban:building-type-u",
]);

export const KENNEY_MODULAR_HOUSE_ASSET_IDS = Object.freeze([
  "modular:building-sample-house-a",
  "modular:building-sample-house-b",
  "modular:building-sample-house-c",
]);

export const KENNEY_MODULAR_TOWER_ASSET_IDS = Object.freeze([
  "modular:building-sample-tower-a",
  "modular:building-sample-tower-b",
  "modular:building-sample-tower-c",
  "modular:building-sample-tower-d",
]);

export const KENNEY_MODULAR_BUILDING_ASSET_IDS = Object.freeze([
  ...KENNEY_MODULAR_HOUSE_ASSET_IDS,
  ...KENNEY_MODULAR_TOWER_ASSET_IDS,
]);

/** Every complete prefab family admitted for canonical building dressing. */
export const KENNEY_ALL_BUILDING_ASSET_IDS = Object.freeze([
  ...KENNEY_BUILDING_ASSET_IDS,
  ...KENNEY_COMMERCIAL_ASSET_IDS,
  ...KENNEY_INDUSTRIAL_ASSET_IDS,
  ...KENNEY_SUBURBAN_ASSET_IDS,
  ...KENNEY_MODULAR_BUILDING_ASSET_IDS,
]);

export const KENNEY_TREE_ASSET_IDS = Object.freeze([
  "grass-trees",
  "grass-trees-tall",
]);

export const KENNEY_COASTAL_PALM_ASSET_IDS = Object.freeze([
  "nature:tree-palm-short",
  "nature:tree-palm-tall",
]);

/** Source-bound beach dressing from the exact registered Nature Kit subset. */
export const KENNEY_COASTAL_SCENERY_ASSET_IDS = Object.freeze([
  "nature:platform-beach",
  "nature:rock-large-a",
  "nature:rock-large-b",
]);

/** Presentation-only terrain context; these IDs never establish elevation. */
export const KENNEY_MOUNTAIN_SCENERY_ASSET_IDS = Object.freeze([
  "nature:cliff-block-slope-rock",
  "nature:cliff-large-rock",
  "nature:cliff-top-rock",
  "nature:rock-tall-a",
  "nature:rock-tall-b",
]);

export const KENNEY_ROAD_FURNITURE_ASSET_IDS = Object.freeze([
  "roads:light-curved",
]);

/**
 * @typedef {{x: number, y?: number, z: number}} LocalPoint
 * @typedef {{id?: unknown, kind?: unknown, localGeometry?: unknown, properties?: unknown, mockProfile?: unknown}} SemanticFeature
 * @typedef {{id: string, index: number, isTranPhu: boolean, start: LocalPoint, end: LocalPoint}} RoadSegment
 * @typedef {{x: number, y: number, z: number}} FrozenPosition
 * @typedef {{instanceId: string, assetId: string, featureId: string, kind: "building" | "coastal-scenery" | "landmark" | "mountain-scenery" | "street-furniture" | "surface" | "tree-cluster", position: FrozenPosition, yawRad: number, uniformScale: number}} KenneyCityInstance
 */

/**
 * Derive bounded renderer-only Kenney template placements from canonical
 * semantic features. The function never replaces source roads with stock road
 * tiles. Canonical geometry, collision, height, names, and selection stay in
 * the semantic world products.
 *
 * @param {{features: readonly SemanticFeature[], maxInstances?: number, assetBounds?: Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>, includeBuildingInstances?: boolean}} options
 * @returns {readonly KenneyCityInstance[]}
 */
export function createKenneyCityLayout({
  features,
  maxInstances = DEFAULT_MAX_INSTANCES,
  assetBounds = KENNEY_CITY_ASSET_BOUNDS,
  includeBuildingInstances = true,
} = {}) {
  if (!Array.isArray(features)) {
    throw new TypeError("Kenney city layout features must be an array");
  }
  if (
    !Number.isSafeInteger(maxInstances) ||
    maxInstances < 0 ||
    maxInstances > MAX_SUPPORTED_INSTANCES
  ) {
    throw new RangeError(
      `Kenney city layout maxInstances must be an integer from 0 to ${MAX_SUPPORTED_INSTANCES}`,
    );
  }
  if (maxInstances === 0) {
    return Object.freeze([]);
  }
  if (!assetBounds || typeof assetBounds !== "object") {
    throw new TypeError("Kenney city asset bounds must be an object");
  }
  if (typeof includeBuildingInstances !== "boolean") {
    throw new TypeError(
      "Kenney city includeBuildingInstances must be a boolean",
    );
  }

  const uniqueFeatures = new Map();
  for (const feature of features) {
    if (
      feature &&
      typeof feature === "object" &&
      typeof feature.id === "string" &&
      feature.id.length > 0 &&
      !uniqueFeatures.has(feature.id)
    ) {
      uniqueFeatures.set(feature.id, feature);
    }
  }

  const orderedFeatures = [...uniqueFeatures.values()].sort(compareFeatures);
  const roadSegments = createRoadSegments(orderedFeatures);
  const groups = orderedFeatures
    .filter(
      (feature) => includeBuildingInstances || feature.kind !== "building",
    )
    .map((feature) =>
      createFeatureInstances(feature, roadSegments, assetBounds),
    )
    .filter((instances) => instances.length > 0);
  const surfaceInstances = createDioramaSurfaceInstances(orderedFeatures);
  if (surfaceInstances.length > 0) groups.push(surfaceInstances);
  // Registered coastal and terrain scenery is a bounded frame for the whole
  // composition, not one more high-volume feature group. Reserve its small
  // deterministic budget so a dense release cannot crowd every mountain out.
  const selected = [
    ...createKenneySceneryInstances(orderedFeatures, assetBounds).slice(
      0,
      maxInstances,
    ),
  ];

  for (let index = 0; selected.length < maxInstances; index += 1) {
    let added = false;
    for (const group of groups) {
      if (group[index] && selected.length < maxInstances) {
        selected.push(group[index]);
        added = true;
      }
    }
    if (!added) {
      break;
    }
  }

  return Object.freeze(selected);
}

/**
 * Fit only complete Kenney building models to one tile's canonical building
 * footprints. Road features are optional orientation context: they may turn a
 * façade toward a sourced corridor, but they never create stock road geometry.
 * Round-robin selection guarantees one model per fit-capable footprint before
 * adding compound parts to large envelopes.
 *
 * @param {{features: readonly SemanticFeature[], roadFeatures?: readonly SemanticFeature[], maxInstances?: number, assetBounds?: Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>}} options
 * @returns {readonly KenneyCityInstance[]}
 */
export function createKenneyBuildingLayout({
  features,
  roadFeatures = [],
  maxInstances = KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE,
  assetBounds = KENNEY_CITY_ASSET_BOUNDS,
} = {}) {
  if (!Array.isArray(features) || !Array.isArray(roadFeatures)) {
    throw new TypeError(
      "Kenney streamed building features and road context must be arrays",
    );
  }
  if (
    !Number.isSafeInteger(maxInstances) ||
    maxInstances < 0 ||
    maxInstances > MAX_SUPPORTED_INSTANCES
  ) {
    throw new RangeError(
      `Kenney streamed building maxInstances must be an integer from 0 to ${MAX_SUPPORTED_INSTANCES}`,
    );
  }
  if (!assetBounds || typeof assetBounds !== "object") {
    throw new TypeError("Kenney city asset bounds must be an object");
  }
  if (maxInstances === 0) return Object.freeze([]);

  const uniqueBuildings = new Map();
  for (const feature of features) {
    if (
      feature &&
      typeof feature === "object" &&
      feature.kind === "building" &&
      typeof feature.id === "string" &&
      feature.id.length > 0 &&
      !uniqueBuildings.has(feature.id)
    ) {
      uniqueBuildings.set(feature.id, feature);
    }
  }
  const uniqueRoads = new Map();
  for (const feature of roadFeatures) {
    if (
      feature &&
      typeof feature === "object" &&
      feature.kind === "road" &&
      typeof feature.id === "string" &&
      feature.id.length > 0 &&
      !uniqueRoads.has(feature.id)
    ) {
      uniqueRoads.set(feature.id, feature);
    }
  }

  const buildings = [...uniqueBuildings.values()].sort(compareFeatures);
  const roads = [...uniqueRoads.values()].sort(compareFeatures);
  const roadSegments = createRoadSegments(roads);
  const groups = buildings
    .map((feature) => {
      const ring = normalizeRing(feature.localGeometry);
      if (ring.length < 3 || polygonArea(ring) <= GEOMETRY_EPSILON) {
        return Object.freeze([]);
      }
      return createBuildingInstances(feature, ring, roadSegments, assetBounds);
    })
    .filter((instances) => instances.length > 0);
  /** @type {KenneyCityInstance[]} */
  const selected = [];
  for (let index = 0; selected.length < maxInstances; index += 1) {
    let added = false;
    for (const group of groups) {
      if (group[index] && selected.length < maxInstances) {
        selected.push(group[index]);
        added = true;
      }
    }
    if (!added) break;
  }
  return Object.freeze(selected);
}

/**
 * Derive registered Nature Kit scenery without changing canonical geometry.
 * Beach accents remain inside a source-backed beach polygon. Mountain models
 * are deliberately placed beyond the canonical envelope and are presentation
 * context only; the renderer marks them non-pickable, non-colliding, and not
 * geographic truth.
 *
 * @param {readonly SemanticFeature[]} features
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 * @returns {readonly KenneyCityInstance[]}
 */
export function createKenneySceneryInstances(features, assetBounds) {
  if (!Array.isArray(features)) {
    throw new TypeError("Kenney scenery features must be an array");
  }
  if (!assetBounds || typeof assetBounds !== "object") {
    throw new TypeError("Kenney scenery asset bounds must be an object");
  }

  const uniqueFeatures = new Map();
  for (const feature of features) {
    if (
      feature &&
      typeof feature === "object" &&
      typeof feature.id === "string" &&
      feature.id.length > 0 &&
      !uniqueFeatures.has(feature.id)
    ) {
      uniqueFeatures.set(feature.id, feature);
    }
  }
  const orderedFeatures = [...uniqueFeatures.values()].sort(compareFeatures);
  const beaches = orderedFeatures
    .filter(({ kind }) => kind === "beach")
    .map((feature) => ({ feature, ring: normalizeRing(feature.localGeometry) }))
    .filter(
      ({ ring }) => ring.length >= 3 && polygonArea(ring) > GEOMETRY_EPSILON,
    );
  const bounds = localFeatureBounds(orderedFeatures);
  if (beaches.length === 0 || !bounds) return Object.freeze([]);

  const coastalAssets = KENNEY_COASTAL_SCENERY_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const mountainAssets = KENNEY_MOUNTAIN_SCENERY_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const coastal = createCoastalSceneryInstances(
    beaches,
    coastalAssets,
    assetBounds,
  );
  const mountains = createMountainSceneryInstances({
    assetBounds,
    assetIds: mountainAssets,
    beaches,
    bounds,
  });
  return Object.freeze([...coastal, ...mountains]);
}

/**
 * @param {readonly {feature: SemanticFeature, ring: readonly LocalPoint[]}[]} beaches
 * @param {readonly string[]} assetIds
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 */
function createCoastalSceneryInstances(beaches, assetIds, assetBounds) {
  if (assetIds.length === 0) return Object.freeze([]);
  /** @type {KenneyCityInstance[]} */
  const instances = [];
  for (const { feature, ring } of beaches) {
    if (instances.length >= MAX_COASTAL_SCENERY_INSTANCES) break;
    const yawRad = footprintYaw(ring);
    const groundY = minimumGroundY(ring);
    const occupied = [];
    for (
      let slot = 0;
      slot < Math.min(MAX_COASTAL_SCENERY_PER_FEATURE, assetIds.length) &&
      instances.length < MAX_COASTAL_SCENERY_INSTANCES;
      slot += 1
    ) {
      const assetId = assetIds[slot];
      const asset = assetBounds[assetId];
      const horizontalSpan = Math.max(
        asset.max.x - asset.min.x,
        asset.max.z - asset.min.z,
      );
      const targetSpanM = assetId === "nature:platform-beach" ? 4.8 : 2.8;
      const best = findBestFootprintCenter(ring, asset, yawRad);
      const uniformScale = Math.min(
        targetSpanM / horizontalSpan,
        best.maxScale * FIT_MARGIN,
      );
      if (
        !Number.isFinite(uniformScale) ||
        uniformScale < MIN_TEMPLATE_SCALE_M
      ) {
        continue;
      }
      const footprintRadiusM =
        (Math.hypot(asset.max.x - asset.min.x, asset.max.z - asset.min.z) *
          uniformScale) /
        2;
      const centers = collectGridCenters({
        asset,
        center: best.center,
        limit: 24,
        ring,
        scale: uniformScale,
        spacingFactor: 1.35,
        yawRad,
      });
      const center = centers.find((candidate) =>
        occupied.every(
          ({ center: other, radiusM }) =>
            Math.hypot(candidate.x - other.x, candidate.z - other.z) >=
            footprintRadiusM + radiusM + 0.5,
        ),
      );
      if (!center) continue;
      occupied.push({ center, radiusM: footprintRadiusM });
      const position = rootPositionForCenter(
        center,
        asset,
        yawRad,
        uniformScale,
      );
      position.y = presentationGroundRootY(
        assetId,
        uniformScale,
        groundY,
        asset,
      );
      instances.push(
        freezeInstance({
          assetId,
          featureId: String(feature.id),
          instanceId: `${feature.id}::${assetId}::${slot}`,
          kind: "coastal-scenery",
          position,
          uniformScale,
          yawRad,
        }),
      );
    }
  }
  return Object.freeze(instances);
}

/**
 * @param {{assetBounds: Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>, assetIds: readonly string[], beaches: readonly {feature: SemanticFeature, ring: readonly LocalPoint[]}[], bounds: {minX: number, minZ: number, maxX: number, maxZ: number}}} options
 */
function createMountainSceneryInstances({
  assetBounds,
  assetIds,
  beaches,
  bounds,
}) {
  if (assetIds.length === 0) return Object.freeze([]);
  const beachCenter = averagePoint(beaches.flatMap(({ ring }) => ring));
  const seaSide = nearestBoundsSide(beachCenter, bounds);
  const sides = ["west", "east", "north", "south"].filter(
    (side) => side !== seaSide,
  );
  const spanX = Math.max(MIN_SCENIC_CONTEXT_SPAN_M, bounds.maxX - bounds.minX);
  const spanZ = Math.max(MIN_SCENIC_CONTEXT_SPAN_M, bounds.maxZ - bounds.minZ);
  const contextMinX = (bounds.minX + bounds.maxX - spanX) / 2;
  const contextMinZ = (bounds.minZ + bounds.maxZ - spanZ) / 2;
  /** @type {KenneyCityInstance[]} */
  const instances = [];

  for (const [sideIndex, side] of sides.entries()) {
    for (let slot = 0; slot < MOUNTAIN_SCENERY_INSTANCES_PER_SIDE; slot += 1) {
      const index = sideIndex * MOUNTAIN_SCENERY_INSTANCES_PER_SIDE + slot;
      const assetId = assetIds[index % assetIds.length];
      const asset = assetBounds[assetId];
      const nativeHeightM = asset.max.y - asset.min.y;
      const targetHeightM = 28 + ((index * 7 + 5) % 15);
      const uniformScale = targetHeightM / nativeHeightM;
      const yawRad = normalizeAngle(
        (sideIndex * Math.PI) / 2 + (slot - 1) * 0.18,
      );
      const halfExtentM =
        (Math.hypot(asset.max.x - asset.min.x, asset.max.z - asset.min.z) *
          uniformScale) /
        2;
      const outwardM = halfExtentM + 18;
      const progress = (slot + 0.5) / MOUNTAIN_SCENERY_INSTANCES_PER_SIDE;
      const center = {
        x:
          side === "west"
            ? bounds.minX - outwardM
            : side === "east"
              ? bounds.maxX + outwardM
              : contextMinX + spanX * progress,
        y: 0,
        z:
          side === "north"
            ? bounds.minZ - outwardM
            : side === "south"
              ? bounds.maxZ + outwardM
              : contextMinZ + spanZ * progress,
      };
      const position = rootPositionForCenter(
        center,
        asset,
        yawRad,
        uniformScale,
      );
      position.y = presentationGroundRootY(assetId, uniformScale, 0, asset);
      instances.push(
        freezeInstance({
          assetId,
          featureId: "presentation-only-mountain-context",
          instanceId: `presentation-only-mountain:${side}:${slot + 1}:${assetId}`,
          kind: "mountain-scenery",
          position,
          uniformScale,
          yawRad,
        }),
      );
    }
  }
  return Object.freeze(instances);
}

/** @param {readonly SemanticFeature[]} features */
function localFeatureBounds(features) {
  const points = features.flatMap((feature) =>
    localGeometryPoints(feature.localGeometry),
  );
  if (points.length === 0) return null;
  return points.reduce(
    (bounds, point) => ({
      minX: Math.min(bounds.minX, point.x),
      minZ: Math.min(bounds.minZ, point.z),
      maxX: Math.max(bounds.maxX, point.x),
      maxZ: Math.max(bounds.maxZ, point.z),
    }),
    { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity },
  );
}

/** @param {unknown} geometry @returns {LocalPoint[]} */
function localGeometryPoints(geometry) {
  if (Array.isArray(geometry)) return geometry.flatMap(localGeometryPoints);
  const point = normalizePoint(geometry);
  return point ? [point] : [];
}

/**
 * @param {LocalPoint} point
 * @param {{minX: number, minZ: number, maxX: number, maxZ: number}} bounds
 */
function nearestBoundsSide(point, bounds) {
  return [
    { side: "west", distance: Math.abs(point.x - bounds.minX) },
    { side: "east", distance: Math.abs(bounds.maxX - point.x) },
    { side: "north", distance: Math.abs(point.z - bounds.minZ) },
    { side: "south", distance: Math.abs(bounds.maxZ - point.z) },
  ].sort(
    (left, right) =>
      left.distance - right.distance || left.side.localeCompare(right.side),
  )[0].side;
}

/** @param {SemanticFeature} left @param {SemanticFeature} right */
function compareFeatures(left, right) {
  const leftId = String(left.id);
  const rightId = String(right.id);
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

/**
 * @param {SemanticFeature} feature
 * @param {readonly RoadSegment[]} roadSegments
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 * @returns {readonly KenneyCityInstance[]}
 */
function createFeatureInstances(feature, roadSegments, assetBounds) {
  if (feature.kind === "place") {
    return createLandmarkInstances(feature);
  }
  if (feature.kind === "road") {
    return createStreetlightInstances(feature, assetBounds);
  }
  if (
    feature.kind !== "building" &&
    feature.kind !== "green-space" &&
    feature.kind !== "beach"
  ) {
    return [];
  }
  const ring = normalizeRing(feature.localGeometry);
  if (ring.length < 3 || polygonArea(ring) <= GEOMETRY_EPSILON) {
    return [];
  }
  if (feature.kind === "building") {
    return createBuildingInstances(feature, ring, roadSegments, assetBounds);
  }
  return createTreeInstances(feature, ring, roadSegments, assetBounds);
}

/**
 * Select a deterministic, source-backed downtown focus. The densest mapped
 * building cluster is the anchor. When the pack also contains Trần Phú, the
 * focus moves only partway toward the nearest point on that sourced corridor
 * so the first miniature composition includes both downtown and its beach edge.
 * This is shared by the camera and tabletop surface.
 *
 * @param {readonly SemanticFeature[]} features
 * @returns {Readonly<{x: number, z: number}> | null}
 */
export function selectKenneyOverviewFocus(features) {
  if (!Array.isArray(features)) return null;
  const centers = features
    .filter(({ kind }) => kind === "building")
    .map((feature) => {
      const ring = normalizeRing(feature.localGeometry);
      if (ring.length < 3 || polygonArea(ring) <= GEOMETRY_EPSILON) return null;
      const center = polygonCentroid(ring);
      return { id: String(feature.id), x: center.x, z: center.z };
    })
    .filter(Boolean);
  if (centers.length === 0) return null;

  const neighborhoodRadiusM = (KENNEY_VISUAL_GRID_CELL_M * 30) / 2;
  const densest = centers
    .map((center) => {
      const neighbors = centers.filter(
        (candidate) =>
          Math.hypot(candidate.x - center.x, candidate.z - center.z) <=
          neighborhoodRadiusM,
      );
      return {
        center,
        neighborCount: neighbors.length,
        totalDistanceM: neighbors.reduce(
          (total, candidate) =>
            total + Math.hypot(candidate.x - center.x, candidate.z - center.z),
          0,
        ),
      };
    })
    .sort(
      (left, right) =>
        right.neighborCount - left.neighborCount ||
        left.totalDistanceM - right.totalDistanceM ||
        left.center.id.localeCompare(right.center.id),
    )[0].center;
  const beachfront = createRoadSegments(features)
    .filter(({ isTranPhu }) => isTranPhu)
    .map((segment) => ({
      id: segment.id,
      index: segment.index,
      point: closestPointOnSegment(densest, segment.start, segment.end),
    }))
    .sort(
      (left, right) =>
        squaredDistance(densest, left.point) -
          squaredDistance(densest, right.point) ||
        left.id.localeCompare(right.id) ||
        left.index - right.index,
    )[0]?.point;
  if (!beachfront) {
    return Object.freeze({ x: densest.x, z: densest.z });
  }
  return Object.freeze({
    x: densest.x + (beachfront.x - densest.x) * KENNEY_BEACHFRONT_FOCUS_WEIGHT,
    z: densest.z + (beachfront.z - densest.z) * KENNEY_BEACHFRONT_FOCUS_WEIGHT,
  });
}

/** @param {readonly SemanticFeature[]} features @returns {readonly KenneyCityInstance[]} */
function createDioramaSurfaceInstances(features) {
  const focus = selectKenneyOverviewFocus(features);
  if (!focus) return Object.freeze([]);
  const greenRings = features
    .filter(({ kind }) => kind === "green-space")
    .map((feature) => normalizeRing(feature.localGeometry))
    .filter((ring) => ring.length >= 3);
  const beachRings = features
    .filter(({ kind }) => kind === "beach")
    .map((feature) => normalizeRing(feature.localGeometry))
    .filter((ring) => ring.length >= 3);
  const fountains = features
    .filter(
      (feature) =>
        feature.kind === "place" &&
        feature.properties?.category === "amenity:fountain",
    )
    .map((feature) => normalizePoint(feature.localGeometry))
    .filter(Boolean);
  const gridX = Math.round(focus.x / KENNEY_VISUAL_GRID_CELL_M);
  const gridZ = Math.round(focus.z / KENNEY_VISUAL_GRID_CELL_M);
  /** @type {KenneyCityInstance[]} */
  const instances = [];

  for (
    let row = -KENNEY_DIORAMA_SURFACE_RADIUS_CELLS;
    row <= KENNEY_DIORAMA_SURFACE_RADIUS_CELLS;
    row += 1
  ) {
    for (
      let column = -KENNEY_DIORAMA_SURFACE_RADIUS_CELLS;
      column <= KENNEY_DIORAMA_SURFACE_RADIUS_CELLS;
      column += 1
    ) {
      const x = (gridX + column) * KENNEY_VISUAL_GRID_CELL_M;
      const z = (gridZ + row) * KENNEY_VISUAL_GRID_CELL_M;
      if (
        beachRings.some((ring) =>
          squareFitsRing({ x, z }, KENNEY_VISUAL_GRID_CELL_M, ring),
        )
      ) {
        // The source-backed sand polygon remains visible through this gap in
        // the cosmetic tabletop instead of being covered by fake pavement.
        continue;
      }
      const assetId = assetIdForSurfaceCell(greenRings, { x, z });
      const center = {
        x,
        y: presentationGroundRootY(assetId, KENNEY_VISUAL_GRID_CELL_M, 0),
        z,
      };
      if (
        fountains.some(
          (point) =>
            Math.abs(point.x - center.x) <= KENNEY_VISUAL_GRID_CELL_M / 2 &&
            Math.abs(point.z - center.z) <= KENNEY_VISUAL_GRID_CELL_M / 2,
        )
      ) {
        continue;
      }
      instances.push(
        freezeInstance({
          assetId,
          featureId: `diorama-surface:${gridX + column}:${gridZ + row}`,
          instanceId: `diorama-surface:${gridX + column}:${gridZ + row}::${assetId}`,
          kind: "surface",
          position: center,
          uniformScale: KENNEY_VISUAL_GRID_CELL_M,
          yawRad: 0,
        }),
      );
    }
  }
  return Object.freeze(instances);
}

/** @param {SemanticFeature} feature @returns {readonly KenneyCityInstance[]} */
function createLandmarkInstances(feature) {
  if (feature.properties?.category !== "amenity:fountain") {
    return Object.freeze([]);
  }
  const point = normalizePoint(feature.localGeometry);
  if (!point) return Object.freeze([]);
  return Object.freeze([
    freezeInstance({
      assetId: "pavement-fountain",
      featureId: String(feature.id),
      instanceId: `${feature.id}::pavement-fountain::0`,
      kind: "landmark",
      position: {
        x: point.x,
        y: presentationGroundRootY(
          "pavement-fountain",
          KENNEY_VISUAL_GRID_CELL_M,
          point.y ?? 0,
        ),
        z: point.z,
      },
      uniformScale: KENNEY_VISUAL_GRID_CELL_M,
      yawRad: 0,
    }),
  ]);
}

/**
 * Add exact road-kit furniture beside source-derived, named urban roads. The
 * arbitrary road line and its labels remain canonical procedural geometry; no
 * stock road tile is emitted here.
 *
 * @param {SemanticFeature} feature
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 * @returns {readonly KenneyCityInstance[]}
 */
function createStreetlightInstances(feature, assetBounds) {
  const assetId = KENNEY_ROAD_FURNITURE_ASSET_IDS.find(
    (candidate) => assetBounds[candidate],
  );
  if (!assetId || !isEligibleStreetlightRoad(feature)) {
    return Object.freeze([]);
  }
  const points = normalizeLine(feature.localGeometry);
  const lineLengthM = polylineLength(points);
  if (points.length < 2 || lineLengthM < MIN_STREETLIGHT_ROAD_LENGTH_M) {
    return Object.freeze([]);
  }

  const asset = assetBounds[assetId];
  const requestedCount = Math.min(
    MAX_STREETLIGHT_INSTANCES_PER_FEATURE,
    Math.max(1, Math.floor(lineLengthM / TARGET_STREETLIGHT_SPACING_M)),
  );
  const roadWidthM =
    typeof feature.properties?.widthM === "number" &&
    Number.isFinite(feature.properties.widthM)
      ? Math.max(2, Math.min(24, feature.properties.widthM))
      : 7;
  const setbackM = roadWidthM / 2 + 0.8;
  /** @type {KenneyCityInstance[]} */
  const instances = [];

  for (let slot = 0; slot < requestedCount; slot += 1) {
    const sample = samplePolyline(
      points,
      (lineLengthM * (slot + 1)) / (requestedCount + 1),
    );
    if (!sample) continue;
    const tangentLength = Math.hypot(sample.tangent.x, sample.tangent.z);
    if (tangentLength <= GEOMETRY_EPSILON) continue;
    const side = (stableHash(`${feature.id}:${slot}`) & 1) === 0 ? -1 : 1;
    const normal = {
      x: (-sample.tangent.z / tangentLength) * side,
      z: (sample.tangent.x / tangentLength) * side,
    };
    const towardRoad = { x: -normal.x, z: -normal.z };
    const yawRad = normalizeAngle(Math.atan2(-towardRoad.x, -towardRoad.z));
    const groundY = sample.point.y ?? 0;
    instances.push(
      freezeInstance({
        assetId,
        featureId: String(feature.id),
        instanceId: `${feature.id}::${assetId}::${slot}`,
        kind: "street-furniture",
        position: {
          x: sample.point.x + normal.x * setbackM,
          y: presentationGroundRootY(
            assetId,
            TARGET_STREETLIGHT_TEMPLATE_SCALE_M,
            groundY,
            asset,
          ),
          z: sample.point.z + normal.z * setbackM,
        },
        uniformScale: TARGET_STREETLIGHT_TEMPLATE_SCALE_M,
        yawRad,
      }),
    );
  }
  return Object.freeze(instances);
}

/** @param {SemanticFeature} feature */
function isEligibleStreetlightRoad(feature) {
  const properties =
    feature.properties && typeof feature.properties === "object"
      ? feature.properties
      : {};
  const hasSourceName = [properties.name, properties.nameEn].some(
    (value) => typeof value === "string" && value.trim().length > 0,
  );
  const highway =
    typeof properties.highway === "string"
      ? properties.highway.toLocaleLowerCase("en-US")
      : "";
  return (
    hasSourceName &&
    /^(?:primary|primary_link|secondary|secondary_link|tertiary|tertiary_link)$/.test(
      highway,
    )
  );
}

/** @param {readonly LocalPoint[]} points */
function polylineLength(points) {
  let lengthM = 0;
  for (let index = 1; index < points.length; index += 1) {
    lengthM += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].z - points[index - 1].z,
    );
  }
  return lengthM;
}

/**
 * @param {readonly LocalPoint[]} points
 * @param {number} distanceM
 * @returns {{point: LocalPoint, tangent: LocalPoint} | null}
 */
function samplePolyline(points, distanceM) {
  let traversedM = 0;
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const segmentLengthM = Math.hypot(dx, dz);
    if (segmentLengthM <= GEOMETRY_EPSILON) continue;
    if (traversedM + segmentLengthM >= distanceM) {
      const progress = Math.max(
        0,
        Math.min(1, (distanceM - traversedM) / segmentLengthM),
      );
      return {
        point: {
          x: start.x + dx * progress,
          y: (start.y ?? 0) + ((end.y ?? 0) - (start.y ?? 0)) * progress,
          z: start.z + dz * progress,
        },
        tangent: { x: dx, y: 0, z: dz },
      };
    }
    traversedM += segmentLengthM;
  }
  return null;
}

/** @param {unknown} geometry @returns {LocalPoint | null} */
function normalizePoint(geometry) {
  if (
    !geometry ||
    typeof geometry !== "object" ||
    !Number.isFinite(geometry.x) ||
    !Number.isFinite(geometry.z)
  ) {
    return null;
  }
  return {
    x: Number(geometry.x),
    y: Number.isFinite(geometry.y) ? Number(geometry.y) : 0,
    z: Number(geometry.z),
  };
}

/**
 * @param {LocalPoint} center
 * @param {number} size
 * @param {readonly LocalPoint[]} ring
 */
function squareFitsRing(center, size, ring) {
  const half = size / 2;
  return [
    { x: center.x - half, z: center.z - half },
    { x: center.x + half, z: center.z - half },
    { x: center.x + half, z: center.z + half },
    { x: center.x - half, z: center.z + half },
  ].every((point) => pointInPolygon(point, ring));
}

/** @param {readonly (readonly LocalPoint[])[]} greenRings @param {LocalPoint} center */
function assetIdForSurfaceCell(greenRings, center) {
  return greenRings.some((ring) =>
    squareFitsRing(center, KENNEY_VISUAL_GRID_CELL_M, ring),
  )
    ? "grass"
    : "pavement";
}

/**
 * @param {SemanticFeature} feature
 * @param {readonly LocalPoint[]} ring
 * @param {readonly RoadSegment[]} roadSegments
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 * @returns {readonly KenneyCityInstance[]}
 */
function createBuildingInstances(feature, ring, roadSegments, assetBounds) {
  const heightM = readBuildingHeight(feature);
  if (heightM === null) {
    return [];
  }

  const yawRad = roadFacingFootprintYaw(ring, roadSegments);
  const primaryAssetId = selectBuildingAssetId(feature, heightM, assetBounds);
  if (!primaryAssetId) {
    return [];
  }
  const asset = assetBounds[primaryAssetId];
  if (!asset) {
    return [];
  }
  const best = findBestFootprintCenter(ring, asset, yawRad);
  const availableScale = best.maxScale * FIT_MARGIN;
  if (availableScale < MIN_BUILDING_TEMPLATE_SCALE_M) {
    return [];
  }

  const maximumScale = Math.min(
    availableScale,
    KENNEY_MAX_BUILDING_TEMPLATE_SCALE_M,
  );
  // Keep the native Kenney silhouette uniform. Real height selects the closest
  // archetype above; only source-envelope fit changes the model scale. The
  // building-only ceiling is larger than the surface grid so source-backed
  // lots do not read as invented empty space, while every footprint corner
  // remains constrained by assetFootprintFits.
  const uniformScale = maximumScale;
  if (
    !Number.isFinite(uniformScale) ||
    uniformScale < MIN_BUILDING_TEMPLATE_SCALE_M
  ) {
    return [];
  }

  const centers = collectGridCenters({
    asset,
    center: best.center,
    limit: requestedBuildingComponentCount(ring, heightM, primaryAssetId),
    ring,
    scale: uniformScale,
    spacingFactor: 1.08,
    yawRad,
  });
  const compoundAssetIds = compatibleCompoundAssetIds(
    feature.id,
    primaryAssetId,
    assetBounds,
  );
  const groundY = minimumGroundY(ring);
  /** @type {KenneyCityInstance[]} */
  const instances = [];

  for (let slot = 0; slot < centers.length; slot += 1) {
    const requestedAssetId = compoundAssetIds[slot % compoundAssetIds.length];
    const requestedAsset = assetBounds[requestedAssetId];
    const useRequestedAsset = requestedAsset
      ? assetFootprintFits(
          rootPositionForCenter(
            centers[slot],
            requestedAsset,
            yawRad,
            uniformScale,
          ),
          requestedAsset,
          yawRad,
          uniformScale,
          ring,
        )
      : false;
    const assetId = useRequestedAsset ? requestedAssetId : primaryAssetId;
    const componentAsset = assetBounds[assetId];
    const position = rootPositionForCenter(
      centers[slot],
      componentAsset,
      yawRad,
      uniformScale,
    );
    position.y = presentationGroundRootY(
      assetId,
      uniformScale,
      groundY,
      componentAsset,
    );
    instances.push(
      freezeInstance({
        assetId,
        featureId: String(feature.id),
        instanceId: `${feature.id}::${assetId}::${slot}`,
        kind: "building",
        position,
        uniformScale,
        yawRad,
      }),
    );
  }

  return Object.freeze(instances);
}

/**
 * Very large, low/mid-rise source envelopes may read as one Kenney compound
 * instead of a tiny marker in an otherwise empty canonical footprint. The
 * returned value is only an upper bound: collectGridCenters still rejects any
 * component whose complete native footprint cannot fit with the standard
 * margin and spacing. Tall buildings remain a single silhouette so a sourced
 * tower never turns into a fictional row of towers.
 *
 * @param {readonly LocalPoint[]} ring
 * @param {number} heightM
 * @param {string} primaryAssetId
 */
function requestedBuildingComponentCount(ring, heightM, primaryAssetId) {
  if (
    heightM > KENNEY_BUILDING_COMPOUND_MAX_HEIGHT_M ||
    primaryAssetId.includes("skyscraper") ||
    primaryAssetId.includes("tower")
  ) {
    return 1;
  }
  const sourceAreaM2 = polygonArea(ring);
  return Math.min(
    KENNEY_MAX_BUILDING_COMPONENTS_PER_FEATURE,
    1 +
      KENNEY_BUILDING_COMPOUND_AREA_TIERS_M2.filter(
        (thresholdM2) => sourceAreaM2 >= thresholdM2,
      ).length,
  );
}

/**
 * Keep a compound in one compatible Kenney silhouette family while varying
 * complete models between slots. Alternatives may be no more than five per
 * cent wider or deeper than the primary model; the 1.08 placement pitch then
 * retains a visible gap and the final polygon fit remains authoritative.
 *
 * @param {unknown} featureId
 * @param {string} primaryAssetId
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 */
function compatibleCompoundAssetIds(featureId, primaryAssetId, assetBounds) {
  const family = compoundAssetFamily(primaryAssetId);
  const primary = assetBounds[primaryAssetId];
  if (!primary || family.length < 2) return [primaryAssetId];
  const maximumWidth = (primary.max.x - primary.min.x) * 1.05;
  const maximumDepth = (primary.max.z - primary.min.z) * 1.05;
  const alternatives = family
    .filter((assetId) => assetId !== primaryAssetId && assetBounds[assetId])
    .filter((assetId) => {
      const candidate = assetBounds[assetId];
      return (
        candidate.max.x - candidate.min.x <= maximumWidth + GEOMETRY_EPSILON &&
        candidate.max.z - candidate.min.z <= maximumDepth + GEOMETRY_EPSILON
      );
    })
    .sort(
      (left, right) =>
        stableHash(`${String(featureId)}:${left}`) -
          stableHash(`${String(featureId)}:${right}`) ||
        left.localeCompare(right, "en"),
    );
  return [primaryAssetId, ...alternatives];
}

/** @param {string} primaryAssetId */
function compoundAssetFamily(primaryAssetId) {
  if (KENNEY_BUILDING_ASSET_IDS.includes(primaryAssetId)) {
    return primaryAssetId === "building-garage"
      ? [primaryAssetId]
      : KENNEY_BUILDING_ASSET_IDS.filter(
          (assetId) => assetId !== "building-garage",
        );
  }
  if (/^commercial:commercial-building-[ijk]$/.test(primaryAssetId)) {
    return KENNEY_COMMERCIAL_ASSET_IDS.filter((assetId) =>
      /commercial-building-[ijk]$/.test(assetId),
    );
  }
  if (/^commercial:commercial-building-[lmn]$/.test(primaryAssetId)) {
    return KENNEY_COMMERCIAL_ASSET_IDS.filter((assetId) =>
      /commercial-building-[lmn]$/.test(assetId),
    );
  }
  if (KENNEY_INDUSTRIAL_ASSET_IDS.includes(primaryAssetId)) {
    return KENNEY_INDUSTRIAL_ASSET_IDS;
  }
  if (KENNEY_SUBURBAN_ASSET_IDS.includes(primaryAssetId)) {
    return KENNEY_SUBURBAN_ASSET_IDS;
  }
  if (KENNEY_MODULAR_HOUSE_ASSET_IDS.includes(primaryAssetId)) {
    return KENNEY_MODULAR_HOUSE_ASSET_IDS;
  }
  return [primaryAssetId];
}

/**
 * @param {SemanticFeature} feature
 * @param {readonly LocalPoint[]} ring
 * @param {readonly RoadSegment[]} roadSegments
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 * @returns {readonly KenneyCityInstance[]}
 */
function createTreeInstances(feature, ring, roadSegments, assetBounds) {
  const featureHash = stableHash(String(feature.id));
  const starterTrees = KENNEY_TREE_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const coastalPalms = KENNEY_COASTAL_PALM_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const availableTrees =
    coastalPalms.length > 0 && isNearTranPhuCorridor(ring, roadSegments)
      ? coastalPalms
      : starterTrees;
  if (availableTrees.length === 0) return Object.freeze([]);
  const assetId = availableTrees[featureHash % availableTrees.length];
  const asset = assetBounds[assetId];
  const yawRad = footprintYaw(ring);
  const best = findBestFootprintCenter(ring, asset, yawRad);
  const uniformScale = Math.min(
    TARGET_TREE_TEMPLATE_SCALE_M,
    best.maxScale * FIT_MARGIN,
  );
  if (!Number.isFinite(uniformScale) || uniformScale < MIN_TEMPLATE_SCALE_M) {
    return [];
  }

  const requestedCount = Math.min(
    MAX_TREE_INSTANCES_PER_FEATURE,
    Math.max(1, Math.ceil(polygonArea(ring) / 450)),
  );
  const centers = collectGridCenters({
    asset,
    center: best.center,
    limit: requestedCount,
    ring,
    scale: uniformScale,
    spacingFactor: 1.65,
    yawRad,
  });
  const groundY = minimumGroundY(ring);

  return Object.freeze(
    centers.map((center, slot) => {
      const position = rootPositionForCenter(
        center,
        asset,
        yawRad,
        uniformScale,
      );
      position.y = presentationGroundRootY(
        assetId,
        uniformScale,
        groundY,
        asset,
      );
      return freezeInstance({
        assetId,
        featureId: String(feature.id),
        instanceId: `${feature.id}::${assetId}::${slot}`,
        kind: "tree-cluster",
        position,
        uniformScale,
        yawRad,
      });
    }),
  );
}

/** @param {SemanticFeature} feature @returns {number | null} */
function readBuildingHeight(feature) {
  const candidates = [
    feature.mockProfile?.massing?.heightM,
    feature.properties?.heightM,
  ];
  for (const candidate of candidates) {
    if (
      typeof candidate === "number" &&
      Number.isFinite(candidate) &&
      candidate > 0
    ) {
      return Math.min(candidate, 180);
    }
  }
  return null;
}

/**
 * @param {SemanticFeature} feature
 * @param {number} heightM
 * @param {Readonly<Record<string, {kind: string, min: LocalPoint, max: LocalPoint}>>} assetBounds
 */
function selectBuildingAssetId(feature, heightM, assetBounds) {
  const properties =
    feature.properties && typeof feature.properties === "object"
      ? feature.properties
      : {};
  const semanticText = [
    properties.building,
    properties.category,
    properties.use,
    properties.landuse,
    properties.industrial,
    properties.manMade,
  ]
    .filter((value) => typeof value === "string")
    .join(" ")
    .toLocaleLowerCase("en-US");
  if (
    assetBounds["building-garage"] &&
    /(?:^|[\s:_-])(?:garage|carport|parking)(?:$|[\s:_-])/.test(semanticText)
  ) {
    return "building-garage";
  }

  const levels = readBuildingLevels(feature);
  const effectiveLevels = levels ?? Math.ceil(heightM / 3.2);
  const commercial = KENNEY_COMMERCIAL_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const industrial = KENNEY_INDUSTRIAL_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const suburban = KENNEY_SUBURBAN_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const modularTowers = KENNEY_MODULAR_TOWER_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const modularHouses = KENNEY_MODULAR_HOUSE_ASSET_IDS.filter(
    (assetId) => assetBounds[assetId],
  );
  const explicitlyIndustrial =
    (typeof properties.industrial === "string" &&
      properties.industrial.trim().length > 0) ||
    /(?:^|[\s:_-])(?:factory|industrial|manufacturing|warehouse|works|depot)(?:$|[\s:_-])/.test(
      semanticText,
    );
  if (industrial.length > 0 && explicitlyIndustrial) {
    return selectDeterministicAsset(industrial, feature.id);
  }

  const explicitlyResidential =
    /(?:^|[\s:_-])(?:apartments?|bungalow|detached|dwelling|house|residential|semidetached|terrace|villa)(?:$|[\s:_-])/.test(
      semanticText,
    );
  const explicitlyCommercial =
    /(?:^|[\s:_-])(?:bar|cafe|commercial|conference_centre|fast_food|guest_house|hostel|hotel|marketplace|office|restaurant|retail|shop)(?:$|[\s:_-])/.test(
      semanticText,
    );

  if (explicitlyResidential && effectiveLevels <= 4 && suburban.length > 0) {
    const eligible = suburban.filter((assetId) =>
      effectiveLevels <= 1
        ? /building-type-[ahlq]$/.test(assetId)
        : /building-type-[elu]$/.test(assetId),
    );
    return selectDeterministicAsset(
      eligible.length > 0 ? eligible : suburban,
      feature.id,
    );
  }

  if (explicitlyCommercial) {
    if (commercial.length > 0) {
      return selectCommercialAsset(commercial, effectiveLevels, feature.id);
    }
    if (modularTowers.length > 0) {
      return selectModularTowerAsset(
        modularTowers,
        effectiveLevels,
        feature.id,
      );
    }
  }

  const isLargeUrban = effectiveLevels >= 5 || heightM >= 16;
  if (isLargeUrban) {
    if (modularTowers.length > 0) {
      return selectModularTowerAsset(
        modularTowers,
        effectiveLevels,
        feature.id,
      );
    }
    if (commercial.length > 0) {
      return selectCommercialAsset(commercial, effectiveLevels, feature.id);
    }
  }

  const oneOrTwoStoreys = levels === null ? heightM <= 8 : levels <= 2;
  const starterPool = (
    oneOrTwoStoreys
      ? ["building-small-a", "building-small-d"]
      : ["building-small-b", "building-small-c"]
  ).filter((assetId) => assetBounds[assetId]);
  const genericSuburban = suburban.filter((assetId) =>
    effectiveLevels <= 1
      ? /building-type-[ahlq]$/.test(assetId)
      : /building-type-[elu]$/.test(assetId),
  );
  const genericModularHouses = modularHouses.filter((assetId) =>
    effectiveLevels <= 1
      ? /building-sample-house-a$/.test(assetId)
      : /building-sample-house-[bc]$/.test(assetId),
  );
  // An unclassified source building does not establish residential use. These
  // are simply complete low-rise silhouettes mixed deterministically for the
  // miniature view while the source footprint and metadata remain unchanged.
  const genericLowRisePool = [
    ...starterPool,
    ...genericSuburban,
    ...genericModularHouses,
  ];
  return genericLowRisePool.length > 0
    ? selectDeterministicAsset(genericLowRisePool, feature.id)
    : null;
}

/**
 * @param {readonly string[]} assets
 * @param {number} effectiveLevels
 * @param {unknown} featureId
 */
function selectCommercialAsset(assets, effectiveLevels, featureId) {
  const eligible = assets.filter((assetId) => {
    const skyscraper = assetId.includes("skyscraper");
    if (effectiveLevels >= 10) return skyscraper;
    if (effectiveLevels <= 4) {
      return /commercial-building-[ijk]$/.test(assetId);
    }
    return !skyscraper && /commercial-building-[lmn]$/.test(assetId);
  });
  return selectDeterministicAsset(
    eligible.length > 0 ? eligible : assets,
    featureId,
  );
}

/**
 * @param {readonly string[]} assets
 * @param {number} effectiveLevels
 * @param {unknown} featureId
 */
function selectModularTowerAsset(assets, effectiveLevels, featureId) {
  const eligible = assets.filter((assetId) => {
    if (effectiveLevels >= 10) {
      return /building-sample-tower-[cd]$/.test(assetId);
    }
    if (effectiveLevels >= 6) {
      return /building-sample-tower-[ac]$/.test(assetId);
    }
    return /building-sample-tower-[ab]$/.test(assetId);
  });
  return selectDeterministicAsset(
    eligible.length > 0 ? eligible : assets,
    featureId,
  );
}

/** @param {readonly string[]} assets @param {unknown} featureId */
function selectDeterministicAsset(assets, featureId) {
  return assets[stableHash(String(featureId)) % assets.length];
}

/** @param {SemanticFeature} feature @returns {number | null} */
function readBuildingLevels(feature) {
  const candidates = [
    feature.properties?.buildingLevels,
    feature.properties?.sourceBuildingLevels,
    feature.mockProfile?.interior?.levelCount,
  ];
  for (const candidate of candidates) {
    if (
      typeof candidate === "number" &&
      Number.isFinite(candidate) &&
      candidate > 0
    ) {
      return Math.min(candidate, 50);
    }
  }
  return null;
}

/**
 * @param {{asset: (typeof KENNEY_CITY_ASSET_BOUNDS)[string], center: LocalPoint, limit: number, ring: readonly LocalPoint[], scale: number, spacingFactor: number, yawRad: number}} options
 * @returns {LocalPoint[]}
 */
function collectGridCenters({
  asset,
  center,
  limit,
  ring,
  scale,
  spacingFactor,
  yawRad,
}) {
  const width = asset.max.x - asset.min.x;
  const depth = asset.max.z - asset.min.z;
  const pitchU = width * scale * spacingFactor;
  const pitchV = depth * scale * spacingFactor;
  const theta = -yawRad;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const offsets = [];

  for (let row = -10; row <= 10; row += 1) {
    for (let column = -10; column <= 10; column += 1) {
      offsets.push({ column, row });
    }
  }
  offsets.sort((left, right) => {
    const leftRing = Math.max(Math.abs(left.column), Math.abs(left.row));
    const rightRing = Math.max(Math.abs(right.column), Math.abs(right.row));
    return (
      leftRing - rightRing ||
      Math.abs(left.row) +
        Math.abs(left.column) -
        (Math.abs(right.row) + Math.abs(right.column)) ||
      left.row - right.row ||
      left.column - right.column
    );
  });

  /** @type {LocalPoint[]} */
  const centers = [];
  for (const { column, row } of offsets) {
    if (centers.length >= limit) {
      break;
    }
    const offsetU = column * pitchU;
    const offsetV = row * pitchV;
    const candidate = {
      x: center.x + offsetU * cos - offsetV * sin,
      y: 0,
      z: center.z + offsetU * sin + offsetV * cos,
    };
    const root = rootPositionForCenter(candidate, asset, yawRad, scale);
    if (assetFootprintFits(root, asset, yawRad, scale, ring)) {
      centers.push(candidate);
    }
  }
  return centers;
}

/**
 * @param {readonly LocalPoint[]} ring
 * @param {(typeof KENNEY_CITY_ASSET_BOUNDS)[string]} asset
 * @param {number} yawRad
 */
function findBestFootprintCenter(ring, asset, yawRad) {
  const theta = -yawRad;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const projected = ring.map((point) => ({
    u: point.x * cos + point.z * sin,
    v: -point.x * sin + point.z * cos,
  }));
  const bounds = projected.reduce(
    (current, point) => ({
      maxU: Math.max(current.maxU, point.u),
      maxV: Math.max(current.maxV, point.v),
      minU: Math.min(current.minU, point.u),
      minV: Math.min(current.minV, point.v),
    }),
    { maxU: -Infinity, maxV: -Infinity, minU: Infinity, minV: Infinity },
  );
  const candidates = [polygonCentroid(ring), averagePoint(ring)];
  const divisions = 11;
  for (let row = 0; row < divisions; row += 1) {
    for (let column = 0; column < divisions; column += 1) {
      const u =
        bounds.minU +
        ((column + 0.5) / divisions) * (bounds.maxU - bounds.minU);
      const v =
        bounds.minV + ((row + 0.5) / divisions) * (bounds.maxV - bounds.minV);
      candidates.push({
        x: u * cos - v * sin,
        y: 0,
        z: u * sin + v * cos,
      });
    }
  }

  const maximumSearchScale =
    Math.hypot(bounds.maxU - bounds.minU, bounds.maxV - bounds.minV) * 2;
  let best = { center: averagePoint(ring), maxScale: 0 };
  for (const candidate of candidates) {
    if (!pointInPolygon(candidate, ring)) {
      continue;
    }
    let lower = 0;
    let upper = maximumSearchScale;
    for (let iteration = 0; iteration < 24; iteration += 1) {
      const scale = (lower + upper) / 2;
      const root = rootPositionForCenter(candidate, asset, yawRad, scale);
      if (assetFootprintFits(root, asset, yawRad, scale, ring)) {
        lower = scale;
      } else {
        upper = scale;
      }
    }
    if (
      lower > best.maxScale + GEOMETRY_EPSILON ||
      (Math.abs(lower - best.maxScale) <= GEOMETRY_EPSILON &&
        comparePoints(candidate, best.center) < 0)
    ) {
      best = { center: candidate, maxScale: lower };
    }
  }
  return best;
}

/**
 * @param {LocalPoint} center
 * @param {(typeof KENNEY_CITY_ASSET_BOUNDS)[string]} asset
 * @param {number} yawRad
 * @param {number} scale
 * @returns {LocalPoint}
 */
function rootPositionForCenter(center, asset, yawRad, scale) {
  const localCenterX = ((asset.min.x + asset.max.x) / 2) * scale;
  const localCenterZ = ((asset.min.z + asset.max.z) / 2) * scale;
  const rotated = rotateLocalOffset(localCenterX, localCenterZ, yawRad);
  return {
    x: center.x - rotated.x,
    y: center.y ?? 0,
    z: center.z - rotated.z,
  };
}

/**
 * @param {LocalPoint} root
 * @param {(typeof KENNEY_CITY_ASSET_BOUNDS)[string]} asset
 * @param {number} yawRad
 * @param {number} scale
 * @param {readonly LocalPoint[]} ring
 */
function assetFootprintFits(root, asset, yawRad, scale, ring) {
  const localCorners = [
    [asset.min.x, asset.min.z],
    [asset.max.x, asset.min.z],
    [asset.max.x, asset.max.z],
    [asset.min.x, asset.max.z],
  ];
  const corners = localCorners.map(([x, z]) => {
    const rotated = rotateLocalOffset(x * scale, z * scale, yawRad);
    return { x: root.x + rotated.x, y: root.y, z: root.z + rotated.z };
  });
  const samples = [...corners];
  for (let index = 0; index < corners.length; index += 1) {
    const next = corners[(index + 1) % corners.length];
    samples.push({
      x: (corners[index].x + next.x) / 2,
      y: root.y,
      z: (corners[index].z + next.z) / 2,
    });
  }
  if (!samples.every((point) => pointInPolygon(point, ring))) {
    return false;
  }

  for (let assetEdge = 0; assetEdge < corners.length; assetEdge += 1) {
    const first = corners[assetEdge];
    const second = corners[(assetEdge + 1) % corners.length];
    for (let polygonEdge = 0; polygonEdge < ring.length; polygonEdge += 1) {
      if (
        segmentsProperlyIntersect(
          first,
          second,
          ring[polygonEdge],
          ring[(polygonEdge + 1) % ring.length],
        )
      ) {
        return false;
      }
    }
  }
  return true;
}

/** @param {number} x @param {number} z @param {number} yawRad */
function rotateLocalOffset(x, z, yawRad) {
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  return { x: x * cos + z * sin, z: -x * sin + z * cos };
}

/**
 * The admitted Kenney buildings all expose their detailed façade on model-local
 * +Z. Preserve the footprint axis, then choose its unambiguous half-turn so the
 * façade faces the closest source-road centerline.
 *
 * @param {readonly LocalPoint[]} ring
 * @param {readonly RoadSegment[]} roadSegments
 */
function roadFacingFootprintYaw(ring, roadSegments) {
  const yawRad = footprintYaw(ring);
  if (roadSegments.length === 0) {
    return yawRad;
  }

  const center = polygonCentroid(ring);
  let closest = null;
  let closestDistanceSquared = Infinity;
  for (const segment of roadSegments) {
    const candidate = closestPointOnSegment(center, segment.start, segment.end);
    const distanceSquared = squaredDistance(center, candidate);
    if (distanceSquared < closestDistanceSquared - GEOMETRY_EPSILON) {
      closest = candidate;
      closestDistanceSquared = distanceSquared;
    }
  }
  if (!closest || closestDistanceSquared <= GEOMETRY_EPSILON) {
    return yawRad;
  }

  const facadeDirection = rotateLocalOffset(0, 1, yawRad);
  const towardRoad = {
    x: closest.x - center.x,
    z: closest.z - center.z,
  };
  return facadeDirection.x * towardRoad.x + facadeDirection.z * towardRoad.z < 0
    ? normalizeAngle(yawRad + Math.PI)
    : yawRad;
}

/** @param {readonly SemanticFeature[]} features @returns {readonly RoadSegment[]} */
function createRoadSegments(features) {
  /** @type {RoadSegment[]} */
  const segments = [];
  for (const feature of features) {
    if (feature.kind !== "road") continue;
    const points = normalizeLine(feature.localGeometry);
    const isTranPhu = isTranPhuRoad(feature);
    for (let index = 1; index < points.length; index += 1) {
      const start = points[index - 1];
      const end = points[index];
      if (squaredDistance(start, end) <= GEOMETRY_EPSILON) continue;
      segments.push({
        id: String(feature.id),
        index: index - 1,
        isTranPhu,
        start,
        end,
      });
    }
  }
  return segments;
}

/** @param {SemanticFeature} feature */
function isTranPhuRoad(feature) {
  const properties =
    feature.properties && typeof feature.properties === "object"
      ? feature.properties
      : {};
  return [properties.name, properties.nameEn].some(
    (value) =>
      typeof value === "string" &&
      normalizeRoadName(value).includes("tran phu"),
  );
}

/** @param {string} value */
function normalizeRoadName(value) {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replaceAll("Đ", "D")
    .replaceAll("đ", "d")
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * @param {readonly LocalPoint[]} ring
 * @param {readonly RoadSegment[]} roadSegments
 */
function isNearTranPhuCorridor(ring, roadSegments) {
  return roadSegments.some(
    (segment) =>
      segment.isTranPhu &&
      segmentToRingDistance(segment.start, segment.end, ring) <=
        KENNEY_COASTAL_CORRIDOR_MAX_DISTANCE_M,
  );
}

/**
 * @param {LocalPoint} start
 * @param {LocalPoint} end
 * @param {readonly LocalPoint[]} ring
 */
function segmentToRingDistance(start, end, ring) {
  if (pointInPolygon(start, ring) || pointInPolygon(end, ring)) {
    return 0;
  }
  let minimumDistanceM = Infinity;
  for (let index = 0; index < ring.length; index += 1) {
    const edgeStart = ring[index];
    const edgeEnd = ring[(index + 1) % ring.length];
    if (segmentsIntersect(start, end, edgeStart, edgeEnd)) {
      return 0;
    }
    minimumDistanceM = Math.min(
      minimumDistanceM,
      pointToSegmentDistance(edgeStart, start, end),
      pointToSegmentDistance(start, edgeStart, edgeEnd),
      pointToSegmentDistance(end, edgeStart, edgeEnd),
    );
  }
  return minimumDistanceM;
}

/** @param {LocalPoint} point @param {LocalPoint} start @param {LocalPoint} end */
function pointToSegmentDistance(point, start, end) {
  return Math.sqrt(
    squaredDistance(point, closestPointOnSegment(point, start, end)),
  );
}

/**
 * @param {LocalPoint} point
 * @param {LocalPoint} start
 * @param {LocalPoint} end
 * @returns {LocalPoint}
 */
function closestPointOnSegment(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared <= GEOMETRY_EPSILON) {
    return { x: start.x, y: 0, z: start.z };
  }
  const projection = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared,
    ),
  );
  return {
    x: start.x + dx * projection,
    y: 0,
    z: start.z + dz * projection,
  };
}

/** @param {LocalPoint} left @param {LocalPoint} right */
function squaredDistance(left, right) {
  const dx = left.x - right.x;
  const dz = left.z - right.z;
  return dx * dx + dz * dz;
}

/** @param {readonly LocalPoint[]} ring */
function footprintYaw(ring) {
  let longest = { dx: 1, dz: 0, lengthSquared: 0 };
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    const dx = next.x - ring[index].x;
    const dz = next.z - ring[index].z;
    const lengthSquared = dx * dx + dz * dz;
    if (lengthSquared > longest.lengthSquared + GEOMETRY_EPSILON) {
      longest = { dx, dz, lengthSquared };
    }
  }
  let theta = Math.atan2(longest.dz, longest.dx);
  while (theta < -Math.PI / 2) theta += Math.PI;
  while (theta >= Math.PI / 2) theta -= Math.PI;
  return normalizeAngle(-theta);
}

/** @param {number} angle */
function normalizeAngle(angle) {
  let normalized = angle;
  while (normalized < -Math.PI) normalized += Math.PI * 2;
  while (normalized >= Math.PI) normalized -= Math.PI * 2;
  return normalized;
}

/** @param {unknown} geometry @returns {LocalPoint[]} */
function normalizeRing(geometry) {
  const ring = normalizeLine(geometry);
  if (ring.length > 1 && samePoint(ring[0], ring.at(-1))) {
    ring.pop();
  }
  return ring;
}

/** @param {unknown} geometry @returns {LocalPoint[]} */
function normalizeLine(geometry) {
  if (!Array.isArray(geometry)) {
    return [];
  }
  const points = [];
  for (const point of geometry) {
    if (
      point &&
      typeof point === "object" &&
      typeof point.x === "number" &&
      Number.isFinite(point.x) &&
      typeof point.z === "number" &&
      Number.isFinite(point.z)
    ) {
      const normalized = {
        x: point.x,
        y:
          typeof point.y === "number" && Number.isFinite(point.y) ? point.y : 0,
        z: point.z,
      };
      const previous = points.at(-1);
      if (!previous || !samePoint(previous, normalized)) {
        points.push(normalized);
      }
    }
  }
  return points;
}

/** @param {LocalPoint} left @param {LocalPoint | undefined} right */
function samePoint(left, right) {
  return (
    right !== undefined &&
    Math.abs(left.x - right.x) <= GEOMETRY_EPSILON &&
    Math.abs(left.z - right.z) <= GEOMETRY_EPSILON
  );
}

/** @param {readonly LocalPoint[]} ring */
function polygonArea(ring) {
  let twiceArea = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    twiceArea += ring[index].x * next.z - next.x * ring[index].z;
  }
  return Math.abs(twiceArea) / 2;
}

/** @param {readonly LocalPoint[]} ring @returns {LocalPoint} */
function polygonCentroid(ring) {
  let crossSum = 0;
  let xSum = 0;
  let zSum = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    const cross = ring[index].x * next.z - next.x * ring[index].z;
    crossSum += cross;
    xSum += (ring[index].x + next.x) * cross;
    zSum += (ring[index].z + next.z) * cross;
  }
  if (Math.abs(crossSum) <= GEOMETRY_EPSILON) {
    return averagePoint(ring);
  }
  return { x: xSum / (3 * crossSum), y: 0, z: zSum / (3 * crossSum) };
}

/** @param {readonly LocalPoint[]} ring @returns {LocalPoint} */
function averagePoint(ring) {
  const sum = ring.reduce(
    (total, point) => ({ x: total.x + point.x, z: total.z + point.z }),
    { x: 0, z: 0 },
  );
  return { x: sum.x / ring.length, y: 0, z: sum.z / ring.length };
}

/** @param {LocalPoint} point @param {readonly LocalPoint[]} ring */
function pointInPolygon(point, ring) {
  let inside = false;
  for (
    let current = 0, previous = ring.length - 1;
    current < ring.length;
    previous = current++
  ) {
    const first = ring[previous];
    const second = ring[current];
    if (pointOnSegment(point, first, second)) {
      return true;
    }
    const crosses =
      first.z > point.z !== second.z > point.z &&
      point.x <
        ((second.x - first.x) * (point.z - first.z)) / (second.z - first.z) +
          first.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** @param {LocalPoint} point @param {LocalPoint} first @param {LocalPoint} second */
function pointOnSegment(point, first, second) {
  const cross = orientation(first, second, point);
  if (Math.abs(cross) > GEOMETRY_EPSILON) return false;
  return (
    point.x >= Math.min(first.x, second.x) - GEOMETRY_EPSILON &&
    point.x <= Math.max(first.x, second.x) + GEOMETRY_EPSILON &&
    point.z >= Math.min(first.z, second.z) - GEOMETRY_EPSILON &&
    point.z <= Math.max(first.z, second.z) + GEOMETRY_EPSILON
  );
}

/**
 * @param {LocalPoint} first
 * @param {LocalPoint} second
 * @param {LocalPoint} third
 */
function orientation(first, second, third) {
  return (
    (second.x - first.x) * (third.z - first.z) -
    (second.z - first.z) * (third.x - first.x)
  );
}

/**
 * @param {LocalPoint} first
 * @param {LocalPoint} second
 * @param {LocalPoint} third
 * @param {LocalPoint} fourth
 */
function segmentsProperlyIntersect(first, second, third, fourth) {
  const firstSide = orientation(first, second, third);
  const secondSide = orientation(first, second, fourth);
  const thirdSide = orientation(third, fourth, first);
  const fourthSide = orientation(third, fourth, second);
  return (
    firstSide * secondSide < -GEOMETRY_EPSILON &&
    thirdSide * fourthSide < -GEOMETRY_EPSILON
  );
}

/**
 * @param {LocalPoint} first
 * @param {LocalPoint} second
 * @param {LocalPoint} third
 * @param {LocalPoint} fourth
 */
function segmentsIntersect(first, second, third, fourth) {
  return (
    segmentsProperlyIntersect(first, second, third, fourth) ||
    pointOnSegment(first, third, fourth) ||
    pointOnSegment(second, third, fourth) ||
    pointOnSegment(third, first, second) ||
    pointOnSegment(fourth, first, second)
  );
}

/** @param {readonly LocalPoint[]} ring */
function minimumGroundY(ring) {
  return Math.min(...ring.map((point) => point.y ?? 0));
}

/**
 * Starter Kit cells include their own 0.06-unit terrain slab. Keep broad
 * tabletop and fountain slabs below canonical asphalt so they cannot become a
 * coplanar, flickering road layer. Starter buildings and tree cells retain the
 * canonical road-surface anchor; expansion buildings and standalone props
 * align their true model minimum with that surface.
 *
 * @param {string} assetId
 * @param {number} scale
 * @param {number} groundY
 * @param {{min?: LocalPoint}=} asset
 */
function presentationGroundRootY(assetId, scale, groundY, asset) {
  const localGround = STARTER_CELL_ASSET_IDS.has(assetId)
    ? STARTER_CELL_TOP_UNITS
    : Number.isFinite(asset?.min?.y)
      ? asset.min.y
      : 0;
  const surfaceY = DIORAMA_SURFACE_CELL_ASSET_IDS.has(assetId)
    ? KENNEY_DIORAMA_SURFACE_TOP_Y_M
    : CANONICAL_ROAD_SURFACE_Y_M;
  return groundY + surfaceY - localGround * scale;
}

/** @param {LocalPoint} left @param {LocalPoint} right */
function comparePoints(left, right) {
  return left.x - right.x || left.z - right.z;
}

/** @param {string} value */
function stableHash(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** @param {KenneyCityInstance} instance @returns {KenneyCityInstance} */
function freezeInstance(instance) {
  const position = Object.freeze({
    x: round(instance.position.x),
    y: round(instance.position.y),
    z: round(instance.position.z),
  });
  return Object.freeze({
    assetId: instance.assetId,
    featureId: instance.featureId,
    instanceId: instance.instanceId,
    kind: instance.kind,
    position,
    uniformScale: round(instance.uniformScale),
    yawRad: round(instance.yawRad),
  });
}

/** @param {number} value */
function round(value) {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** @template T @param {T} value @returns {T} */
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}
