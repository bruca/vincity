// @ts-check

import { deepFreeze } from "../engine/contracts.mjs";

const CELL_SIZE_M = 128;
const COORDINATE_PRECISION_M = 0.01;
const MAX_COLLISION_OBSTACLES = 100_000;
const MAX_COLLISION_CELLS = 4_096;
const MAX_COLLISION_REFERENCES_PER_CELL = 4_096;
const MAX_COLLISION_FOOTPRINT_POINTS = 5;
const MAX_COLLISION_FOOTPRINTS_PER_OBSTACLE = 4;
const MAX_COLLISION_PRESENTATION_PLACEMENTS =
  MAX_COLLISION_OBSTACLES * MAX_COLLISION_FOOTPRINTS_PER_OBSTACLE;
const MAX_LOCAL_COORDINATE_M = 50_000;
const MAX_NAVIGATION_NODES = 250_000;
const MAX_NAVIGATION_EDGES = 250_000;
const preparedCityScaleDocuments = new WeakMap();
const CITY_SCALE_COLLISION_RELEASES = new Set(["nha-trang-downtown-v3"]);
const CITY_SCALE_COLLISION_RECIPES = new Set([
  "downtown-corridor-streaming@1.0.0",
]);

function finiteLocalCoordinate(value) {
  return (
    Number.isFinite(value) &&
    value >= -MAX_LOCAL_COORDINATE_M &&
    value <= MAX_LOCAL_COORDINATE_M
  );
}

function collisionCoordinate(value) {
  const quantized = Number(value.toFixed(2));
  return Object.is(quantized, -0) ? 0 : quantized;
}

function isCollisionCoordinate(value) {
  return finiteLocalCoordinate(value) && collisionCoordinate(value) === value;
}

function sameOrigin(left, right) {
  return (
    left?.crs === "EPSG:32649" &&
    right?.crs === "EPSG:32649" &&
    Number.isFinite(left.eastingM) &&
    Number.isFinite(left.northingM) &&
    left.eastingM === right.eastingM &&
    left.northingM === right.northingM
  );
}

function exactKeys(value, expected) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value).sort();
  const expectedKeys = [...expected].sort();
  return (
    keys.length === expectedKeys.length &&
    keys.every((key, index) => key === expectedKeys[index])
  );
}

function pairBounds(points) {
  return points.reduce(
    (bounds, [x, z]) => ({
      minX: Math.min(bounds.minX, x),
      minZ: Math.min(bounds.minZ, z),
      maxX: Math.max(bounds.maxX, x),
      maxZ: Math.max(bounds.maxZ, z),
    }),
    { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity },
  );
}

function polygonArea(points) {
  let twiceArea = 0;
  for (let index = 1; index < points.length; index += 1) {
    const [previousX, previousZ] = points[index - 1];
    const [currentX, currentZ] = points[index];
    twiceArea += previousX * currentZ - currentX * previousZ;
  }
  return Math.abs(twiceArea) / 2;
}

function addCellReferences(cells, bounds, value) {
  const minimumEastingIndex = Math.floor(bounds.minX / CELL_SIZE_M);
  const maximumEastingIndex = Math.floor(bounds.maxX / CELL_SIZE_M);
  const minimumNorthingIndex = Math.floor(bounds.minZ / CELL_SIZE_M);
  const maximumNorthingIndex = Math.floor(bounds.maxZ / CELL_SIZE_M);
  const cellCount =
    (maximumEastingIndex - minimumEastingIndex + 1) *
    (maximumNorthingIndex - minimumNorthingIndex + 1);
  if (cellCount > MAX_COLLISION_CELLS) return false;
  for (
    let eastingIndex = minimumEastingIndex;
    eastingIndex <= maximumEastingIndex;
    eastingIndex += 1
  ) {
    for (
      let northingIndex = minimumNorthingIndex;
      northingIndex <= maximumNorthingIndex;
      northingIndex += 1
    ) {
      const key = `${eastingIndex}:${northingIndex}`;
      if (!cells.has(key)) {
        if (cells.size >= MAX_COLLISION_CELLS) return false;
        cells.set(key, []);
      }
      const values = cells.get(key);
      if (values.length >= MAX_COLLISION_REFERENCES_PER_CELL) return false;
      values.push(value);
    }
  }
  return true;
}

function compareNumberTuples(left, right) {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return left.length - right.length;
}

