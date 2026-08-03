const test = require("node:test");
const assert = require("node:assert/strict");

async function engineModules() {
  const contracts = await import("../src/engine/contracts.mjs");
  const mods = await import("../src/engine/mods.mjs");
  return { ...contracts, ...mods };
}

function manifest(overrides = {}) {
  return {
    id: "test-mod",
    version: "1.0.0",
    engineApi: 1,
    description: "A test mod.",
    dependencies: [],
    capabilities: [],
    ...overrides,
  };
}

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("engine contracts reject invalid identifiers, versions, and JSON values", async () => {
  const { assertIdentifier, assertVersion, cloneJson, deepFreeze, frozenJson } =
    await engineModules();

  assert.equal(assertIdentifier("valid-id", "id"), "valid-id");
  assert.equal(assertVersion("1.2.3-preview.1", "version"), "1.2.3-preview.1");
  assertContractError(() => assertIdentifier(1, "id"), "invalid_identifier");
  assertContractError(() => assertVersion("1.2", "version"), "invalid_version");

  const json = [null, "Nha Trang", true, 12.25, { nested: [false] }];
  assert.deepEqual(cloneJson(json), json);
  assert.notEqual(cloneJson(json), json);
  assertContractError(
    () => cloneJson(undefined, "payload"),
    "non_serializable_value",
  );
  assertContractError(
    () => cloneJson(Number.NaN, "payload"),
    "non_serializable_value",
  );
  assertContractError(
    () => cloneJson(new Date(0), "payload"),
    "non_plain_object",
  );
  const cyclic = {};
  cyclic.self = cyclic;
  assertContractError(() => cloneJson(cyclic, "payload"), "cyclic_value");

  assert.equal(deepFreeze(null), null);
  assert.equal(deepFreeze("already scalar"), "already scalar");
  const alreadyFrozen = Object.freeze({});
  assert.equal(deepFreeze(alreadyFrozen), alreadyFrozen);
  const frozen = frozenJson({ nested: { value: 1 } });
  assert.equal(Object.isFrozen(frozen), true);
  assert.equal(Object.isFrozen(frozen.nested), true);
});

test("mod manifests are validated and deeply frozen", async () => {
  const { defineMod } = await engineModules();
  const mod = defineMod({
    manifest: manifest({ capabilities: ["test-capability"] }),
    systems: [],
  });
  assert.equal(Object.isFrozen(mod.manifest), true);
  assert.equal(Object.isFrozen(mod.manifest.capabilities), true);
  assertContractError(
    () => defineMod({ manifest: manifest({ id: "Bad ID" }) }),
    "invalid_identifier",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ engineApi: 2 }) }),
    "unsupported_engine_api",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ description: "   " }) }),
    "invalid_description",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ description: null }) }),
    "invalid_description",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ dependencies: null }) }),
    "invalid_dependencies",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ dependencies: ["test-mod"] }) }),
    "invalid_dependencies",
  );
  assertContractError(
    () =>
      defineMod({
        manifest: manifest({ dependencies: ["base-mod", "base-mod"] }),
      }),
    "invalid_dependencies",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ dependencies: ["Bad ID"] }) }),
    "invalid_identifier",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ capabilities: null }) }),
    "invalid_capabilities",
  );
  assertContractError(
    () => defineMod({ manifest: manifest({ capabilities: ["Bad ID"] }) }),
    "invalid_identifier",
  );
});

test("mod systems reject malformed definitions", async () => {
  const { defineMod } = await engineModules();
  assertContractError(
    () => defineMod({ manifest: manifest(), systems: null }),
    "invalid_systems",
  );
  assertContractError(
    () => defineMod({ manifest: manifest(), systems: [null] }),
    "invalid_system",
  );
  assertContractError(
    () => defineMod({ manifest: manifest(), systems: ["system"] }),
    "invalid_system",
  );
  assertContractError(
    () =>
      defineMod({
        manifest: manifest(),
        systems: [{ id: "missing-reducer" }],
      }),
    "invalid_system",
  );
  assertContractError(
    () =>
      defineMod({
        manifest: manifest(),
        systems: [
          { id: "duplicate", reduce() {} },
          { id: "duplicate", reduce() {} },
        ],
      }),
    "duplicate_system",
  );
  assertContractError(
    () =>
      defineMod({
        manifest: manifest(),
        systems: [{ id: "bad-order", order: 1.5, reduce() {} }],
      }),
    "invalid_system_order",
  );
});

