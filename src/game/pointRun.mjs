// @ts-check

const MAX_GRAPH_NODES = 5_000;
const MAX_GRAPH_EDGES = 10_000;
const DEFAULT_ARRIVAL_RADIUS_M = 0.7;
const TAU = Math.PI * 2;

function fail(message) {
  throw new TypeError(message);
}

function finitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.z);
}

function freeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const child of Object.values(value)) freeze(child);
  return value;
}

function distance(left, right) {
  return Math.hypot(left.x - right.x, left.z - right.z);
}

function nearestNode(nodes, point) {
  return [...nodes].sort(
    (left, right) =>
      distance(left, point) - distance(right, point) ||
      left.id.localeCompare(right.id, "en"),
  )[0];
}

function closestPointOnSegment(point, start, end) {
  const deltaX = end.x - start.x;
  const deltaZ = end.z - start.z;
  const lengthSquared = deltaX * deltaX + deltaZ * deltaZ;
  const ratio =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - start.x) * deltaX + (point.z - start.z) * deltaZ) /
              lengthSquared,
          ),
        );
  return {
    x: start.x + deltaX * ratio,
    z: start.z + deltaZ * ratio,
  };
}

function nearestPedestrianDestination(
  graph,
  nodeById,
  target,
  eligibleNodeIds = null,
) {
  return graph.edges
    .filter(
      ({ access, from, to }) =>
        access?.pedestrian === true &&
        (!eligibleNodeIds ||
          (eligibleNodeIds.has(from) && eligibleNodeIds.has(to))),
    )
    .map((edge) => {
      const point = closestPointOnSegment(
        target,
        nodeById.get(edge.from),
        nodeById.get(edge.to),
      );
      return { edge, point, distanceM: distance(point, target) };
    })
    .sort(
      (left, right) =>
        left.distanceM - right.distanceM ||
        left.edge.id.localeCompare(right.edge.id, "en"),
    )[0];
}

function reachablePedestrianNodeIds(graph, startId) {
  const neighbors = new Map(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    if (edge.access?.pedestrian !== true) continue;
    neighbors.get(edge.from).push(edge.to);
    neighbors.get(edge.to).push(edge.from);
  }
  const reachable = new Set([startId]);
  const pending = [startId];
  while (pending.length > 0) {
    const currentId = pending.shift();
    for (const neighborId of neighbors.get(currentId)) {
      if (reachable.has(neighborId)) continue;
      reachable.add(neighborId);
      pending.push(neighborId);
    }
  }
  return reachable;
}

function pedestrianPath(graph, startId, destinationId) {
  if (startId === destinationId) return [startId];
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const neighbors = new Map(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    if (edge.access?.pedestrian !== true) continue;
    neighbors.get(edge.from).push({ id: edge.to, cost: edge.lengthM });
    neighbors.get(edge.to).push({ id: edge.from, cost: edge.lengthM });
  }
  for (const entries of neighbors.values()) {
    entries.sort((left, right) => left.id.localeCompare(right.id, "en"));
  }

  const distances = new Map([[startId, 0]]);
  const previous = new Map();
  const pending = new Set([startId]);
  while (pending.size > 0) {
    const currentId = [...pending].sort(
      (left, right) =>
        distances.get(left) - distances.get(right) ||
        left.localeCompare(right, "en"),
    )[0];
    pending.delete(currentId);
    if (currentId === destinationId) break;
    for (const neighbor of neighbors.get(currentId)) {
      const candidate = distances.get(currentId) + neighbor.cost;
      const known = distances.get(neighbor.id);
      if (
        known === undefined ||
        candidate < known - 1e-9 ||
        (Math.abs(candidate - known) <= 1e-9 &&
          currentId.localeCompare(previous.get(neighbor.id) || "", "en") < 0)
      ) {
        distances.set(neighbor.id, candidate);
        previous.set(neighbor.id, currentId);
        pending.add(neighbor.id);
      }
    }
  }
  if (!distances.has(destinationId)) return null;
  const ids = [destinationId];
  while (ids[0] !== startId) ids.unshift(previous.get(ids[0]));
  return ids.map((id) => nodeById.get(id).id);
}

