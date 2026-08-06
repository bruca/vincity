// @ts-check

import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";
import {
  DEFAULT_VEHICLE_ARCHETYPES,
  createVehicleFleetRules,
  createVehicleFleetState,
  reduceVehicleFleet,
  validateVehicleFleetState,
} from "../game/vehicleFleet.mjs";
import {
  createWorldSafeBounds,
  isLocalPoseWalkable,
  isSupportedCollisionDocument,
  movementLocalPose,
  prepareWorldCollisionForSession,
} from "./worldMovement.mjs";

const FIXED_STEP_SECONDS = 1 / 60;
const TWO_PI = Math.PI * 2;
const SUPPORTED_ARCHETYPES = new Set(["scooter", "car", "bus"]);

export const WORLD_VEHICLE_ARCHETYPES = deepFreeze({
  scooter: {
    cameraEyeHeightM: 1.62,
    cameraForwardOffsetM: 0.15,
    presentationKind: "scooter",
  },
  car: {
    cameraEyeHeightM: 1.28,
    cameraForwardOffsetM: 2,
    presentationKind: "compact-car",
  },
  bus: {
    cameraEyeHeightM: 2.35,
    cameraForwardOffsetM: 4.55,
    presentationKind: "city-bus",
  },
});

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function finiteLocalPoint(point) {
  return (
    point &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.z) &&
    (point.y === undefined || Number.isFinite(point.y))
  );
}

function canonicalPosition(localPoint, origin) {
  return {
    crs: "EPSG:32649",
    eastingM: origin.eastingM + localPoint.x,
    northingM: origin.northingM - localPoint.z,
    elevationM: localPoint.y || 0,
  };
}

function normalizedHeading(headingRad) {
  return ((headingRad % TWO_PI) + TWO_PI) % TWO_PI;
}

function gameplayArchetype(vehicle, rules) {
  return rules.archetypes.find(({ id }) => id === vehicle.archetypeId);
}

function pointToSegmentDistance(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.z - start.z);
  }
  const ratio = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared,
    ),
  );
  return Math.hypot(
    point.x - (start.x + ratio * dx),
    point.z - (start.z + ratio * dz),
  );
}

function vehiclePoseIsOnSuitableRoad(pose, navigation, archetype) {
  const vehicleRoadIds = new Set(
    (navigation?.roadGraph?.edges || [])
      .filter(({ access }) => access?.vehicle === true)
      .map(({ roadFeatureId }) => roadFeatureId),
  );
  const nodeById = new Map(
    (navigation?.roadGraph?.nodes || []).map((node) => [node.id, node]),
  );
  const roads = Array.isArray(navigation?.roadCenterlines)
    ? navigation.roadCenterlines
    : (navigation?.roadGraph?.edges || [])
        .filter(({ access }) => access?.vehicle === true)
        .map((edge) => ({
          id: edge.roadFeatureId,
          widthM: edge.widthM,
          points: [nodeById.get(edge.from), nodeById.get(edge.to)],
        }));
  return roads.some((road) => {
    const widthM = Number.isFinite(road.widthM) ? road.widthM : 6;
    if (
      !vehicleRoadIds.has(road.id) ||
      widthM < archetype.minimumRoadWidthM ||
      !Array.isArray(road.points)
    ) {
      return false;
    }
    const clearanceM = widthM / 2 - archetype.collisionRadiusM;
    if (clearanceM <= 0) return false;
    return road.points.some((end, index) => {
      if (index === 0) return false;
      const start = road.points[index - 1];
      return (
        finiteLocalPoint(start) &&
        finiteLocalPoint(end) &&
        pointToSegmentDistance(pose, start, end) <= clearanceM
      );
    });
  });
}

function vehicleIsSpatiallySafe(vehicle, rules, origin, collision, navigation) {
  const archetype = gameplayArchetype(vehicle, rules);
  if (!archetype) return false;
  const pose = movementLocalPose(vehicle, origin);
  return (
    isLocalPoseWalkable(pose, collision, archetype.collisionRadiusM) &&
    vehiclePoseIsOnSuitableRoad(pose, navigation, archetype)
  );
}

function fleetIsSpatiallySafe(state, rules, origin, collision, navigation) {
  return state.vehicles.every((vehicle) =>
    vehicleIsSpatiallySafe(vehicle, rules, origin, collision, navigation),
  );
}

function rulesFromWorld(navigation, origin) {
  const nodes = navigation?.roadGraph?.nodes;
  const spawns = navigation?.vehicleSpawns;
  if (
    !Array.isArray(nodes) ||
    !Array.isArray(spawns) ||
    spawns.length < 3 ||
    spawns.length > 64
  ) {
    fail(
      "invalid_world_vehicle_fleet_input",
      "The world vehicle fleet requires bounded scooter, car, and bus spawns plus a road graph.",
    );
  }
  const archetypes = new Set();
  const domainSpawns = spawns.map((spawn) => {
    if (
      typeof spawn?.id !== "string" ||
      !spawn.id ||
      typeof spawn.vehicleId !== "string" ||
      !spawn.vehicleId ||
      !SUPPORTED_ARCHETYPES.has(spawn.vehicleKind) ||
      !finiteLocalPoint(spawn.position) ||
      !Number.isFinite(spawn.headingRad)
    ) {
      fail(
        "invalid_world_vehicle_fleet_input",
        "Every generated vehicle spawn must have a stable ID, supported kind, finite pose, and heading.",
      );
    }
    archetypes.add(spawn.vehicleKind);
    return {
      id: spawn.id,
      version: 1,
      vehicleId: spawn.vehicleId,
      archetypeId: spawn.vehicleKind,
      position: canonicalPosition(spawn.position, origin),
      headingRad: normalizedHeading(spawn.headingRad),
    };
  });
  if (!["scooter", "car", "bus"].every((kind) => archetypes.has(kind))) {
    fail(
      "invalid_world_vehicle_fleet_input",
      "The generated fleet must include at least one scooter, car, and bus.",
    );
  }
  return createVehicleFleetRules({
    schemaVersion: 1,
    fixedStepSeconds: FIXED_STEP_SECONDS,
    safeBounds: createWorldSafeBounds(nodes, origin),
    archetypes: DEFAULT_VEHICLE_ARCHETYPES,
    spawns: domainSpawns,
  });
}

