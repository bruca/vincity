const test = require("node:test");
const assert = require("node:assert/strict");

const SPAWN_POSITION = Object.freeze({
  crs: "EPSG:32649",
  eastingM: 303_900,
  northingM: 1_353_830,
  elevationM: 3,
});

function rulesInput(overrides = {}) {
  return {
    fixedStepSeconds: 0.1,
    walkSpeedMps: 1.5,
    sprintSpeedMps: 4.5,
    turnSpeedRadPerSecond: Math.PI,
    safeBounds: {
      crs: "EPSG:32649",
      minEastingM: 303_899,
      maxEastingM: 303_901,
      minNorthingM: 1_353_829,
      maxNorthingM: 1_353_831,
      minElevationM: 0,
      maxElevationM: 10,
    },
    spawn: {
      id: "nha-trang-downtown-walk-spawn",
      version: 1,
      position: { ...SPAWN_POSITION },
      headingRad: 0,
    },
    ...overrides,
  };
}

async function movementModule() {
  return import("../src/game/playerMovement.mjs");
}

test("movement rules preserve a safe versioned EPSG:32649 spawn", async () => {
  const { createPlayerMovementRules, createPlayerMovementState } =
    await movementModule();
  const input = rulesInput();
  const rules = createPlayerMovementRules(input);
  const state = createPlayerMovementState(rules);

  input.spawn.position.eastingM = 1;
  assert.equal(rules.spawn.position.eastingM, SPAWN_POSITION.eastingM);
  assert.equal(rules.sprintSpeedMps, 4.5);
  assert.equal(Object.isFrozen(rules), true);
  assert.equal(Object.isFrozen(rules.spawn.position), true);
  assert.deepEqual(state, {
    schemaVersion: 1,
    spawnRef: { id: "nha-trang-downtown-walk-spawn", version: 1 },
    position: SPAWN_POSITION,
    headingRad: 0,
    movement: {
      mode: "stopped",
      walkAxis: 0,
      velocityEastMps: 0,
      velocityNorthMps: 0,
    },
  });
  assert.equal(Object.isFrozen(state.position), true);
});

test("movement rule validation rejects malformed bounds and unsafe spawns", async () => {
  const { createPlayerMovementRules } = await movementModule();
  const invalidRules = [
    rulesInput({ fixedStepSeconds: 0 }),
    rulesInput({ fixedStepSeconds: 0.101 }),
    rulesInput({ walkSpeedMps: Number.NaN }),
    rulesInput({ walkSpeedMps: 3.1 }),
    rulesInput({ sprintSpeedMps: Number.NaN }),
    rulesInput({ sprintSpeedMps: 1.5 }),
    rulesInput({ sprintSpeedMps: 8.1 }),
    rulesInput({ turnSpeedRadPerSecond: 0 }),
    rulesInput({ unexpected: true }),
    rulesInput({
      safeBounds: { ...rulesInput().safeBounds, crs: "EPSG:4326" },
    }),
    rulesInput({
      safeBounds: {
        ...rulesInput().safeBounds,
        minEastingM: rulesInput().safeBounds.maxEastingM,
      },
    }),
    rulesInput({
      safeBounds: {
        ...rulesInput().safeBounds,
        minNorthingM: rulesInput().safeBounds.maxNorthingM,
      },
    }),
    rulesInput({
      safeBounds: {
        ...rulesInput().safeBounds,
        minElevationM: 11,
      },
    }),
    rulesInput({ spawn: { ...rulesInput().spawn, id: "" } }),
    rulesInput({ spawn: { ...rulesInput().spawn, version: 0 } }),
    rulesInput({
      spawn: {
        ...rulesInput().spawn,
        position: { ...SPAWN_POSITION, crs: "EPSG:4326" },
      },
    }),
    rulesInput({
      spawn: {
        ...rulesInput().spawn,
        position: { ...SPAWN_POSITION, eastingM: 303_902 },
      },
    }),
    rulesInput({ spawn: { ...rulesInput().spawn, headingRad: Math.PI * 2 } }),
  ];

  for (const input of invalidRules) {
    assert.throws(
      () => createPlayerMovementRules(input),
      (error) => error?.code === "invalid_movement_rules",
    );
  }
  const cyclic = rulesInput();
  cyclic.self = cyclic;
  assert.throws(
    () => createPlayerMovementRules(cyclic),
    (error) => error?.code === "invalid_movement_rules",
  );
});

test("walk advances one fixed meter step without mutating state or command", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    decidePlayerMovement,
    evolvePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const initial = createPlayerMovementState(rules);
  const command = { schemaVersion: 1, type: "player.walk", axis: 0.5 };
  const commandBefore = structuredClone(command);
  const decision = decidePlayerMovement(initial, command, rules);
  const next = evolvePlayerMovement(initial, decision.events[0], rules);

  assert.deepEqual(command, commandBefore);
  assert.equal(decision.ok, true);
  assert.deepEqual(decision.events, [
    { schemaVersion: 1, type: "player.walked", axis: 0.5 },
  ]);
  assert.equal(initial.position.northingM, SPAWN_POSITION.northingM);
  assert.equal(next.position.eastingM, SPAWN_POSITION.eastingM);
  assert.equal(next.position.northingM, SPAWN_POSITION.northingM + 0.075);
  assert.deepEqual(next.movement, {
    mode: "walking",
    walkAxis: 0.5,
    velocityEastMps: 0,
    velocityNorthMps: 0.75,
  });
});