test("engine resolves dependencies and runs pure systems in order", async () => {
  const { createEngine, defineMod } = await engineModules();
  const base = defineMod({
    manifest: {
      id: "base-mod",
      version: "1.0.0",
      engineApi: 1,
      description: "Base.",
      dependencies: [],
      capabilities: [],
    },
    systems: [
      {
        id: "increment",
        reduce(state, command) {
          if (command.type !== "increment") return undefined;
          return {
            state: { count: state.count + 1 },
            events: [{ type: "incremented" }],
          };
        },
      },
    ],
  });
  const extension = defineMod({
    manifest: {
      id: "extension-mod",
      version: "1.0.0",
      engineApi: 1,
      description: "Extension.",
      dependencies: ["base-mod"],
      capabilities: [],
    },
    systems: [
      {
        id: "double",
        reduce(state, command) {
          if (command.type !== "increment") return undefined;
          return {
            state: { count: state.count * 2 },
            events: [{ type: "doubled" }],
          };
        },
      },
    ],
  });
  const engine = createEngine({ mods: [extension, base] });
  const original = { count: 2 };
  const result = engine.dispatch(original, { type: "increment" });

  assert.deepEqual(
    engine.manifests.map(({ id }) => id),
    ["base-mod", "extension-mod"],
  );
  assert.equal(result.state.count, 6);
  assert.deepEqual(original, { count: 2 });
  assert.deepEqual(
    result.events.map(({ type }) => type),
    ["incremented", "doubled"],
  );
});

test("engine rejects missing dependencies, mutation, and invalid results", async () => {
  const { createEngine, defineMod } = await engineModules();
  const dependent = defineMod({
    manifest: {
      id: "dependent",
      version: "1.0.0",
      engineApi: 1,
      description: "Dependent.",
      dependencies: ["missing"],
      capabilities: [],
    },
  });
  assert.throws(() => createEngine({ mods: [dependent] }), /not registered/);

  const broken = defineMod({
    manifest: {
      id: "broken",
      version: "1.0.0",
      engineApi: 1,
      description: "Broken.",
      dependencies: [],
      capabilities: [],
    },
    systems: [{ id: "bad-result", reduce: () => ({ events: [] }) }],
  });
  assert.throws(
    () => createEngine({ mods: [broken] }).dispatch({}, {}),
    /invalid result/,
  );
});

test("engine rejects invalid registrations and dependency cycles", async () => {
  const { createEngine, defineMod } = await engineModules();
  assertContractError(() => createEngine({ mods: null }), "missing_mods");
  assertContractError(() => createEngine({ mods: [] }), "missing_mods");
  assertContractError(() => createEngine({ mods: [null] }), "invalid_mod");
  assertContractError(
    () => createEngine({ mods: [{ manifest: {}, systems: [] }] }),
    "invalid_mod",
  );

  const duplicate = defineMod({ manifest: manifest({ id: "duplicate-mod" }) });
  assertContractError(
    () => createEngine({ mods: [duplicate, duplicate] }),
    "duplicate_mod",
  );

  const first = defineMod({
    manifest: manifest({ id: "first-mod", dependencies: ["second-mod"] }),
  });
  const second = defineMod({
    manifest: manifest({ id: "second-mod", dependencies: ["first-mod"] }),
  });
  assertContractError(
    () => createEngine({ mods: [first, second] }),
    "dependency_cycle",
  );
});

test("engine orders systems and rejects malformed reducer output", async () => {
  const { createEngine, defineMod } = await engineModules();
  const ordered = defineMod({
    manifest: manifest({ id: "ordered-mod" }),
    systems: [
      {
        id: "same-order-b",
        order: 1,
        reduce(state) {
          return { state: { calls: [...state.calls, "same-order-b"] } };
        },
      },
      {
        id: "first",
        order: -1,
        reduce(state, command, context) {
          assert.equal(Object.isFrozen(state), true);
          assert.equal(Object.isFrozen(command), true);
          assert.equal(Object.isFrozen(context), true);
          return { state: { calls: [...state.calls, "first"] }, events: [] };
        },
      },
      {
        id: "same-order-a",
        order: 1,
        reduce(state) {
          return { state: { calls: [...state.calls, "same-order-a"] } };
        },
      },
      { id: "ignored", order: 2, reduce: () => undefined },
    ],
  });
  const orderedResult = createEngine({ mods: [ordered] }).dispatch(
    { calls: [] },
    { type: "test" },
  );
  assert.deepEqual(orderedResult.state.calls, [
    "first",
    "same-order-a",
    "same-order-b",
  ]);

  for (const result of [null, 3, { events: [] }]) {
    const badResult = defineMod({
      manifest: manifest({ id: `bad-result-${typeof result}` }),
      systems: [{ id: "broken", reduce: () => result }],
    });
    assertContractError(
      () => createEngine({ mods: [badResult] }).dispatch({}, {}),
      "invalid_system_result",
    );
  }

  const badEvents = defineMod({
    manifest: manifest({ id: "bad-events" }),
    systems: [
      { id: "broken-events", reduce: () => ({ state: {}, events: {} }) },
    ],
  });
  assertContractError(
    () => createEngine({ mods: [badEvents] }).dispatch({}, {}),
    "invalid_system_events",
  );
});
