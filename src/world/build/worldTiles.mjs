// @ts-check

import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";

const DEFAULT_TILE_SIZE_M = 128;
const DEFAULT_PROCESSING_BUFFER_M = 12;
const ALLOWED_TILE_SIZES_M = new Set([64, 128, 256, 512]);
const MAX_FEATURES = 50_000;
const MAX_GEOMETRY_POINTS = 500_000;
const MAX_NAVIGATION_NODES = 250_000;
const MAX_NAVIGATION_EDGES = 250_000;
const MAX_TILES = 4_096;
const MAX_TILE_REFERENCES = 2_000_000;
const MAX_CANDIDATE_TILES_PER_GEOMETRY = 4_096;
const COORDINATE_EPSILON_M = 1e-7;

const LOD_METADATA = deepFreeze([
  {
    id: "street-lod0",
    level: 0,
    minViewDistanceM: 0,
    maxViewDistanceM: 96,
    maxGeometricErrorM: 0.15,
    productRoles: ["render", "collision", "pedestrian-navigation"],
    availability: "indexed-not-generated",
  },
  {
    id: "block-lod1",
    level: 1,
    minViewDistanceM: 72,
    maxViewDistanceM: 384,
    maxGeometricErrorM: 0.8,
    productRoles: ["render", "collision"],
    availability: "indexed-not-generated",
  },
  {
    id: "overview-lod2",
    level: 2,
    minViewDistanceM: 320,
    maxViewDistanceM: null,
    maxGeometricErrorM: 3,
    productRoles: ["render"],
    availability: "indexed-not-generated",
  },
]);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function finiteLocalPoint(point) {
  return (
    point &&
    typeof point === "object" &&
    !Array.isArray(point) &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.z) &&
    (point.y === undefined || Number.isFinite(point.y))
  );
}

function validString(value, maximum = 240) {
  return (
    typeof value === "string" && value.length > 0 && value.length <= maximum
  );
}

function signedIndex(value) {
  return value < 0 ? `n${Math.abs(value)}` : `p${value}`;
}

function tileKey(eastingIndex, northingIndex) {
  return `${eastingIndex}:${northingIndex}`;
}

function tileId(eastingIndex, northingIndex, tileSizeM) {
  return `utm49n-s${tileSizeM}-e${signedIndex(eastingIndex)}-n${signedIndex(
    northingIndex,
  )}`;
}

function tileCoordinatesForPoint(point, tileSizeM) {
  return {
    eastingIndex: Math.floor(point.eastingM / tileSizeM),
    northingIndex: Math.floor(point.northingM / tileSizeM),
  };
}

function tileBounds(eastingIndex, northingIndex, tileSizeM) {
  const minEastingM = eastingIndex * tileSizeM;
  const minNorthingM = northingIndex * tileSizeM;
  return {
    crs: "EPSG:32649",
    minEastingM,
    minNorthingM,
    maxEastingM: minEastingM + tileSizeM,
    maxNorthingM: minNorthingM + tileSizeM,
  };
}

function expandBounds(bounds, distanceM) {
  return {
    crs: "EPSG:32649",
    minEastingM: bounds.minEastingM - distanceM,
    minNorthingM: bounds.minNorthingM - distanceM,
    maxEastingM: bounds.maxEastingM + distanceM,
    maxNorthingM: bounds.maxNorthingM + distanceM,
  };
}

function absolutePoint(localPoint, origin) {
  const point = {
    eastingM: origin.eastingM + localPoint.x,
    northingM: origin.northingM - localPoint.z,
  };
  if (
    point.eastingM < 100_000 ||
    point.eastingM > 900_000 ||
    point.northingM < 0 ||
    point.northingM > 10_000_000
  ) {
    fail(
      "invalid_world_tile_coordinate",
      "Projected world geometry must remain inside the EPSG:32649 coordinate domain.",
    );
  }
  return point;
}

function geometryBounds(points) {
  return points.reduce(
    (result, point) => ({
      crs: "EPSG:32649",
      minEastingM: Math.min(result.minEastingM, point.eastingM),
      minNorthingM: Math.min(result.minNorthingM, point.northingM),
      maxEastingM: Math.max(result.maxEastingM, point.eastingM),
      maxNorthingM: Math.max(result.maxNorthingM, point.northingM),
    }),
    {
      crs: "EPSG:32649",
      minEastingM: Infinity,
      minNorthingM: Infinity,
      maxEastingM: -Infinity,
      maxNorthingM: -Infinity,
    },
  );
}

function normalizeFeature(feature, origin) {
  if (
    !feature ||
    typeof feature !== "object" ||
    Array.isArray(feature) ||
    !validString(feature.id) ||
    !validString(feature.kind, 80)
  ) {
    fail(
      "invalid_world_tile_feature",
      "Every tiled feature requires stable string ID and kind fields.",
    );
  }
  const localGeometry = feature.localGeometry;
  let geometryType;
  let localPoints;
  if (finiteLocalPoint(localGeometry)) {
    geometryType = "Point";
    localPoints = [localGeometry];
  } else if (
    Array.isArray(localGeometry) &&
    localGeometry.length > 0 &&
    localGeometry.every(finiteLocalPoint)
  ) {
    geometryType = feature.kind === "road" ? "LineString" : "Polygon";
    const minimumPoints = geometryType === "LineString" ? 2 : 3;
    if (localGeometry.length < minimumPoints) {
      fail(
        "invalid_world_tile_feature",
        `A ${geometryType} tile feature has too few projected points.`,
      );
    }
    localPoints = localGeometry;
  } else {
    fail(
      "invalid_world_tile_feature",
      "Tiled features require finite projected localGeometry points.",
    );
  }
  if (
    !feature.source ||
    typeof feature.source !== "object" ||
    Array.isArray(feature.source) ||
    !validString(feature.source.registrySourceId) ||
    !validString(feature.source.featureId) ||
    !validString(feature.source.confidence, 40) ||
    !validString(feature.source.pipeline)
  ) {
    fail(
      "invalid_world_tile_provenance",
      "Every tiled feature requires registry, upstream feature, confidence, and pipeline provenance.",
    );
  }
  const source = cloneJson(feature.source, `tile feature ${feature.id} source`);
  const points = localPoints.map((point) => absolutePoint(point, origin));
  return {
    id: feature.id,
    kind: feature.kind,
    geometry: { type: geometryType, points },
    catalog: {
      id: feature.id,
      kind: feature.kind,
      geometryType,
      coordinateCount: points.length,
      bounds: geometryBounds(points),
      source,
      confidence: source.confidence,
    },
  };
}

