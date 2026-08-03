import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";

export const SCOOTER_STATE_SCHEMA_VERSION = 1;
export const SCOOTER_COMMAND_SCHEMA_VERSION = 1;
export const SCOOTER_EVENT_SCHEMA_VERSION = 1;

const SIMULATION_CRS = "EPSG:32649";
const TWO_PI = Math.PI * 2;
const EPSILON = 1e-9;

const POSITION_KEYS = ["crs", "eastingM", "northingM", "elevationM"];
const SAFE_BOUNDS_KEYS = [
  "crs",
  "minEastingM",
  "maxEastingM",
  "minNorthingM",
  "maxNorthingM",
  "minElevationM",
  "maxElevationM",
];
const SPAWN_KEYS = ["id", "version", "scooterId", "position", "headingRad"];
const RULE_KEYS = [
  "fixedStepSeconds",
  "maxEntryDistanceM",
  "maxForwardSpeedMps",
  "maxReverseSpeedMps",
  "forwardAccelerationMps2",
  "reverseAccelerationMps2",
  "brakeDecelerationMps2",
  "coastDecelerationMps2",
  "maxSteeringAngleRad",
  "steeringRateRadPerSecond",
  "steeringReturnRateRadPerSecond",
  "wheelbaseM",
  "safeBounds",
  "spawn",
];
const STATE_KEYS = [
  "schemaVersion",
  "scooterId",
  "spawnRef",
  "position",
  "headingRad",
  "speedMps",
  "steeringAngleRad",
  "velocityEastMps",
  "velocityNorthMps",
  "occupancy",
];

function hasExactKeys(value, expectedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  return (
    keys.length === expected.length &&
    keys.every((key, index) => key === expected[index])
  );
}

function isFiniteInRange(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function isPositiveAxis(value) {
  return isFiniteInRange(value, Number.MIN_VALUE, 1);
}

function isSteeringAxis(value) {
  return isFiniteInRange(value, -1, 1);
}

function isOpaqueId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  );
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

function isWithinSafeBounds(position, bounds) {
  return (
    position.eastingM >= bounds.minEastingM &&
    position.eastingM <= bounds.maxEastingM &&
    position.northingM >= bounds.minNorthingM &&
    position.northingM <= bounds.maxNorthingM &&
    position.elevationM >= bounds.minElevationM &&
    position.elevationM <= bounds.maxElevationM
  );
}

function validateRulesShape(rules) {
  if (
    !hasExactKeys(rules, RULE_KEYS) ||
    !isFiniteInRange(rules.fixedStepSeconds, 1 / 240, 1 / 10) ||
    !isFiniteInRange(rules.maxEntryDistanceM, 0.5, 5) ||
    !isFiniteInRange(rules.maxForwardSpeedMps, 0.5, 30) ||
    !isFiniteInRange(rules.maxReverseSpeedMps, 0.25, 5) ||
    !isFiniteInRange(rules.forwardAccelerationMps2, 0.1, 10) ||
    !isFiniteInRange(rules.reverseAccelerationMps2, 0.1, 5) ||
    !isFiniteInRange(rules.brakeDecelerationMps2, 0.1, 20) ||
    !isFiniteInRange(rules.coastDecelerationMps2, 0.01, 5) ||
    !isFiniteInRange(rules.maxSteeringAngleRad, 0.05, Math.PI / 3) ||
    !isFiniteInRange(rules.steeringRateRadPerSecond, 0.1, 4) ||
    !isFiniteInRange(rules.steeringReturnRateRadPerSecond, 0.1, 4) ||
    !isFiniteInRange(rules.wheelbaseM, 0.5, 3) ||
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
    !isOpaqueId(rules.spawn.id) ||
    !Number.isSafeInteger(rules.spawn.version) ||
    rules.spawn.version < 1 ||
    !isOpaqueId(rules.spawn.scooterId) ||
    !isPosition(rules.spawn.position) ||
    !isFiniteInRange(rules.spawn.headingRad, 0, TWO_PI) ||
    rules.spawn.headingRad === TWO_PI ||
    !isWithinSafeBounds(rules.spawn.position, rules.safeBounds)
  ) {
    throw new EngineContractError(
      "invalid_scooter_rules",
      "Scooter rules must define bounded fixed-step motion and a safe versioned EPSG:32649 spawn.",
    );
  }
}

