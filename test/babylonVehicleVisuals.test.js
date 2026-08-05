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

function visualBounds(visual) {
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  const meshes = visual.root
    .getChildMeshes()
    .filter(({ metadata }) => !metadata?.vincityInteractionMarker);
  for (const mesh of meshes) {
    mesh.computeWorldMatrix(true);
    const bounds = mesh.getBoundingInfo().boundingBox;
    const meshMinimum = bounds.minimumWorld.asArray();
    const meshMaximum = bounds.maximumWorld.asArray();
    for (let axis = 0; axis < 3; axis += 1) {
      minimum[axis] = Math.min(minimum[axis], meshMinimum[axis]);
      maximum[axis] = Math.max(maximum[axis], meshMaximum[axis]);
    }
  }
  return {
    width: maximum[0] - minimum[0],
    height: maximum[1] - minimum[1],
    length: maximum[2] - minimum[2],
  };
}

test("vehicle factory creates distinct bounded scooter, car, and bus mocks", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { BABYLON_VEHICLE_VISUAL_SPECS, createBabylonVehicleVisualFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const factory = createBabylonVehicleVisualFactory(fixture.scene);
  const instances = [
    factory.create({ vehicleId: "fleet-scooter-01", kind: "scooter" }),
    factory.create({
      vehicleId: "fleet-car-01",
      kind: "compact-car",
      variant: "coral",
    }),
    factory.create({
      vehicleId: "fleet-bus-01",
      kind: "city-bus",
      variant: "sky",
    }),
  ];

  assert.equal(factory.count, 3);
  assert.deepEqual(
    instances.map(({ kind }) => kind),
    ["scooter", "compact-car", "city-bus"],
  );
  assert.deepEqual(
    instances.map(({ summary }) => summary.wheelCount),
    [2, 4, 6],
  );
  assert.equal(
    instances.every(
      ({ summary }) =>
        summary.presentationOnly &&
        summary.meshCount <=
          BABYLON_VEHICLE_VISUAL_SPECS[summary.kind].maximumMeshCount,
    ),
    true,
  );
  assert.ok(
    instances[2].summary.dimensionsM.length >
      instances[1].summary.dimensionsM.length,
  );
  assert.ok(
    instances[1].summary.dimensionsM.length >
      instances[0].summary.dimensionsM.length,
  );
  assert.equal(Object.isFrozen(instances[0].summary), true);
  assert.equal(
    instances[0].root.metadata.vincityVehicle.presentationOnly,
    true,
  );
  for (const instance of instances) {
    const proxies = instance.root
      .getChildMeshes()
      .filter(({ metadata }) => metadata?.vincityVehiclePickProxy);
    assert.equal(proxies.length, 1);
    assert.equal(proxies[0].isPickable, true);
    assert.equal(
      proxies[0].metadata.vincityVehiclePickProxy.vehicleId,
      instance.vehicleId,
    );
    assert.equal(
      instance.root
        .getChildMeshes()
        .filter(({ metadata }) => !metadata?.vincityVehiclePickProxy)
        .every(({ isPickable }) => !isPickable),
      true,
    );
    const bounds = visualBounds(instance);
    const declared = instance.summary.dimensionsM;
    assert.ok(bounds.width <= declared.width + 0.001);
    assert.ok(bounds.height <= declared.height + 0.001);
    assert.ok(bounds.length <= declared.length + 0.001);
  }
});