function exactCellIndex(actual, expected, compareValues = null) {
  if (
    !actual ||
    typeof actual !== "object" ||
    Array.isArray(actual) ||
    Object.keys(actual).length > MAX_COLLISION_CELLS
  ) {
    return false;
  }
  const actualKeys = Object.keys(actual).sort();
  const expectedKeys = [...expected.keys()].sort();
  if (
    actualKeys.length !== expectedKeys.length ||
    actualKeys.some((key, index) => key !== expectedKeys[index])
  ) {
    return false;
  }
  return actualKeys.every((key) => {
    const actualValues = actual[key];
    const expectedValues = compareValues
      ? [...expected.get(key)].sort(compareValues)
      : expected.get(key);
    return (
      Array.isArray(actualValues) &&
      actualValues.length > 0 &&
      actualValues.length <= MAX_COLLISION_REFERENCES_PER_CELL &&
      actualValues.length === expectedValues.length &&
      actualValues.every((value, index) => {
        const expectedValue = expectedValues[index];
        return Array.isArray(expectedValue)
          ? Array.isArray(value) &&
              value.length === expectedValue.length &&
              value.every(
                (entry, entryIndex) => entry === expectedValue[entryIndex],
              )
          : value === expectedValue;
      })
    );
  });
}

function validateObstacleIndex(
  collision,
  expectedBuildingCount,
  expectedPresentationPlacementCount,
) {
  if (
    !Number.isSafeInteger(expectedBuildingCount) ||
    expectedBuildingCount < 0 ||
    expectedBuildingCount > MAX_COLLISION_OBSTACLES ||
    !Number.isSafeInteger(expectedPresentationPlacementCount) ||
    expectedPresentationPlacementCount < expectedBuildingCount ||
    expectedPresentationPlacementCount >
      MAX_COLLISION_PRESENTATION_PLACEMENTS ||
    collision.presentationPlacementCount !==
      expectedPresentationPlacementCount ||
    !Array.isArray(collision.obstacles) ||
    collision.obstacles.length !== expectedBuildingCount
  ) {
    return false;
  }
  const ids = new Set();
  const expectedCells = new Map();
  let actualPresentationPlacementCount = 0;
  let previousId = null;
  for (let index = 0; index < collision.obstacles.length; index += 1) {
    const obstacle = collision.obstacles[index];
    if (
      !exactKeys(obstacle, ["id", "bounds", "footprints"]) ||
      typeof obstacle.id !== "string" ||
      obstacle.id.length < 1 ||
      obstacle.id.length > 512 ||
      ids.has(obstacle.id) ||
      (previousId !== null && previousId.localeCompare(obstacle.id) >= 0) ||
      !Array.isArray(obstacle.bounds) ||
      obstacle.bounds.length !== 4 ||
      !obstacle.bounds.every(isCollisionCoordinate) ||
      !Array.isArray(obstacle.footprints) ||
      obstacle.footprints.length < 1 ||
      obstacle.footprints.length > MAX_COLLISION_FOOTPRINTS_PER_OBSTACLE
    ) {
      return false;
    }
    ids.add(obstacle.id);
    previousId = obstacle.id;
    actualPresentationPlacementCount += obstacle.footprints.length;
    for (const footprint of obstacle.footprints) {
      if (
        !Array.isArray(footprint) ||
        footprint.length !== 5 ||
        footprint.length > MAX_COLLISION_FOOTPRINT_POINTS ||
        footprint.some(
          (point) =>
            !Array.isArray(point) ||
            point.length !== 2 ||
            !point.every(isCollisionCoordinate),
        )
      ) {
        return false;
      }
      const first = footprint[0];
      const last = footprint.at(-1);
      if (
        first[0] !== last[0] ||
        first[1] !== last[1] ||
        polygonArea(footprint) < COORDINATE_PRECISION_M ** 2
      ) {
        return false;
      }
    }
    const bounds = pairBounds(obstacle.footprints.flat());
    if (
      obstacle.bounds[0] !== bounds.minX ||
      obstacle.bounds[1] !== bounds.minZ ||
      obstacle.bounds[2] !== bounds.maxX ||
      obstacle.bounds[3] !== bounds.maxZ ||
      !addCellReferences(expectedCells, bounds, index)
    ) {
      return false;
    }
  }
  return (
    actualPresentationPlacementCount === expectedPresentationPlacementCount &&
    exactCellIndex(collision.cells, expectedCells)
  );
}

function orderedSegment(start, end) {
  return start.x < end.x || (start.x === end.x && start.z <= end.z)
    ? [start, end]
    : [end, start];
}

