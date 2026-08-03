// @ts-check

import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";
import {
  createScooterRules,
  createScooterState,
  decideScooterMovement,
  evolveScooterMovement,
  validateScooterState,
} from "./scooterMovement.mjs";

export const VEHICLE_FLEET_RULES_SCHEMA_VERSION = 1;
export const VEHICLE_FLEET_STATE_SCHEMA_VERSION = 1;
export const VEHICLE_FLEET_COMMAND_SCHEMA_VERSION = 1;
export const VEHICLE_FLEET_EVENT_SCHEMA_VERSION = 1;

const ARCHETYPE_IDS = Object.freeze(["scooter", "car", "bus"]);
const SIMULATION_CRS = "EPSG:32649";
const POSITION_KEYS = Object.freeze([
  "crs",
  "eastingM",
  "northingM",
  "elevationM",
]);
const RULE_KEYS = Object.freeze([
  "schemaVersion",
  "fixedStepSeconds",
  "safeBounds",
  "archetypes",
  "spawns",
]);
const ARCHETYPE_KEYS = Object.freeze([
  "id",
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
  "bodyWidthM",
  "bodyLengthM",
  "collisionRadiusM",
  "minimumRoadWidthM",
  "exitClearanceM",
]);
const SPAWN_KEYS = Object.freeze([
  "id",
  "version",
  "vehicleId",
  "archetypeId",
  "position",
  "headingRad",
]);
const STATE_KEYS = Object.freeze([
  "schemaVersion",
  "playerId",
  "activeVehicleId",
  "vehicles",
]);
const VEHICLE_KEYS = Object.freeze([
  "vehicleId",
  "archetypeId",
  "spawnRef",
  "position",
  "headingRad",
  "speedMps",
  "steeringAngleRad",
  "velocityEastMps",
  "velocityNorthMps",
  "occupancy",
]);

/**
 * Built-in, reviewable gameplay profiles. They contain no renderer or brand
 * data and can be replaced only through validated source-controlled rules.
 */
export const DEFAULT_VEHICLE_ARCHETYPES = deepFreeze([
  {
    id: "scooter",
    maxEntryDistanceM: 2,
    maxForwardSpeedMps: 12,
    maxReverseSpeedMps: 3,
    forwardAccelerationMps2: 3.6,
    reverseAccelerationMps2: 1.8,
    brakeDecelerationMps2: 6.5,
    coastDecelerationMps2: 1,
    maxSteeringAngleRad: 0.62,
    steeringRateRadPerSecond: 2.4,
    steeringReturnRateRadPerSecond: 2.8,
    wheelbaseM: 1.4,
    bodyWidthM: 0.72,
    bodyLengthM: 1.88,
    collisionRadiusM: 0.62,
    minimumRoadWidthM: 2.4,
    exitClearanceM: 0.9,
  },
  {
    id: "car",
    maxEntryDistanceM: 3,
    maxForwardSpeedMps: 22,
    maxReverseSpeedMps: 5,
    forwardAccelerationMps2: 4.5,
    reverseAccelerationMps2: 2.2,
    brakeDecelerationMps2: 8.5,
    coastDecelerationMps2: 0.7,
    maxSteeringAngleRad: 0.5,
    steeringRateRadPerSecond: 1.8,
    steeringReturnRateRadPerSecond: 2.2,
    wheelbaseM: 2.6,
    bodyWidthM: 1.72,
    bodyLengthM: 3.8,
    collisionRadiusM: 0.92,
    minimumRoadWidthM: 4.5,
    exitClearanceM: 1.4,
  },
  {
    id: "bus",
    maxEntryDistanceM: 4,
    maxForwardSpeedMps: 15,
    maxReverseSpeedMps: 4,
    forwardAccelerationMps2: 1.8,
    reverseAccelerationMps2: 1.2,
    brakeDecelerationMps2: 4.5,
    coastDecelerationMps2: 0.45,
    maxSteeringAngleRad: 0.38,
    steeringRateRadPerSecond: 0.9,
    steeringReturnRateRadPerSecond: 1.2,
    wheelbaseM: 3,
    bodyWidthM: 2.45,
    bodyLengthM: 8.8,
    collisionRadiusM: 1.25,
    minimumRoadWidthM: 7.5,
    exitClearanceM: 1.8,
  },
]);