test("vehicle update, highlight, enabled, and marker states are instance-local", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { createBabylonVehicleVisualFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const factory = createBabylonVehicleVisualFactory(fixture.scene);
  const car = factory.create({
    vehicleId: "fleet-car-02",
    kind: "compact-car",
  });
  const bus = factory.create({ vehicleId: "fleet-bus-02", kind: "city-bus" });
  const carMarker = car.root
    .getChildMeshes()
    .find(({ metadata }) => metadata?.vincityInteractionMarker);
  const busMarker = bus.root
    .getChildMeshes()
    .find(({ metadata }) => metadata?.vincityInteractionMarker);

  const moving = car.update(update());
  assert.deepEqual(car.root.position.asArray(), [12, 0.2, -8]);
  assert.equal(car.root.rotation.y, 1.25);
  assert.equal(carMarker.isEnabled(), false);
  assert.equal(moving.parked, false);
  assert.equal(Object.isFrozen(moving), true);

  const parked = car.update(
    update({ speedMps: 0, parked: true, interactionAvailable: true }),
  );
  assert.equal(carMarker.isEnabled(), true);
  assert.equal(parked.interactionAvailable, true);
  assert.equal(busMarker.isEnabled(), true);

  assert.equal(car.setHighlighted(true).highlighted, true);
  assert.equal(carMarker.scaling.x, 1.18);
  assert.equal(car.setHighlighted(false).highlighted, false);
  assert.equal(car.setEnabled(false).enabled, false);
  assert.equal(car.root.isEnabled(), false);
  assert.equal(car.setEnabled(true).enabled, true);
  assert.equal(factory.get("fleet-car-02"), car);
  assert.equal(factory.get("missing"), null);
});

test("vehicle roots join the shared compact overview presentation", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { TransformNode } =
    await import("@babylonjs/core/Meshes/transformNode.js");
  const { createBabylonVehicleVisualFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const presentationRoot = new TransformNode(
    "compact-city-root",
    fixture.scene,
  );
  const factory = createBabylonVehicleVisualFactory(fixture.scene, {
    presentationRoot,
  });
  const scooter = factory.create({
    vehicleId: "fleet-scooter-parented",
    kind: "scooter",
  });
  assert.equal(scooter.root.parent, presentationRoot);
  factory.dispose();
});

test("vehicle visual input and lifecycle gates fail closed", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { BABYLON_VEHICLE_VISUAL_LIMITS, createBabylonVehicleVisualFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  assertCode(
    () => createBabylonVehicleVisualFactory(null),
    "invalid_vehicle_visual_scene",
  );
  const factory = createBabylonVehicleVisualFactory(fixture.scene);
  for (const [value, code] of [
    [null, "invalid_vehicle_visual_id"],
    [{ vehicleId: "unsafe id", kind: "scooter" }, "invalid_vehicle_visual_id"],
    [
      { vehicleId: "fleet-boat-01", kind: "boat" },
      "unsupported_vehicle_visual_kind",
    ],
    [
      { vehicleId: "fleet-car-03", kind: "compact-car", variant: "chrome" },
      "unsupported_vehicle_visual_variant",
    ],
  ]) {
    assertCode(() => factory.create(value), code);
  }

  const scooter = factory.create({
    vehicleId: "fleet-scooter-03",
    kind: "scooter",
    variant: "sand",
  });
  assertCode(
    () => factory.create({ vehicleId: "fleet-scooter-03", kind: "scooter" }),
    "duplicate_vehicle_visual_id",
  );
  for (const value of [
    null,
    update({ x: Number.NaN }),
    update({ speedMps: BABYLON_VEHICLE_VISUAL_LIMITS.maxVisualSpeedMps + 1 }),
    update({
      deltaSeconds: BABYLON_VEHICLE_VISUAL_LIMITS.maxUpdateSeconds + 0.01,
    }),
    update({ parked: "yes" }),
  ]) {
    assertCode(() => scooter.update(value), "invalid_vehicle_visual_update");
  }
  assertCode(
    () => scooter.setHighlighted("yes"),
    "invalid_vehicle_visual_highlight",
  );
  assertCode(() => scooter.setEnabled(1), "invalid_vehicle_visual_enabled");

  scooter.dispose();
  scooter.dispose();
  assert.equal(factory.count, 0);
  assertCode(() => scooter.update(update()), "vehicle_visual_disposed");
  factory.dispose();
  factory.dispose();
  assertCode(
    () => factory.create({ vehicleId: "fleet-car-04", kind: "compact-car" }),
    "vehicle_visual_factory_disposed",
  );
});

test("factory disposal releases every remaining instance", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { createBabylonVehicleVisualFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const factory = createBabylonVehicleVisualFactory(fixture.scene);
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