function validatePedestrianCorridors(collision, navigation) {
  if (
    navigation?.schemaVersion !== 1 ||
    navigation.crs !== "EPSG:32649-local" ||
    !sameOrigin(navigation.origin, collision.origin) ||
    !Array.isArray(navigation?.roadGraph?.nodes) ||
    navigation.roadGraph.nodes.length < 1 ||
    navigation.roadGraph.nodes.length > MAX_NAVIGATION_NODES ||
    !Array.isArray(navigation.roadGraph.edges) ||
    navigation.roadGraph.edges.length > MAX_NAVIGATION_EDGES
  ) {
    return false;
  }
  const nodeById = new Map();
  for (const node of navigation.roadGraph.nodes) {
    if (
      typeof node?.id !== "string" ||
      node.id.length < 1 ||
      node.id.length > 512 ||
      nodeById.has(node.id) ||
      !finiteLocalCoordinate(node.x) ||
      !finiteLocalCoordinate(node.z)
    ) {
      return false;
    }
    nodeById.set(node.id, node);
  }
  const edgeIds = new Set();
  const expectedSegments = new Map();
  for (const edge of navigation.roadGraph.edges) {
    if (
      typeof edge?.id !== "string" ||
      edge.id.length < 1 ||
      edge.id.length > 768 ||
      edgeIds.has(edge.id) ||
      !nodeById.has(edge.from) ||
      !nodeById.has(edge.to) ||
      !Number.isFinite(edge.lengthM) ||
      edge.lengthM <= 0
    ) {
      return false;
    }
    edgeIds.add(edge.id);
    if (edge.access?.pedestrian !== true) continue;
    const [first, second] = orderedSegment(
      nodeById.get(edge.from),
      nodeById.get(edge.to),
    );
    const halfWidthM =
      Number.isFinite(edge.widthM) && edge.widthM > 0 ? edge.widthM / 2 : 1;
    if (halfWidthM > 40) return false;
    const segment = [
      collisionCoordinate(first.x),
      collisionCoordinate(first.z),
      collisionCoordinate(second.x),
      collisionCoordinate(second.z),
      collisionCoordinate(halfWidthM),
    ];
    expectedSegments.set(segment.join(":"), segment);
  }
  const corridors = collision.pedestrianRoadCorridors;
  if (
    !exactKeys(corridors, [
      "representation",
      "halfWidthRule",
      "widthEvidence",
      "segmentCount",
      "cells",
    ]) ||
    corridors.representation !== "pedestrian-centerline-clearance-grid-v1" ||
    corridors.halfWidthRule !== "generated-road-width-half-v1" ||
    corridors.widthEvidence !==
      "navigation-edge-widthM-sourced-or-versioned-inference" ||
    corridors.segmentCount !== expectedSegments.size
  ) {
    return false;
  }
  const expectedCells = new Map();
  for (const segment of [...expectedSegments.values()].sort(
    compareNumberTuples,
  )) {
    const [startX, startZ, endX, endZ, halfWidthM] = segment;
    if (
      !addCellReferences(
        expectedCells,
        {
          minX: Math.min(startX, endX) - halfWidthM,
          minZ: Math.min(startZ, endZ) - halfWidthM,
          maxX: Math.max(startX, endX) + halfWidthM,
          maxZ: Math.max(startZ, endZ) + halfWidthM,
        },
        segment,
      )
    ) {
      return false;
    }
  }
  return exactCellIndex(corridors.cells, expectedCells, compareNumberTuples);
}

function isLegacyCollisionDocument(collision) {
  return (
    ((collision?.schemaVersion === undefined ||
      collision.schemaVersion === 1) &&
      Array.isArray(collision?.obstacles)) ||
    (collision?.schemaVersion === 2 &&
      collision?.representation === "conservative-building-aabb-grid-v1" &&
      Number.isFinite(collision?.cellSizeM) &&
      collision.cellSizeM > 0 &&
      collision.cellSizeM <= 1_024 &&
      collision?.cells &&
      typeof collision.cells === "object" &&
      !Array.isArray(collision.cells))
  );
}

/** Returns true only for legacy documents or fully cross-validated v4 data. */
export function isSupportedCollisionDocument(collision) {
  return (
    isLegacyCollisionDocument(collision) ||
    preparedCityScaleDocuments.has(collision)
  );
}

function manifestRequiresCityScaleCollision(manifest) {
  return (
    CITY_SCALE_COLLISION_RELEASES.has(manifest?.releaseId) ||
    CITY_SCALE_COLLISION_RECIPES.has(
      `${manifest?.recipe?.id}@${manifest?.recipe?.version}`,
    )
  );
}

function collisionSchemaVersion(collision) {
  return collision?.schemaVersion === undefined &&
    Array.isArray(collision?.obstacles)
    ? 1
    : collision?.schemaVersion;
}

/**
 * Binds a collision document to the release selected by trusted runtime
 * configuration as well as the manifest recipe. Legacy documents remain
 * available only to legacy packs; a v3 release cannot downgrade from its
 * required schema-4 presentation-aligned collision product.
 */
