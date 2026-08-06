import {
  createPlayerMovementRules,
  createPlayerMovementState,
  reducePlayerMovement,
  validatePlayerMovementState,
} from "../game/playerMovement.mjs";
import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";
import {
  isSupportedCollisionDocument,
  prepareWorldCollisionDocument,
  prepareWorldCollisionForSession,
} from "./worldCollision.mjs";

export {
  isSupportedCollisionDocument,
  prepareWorldCollisionDocument,
  prepareWorldCollisionForSession,
};

const LOCAL_MARGIN_M = 2;
const PLAYER_RADIUS_M = 0.42;
const FIXED_STEP_SECONDS = 1 / 60;
const WALK_SPEED_MPS = 1.65;
const SPRINT_SPEED_MPS = 4.8;
const TWO_PI = Math.PI * 2;
const MAX_COLLISION_REFERENCES_PER_CELL = 4_096;
const MAX_COLLISION_FOOTPRINT_POINTS = 5;
const MAX_COLLISION_FOOTPRINTS_PER_OBSTACLE = 4;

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

/**
 * Converts Vincity's clockwise grid heading (zero at north) to Babylon's
 * right-handed yaw. In the rebased render frame, grid north is local -Z.
 */
export function babylonYawFromGridHeading(headingRad) {
  if (!Number.isFinite(headingRad) || headingRad < 0 || headingRad >= TWO_PI) {
    fail(
      "invalid_grid_heading",
      "Grid heading must be finite radians in the range [0, 2π).",
    );
  }
  return headingRad === 0 ? 0 : -headingRad;
}

export function movementLocalPose(state, origin) {
  return deepFreeze({
    x: state.position.eastingM - origin.eastingM,
    y: state.position.elevationM,
    z: origin.northingM - state.position.northingM,
    headingRad: state.headingRad,
  });
}

function finiteCollisionPoint(point) {
  return Array.isArray(point)
    ? point.length === 2 && point.every(Number.isFinite)
    : finiteLocalPoint(point);
}

function collisionPointX(point) {
  return Array.isArray(point) ? point[0] : point.x;
}

function collisionPointZ(point) {
  return Array.isArray(point) ? point[1] : point.z;
}

function pointInPolygon(point, ring) {
  let inside = false;
  for (
    let current = 0, previous = ring.length - 1;
    current < ring.length;
    previous = current++
  ) {
    const a = ring[current];
    const b = ring[previous];
    const ax = collisionPointX(a);
    const az = collisionPointZ(a);
    const bx = collisionPointX(b);
    const bz = collisionPointZ(b);
    const crosses =
      az > point.z !== bz > point.z &&
      point.x < ((bx - ax) * (point.z - az)) / (bz - az) + ax;
    if (crosses) inside = !inside;
  }
  return inside;
}

function collisionSamples(point, radiusM) {
  return [
    point,
    { x: point.x + radiusM, z: point.z },
    { x: point.x - radiusM, z: point.z },
    { x: point.x, z: point.z + radiusM },
    { x: point.x, z: point.z - radiusM },
  ];
}

function sampleIntersectsCollisionGrid(sample, collision) {
  const key = `${Math.floor(sample.x / collision.cellSizeM)}:${Math.floor(
    sample.z / collision.cellSizeM,
  )}`;
  const obstacles = collision.cells[key];
  if (!Array.isArray(obstacles)) return false;
  return obstacles.some(
    (bounds) =>
      Array.isArray(bounds) &&
      bounds.length === 4 &&
      bounds.every(Number.isFinite) &&
      sample.x >= bounds[0] &&
      sample.z >= bounds[1] &&
      sample.x <= bounds[2] &&
      sample.z <= bounds[3],
  );
}

function finiteBounds(bounds) {
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    bounds.every(Number.isFinite) &&
    bounds[0] <= bounds[2] &&
    bounds[1] <= bounds[3]
  );
}

function pointToSegmentDistance(point, start, end) {
  const deltaX = end.x - start.x;
  const deltaZ = end.z - start.z;
  const lengthSquared = deltaX * deltaX + deltaZ * deltaZ;
  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.z - start.z);
  }
  const ratio = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * deltaX + (point.z - start.z) * deltaZ) /
        lengthSquared,
    ),
  );
  return Math.hypot(
    point.x - (start.x + ratio * deltaX),
    point.z - (start.z + ratio * deltaZ),
  );
}

function circleIntersectsFootprint(point, radiusM, footprint) {
  if (pointInPolygon(point, footprint)) return true;
  for (let index = 1; index < footprint.length; index += 1) {
    const [startX, startZ] = footprint[index - 1];
    const [endX, endZ] = footprint[index];
    if (
      pointToSegmentDistance(
        point,
        { x: startX, z: startZ },
        { x: endX, z: endZ },
      ) <= radiusM
    ) {
      return true;
    }
  }
  return false;
}