function pointInsideClosedBounds(point, bounds) {
  return (
    point.eastingM >= bounds.minEastingM - COORDINATE_EPSILON_M &&
    point.eastingM <= bounds.maxEastingM + COORDINATE_EPSILON_M &&
    point.northingM >= bounds.minNorthingM - COORDINATE_EPSILON_M &&
    point.northingM <= bounds.maxNorthingM + COORDINATE_EPSILON_M
  );
}

function segmentIntersectsBounds(start, end, bounds) {
  const deltaEasting = end.eastingM - start.eastingM;
  const deltaNorthing = end.northingM - start.northingM;
  const p = [-deltaEasting, deltaEasting, -deltaNorthing, deltaNorthing];
  const q = [
    start.eastingM - bounds.minEastingM,
    bounds.maxEastingM - start.eastingM,
    start.northingM - bounds.minNorthingM,
    bounds.maxNorthingM - start.northingM,
  ];
  let minimum = 0;
  let maximum = 1;
  for (let index = 0; index < p.length; index += 1) {
    if (Math.abs(p[index]) <= COORDINATE_EPSILON_M) {
      if (q[index] < -COORDINATE_EPSILON_M) return false;
      continue;
    }
    const ratio = q[index] / p[index];
    if (p[index] < 0) minimum = Math.max(minimum, ratio);
    else maximum = Math.min(maximum, ratio);
    if (minimum - maximum > COORDINATE_EPSILON_M) return false;
  }
  return true;
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (
    let index = 0, previous = polygon.length - 1;
    index < polygon.length;
    previous = index, index += 1
  ) {
    const current = polygon[index];
    const prior = polygon[previous];
    if (
      current.northingM > point.northingM !==
        prior.northingM > point.northingM &&
      point.eastingM <
        ((prior.eastingM - current.eastingM) *
          (point.northingM - current.northingM)) /
          (prior.northingM - current.northingM) +
          current.eastingM
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function geometryIntersectsBounds(geometry, bounds) {
  if (geometry.type === "Point") {
    return pointInsideClosedBounds(geometry.points[0], bounds);
  }
  if (geometry.points.some((point) => pointInsideClosedBounds(point, bounds))) {
    return true;
  }
  for (let index = 0; index < geometry.points.length - 1; index += 1) {
    if (
      segmentIntersectsBounds(
        geometry.points[index],
        geometry.points[index + 1],
        bounds,
      )
    ) {
      return true;
    }
  }
  if (geometry.type !== "Polygon") return false;
  const last = geometry.points.at(-1);
  const first = geometry.points[0];
  if (last !== first && segmentIntersectsBounds(last, first, bounds))
    return true;
  return [
    { eastingM: bounds.minEastingM, northingM: bounds.minNorthingM },
    { eastingM: bounds.maxEastingM, northingM: bounds.minNorthingM },
    { eastingM: bounds.maxEastingM, northingM: bounds.maxNorthingM },
    { eastingM: bounds.minEastingM, northingM: bounds.maxNorthingM },
  ].some((corner) => pointInPolygon(corner, geometry.points));
}

function candidateTileCoordinates(geometry, tileSizeM, processingBufferM) {
  if (geometry.type === "Point" && processingBufferM === 0) {
    return [tileCoordinatesForPoint(geometry.points[0], tileSizeM)];
  }
  const envelope = geometryBounds(geometry.points);
  const minimumEastingIndex = Math.floor(
    (envelope.minEastingM - processingBufferM) / tileSizeM,
  );
  const maximumEastingIndex = Math.floor(
    (envelope.maxEastingM + processingBufferM) / tileSizeM,
  );
  const minimumNorthingIndex = Math.floor(
    (envelope.minNorthingM - processingBufferM) / tileSizeM,
  );
  const maximumNorthingIndex = Math.floor(
    (envelope.maxNorthingM + processingBufferM) / tileSizeM,
  );
  const candidateCount =
    (maximumEastingIndex - minimumEastingIndex + 1) *
    (maximumNorthingIndex - minimumNorthingIndex + 1);
  if (candidateCount > MAX_CANDIDATE_TILES_PER_GEOMETRY) {
    fail(
      "world_tile_budget_exceeded",
      "One geometry spans too many candidate world tiles.",
    );
  }
  const candidates = [];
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
      const bounds = expandBounds(
        tileBounds(eastingIndex, northingIndex, tileSizeM),
        processingBufferM,
      );
      if (geometryIntersectsBounds(geometry, bounds)) {
        candidates.push({ eastingIndex, northingIndex });
      }
    }
  }
  return candidates;
}

function assertOrigin(origin) {
  if (
    !origin ||
    typeof origin !== "object" ||
    Array.isArray(origin) ||
    origin.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    origin.eastingM < 100_000 ||
    origin.eastingM > 900_000 ||
    origin.northingM < 0 ||
    origin.northingM > 10_000_000
  ) {
    fail(
      "invalid_world_tile_origin",
      "World tiles require a finite EPSG:32649 local-frame origin.",
    );
  }
}

function assertConfiguration(tileSizeM, processingBufferM) {
  if (!ALLOWED_TILE_SIZES_M.has(tileSizeM)) {
    fail(
      "invalid_world_tile_config",
      `Tile size must be one of ${[...ALLOWED_TILE_SIZES_M].join(", ")} metres.`,
    );
  }
  if (
    !Number.isFinite(processingBufferM) ||
    processingBufferM < 0 ||
    processingBufferM > tileSizeM / 4
  ) {
    fail(
      "invalid_world_tile_config",
      "Processing buffer must be finite, non-negative, and at most one quarter of a tile.",
    );
  }
}

function normalizeFeatures(features, origin) {
  if (!Array.isArray(features)) {
    fail("invalid_world_tile_input", "World tile features must be an array.");
  }
  if (features.length > MAX_FEATURES) {
    fail(
      "world_tile_budget_exceeded",
      `World tiles accept at most ${MAX_FEATURES} canonical features.`,
    );
  }
  const normalized = features.map((feature) =>
    normalizeFeature(feature, origin),
  );
  const pointCount = normalized.reduce(
    (count, feature) => count + feature.geometry.points.length,
    0,
  );
  if (pointCount > MAX_GEOMETRY_POINTS) {
    fail(
      "world_tile_budget_exceeded",
      `World tile geometry exceeds ${MAX_GEOMETRY_POINTS} projected points.`,
    );
  }
  normalized.sort((left, right) => left.id.localeCompare(right.id));
  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index - 1].id === normalized[index].id) {
      fail(
        "invalid_world_tile_feature",
        `Duplicate canonical feature ID: ${normalized[index].id}.`,
      );
    }
  }
  return normalized;
}