export function prepareWorldCollisionForSession({
  collision,
  manifest,
  navigation,
  expectedSchemaVersion,
}) {
  if (
    expectedSchemaVersion !== undefined &&
    ![1, 2, 4].includes(expectedSchemaVersion)
  ) {
    return null;
  }
  const manifestSchemaVersion = manifestRequiresCityScaleCollision(manifest)
    ? 4
    : undefined;
  if (
    expectedSchemaVersion !== undefined &&
    manifestSchemaVersion !== undefined &&
    expectedSchemaVersion !== manifestSchemaVersion
  ) {
    return null;
  }
  const requiredSchemaVersion = expectedSchemaVersion ?? manifestSchemaVersion;
  if (
    requiredSchemaVersion !== undefined &&
    collisionSchemaVersion(collision) !== requiredSchemaVersion
  ) {
    return null;
  }
  if (collision?.schemaVersion === 4) {
    const expectedBuildingCount =
      manifest?.coverage?.normalizedFeatureCounts?.building;
    const buildingPresentation = manifest?.coverage?.buildingPresentation;
    if (
      buildingPresentation?.canonicalBuildingCount !== expectedBuildingCount ||
      buildingPresentation?.collisionFootprintRule !==
        "registered-model-xz-bounds-transformed-v1"
    ) {
      return null;
    }
    return prepareWorldCollisionDocument({
      collision,
      origin: manifest?.coordinateSystem?.origin,
      navigation,
      expectedBuildingCount,
      expectedPresentationPlacementCount: buildingPresentation.placementCount,
    });
  }
  return isLegacyCollisionDocument(collision) ? collision : null;
}

/**
 * Cross-validates and freezes the v4 collision query against its release and
 * navigation products. A null result is fail-closed and must not be queried.
 */
export function prepareWorldCollisionDocument({
  collision,
  origin,
  navigation,
  expectedBuildingCount,
  expectedPresentationPlacementCount,
}) {
  const prepared = preparedCityScaleDocuments.get(collision);
  if (prepared) {
    return prepared.navigation === navigation &&
      prepared.expectedBuildingCount === expectedBuildingCount &&
      prepared.expectedPresentationPlacementCount ===
        expectedPresentationPlacementCount &&
      sameOrigin(prepared.origin, origin)
      ? collision
      : null;
  }
  if (
    !exactKeys(collision, [
      "schemaVersion",
      "crs",
      "origin",
      "representation",
      "cellSizeM",
      "coordinatePrecisionM",
      "coordinatePrecisionRule",
      "presentationRule",
      "presentationCollisionRule",
      "sourceEnvelopeRelationship",
      "presentationPlacementCount",
      "obstacles",
      "cells",
      "pedestrianRoadCorridors",
      "limitations",
    ]) ||
    collision.schemaVersion !== 4 ||
    collision.crs !== "EPSG:32649-local" ||
    !sameOrigin(collision.origin, origin) ||
    collision.representation !== "building-presentation-footprints-grid-v1" ||
    collision.cellSizeM !== CELL_SIZE_M ||
    collision.coordinatePrecisionM !== COORDINATE_PRECISION_M ||
    collision.coordinatePrecisionRule !== "decimal-to-fixed-2-v1" ||
    collision.presentationRule !== "kenney-complete-prefab-in-footprint-v2" ||
    collision.presentationCollisionRule !==
      "registered-model-xz-bounds-transformed-v1" ||
    collision.sourceEnvelopeRelationship !==
      "each-part-fitted-within-canonical-building-envelope-v1" ||
    !Array.isArray(collision.limitations) ||
    collision.limitations.length < 1 ||
    collision.limitations.length > 16 ||
    collision.limitations.some(
      (entry) =>
        typeof entry !== "string" || entry.length < 1 || entry.length > 1_024,
    ) ||
    !validateObstacleIndex(
      collision,
      expectedBuildingCount,
      expectedPresentationPlacementCount,
    ) ||
    !validatePedestrianCorridors(collision, navigation)
  ) {
    return null;
  }
  deepFreeze(navigation);
  deepFreeze(collision);
  preparedCityScaleDocuments.set(collision, {
    expectedBuildingCount,
    expectedPresentationPlacementCount,
    navigation,
    origin: deepFreeze({
      crs: origin.crs,
      eastingM: origin.eastingM,
      northingM: origin.northingM,
    }),
  });
  return collision;
}

export const WORLD_COLLISION_LIMITS = deepFreeze({
  cellSizeM: CELL_SIZE_M,
  coordinatePrecisionM: COORDINATE_PRECISION_M,
  maximumCells: MAX_COLLISION_CELLS,
  maximumFootprintPoints: MAX_COLLISION_FOOTPRINT_POINTS,
  maximumFootprintsPerObstacle: MAX_COLLISION_FOOTPRINTS_PER_OBSTACLE,
  maximumObstacles: MAX_COLLISION_OBSTACLES,
  maximumPresentationPlacements: MAX_COLLISION_PRESENTATION_PLACEMENTS,
  maximumReferencesPerCell: MAX_COLLISION_REFERENCES_PER_CELL,
});
