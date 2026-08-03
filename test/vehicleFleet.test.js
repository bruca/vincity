const test = require("node:test");
const assert = require("node:assert/strict");

const PLAYER_ID = "01JPLAYER";
const OTHER_PLAYER_ID = "01JOTHER";
const BASE_POSITION = Object.freeze({
  crs: "EPSG:32649",
  eastingM: 303_900,
  northingM: 1_353_830,
  elevationM: 3,
});

function safeBounds(overrides = {}) {
  return {
    crs: "EPSG:32649",
    minEastingM: 303_000,
    maxEastingM: 305_000,
    minNorthingM: 1_353_000,
    maxNorthingM: 1_355_000,
    minElevationM: 0,
    maxElevationM: 20,
    ...overrides,
  };
}

function spawns(overrides = {}) {
  const positions = {
    scooter: { ...BASE_POSITION },
    car: { ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 4 },
    bus: { ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 8 },
    ...overrides,
  };
  return [
    {
      id: "spawn-scooter-01",
      version: 1,
      vehicleId: "scooter-01",
      archetypeId: "scooter",
      position: positions.scooter,
      headingRad: 0,
    },
    {
      id: "spawn-car-01",
      version: 1,
      vehicleId: "car-01",
      archetypeId: "car",
      position: positions.car,
      headingRad: 0,
    },
    {
      id: "spawn-bus-01",
      version: 1,
      vehicleId: "bus-01",
      archetypeId: "bus",
      position: positions.bus,
      headingRad: 0,
    },
  ];
}

function rulesInput(archetypes, overrides = {}) {
  return {
    schemaVersion: 1,
    fixedStepSeconds: 0.1,
    safeBounds: safeBounds(),
    archetypes: structuredClone(archetypes),
    spawns: spawns(),
    ...overrides,
  };
}

function enter(vehicleId, playerPosition, playerId = PLAYER_ID) {
  return {
    schemaVersion: 1,
    type: "vehicle.enter",
    playerId,
    playerPosition: { ...playerPosition },
    vehicleId,
  };
}

function enterNearest(playerPosition, playerId = PLAYER_ID) {
  return {
    schemaVersion: 1,
    type: "vehicle.enter-nearest",
    playerId,
    playerPosition: { ...playerPosition },
  };
}

function drive(overrides = {}) {
  return {
    schemaVersion: 1,
    type: "vehicle.drive",
    playerId: PLAYER_ID,
    throttleAxis: 0,
    brakeAxis: 0,
    steeringAxis: 0,
    ...overrides,
  };
}

function simpleCommand(type, playerId = PLAYER_ID) {
  return { schemaVersion: 1, type, playerId };
}

function fleetEvent(type, vehicleId, playerId = PLAYER_ID, extra = {}) {
  return {
    schemaVersion: 1,
    type,
    vehicleId,
    playerId,
    ...extra,
  };
}

function vehicle(state, vehicleId) {
  return state.vehicles.find((candidate) => candidate.vehicleId === vehicleId);
}

async function setup(overrides = {}) {
  const module = await import("../src/game/vehicleFleet.mjs");
  const input = rulesInput(module.DEFAULT_VEHICLE_ARCHETYPES, overrides);
  const rules = module.createVehicleFleetRules(input);
  const state = module.createVehicleFleetState(rules, PLAYER_ID);
  return { module, input, rules, state };
}