function normalizeNavigation(navigationGraph, origin, featuresById) {
  if (
    !navigationGraph ||
    typeof navigationGraph !== "object" ||
    Array.isArray(navigationGraph) ||
    navigationGraph.coordinateSystem !== "EPSG:32649-local" ||
    !Array.isArray(navigationGraph.nodes) ||
    !Array.isArray(navigationGraph.edges) ||
    !validString(navigationGraph.ruleVersion)
  ) {
    fail(
      "invalid_world_tile_navigation",
      "World tiles require an EPSG:32649-local navigation graph.",
    );
  }
  if (
    navigationGraph.nodes.length > MAX_NAVIGATION_NODES ||
    navigationGraph.edges.length > MAX_NAVIGATION_EDGES
  ) {
    fail(
      "world_tile_budget_exceeded",
      "Pedestrian navigation exceeds the world tile node or edge budget.",
    );
  }
  const nodesById = new Map();
  for (const node of navigationGraph.nodes) {
    if (!node || !validString(node.id) || !finiteLocalPoint(node)) {
      fail(
        "invalid_world_tile_navigation",
        "Navigation nodes require stable IDs and finite projected coordinates.",
      );
    }
    if (nodesById.has(node.id)) {
      fail(
        "invalid_world_tile_navigation",
        `Duplicate navigation node ID: ${node.id}.`,
      );
    }
    nodesById.set(node.id, {
      id: node.id,
      position: { crs: "EPSG:32649", ...absolutePoint(node, origin) },
      confidence: "inferred",
      ruleIds: [navigationGraph.ruleVersion, "pedestrian-centerline-node-v1"],
    });
  }
  const edges = [];
  const edgeIds = new Set();
  const usedNodeIds = new Set();
  for (const edge of navigationGraph.edges) {
    if (
      !edge ||
      !validString(edge.id) ||
      !validString(edge.from) ||
      !validString(edge.to) ||
      edge.from === edge.to ||
      !nodesById.has(edge.from) ||
      !nodesById.has(edge.to) ||
      !edge.access ||
      typeof edge.access.pedestrian !== "boolean"
    ) {
      fail(
        "invalid_world_tile_navigation",
        "Navigation edges require stable IDs, known distinct nodes, and pedestrian access metadata.",
      );
    }
    if (edgeIds.has(edge.id)) {
      fail(
        "invalid_world_tile_navigation",
        `Duplicate navigation edge ID: ${edge.id}.`,
      );
    }
    edgeIds.add(edge.id);
    if (!edge.access.pedestrian) continue;
    const road = featuresById.get(edge.roadFeatureId);
    if (!road || road.kind !== "road") {
      fail(
        "invalid_world_tile_provenance",
        `Pedestrian edge ${edge.id} must reference a canonical road feature.`,
      );
    }
    if (
      !validString(edge.confidence, 40) ||
      !Array.isArray(edge.ruleIds) ||
      edge.ruleIds.length === 0 ||
      edge.ruleIds.some((ruleId) => !validString(ruleId)) ||
      !Number.isFinite(edge.lengthM) ||
      edge.lengthM <= 0 ||
      !Number.isFinite(edge.headingRad) ||
      (edge.widthM !== null &&
        edge.widthM !== undefined &&
        (!Number.isFinite(edge.widthM) || edge.widthM <= 0)) ||
      (edge.name !== null &&
        edge.name !== undefined &&
        typeof edge.name !== "string") ||
      (edge.highway !== null &&
        edge.highway !== undefined &&
        typeof edge.highway !== "string")
    ) {
      fail(
        "invalid_world_tile_navigation",
        "Pedestrian edges require confidence and rule provenance.",
      );
    }
    const start = nodesById.get(edge.from).position;
    const end = nodesById.get(edge.to).position;
    if (
      Math.hypot(
        end.eastingM - start.eastingM,
        end.northingM - start.northingM,
      ) <= COORDINATE_EPSILON_M
    ) {
      fail(
        "invalid_world_tile_navigation",
        "Pedestrian edges must have non-zero projected length.",
      );
    }
    usedNodeIds.add(edge.from);
    usedNodeIds.add(edge.to);
    edges.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      roadFeatureId: edge.roadFeatureId,
      name: edge.name ?? null,
      highway: edge.highway ?? "unclassified",
      widthM: edge.widthM ?? null,
      lengthM: edge.lengthM,
      headingRad: edge.headingRad,
      access: cloneJson(edge.access, `pedestrian edge ${edge.id} access`),
      confidence: edge.confidence,
      ruleIds: [...edge.ruleIds],
    });
  }
  edges.sort((left, right) => left.id.localeCompare(right.id));
  const nodes = [...usedNodeIds]
    .map((id) => nodesById.get(id))
    .sort((left, right) => left.id.localeCompare(right.id));
  const pedestrianNodeById = new Map(nodes.map((node) => [node.id, node]));
  return { nodes, edges, nodesById: pedestrianNodeById };
}

function createInternalTile(eastingIndex, northingIndex, tileSizeM, bufferM) {
  const bounds = tileBounds(eastingIndex, northingIndex, tileSizeM);
  return {
    id: tileId(eastingIndex, northingIndex, tileSizeM),
    eastingIndex,
    northingIndex,
    bounds,
    processingBounds: expandBounds(bounds, bufferM),
    coreFeatureIds: new Set(),
    featureIds: new Set(),
    coreNodeIds: new Set(),
    nodeIds: new Set(),
    coreEdgeIds: new Set(),
    edgeIds: new Set(),
    portalIds: new Set(),
    neighborIds: new Set(),
  };
}

