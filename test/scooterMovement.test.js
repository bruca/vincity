const test = require("node:test");
const assert = require("node:assert/strict");

const POSITION = Object.freeze({
  crs: "EPSG:32649",
  eastingM: 303_900,
  northingM: 1_353_830,
  elevationM: 3,
});
const RIDER_ID = "01JTESTRIDER";

function rulesInput(overrides = {}) {
  return {
    fixedStepSeconds: 0.1,
    maxEntryDistanceM: 2,
    maxForwardSpeedMps: 8,
    maxReverseSpeedMps: 2,
    forwardAccelerationMps2: 2,
    reverseAccelerationMps2: 1,
    brakeDecelerationMps2: 4,
    coastDecelerationMps2: 0.5,
    maxSteeringAngleRad: 0.5,
    steeringRateRadPerSecond: 2,
    steeringReturnRateRadPerSecond: 1,
    wheelbaseM: 1.4,
    safeBounds: {
      crs: "EPSG:32649",
      minEastingM: 303_800,
      maxEastingM: 304_000,
      minNorthingM: 1_353_730,
      maxNorthingM: 1_353_930,
      minElevationM: 0,
      maxElevationM: 10,
    },
    spawn: {
      id: "nha-trang-downtown-scooter-spawn",
      version: 1,
      scooterId: "scooter-preview-01",
      position: { ...POSITION },
      headingRad: 0,
    },
    ...overrides,
  };
}

async function scooterModule() {
  return import("../src/game/scooterMovement.mjs");
}

function enterCommand(position = POSITION, riderId = RIDER_ID) {
  return {
    schemaVersion: 1,
    type: "scooter.enter",
    riderId,
    riderPosition: { ...position },
  };
}

function command(type, extra = {}) {
  return { schemaVersion: 1, type, riderId: RIDER_ID, ...extra };
}

function driveCommand(overrides = {}) {
  return {
    schemaVersion: 1,
    type: "scooter.drive",
    riderId: RIDER_ID,
    throttleAxis: 0,
    brakeAxis: 0,
    steeringAxis: 0,
    ...overrides,
  };
}

function enter(state, rules, reduceScooterMovement) {
  return reduceScooterMovement(state, enterCommand(), rules).state;
}