function poseIntersectsPresentationGrid(point, radiusM, collision) {
  const obstacleIndexes = new Set();
  const minimumEastingIndex = Math.floor(
    (point.x - radiusM) / collision.cellSizeM,
  );
  const maximumEastingIndex = Math.floor(
    (point.x + radiusM) / collision.cellSizeM,
  );
  const minimumNorthingIndex = Math.floor(
    (point.z - radiusM) / collision.cellSizeM,
  );
  const maximumNorthingIndex = Math.floor(
    (point.z + radiusM) / collision.cellSizeM,
  );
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
      const references = collision.cells[`${eastingIndex}:${northingIndex}`];
      if (references === undefined) continue;
      if (
        !Array.isArray(references) ||
        references.length > MAX_COLLISION_REFERENCES_PER_CELL
      ) {
        return "invalid";
      }
      for (const obstacleIndex of references) {
        if (
          !Number.isSafeInteger(obstacleIndex) ||
          obstacleIndex < 0 ||
          obstacleIndex >= collision.obstacles.length
        ) {
          return "invalid";
        }
        obstacleIndexes.add(obstacleIndex);
      }
    }
  }
  for (const obstacleIndex of obstacleIndexes) {
    const obstacle = collision.obstacles[obstacleIndex];
    if (
      typeof obstacle?.id !== "string" ||
      !finiteBounds(obstacle.bounds) ||
      !Array.isArray(obstacle.footprints) ||
      obstacle.footprints.length < 1 ||
      obstacle.footprints.length > MAX_COLLISION_FOOTPRINTS_PER_OBSTACLE
    ) {
      return "invalid";
    }
    if (
      point.x + radiusM < obstacle.bounds[0] ||
      point.z + radiusM < obstacle.bounds[1] ||
      point.x - radiusM > obstacle.bounds[2] ||
      point.z - radiusM > obstacle.bounds[3]
    ) {
      continue;
    }
    for (const footprint of obstacle.footprints) {
      if (
        !Array.isArray(footprint) ||
        footprint.length < 4 ||
        footprint.length > MAX_COLLISION_FOOTPRINT_POINTS ||
        footprint.some((entry) => !finiteCollisionPoint(entry))
      ) {
        return "invalid";
      }
      if (circleIntersectsFootprint(point, radiusM, footprint)) {
        return "blocked";
      }
    }
  }
  return "clear";
}

export function isLocalPoseWalkable(
  localPose,
  collision,
  radiusM = PLAYER_RADIUS_M,
) {
  if (
    !finiteLocalPoint(localPose) ||
    !Number.isFinite(radiusM) ||
    radiusM < 0 ||
    radiusM > 2
  ) {
    return false;
  }
  if (!isSupportedCollisionDocument(collision)) return false;
  const samples = collisionSamples(localPose, radiusM);
  if (collision.schemaVersion === 2) {
    return !samples.some((sample) =>
      sampleIntersectsCollisionGrid(sample, collision),
    );
  }
  if (collision.schemaVersion === 4) {
    return (
      poseIntersectsPresentationGrid(localPose, radiusM, collision) === "clear"
    );
  }
  const obstacles = collision.obstacles;
  return !obstacles.some(
    ({ footprint }) =>
      Array.isArray(footprint) &&
      footprint.length >= 3 &&
      samples.some((sample) => pointInPolygon(sample, footprint)),
  );
}

export function createWorldSafeBounds(nodes, origin) {
  if (
    !Array.isArray(nodes) ||
    nodes.length < 2 ||
    nodes.some((node) => !finiteLocalPoint(node))
  ) {
    fail(
      "invalid_world_navigation",
      "The world road graph needs at least two finite nodes.",
    );
  }
  const eastings = nodes.map(({ x }) => origin.eastingM + x);
  const northings = nodes.map(({ z }) => origin.northingM - z);
  return {
    crs: "EPSG:32649",
    minEastingM: Math.min(...eastings) - LOCAL_MARGIN_M,
    maxEastingM: Math.max(...eastings) + LOCAL_MARGIN_M,
    minNorthingM: Math.min(...northings) - LOCAL_MARGIN_M,
    maxNorthingM: Math.max(...northings) + LOCAL_MARGIN_M,
    minElevationM: -1,
    maxElevationM: 50,
  };
}

function movementStateFromCheckpoint(checkpoint, rules) {
  if (
    !checkpoint ||
    checkpoint.spawnId !== rules.spawn.id ||
    checkpoint.spawnVersion !== rules.spawn.version
  ) {
    return null;
  }
  const candidate = {
    schemaVersion: 1,
    spawnRef: { id: checkpoint.spawnId, version: checkpoint.spawnVersion },
    position: {
      crs: checkpoint.crs,
      eastingM: checkpoint.eastingM,
      northingM: checkpoint.northingM,
      elevationM: checkpoint.elevationM,
    },
    headingRad: checkpoint.headingRad,
    movement: {
      mode: "stopped",
      walkAxis: 0,
      velocityEastMps: 0,
      velocityNorthMps: 0,
    },
  };
  return validatePlayerMovementState(candidate, rules) ? candidate : null;
}