test("data-driven scooter, car, and bus rules are distinct, bounded, and immutable", async () => {
  const { module, input, rules, state } = await setup();
  const profiles = Object.fromEntries(
    rules.archetypes.map((profile) => [profile.id, profile]),
  );
  assert.deepEqual(
    rules.archetypes.map((profile) => profile.id),
    ["scooter", "car", "bus"],
  );
  assert.deepEqual(
    rules.spawns.map((spawn) => spawn.vehicleId),
    ["bus-01", "car-01", "scooter-01"],
  );
  assert.ok(
    profiles.car.maxForwardSpeedMps > profiles.bus.maxForwardSpeedMps &&
      profiles.bus.maxForwardSpeedMps > profiles.scooter.maxForwardSpeedMps,
  );
  assert.ok(
    profiles.bus.bodyLengthM > profiles.car.bodyLengthM &&
      profiles.car.bodyLengthM > profiles.scooter.bodyLengthM,
  );
  assert.ok(
    profiles.bus.minimumRoadWidthM > profiles.car.minimumRoadWidthM &&
      profiles.car.minimumRoadWidthM > profiles.scooter.minimumRoadWidthM,
  );
  for (const field of [
    "maxEntryDistanceM",
    "maxForwardSpeedMps",
    "maxReverseSpeedMps",
    "forwardAccelerationMps2",
    "reverseAccelerationMps2",
    "brakeDecelerationMps2",
    "maxSteeringAngleRad",
    "steeringRateRadPerSecond",
  ]) {
    assert.equal(
      new Set(rules.archetypes.map((profile) => profile[field])).size,
      3,
      field,
    );
  }
  input.archetypes[0].maxForwardSpeedMps = 1;
  input.spawns[0].position.eastingM = 1;
  assert.equal(profiles.scooter.maxForwardSpeedMps, 12);
  assert.equal(vehicle(state, "scooter-01").position.eastingM, 303_900);
  assert.equal(Object.isFrozen(rules.archetypes[0]), true);
  assert.equal(Object.isFrozen(state.vehicles[0].occupancy), true);
  assert.equal(module.validateVehicleFleetState(state, rules), true);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  assert.deepEqual(state, {
    schemaVersion: 1,
    playerId: PLAYER_ID,
    activeVehicleId: null,
    vehicles: state.vehicles,
  });
});

test("fleet rules reject malformed, duplicate, indistinct, and unsafe data", async () => {
  const module = await import("../src/game/vehicleFleet.mjs");
  const base = rulesInput(module.DEFAULT_VEHICLE_ARCHETYPES);
  const indistinct = structuredClone(base.archetypes);
  indistinct[1].maxForwardSpeedMps = indistinct[0].maxForwardSpeedMps;
  const missingArchetype = structuredClone(base.archetypes).slice(0, 2);
  const duplicateArchetype = structuredClone(base.archetypes);
  duplicateArchetype[2].id = "car";
  const duplicateVehicles = spawns();
  duplicateVehicles[1].vehicleId = duplicateVehicles[0].vehicleId;
  const duplicateSpawnIds = spawns();
  duplicateSpawnIds[1].id = duplicateSpawnIds[0].id;
  const invalid = [
    null,
    { ...base, schemaVersion: 2 },
    { ...base, extra: true },
    { ...base, archetypes: missingArchetype },
    { ...base, archetypes: duplicateArchetype },
    { ...base, archetypes: indistinct },
    {
      ...base,
      archetypes: [
        { ...base.archetypes[0], extra: true },
        ...base.archetypes.slice(1),
      ],
    },
    {
      ...base,
      archetypes: [
        { ...base.archetypes[0], bodyWidthM: 4 },
        ...base.archetypes.slice(1),
      ],
    },
    {
      ...base,
      archetypes: [
        { ...base.archetypes[0], collisionRadiusM: 0.2 },
        ...base.archetypes.slice(1),
      ],
    },
    {
      ...base,
      archetypes: [
        { ...base.archetypes[0], minimumRoadWidthM: 1.5 },
        ...base.archetypes.slice(1),
      ],
    },
    {
      ...base,
      archetypes: [
        { ...base.archetypes[0], exitClearanceM: 5 },
        ...base.archetypes.slice(1),
      ],
    },
    { ...base, spawns: base.spawns.slice(0, 2) },
    { ...base, spawns: duplicateVehicles },
    { ...base, spawns: duplicateSpawnIds },
    {
      ...base,
      spawns: spawns({
        scooter: { ...BASE_POSITION, crs: "EPSG:4326" },
      }),
    },
    {
      ...base,
      spawns: spawns().map((spawn) => ({
        ...spawn,
        archetypeId: spawn.vehicleId === "bus-01" ? "car" : spawn.archetypeId,
      })),
    },
    {
      ...base,
      safeBounds: safeBounds({ maxNorthingM: BASE_POSITION.northingM - 1 }),
    },
    { ...base, fixedStepSeconds: 1 },
    {
      ...base,
      spawns: Array.from({ length: 65 }, (_, index) => ({
        ...spawns()[0],
        id: `spawn-${index}`,
        vehicleId: `vehicle-${index}`,
      })),
    },
  ];
  const cyclic = structuredClone(base);
  cyclic.self = cyclic;
  invalid.push(cyclic);
  for (const value of invalid) {
    assert.throws(
      () => module.createVehicleFleetRules(value),
      (error) => error?.code === "invalid_vehicle_fleet_rules",
    );
  }
  const rules = module.createVehicleFleetRules(base);
  assert.throws(
    () => module.createVehicleFleetState(rules, " "),
    (error) => error?.code === "invalid_vehicle_fleet_player",
  );
});