function internalTileSort(left, right) {
  return (
    left.eastingIndex - right.eastingIndex ||
    left.northingIndex - right.northingIndex
  );
}

function geometryForEdge(edge, nodesById) {
  return {
    type: "LineString",
    points: [
      nodesById.get(edge.from).position,
      nodesById.get(edge.to).position,
    ],
  };
}

function internalCrossingEvents(start, end, tileSizeM) {
  const events = new Map();
  const addAxisEvents = (startValue, endValue, axis) => {
    if (Math.abs(endValue - startValue) <= COORDINATE_EPSILON_M) return;
    const minimum = Math.min(startValue, endValue);
    const maximum = Math.max(startValue, endValue);
    for (
      let index = Math.floor(minimum / tileSizeM) + 1;
      index * tileSizeM < maximum - COORDINATE_EPSILON_M;
      index += 1
    ) {
      const coordinate = index * tileSizeM;
      const parameter = (coordinate - startValue) / (endValue - startValue);
      if (
        parameter <= COORDINATE_EPSILON_M ||
        parameter >= 1 - COORDINATE_EPSILON_M
      ) {
        continue;
      }
      const key = parameter.toFixed(12);
      const event = events.get(key) || { parameter, axes: new Set() };
      event.axes.add(axis);
      events.set(key, event);
    }
  };
  addAxisEvents(start.eastingM, end.eastingM, "easting");
  addAxisEvents(start.northingM, end.northingM, "northing");
  return [...events.values()].sort(
    (left, right) => left.parameter - right.parameter,
  );
}

function interpolate(start, end, parameter) {
  return {
    eastingM: start.eastingM + (end.eastingM - start.eastingM) * parameter,
    northingM: start.northingM + (end.northingM - start.northingM) * parameter,
  };
}

function roundedMillimetres(value) {
  return Math.round(value * 1_000);
}

function positionToken(position) {
  return `e${signedIndex(roundedMillimetres(position.eastingM))}-n${signedIndex(
    roundedMillimetres(position.northingM),
  )}`;
}

function roundedPosition(position) {
  return {
    crs: "EPSG:32649",
    eastingM: Math.round(position.eastingM * 1_000_000) / 1_000_000,
    northingM: Math.round(position.northingM * 1_000_000) / 1_000_000,
  };
}

function crossingPortals(edges, nodesById, tilesByKey, tileSizeM) {
  const portals = [];
  for (const edge of edges) {
    const start = nodesById.get(edge.from).position;
    const end = nodesById.get(edge.to).position;
    const lengthM = Math.hypot(
      end.eastingM - start.eastingM,
      end.northingM - start.northingM,
    );
    for (const event of internalCrossingEvents(start, end, tileSizeM)) {
      const parameterOffset = Math.min(
        event.parameter / 2,
        (1 - event.parameter) / 2,
        Math.max(1e-9, 0.001 / lengthM),
      );
      const before = interpolate(start, end, event.parameter - parameterOffset);
      const after = interpolate(start, end, event.parameter + parameterOffset);
      const beforeTile = tileCoordinatesForPoint(before, tileSizeM);
      const afterTile = tileCoordinatesForPoint(after, tileSizeM);
      const adjacentKeys = [
        tileKey(beforeTile.eastingIndex, beforeTile.northingIndex),
        tileKey(afterTile.eastingIndex, afterTile.northingIndex),
      ];
      const adjacentTiles = [
        ...new Set(
          adjacentKeys
            .map((key) => tilesByKey.get(key))
            .filter(Boolean)
            .map((tile) => tile.id),
        ),
      ].sort();
      if (adjacentTiles.length < 2) continue;
      const position = interpolate(start, end, event.parameter);
      portals.push({
        id: `ped-portal-edge-${edge.id}-${positionToken(position)}`,
        kind: "edge-crossing",
        position: roundedPosition(position),
        boundaryAxes: [...event.axes].sort(),
        adjacentTileIds: adjacentTiles,
        edgeIds: [edge.id],
        roadFeatureIds: [edge.roadFeatureId],
        confidence: edge.confidence,
        ruleIds: [...edge.ruleIds],
      });
    }
  }
  return portals;
}

function coordinateOnGrid(value, tileSizeM) {
  return (
    Math.abs(value / tileSizeM - Math.round(value / tileSizeM)) <=
    COORDINATE_EPSILON_M
  );
}

function boundaryNodePortals(edges, nodesById, tilesByKey, tileSizeM) {
  const incidentEdges = new Map();
  for (const edge of edges) {
    for (const nodeId of [edge.from, edge.to]) {
      if (!incidentEdges.has(nodeId)) incidentEdges.set(nodeId, []);
      incidentEdges.get(nodeId).push(edge);
    }
  }
  const portals = [];
  for (const [nodeId, incidents] of incidentEdges) {
    const node = nodesById.get(nodeId);
    const axes = [];
    if (coordinateOnGrid(node.position.eastingM, tileSizeM))
      axes.push("easting");
    if (coordinateOnGrid(node.position.northingM, tileSizeM)) {
      axes.push("northing");
    }
    if (axes.length === 0) continue;
    const incidentIds = new Set(incidents.map(({ id }) => id));
    const base = tileCoordinatesForPoint(node.position, tileSizeM);
    const eastingIndices = [base.eastingIndex];
    const northingIndices = [base.northingIndex];
    if (axes.includes("easting")) eastingIndices.push(base.eastingIndex - 1);
    if (axes.includes("northing")) northingIndices.push(base.northingIndex - 1);
    const adjacentTileIds = [];
    for (const eastingIndex of eastingIndices) {
      for (const northingIndex of northingIndices) {
        const tile = tilesByKey.get(tileKey(eastingIndex, northingIndex));
        if (
          tile &&
          [...tile.coreEdgeIds].some((edgeId) => incidentIds.has(edgeId))
        ) {
          adjacentTileIds.push(tile.id);
        }
      }
    }
    adjacentTileIds.sort();
    if (adjacentTileIds.length < 2) continue;
    const roadFeatureIds = [
      ...new Set(incidents.map(({ roadFeatureId }) => roadFeatureId)),
    ].sort();
    const ruleIds = [
      ...new Set(incidents.flatMap(({ ruleIds }) => ruleIds)),
    ].sort();
    portals.push({
      id: `ped-portal-node-${nodeId}`,
      kind: "boundary-node",
      position: roundedPosition(node.position),
      boundaryAxes: axes,
      adjacentTileIds,
      edgeIds: [...incidentIds].sort(),
      roadFeatureIds,
      confidence: incidents.every(({ confidence }) => confidence === "sourced")
        ? "sourced"
        : "inferred",
      ruleIds,
    });
  }
  return portals;
}