/** Creates a renderer-independent world adapter around the pure fleet rules. */
export function createWorldVehicleFleetSession(input) {
  let manifest;
  let navigation;
  let collision;
  let checkpoint;
  let riderId;
  let expectedCollisionSchemaVersion;
  try {
    ({
      manifest,
      navigation,
      collision,
      checkpoint = null,
      riderId,
      expectedCollisionSchemaVersion,
    } = cloneJson(input, "world vehicle fleet input"));
  } catch {
    fail(
      "invalid_world_vehicle_fleet_input",
      "World vehicle fleet input must contain finite JSON data.",
    );
  }
  const origin = manifest?.coordinateSystem?.origin;
  collision = prepareWorldCollisionForSession({
    collision,
    manifest,
    navigation,
    expectedSchemaVersion: expectedCollisionSchemaVersion,
  });
  if (
    origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    typeof riderId !== "string" ||
    !riderId ||
    !isSupportedCollisionDocument(collision)
  ) {
    fail(
      "invalid_world_vehicle_fleet_input",
      "World vehicle fleet requires a UTM origin, rider, generated spawns, navigation, and collision data.",
    );
  }
  const rules = rulesFromWorld(navigation, origin);
  const recovered =
    checkpoint &&
    validateVehicleFleetState(checkpoint, rules) &&
    checkpoint.playerId === riderId &&
    fleetIsSpatiallySafe(checkpoint, rules, origin, collision, navigation)
      ? checkpoint
      : null;
  const state = recovered || createVehicleFleetState(rules, riderId);
  if (!fleetIsSpatiallySafe(state, rules, origin, collision, navigation)) {
    fail(
      "unsafe_world_vehicle_spawn",
      "A generated vehicle spawn is outside a drivable road or intersects collision geometry.",
    );
  }
  return deepFreeze({
    rules,
    state,
    origin,
    collision,
    navigation,
    riderId,
    usedCheckpoint: Boolean(recovered),
  });
}

export function activeWorldVehicle(session) {
  return (
    session.state.vehicles.find(
      ({ vehicleId }) => vehicleId === session.state.activeVehicleId,
    ) || null
  );
}

export function nearestWorldVehicle(session, playerPosition) {
  if (
    !playerPosition ||
    playerPosition.crs !== "EPSG:32649" ||
    !Number.isFinite(playerPosition.eastingM) ||
    !Number.isFinite(playerPosition.northingM) ||
    !Number.isFinite(playerPosition.elevationM)
  ) {
    return null;
  }
  const candidates = session.state.vehicles
    .filter(({ occupancy }) => occupancy.mode === "parked")
    .map((vehicle) => {
      const distanceM = Math.hypot(
        vehicle.position.eastingM - playerPosition.eastingM,
        vehicle.position.northingM - playerPosition.northingM,
        vehicle.position.elevationM - playerPosition.elevationM,
      );
      const rule = session.rules.archetypes.find(
        ({ id }) => id === vehicle.archetypeId,
      );
      return {
        vehicleId: vehicle.vehicleId,
        archetypeId: vehicle.archetypeId,
        distanceM,
        canEnter: distanceM <= rule.maxEntryDistanceM,
      };
    })
    .sort(
      (left, right) =>
        left.distanceM - right.distanceM ||
        left.vehicleId.localeCompare(right.vehicleId),
    );
  return candidates.length > 0 ? deepFreeze(candidates[0]) : null;
}

export function dispatchWorldVehicleFleet(session, command) {
  const reduced = reduceVehicleFleet(session.state, command, session.rules);
  if (!reduced.ok) return deepFreeze({ ...reduced, session });
  if (
    !fleetIsSpatiallySafe(
      reduced.state,
      session.rules,
      session.origin,
      session.collision,
      session.navigation,
    )
  ) {
    const active = activeWorldVehicle({ ...session, state: reduced.state });
    const pose = active ? movementLocalPose(active, session.origin) : null;
    const radiusM = active
      ? gameplayArchetype(active, session.rules).collisionRadiusM
      : DEFAULT_VEHICLE_ARCHETYPES[0].collisionRadiusM;
    const collisionBlocked =
      pose && !isLocalPoseWalkable(pose, session.collision, radiusM);
    return deepFreeze({
      ok: false,
      events: [],
      error: {
        code: collisionBlocked
          ? "vehicle_blocked_by_collision"
          : "vehicle_left_suitable_road",
      },
      state: session.state,
      session,
    });
  }
  const nextSession = deepFreeze({ ...session, state: reduced.state });
  return deepFreeze({ ...reduced, session: nextSession });
}

export function vehicleFleetCheckpoint(session) {
  if (!validateVehicleFleetState(session?.state, session?.rules)) {
    fail(
      "invalid_world_vehicle_fleet_session",
      "Cannot checkpoint an invalid vehicle fleet session.",
    );
  }
  return deepFreeze(cloneJson(session.state, "vehicle fleet checkpoint"));
}

export const WORLD_VEHICLE_FLEET_DEFAULTS = deepFreeze({
  fixedStepSeconds: FIXED_STEP_SECONDS,
  archetypes: WORLD_VEHICLE_ARCHETYPES,
});