test("target and nearest entry choose one parked vehicle deterministically", async () => {
  const { module, rules, state } = await setup();
  const targetInput = enter("car-01", {
    ...BASE_POSITION,
    eastingM: BASE_POSITION.eastingM + 3,
  });
  const before = structuredClone(targetInput);
  const entered = module.reduceVehicleFleet(state, targetInput, rules);
  assert.deepEqual(targetInput, before);
  assert.equal(entered.ok, true);
  assert.deepEqual(entered.events, [fleetEvent("vehicle.entered", "car-01")]);
  assert.equal(entered.state.activeVehicleId, "car-01");
  assert.deepEqual(vehicle(entered.state, "car-01").occupancy, {
    mode: "ridden",
    riderId: PLAYER_ID,
  });
  assert.equal(
    entered.state.vehicles.filter(
      (entry) => entry.occupancy.riderId === PLAYER_ID,
    ).length,
    1,
  );
  assert.equal(
    module.decideVehicleFleet(
      entered.state,
      enter("scooter-01", BASE_POSITION),
      rules,
    ).error.code,
    "player_already_in_vehicle",
  );

  const nearest = module.reduceVehicleFleet(
    state,
    enterNearest({ ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 2 }),
    rules,
  );
  assert.equal(nearest.events[0].vehicleId, "car-01");
  assert.equal(nearest.state.activeVehicleId, "car-01");
});

test("nearest entry ignores vehicles occupied by another player", async () => {
  const { module, rules, state } = await setup();
  const otherEntered = module.evolveVehicleFleet(
    state,
    fleetEvent("vehicle.entered", "car-01", OTHER_PLAYER_ID),
    rules,
  );
  assert.equal(otherEntered.activeVehicleId, null);
  assert.equal(
    vehicle(otherEntered, "car-01").occupancy.riderId,
    OTHER_PLAYER_ID,
  );
  const chosen = module.reduceVehicleFleet(
    otherEntered,
    enterNearest(BASE_POSITION),
    rules,
  );
  assert.equal(chosen.events[0].vehicleId, "scooter-01");
  assert.equal(
    module.decideVehicleFleet(
      otherEntered,
      enter("car-01", {
        ...BASE_POSITION,
        eastingM: BASE_POSITION.eastingM + 4,
      }),
      rules,
    ).error.code,
    "vehicle_already_occupied",
  );
});

async function drivenArchetype(archetypeId, ticks = 1, steeringAxis = 1) {
  const { module, rules, state } = await setup();
  const spawn = rules.spawns.find((entry) => entry.archetypeId === archetypeId);
  let current = module.reduceVehicleFleet(
    state,
    enter(spawn.vehicleId, spawn.position),
    rules,
  ).state;
  for (let index = 0; index < ticks; index += 1) {
    current = module.reduceVehicleFleet(
      current,
      drive({ throttleAxis: 1, steeringAxis }),
      rules,
    ).state;
  }
  return {
    module,
    rules,
    state: current,
    active: vehicle(current, spawn.vehicleId),
  };
}

