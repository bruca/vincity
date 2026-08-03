import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";

export const PLAYER_MOVEMENT_STATE_SCHEMA_VERSION = 1;
export const PLAYER_MOVEMENT_COMMAND_SCHEMA_VERSION = 1;
export const PLAYER_MOVEMENT_EVENT_SCHEMA_VERSION = 1;

const SIMULATION_CRS = "EPSG:32649";
const TWO_PI = Math.PI * 2;
const NUMBER_EPSILON = 1e-9;
const MIN_FIXED_STEP_SECONDS = 1 / 240;
const MAX_FIXED_STEP_SECONDS = 1 / 10;
const MIN_WALK_SPEED_MPS = 0.1;
const MAX_WALK_SPEED_MPS = 3;
const MIN_SPRINT_SPEED_MPS = 1;
const MAX_SPRINT_SPEED_MPS = 8;
const MIN_TURN_SPEED_RAD_PER_SECOND = 0.1;
const MAX_TURN_SPEED_RAD_PER_SECOND = TWO_PI;

const STATE_KEYS = [
  "schemaVersion",
  "spawnRef",
  "position",
  "headingRad",
  "movement",
];
const POSITION_KEYS = ["crs", "eastingM", "northingM", "elevationM"];
const MOVEMENT_KEYS = [
  "mode",
  "walkAxis",
  "velocityEastMps",
  "velocityNorthMps",
];
const RULE_KEYS = [
  "fixedStepSeconds",
  "walkSpeedMps",
  "sprintSpeedMps",
  "turnSpeedRadPerSecond",
  "safeBounds",
  "spawn",
];
const SAFE_BOUNDS_KEYS = [
  "crs",
  "minEastingM",
  "maxEastingM",
  "minNorthingM",
  "maxNorthingM",
  "minElevationM",
  "maxElevationM",
];
const SPAWN_KEYS = ["id", "version", "position", "headingRad"];