function setIntersection(left, right) {
  return [...left].filter((value) => right.has(value));
}

function bufferedSeamReferences(left, right, coreProperty, bufferedProperty) {
  return [
    ...new Set([
      ...setIntersection(left[coreProperty], right[bufferedProperty]),
      ...setIntersection(right[coreProperty], left[bufferedProperty]),
    ]),
  ].sort();
}

function createSeams(tiles, tilesByKey) {
  const portalsByTilePair = new Map();
  const tileIdsByPortal = new Map();
  for (const tile of tiles) {
    for (const portalId of tile.portalIds) {
      if (!tileIdsByPortal.has(portalId)) {
        tileIdsByPortal.set(portalId, []);
      }
      tileIdsByPortal.get(portalId).push(tile.id);
    }
  }
  for (const [portalId, tileIds] of tileIdsByPortal) {
    tileIds.sort();
    for (let left = 0; left < tileIds.length; left += 1) {
      for (let right = left + 1; right < tileIds.length; right += 1) {
        const key = [tileIds[left], tileIds[right]].join("|");
        if (!portalsByTilePair.has(key)) portalsByTilePair.set(key, new Set());
        portalsByTilePair.get(key).add(portalId);
      }
    }
  }
  const seams = [];
  for (const tile of tiles) {
    for (const direction of [
      { east: 1, north: 0, axis: "easting" },
      { east: 0, north: 1, axis: "northing" },
    ]) {
      const neighbor = tilesByKey.get(
        tileKey(
          tile.eastingIndex + direction.east,
          tile.northingIndex + direction.north,
        ),
      );
      if (!neighbor) continue;
      tile.neighborIds.add(neighbor.id);
      neighbor.neighborIds.add(tile.id);
      const pairKey = [tile.id, neighbor.id].sort().join("|");
      const boundary =
        direction.axis === "easting"
          ? {
              crs: "EPSG:32649",
              minEastingM: tile.bounds.maxEastingM,
              maxEastingM: tile.bounds.maxEastingM,
              minNorthingM: tile.bounds.minNorthingM,
              maxNorthingM: tile.bounds.maxNorthingM,
            }
          : {
              crs: "EPSG:32649",
              minEastingM: tile.bounds.minEastingM,
              maxEastingM: tile.bounds.maxEastingM,
              minNorthingM: tile.bounds.maxNorthingM,
              maxNorthingM: tile.bounds.maxNorthingM,
            };
      seams.push({
        id: `seam-${tile.id}-${neighbor.id}`,
        tileIds: [tile.id, neighbor.id].sort(),
        axis: direction.axis,
        boundary,
        featureIds: bufferedSeamReferences(
          tile,
          neighbor,
          "coreFeatureIds",
          "featureIds",
        ),
        pedestrianEdgeIds: bufferedSeamReferences(
          tile,
          neighbor,
          "coreEdgeIds",
          "edgeIds",
        ),
        boundaryPortalIds: [...(portalsByTilePair.get(pairKey) || [])].sort(),
      });
    }
  }
  seams.sort((left, right) => left.id.localeCompare(right.id));
  return seams;
}

function publicTile(tile) {
  return {
    id: tile.id,
    grid: {
      eastingIndex: tile.eastingIndex,
      northingIndex: tile.northingIndex,
    },
    bounds: tile.bounds,
    processingBounds: tile.processingBounds,
    lodIds: LOD_METADATA.map(({ id }) => id),
    featureIds: [...tile.featureIds].sort(),
    coreFeatureIds: [...tile.coreFeatureIds].sort(),
    pedestrianNavigation: {
      nodeIds: [...tile.nodeIds].sort(),
      coreNodeIds: [...tile.coreNodeIds].sort(),
      edgeIds: [...tile.edgeIds].sort(),
      coreEdgeIds: [...tile.coreEdgeIds].sort(),
      boundaryPortalIds: [...tile.portalIds].sort(),
    },
    neighborTileIds: [...tile.neighborIds].sort(),
  };
}

function assertIndexShape(index) {
  if (
    !index ||
    typeof index !== "object" ||
    Array.isArray(index) ||
    !Array.isArray(index.tiles) ||
    !Array.isArray(index.seams) ||
    !Array.isArray(index.featureCatalog) ||
    !index.pedestrianNavigation ||
    !Array.isArray(index.pedestrianNavigation.nodes) ||
    !Array.isArray(index.pedestrianNavigation.edges) ||
    !Array.isArray(index.pedestrianNavigation.boundaryPortals) ||
    index.tiles.some(
      (tile) =>
        !tile ||
        !validString(tile.id) ||
        !Array.isArray(tile.featureIds) ||
        !Array.isArray(tile.coreFeatureIds) ||
        !Array.isArray(tile.neighborTileIds) ||
        !tile.pedestrianNavigation ||
        !Array.isArray(tile.pedestrianNavigation.nodeIds) ||
        !Array.isArray(tile.pedestrianNavigation.coreNodeIds) ||
        !Array.isArray(tile.pedestrianNavigation.edgeIds) ||
        !Array.isArray(tile.pedestrianNavigation.coreEdgeIds) ||
        !Array.isArray(tile.pedestrianNavigation.boundaryPortalIds),
    )
  ) {
    fail(
      "invalid_world_tile_index",
      "Seam validation requires a complete world tile index.",
    );
  }
}

/**
 * Revalidates the referential side of tile seam continuity. The builder uses
 * canonical geometry to create seam claims; this validator proves that both
 * neighboring tile records retain every claimed buffered reference and portal.
 */