test("current vehicle drive uses distinct acceleration, steering, and speed caps", async () => {
  const oneTick = {};
  for (const archetypeId of ["scooter", "car", "bus"]) {
    oneTick[archetypeId] = await drivenArchetype(archetypeId);
  }
  assert.ok(oneTick.car.active.speedMps > oneTick.scooter.active.speedMps);
  assert.ok(oneTick.scooter.active.speedMps > oneTick.bus.active.speedMps);
  assert.ok(
    oneTick.scooter.active.steeringAngleRad >
      oneTick.car.active.steeringAngleRad,
  );
  assert.ok(
    oneTick.car.active.steeringAngleRad > oneTick.bus.active.steeringAngleRad,
  );

  const capped = {};
  for (const archetypeId of ["scooter", "car", "bus"]) {
    capped[archetypeId] = await drivenArchetype(archetypeId, 140, 0);
    const profile = capped[archetypeId].rules.archetypes.find(
      (entry) => entry.id === archetypeId,
    );
    assert.equal(
      capped[archetypeId].active.speedMps,
      profile.maxForwardSpeedMps,
    );
  }
  assert.ok(capped.car.active.speedMps > capped.bus.active.speedMps);
  assert.ok(capped.bus.active.speedMps > capped.scooter.active.speedMps);
});

test("driving emits generic replayable events and only moves the active vehicle", async () => {
  const { module, rules, state } = await setup();
  const current = module.reduceVehicleFleet(
    state,
    enter("scooter-01", BASE_POSITION),
    rules,
  ).state;
  const command = drive({ throttleAxis: 1, steeringAxis: 0.5 });
  const beforeCommand = structuredClone(command);
  const beforeState = structuredClone(current);
  const result = module.reduceVehicleFleet(current, command, rules);
  assert.deepEqual(command, beforeCommand);
  assert.deepEqual(current, beforeState);
  assert.deepEqual(result.events, [
    fleetEvent("vehicle.driven", "scooter-01", PLAYER_ID, {
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 0.5,
    }),
  ]);
  assert.equal(Object.isFrozen(result.events[0]), true);
  assert.ok(vehicle(result.state, "scooter-01").speedMps > 0);
  assert.deepEqual(vehicle(result.state, "car-01"), vehicle(state, "car-01"));
  assert.deepEqual(
    module.evolveVehicleFleet(current, result.events[0], rules),
    result.state,
  );
});

test("a vehicle must stop before exit and can then switch vehicles", async () => {
  const { module, rules, state } = await setup();
  let current = module.reduceVehicleFleet(
    state,
    enter("car-01", { ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 4 }),
    rules,
  ).state;
  current = module.reduceVehicleFleet(
    current,
    drive({ throttleAxis: 1, steeringAxis: 1 }),
    rules,
  ).state;
  assert.equal(
    module.decideVehicleFleet(current, simpleCommand("vehicle.exit"), rules)
      .error.code,
    "vehicle_must_stop_before_exit",
  );
  const pose = structuredClone(vehicle(current, "car-01").position);
  current = module.reduceVehicleFleet(
    current,
    simpleCommand("vehicle.stop"),
    rules,
  ).state;
  assert.equal(vehicle(current, "car-01").speedMps, 0);
  assert.equal(vehicle(current, "car-01").steeringAngleRad, 0);
  assert.deepEqual(vehicle(current, "car-01").position, pose);
  const exited = module.reduceVehicleFleet(
    current,
    simpleCommand("vehicle.exit"),
    rules,
  );
  assert.equal(exited.state.activeVehicleId, null);
  assert.deepEqual(vehicle(exited.state, "car-01").occupancy, {
    mode: "parked",
    riderId: null,
  });
  const bus = rules.spawns.find((spawn) => spawn.vehicleId === "bus-01");
  const switched = module.reduceVehicleFleet(
    exited.state,
    enter(bus.vehicleId, bus.position),
    rules,
  );
  assert.equal(switched.state.activeVehicleId, "bus-01");
});

