import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";

const NODE_PRECISION_M = 0.05;
const MAX_ROAD_FEATURES = 25_000;
const MAX_ROAD_POINTS = 250_000;
const NON_PEDESTRIAN_HIGHWAYS = new Set(["motorway", "motorway_link"]);
const NON_VEHICLE_HIGHWAYS = new Set([
  "cycleway",
  "footway",
  "path",
  "pedestrian",
  "steps",
]);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function finitePoint(point) {
  return (
    point &&
    typeof point === "object" &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.z)
  );
}

function roundedCentimetres(value) {
  return Math.round(value / NODE_PRECISION_M) * 5;
}

function signedPart(value) {
  return value < 0 ? `n${Math.abs(value)}` : `p${value}`;
}

function pointKey(point) {
  return `${roundedCentimetres(point.x)}:${roundedCentimetres(point.z)}`;
}

function nodeId(point) {
  return `road-node-${signedPart(roundedCentimetres(point.x))}-${signedPart(
    roundedCentimetres(point.z),
  )}`;
}

function segmentHeading(start, end) {
  return Math.atan2(end.x - start.x, -(end.z - start.z));
}

function roadAccess(highway) {
  return {
    pedestrian: !NON_PEDESTRIAN_HIGHWAYS.has(highway),
    vehicle: !NON_VEHICLE_HIGHWAYS.has(highway),
  };
}

function assertFeatures(features) {
  if (!Array.isArray(features)) {
    fail(
      "invalid_navigation_features",
      "Navigation features must be an array.",
    );
  }
  const roads = features.filter(({ kind }) => kind === "road");
  if (roads.length > MAX_ROAD_FEATURES) {
    fail(
      "navigation_budget_exceeded",
      `Navigation input exceeds ${MAX_ROAD_FEATURES} road features.`,
    );
  }
  const pointCount = roads.reduce(
    (count, road) => count + (road.localGeometry?.length || 0),
    0,
  );
  if (pointCount > MAX_ROAD_POINTS) {
    fail(
      "navigation_budget_exceeded",
      `Navigation input exceeds ${MAX_ROAD_POINTS} road points.`,
    );
  }
  return roads;
}

function chooseSpawn(edges, nodeById) {
  const candidates = edges.filter(
    (edge) => edge.access.pedestrian && edge.name,
  );
  const pool = candidates.length
    ? candidates
    : edges.filter((edge) => edge.access.pedestrian);
  const selected = [...pool].sort((left, right) => {
    const leftStart = nodeById.get(left.from);
    const leftEnd = nodeById.get(left.to);
    const rightStart = nodeById.get(right.from);
    const rightEnd = nodeById.get(right.to);
    const leftDistance =
      Math.hypot(leftStart.x, leftStart.z) + Math.hypot(leftEnd.x, leftEnd.z);
    const rightDistance =
      Math.hypot(rightStart.x, rightStart.z) +
      Math.hypot(rightEnd.x, rightEnd.z);
    return leftDistance - rightDistance || left.id.localeCompare(right.id);
  })[0];
  if (!selected) return [];
  const start = nodeById.get(selected.from);
  const end = nodeById.get(selected.to);
  return [
    {
      id: "downtown-walking-spawn-v1",
      position: {
        x: (start.x + end.x) / 2,
        y: 0.15,
        z: (start.z + end.z) / 2,
      },
      headingRad: selected.headingRad,
      roadFeatureId: selected.roadFeatureId,
      roadName: selected.name,
      confidence: "procedural",
      ruleId: "named-pedestrian-road-nearest-pack-origin-v1",
    },
  ];
}