test("scooter rules create an immutable safe parked spawn", async () => {
  const { createScooterRules, createScooterState, validateScooterState } =
    await scooterModule();
  const input = rulesInput();
  const rules = createScooterRules(input);
  const state = createScooterState(rules);

  input.spawn.position.eastingM = 1;
  assert.equal(rules.spawn.position.eastingM, POSITION.eastingM);
  assert.equal(Object.isFrozen(rules.spawn), true);
  assert.deepEqual(state, {
    schemaVersion: 1,
    scooterId: "scooter-preview-01",
    spawnRef: { id: "nha-trang-downtown-scooter-spawn", version: 1 },
    position: POSITION,
    headingRad: 0,
    speedMps: 0,
    steeringAngleRad: 0,
    velocityEastMps: 0,
    velocityNorthMps: 0,
    occupancy: { mode: "parked", riderId: null },
  });
  assert.equal(validateScooterState(state, rules), true);
  assert.equal(Object.isFrozen(state.occupancy), true);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test("scooter rules reject malformed motion limits and unsafe spawns", async () => {
  const { createScooterRules } = await scooterModule();
  const base = rulesInput();
  const invalid = [
    rulesInput({ fixedStepSeconds: 0 }),
    rulesInput({ fixedStepSeconds: 0.101 }),
    rulesInput({ maxEntryDistanceM: 6 }),
    rulesInput({ maxForwardSpeedMps: Number.NaN }),
    rulesInput({ maxReverseSpeedMps: 6 }),
    rulesInput({ forwardAccelerationMps2: 11 }),
    rulesInput({ reverseAccelerationMps2: 0 }),
    rulesInput({ brakeDecelerationMps2: 21 }),
    rulesInput({ coastDecelerationMps2: 0 }),
    rulesInput({ maxSteeringAngleRad: Math.PI / 2 }),
    rulesInput({ steeringRateRadPerSecond: 0 }),
    rulesInput({ steeringReturnRateRadPerSecond: 5 }),
    rulesInput({ wheelbaseM: 0.4 }),
    rulesInput({ unexpected: true }),
    rulesInput({ safeBounds: { ...base.safeBounds, crs: "EPSG:4326" } }),
    rulesInput({
      safeBounds: {
        ...base.safeBounds,
        minEastingM: base.safeBounds.maxEastingM,
      },
    }),
    rulesInput({
      safeBounds: {
        ...base.safeBounds,
        minNorthingM: base.safeBounds.maxNorthingM,
      },
    }),
    rulesInput({
      safeBounds: { ...base.safeBounds, minElevationM: 11 },
    }),
    rulesInput({ spawn: { ...base.spawn, id: "" } }),
    rulesInput({ spawn: { ...base.spawn, version: 0 } }),
    rulesInput({ spawn: { ...base.spawn, scooterId: " " } }),
    rulesInput({
      spawn: {
        ...base.spawn,
        position: { ...POSITION, eastingM: 304_001 },
      },
    }),
    rulesInput({ spawn: { ...base.spawn, headingRad: Math.PI * 2 } }),
  ];
  for (const input of invalid) {
    assert.throws(
      () => createScooterRules(input),
      (error) => error?.code === "invalid_scooter_rules",
    );
  }
  const cyclic = rulesInput();
  cyclic.self = cyclic;
  assert.throws(
    () => createScooterRules(cyclic),
    (error) => error?.code === "invalid_scooter_rules",
  );
});

test("only a nearby player can enter an unoccupied parked scooter", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const parked = createScooterState(rules);
  const nearby = { ...POSITION, eastingM: POSITION.eastingM + 1.5 };
  const entered = reduceScooterMovement(parked, enterCommand(nearby), rules);

  assert.equal(entered.ok, true);
  assert.deepEqual(entered.events, [
    { schemaVersion: 1, type: "scooter.entered", riderId: RIDER_ID },
  ]);
  assert.equal(Object.isFrozen(entered.events[0]), true);
  assert.deepEqual(JSON.parse(JSON.stringify(entered.events)), entered.events);
  assert.deepEqual(entered.state.occupancy, {
    mode: "ridden",
    riderId: RIDER_ID,
  });
  assert.equal(
    decideScooterMovement(
      entered.state,
      enterCommand(nearby, "another-rider"),
      rules,
    ).error.code,
    "scooter_already_occupied",
  );
  assert.equal(
    decideScooterMovement(
      parked,
      enterCommand({ ...POSITION, eastingM: POSITION.eastingM + 2.01 }),
      rules,
    ).error.code,
    "scooter_too_far_to_enter",
  );
  assert.equal(
    decideScooterMovement(
      parked,
      enterCommand({ ...POSITION, crs: "EPSG:4326" }),
      rules,
    ).error.code,
    "invalid_scooter_entry",
  );
  assert.equal(
    decideScooterMovement(
      parked,
      enterCommand({ ...POSITION, eastingM: 303_799.5 }),
      rules,
    ).error.code,
    "invalid_scooter_entry",
  );
});

test("accelerate advances one fixed tick and clamps forward speed", async () => {
  const { createScooterRules, createScooterState, reduceScooterMovement } =
    await scooterModule();
  const rules = createScooterRules(rulesInput({ maxForwardSpeedMps: 1 }));
  let state = enter(createScooterState(rules), rules, reduceScooterMovement);
  const first = reduceScooterMovement(
    state,
    command("scooter.accelerate", { axis: 0.5 }),
    rules,
  );
  assert.equal(first.state.speedMps, 0.1);
  assert.equal(first.state.position.eastingM, POSITION.eastingM);
  assert.equal(first.state.position.northingM, POSITION.northingM + 0.01);
  assert.equal(first.state.velocityNorthMps, 0.1);
  state = first.state;
  for (let index = 0; index < 20; index += 1) {
    state = reduceScooterMovement(
      state,
      command("scooter.accelerate", { axis: 1 }),
      rules,
    ).state;
  }
  assert.equal(state.speedMps, 1);
});

test("braking reaches zero before reverse or forward direction changes", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  let state = enter(createScooterState(rules), rules, reduceScooterMovement);
  state = reduceScooterMovement(
    state,
    command("scooter.accelerate", { axis: 1 }),
    rules,
  ).state;
  assert.equal(
    decideScooterMovement(state, command("scooter.reverse", { axis: 1 }), rules)
      .error.code,
    "scooter_must_stop_before_reversing",
  );
  state = reduceScooterMovement(
    state,
    command("scooter.brake", { axis: 1 }),
    rules,
  ).state;
  assert.equal(state.speedMps, 0);
  state = reduceScooterMovement(
    state,
    command("scooter.reverse", { axis: 1 }),
    rules,
  ).state;
  assert.equal(state.speedMps, -0.1);
  for (let index = 0; index < 30; index += 1) {
    state = reduceScooterMovement(
      state,
      command("scooter.reverse", { axis: 1 }),
      rules,
    ).state;
  }
  assert.equal(state.speedMps, -rules.maxReverseSpeedMps);
  assert.equal(
    decideScooterMovement(
      state,
      command("scooter.accelerate", { axis: 1 }),
      rules,
    ).error.code,
    "scooter_must_stop_before_accelerating",
  );
  while (state.speedMps < 0) {
    state = reduceScooterMovement(
      state,
      command("scooter.brake", { axis: 1 }),
      rules,
    ).state;
  }
  assert.equal(state.speedMps, 0);
});