test("vehicle reset restores every spawn and clears all occupancy", async () => {
  const { module, rules, state } = await setup();
  let current = module.evolveVehicleFleet(
    state,
    fleetEvent("vehicle.entered", "bus-01", OTHER_PLAYER_ID),
    rules,
  );
  current = module.reduceVehicleFleet(
    current,
    enter("car-01", {
      ...BASE_POSITION,
      eastingM: BASE_POSITION.eastingM + 4,
    }),
    rules,
  ).state;
  current = module.reduceVehicleFleet(
    current,
    drive({ throttleAxis: 1, steeringAxis: 1 }),
    rules,
  ).state;
  const resetCommand = simpleCommand("vehicle.reset");
  const commandBefore = structuredClone(resetCommand);
  const reset = module.reduceVehicleFleet(current, resetCommand, rules);
  assert.deepEqual(resetCommand, commandBefore);
  assert.deepEqual(reset.events, [
    {
      schemaVersion: 1,
      type: "vehicle.reset",
      playerId: PLAYER_ID,
    },
  ]);
  assert.deepEqual(
    reset.state,
    module.createVehicleFleetState(rules, PLAYER_ID),
  );
  assert.equal(reset.state.activeVehicleId, null);
  assert.equal(
    reset.state.vehicles.every(
      (entry) =>
        entry.occupancy.mode === "parked" &&
        entry.occupancy.riderId === null &&
        entry.speedMps === 0,
    ),
    true,
  );
  assert.deepEqual(
    module.reduceVehicleFleet(
      reset.state,
      simpleCommand("vehicle.reset"),
      rules,
    ).events,
    [],
  );
  assert.equal(
    module.decideVehicleFleet(
      reset.state,
      { ...simpleCommand("vehicle.reset"), extra: true },
      rules,
    ).error.code,
    "invalid_vehicle_reset",
  );
  assert.equal(
    module.decideVehicleFleet(
      reset.state,
      simpleCommand("vehicle.reset", OTHER_PLAYER_ID),
      rules,
    ).error.code,
    "vehicle_player_mismatch",
  );
  assert.throws(
    () =>
      module.evolveVehicleFleet(
        reset.state,
        {
          schemaVersion: 1,
          type: "vehicle.reset",
          playerId: OTHER_PLAYER_ID,
        },
        rules,
      ),
    (error) => error?.code === "invalid_vehicle_event",
  );
});

test("serialized fleets restore exactly or recover to safe spawns", async () => {
  const { module, rules, state } = await setup();
  const serialized = structuredClone(
    module.reduceVehicleFleet(state, enter("scooter-01", BASE_POSITION), rules)
      .state,
  );
  const restored = module.restoreVehicleFleetState(
    serialized,
    rules,
    PLAYER_ID,
  );
  assert.equal(restored.recovered, false);
  assert.equal(restored.issue, null);
  assert.deepEqual(restored.state, serialized);
  assert.notEqual(restored.state, serialized);
  assert.equal(Object.isFrozen(restored.state), true);
  serialized.activeVehicleId = null;
  assert.equal(restored.state.activeVehicleId, "scooter-01");

  for (const invalid of [
    serialized,
    { ...structuredClone(state), schemaVersion: 2 },
    { ...structuredClone(state), playerId: OTHER_PLAYER_ID },
    null,
  ]) {
    const recovered = module.restoreVehicleFleetState(
      invalid,
      rules,
      PLAYER_ID,
    );
    assert.equal(recovered.recovered, true);
    assert.deepEqual(recovered.issue, { code: "invalid_vehicle_fleet_state" });
    assert.deepEqual(
      recovered.state,
      module.createVehicleFleetState(rules, PLAYER_ID),
    );
  }
  assert.throws(
    () => module.restoreVehicleFleetState(state, rules, ""),
    (error) => error?.code === "invalid_vehicle_fleet_player",
  );
});

