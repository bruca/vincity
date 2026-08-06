import {
  createScooterRules,
  createScooterState,
  reduceScooterMovement,
  validateScooterState,
} from "../game/scooterMovement.mjs";
import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";
import {
  createWorldSafeBounds,
  isLocalPoseWalkable,
  isSupportedCollisionDocument,
  movementLocalPose,
  prepareWorldCollisionForSession,
} from "./worldMovement.mjs";

const FIXED_STEP_SECONDS = 1 / 60;
const SCOOTER_COLLISION_RADIUS_M = 0.62;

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

export function isLocalPoseDrivable(
  localPose,
  navigation,
  radiusM = SCOOTER_COLLISION_RADIUS_M,
) {
  if (
    !finiteLocalPoint(localPose) ||
    !Number.isFinite(radiusM) ||
    radiusM < 0 ||
    radiusM > 2
  ) {
    return false;
  }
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
  for (const road of roads) {
    if (
      !vehicleRoadIds.has(road.id) ||
      !Array.isArray(road.points) ||
      road.points.length < 2
    ) {
      continue;
    }
    const halfDrivableWidthM = Math.max(
      0.8,
      (Number.isFinite(road.widthM) ? road.widthM : 6) / 2 - radiusM,
    );
    for (let index = 0; index < road.points.length - 1; index += 1) {
      const start = road.points[index];
      const end = road.points[index + 1];
      if (
        finiteLocalPoint(start) &&
        finiteLocalPoint(end) &&
        pointToSegmentDistance(localPose, start, end) <= halfDrivableWidthM
      ) {
        return true;
      }
    }
  }
  return false;
}

function stateFromCheckpoint(checkpoint, rules) {
  if (
    !checkpoint ||
    checkpoint.schemaVersion !== 1 ||
    checkpoint.scooterId !== rules.spawn.scooterId ||
    checkpoint.spawnId !== rules.spawn.id ||
    checkpoint.spawnVersion !== rules.spawn.version ||
    !checkpoint.occupancy
  ) {
    return null;
  }
  const speedMps = checkpoint.speedMps;
  const headingRad = checkpoint.headingRad;
  const candidate = {
    schemaVersion: 1,
    scooterId: checkpoint.scooterId,
    spawnRef: {
      id: checkpoint.spawnId,
      version: checkpoint.spawnVersion,
    },
    position: {
      crs: checkpoint.crs,
      eastingM: checkpoint.eastingM,
      northingM: checkpoint.northingM,
      elevationM: checkpoint.elevationM,
    },
    headingRad,
    speedMps,
    steeringAngleRad: checkpoint.steeringAngleRad,
    velocityEastMps: Math.sin(headingRad) * speedMps,
    velocityNorthMps: Math.cos(headingRad) * speedMps,
    occupancy: checkpoint.occupancy,
  };
  return validateScooterState(candidate, rules) ? candidate : null;
}

export function createWorldScooterSession(input) {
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
    } = cloneJson(input, "world scooter input"));
  } catch {
    fail(
      "invalid_world_scooter_input",
      "World scooter input must contain finite JSON data.",
    );
  }
  const origin = manifest?.coordinateSystem?.origin;
  collision = prepareWorldCollisionForSession({
    collision,
    manifest,
    navigation,
    expectedSchemaVersion: expectedCollisionSchemaVersion,
  });
  const spawn = navigation?.vehicleSpawns?.[0];
  const nodes = navigation?.roadGraph?.nodes;
  if (
    origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    !spawn ||
    typeof spawn.id !== "string" ||
    typeof spawn.vehicleId !== "string" ||
    spawn.vehicleKind !== "scooter" ||
    !finiteLocalPoint(spawn.position) ||
    !Number.isFinite(spawn.headingRad) ||
    typeof riderId !== "string" ||
    !riderId ||
    !isSupportedCollisionDocument(collision)
  ) {
    fail(
      "invalid_world_scooter_input",
      "World scooter requires a UTM origin, generated scooter spawn, rider, road graph, and collision document.",
    );
  }
  const rules = createScooterRules({
    fixedStepSeconds: FIXED_STEP_SECONDS,
    maxEntryDistanceM: 3,
    maxForwardSpeedMps: 9,
    maxReverseSpeedMps: 1.5,
    forwardAccelerationMps2: 3.2,
    reverseAccelerationMps2: 1.4,
    brakeDecelerationMps2: 7,
    coastDecelerationMps2: 0.8,
    maxSteeringAngleRad: 0.48,
    steeringRateRadPerSecond: 2.4,
    steeringReturnRateRadPerSecond: 2.8,
    wheelbaseM: 1.35,
    safeBounds: createWorldSafeBounds(nodes, origin),
    spawn: {
      id: spawn.id,
      version: 1,
      scooterId: spawn.vehicleId,
      position: canonicalPosition(spawn.position, origin),
      headingRad:
        ((spawn.headingRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
    },
  });
  const recovered = stateFromCheckpoint(checkpoint, rules);
  const recoveredPose = recovered ? movementLocalPose(recovered, origin) : null;
  const recoveredRiderMatches =
    recovered?.occupancy.mode !== "ridden" ||
    recovered.occupancy.riderId === riderId;
  const useCheckpoint =
    recovered &&
    recoveredRiderMatches &&
    isLocalPoseWalkable(recoveredPose, collision, SCOOTER_COLLISION_RADIUS_M) &&
    isLocalPoseDrivable(recoveredPose, navigation);
  const state = useCheckpoint ? recovered : createScooterState(rules);
  const localPose = movementLocalPose(state, origin);
  if (
    !isLocalPoseWalkable(localPose, collision, SCOOTER_COLLISION_RADIUS_M) ||
    !isLocalPoseDrivable(localPose, navigation)
  ) {
    fail(
      "unsafe_world_scooter_spawn",
      "The generated scooter spawn is outside the drivable road or intersects collision geometry.",
    );
  }
  return deepFreeze({
    rules,
    state,
    origin,
    collision,
    navigation,
    riderId,
    usedCheckpoint: Boolean(useCheckpoint),
  });
}

export function dispatchWorldScooter(session, command) {
  const reduced = reduceScooterMovement(session.state, command, session.rules);
  if (!reduced.ok) return deepFreeze({ ...reduced, session });
  const localPose = movementLocalPose(reduced.state, session.origin);
  if (
    !isLocalPoseWalkable(
      localPose,
      session.collision,
      SCOOTER_COLLISION_RADIUS_M,
    )
  ) {
    return deepFreeze({
      ok: false,
      events: [],
      error: { code: "scooter_blocked_by_collision" },
      state: session.state,
      session,
    });
  }
  if (!isLocalPoseDrivable(localPose, session.navigation)) {
    return deepFreeze({
      ok: false,
      events: [],
      error: { code: "scooter_left_drivable_road" },
      state: session.state,
      session,
    });
  }
  const nextSession = deepFreeze({ ...session, state: reduced.state });
  return deepFreeze({ ...reduced, session: nextSession });
}

export function scooterCheckpoint(session) {
  const { state } = session;
  return deepFreeze({
    schemaVersion: 1,
    scooterId: state.scooterId,
    spawnId: state.spawnRef.id,
    spawnVersion: state.spawnRef.version,
    ...state.position,
    headingRad: state.headingRad,
    speedMps: state.speedMps,
    steeringAngleRad: state.steeringAngleRad,
    occupancy: { ...state.occupancy },
  });
}

export const WORLD_SCOOTER_DEFAULTS = deepFreeze({
  fixedStepSeconds: FIXED_STEP_SECONDS,
  collisionRadiusM: SCOOTER_COLLISION_RADIUS_M,
});