export function createScooterRules(input) {
  let rules;
  try {
    rules = cloneJson(input, "scooter rules");
  } catch {
    throw new EngineContractError(
      "invalid_scooter_rules",
      "Scooter rules must contain finite JSON values.",
    );
  }
  validateRulesShape(rules);
  return deepFreeze(rules);
}

function parkedOccupancy() {
  return { mode: "parked", riderId: null };
}

export function createScooterState(rules) {
  validateRulesShape(rules);
  return deepFreeze({
    schemaVersion: SCOOTER_STATE_SCHEMA_VERSION,
    scooterId: rules.spawn.scooterId,
    spawnRef: { id: rules.spawn.id, version: rules.spawn.version },
    position: { ...rules.spawn.position },
    headingRad: rules.spawn.headingRad,
    speedMps: 0,
    steeringAngleRad: 0,
    velocityEastMps: 0,
    velocityNorthMps: 0,
    occupancy: parkedOccupancy(),
  });
}

function nearlyEqual(left, right) {
  return Math.abs(left - right) <= EPSILON;
}

export function validateScooterState(input, rules) {
  try {
    validateRulesShape(rules);
    const state = cloneJson(input, "scooter state");
    if (
      !hasExactKeys(state, STATE_KEYS) ||
      state.schemaVersion !== SCOOTER_STATE_SCHEMA_VERSION ||
      state.scooterId !== rules.spawn.scooterId ||
      !hasExactKeys(state.spawnRef, ["id", "version"]) ||
      state.spawnRef.id !== rules.spawn.id ||
      state.spawnRef.version !== rules.spawn.version ||
      !isPosition(state.position) ||
      !isWithinSafeBounds(state.position, rules.safeBounds) ||
      !isFiniteInRange(state.headingRad, 0, TWO_PI) ||
      state.headingRad === TWO_PI ||
      !isFiniteInRange(
        state.speedMps,
        -rules.maxReverseSpeedMps,
        rules.maxForwardSpeedMps,
      ) ||
      !isFiniteInRange(
        state.steeringAngleRad,
        -rules.maxSteeringAngleRad,
        rules.maxSteeringAngleRad,
      ) ||
      !hasExactKeys(state.occupancy, ["mode", "riderId"]) ||
      !["parked", "ridden"].includes(state.occupancy.mode)
    ) {
      return false;
    }

    if (state.occupancy.mode === "parked") {
      return (
        state.occupancy.riderId === null &&
        state.speedMps === 0 &&
        state.steeringAngleRad === 0 &&
        state.velocityEastMps === 0 &&
        state.velocityNorthMps === 0
      );
    }
    if (!isOpaqueId(state.occupancy.riderId)) return false;
    return (
      nearlyEqual(
        state.velocityEastMps,
        Math.sin(state.headingRad) * state.speedMps,
      ) &&
      nearlyEqual(
        state.velocityNorthMps,
        Math.cos(state.headingRad) * state.speedMps,
      )
    );
  } catch {
    return false;
  }
}