test("steering and coasting remain bounded while advancing motion", async () => {
  const { createScooterRules, createScooterState, reduceScooterMovement } =
    await scooterModule();
  const rules = createScooterRules(rulesInput());
  let state = enter(createScooterState(rules), rules, reduceScooterMovement);
  state = reduceScooterMovement(
    state,
    command("scooter.accelerate", { axis: 1 }),
    rules,
  ).state;
  const northingBefore = state.position.northingM;
  state = reduceScooterMovement(
    state,
    command("scooter.steer", { axis: 1 }),
    rules,
  ).state;
  const expectedHeading = (0.2 / 1.4) * Math.tan(0.2) * 0.1;
  assert.ok(Math.abs(state.headingRad - expectedHeading) < 1e-12);
  assert.equal(state.steeringAngleRad, 0.2);
  assert.ok(state.position.eastingM > POSITION.eastingM);
  assert.ok(state.position.northingM > northingBefore);

  for (let index = 0; index < 10; index += 1) {
    state = reduceScooterMovement(
      state,
      command("scooter.steer", { axis: 1 }),
      rules,
    ).state;
  }
  assert.equal(state.steeringAngleRad, rules.maxSteeringAngleRad);
  const speedBeforeCoast = state.speedMps;
  state = reduceScooterMovement(state, command("scooter.coast"), rules).state;
  assert.equal(state.speedMps, speedBeforeCoast - 0.05);
  assert.equal(state.steeringAngleRad, rules.maxSteeringAngleRad - 0.1);
});