test("fleet commands return explicit failures for all entry and driving preconditions", async () => {
  const { module, rules, state } = await setup();
  const invalidState = { ...structuredClone(state), activeVehicleId: "car-01" };
  assert.equal(
    module.decideVehicleFleet(invalidState, enterNearest(BASE_POSITION), rules)
      .error.code,
    "invalid_vehicle_fleet_state",
  );
  const cases = [
    [{}, "invalid_vehicle_command"],
    [
      { schemaVersion: 2, type: "vehicle.stop", playerId: PLAYER_ID },
      "invalid_vehicle_command",
    ],
    [
      { schemaVersion: 1, type: "vehicle.fly", playerId: PLAYER_ID },
      "unknown_vehicle_command",
    ],
    [enter("missing", BASE_POSITION), "vehicle_not_found"],
    [enter("bus-01", BASE_POSITION), "vehicle_too_far_to_enter"],
    [
      enterNearest({ ...BASE_POSITION, eastingM: 304_500 }),
      "no_vehicle_in_range",
    ],
    [
      enterNearest({ ...BASE_POSITION, crs: "EPSG:4326" }),
      "invalid_vehicle_entry",
    ],
    [enterNearest(BASE_POSITION, OTHER_PLAYER_ID), "vehicle_player_mismatch"],
    [drive({ throttleAxis: 1 }), "player_not_in_vehicle"],
    [simpleCommand("vehicle.stop"), "player_not_in_vehicle"],
    [simpleCommand("vehicle.exit"), "player_not_in_vehicle"],
    [{ ...enterNearest(BASE_POSITION), extra: true }, "invalid_vehicle_entry"],
  ];
  for (const [command, code] of cases) {
    assert.equal(
      module.decideVehicleFleet(state, command, rules).error.code,
      code,
    );
  }

  let entered = module.reduceVehicleFleet(
    state,
    enter("scooter-01", BASE_POSITION),
    rules,
  ).state;
  const activeCases = [
    [drive({ throttleAxis: 1.1 }), "invalid_vehicle_drive_input"],
    [drive({ brakeAxis: -1 }), "invalid_vehicle_drive_input"],
    [drive({ steeringAxis: Number.NaN }), "invalid_vehicle_command"],
    [{ ...drive(), extra: true }, "invalid_vehicle_drive_input"],
    [drive({ playerId: OTHER_PLAYER_ID }), "vehicle_player_mismatch"],
    [{ ...simpleCommand("vehicle.stop"), extra: true }, "invalid_vehicle_stop"],
    [simpleCommand("vehicle.exit", OTHER_PLAYER_ID), "vehicle_player_mismatch"],
  ];
  for (const [command, code] of activeCases) {
    assert.equal(
      module.decideVehicleFleet(entered, command, rules).error.code,
      code,
    );
  }
  entered = module.reduceVehicleFleet(
    entered,
    drive({ throttleAxis: 1 }),
    rules,
  ).state;
  assert.equal(
    module.decideVehicleFleet(entered, drive({ throttleAxis: -1 }), rules).error
      .code,
    "vehicle_must_stop_before_reversing",
  );
});

test("safe bounds reject a fleet driving tick without clamping", async () => {
  const { module, rules, state } = await setup({
    safeBounds: safeBounds({
      maxNorthingM: BASE_POSITION.northingM + 0.01,
    }),
    spawns: spawns({
      scooter: BASE_POSITION,
      car: { ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 4 },
      bus: { ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 8 },
    }),
  });
  const entered = module.reduceVehicleFleet(
    state,
    enter("scooter-01", BASE_POSITION),
    rules,
  ).state;
  const result = module.reduceVehicleFleet(
    entered,
    drive({ throttleAxis: 1 }),
    rules,
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "outside_safe_vehicle_bounds");
  assert.deepEqual(result.state, entered);
  assert.notEqual(result.state, entered);
});

