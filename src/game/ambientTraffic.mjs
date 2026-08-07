// @ts-check

const MAX_TRAFFIC_VEHICLES = 64;
const MIN_EDGE_LENGTH_M = 24;
const MAX_ROSTER_WEIGHT = 100;
const ROSTER_KINDS = Object.freeze(["small-vehicle", "car"]);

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

function exactObject(value, expectedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const actualKeys = Object.keys(value).sort();
  const sortedExpectedKeys = [...expectedKeys].sort();
  return (
    actualKeys.length === sortedExpectedKeys.length &&
    actualKeys.every((key, index) => key === sortedExpectedKeys[index])
  );
}

export const NHA_TRANG_AMBIENT_TRAFFIC_PROFILE = deepFreeze({
  schemaVersion: 1,
  id: "nha-trang-small-vehicle-heavy-v1",
  weights: [
    { kind: "small-vehicle", weight: 3 },
    { kind: "car", weight: 2 },
  ],
});

function validatedRosterProfile(profile) {
  if (
    !exactObject(profile, ["schemaVersion", "id", "weights"]) ||
    profile.schemaVersion !== 1 ||
    typeof profile.id !== "string" ||
    profile.id.length < 1 ||
    profile.id.length > 128 ||
    !Array.isArray(profile.weights) ||
    profile.weights.length !== ROSTER_KINDS.length
  ) {
    fail("Ambient traffic roster profile is invalid.");
  }
  const kinds = new Set();
  const weights = profile.weights.map((entry) => {
    if (
      !exactObject(entry, ["kind", "weight"]) ||
      !ROSTER_KINDS.includes(entry.kind) ||
      kinds.has(entry.kind) ||
      !Number.isSafeInteger(entry.weight) ||
      entry.weight < 1 ||
      entry.weight > MAX_ROSTER_WEIGHT
    ) {
      fail("Ambient traffic roster weights are invalid.");
    }
    kinds.add(entry.kind);
    return { kind: entry.kind, weight: entry.weight };
  });
  if (!ROSTER_KINDS.every((kind) => kinds.has(kind))) {
    fail("Ambient traffic roster weights are incomplete.");
  }
  return weights;
}

/**
 * Allocates an asset-neutral local cosmetic roster. Presentation adapters may
 * bind a kind only after a compatible model has been separately admitted.
 */
export function createAmbientTrafficRoster({
  vehicleCount = 8,
  seed = "nha-trang-ambient-traffic-v1",
  profile = NHA_TRANG_AMBIENT_TRAFFIC_PROFILE,
} = {}) {
  if (
    !Number.isSafeInteger(vehicleCount) ||
    vehicleCount < 0 ||
    vehicleCount > MAX_TRAFFIC_VEHICLES ||
    typeof seed !== "string" ||
    seed.length < 1 ||
    seed.length > 128
  ) {
    fail("Ambient traffic roster settings are invalid.");
  }
  const weights = validatedRosterProfile(profile);
  const totalWeight = weights.reduce((total, entry) => total + entry.weight, 0);
  const allocations = weights.map((entry) => {
    const numerator = vehicleCount * entry.weight;
    return {
      ...entry,
      count: Math.floor(numerator / totalWeight),
      remainder: numerator % totalWeight,
      tieBreak: hashText(`${seed}:${profile.id}:${entry.kind}:remainder`),
    };
  });
  const remaining =
    vehicleCount -
    allocations.reduce((total, allocation) => total + allocation.count, 0);
  const remainderOrder = [...allocations].sort(
    (left, right) =>
      right.remainder - left.remainder ||
      left.tieBreak - right.tieBreak ||
      left.kind.localeCompare(right.kind, "en"),
  );
  for (let index = 0; index < remaining; index += 1) {
    remainderOrder[index].count += 1;
  }

  const candidates = allocations
    .flatMap(({ kind, count }) =>
      Array.from({ length: count }, (_, ordinal) => ({
        kind,
        ordinal,
        score: hashText(`${seed}:${profile.id}:${kind}:${ordinal + 1}`),
      })),
    )
    .sort(
      (left, right) =>
        left.score - right.score ||
        left.kind.localeCompare(right.kind, "en") ||
        left.ordinal - right.ordinal,
    );

  return deepFreeze({
    schemaVersion: 1,
    profileId: profile.id,
    policy: {
      authority: "none",
      collision: "none",
      persistence: "none",
      geographicTruth: false,
    },
    entries: candidates.map(({ kind }, index) => ({
      id: `ambient-traffic-${String(index + 1).padStart(2, "0")}`,
      kind,
    })),
  });
}

/** Creates bounded deterministic cosmetic routes from vehicle-access edges. */
export function createAmbientTrafficRoutes(
  navigation,
  {
    vehicleCount = 8,
    seed = "nha-trang-ambient-traffic-v1",
    profile = NHA_TRANG_AMBIENT_TRAFFIC_PROFILE,
  } = {},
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

  const selected = eligible.slice(0, vehicleCount);
  const roster = createAmbientTrafficRoster({
    vehicleCount: selected.length,
    seed,
    profile,
  });
  return deepFreeze(
    selected.map(({ edge, score }, index) => {
      const start = nodeById.get(edge.from);
      const end = nodeById.get(edge.to);
      const lengthM = Math.hypot(end.x - start.x, end.z - start.z);
      const widthM = Number.isFinite(edge.widthM) ? edge.widthM : 7;
      return {
        id: roster.entries[index].id,
        trafficKind: roster.entries[index].kind,
        roadFeatureId: edge.roadFeatureId,
        start: { x: start.x, z: start.z },
        end: { x: end.x, z: end.z },
        lengthM,
        laneOffsetM: Math.max(0.55, Math.min(1.5, widthM * 0.17)),
        speedMps: 4.5 + ((score >>> 8) % 36) / 10,
        phaseM: (((score >>> 16) % 10_000) / 10_000) * lengthM * 2,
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
        !ROSTER_KINDS.includes(route.trafficKind) ||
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
        trafficKind: route.trafficKind,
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
  maximumRosterWeight: MAX_ROSTER_WEIGHT,
  rosterKinds: ROSTER_KINDS,
});