function hasExactKeys(value, expectedKeys) {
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

function isFiniteInRange(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function isAxis(value) {
  return isFiniteInRange(value, -1, 1) && value !== 0;
}

function isPosition(position) {
  return (
    hasExactKeys(position, POSITION_KEYS) &&
    position.crs === SIMULATION_CRS &&
    isFiniteInRange(position.eastingM, 100_000, 900_000) &&
    isFiniteInRange(position.northingM, 0, 10_000_000) &&
    isFiniteInRange(position.elevationM, -500, 9_000)
  );
}

function isWithinSafeBounds(position, safeBounds) {
  return (
    position.eastingM >= safeBounds.minEastingM &&
    position.eastingM <= safeBounds.maxEastingM &&
    position.northingM >= safeBounds.minNorthingM &&
    position.northingM <= safeBounds.maxNorthingM &&
    position.elevationM >= safeBounds.minElevationM &&
    position.elevationM <= safeBounds.maxElevationM
  );
}

function validateRulesShape(rules) {
  if (
    !hasExactKeys(rules, RULE_KEYS) ||
    !isFiniteInRange(
      rules.fixedStepSeconds,
      MIN_FIXED_STEP_SECONDS,
      MAX_FIXED_STEP_SECONDS,
    ) ||
    !isFiniteInRange(
      rules.walkSpeedMps,
      MIN_WALK_SPEED_MPS,
      MAX_WALK_SPEED_MPS,
    ) ||
    !isFiniteInRange(
      rules.sprintSpeedMps,
      MIN_SPRINT_SPEED_MPS,
      MAX_SPRINT_SPEED_MPS,
    ) ||
    rules.sprintSpeedMps <= rules.walkSpeedMps ||
    !isFiniteInRange(
      rules.turnSpeedRadPerSecond,
      MIN_TURN_SPEED_RAD_PER_SECOND,
      MAX_TURN_SPEED_RAD_PER_SECOND,
    ) ||
    !hasExactKeys(rules.safeBounds, SAFE_BOUNDS_KEYS) ||
    rules.safeBounds.crs !== SIMULATION_CRS ||
    !isFiniteInRange(rules.safeBounds.minEastingM, 100_000, 900_000) ||
    !isFiniteInRange(rules.safeBounds.maxEastingM, 100_000, 900_000) ||
    !isFiniteInRange(rules.safeBounds.minNorthingM, 0, 10_000_000) ||
    !isFiniteInRange(rules.safeBounds.maxNorthingM, 0, 10_000_000) ||
    !isFiniteInRange(rules.safeBounds.minElevationM, -500, 9_000) ||
    !isFiniteInRange(rules.safeBounds.maxElevationM, -500, 9_000) ||
    rules.safeBounds.minEastingM >= rules.safeBounds.maxEastingM ||
    rules.safeBounds.minNorthingM >= rules.safeBounds.maxNorthingM ||
    rules.safeBounds.minElevationM > rules.safeBounds.maxElevationM ||
    !hasExactKeys(rules.spawn, SPAWN_KEYS) ||
    typeof rules.spawn.id !== "string" ||
    rules.spawn.id.length === 0 ||
    rules.spawn.id.length > 128 ||
    !Number.isSafeInteger(rules.spawn.version) ||
    rules.spawn.version < 1 ||
    !isPosition(rules.spawn.position) ||
    !isFiniteInRange(rules.spawn.headingRad, 0, TWO_PI) ||
    rules.spawn.headingRad === TWO_PI ||
    !isWithinSafeBounds(rules.spawn.position, rules.safeBounds)
  ) {
    throw new EngineContractError(
      "invalid_movement_rules",
      "Movement rules must define bounded fixed-step walking and sprint speeds plus a safe versioned EPSG:32649 spawn.",
    );
  }
}

/**
 * Defines immutable, release-specific walking rules. The caller supplies the
 * reviewed spawn and safe envelope; this module never invents geography.
 */
export function createPlayerMovementRules(input) {
  let rules;
  try {
    rules = cloneJson(input, "player movement rules");
  } catch {
    throw new EngineContractError(
      "invalid_movement_rules",
      "Movement rules must contain finite JSON values.",
    );
  }
  validateRulesShape(rules);
  return deepFreeze(rules);
}

function stoppedMovement(mode = "stopped") {
  return {
    mode,
    walkAxis: 0,
    velocityEastMps: 0,
    velocityNorthMps: 0,
  };
}

/**
 * Creates a player at the rules' safe spawn. Heading zero is grid north and
 * positive headings rotate clockwise toward grid east.
 */
export function createPlayerMovementState(rules) {
  validateRulesShape(rules);
  return deepFreeze({
    schemaVersion: PLAYER_MOVEMENT_STATE_SCHEMA_VERSION,
    spawnRef: { id: rules.spawn.id, version: rules.spawn.version },
    position: { ...rules.spawn.position },
    headingRad: rules.spawn.headingRad,
    movement: stoppedMovement(),
  });
}

function nearlyEqual(left, right) {
  return Math.abs(left - right) <= NUMBER_EPSILON;
}

export function validatePlayerMovementState(input, rules) {
  try {
    validateRulesShape(rules);
    const state = cloneJson(input, "player movement state");
    if (
      !hasExactKeys(state, STATE_KEYS) ||
      state.schemaVersion !== PLAYER_MOVEMENT_STATE_SCHEMA_VERSION ||
      !hasExactKeys(state.spawnRef, ["id", "version"]) ||
      state.spawnRef.id !== rules.spawn.id ||
      state.spawnRef.version !== rules.spawn.version ||
      !isPosition(state.position) ||
      !isWithinSafeBounds(state.position, rules.safeBounds) ||
      !isFiniteInRange(state.headingRad, 0, TWO_PI) ||
      state.headingRad === TWO_PI ||
      !hasExactKeys(state.movement, MOVEMENT_KEYS) ||
      !["stopped", "walking", "sprinting", "turning"].includes(
        state.movement.mode,
      )
    ) {
      return false;
    }

    if (!["walking", "sprinting"].includes(state.movement.mode)) {
      return (
        state.movement.walkAxis === 0 &&
        state.movement.velocityEastMps === 0 &&
        state.movement.velocityNorthMps === 0
      );
    }

    if (!isAxis(state.movement.walkAxis)) return false;
    const speedMps =
      (state.movement.mode === "sprinting"
        ? rules.sprintSpeedMps
        : rules.walkSpeedMps) * state.movement.walkAxis;
    return (
      nearlyEqual(
        state.movement.velocityEastMps,
        Math.sin(state.headingRad) * speedMps,
      ) &&
      nearlyEqual(
        state.movement.velocityNorthMps,
        Math.cos(state.headingRad) * speedMps,
      )
    );
  } catch {
    return false;
  }
}

function failure(code) {
  return deepFreeze({ ok: false, events: [], error: { code } });
}

function success(events) {
  return deepFreeze({ ok: true, events, error: null });
}

function normalizeHeading(headingRad) {
  const normalized = ((headingRad % TWO_PI) + TWO_PI) % TWO_PI;
  return nearlyEqual(normalized, TWO_PI) ? 0 : normalized;
}

function movementEvent(type, axis) {
  const event = {
    schemaVersion: PLAYER_MOVEMENT_EVENT_SCHEMA_VERSION,
    type,
  };
  if (axis !== undefined) event.axis = axis;
  return event;
}

function nextWalkPosition(state, axis, speedMps, rules) {
  const distanceM = speedMps * axis * rules.fixedStepSeconds;
  return {
    ...state.position,
    eastingM: state.position.eastingM + Math.sin(state.headingRad) * distanceM,
    northingM:
      state.position.northingM + Math.cos(state.headingRad) * distanceM,
  };
}

/**
 * Decides one fixed-step movement command. Commands cannot supply dt, speed,
 * coordinates, or a position; those values come only from reviewed rules and
 * the previous state.
 */
export function decidePlayerMovement(state, inputCommand, rules) {
  if (!validatePlayerMovementState(state, rules)) {
    return failure("invalid_player_movement_state");
  }

  let command;
  try {
    command = cloneJson(inputCommand, "player movement command");
  } catch {
    return failure("invalid_player_movement_command");
  }

  if (
    command?.schemaVersion !== PLAYER_MOVEMENT_COMMAND_SCHEMA_VERSION ||
    typeof command.type !== "string"
  ) {
    return failure("invalid_player_movement_command");
  }

  if (["player.walk", "player.sprint"].includes(command.type)) {
    const sprinting = command.type === "player.sprint";
    if (
      !hasExactKeys(command, ["schemaVersion", "type", "axis"]) ||
      !isAxis(command.axis)
    ) {
      return failure(sprinting ? "invalid_sprint_axis" : "invalid_walk_axis");
    }
    const speedMps = sprinting ? rules.sprintSpeedMps : rules.walkSpeedMps;
    if (
      !isWithinSafeBounds(
        nextWalkPosition(state, command.axis, speedMps, rules),
        rules.safeBounds,
      )
    ) {
      return failure("outside_safe_movement_bounds");
    }
    return success([
      movementEvent(
        sprinting ? "player.sprinted" : "player.walked",
        command.axis,
      ),
    ]);
  }

  if (command.type === "player.turn") {
    if (
      !hasExactKeys(command, ["schemaVersion", "type", "axis"]) ||
      !isAxis(command.axis)
    ) {
      return failure("invalid_turn_axis");
    }
    return success([movementEvent("player.turned", command.axis)]);
  }

  if (command.type === "player.stop") {
    if (!hasExactKeys(command, ["schemaVersion", "type"])) {
      return failure("invalid_player_movement_command");
    }
    return state.movement.mode === "stopped"
      ? success([])
      : success([movementEvent("player.stopped")]);
  }

  if (command.type === "player.reset") {
    if (!hasExactKeys(command, ["schemaVersion", "type"])) {
      return failure("invalid_player_movement_command");
    }
    const spawnState = createPlayerMovementState(rules);
    const alreadyAtSpawn =
      state.movement.mode === "stopped" &&
      state.headingRad === spawnState.headingRad &&
      state.position.eastingM === spawnState.position.eastingM &&
      state.position.northingM === spawnState.position.northingM &&
      state.position.elevationM === spawnState.position.elevationM;
    return alreadyAtSpawn
      ? success([])
      : success([movementEvent("player.reset")]);
  }

  return failure("unknown_player_movement_command");
}

function assertMovementEvent(event) {
  if (
    !event ||
    event.schemaVersion !== PLAYER_MOVEMENT_EVENT_SCHEMA_VERSION ||
    ![
      "player.walked",
      "player.sprinted",
      "player.turned",
      "player.stopped",
      "player.reset",
    ].includes(event.type)
  ) {
    throw new EngineContractError(
      "invalid_movement_event",
      "Player movement event is invalid.",
    );
  }

  const hasAxis = [
    "player.walked",
    "player.sprinted",
    "player.turned",
  ].includes(event.type);
  const expectedKeys = hasAxis
    ? ["schemaVersion", "type", "axis"]
    : ["schemaVersion", "type"];
  if (!hasExactKeys(event, expectedKeys) || (hasAxis && !isAxis(event.axis))) {
    throw new EngineContractError(
      "invalid_movement_event",
      "Player movement event is invalid.",
    );
  }
}

/** Reconstructs movement state from an accepted domain event. */
export function evolvePlayerMovement(state, inputEvent, rules) {
  if (!validatePlayerMovementState(state, rules)) {
    throw new EngineContractError(
      "invalid_player_movement_state",
      "Cannot evolve an invalid player movement state.",
    );
  }
  const previousState = cloneJson(state, "player movement state");
  let event;
  try {
    event = cloneJson(inputEvent, "player movement event");
  } catch {
    throw new EngineContractError(
      "invalid_movement_event",
      "Player movement event must contain finite JSON values.",
    );
  }
  assertMovementEvent(event);

  let nextState;
  if (["player.walked", "player.sprinted"].includes(event.type)) {
    const sprinting = event.type === "player.sprinted";
    const speedMps = sprinting ? rules.sprintSpeedMps : rules.walkSpeedMps;
    const position = nextWalkPosition(
      previousState,
      event.axis,
      speedMps,
      rules,
    );
    if (!isWithinSafeBounds(position, rules.safeBounds)) {
      throw new EngineContractError(
        "outside_safe_movement_bounds",
        "Player movement event leaves the safe movement bounds.",
      );
    }
    nextState = {
      ...previousState,
      position,
      movement: {
        mode: sprinting ? "sprinting" : "walking",
        walkAxis: event.axis,
        velocityEastMps:
          Math.sin(previousState.headingRad) * speedMps * event.axis,
        velocityNorthMps:
          Math.cos(previousState.headingRad) * speedMps * event.axis,
      },
    };
  } else if (event.type === "player.turned") {
    nextState = {
      ...previousState,
      headingRad: normalizeHeading(
        previousState.headingRad +
          rules.turnSpeedRadPerSecond * event.axis * rules.fixedStepSeconds,
      ),
      movement: stoppedMovement("turning"),
    };
  } else if (event.type === "player.stopped") {
    nextState = { ...previousState, movement: stoppedMovement() };
  } else {
    nextState = createPlayerMovementState(rules);
  }

  if (!validatePlayerMovementState(nextState, rules)) {
    throw new EngineContractError(
      "invalid_player_movement_state",
      "Player movement event produced an invalid state.",
    );
  }
  return deepFreeze(nextState);
}

/** Convenience reducer for clients that do not need to store events yet. */
export function reducePlayerMovement(state, command, rules) {
  const decision = decidePlayerMovement(state, command, rules);
  const unchangedState = deepFreeze(cloneJson(state, "player movement state"));
  if (!decision.ok) {
    return deepFreeze({ ...decision, state: unchangedState });
  }
  const nextState = decision.events.reduce(
    (current, event) => evolvePlayerMovement(current, event, rules),
    unchangedState,
  );
  return deepFreeze({ ...decision, state: nextState });
}