function exactObject(value, expectedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  );
}

function opaqueId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value === value.trim()
  );
}

function finiteInRange(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function positionShape(position) {
  return (
    exactObject(position, POSITION_KEYS) &&
    position.crs === SIMULATION_CRS &&
    finiteInRange(position.eastingM, 100_000, 900_000) &&
    finiteInRange(position.northingM, 0, 10_000_000) &&
    finiteInRange(position.elevationM, -500, 9_000)
  );
}

function withinBounds(position, bounds) {
  return (
    position.eastingM >= bounds.minEastingM &&
    position.eastingM <= bounds.maxEastingM &&
    position.northingM >= bounds.minNorthingM &&
    position.northingM <= bounds.maxNorthingM &&
    position.elevationM >= bounds.minElevationM &&
    position.elevationM <= bounds.maxElevationM
  );
}

function scooterRulesInput(rules, archetype, spawn) {
  return {
    fixedStepSeconds: rules.fixedStepSeconds,
    maxEntryDistanceM: archetype.maxEntryDistanceM,
    maxForwardSpeedMps: archetype.maxForwardSpeedMps,
    maxReverseSpeedMps: archetype.maxReverseSpeedMps,
    forwardAccelerationMps2: archetype.forwardAccelerationMps2,
    reverseAccelerationMps2: archetype.reverseAccelerationMps2,
    brakeDecelerationMps2: archetype.brakeDecelerationMps2,
    coastDecelerationMps2: archetype.coastDecelerationMps2,
    maxSteeringAngleRad: archetype.maxSteeringAngleRad,
    steeringRateRadPerSecond: archetype.steeringRateRadPerSecond,
    steeringReturnRateRadPerSecond: archetype.steeringReturnRateRadPerSecond,
    wheelbaseM: archetype.wheelbaseM,
    safeBounds: rules.safeBounds,
    spawn: {
      id: spawn.id,
      version: spawn.version,
      scooterId: spawn.vehicleId,
      position: spawn.position,
      headingRad: spawn.headingRad,
    },
  };
}

function invalidRules() {
  throw new EngineContractError(
    "invalid_vehicle_fleet_rules",
    "Fleet rules must define distinct bounded scooter, car, and bus profiles plus safe EPSG:32649 spawns.",
  );
}

function validateRulesShape(rules) {
  if (
    !exactObject(rules, RULE_KEYS) ||
    rules.schemaVersion !== VEHICLE_FLEET_RULES_SCHEMA_VERSION ||
    !Array.isArray(rules.archetypes) ||
    rules.archetypes.length !== ARCHETYPE_IDS.length ||
    !Array.isArray(rules.spawns) ||
    rules.spawns.length < ARCHETYPE_IDS.length ||
    rules.spawns.length > 64
  ) {
    invalidRules();
  }

  const archetypeIds = new Set();
  for (const archetype of rules.archetypes) {
    if (
      !exactObject(archetype, ARCHETYPE_KEYS) ||
      !ARCHETYPE_IDS.includes(archetype.id) ||
      archetypeIds.has(archetype.id) ||
      !finiteInRange(archetype.bodyWidthM, 0.4, 3) ||
      !finiteInRange(archetype.bodyLengthM, 1, 15) ||
      !finiteInRange(archetype.collisionRadiusM, 0.2, 2) ||
      archetype.collisionRadiusM < archetype.bodyWidthM / 2 ||
      !finiteInRange(archetype.minimumRoadWidthM, 2, 20) ||
      archetype.minimumRoadWidthM < archetype.bodyWidthM + 0.5 ||
      !finiteInRange(archetype.exitClearanceM, 0.5, 4)
    ) {
      invalidRules();
    }
    archetypeIds.add(archetype.id);
  }
  if (!ARCHETYPE_IDS.every((id) => archetypeIds.has(id))) invalidRules();

  const distinctFields = [
    "maxEntryDistanceM",
    "maxForwardSpeedMps",
    "maxReverseSpeedMps",
    "forwardAccelerationMps2",
    "reverseAccelerationMps2",
    "brakeDecelerationMps2",
    "maxSteeringAngleRad",
    "steeringRateRadPerSecond",
  ];
  if (
    distinctFields.some(
      (field) =>
        new Set(rules.archetypes.map((archetype) => archetype[field])).size !==
        ARCHETYPE_IDS.length,
    )
  ) {
    invalidRules();
  }

  const vehicleIds = new Set();
  const spawnIds = new Set();
  const spawnedArchetypes = new Set();
  for (const spawn of rules.spawns) {
    if (
      !exactObject(spawn, SPAWN_KEYS) ||
      !opaqueId(spawn.id) ||
      !Number.isSafeInteger(spawn.version) ||
      spawn.version < 1 ||
      !opaqueId(spawn.vehicleId) ||
      !ARCHETYPE_IDS.includes(spawn.archetypeId) ||
      !positionShape(spawn.position) ||
      vehicleIds.has(spawn.vehicleId) ||
      spawnIds.has(spawn.id)
    ) {
      invalidRules();
    }
    vehicleIds.add(spawn.vehicleId);
    spawnIds.add(spawn.id);
    spawnedArchetypes.add(spawn.archetypeId);
    const archetype = rules.archetypes.find(
      (candidate) => candidate.id === spawn.archetypeId,
    );
    try {
      createScooterRules(scooterRulesInput(rules, archetype, spawn));
    } catch {
      invalidRules();
    }
  }
  if (!ARCHETYPE_IDS.every((id) => spawnedArchetypes.has(id))) invalidRules();
}

/** Creates immutable renderer-independent rules from data-only profiles. */
export function createVehicleFleetRules(input) {
  let rules;
  try {
    rules = cloneJson(input, "vehicle fleet rules");
    validateRulesShape(rules);
  } catch (error) {
    if (error?.code === "invalid_vehicle_fleet_rules") throw error;
    invalidRules();
  }
  rules.archetypes.sort(
    (left, right) =>
      ARCHETYPE_IDS.indexOf(left.id) - ARCHETYPE_IDS.indexOf(right.id),
  );
  rules.spawns.sort((left, right) =>
    left.vehicleId.localeCompare(right.vehicleId),
  );
  return deepFreeze(rules);
}

function archetypeFor(rules, archetypeId) {
  return rules.archetypes.find((archetype) => archetype.id === archetypeId);
}

function spawnFor(rules, vehicleId) {
  return rules.spawns.find((spawn) => spawn.vehicleId === vehicleId);
}

function movementRulesFor(rules, vehicle) {
  return createScooterRules(
    scooterRulesInput(
      rules,
      archetypeFor(rules, vehicle.archetypeId),
      spawnFor(rules, vehicle.vehicleId),
    ),
  );
}

function fromScooterState(scooterState, archetypeId) {
  return {
    vehicleId: scooterState.scooterId,
    archetypeId,
    spawnRef: { ...scooterState.spawnRef },
    position: { ...scooterState.position },
    headingRad: scooterState.headingRad,
    speedMps: scooterState.speedMps,
    steeringAngleRad: scooterState.steeringAngleRad,
    velocityEastMps: scooterState.velocityEastMps,
    velocityNorthMps: scooterState.velocityNorthMps,
    occupancy: { ...scooterState.occupancy },
  };
}

function toScooterState(vehicle) {
  return {
    schemaVersion: 1,
    scooterId: vehicle.vehicleId,
    spawnRef: { ...vehicle.spawnRef },
    position: { ...vehicle.position },
    headingRad: vehicle.headingRad,
    speedMps: vehicle.speedMps,
    steeringAngleRad: vehicle.steeringAngleRad,
    velocityEastMps: vehicle.velocityEastMps,
    velocityNorthMps: vehicle.velocityNorthMps,
    occupancy: { ...vehicle.occupancy },
  };
}

export function createVehicleFleetState(rules, playerId) {
  validateRulesShape(rules);
  if (!opaqueId(playerId)) {
    throw new EngineContractError(
      "invalid_vehicle_fleet_player",
      "Fleet player ID must be a bounded opaque identifier.",
    );
  }
  const vehicles = rules.spawns.map((spawn) => {
    const movementRules = createScooterRules(
      scooterRulesInput(rules, archetypeFor(rules, spawn.archetypeId), spawn),
    );
    return fromScooterState(
      createScooterState(movementRules),
      spawn.archetypeId,
    );
  });
  return deepFreeze({
    schemaVersion: VEHICLE_FLEET_STATE_SCHEMA_VERSION,
    playerId,
    activeVehicleId: null,
    vehicles,
  });
}

export function validateVehicleFleetState(input, rules) {
  try {
    validateRulesShape(rules);
    const state = cloneJson(input, "vehicle fleet state");
    if (
      !exactObject(state, STATE_KEYS) ||
      state.schemaVersion !== VEHICLE_FLEET_STATE_SCHEMA_VERSION ||
      !opaqueId(state.playerId) ||
      (state.activeVehicleId !== null && !opaqueId(state.activeVehicleId)) ||
      !Array.isArray(state.vehicles) ||
      state.vehicles.length !== rules.spawns.length
    ) {
      return false;
    }

    const riders = new Set();
    let playerVehicleId = null;
    for (let index = 0; index < state.vehicles.length; index += 1) {
      const vehicle = state.vehicles[index];
      const spawn = rules.spawns[index];
      if (
        !exactObject(vehicle, VEHICLE_KEYS) ||
        vehicle.vehicleId !== spawn.vehicleId ||
        vehicle.archetypeId !== spawn.archetypeId ||
        !validateScooterState(
          toScooterState(vehicle),
          movementRulesFor(rules, vehicle),
        )
      ) {
        return false;
      }
      const riderId = vehicle.occupancy.riderId;
      if (riderId !== null) {
        if (riders.has(riderId)) return false;
        riders.add(riderId);
        if (riderId === state.playerId) playerVehicleId = vehicle.vehicleId;
      }
    }
    return state.activeVehicleId === playerVehicleId;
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

function vehicleEvent(type, vehicleId, playerId, axes) {
  const output = {
    schemaVersion: VEHICLE_FLEET_EVENT_SCHEMA_VERSION,
    type,
    vehicleId,
    playerId,
  };
  if (axes) Object.assign(output, axes);
  return output;
}

function vehicleResetEvent(playerId) {
  return {
    schemaVersion: VEHICLE_FLEET_EVENT_SCHEMA_VERSION,
    type: "vehicle.reset",
    playerId,
  };
}

function distanceBetween(left, right) {
  return Math.hypot(
    left.eastingM - right.eastingM,
    left.northingM - right.northingM,
    left.elevationM - right.elevationM,
  );
}

function activeVehicle(state) {
  return state.vehicles.find(
    (vehicle) => vehicle.vehicleId === state.activeVehicleId,
  );
}

function playerCommandError(state, command, expectedKeys, invalidCode) {
  if (!exactObject(command, expectedKeys) || !opaqueId(command.playerId)) {
    return invalidCode;
  }
  if (command.playerId !== state.playerId) return "vehicle_player_mismatch";
  return null;
}

function scooterFailureCode(code) {
  const mapped = {
    scooter_not_occupied: "player_not_in_vehicle",
    scooter_rider_mismatch: "vehicle_player_mismatch",
    scooter_must_stop_before_accelerating:
      "vehicle_must_stop_before_accelerating",
    scooter_must_stop_before_reversing: "vehicle_must_stop_before_reversing",
    scooter_must_stop_before_exit: "vehicle_must_stop_before_exit",
    outside_safe_scooter_bounds: "outside_safe_vehicle_bounds",
    invalid_scooter_drive_input: "invalid_vehicle_drive_input",
  };
  return mapped[code] || "invalid_vehicle_command";
}

function enterDecision(state, command, rules, nearest) {
  const expectedKeys = nearest
    ? ["schemaVersion", "type", "playerId", "playerPosition"]
    : ["schemaVersion", "type", "playerId", "playerPosition", "vehicleId"];
  const commandError = playerCommandError(
    state,
    command,
    expectedKeys,
    "invalid_vehicle_entry",
  );
  if (
    commandError ||
    !positionShape(command.playerPosition) ||
    !withinBounds(command.playerPosition, rules.safeBounds) ||
    (!nearest && !opaqueId(command.vehicleId))
  ) {
    return failure(commandError || "invalid_vehicle_entry");
  }
  if (state.activeVehicleId !== null) {
    return failure("player_already_in_vehicle");
  }

  if (!nearest) {
    const vehicle = state.vehicles.find(
      (candidate) => candidate.vehicleId === command.vehicleId,
    );
    if (!vehicle) return failure("vehicle_not_found");
    if (vehicle.occupancy.mode !== "parked") {
      return failure("vehicle_already_occupied");
    }
    if (
      distanceBetween(command.playerPosition, vehicle.position) >
      archetypeFor(rules, vehicle.archetypeId).maxEntryDistanceM
    ) {
      return failure("vehicle_too_far_to_enter");
    }
    return success([
      vehicleEvent("vehicle.entered", vehicle.vehicleId, command.playerId),
    ]);
  }

  const candidates = state.vehicles
    .filter((vehicle) => vehicle.occupancy.mode === "parked")
    .map((vehicle) => ({
      vehicle,
      distanceM: distanceBetween(command.playerPosition, vehicle.position),
    }))
    .filter(
      ({ vehicle, distanceM }) =>
        distanceM <= archetypeFor(rules, vehicle.archetypeId).maxEntryDistanceM,
    )
    .sort(
      (left, right) =>
        left.distanceM - right.distanceM ||
        left.vehicle.vehicleId.localeCompare(right.vehicle.vehicleId),
    );
  if (candidates.length === 0) return failure("no_vehicle_in_range");
  return success([
    vehicleEvent(
      "vehicle.entered",
      candidates[0].vehicle.vehicleId,
      command.playerId,
    ),
  ]);
}

/** Decides one fixed fleet command without accepting client timing or position. */
export function decideVehicleFleet(state, inputCommand, rules) {
  if (!validateVehicleFleetState(state, rules)) {
    return failure("invalid_vehicle_fleet_state");
  }
  let command;
  try {
    command = cloneJson(inputCommand, "vehicle fleet command");
  } catch {
    return failure("invalid_vehicle_command");
  }
  if (
    command?.schemaVersion !== VEHICLE_FLEET_COMMAND_SCHEMA_VERSION ||
    typeof command.type !== "string"
  ) {
    return failure("invalid_vehicle_command");
  }

  if (command.type === "vehicle.enter") {
    return enterDecision(state, command, rules, false);
  }
  if (command.type === "vehicle.enter-nearest") {
    return enterDecision(state, command, rules, true);
  }
  if (command.type === "vehicle.reset") {
    const commandError = playerCommandError(
      state,
      command,
      ["schemaVersion", "type", "playerId"],
      "invalid_vehicle_reset",
    );
    if (commandError) return failure(commandError);
    const spawnState = createVehicleFleetState(rules, state.playerId);
    return JSON.stringify(state) === JSON.stringify(spawnState)
      ? success([])
      : success([vehicleResetEvent(command.playerId)]);
  }
  if (command.type === "vehicle.drive") {
    const commandError = playerCommandError(
      state,
      command,
      [
        "schemaVersion",
        "type",
        "playerId",
        "throttleAxis",
        "brakeAxis",
        "steeringAxis",
      ],
      "invalid_vehicle_drive_input",
    );
    if (
      commandError ||
      !finiteInRange(command.throttleAxis, -1, 1) ||
      !finiteInRange(command.brakeAxis, 0, 1) ||
      !finiteInRange(command.steeringAxis, -1, 1)
    ) {
      return failure(commandError || "invalid_vehicle_drive_input");
    }
    const vehicle = activeVehicle(state);
    if (!vehicle) return failure("player_not_in_vehicle");
    const decision = decideScooterMovement(
      toScooterState(vehicle),
      {
        schemaVersion: 1,
        type: "scooter.drive",
        riderId: command.playerId,
        throttleAxis: command.throttleAxis,
        brakeAxis: command.brakeAxis,
        steeringAxis: command.steeringAxis,
      },
      movementRulesFor(rules, vehicle),
    );
    if (!decision.ok) return failure(scooterFailureCode(decision.error.code));
    return success([
      vehicleEvent("vehicle.driven", vehicle.vehicleId, command.playerId, {
        throttleAxis: command.throttleAxis,
        brakeAxis: command.brakeAxis,
        steeringAxis: command.steeringAxis,
      }),
    ]);
  }

  if (command.type === "vehicle.stop" || command.type === "vehicle.exit") {
    const invalidCode =
      command.type === "vehicle.stop"
        ? "invalid_vehicle_stop"
        : "invalid_vehicle_exit";
    const commandError = playerCommandError(
      state,
      command,
      ["schemaVersion", "type", "playerId"],
      invalidCode,
    );
    if (commandError) return failure(commandError);
    const vehicle = activeVehicle(state);
    if (!vehicle) return failure("player_not_in_vehicle");
    if (command.type === "vehicle.exit" && vehicle.speedMps !== 0) {
      return failure("vehicle_must_stop_before_exit");
    }
    return success([
      vehicleEvent(
        command.type === "vehicle.stop" ? "vehicle.stopped" : "vehicle.exited",
        vehicle.vehicleId,
        command.playerId,
      ),
    ]);
  }
  return failure("unknown_vehicle_command");
}

const EVENT_DEFINITIONS = Object.freeze({
  "vehicle.entered": "basic",
  "vehicle.exited": "basic",
  "vehicle.stopped": "basic",
  "vehicle.driven": "drive",
  "vehicle.reset": "reset",
});

function assertFleetEvent(domainEvent) {
  const definition = Object.hasOwn(EVENT_DEFINITIONS, domainEvent?.type)
    ? EVENT_DEFINITIONS[domainEvent.type]
    : null;
  const expectedKeys =
    definition === "reset"
      ? ["schemaVersion", "type", "playerId"]
      : ["schemaVersion", "type", "vehicleId", "playerId"];
  if (definition === "drive") {
    expectedKeys.push("throttleAxis", "brakeAxis", "steeringAxis");
  }
  if (
    !definition ||
    domainEvent.schemaVersion !== VEHICLE_FLEET_EVENT_SCHEMA_VERSION ||
    !exactObject(domainEvent, expectedKeys) ||
    (definition !== "reset" && !opaqueId(domainEvent.vehicleId)) ||
    !opaqueId(domainEvent.playerId) ||
    (definition === "drive" &&
      (!finiteInRange(domainEvent.throttleAxis, -1, 1) ||
        !finiteInRange(domainEvent.brakeAxis, 0, 1) ||
        !finiteInRange(domainEvent.steeringAxis, -1, 1)))
  ) {
    throw new EngineContractError(
      "invalid_vehicle_event",
      "Vehicle fleet event is invalid.",
    );
  }
}

function scooterEventFrom(domainEvent) {
  if (domainEvent.type === "vehicle.driven") {
    return {
      schemaVersion: 1,
      type: "scooter.driven",
      riderId: domainEvent.playerId,
      throttleAxis: domainEvent.throttleAxis,
      brakeAxis: domainEvent.brakeAxis,
      steeringAxis: domainEvent.steeringAxis,
    };
  }
  return {
    schemaVersion: 1,
    type: {
      "vehicle.entered": "scooter.entered",
      "vehicle.exited": "scooter.exited",
      "vehicle.stopped": "scooter.stopped",
    }[domainEvent.type],
    riderId: domainEvent.playerId,
  };
}

export function evolveVehicleFleet(state, inputEvent, rules) {
  if (!validateVehicleFleetState(state, rules)) {
    throw new EngineContractError(
      "invalid_vehicle_fleet_state",
      "Cannot evolve an invalid vehicle fleet state.",
    );
  }
  let domainEvent;
  try {
    domainEvent = cloneJson(inputEvent, "vehicle fleet event");
  } catch {
    throw new EngineContractError(
      "invalid_vehicle_event",
      "Vehicle fleet event must contain finite JSON values.",
    );
  }
  assertFleetEvent(domainEvent);
  if (domainEvent.type === "vehicle.reset") {
    if (domainEvent.playerId !== state.playerId) {
      throw new EngineContractError(
        "invalid_vehicle_event",
        "Vehicle reset player does not match the fleet player.",
      );
    }
    return createVehicleFleetState(rules, state.playerId);
  }
  const vehicleIndex = state.vehicles.findIndex(
    (vehicle) => vehicle.vehicleId === domainEvent.vehicleId,
  );
  if (vehicleIndex < 0) {
    throw new EngineContractError(
      "invalid_vehicle_event",
      "Vehicle fleet event references an unknown vehicle.",
    );
  }
  const vehicle = state.vehicles[vehicleIndex];
  let evolved;
  try {
    evolved = evolveScooterMovement(
      toScooterState(vehicle),
      scooterEventFrom(domainEvent),
      movementRulesFor(rules, vehicle),
    );
  } catch {
    throw new EngineContractError(
      "invalid_vehicle_event",
      "Vehicle fleet event violates current movement or occupancy rules.",
    );
  }
  const vehicles = state.vehicles.map((entry, index) =>
    index === vehicleIndex
      ? fromScooterState(evolved, vehicle.archetypeId)
      : cloneJson(entry, "fleet vehicle"),
  );
  let activeVehicleId = state.activeVehicleId;
  if (domainEvent.playerId === state.playerId) {
    if (domainEvent.type === "vehicle.entered") {
      activeVehicleId = domainEvent.vehicleId;
    } else if (domainEvent.type === "vehicle.exited") {
      activeVehicleId = null;
    }
  }
  const nextState = {
    schemaVersion: VEHICLE_FLEET_STATE_SCHEMA_VERSION,
    playerId: state.playerId,
    activeVehicleId,
    vehicles,
  };
  if (!validateVehicleFleetState(nextState, rules)) {
    throw new EngineContractError(
      "invalid_vehicle_event",
      "Vehicle fleet event would violate single-vehicle occupancy.",
    );
  }
  return deepFreeze(nextState);
}

export function reduceVehicleFleet(state, command, rules) {
  const decision = decideVehicleFleet(state, command, rules);
  const unchangedState = deepFreeze(cloneJson(state, "vehicle fleet state"));
  if (!decision.ok) return deepFreeze({ ...decision, state: unchangedState });
  const nextState = decision.events.reduce(
    (current, domainEvent) => evolveVehicleFleet(current, domainEvent, rules),
    unchangedState,
  );
  return deepFreeze({ ...decision, state: nextState });
}

/**
 * Restores an untrusted serialized fleet when valid, otherwise returns the
 * deterministic all-parked spawn state and an explicit recovery signal.
 */
export function restoreVehicleFleetState(input, rules, playerId) {
  if (!opaqueId(playerId)) {
    throw new EngineContractError(
      "invalid_vehicle_fleet_player",
      "Fleet player ID must be a bounded opaque identifier.",
    );
  }
  if (validateVehicleFleetState(input, rules) && input.playerId === playerId) {
    return deepFreeze({
      state: cloneJson(input, "vehicle fleet state"),
      recovered: false,
      issue: null,
    });
  }
  return deepFreeze({
    state: createVehicleFleetState(rules, playerId),
    recovered: true,
    issue: { code: "invalid_vehicle_fleet_state" },
  });
}
