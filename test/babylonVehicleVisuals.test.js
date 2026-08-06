const test = require("node:test");
const assert = require("node:assert/strict");

async function sceneFixture() {
  const { NullEngine } = await import("@babylonjs/core/Engines/nullEngine.js");
  const { Scene } = await import("@babylonjs/core/scene.js");
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    engine,
    scene,
    dispose() {
      scene.dispose();
      engine.dispose();
    },
  };
}

function update(overrides = {}) {
  return {
    x: 12,
    y: 0.2,
    z: -8,
    yawRad: 1.25,
    speedMps: 4,
    deltaSeconds: 1 / 60,
    parked: false,
    interactionAvailable: false,
    ...overrides,
  };
}

function assertCode(operation, code) {
  assert.throws(operation, (error) => {
    assert.equal(error?.code, code);
    return true;
  });
}

test("vehicle factory creates zero-mesh asset anchors for every logical kind", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { BABYLON_VEHICLE_ANCHOR_LIMITS, createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const factory = createBabylonVehicleAnchorFactory(fixture.scene);
  const anchors = [
    factory.create({ vehicleId: "fleet-scooter-01", kind: "scooter" }),
    factory.create({ vehicleId: "fleet-car-01", kind: "compact-car" }),
    factory.create({ vehicleId: "fleet-bus-01", kind: "city-bus" }),
  ];

  assert.equal(factory.count, 3);
  assert.equal(factory.generatedMeshCount, 0);
  assert.equal(BABYLON_VEHICLE_ANCHOR_LIMITS.generatedMeshCount, 0);
  assert.deepEqual(
    anchors.map(({ kind }) => kind),
    ["scooter", "compact-car", "city-bus"],
  );
  for (const anchor of anchors) {
    assert.deepEqual(anchor.root.getChildMeshes(), []);
    assert.deepEqual(anchor.root.getChildren(), []);
    assert.equal(anchor.summary.assetPolicy, "registered-assets-only");
    assert.equal(anchor.summary.generatedMeshCount, 0);
    assert.equal(anchor.summary.presentationOnly, true);
    assert.equal(Object.isFrozen(anchor.summary), true);
    assert.equal(
      anchor.root.metadata.vincityVehicleAnchor.vehicleId,
      anchor.vehicleId,
    );
  }
});

test("vehicle anchor pose and lifecycle state remain instance-local", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const factory = createBabylonVehicleAnchorFactory(fixture.scene);
  const car = factory.create({
    vehicleId: "fleet-car-02",
    kind: "compact-car",
  });
  const bus = factory.create({ vehicleId: "fleet-bus-02", kind: "city-bus" });

  const moving = car.update(update());
  assert.deepEqual(car.root.position.asArray(), [12, 0.2, -8]);
  assert.equal(car.root.rotation.y, 1.25);
  assert.equal(moving.parked, false);
  assert.equal(Object.isFrozen(moving), true);
  assert.equal(bus.state.parked, true);

  const parked = car.update(
    update({ speedMps: 0, parked: true, interactionAvailable: true }),
  );
  assert.equal(parked.interactionAvailable, true);
  assert.equal(car.setHighlighted(true).highlighted, true);
  assert.equal(car.setHighlighted(false).highlighted, false);
  assert.equal(car.setEnabled(false).enabled, false);
  assert.equal(car.root.isEnabled(), false);
  assert.equal(car.setEnabled(true).enabled, true);
  assert.equal(factory.get("fleet-car-02"), car);
  assert.equal(factory.get("missing"), null);
});

test("vehicle anchors join the shared compact overview presentation", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { TransformNode } =
    await import("@babylonjs/core/Meshes/transformNode.js");
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const presentationRoot = new TransformNode(
    "compact-city-root",
    fixture.scene,
  );
  const factory = createBabylonVehicleAnchorFactory(fixture.scene, {
    presentationRoot,
  });
  const scooter = factory.create({
    vehicleId: "fleet-scooter-parented",
    kind: "scooter",
  });
  assert.equal(scooter.root.parent, presentationRoot);
  assert.deepEqual(scooter.root.getChildMeshes(), []);
  factory.dispose();
});

test("vehicle anchor input and lifecycle gates fail closed", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { BABYLON_VEHICLE_ANCHOR_LIMITS, createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  assertCode(
    () => createBabylonVehicleAnchorFactory(null),
    "invalid_vehicle_anchor_scene",
  );
  const factory = createBabylonVehicleAnchorFactory(fixture.scene);
  for (const [value, code] of [
    [null, "invalid_vehicle_anchor_id"],
    [{ vehicleId: "unsafe id", kind: "scooter" }, "invalid_vehicle_anchor_id"],
    [
      { vehicleId: "fleet-boat-01", kind: "boat" },
      "unsupported_vehicle_anchor_kind",
    ],
  ]) {
    assertCode(() => factory.create(value), code);
  }

  const scooter = factory.create({
    vehicleId: "fleet-scooter-03",
    kind: "scooter",
  });
  assertCode(
    () => factory.create({ vehicleId: "fleet-scooter-03", kind: "scooter" }),
    "duplicate_vehicle_anchor_id",
  );
  for (const value of [
    null,
    update({ x: Number.NaN }),
    update({ speedMps: BABYLON_VEHICLE_ANCHOR_LIMITS.maxVisualSpeedMps + 1 }),
    update({
      deltaSeconds: BABYLON_VEHICLE_ANCHOR_LIMITS.maxUpdateSeconds + 0.01,
    }),
    update({ parked: "yes" }),
  ]) {
    assertCode(() => scooter.update(value), "invalid_vehicle_anchor_update");
  }
  assertCode(
    () => scooter.setHighlighted("yes"),
    "invalid_vehicle_anchor_highlight",
  );
  assertCode(() => scooter.setEnabled(1), "invalid_vehicle_anchor_enabled");

  scooter.dispose();
  scooter.dispose();
  assert.equal(factory.count, 0);
  assertCode(() => scooter.update(update()), "vehicle_anchor_disposed");
  factory.dispose();
  factory.dispose();
  assertCode(
    () => factory.create({ vehicleId: "fleet-car-04", kind: "compact-car" }),
    "vehicle_anchor_factory_disposed",
  );
});

test("factory disposal releases every remaining zero-mesh anchor", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const factory = createBabylonVehicleAnchorFactory(fixture.scene);
  const car = factory.create({
    vehicleId: "fleet-car-05",
    kind: "compact-car",
  });
  const bus = factory.create({ vehicleId: "fleet-bus-05", kind: "city-bus" });
  factory.dispose();
  assert.equal(factory.count, 0);
  assert.equal(car.root.isDisposed(), true);
  assert.equal(bus.root.isDisposed(), true);
});