test("combined drive integrates simultaneous throttle and steering exactly once", async () => {
  const {
    createScooterRules,
    createScooterState,
    reduceScooterMovement,
    evolveScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const ridden = enter(createScooterState(rules), rules, reduceScooterMovement);
  const input = driveCommand({ throttleAxis: 1, steeringAxis: 1 });
  const before = structuredClone(input);
  const result = reduceScooterMovement(ridden, input, rules);

  assert.deepEqual(input, before);
  assert.deepEqual(result.events, [
    {
      schemaVersion: 1,
      type: "scooter.driven",
      riderId: RIDER_ID,
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 1,
    },
  ]);
  assert.equal(Object.isFrozen(result.events[0]), true);
  assert.equal(result.state.speedMps, 0.2);
  assert.equal(result.state.steeringAngleRad, 0.2);

  const displacementM = Math.hypot(
    result.state.position.eastingM - ridden.position.eastingM,
    result.state.position.northingM - ridden.position.northingM,
  );
  assert.ok(Math.abs(displacementM - 0.02) < 1e-10);
  assert.ok(Math.abs(displacementM - 0.04) > 0.01);
  const expectedHeading = (0.2 / 1.4) * Math.tan(0.2) * 0.1;
  assert.ok(Math.abs(result.state.headingRad - expectedHeading) < 1e-12);
  assert.deepEqual(
    evolveScooterMovement(ridden, result.events[0], rules),
    result.state,
  );
});

test("combined drive brakes with priority and coasts without a second step", async () => {
  const { createScooterRules, createScooterState, reduceScooterMovement } =
    await scooterModule();
  const rules = createScooterRules(rulesInput());
  let state = enter(createScooterState(rules), rules, reduceScooterMovement);
  state = reduceScooterMovement(
    state,
    driveCommand({ throttleAxis: 1, steeringAxis: 1 }),
    rules,
  ).state;
  const braked = reduceScooterMovement(
    state,
    driveCommand({ throttleAxis: 1, brakeAxis: 1, steeringAxis: 0 }),
    rules,
  ).state;
  assert.equal(braked.speedMps, 0);
  assert.equal(braked.steeringAngleRad, 0.1);

  let moving = reduceScooterMovement(
    braked,
    driveCommand({ throttleAxis: 1, steeringAxis: 1 }),
    rules,
  ).state;
  moving = reduceScooterMovement(moving, driveCommand(), rules).state;
  assert.ok(Math.abs(moving.speedMps - 0.15) < 1e-12);
  assert.ok(Math.abs(moving.steeringAngleRad - 0.2) < 1e-12);
});

test("combined drive validates axes, rider, direction changes, and safe bounds", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const parked = createScooterState(rules);
  let ridden = enter(parked, rules, reduceScooterMovement);
  const invalid = [
    [driveCommand({ throttleAxis: 1.1 }), "invalid_scooter_drive_input"],
    [driveCommand({ brakeAxis: -0.1 }), "invalid_scooter_drive_input"],
    [driveCommand({ steeringAxis: -1.1 }), "invalid_scooter_drive_input"],
    [driveCommand({ throttleAxis: Number.NaN }), "invalid_scooter_command"],
    [{ ...driveCommand(), dtSeconds: 1 }, "invalid_scooter_drive_input"],
    [driveCommand({ riderId: "another" }), "scooter_rider_mismatch"],
  ];
  for (const [input, code] of invalid) {
    assert.equal(decideScooterMovement(ridden, input, rules).error.code, code);
  }
  assert.equal(
    decideScooterMovement(parked, driveCommand(), rules).error.code,
    "scooter_not_occupied",
  );

  ridden = reduceScooterMovement(
    ridden,
    driveCommand({ throttleAxis: 1 }),
    rules,
  ).state;
  assert.equal(
    decideScooterMovement(
      ridden,
      driveCommand({ throttleAxis: -1, brakeAxis: 1 }),
      rules,
    ).error.code,
    "scooter_must_stop_before_reversing",
  );

  let reversing = enter(parked, rules, reduceScooterMovement);
  reversing = reduceScooterMovement(
    reversing,
    driveCommand({ throttleAxis: -1 }),
    rules,
  ).state;
  assert.equal(
    decideScooterMovement(
      reversing,
      driveCommand({ throttleAxis: 1, brakeAxis: 1 }),
      rules,
    ).error.code,
    "scooter_must_stop_before_accelerating",
  );

  const narrowRules = createScooterRules(
    rulesInput({
      safeBounds: {
        ...rulesInput().safeBounds,
        maxNorthingM: POSITION.northingM + 0.01,
      },
    }),
  );
  const narrowRidden = enter(
    createScooterState(narrowRules),
    narrowRules,
    reduceScooterMovement,
  );
  assert.equal(
    decideScooterMovement(
      narrowRidden,
      driveCommand({ throttleAxis: 1 }),
      narrowRules,
    ).error.code,
    "outside_safe_scooter_bounds",
  );
});