test("sprint advances one faster fixed step and replays exact velocity", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    decidePlayerMovement,
    evolvePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const initial = createPlayerMovementState(rules);
  const command = { schemaVersion: 1, type: "player.sprint", axis: 1 };
  const commandBefore = structuredClone(command);
  const decision = decidePlayerMovement(initial, command, rules);
  const next = evolvePlayerMovement(initial, decision.events[0], rules);

  assert.deepEqual(command, commandBefore);
  assert.equal(decision.ok, true);
  assert.deepEqual(decision.events, [
    { schemaVersion: 1, type: "player.sprinted", axis: 1 },
  ]);
  assert.equal(next.position.northingM, SPAWN_POSITION.northingM + 0.45);
  assert.deepEqual(next.movement, {
    mode: "sprinting",
    walkAxis: 1,
    velocityEastMps: 0,
    velocityNorthMps: 4.5,
  });
  assert.deepEqual(
    evolvePlayerMovement(initial, decision.events[0], rules),
    next,
  );
});

test("turn wraps heading and stop is explicit and idempotent", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    reducePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(
    rulesInput({
      spawn: {
        ...rulesInput().spawn,
        headingRad: Math.PI * 2 - Math.PI / 20,
      },
    }),
  );
  const initial = createPlayerMovementState(rules);
  const turned = reducePlayerMovement(
    initial,
    { schemaVersion: 1, type: "player.turn", axis: 1 },
    rules,
  );
  assert.equal(turned.ok, true);
  assert.ok(Math.abs(turned.state.headingRad - Math.PI / 20) < 1e-12);
  assert.equal(turned.state.movement.mode, "turning");

  const stopped = reducePlayerMovement(
    turned.state,
    { schemaVersion: 1, type: "player.stop" },
    rules,
  );
  assert.equal(stopped.state.movement.mode, "stopped");
  assert.equal(stopped.events[0].type, "player.stopped");
  const stoppedAgain = reducePlayerMovement(
    stopped.state,
    { schemaVersion: 1, type: "player.stop" },
    rules,
  );
  assert.deepEqual(stoppedAgain.events, []);
  assert.deepEqual(stoppedAgain.state, stopped.state);
  assert.notEqual(stoppedAgain.state, stopped.state);
});

test("reset returns to the exact reviewed spawn after walking", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    reducePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const initial = createPlayerMovementState(rules);
  const walked = reducePlayerMovement(
    initial,
    { schemaVersion: 1, type: "player.walk", axis: -1 },
    rules,
  );
  const reset = reducePlayerMovement(
    walked.state,
    { schemaVersion: 1, type: "player.reset" },
    rules,
  );

  assert.equal(reset.ok, true);
  assert.equal(reset.events[0].type, "player.reset");
  assert.deepEqual(reset.state, initial);
  assert.deepEqual(
    reducePlayerMovement(
      initial,
      { schemaVersion: 1, type: "player.reset" },
      rules,
    ).events,
    [],
  );
});

test("commands reject malformed, unbounded, and caller-timed movement", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    decidePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const state = createPlayerMovementState(rules);
  const cases = [
    [{}, "invalid_player_movement_command"],
    [
      { schemaVersion: 2, type: "player.walk", axis: 1 },
      "invalid_player_movement_command",
    ],
    [
      { schemaVersion: 1, type: "player.fly" },
      "unknown_player_movement_command",
    ],
    [{ schemaVersion: 1, type: "player.walk", axis: 0 }, "invalid_walk_axis"],
    [
      { schemaVersion: 1, type: "player.sprint", axis: 0 },
      "invalid_sprint_axis",
    ],
    [
      { schemaVersion: 1, type: "player.walk", axis: Number.POSITIVE_INFINITY },
      "invalid_player_movement_command",
    ],
    [
      { schemaVersion: 1, type: "player.walk", axis: 1, dtSeconds: 10 },
      "invalid_walk_axis",
    ],
    [
      { schemaVersion: 1, type: "player.sprint", axis: 1, dtSeconds: 10 },
      "invalid_sprint_axis",
    ],
    [
      { schemaVersion: 1, type: "player.turn", axis: -1.1 },
      "invalid_turn_axis",
    ],
    [
      { schemaVersion: 1, type: "player.stop", position: SPAWN_POSITION },
      "invalid_player_movement_command",
    ],
  ];

  for (const [command, code] of cases) {
    const result = decidePlayerMovement(state, command, rules);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
    assert.deepEqual(result.events, []);
  }
});