test("state and event validation reject duplicate riders and forged motion", async () => {
  const { module, rules, state } = await setup();
  const otherEntered = module.evolveVehicleFleet(
    state,
    fleetEvent("vehicle.entered", "bus-01", OTHER_PLAYER_ID),
    rules,
  );
  const duplicateRider = structuredClone(otherEntered);
  vehicle(duplicateRider, "car-01").occupancy = {
    mode: "ridden",
    riderId: OTHER_PLAYER_ID,
  };
  assert.equal(module.validateVehicleFleetState(duplicateRider, rules), false);
  for (const invalidState of [
    null,
    { ...structuredClone(state), extra: true },
    { ...structuredClone(state), playerId: "" },
    { ...structuredClone(state), vehicles: [...state.vehicles].reverse() },
    {
      ...structuredClone(state),
      vehicles: state.vehicles.map((entry) =>
        entry.vehicleId === "car-01"
          ? { ...entry, speedMps: 100 }
          : structuredClone(entry),
      ),
    },
  ]) {
    assert.equal(module.validateVehicleFleetState(invalidState, rules), false);
  }

  const invalidEvents = [
    null,
    {},
    { ...fleetEvent("vehicle.entered", "car-01"), schemaVersion: 2 },
    fleetEvent("vehicle.unknown", "car-01"),
    { ...fleetEvent("vehicle.entered", "car-01"), extra: true },
    fleetEvent("vehicle.entered", "missing"),
    fleetEvent("vehicle.driven", "car-01", PLAYER_ID, {
      throttleAxis: 2,
      brakeAxis: 0,
      steeringAxis: 0,
    }),
    fleetEvent("vehicle.driven", "car-01", PLAYER_ID, {
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 0,
    }),
    fleetEvent("vehicle.exited", "car-01"),
  ];
  for (const domainEvent of invalidEvents) {
    assert.throws(
      () => module.evolveVehicleFleet(state, domainEvent, rules),
      (error) => error?.code === "invalid_vehicle_event",
    );
  }
  assert.throws(
    () =>
      module.evolveVehicleFleet(
        { ...state, activeVehicleId: "car-01" },
        fleetEvent("vehicle.entered", "car-01"),
        rules,
      ),
    (error) => error?.code === "invalid_vehicle_fleet_state",
  );
});

test("fleet evolution preserves mutable caller input", async () => {
  const { module, rules, state } = await setup();
  const mutableState = structuredClone(state);
  const domainEvent = fleetEvent("vehicle.entered", "car-01");
  const stateBefore = structuredClone(mutableState);
  const eventBefore = structuredClone(domainEvent);
  module.evolveVehicleFleet(mutableState, domainEvent, rules);
  module.decideVehicleFleet(
    mutableState,
    enter("car-01", { ...BASE_POSITION, eastingM: BASE_POSITION.eastingM + 4 }),
    rules,
  );
  assert.deepEqual(mutableState, stateBefore);
  assert.deepEqual(domainEvent, eventBefore);
  assert.equal(Object.isFrozen(mutableState), false);
  assert.equal(Object.isFrozen(domainEvent), false);
});

test("accepted fleet events replay to byte-equivalent deterministic state", async () => {
  const { module, rules } = await setup();
  const carPosition = rules.spawns.find(
    (spawn) => spawn.vehicleId === "car-01",
  ).position;
  const busPosition = rules.spawns.find(
    (spawn) => spawn.vehicleId === "bus-01",
  ).position;
  const commands = [
    enter("car-01", carPosition),
    drive({ throttleAxis: 1, steeringAxis: 0.5 }),
    drive({ brakeAxis: 1 }),
    simpleCommand("vehicle.stop"),
    simpleCommand("vehicle.exit"),
    enter("bus-01", busPosition),
    drive({ throttleAxis: 1, steeringAxis: -0.5 }),
    simpleCommand("vehicle.stop"),
    simpleCommand("vehicle.exit"),
  ];

  function run() {
    let current = module.createVehicleFleetState(rules, PLAYER_ID);
    const events = [];
    for (const command of commands) {
      const decision = module.decideVehicleFleet(current, command, rules);
      assert.equal(decision.ok, true, decision.error?.code);
      events.push(...decision.events);
      current = decision.events.reduce(
        (value, domainEvent) =>
          module.evolveVehicleFleet(value, domainEvent, rules),
        current,
      );
    }
    return { state: current, events };
  }
  const first = run();
  const second = run();
  const replay = first.events.reduce(
    (current, domainEvent) =>
      module.evolveVehicleFleet(current, domainEvent, rules),
    module.createVehicleFleetState(rules, PLAYER_ID),
  );
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(JSON.stringify(first.state), JSON.stringify(replay));
  assert.deepEqual(JSON.parse(JSON.stringify(first.events)), first.events);
});