test("collision stop preserves the current valid pose and rider", async () => {
  const {
    createScooterRules,
    createScooterState,
    reduceScooterMovement,
    evolveScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  let ridden = enter(createScooterState(rules), rules, reduceScooterMovement);
  ridden = reduceScooterMovement(
    ridden,
    driveCommand({ throttleAxis: 1, steeringAxis: 1 }),
    rules,
  ).state;
  const poseBefore = {
    position: structuredClone(ridden.position),
    headingRad: ridden.headingRad,
  };
  const input = command("scooter.stop");
  const inputBefore = structuredClone(input);
  const stopped = reduceScooterMovement(ridden, input, rules);

  assert.deepEqual(input, inputBefore);
  assert.deepEqual(stopped.events, [
    { schemaVersion: 1, type: "scooter.stopped", riderId: RIDER_ID },
  ]);
  assert.equal(Object.isFrozen(stopped.events[0]), true);
  assert.deepEqual(stopped.state.position, poseBefore.position);
  assert.equal(stopped.state.headingRad, poseBefore.headingRad);
  assert.equal(stopped.state.speedMps, 0);
  assert.equal(stopped.state.steeringAngleRad, 0);
  assert.equal(stopped.state.velocityEastMps, 0);
  assert.equal(stopped.state.velocityNorthMps, 0);
  assert.deepEqual(stopped.state.occupancy, {
    mode: "ridden",
    riderId: RIDER_ID,
  });
  assert.deepEqual(
    evolveScooterMovement(ridden, stopped.events[0], rules),
    stopped.state,
  );
});

test("collision stop succeeds when every predicted braking step is rejected", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(
    rulesInput({
      safeBounds: {
        ...rulesInput().safeBounds,
        maxNorthingM: POSITION.northingM + 0.03,
      },
    }),
  );
  let ridden = enter(createScooterState(rules), rules, reduceScooterMovement);
  ridden = reduceScooterMovement(
    ridden,
    driveCommand({ throttleAxis: 1 }),
    rules,
  ).state;
  const validPosition = structuredClone(ridden.position);
  assert.equal(
    decideScooterMovement(ridden, driveCommand({ brakeAxis: 0.1 }), rules).error
      .code,
    "outside_safe_scooter_bounds",
  );

  const stopped = reduceScooterMovement(ridden, command("scooter.stop"), rules);
  assert.equal(stopped.ok, true);
  assert.deepEqual(stopped.state.position, validPosition);
  assert.equal(stopped.state.speedMps, 0);
});

test("collision stop is ridden-only and validates exact rider input", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const parked = createScooterState(rules);
  const ridden = enter(parked, rules, reduceScooterMovement);
  const cases = [
    [parked, command("scooter.stop"), "scooter_not_occupied"],
    [
      ridden,
      command("scooter.stop", { riderId: "another" }),
      "scooter_rider_mismatch",
    ],
    [
      ridden,
      { ...command("scooter.stop"), extra: true },
      "invalid_scooter_stop",
    ],
    [ridden, command("scooter.stop", { riderId: "" }), "invalid_scooter_stop"],
  ];
  for (const [state, input, code] of cases) {
    assert.equal(decideScooterMovement(state, input, rules).error.code, code);
  }
});

test("a rider can exit only at zero speed", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  let state = enter(createScooterState(rules), rules, reduceScooterMovement);
  state = reduceScooterMovement(
    state,
    command("scooter.accelerate", { axis: 1 }),
    rules,
  ).state;
  assert.equal(
    decideScooterMovement(state, command("scooter.exit"), rules).error.code,
    "scooter_must_stop_before_exit",
  );
  state = reduceScooterMovement(
    state,
    command("scooter.brake", { axis: 1 }),
    rules,
  ).state;
  const exited = reduceScooterMovement(state, command("scooter.exit"), rules);
  assert.equal(exited.ok, true);
  assert.equal(exited.events[0].type, "scooter.exited");
  assert.deepEqual(exited.state.occupancy, { mode: "parked", riderId: null });
  assert.equal(
    decideScooterMovement(
      exited.state,
      command("scooter.accelerate", { axis: 1 }),
      rules,
    ).error.code,
    "scooter_not_occupied",
  );
});