export function createWorldMovementSession(input) {
  let manifest;
  let navigation;
  let collision;
  let checkpoint;
  let expectedCollisionSchemaVersion;
  try {
    ({
      manifest,
      navigation,
      collision,
      checkpoint = null,
      expectedCollisionSchemaVersion,
    } = cloneJson(input, "world movement input"));
  } catch {
    fail(
      "invalid_world_movement_input",
      "World movement input must contain finite JSON data.",
    );
  }
  const origin = manifest?.coordinateSystem?.origin;
  collision = prepareWorldCollisionForSession({
    collision,
    manifest,
    navigation,
    expectedSchemaVersion: expectedCollisionSchemaVersion,
  });
  const spawn = navigation?.safeSpawns?.[0];
  const nodes = navigation?.roadGraph?.nodes;
  if (
    origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    !spawn ||
    typeof spawn.id !== "string" ||
    !finiteLocalPoint(spawn.position) ||
    !Number.isFinite(spawn.headingRad) ||
    !isSupportedCollisionDocument(collision)
  ) {
    fail(
      "invalid_world_movement_input",
      "World movement requires a UTM origin, safe spawn, road graph, and collision document.",
    );
  }
  const rules = createPlayerMovementRules({
    fixedStepSeconds: FIXED_STEP_SECONDS,
    walkSpeedMps: WALK_SPEED_MPS,
    sprintSpeedMps: SPRINT_SPEED_MPS,
    turnSpeedRadPerSecond: 2.6,
    safeBounds: createWorldSafeBounds(nodes, origin),
    spawn: {
      id: spawn.id,
      version: 1,
      position: canonicalPosition(spawn.position, origin),
      headingRad:
        ((spawn.headingRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
    },
  });
  const recovered = movementStateFromCheckpoint(checkpoint, rules);
  const recoveredLocalPose = recovered
    ? movementLocalPose(recovered, origin)
    : null;
  const useCheckpoint =
    recovered && isLocalPoseWalkable(recoveredLocalPose, collision);
  const state = useCheckpoint ? recovered : createPlayerMovementState(rules);
  if (!isLocalPoseWalkable(movementLocalPose(state, origin), collision)) {
    fail(
      "unsafe_world_spawn",
      "The generated walking spawn intersects collision geometry.",
    );
  }
  return deepFreeze({
    rules,
    state,
    origin,
    collision,
    usedCheckpoint: Boolean(useCheckpoint),
  });
}

export function dispatchWorldMovement(session, command) {
  const reduced = reducePlayerMovement(session.state, command, session.rules);
  if (!reduced.ok) {
    return deepFreeze({ ...reduced, session });
  }
  const localPose = movementLocalPose(reduced.state, session.origin);
  if (!isLocalPoseWalkable(localPose, session.collision)) {
    return deepFreeze({
      ok: false,
      events: [],
      error: { code: "movement_blocked_by_collision" },
      state: session.state,
      session,
    });
  }
  const nextSession = deepFreeze({ ...session, state: reduced.state });
  return deepFreeze({ ...reduced, session: nextSession });
}

export function movementCheckpoint(session) {
  const { position, headingRad, spawnRef } = session.state;
  return deepFreeze({
    ...position,
    headingRad,
    spawnId: spawnRef.id,
    spawnVersion: spawnRef.version,
  });
}

export function nearestNamedRoad(localPose, navigation) {
  if (!finiteLocalPoint(localPose)) return null;
  let nearest = null;
  const nodeById = new Map(
    (navigation?.roadGraph?.nodes || []).map((node) => [node.id, node]),
  );
  const roads = Array.isArray(navigation?.roadCenterlines)
    ? navigation.roadCenterlines
    : (navigation?.roadGraph?.edges || []).map((edge) => ({
        id: edge.roadFeatureId,
        name: edge.name,
        points: [nodeById.get(edge.from), nodeById.get(edge.to)],
      }));
  for (const road of roads) {
    if (!road.name || !Array.isArray(road.points)) continue;
    for (let index = 0; index < road.points.length - 1; index += 1) {
      const start = road.points[index];
      const end = road.points[index + 1];
      if (!finiteLocalPoint(start) || !finiteLocalPoint(end)) continue;
      const distanceM = pointToSegmentDistance(localPose, start, end);
      if (
        !nearest ||
        distanceM < nearest.distanceM ||
        (distanceM === nearest.distanceM &&
          road.id.localeCompare(nearest.roadFeatureId) < 0)
      ) {
        nearest = { roadFeatureId: road.id, name: road.name, distanceM };
      }
    }
  }
  return nearest ? deepFreeze(nearest) : null;
}

export const WORLD_MOVEMENT_DEFAULTS = deepFreeze({
  fixedStepSeconds: FIXED_STEP_SECONDS,
  playerRadiusM: PLAYER_RADIUS_M,
  sprintSpeedMps: SPRINT_SPEED_MPS,
  walkSpeedMps: WALK_SPEED_MPS,
});