function normalizeHeading(headingRad) {
  const normalized = ((headingRad % TWO_PI) + TWO_PI) % TWO_PI;
  return nearlyEqual(normalized, TWO_PI) ? 0 : normalized;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function moveToward(value, target, amount) {
  if (value < target) return Math.min(target, value + amount);
  if (value > target) return Math.max(target, value - amount);
  return target;
}

function event(type, riderId, axis) {
  const output = { schemaVersion: SCOOTER_EVENT_SCHEMA_VERSION, type };
  if (riderId !== undefined) output.riderId = riderId;
  if (axis !== undefined) output.axis = axis;
  return output;
}

function driveEvent(command) {
  return {
    schemaVersion: SCOOTER_EVENT_SCHEMA_VERSION,
    type: "scooter.driven",
    riderId: command.riderId,
    throttleAxis: command.throttleAxis,
    brakeAxis: command.brakeAxis,
    steeringAxis: command.steeringAxis,
  };
}

function failure(code) {
  return deepFreeze({ ok: false, events: [], error: { code } });
}

function success(events) {
  return deepFreeze({ ok: true, events, error: null });
}

function riderFailure(state, riderId) {
  if (state.occupancy.mode !== "ridden") return "scooter_not_occupied";
  if (state.occupancy.riderId !== riderId) return "scooter_rider_mismatch";
  return null;
}

function horizontalDistance(left, right) {
  return Math.hypot(
    left.eastingM - right.eastingM,
    left.northingM - right.northingM,
    left.elevationM - right.elevationM,
  );
}

function integrateDrivingEvent(state, inputEvent, rules) {
  let speedMps = state.speedMps;
  let steeringAngleRad = state.steeringAngleRad;
  const dt = rules.fixedStepSeconds;

  if (inputEvent.type === "scooter.driven") {
    const steeringRate =
      inputEvent.steeringAxis === 0
        ? rules.steeringReturnRateRadPerSecond
        : rules.steeringRateRadPerSecond;
    steeringAngleRad = moveToward(
      steeringAngleRad,
      inputEvent.steeringAxis * rules.maxSteeringAngleRad,
      steeringRate * dt,
    );

    // Braking wins when controls overlap. This avoids adding throttle and
    // braking acceleration in one tick while still preserving every input in
    // the replayable event.
    if (inputEvent.brakeAxis > 0) {
      speedMps = moveToward(
        speedMps,
        0,
        rules.brakeDecelerationMps2 * inputEvent.brakeAxis * dt,
      );
    } else if (inputEvent.throttleAxis > 0) {
      speedMps = clamp(
        speedMps + rules.forwardAccelerationMps2 * inputEvent.throttleAxis * dt,
        0,
        rules.maxForwardSpeedMps,
      );
    } else if (inputEvent.throttleAxis < 0) {
      speedMps = clamp(
        speedMps + rules.reverseAccelerationMps2 * inputEvent.throttleAxis * dt,
        -rules.maxReverseSpeedMps,
        0,
      );
    } else {
      speedMps = moveToward(speedMps, 0, rules.coastDecelerationMps2 * dt);
    }
  } else if (inputEvent.type === "scooter.accelerated") {
    speedMps = clamp(
      speedMps + rules.forwardAccelerationMps2 * inputEvent.axis * dt,
      0,
      rules.maxForwardSpeedMps,
    );
  } else if (inputEvent.type === "scooter.reversed") {
    speedMps = clamp(
      speedMps - rules.reverseAccelerationMps2 * inputEvent.axis * dt,
      -rules.maxReverseSpeedMps,
      0,
    );
  } else if (inputEvent.type === "scooter.braked") {
    speedMps = moveToward(
      speedMps,
      0,
      rules.brakeDecelerationMps2 * inputEvent.axis * dt,
    );
  } else if (inputEvent.type === "scooter.steered") {
    steeringAngleRad = moveToward(
      steeringAngleRad,
      inputEvent.axis * rules.maxSteeringAngleRad,
      rules.steeringRateRadPerSecond * dt,
    );
  } else {
    speedMps = moveToward(speedMps, 0, rules.coastDecelerationMps2 * dt);
    steeringAngleRad = moveToward(
      steeringAngleRad,
      0,
      rules.steeringReturnRateRadPerSecond * dt,
    );
  }

  const headingDeltaRad =
    (speedMps / rules.wheelbaseM) * Math.tan(steeringAngleRad) * dt;
  const travelHeadingRad = normalizeHeading(
    state.headingRad + headingDeltaRad / 2,
  );
  const headingRad = normalizeHeading(state.headingRad + headingDeltaRad);
  const distanceM = speedMps * dt;
  const position = {
    ...state.position,
    eastingM: state.position.eastingM + Math.sin(travelHeadingRad) * distanceM,
    northingM:
      state.position.northingM + Math.cos(travelHeadingRad) * distanceM,
  };
  return {
    ...state,
    position,
    headingRad,
    speedMps,
    steeringAngleRad,
    velocityEastMps: Math.sin(headingRad) * speedMps,
    velocityNorthMps: Math.cos(headingRad) * speedMps,
  };
}

function commandAxis(command, type, errorCode, allowZero = false) {
  const validAxis = allowZero
    ? isSteeringAxis(command.axis)
    : isPositiveAxis(command.axis);
  if (
    command.type !== type ||
    !hasExactKeys(command, ["schemaVersion", "type", "riderId", "axis"]) ||
    !isOpaqueId(command.riderId) ||
    !validAxis
  ) {
    return { error: errorCode };
  }
  return { error: null, axis: command.axis };
}

function decideDrivingCommand(state, command, rules) {
  if (command.type === "scooter.drive") {
    if (
      !hasExactKeys(command, [
        "schemaVersion",
        "type",
        "riderId",
        "throttleAxis",
        "brakeAxis",
        "steeringAxis",
      ]) ||
      !isOpaqueId(command.riderId) ||
      !isSteeringAxis(command.throttleAxis) ||
      !isFiniteInRange(command.brakeAxis, 0, 1) ||
      !isSteeringAxis(command.steeringAxis)
    ) {
      return failure("invalid_scooter_drive_input");
    }
    const riderError = riderFailure(state, command.riderId);
    if (riderError) return failure(riderError);
    if (command.throttleAxis > 0 && state.speedMps < 0) {
      return failure("scooter_must_stop_before_accelerating");
    }
    if (command.throttleAxis < 0 && state.speedMps > 0) {
      return failure("scooter_must_stop_before_reversing");
    }
    const nextEvent = driveEvent(command);
    if (
      !isWithinSafeBounds(
        integrateDrivingEvent(state, nextEvent, rules).position,
        rules.safeBounds,
      )
    ) {
      return failure("outside_safe_scooter_bounds");
    }
    return success([nextEvent]);
  }

  const definitions = {
    "scooter.accelerate": ["scooter.accelerated", "invalid_throttle_axis"],
    "scooter.brake": ["scooter.braked", "invalid_brake_axis"],
    "scooter.reverse": ["scooter.reversed", "invalid_reverse_axis"],
    "scooter.steer": ["scooter.steered", "invalid_steering_axis"],
  };
  const definition = Object.hasOwn(definitions, command.type)
    ? definitions[command.type]
    : undefined;
  if (definition) {
    const [eventType, errorCode] = definition;
    const axisResult = commandAxis(
      command,
      command.type,
      errorCode,
      command.type === "scooter.steer",
    );
    if (axisResult.error) return failure(axisResult.error);
    const riderError = riderFailure(state, command.riderId);
    if (riderError) return failure(riderError);
    if (command.type === "scooter.accelerate" && state.speedMps < 0) {
      return failure("scooter_must_stop_before_accelerating");
    }
    if (command.type === "scooter.reverse" && state.speedMps > 0) {
      return failure("scooter_must_stop_before_reversing");
    }
    const nextEvent = event(eventType, command.riderId, axisResult.axis);
    if (
      !isWithinSafeBounds(
        integrateDrivingEvent(state, nextEvent, rules).position,
        rules.safeBounds,
      )
    ) {
      return failure("outside_safe_scooter_bounds");
    }
    return success([nextEvent]);
  }

  if (command.type === "scooter.coast") {
    if (
      !hasExactKeys(command, ["schemaVersion", "type", "riderId"]) ||
      !isOpaqueId(command.riderId)
    ) {
      return failure("invalid_scooter_command");
    }
    const riderError = riderFailure(state, command.riderId);
    if (riderError) return failure(riderError);
    const nextEvent = event("scooter.coasted", command.riderId);
    if (
      !isWithinSafeBounds(
        integrateDrivingEvent(state, nextEvent, rules).position,
        rules.safeBounds,
      )
    ) {
      return failure("outside_safe_scooter_bounds");
    }
    return success([nextEvent]);
  }
  return null;
}

/** Decides one fixed scooter input without accepting client timing or position. */
export function decideScooterMovement(state, inputCommand, rules) {
  if (!validateScooterState(state, rules)) {
    return failure("invalid_scooter_state");
  }
  let command;
  try {
    command = cloneJson(inputCommand, "scooter command");
  } catch {
    return failure("invalid_scooter_command");
  }
  if (
    command?.schemaVersion !== SCOOTER_COMMAND_SCHEMA_VERSION ||
    typeof command.type !== "string"
  ) {
    return failure("invalid_scooter_command");
  }

  if (command.type === "scooter.enter") {
    if (
      !hasExactKeys(command, [
        "schemaVersion",
        "type",
        "riderId",
        "riderPosition",
      ]) ||
      !isOpaqueId(command.riderId) ||
      !isPosition(command.riderPosition) ||
      !isWithinSafeBounds(command.riderPosition, rules.safeBounds)
    ) {
      return failure("invalid_scooter_entry");
    }
    if (state.occupancy.mode !== "parked") {
      return failure("scooter_already_occupied");
    }
    if (
      horizontalDistance(command.riderPosition, state.position) >
      rules.maxEntryDistanceM
    ) {
      return failure("scooter_too_far_to_enter");
    }
    return success([event("scooter.entered", command.riderId)]);
  }

  if (command.type === "scooter.exit") {
    if (
      !hasExactKeys(command, ["schemaVersion", "type", "riderId"]) ||
      !isOpaqueId(command.riderId)
    ) {
      return failure("invalid_scooter_exit");
    }
    const riderError = riderFailure(state, command.riderId);
    if (riderError) return failure(riderError);
    if (state.speedMps !== 0) {
      return failure("scooter_must_stop_before_exit");
    }
    return success([event("scooter.exited", command.riderId)]);
  }

  if (command.type === "scooter.stop") {
    if (
      !hasExactKeys(command, ["schemaVersion", "type", "riderId"]) ||
      !isOpaqueId(command.riderId)
    ) {
      return failure("invalid_scooter_stop");
    }
    const riderError = riderFailure(state, command.riderId);
    if (riderError) return failure(riderError);
    return success([event("scooter.stopped", command.riderId)]);
  }

  if (command.type === "scooter.reset") {
    if (!hasExactKeys(command, ["schemaVersion", "type"])) {
      return failure("invalid_scooter_command");
    }
    const spawnState = createScooterState(rules);
    return JSON.stringify(state) === JSON.stringify(spawnState)
      ? success([])
      : success([event("scooter.reset")]);
  }

  const drivingDecision = decideDrivingCommand(state, command, rules);
  return drivingDecision ?? failure("unknown_scooter_command");
}

const EVENT_DEFINITIONS = {
  "scooter.entered": { rider: true, axis: "none" },
  "scooter.exited": { rider: true, axis: "none" },
  "scooter.accelerated": { rider: true, axis: "positive" },
  "scooter.braked": { rider: true, axis: "positive" },
  "scooter.reversed": { rider: true, axis: "positive" },
  "scooter.steered": { rider: true, axis: "steering" },
  "scooter.coasted": { rider: true, axis: "none" },
  "scooter.driven": { rider: true, axis: "drive" },
  "scooter.stopped": { rider: true, axis: "none" },
  "scooter.reset": { rider: false, axis: "none" },
};

function assertScooterEvent(inputEvent) {
  const definition = Object.hasOwn(EVENT_DEFINITIONS, inputEvent?.type)
    ? EVENT_DEFINITIONS[inputEvent.type]
    : undefined;
  if (
    !definition ||
    inputEvent.schemaVersion !== SCOOTER_EVENT_SCHEMA_VERSION
  ) {
    throw new EngineContractError(
      "invalid_scooter_event",
      "Scooter event is invalid.",
    );
  }
  const expectedKeys = ["schemaVersion", "type"];
  if (definition.rider) expectedKeys.push("riderId");
  if (definition.axis === "drive") {
    expectedKeys.push("throttleAxis", "brakeAxis", "steeringAxis");
  } else if (definition.axis !== "none") {
    expectedKeys.push("axis");
  }
  const validAxis =
    definition.axis === "none" ||
    (definition.axis === "positive" && isPositiveAxis(inputEvent.axis)) ||
    (definition.axis === "steering" && isSteeringAxis(inputEvent.axis)) ||
    (definition.axis === "drive" &&
      isSteeringAxis(inputEvent.throttleAxis) &&
      isFiniteInRange(inputEvent.brakeAxis, 0, 1) &&
      isSteeringAxis(inputEvent.steeringAxis));
  if (
    !hasExactKeys(inputEvent, expectedKeys) ||
    (definition.rider && !isOpaqueId(inputEvent.riderId)) ||
    !validAxis
  ) {
    throw new EngineContractError(
      "invalid_scooter_event",
      "Scooter event is invalid.",
    );
  }
}

export function evolveScooterMovement(state, inputEvent, rules) {
  if (!validateScooterState(state, rules)) {
    throw new EngineContractError(
      "invalid_scooter_state",
      "Cannot evolve an invalid scooter state.",
    );
  }
  const previousState = cloneJson(state, "scooter state");
  let domainEvent;
  try {
    domainEvent = cloneJson(inputEvent, "scooter event");
  } catch {
    throw new EngineContractError(
      "invalid_scooter_event",
      "Scooter event must contain finite JSON values.",
    );
  }
  assertScooterEvent(domainEvent);

  let nextState;
  if (domainEvent.type === "scooter.reset") {
    nextState = createScooterState(rules);
  } else if (domainEvent.type === "scooter.entered") {
    if (previousState.occupancy.mode !== "parked") {
      throw new EngineContractError(
        "invalid_scooter_event",
        "An occupied scooter cannot be entered again.",
      );
    }
    nextState = {
      ...previousState,
      occupancy: { mode: "ridden", riderId: domainEvent.riderId },
    };
  } else {
    const riderError = riderFailure(previousState, domainEvent.riderId);
    if (riderError) {
      throw new EngineContractError(
        "invalid_scooter_event",
        "Scooter event rider does not match the current rider.",
      );
    }
    if (domainEvent.type === "scooter.stopped") {
      // A collision safety stop never integrates or relocates the scooter. It
      // keeps the rider and heading at the last valid pose while centering the
      // steering input for a predictable next tick.
      nextState = {
        ...previousState,
        speedMps: 0,
        steeringAngleRad: 0,
        velocityEastMps: 0,
        velocityNorthMps: 0,
      };
    } else if (domainEvent.type === "scooter.exited") {
      if (previousState.speedMps !== 0) {
        throw new EngineContractError(
          "scooter_must_stop_before_exit",
          "A moving scooter cannot be exited.",
        );
      }
      nextState = {
        ...previousState,
        speedMps: 0,
        steeringAngleRad: 0,
        velocityEastMps: 0,
        velocityNorthMps: 0,
        occupancy: parkedOccupancy(),
      };
    } else {
      if (
        domainEvent.type === "scooter.accelerated" &&
        previousState.speedMps < 0
      ) {
        throw new EngineContractError(
          "invalid_scooter_event",
          "A reversing scooter must stop before accelerating forward.",
        );
      }
      if (
        domainEvent.type === "scooter.reversed" &&
        previousState.speedMps > 0
      ) {
        throw new EngineContractError(
          "invalid_scooter_event",
          "A forward-moving scooter must stop before reversing.",
        );
      }
      if (
        domainEvent.type === "scooter.driven" &&
        domainEvent.throttleAxis > 0 &&
        previousState.speedMps < 0
      ) {
        throw new EngineContractError(
          "invalid_scooter_event",
          "A reversing scooter must stop before accelerating forward.",
        );
      }
      if (
        domainEvent.type === "scooter.driven" &&
        domainEvent.throttleAxis < 0 &&
        previousState.speedMps > 0
      ) {
        throw new EngineContractError(
          "invalid_scooter_event",
          "A forward-moving scooter must stop before reversing.",
        );
      }
      nextState = integrateDrivingEvent(previousState, domainEvent, rules);
      if (!isWithinSafeBounds(nextState.position, rules.safeBounds)) {
        throw new EngineContractError(
          "outside_safe_scooter_bounds",
          "Scooter event leaves the safe movement bounds.",
        );
      }
    }
  }

  if (!validateScooterState(nextState, rules)) {
    throw new EngineContractError(
      "invalid_scooter_state",
      "Scooter event produced an invalid state.",
    );
  }
  return deepFreeze(nextState);
}

export function reduceScooterMovement(state, command, rules) {
  const decision = decideScooterMovement(state, command, rules);
  const unchangedState = deepFreeze(cloneJson(state, "scooter state"));
  if (!decision.ok) {
    return deepFreeze({ ...decision, state: unchangedState });
  }
  const nextState = decision.events.reduce(
    (current, domainEvent) =>
      evolveScooterMovement(current, domainEvent, rules),
    unchangedState,
  );
  return deepFreeze({ ...decision, state: nextState });
}
