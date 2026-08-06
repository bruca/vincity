// @ts-check

// The pure router shares the builder's 250,000-road-point defensive ceiling.
// The browser's independent 8 MiB required-artifact gate is intentionally
// tighter for real downloads; the current v3 corridor remains well inside both
// boundaries at 11,278 nodes / 12,928 edges.
const MAX_GRAPH_NODES = 250_000;
const MAX_GRAPH_EDGES = 250_000;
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
  let nearest = null;
  let nearestDistanceM = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const distanceM = distance(node, point);
    if (
      distanceM < nearestDistanceM ||
      (distanceM === nearestDistanceM &&
        node.id.localeCompare(nearest?.id || "", "en") < 0)
    ) {
      nearest = node;
      nearestDistanceM = distanceM;
    }
  }
  return nearest;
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
  pedestrianEdges,
  nodeById,
  target,
  eligibleNodeIds = null,
) {
  let nearest = null;
  for (const edge of pedestrianEdges) {
    if (
      eligibleNodeIds &&
      (!eligibleNodeIds.has(edge.from) || !eligibleNodeIds.has(edge.to))
    ) {
      continue;
    }
    const point = closestPointOnSegment(
      target,
      nodeById.get(edge.from),
      nodeById.get(edge.to),
    );
    const distanceM = distance(point, target);
    if (
      !nearest ||
      distanceM < nearest.distanceM ||
      (distanceM === nearest.distanceM &&
        edge.id.localeCompare(nearest.edge.id, "en") < 0)
    ) {
      nearest = { edge, point, distanceM };
    }
  }
  return nearest;
}

function reachablePedestrianNodeIds(neighbors, startId) {
  const reachable = new Set([startId]);
  const pending = [startId];
  for (let index = 0; index < pending.length; index += 1) {
    const currentId = pending[index];
    for (const neighborId of neighbors.get(currentId)) {
      if (reachable.has(neighborId)) continue;
      reachable.add(neighborId);
      pending.push(neighborId);
    }
  }
  return reachable;
}

function compareHeapEntries(left, right) {
  return (
    left.distanceM - right.distanceM || left.id.localeCompare(right.id, "en")
  );
}

function pushHeap(heap, entry) {
  heap.push(entry);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (compareHeapEntries(heap[parent], entry) <= 0) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = entry;
}

function popHeap(heap) {
  if (heap.length === 0) return null;
  const first = heap[0];
  const last = heap.pop();
  if (heap.length === 0) return first;
  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.length) break;
    const right = left + 1;
    const child =
      right < heap.length && compareHeapEntries(heap[right], heap[left]) < 0
        ? right
        : left;
    if (compareHeapEntries(heap[child], last) >= 0) break;
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = last;
  return first;
}

function pedestrianPath(nodeById, weightedNeighbors, startId, destinationId) {
  if (startId === destinationId) return [startId];
  const distances = new Map([[startId, 0]]);
  const previous = new Map();
  const pending = [];
  const settled = new Set();
  pushHeap(pending, { id: startId, distanceM: 0 });
  while (pending.length > 0) {
    const current = popHeap(pending);
    const currentId = current.id;
    if (
      settled.has(currentId) ||
      current.distanceM !== distances.get(currentId)
    ) {
      continue;
    }
    settled.add(currentId);
    if (currentId === destinationId) break;
    for (const neighbor of weightedNeighbors.get(currentId)) {
      if (settled.has(neighbor.id)) continue;
      const candidate = current.distanceM + neighbor.cost;
      const known = distances.get(neighbor.id);
      if (
        known === undefined ||
        candidate < known - 1e-9 ||
        (Math.abs(candidate - known) <= 1e-9 &&
          currentId.localeCompare(previous.get(neighbor.id) || "", "en") < 0)
      ) {
        const shorter = known === undefined || candidate < known - 1e-9;
        if (shorter) {
          distances.set(neighbor.id, candidate);
          pushHeap(pending, { id: neighbor.id, distanceM: candidate });
        }
        previous.set(neighbor.id, currentId);
      }
    }
  }
  if (!distances.has(destinationId)) return null;
  const reversedIds = [destinationId];
  while (reversedIds.at(-1) !== startId) {
    const predecessor = previous.get(reversedIds.at(-1));
    if (!nodeById.has(predecessor)) return null;
    reversedIds.push(predecessor);
  }
  return reversedIds.reverse();
}