/** Builds an immutable pedestrian waypoint route over the generated road graph. */
export function createPointRunRoute({ start, target, roadGraph }) {
  const nodes = roadGraph?.nodes;
  const edges = roadGraph?.edges;
  if (
    !finitePoint(start) ||
    !finitePoint(target) ||
    !Array.isArray(nodes) ||
    nodes.length < 1 ||
    nodes.length > MAX_GRAPH_NODES ||
    nodes.some((node) => typeof node?.id !== "string" || !finitePoint(node)) ||
    !Array.isArray(edges) ||
    edges.length > MAX_GRAPH_EDGES ||
    edges.some(
      (edge) =>
        typeof edge?.id !== "string" ||
        typeof edge.from !== "string" ||
        typeof edge.to !== "string" ||
        !nodes.some(({ id }) => id === edge.from) ||
        !nodes.some(({ id }) => id === edge.to) ||
        !Number.isFinite(edge.lengthM) ||
        edge.lengthM <= 0,
    )
  ) {
    fail("Point-run routing requires finite points and a bounded road graph.");
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const pedestrianNodeIds = new Set(
    edges
      .filter(({ access }) => access?.pedestrian === true)
      .flatMap(({ from, to }) => [from, to]),
  );
  if (pedestrianNodeIds.size === 0) {
    return freeze({ status: "unreachable", destination: null, waypoints: [] });
  }
  const startNode = nearestNode(
    nodes.filter(({ id }) => pedestrianNodeIds.has(id)),
    start,
  );
  const reachableNodeIds = reachablePedestrianNodeIds(roadGraph, startNode.id);
  const destination = nearestPedestrianDestination(
    roadGraph,
    nodeById,
    target,
    reachableNodeIds,
  );
  if (!destination) {
    return freeze({ status: "unreachable", destination: null, waypoints: [] });
  }
  const destinationNode = [destination.edge.from, destination.edge.to]
    .map((id) => nodeById.get(id))
    .sort(
      (left, right) =>
        distance(left, destination.point) -
          distance(right, destination.point) ||
        left.id.localeCompare(right.id, "en"),
    )[0];
  const path = pedestrianPath(roadGraph, startNode.id, destinationNode.id);
  if (!path) {
    return freeze({ status: "unreachable", destination: null, waypoints: [] });
  }
  const candidates = [
    ...path.map((id) => ({ x: nodeById.get(id).x, z: nodeById.get(id).z })),
    destination.point,
  ];
  const waypoints = [];
  let previousPoint = start;
  for (const point of candidates) {
    if (distance(previousPoint, point) <= DEFAULT_ARRIVAL_RADIUS_M) continue;
    waypoints.push(point);
    previousPoint = point;
  }
  return freeze({
    status: waypoints.length > 0 ? "ready" : "arrived",
    destination: destination.point,
    waypoints,
  });
}

function signedAngleDifference(target, current) {
  return ((((target - current + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
}

/** Resolves one deterministic fixed-step turn/run intent for a waypoint. */
export function pointRunIntent({
  pose,
  target,
  fixedStepSeconds,
  turnSpeedRadPerSecond,
  arrivalRadiusM = DEFAULT_ARRIVAL_RADIUS_M,
}) {
  if (
    !finitePoint(pose) ||
    !Number.isFinite(pose.headingRad) ||
    pose.headingRad < 0 ||
    pose.headingRad >= TAU ||
    !finitePoint(target) ||
    !Number.isFinite(fixedStepSeconds) ||
    fixedStepSeconds <= 0 ||
    !Number.isFinite(turnSpeedRadPerSecond) ||
    turnSpeedRadPerSecond <= 0 ||
    !Number.isFinite(arrivalRadiusM) ||
    arrivalRadiusM <= 0 ||
    arrivalRadiusM > 3
  ) {
    fail(
      "Point-run intent requires a finite pose, target, and movement rules.",
    );
  }
  const distanceM = distance(pose, target);
  if (distanceM <= arrivalRadiusM) {
    return freeze({ status: "arrived", distanceM, turnAxis: 0, runAxis: 0 });
  }
  const desiredHeadingRad =
    ((Math.atan2(target.x - pose.x, -(target.z - pose.z)) % TAU) + TAU) % TAU;
  const headingDeltaRad = signedAngleDifference(
    desiredHeadingRad,
    pose.headingRad,
  );
  const maximumTurnRad = turnSpeedRadPerSecond * fixedStepSeconds;
  if (Math.abs(headingDeltaRad) > maximumTurnRad * 0.75) {
    return freeze({
      status: "turning",
      distanceM,
      turnAxis: Math.max(-1, Math.min(1, headingDeltaRad / maximumTurnRad)),
      runAxis: 0,
    });
  }
  return freeze({ status: "running", distanceM, turnAxis: 0, runAxis: 1 });
}

export const POINT_RUN_DEFAULTS = freeze({
  arrivalRadiusM: DEFAULT_ARRIVAL_RADIUS_M,
  maximumGraphEdges: MAX_GRAPH_EDGES,
  maximumGraphNodes: MAX_GRAPH_NODES,
});