export function validateWorldTileSeams(index) {
  assertIndexShape(index);
  const tileById = new Map(index.tiles.map((tile) => [tile.id, tile]));
  const featureIds = new Set(index.featureCatalog.map(({ id }) => id));
  const nodeIds = new Set(index.pedestrianNavigation.nodes.map(({ id }) => id));
  const edgeIds = new Set(index.pedestrianNavigation.edges.map(({ id }) => id));
  const portalIds = new Set(
    index.pedestrianNavigation.boundaryPortals.map(({ id }) => id),
  );
  let navigationCatalogReferenceChecks = 0;
  let navigationCatalogReferenceFailures = 0;
  for (const edge of index.pedestrianNavigation.edges) {
    for (const nodeId of [edge.from, edge.to]) {
      navigationCatalogReferenceChecks += 1;
      if (!nodeIds.has(nodeId)) navigationCatalogReferenceFailures += 1;
    }
    navigationCatalogReferenceChecks += 1;
    if (!featureIds.has(edge.roadFeatureId)) {
      navigationCatalogReferenceFailures += 1;
    }
  }
  let orphanReferenceChecks = 0;
  let orphanReferenceFailures = index.tiles.length - tileById.size;
  for (const tile of index.tiles) {
    for (const id of [...tile.featureIds, ...tile.coreFeatureIds]) {
      orphanReferenceChecks += 1;
      if (!featureIds.has(id)) orphanReferenceFailures += 1;
    }
    for (const id of [
      ...tile.pedestrianNavigation.nodeIds,
      ...tile.pedestrianNavigation.coreNodeIds,
    ]) {
      orphanReferenceChecks += 1;
      if (!nodeIds.has(id)) orphanReferenceFailures += 1;
    }
    for (const id of [
      ...tile.pedestrianNavigation.edgeIds,
      ...tile.pedestrianNavigation.coreEdgeIds,
    ]) {
      orphanReferenceChecks += 1;
      if (!edgeIds.has(id)) orphanReferenceFailures += 1;
    }
    for (const id of tile.pedestrianNavigation.boundaryPortalIds) {
      orphanReferenceChecks += 1;
      if (!portalIds.has(id)) orphanReferenceFailures += 1;
    }
  }

  let neighborSymmetryChecks = 0;
  let neighborSymmetryFailures = 0;
  for (const tile of index.tiles) {
    for (const neighborId of tile.neighborTileIds) {
      neighborSymmetryChecks += 1;
      const neighbor = tileById.get(neighborId);
      if (!neighbor || !neighbor.neighborTileIds.includes(tile.id)) {
        neighborSymmetryFailures += 1;
      }
    }
  }

  let featureReferenceChecks = 0;
  let featureReferenceFailures = 0;
  let pedestrianEdgeReferenceChecks = 0;
  let pedestrianEdgeReferenceFailures = 0;
  let seamPortalReferenceChecks = 0;
  let seamPortalReferenceFailures = 0;
  let seamTopologyFailures = 0;
  for (const seam of index.seams) {
    const seamTiles = seam.tileIds.map((id) => tileById.get(id));
    if (seamTiles.some((tile) => !tile)) {
      seamTopologyFailures += 1;
      featureReferenceFailures += seam.featureIds.length;
      pedestrianEdgeReferenceFailures += seam.pedestrianEdgeIds.length;
      seamPortalReferenceFailures += seam.boundaryPortalIds.length;
      continue;
    }
    for (const id of seam.featureIds) {
      featureReferenceChecks += seamTiles.length;
      featureReferenceFailures += seamTiles.filter(
        (tile) => !tile.featureIds.includes(id),
      ).length;
    }
    for (const id of seam.pedestrianEdgeIds) {
      pedestrianEdgeReferenceChecks += seamTiles.length;
      pedestrianEdgeReferenceFailures += seamTiles.filter(
        (tile) => !tile.pedestrianNavigation.edgeIds.includes(id),
      ).length;
    }
    for (const id of seam.boundaryPortalIds) {
      seamPortalReferenceChecks += seamTiles.length;
      seamPortalReferenceFailures += seamTiles.filter(
        (tile) => !tile.pedestrianNavigation.boundaryPortalIds.includes(id),
      ).length;
    }
  }

  let portalReferenceChecks = 0;
  let portalReferenceFailures = 0;
  let matchedBoundaryPortals = 0;
  for (const portal of index.pedestrianNavigation.boundaryPortals) {
    let failures = portal.adjacentTileIds.length < 2 ? 1 : 0;
    for (const edgeId of portal.edgeIds) {
      portalReferenceChecks += 1;
      if (!edgeIds.has(edgeId)) failures += 1;
    }
    for (const featureId of portal.roadFeatureIds) {
      portalReferenceChecks += 1;
      if (!featureIds.has(featureId)) failures += 1;
    }
    for (const adjacentTileId of portal.adjacentTileIds) {
      portalReferenceChecks += 1;
      const tile = tileById.get(adjacentTileId);
      if (
        !tile ||
        !tile.pedestrianNavigation.boundaryPortalIds.includes(portal.id)
      ) {
        failures += 1;
      }
    }
    if (failures === 0) matchedBoundaryPortals += 1;
    portalReferenceFailures += failures;
  }
  const totalFailures =
    navigationCatalogReferenceFailures +
    orphanReferenceFailures +
    neighborSymmetryFailures +
    seamTopologyFailures +
    featureReferenceFailures +
    pedestrianEdgeReferenceFailures +
    seamPortalReferenceFailures +
    portalReferenceFailures;
  return deepFreeze({
    status: totalFailures === 0 ? "pass" : "fail",
    tileCount: index.tiles.length,
    seamCount: index.seams.length,
    boundaryPortalCount: index.pedestrianNavigation.boundaryPortals.length,
    matchedBoundaryPortals,
    unmatchedBoundaryPortals:
      index.pedestrianNavigation.boundaryPortals.length -
      matchedBoundaryPortals,
    navigationCatalogReferenceChecks,
    navigationCatalogReferenceFailures,
    orphanReferenceChecks,
    orphanReferenceFailures,
    neighborSymmetryChecks,
    neighborSymmetryFailures,
    featureReferenceChecks,
    featureReferenceFailures,
    pedestrianEdgeReferenceChecks,
    pedestrianEdgeReferenceFailures,
    seamPortalReferenceChecks,
    seamPortalReferenceFailures,
    seamTopologyFailures,
    portalReferenceChecks,
    portalReferenceFailures,
  });
}