test("safe bounds reject an attempted step instead of clamping or teleporting", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    reducePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(
    rulesInput({
      safeBounds: {
        ...rulesInput().safeBounds,
        maxNorthingM: SPAWN_POSITION.northingM + 0.1,
      },
    }),
  );
  const initial = createPlayerMovementState(rules);
  const result = reducePlayerMovement(
    initial,
    { schemaVersion: 1, type: "player.walk", axis: 1 },
    rules,
  );

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "outside_safe_movement_bounds");
  assert.deepEqual(result.state, initial);
  assert.notEqual(result.state, initial);

  const sprintResult = reducePlayerMovement(
    initial,
    { schemaVersion: 1, type: "player.sprint", axis: 1 },
    rules,
  );
  assert.equal(sprintResult.ok, false);
  assert.equal(sprintResult.error.code, "outside_safe_movement_bounds");
  assert.deepEqual(sprintResult.state, initial);
});

test("reducers never freeze or mutate caller-owned valid input", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    evolvePlayerMovement,
    reducePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const mutableState = structuredClone(createPlayerMovementState(rules));
  const before = structuredClone(mutableState);
  const event = { schemaVersion: 1, type: "player.turned", axis: 1 };
  const eventBefore = structuredClone(event);

  evolvePlayerMovement(mutableState, event, rules);
  reducePlayerMovement(
    mutableState,
    { schemaVersion: 1, type: "player.stop" },
    rules,
  );

  assert.deepEqual(mutableState, before);
  assert.deepEqual(event, eventBefore);
  assert.equal(Object.isFrozen(mutableState), false);
  assert.equal(Object.isFrozen(mutableState.position), false);
  assert.equal(Object.isFrozen(event), false);
});

test("state and event validation reject unsafe or forged replay data", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    validatePlayerMovementState,
    evolvePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const initial = createPlayerMovementState(rules);
  const mutable = structuredClone(initial);

  const invalidStates = [
    { ...mutable, schemaVersion: 2 },
    { ...mutable, extra: true },
    { ...mutable, spawnRef: { ...mutable.spawnRef, version: 2 } },
    { ...mutable, position: { ...mutable.position, crs: "EPSG:4326" } },
    { ...mutable, position: { ...mutable.position, eastingM: 303_902 } },
    { ...mutable, headingRad: Number.NaN },
    { ...mutable, headingRad: Math.PI * 2 },
    { ...mutable, movement: { ...mutable.movement, mode: "flying" } },
    {
      ...mutable,
      movement: { ...mutable.movement, mode: "walking", walkAxis: 1 },
    },
    {
      ...mutable,
      movement: {
        mode: "sprinting",
        walkAxis: 1,
        velocityEastMps: 0,
        velocityNorthMps: rules.walkSpeedMps,
      },
    },
  ];
  for (const state of invalidStates) {
    assert.equal(validatePlayerMovementState(state, rules), false);
  }
  assert.equal(validatePlayerMovementState(initial, rules), true);
  assert.equal(validatePlayerMovementState(null, rules), false);

  const invalidEvents = [
    {},
    { schemaVersion: 2, type: "player.stopped" },
    { schemaVersion: 1, type: "player.teleported" },
    { schemaVersion: 1, type: "player.walked", axis: 0 },
    { schemaVersion: 1, type: "player.sprinted", axis: 0 },
    { schemaVersion: 1, type: "player.reset", axis: 1 },
  ];
  for (const event of invalidEvents) {
    assert.throws(
      () => evolvePlayerMovement(initial, event, rules),
      (error) => error?.code === "invalid_movement_event",
    );
  }
  assert.throws(
    () =>
      evolvePlayerMovement(
        { ...mutable, position: { ...mutable.position, eastingM: 303_902 } },
        { schemaVersion: 1, type: "player.stopped" },
        rules,
      ),
    (error) => error?.code === "invalid_player_movement_state",
  );
});

test("accepted events replay to byte-equivalent deterministic state", async () => {
  const {
    createPlayerMovementRules,
    createPlayerMovementState,
    decidePlayerMovement,
    evolvePlayerMovement,
  } = await movementModule();
  const rules = createPlayerMovementRules(rulesInput());
  const commands = [
    { schemaVersion: 1, type: "player.walk", axis: 1 },
    { schemaVersion: 1, type: "player.turn", axis: 0.5 },
    { schemaVersion: 1, type: "player.sprint", axis: 0.25 },
    { schemaVersion: 1, type: "player.stop" },
  ];

  function run() {
    let state = createPlayerMovementState(rules);
    const events = [];
    for (const command of commands) {
      const decision = decidePlayerMovement(state, command, rules);
      assert.equal(decision.ok, true);
      events.push(...decision.events);
      for (const event of decision.events) {
        state = evolvePlayerMovement(state, event, rules);
      }
    }
    return { state, events };
  }

  const first = run();
  const second = run();
  const replayed = first.events.reduce(
    (state, event) => evolvePlayerMovement(state, event, rules),
    createPlayerMovementState(rules),
  );
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(JSON.stringify(first.state), JSON.stringify(replayed));
});