test("reset restores the safe versioned spawn and clears occupancy", async () => {
  const { createScooterRules, createScooterState, reduceScooterMovement } =
    await scooterModule();
  const rules = createScooterRules(rulesInput());
  const initial = createScooterState(rules);
  let state = enter(initial, rules, reduceScooterMovement);
  state = reduceScooterMovement(
    state,
    command("scooter.accelerate", { axis: 1 }),
    rules,
  ).state;
  const reset = reduceScooterMovement(
    state,
    { schemaVersion: 1, type: "scooter.reset" },
    rules,
  );
  assert.equal(reset.events[0].type, "scooter.reset");
  assert.deepEqual(reset.state, initial);
  assert.deepEqual(
    reduceScooterMovement(
      initial,
      { schemaVersion: 1, type: "scooter.reset" },
      rules,
    ).events,
    [],
  );
});

test("malformed commands and rider mismatches return explicit failures", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const parked = createScooterState(rules);
  const ridden = enter(parked, rules, reduceScooterMovement);
  const cases = [
    [parked, {}, "invalid_scooter_command"],
    [
      parked,
      { schemaVersion: 2, type: "scooter.reset" },
      "invalid_scooter_command",
    ],
    [
      parked,
      { schemaVersion: 1, type: "scooter.fly" },
      "unknown_scooter_command",
    ],
    [parked, { schemaVersion: 1, type: "toString" }, "unknown_scooter_command"],
    [
      ridden,
      command("scooter.accelerate", { axis: 0 }),
      "invalid_throttle_axis",
    ],
    [
      ridden,
      command("scooter.accelerate", { axis: Number.NaN }),
      "invalid_scooter_command",
    ],
    [
      ridden,
      { ...command("scooter.brake", { axis: 1 }), dtSeconds: 5 },
      "invalid_brake_axis",
    ],
    [ridden, command("scooter.reverse", { axis: 2 }), "invalid_reverse_axis"],
    [ridden, command("scooter.steer", { axis: -2 }), "invalid_steering_axis"],
    [
      ridden,
      command("scooter.coast", { extra: true }),
      "invalid_scooter_command",
    ],
    [
      ridden,
      command("scooter.accelerate", { riderId: "another", axis: 1 }),
      "scooter_rider_mismatch",
    ],
    [parked, command("scooter.exit"), "scooter_not_occupied"],
  ];
  for (const [state, input, code] of cases) {
    const result = decideScooterMovement(state, input, rules);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
  }
});

test("safe bounds reject a driving tick instead of clamping", async () => {
  const { createScooterRules, createScooterState, reduceScooterMovement } =
    await scooterModule();
  const base = rulesInput();
  const rules = createScooterRules(
    rulesInput({
      safeBounds: {
        ...base.safeBounds,
        maxNorthingM: POSITION.northingM + 0.01,
      },
    }),
  );
  const ridden = enter(createScooterState(rules), rules, reduceScooterMovement);
  const result = reduceScooterMovement(
    ridden,
    command("scooter.accelerate", { axis: 1 }),
    rules,
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "outside_safe_scooter_bounds");
  assert.deepEqual(result.state, ridden);
  assert.notEqual(result.state, ridden);
});