/**
 * Builds a deterministic fixed-grid index from current semantic features and
 * the derived pedestrian road-centerline graph. Geometry stays canonical in
 * the semantic product; tiles store stable references plus processing-buffer
 * membership and boundary portals for later artifact generation.
 */
export function createWorldTileIndex(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail(
      "invalid_world_tile_input",
      "World tile input must be a configuration object.",
    );
  }
  const {
    releaseId,
    origin,
    features,
    navigationGraph,
    tileSizeM = DEFAULT_TILE_SIZE_M,
    processingBufferM = DEFAULT_PROCESSING_BUFFER_M,
  } = input;
  if (!validString(releaseId)) {
    fail(
      "invalid_world_tile_input",
      "World tiles require a stable release ID.",
    );
  }
  assertOrigin(origin);
  assertConfiguration(tileSizeM, processingBufferM);
  const normalizedFeatures = normalizeFeatures(features, origin);
  const featuresById = new Map(
    normalizedFeatures.map((feature) => [feature.id, feature]),
  );
  const navigation = normalizeNavigation(navigationGraph, origin, featuresById);
  const tilesByKey = new Map();
  let tileReferenceCount = 0;
  const addTileReference = (set, id) => {
    if (set.has(id)) return;
    tileReferenceCount += 1;
    if (tileReferenceCount > MAX_TILE_REFERENCES) {
      fail(
        "world_tile_budget_exceeded",
        `World tile output exceeds ${MAX_TILE_REFERENCES} indexed references.`,
      );
    }
    set.add(id);
  };
  const ensureTile = ({ eastingIndex, northingIndex }) => {
    const key = tileKey(eastingIndex, northingIndex);
    if (!tilesByKey.has(key)) {
      if (tilesByKey.size >= MAX_TILES) {
        fail(
          "world_tile_budget_exceeded",
          `World tile output exceeds ${MAX_TILES} tiles.`,
        );
      }
      tilesByKey.set(
        key,
        createInternalTile(
          eastingIndex,
          northingIndex,
          tileSizeM,
          processingBufferM,
        ),
      );
    }
    return tilesByKey.get(key);
  };

  for (const feature of normalizedFeatures) {
    for (const coordinates of candidateTileCoordinates(
      feature.geometry,
      tileSizeM,
      0,
    )) {
      addTileReference(ensureTile(coordinates).coreFeatureIds, feature.id);
    }
  }
  for (const node of navigation.nodes) {
    const coordinates = tileCoordinatesForPoint(node.position, tileSizeM);
    addTileReference(ensureTile(coordinates).coreNodeIds, node.id);
  }
  for (const edge of navigation.edges) {
    const geometry = geometryForEdge(edge, navigation.nodesById);
    for (const coordinates of candidateTileCoordinates(
      geometry,
      tileSizeM,
      0,
    )) {
      addTileReference(ensureTile(coordinates).coreEdgeIds, edge.id);
    }
  }

  for (const feature of normalizedFeatures) {
    for (const coordinates of candidateTileCoordinates(
      feature.geometry,
      tileSizeM,
      processingBufferM,
    )) {
      const tile = tilesByKey.get(
        tileKey(coordinates.eastingIndex, coordinates.northingIndex),
      );
      if (tile) addTileReference(tile.featureIds, feature.id);
    }
  }
  for (const node of navigation.nodes) {
    const geometry = { type: "Point", points: [node.position] };
    for (const coordinates of candidateTileCoordinates(
      geometry,
      tileSizeM,
      processingBufferM,
    )) {
      const tile = tilesByKey.get(
        tileKey(coordinates.eastingIndex, coordinates.northingIndex),
      );
      if (tile) addTileReference(tile.nodeIds, node.id);
    }
  }
  for (const edge of navigation.edges) {
    const geometry = geometryForEdge(edge, navigation.nodesById);
    for (const coordinates of candidateTileCoordinates(
      geometry,
      tileSizeM,
      processingBufferM,
    )) {
      const tile = tilesByKey.get(
        tileKey(coordinates.eastingIndex, coordinates.northingIndex),
      );
      if (tile) addTileReference(tile.edgeIds, edge.id);
    }
  }

  const internalTiles = [...tilesByKey.values()].sort(internalTileSort);
  const portals = [
    ...crossingPortals(
      navigation.edges,
      navigation.nodesById,
      tilesByKey,
      tileSizeM,
    ),
    ...boundaryNodePortals(
      navigation.edges,
      navigation.nodesById,
      tilesByKey,
      tileSizeM,
    ),
  ].sort((left, right) => left.id.localeCompare(right.id));
  const tileById = new Map(internalTiles.map((tile) => [tile.id, tile]));
  for (const portal of portals) {
    for (const adjacentTileId of portal.adjacentTileIds) {
      tileById.get(adjacentTileId)?.portalIds.add(portal.id);
    }
  }
  const seams = createSeams(internalTiles, tilesByKey);
  const tiles = internalTiles.map(publicTile);
  const provisionalIndex = {
    schemaVersion: 1,
    productKind: "world-tile-index",
    releaseId,
    coordinateSystem: {
      crs: "EPSG:32649",
      inputFrame: "EPSG:32649-local",
      localAxes: "X=east, Y=up, -Z=north",
      origin: cloneJson(origin, "world tile origin"),
    },
    grid: {
      scheme: "global-zero-anchored-square-grid-v1",
      tileSizeM,
      processingBufferM,
      coreBoundsPolicy:
        "Point ownership uses floor indices; lines and polygons conservatively reference every touched core tile.",
    },
    lods: LOD_METADATA,
    featureCatalog: normalizedFeatures.map(({ catalog }) => catalog),
    pedestrianNavigation: {
      productKind: "pedestrian-centerline-navigation-tiles",
      sourceRuleVersion: navigationGraph.ruleVersion,
      nodes: navigation.nodes,
      edges: navigation.edges,
      boundaryPortals: portals,
      limitations: [
        "This product indexes a pedestrian road-centerline graph and boundary portals; it is not a navmesh or a set of walkable polygons.",
        "Canonical feature and edge geometry is referenced by stable ID and is not clipped or simplified by this index.",
      ],
    },
    tiles,
    seams,
    counts: {
      tiles: tiles.length,
      featureCatalogEntries: normalizedFeatures.length,
      featureTileReferences: tiles.reduce(
        (count, tile) => count + tile.featureIds.length,
        0,
      ),
      pedestrianNodes: navigation.nodes.length,
      pedestrianEdges: navigation.edges.length,
      boundaryPortals: portals.length,
      seams: seams.length,
    },
    limitations: [
      "LOD entries are deterministic product metadata; render, collision, and navigation tile artifacts are not generated by this module.",
      "Processing-buffer membership supports later seam-safe clipping, but does not itself prove render, collision, or walkability continuity.",
    ],
  };
  const seamValidation = validateWorldTileSeams(provisionalIndex);
  return deepFreeze({ ...provisionalIndex, seamValidation });
}

