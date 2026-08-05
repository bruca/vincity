// @ts-check

const MAX_TRAFFIC_VEHICLES = 12;
const MIN_EDGE_LENGTH_M = 24;

function fail(message) {
  throw new TypeError(message);
}

function finitePoint(value) {
  return value && Number.isFinite(value.x) && Number.isFinite(value.z);
}

function hashText(value) {
  let hash = 2_166_136_261;
  for (const character of value) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16_777_619) >>> 0;
  }
  return hash;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

/** Creates bounded deterministic cosmetic routes from vehicle-access edges. */
export function createAmbientTrafficRoutes(
  navigation,
  { vehicleCount = 8, seed = "nha-trang-ambient-traffic-v1" } = {},
) {
  if (
    !Number.isSafeInteger(vehicleCount) ||
    vehicleCount < 0 ||
    vehicleCount > MAX_TRAFFIC_VEHICLES ||
    typeof seed !== "string" ||
    seed.length < 1 ||
    seed.length > 128
  ) {
    fail("Ambient traffic settings are invalid.");
  }
  const nodes = navigation?.roadGraph?.nodes;
  const edges = navigation?.roadGraph?.edges;
  if (!Array.isArray(nodes) || !Array.isArray(edges)) {
    fail("Ambient traffic requires a generated road graph.");
  }
  const nodeById = new Map();
  for (const node of nodes) {
    if (typeof node?.id !== "string" || !finitePoint(node)) {
      fail("Ambient traffic road nodes are invalid.");
    }
    nodeById.set(node.id, node);
  }
  const eligible = edges
    .filter((edge) => {
      const start = nodeById.get(edge?.from);
      const end = nodeById.get(edge?.to);
      return (
        typeof edge?.id === "string" &&
        edge.access?.vehicle === true &&
        finitePoint(start) &&
        finitePoint(end) &&
        Number.isFinite(edge.lengthM) &&
        edge.lengthM >= MIN_EDGE_LENGTH_M
      );
    })
    .map((edge) => ({ edge, score: hashText(`${seed}:${edge.id}`) }))
    .sort(
      (left, right) =>
        left.score - right.score ||
        left.edge.id.localeCompare(right.edge.id, "en"),
    );

  return deepFreeze(
    eligible.slice(0, vehicleCount).map(({ edge, score }, index) => {
      const start = nodeById.get(edge.from);
      const end = nodeById.get(edge.to);
      const lengthM = Math.hypot(end.x - start.x, end.z - start.z);
      const widthM = Number.isFinite(edge.widthM) ? edge.widthM : 7;
      return {
        id: `ambient-car-${String(index + 1).padStart(2, "0")}`,
        roadFeatureId: edge.roadFeatureId,
        start: { x: start.x, z: start.z },
        end: { x: end.x, z: end.z },
        lengthM,
        laneOffsetM: Math.max(0.55, Math.min(1.5, widthM * 0.17)),
        speedMps: 4.5 + ((score >>> 8) % 36) / 10,
        phaseM: (((score >>> 16) % 10_000) / 10_000) * lengthM * 2,
        modelId: ["cars:taxi", "cars:hatchback-sports", "cars:sedan"][
          score % 3
        ],
      };
    }),
  );
}

/** Samples deterministic ping-pong traffic poses without owning authority. */
export function ambientTrafficPoses(routes, elapsedSeconds) {
  if (
    !Array.isArray(routes) ||
    routes.length > MAX_TRAFFIC_VEHICLES ||
    !Number.isFinite(elapsedSeconds) ||
    elapsedSeconds < 0
  ) {
    fail("Ambient traffic pose input is invalid.");
  }
  return deepFreeze(
    routes.map((route) => {
      if (
        typeof route?.id !== "string" ||
        !finitePoint(route.start) ||
        !finitePoint(route.end) ||
        !Number.isFinite(route.lengthM) ||
        route.lengthM <= 0 ||
        !Number.isFinite(route.speedMps) ||
        route.speedMps <= 0 ||
        !Number.isFinite(route.phaseM) ||
        !Number.isFinite(route.laneOffsetM)
      ) {
        fail("An ambient traffic route is invalid.");
      }
      const cycleM = route.lengthM * 2;
      const cyclePosition =
        (((route.phaseM + route.speedMps * elapsedSeconds) % cycleM) + cycleM) %
        cycleM;
      const returning = cyclePosition > route.lengthM;
      const distanceM = returning ? cycleM - cyclePosition : cyclePosition;
      const ratio = distanceM / route.lengthM;
      const forwardStart = returning ? route.end : route.start;
      const forwardEnd = returning ? route.start : route.end;
      const headingRad =
        ((Math.atan2(
          forwardEnd.x - forwardStart.x,
          -(forwardEnd.z - forwardStart.z),
        ) %
          (Math.PI * 2)) +
          Math.PI * 2) %
        (Math.PI * 2);
      const x = route.start.x + (route.end.x - route.start.x) * ratio;
      const z = route.start.z + (route.end.z - route.start.z) * ratio;
      return {
        id: route.id,
        modelId: route.modelId,
        x: x + Math.cos(headingRad) * route.laneOffsetM,
        y: 0.08,
        z: z + Math.sin(headingRad) * route.laneOffsetM,
        headingRad,
        speedMps: route.speedMps,
      };
    }),
  );
}

export const AMBIENT_TRAFFIC_LIMITS = Object.freeze({
  maximumVehicles: MAX_TRAFFIC_VEHICLES,
  minimumEdgeLengthM: MIN_EDGE_LENGTH_M,
});