function validateAndIndexGraph(nodes, edges) {
  if (
    !Array.isArray(nodes) ||
    nodes.length < 1 ||
    nodes.length > MAX_GRAPH_NODES ||
    !Array.isArray(edges) ||
    edges.length > MAX_GRAPH_EDGES
  ) {
    fail("Point-run routing requires finite points and a bounded road graph.");
  }

  const nodeById = new Map();
  const unweightedNeighbors = new Map();
  const weightedNeighbors = new Map();
  for (const node of nodes) {
    if (
      typeof node?.id !== "string" ||
      !finitePoint(node) ||
      nodeById.has(node.id)
    ) {
      fail(
        "Point-run routing requires finite points and a bounded road graph.",
      );
    }
    nodeById.set(node.id, freeze({ id: node.id, x: node.x, z: node.z }));
    unweightedNeighbors.set(node.id, []);
    weightedNeighbors.set(node.id, []);
  }

  const edgeIds = new Set();
  const pedestrianEdges = [];
  const pedestrianNodeIds = new Set();
  for (const edge of edges) {
    if (
      typeof edge?.id !== "string" ||
      edgeIds.has(edge.id) ||
      typeof edge.from !== "string" ||
      typeof edge.to !== "string" ||
      !nodeById.has(edge.from) ||
      !nodeById.has(edge.to) ||
      !Number.isFinite(edge.lengthM) ||
      edge.lengthM <= 0
    ) {
      fail(
        "Point-run routing requires finite points and a bounded road graph.",
      );
    }
    edgeIds.add(edge.id);
    if (edge.access?.pedestrian !== true) continue;
    pedestrianEdges.push(freeze({ id: edge.id, from: edge.from, to: edge.to }));
    pedestrianNodeIds.add(edge.from);
    pedestrianNodeIds.add(edge.to);
    unweightedNeighbors.get(edge.from).push(edge.to);
    unweightedNeighbors.get(edge.to).push(edge.from);
    weightedNeighbors.get(edge.from).push({
      id: edge.to,
      cost: edge.lengthM,
      edgeId: edge.id,
    });
    weightedNeighbors.get(edge.to).push({
      id: edge.from,
      cost: edge.lengthM,
      edgeId: edge.id,
    });
  }
  const compareNeighbor = (left, right) =>
    left.id.localeCompare(right.id, "en") ||
    left.cost - right.cost ||
    left.edgeId.localeCompare(right.edgeId, "en");
  for (const entries of unweightedNeighbors.values()) {
    entries.sort((left, right) => left.localeCompare(right, "en"));
  }
  for (const entries of weightedNeighbors.values()) {
    entries.sort(compareNeighbor);
  }
  return {
    nodeById,
    pedestrianEdges,
    pedestrianNodes: [...pedestrianNodeIds]
      .map((id) => nodeById.get(id))
      .sort((left, right) => left.id.localeCompare(right.id, "en")),
    pedestrianNodeIds,
    unweightedNeighbors,
    weightedNeighbors,
  };
}

function createIndexedPointRunRoute({ start, target }, graph) {
  if (!finitePoint(start) || !finitePoint(target)) {
    fail("Point-run routing requires finite points and a bounded road graph.");
  }
  const { nodeById, pedestrianEdges, pedestrianNodes } = graph;
  if (pedestrianNodes.length === 0) {
    return freeze({ status: "unreachable", destination: null, waypoints: [] });
  }
  const startNode = nearestNode(pedestrianNodes, start);
  const reachableNodeIds = reachablePedestrianNodeIds(
    graph.unweightedNeighbors,
    startNode.id,
  );
  const destination = nearestPedestrianDestination(
    pedestrianEdges,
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
  const path = pedestrianPath(
    nodeById,
    graph.weightedNeighbors,
    startNode.id,
    destinationNode.id,
  );
  if (!path) {
    return freeze({ status: "unreachable", destination: null, waypoints: [] });
  }
  const waypoints = [];
  let previousPoint = start;
  for (const id of path) {
    const node = nodeById.get(id);
    const point = { x: node.x, z: node.z };
    if (distance(previousPoint, point) <= DEFAULT_ARRIVAL_RADIUS_M) continue;
    waypoints.push(point);
    previousPoint = point;
  }
  if (distance(previousPoint, destination.point) > DEFAULT_ARRIVAL_RADIUS_M) {
    waypoints.push(destination.point);
  }
  return freeze({
    status: waypoints.length > 0 ? "ready" : "arrived",
    destination: destination.point,
    waypoints,
  });
}

/** Validates and indexes one immutable route graph for repeated pointer use. */
export function createPointRunRouter(roadGraph) {
  const graph = validateAndIndexGraph(roadGraph?.nodes, roadGraph?.edges);
  return freeze({
    route({ start, target }) {
      return createIndexedPointRunRoute({ start, target }, graph);
    },
  });
}

/** Builds an immutable pedestrian waypoint route over the generated road graph. */
export function createPointRunRoute({ start, target, roadGraph }) {
  return createPointRunRouter(roadGraph).route({ start, target });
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