/**
 * Adds content-addressable preview render-product references after their GLB
 * bytes have been generated. Keeping this as a second pure step avoids a hash
 * cycle between the tile index and the manifest artifact catalogue.
 */
export function attachWorldTileRenderProducts(
  indexInput,
  productsInput,
  validationInput,
) {
  const index = cloneJson(indexInput, "world tile index");
  const products = cloneJson(productsInput, "world tile render products");
  const validation = cloneJson(validationInput, "world tile render validation");
  assertIndexShape(index);
  if (
    index.schemaVersion !== 1 ||
    index.productKind !== "world-tile-index" ||
    index.seamValidation?.status !== "pass" ||
    !Array.isArray(products) ||
    products.length !== index.tiles.length ||
    validation?.status !== "pass" ||
    validation.tileCount !== index.tiles.length ||
    validation.boundsFailures !== 0 ||
    validation.seamSignatureFailures !== 0 ||
    validation.nonGroundSeamSignatureFailures !== 0
  ) {
    fail(
      "invalid_world_tile_render_products",
      "Render products require a validated schema-1 logical index and one passing product per tile.",
    );
  }
  const productByTileId = new Map();
  const productKeys = new Set([
    "tileId",
    "productKey",
    "role",
    "lodId",
    "artifactId",
    "localOrigin",
    "estimatedDecodedBytes",
    "estimatedGpuBytes",
  ]);
  for (const entry of products) {
    const localOrigin = entry?.localOrigin;
    if (
      !entry ||
      Object.keys(entry).some((key) => !productKeys.has(key)) ||
      Object.keys(entry).length !== productKeys.size ||
      !validString(entry?.tileId) ||
      productByTileId.has(entry.tileId) ||
      entry.productKey !== "render-street-lod0" ||
      entry.role !== "render" ||
      entry.lodId !== "street-lod0" ||
      !validString(entry.artifactId) ||
      entry.artifactId !== `render-street-lod0-${entry.tileId}` ||
      localOrigin?.crs !== "EPSG:32649" ||
      !Number.isFinite(localOrigin.eastingM) ||
      !Number.isFinite(localOrigin.northingM) ||
      localOrigin.elevationM !== 0 ||
      !Number.isSafeInteger(entry.estimatedDecodedBytes) ||
      entry.estimatedDecodedBytes <= 0 ||
      !Number.isSafeInteger(entry.estimatedGpuBytes) ||
      entry.estimatedGpuBytes <= 0
    ) {
      fail(
        "invalid_world_tile_render_products",
        "Every tile render product requires the street-lod0 contract, an EPSG:32649 anchor, and positive byte estimates.",
      );
    }
    productByTileId.set(entry.tileId, entry);
  }
  const tiles = index.tiles.map((tile) => {
    const entry = productByTileId.get(tile.id);
    const expectedEastingM =
      (tile.bounds.minEastingM + tile.bounds.maxEastingM) / 2;
    const expectedNorthingM =
      (tile.bounds.minNorthingM + tile.bounds.maxNorthingM) / 2;
    if (
      !entry ||
      entry.localOrigin.eastingM !== expectedEastingM ||
      entry.localOrigin.northingM !== expectedNorthingM
    ) {
      fail(
        "invalid_world_tile_render_products",
        `Render product ${tile.id} must use the exact tile-centre UTM anchor.`,
      );
    }
    const { tileId: _tileId, ...product } = entry;
    return { ...tile, products: [product] };
  });
  const lods = index.lods.map((lod) =>
    lod.id === "street-lod0"
      ? {
          ...lod,
          availability: "partially-generated-preview",
          generatedProductRoles: ["render"],
          pendingProductRoles: ["collision", "pedestrian-navigation"],
        }
      : lod,
  );
  return deepFreeze({
    ...index,
    schemaVersion: 2,
    lods,
    tiles,
    renderTileValidation: validation,
    limitations: [
      "Only core-clipped street-lod0 render GLBs are generated; block-lod1 and overview-lod2 remain indexed-not-generated.",
      "Collision and navigation products remain whole-pack preview artifacts; this index does not claim a navmesh or lane-level graph.",
      "The paired browser streams these render products and never draws render-glb with them; the compatibility artifact remains in this preview pack for tooling only.",
      "Builder validation does not by itself prove browser traversal performance, cache behavior, or offline recovery; those remain separate client acceptance gates.",
      "The preview renderer partitions one complete release mesh in memory; processing-buffer membership remains logical continuity metadata rather than an independent render-generation envelope.",
    ],
  });
}

export const WORLD_TILE_DEFAULTS = deepFreeze({
  tileSizeM: DEFAULT_TILE_SIZE_M,
  processingBufferM: DEFAULT_PROCESSING_BUFFER_M,
  lods: LOD_METADATA,
});

export const WORLD_TILE_LIMITS = deepFreeze({
  allowedTileSizesM: [...ALLOWED_TILE_SIZES_M],
  maxFeatures: MAX_FEATURES,
  maxGeometryPoints: MAX_GEOMETRY_POINTS,
  maxNavigationNodes: MAX_NAVIGATION_NODES,
  maxNavigationEdges: MAX_NAVIGATION_EDGES,
  maxTiles: MAX_TILES,
  maxTileReferences: MAX_TILE_REFERENCES,
  maxCandidateTilesPerGeometry: MAX_CANDIDATE_TILES_PER_GEOMETRY,
});