test("state and event validation reject forged movement", async () => {
  const {
    createScooterRules,
    createScooterState,
    validateScooterState,
    evolveScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const parked = createScooterState(rules);
  const ridden = enter(parked, rules, reduceScooterMovement);
  const mutable = structuredClone(ridden);
  const invalidStates = [
    { ...mutable, schemaVersion: 2 },
    { ...mutable, extra: true },
    { ...mutable, scooterId: "another" },
    { ...mutable, spawnRef: { ...mutable.spawnRef, version: 2 } },
    { ...mutable, position: { ...mutable.position, crs: "EPSG:4326" } },
    { ...mutable, position: { ...mutable.position, eastingM: 304_001 } },
    { ...mutable, headingRad: Math.PI * 2 },
    { ...mutable, speedMps: 9 },
    { ...mutable, steeringAngleRad: 0.6 },
    { ...mutable, velocityEastMps: 1 },
    { ...mutable, occupancy: { mode: "ridden", riderId: "" } },
    { ...mutable, occupancy: { mode: "parked", riderId: RIDER_ID } },
  ];
  for (const state of invalidStates) {
    assert.equal(validateScooterState(state, rules), false);
  }
  assert.equal(validateScooterState(null, rules), false);

  const invalidEvents = [
    {},
    { schemaVersion: 2, type: "scooter.reset" },
    { schemaVersion: 1, type: "scooter.teleported" },
    {
      schemaVersion: 1,
      type: "scooter.accelerated",
      riderId: RIDER_ID,
      axis: 0,
    },
    {
      schemaVersion: 1,
      type: "scooter.driven",
      riderId: RIDER_ID,
      throttleAxis: 0,
      brakeAxis: 2,
      steeringAxis: 0,
    },
    {
      schemaVersion: 1,
      type: "scooter.driven",
      riderId: RIDER_ID,
      throttleAxis: 0,
      brakeAxis: 0,
      steeringAxis: 0,
      dtSeconds: 1,
    },
    {
      schemaVersion: 1,
      type: "scooter.stopped",
      riderId: RIDER_ID,
      extra: true,
    },
    { schemaVersion: 1, type: "scooter.reset", riderId: RIDER_ID },
  ];
  for (const domainEvent of invalidEvents) {
    assert.throws(
      () => evolveScooterMovement(ridden, domainEvent, rules),
      (error) => error?.code === "invalid_scooter_event",
    );
  }
  assert.throws(
    () =>
      evolveScooterMovement(
        ridden,
        { schemaVersion: 1, type: "scooter.coasted", riderId: "another" },
        rules,
      ),
    (error) => error?.code === "invalid_scooter_event",
  );
});

test("scooter reduction preserves mutable caller input", async () => {
  const {
    createScooterRules,
    createScooterState,
    evolveScooterMovement,
    reduceScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const mutable = structuredClone(createScooterState(rules));
  const before = structuredClone(mutable);
  const domainEvent = {
    schemaVersion: 1,
    type: "scooter.entered",
    riderId: RIDER_ID,
  };
  const eventBefore = structuredClone(domainEvent);
  evolveScooterMovement(mutable, domainEvent, rules);
  reduceScooterMovement(mutable, enterCommand(), rules);

  assert.deepEqual(mutable, before);
  assert.deepEqual(domainEvent, eventBefore);
  assert.equal(Object.isFrozen(mutable), false);
  assert.equal(Object.isFrozen(mutable.position), false);
  assert.equal(Object.isFrozen(domainEvent), false);
});

test("accepted scooter events replay deterministically", async () => {
  const {
    createScooterRules,
    createScooterState,
    decideScooterMovement,
    evolveScooterMovement,
  } = await scooterModule();
  const rules = createScooterRules(rulesInput());
  const commands = [
    enterCommand(),
    command("scooter.accelerate", { axis: 1 }),
    command("scooter.steer", { axis: 0.5 }),
    command("scooter.coast"),
    command("scooter.brake", { axis: 1 }),
    command("scooter.reverse", { axis: 0.5 }),
    command("scooter.brake", { axis: 1 }),
    command("scooter.exit"),
  ];

  function run() {
    let state = createScooterState(rules);
    const events = [];
    for (const input of commands) {
      const decision = decideScooterMovement(state, input, rules);
      assert.equal(decision.ok, true);
      events.push(...decision.events);
      for (const domainEvent of decision.events) {
        state = evolveScooterMovement(state, domainEvent, rules);
      }
    }
    return { state, events };
  }
  const first = run();
  const second = run();
  const replay = first.events.reduce(
    (state, domainEvent) => evolveScooterMovement(state, domainEvent, rules),
    createScooterState(rules),
  );
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(JSON.stringify(first.state), JSON.stringify(replay));
});