function chooseVehicleSpawns(edges, nodeById, walkingSpawn) {
  const vehicleEdges = edges.filter(({ access }) => access.vehicle);
  const namedVehicleEdges = vehicleEdges.filter(({ name }) => name);
  const pool = namedVehicleEdges.length ? namedVehicleEdges : vehicleEdges;
  const reference = walkingSpawn?.position || { x: 0, z: 0 };
  const ordered = [...pool].sort((left, right) => {
    const leftStart = nodeById.get(left.from);
    const leftEnd = nodeById.get(left.to);
    const rightStart = nodeById.get(right.from);
    const rightEnd = nodeById.get(right.to);
    const leftDistance = Math.hypot(
      (leftStart.x + leftEnd.x) / 2 - reference.x,
      (leftStart.z + leftEnd.z) / 2 - reference.z,
    );
    const rightDistance = Math.hypot(
      (rightStart.x + rightEnd.x) / 2 - reference.x,
      (rightStart.z + rightEnd.z) / 2 - reference.z,
    );
    return leftDistance - rightDistance || left.id.localeCompare(right.id);
  });
  if (ordered.length === 0) return [];

  const definitions = [
    {
      kind: "scooter",
      id: "downtown-preview-scooter-spawn-v1",
      vehicleId: "downtown-preview-scooter-v1",
      y: 0.18,
      fallbackRatio: 0.62,
    },
    {
      kind: "car",
      id: "downtown-preview-car-spawn-v1",
      vehicleId: "downtown-preview-car-v1",
      y: 0.12,
      fallbackRatio: 0.22,
    },
    {
      kind: "bus",
      id: "downtown-preview-bus-spawn-v1",
      vehicleId: "downtown-preview-bus-v1",
      y: 0.12,
      fallbackRatio: 0.88,
    },
  ];
  const usedEdgeIds = new Set();

  return definitions.map((definition, index) => {
    const preferred =
      definition.kind === "bus"
        ? ordered.filter(({ widthM }) => Number(widthM) >= 7)
        : ordered;
    const selected =
      preferred.find(({ id }) => !usedEdgeIds.has(id)) ||
      (definition.kind === "bus" ? preferred[0] : null) ||
      ordered.find(({ id }) => !usedEdgeIds.has(id)) ||
      ordered[index % ordered.length];
    const reusedEdge = usedEdgeIds.has(selected.id);
    usedEdgeIds.add(selected.id);
    const start = nodeById.get(selected.from);
    const end = nodeById.get(selected.to);
    const ratio =
      definition.kind === "scooter"
        ? 0.5 + Math.min(2.4, selected.lengthM * 0.2) / selected.lengthM
        : reusedEdge
          ? definition.fallbackRatio
          : 0.5;
    return {
      id: definition.id,
      vehicleId: definition.vehicleId,
      vehicleKind: definition.kind,
      position: {
        x: start.x + (end.x - start.x) * ratio,
        y: definition.y,
        z: start.z + (end.z - start.z) * ratio,
      },
      headingRad: selected.headingRad,
      roadFeatureId: selected.roadFeatureId,
      roadName: selected.name,
      confidence: "procedural",
      ruleId: "vehicle-fleet-nearest-drivable-roads-v1",
    };
  });
}

export function createNavigationGraph(features) {
  const roads = assertFeatures(features);
  const nodesByKey = new Map();
  const edges = [];
  for (const road of roads) {
    if (
      typeof road.id !== "string" ||
      !Array.isArray(road.localGeometry) ||
      road.localGeometry.length < 2 ||
      road.localGeometry.some((point) => !finitePoint(point))
    ) {
      fail(
        "invalid_navigation_road",
        "Every navigation road requires an ID and at least two finite local points.",
      );
    }
    const highway = road.properties?.highway || "unclassified";
    const access = roadAccess(highway);
    road.localGeometry.forEach((point) => {
      const key = pointKey(point);
      if (!nodesByKey.has(key)) {
        nodesByKey.set(key, {
          id: nodeId(point),
          x: roundedCentimetres(point.x) / 100,
          z: roundedCentimetres(point.z) / 100,
        });
      }
    });
    for (let index = 0; index < road.localGeometry.length - 1; index += 1) {
      const start = road.localGeometry[index];
      const end = road.localGeometry[index + 1];
      const lengthM = Math.hypot(end.x - start.x, end.z - start.z);
      if (lengthM < NODE_PRECISION_M) continue;
      edges.push({
        id: `${road.id}-segment-${index + 1}`,
        from: nodesByKey.get(pointKey(start)).id,
        to: nodesByKey.get(pointKey(end)).id,
        roadFeatureId: road.id,
        name: road.properties?.name || null,
        highway,
        widthM: road.properties?.widthM || null,
        lengthM,
        headingRad: segmentHeading(start, end),
        access,
        confidence:
          road.properties?.widthRule === "osm-width" ? "sourced" : "inferred",
        ruleIds: [road.properties?.widthRule || "unknown-width-rule"],
      });
    }
  }

  const nodes = [...nodesByKey.values()].sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  edges.sort((left, right) => left.id.localeCompare(right.id));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const adjacency = Object.fromEntries(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    adjacency[edge.from].push(edge.id);
    adjacency[edge.to].push(edge.id);
  }
  for (const edgeIds of Object.values(adjacency)) edgeIds.sort();
  const safeSpawns = chooseSpawn(edges, nodeById);

  return deepFreeze({
    schemaVersion: 1,
    coordinateSystem: "EPSG:32649-local",
    ruleVersion: "road-graph-preview-v2",
    nodePrecisionM: NODE_PRECISION_M,
    nodes,
    edges,
    adjacency,
    safeSpawns,
    vehicleSpawns: chooseVehicleSpawns(edges, nodeById, safeSpawns[0]),
    counts: {
      nodes: nodes.length,
      edges: edges.length,
      pedestrianEdges: edges.filter(({ access }) => access.pedestrian).length,
      vehicleEdges: edges.filter(({ access }) => access.vehicle).length,
    },
    limitations: [
      "Centerline vertices are connected only when their normalized coordinates match within 0.05 metres.",
      "This preview graph does not yet split geometric crossings, create sidewalk polygons, or provide lane-level routing.",
    ],
  });
}

export const NAVIGATION_GRAPH_LIMITS = deepFreeze({
  maxRoadFeatures: MAX_ROAD_FEATURES,
  maxRoadPoints: MAX_ROAD_POINTS,
  nodePrecisionM: NODE_PRECISION_M,
});
