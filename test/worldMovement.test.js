const test = require("node:test");
const assert = require("node:assert/strict");

function fixture(overrides = {}) {
  const manifest = {
    coordinateSystem: {
      origin: {
        crs: "EPSG:32649",
        eastingM: 303_873,
        northingM: 1_353_830,
      },
    },
  };
  const navigation = {
    safeSpawns: [
      {
        id: "downtown-walking-spawn-v1",
        position: { x: 0, y: 0.15, z: 0 },
        headingRad: 0,
      },
    ],
    roadGraph: {
      nodes: [
        { id: "a", x: -10, z: -10 },
        { id: "b", x: 10, z: 10 },
      ],
    },
    roadCenterlines: [
      {
        id: "road-tran-phu",
        name: "Trần Phú",
        points: [
          { x: -10, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
        ],
      },
      {
        id: "road-hung-vuong",
        name: "Hùng Vương",
        points: [
          { x: 5, y: 0, z: -10 },
          { x: 5, y: 0, z: 10 },
        ],
      },
    ],
  };
  const collision = {
    obstacles: [
      {
        id: "building-away-from-spawn",
        footprint: [
          { x: 2, y: 0, z: 2 },
          { x: 4, y: 0, z: 2 },
          { x: 4, y: 0, z: 4 },
          { x: 2, y: 0, z: 4 },
          { x: 2, y: 0, z: 2 },
        ],
      },
    ],
  };
  return { manifest, navigation, collision, ...overrides };
}

test("world movement derives a canonical session and resumable checkpoint", async () => {
  const {
    createWorldMovementSession,
    dispatchWorldMovement,
    movementCheckpoint,
    movementLocalPose,
    WORLD_MOVEMENT_DEFAULTS,
  } = await import("../src/client/worldMovement.mjs");
  const input = fixture();
  const session = createWorldMovementSession(input);
  assert.equal(session.usedCheckpoint, false);
  assert.deepEqual(movementLocalPose(session.state, session.origin), {
    x: 0,
    y: 0.15,
    z: 0,
    headingRad: 0,
  });
  assert.equal(session.rules.fixedStepSeconds, 1 / 60);
  assert.equal(WORLD_MOVEMENT_DEFAULTS.playerRadiusM, 0.42);
  assert.equal(WORLD_MOVEMENT_DEFAULTS.walkSpeedMps, 1.65);
  assert.equal(WORLD_MOVEMENT_DEFAULTS.sprintSpeedMps, 4.8);

  const walked = dispatchWorldMovement(session, {
    schemaVersion: 1,
    type: "player.walk",
    axis: 1,
  });
  assert.equal(walked.ok, true);
  assert.ok(walked.session.state.position.northingM > 1_353_830);
  assert.equal(session.state.position.northingM, 1_353_830);
  const checkpoint = movementCheckpoint(walked.session);
  assert.equal(checkpoint.crs, "EPSG:32649");
  assert.equal(checkpoint.spawnId, "downtown-walking-spawn-v1");

  const resumed = createWorldMovementSession({ ...fixture(), checkpoint });
  assert.equal(resumed.usedCheckpoint, true);
  assert.deepEqual(resumed.state.position, walked.session.state.position);
  input.manifest.coordinateSystem.origin.eastingM = 1;
  assert.equal(session.origin.eastingM, 303_873);
});

test("grid headings align local movement with Babylon right-handed forward", async () => {
  const { babylonYawFromGridHeading } =
    await import("../src/client/worldMovement.mjs");
  const { NullEngine } = await import("@babylonjs/core/Engines/nullEngine.js");
  const { Scene } = await import("@babylonjs/core/scene.js");
  const { UniversalCamera } =
    await import("@babylonjs/core/Cameras/universalCamera.js");
  const { Vector3 } = await import("@babylonjs/core/Maths/math.vector.js");
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const camera = new UniversalCamera(
    "heading-contract-camera",
    Vector3.Zero(),
    scene,
  );
  const headings = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];

  for (const headingRad of headings) {
    const yawRad = babylonYawFromGridHeading(headingRad);
    const movementForward = {
      x: Math.sin(headingRad),
      z: -Math.cos(headingRad),
    };
    camera.rotation.set(0, yawRad, 0);
    camera.computeWorldMatrix(true);
    const babylonForward = camera.getFrontPosition(1).subtract(camera.position);
    assert.ok(Math.abs(movementForward.x - babylonForward.x) < 1e-12);
    assert.ok(Math.abs(movementForward.z - babylonForward.z) < 1e-12);
  }

  scene.dispose();
  engine.dispose();

  assert.equal(babylonYawFromGridHeading(Math.PI / 2), -Math.PI / 2);
  assert.throws(() => babylonYawFromGridHeading(-0.1), {
    code: "invalid_grid_heading",
  });
  assert.throws(() => babylonYawFromGridHeading(Number.NaN), {
    code: "invalid_grid_heading",
  });
});

test("forward, backward, and sprint use rule-owned fixed distances", async () => {
  const {
    createWorldMovementSession,
    dispatchWorldMovement,
    movementLocalPose,
  } = await import("../src/client/worldMovement.mjs");
  const input = fixture();
  input.navigation.safeSpawns[0].headingRad = Math.PI / 2;
  const initial = createWorldMovementSession(input);
  const start = movementLocalPose(initial.state, initial.origin);
  const forward = dispatchWorldMovement(initial, {
    schemaVersion: 1,
    type: "player.walk",
    axis: 1,
  });
  const backward = dispatchWorldMovement(initial, {
    schemaVersion: 1,
    type: "player.walk",
    axis: -1,
  });
  const sprint = dispatchWorldMovement(initial, {
    schemaVersion: 1,
    type: "player.sprint",
    axis: 1,
  });
  const forwardPose = movementLocalPose(forward.state, initial.origin);
  const backwardPose = movementLocalPose(backward.state, initial.origin);
  const sprintPose = movementLocalPose(sprint.state, initial.origin);

  assert.ok(forwardPose.x > start.x);
  assert.ok(backwardPose.x < start.x);
  assert.ok(sprintPose.x - start.x > forwardPose.x - start.x);
  assert.ok(
    Math.abs(
      sprintPose.x -
        start.x -
        initial.rules.sprintSpeedMps * initial.rules.fixedStepSeconds,
    ) < 1e-9,
  );
});

test("invalid or obsolete checkpoints safely recover at the generated spawn", async () => {
  const { createWorldMovementSession } =
    await import("../src/client/worldMovement.mjs");
  const obsolete = {
    crs: "EPSG:32649",
    eastingM: 303_873,
    northingM: 1_353_830,
    elevationM: 0.15,
    headingRad: 0,
    spawnId: "old-spawn",
    spawnVersion: 1,
  };
  const session = createWorldMovementSession({
    ...fixture(),
    checkpoint: obsolete,
  });
  assert.equal(session.usedCheckpoint, false);
  assert.equal(session.state.spawnRef.id, "downtown-walking-spawn-v1");

  const outside = {
    ...obsolete,
    spawnId: "downtown-walking-spawn-v1",
    eastingM: 400_000,
  };
  assert.equal(
    createWorldMovementSession({ ...fixture(), checkpoint: outside })
      .usedCheckpoint,
    false,
  );
});

test("world movement rejects a walk before entering building collision", async () => {
  const { createWorldMovementSession, dispatchWorldMovement } =
    await import("../src/client/worldMovement.mjs");
  const input = fixture();
  input.navigation.safeSpawns[0].headingRad = Math.PI / 2;
  input.collision.obstacles[0].footprint = [
    { x: 0.55, z: -1 },
    { x: 1.5, z: -1 },
    { x: 1.5, z: 1 },
    { x: 0.55, z: 1 },
    { x: 0.55, z: -1 },
  ];
  let session = createWorldMovementSession(input);
  let result;
  for (let index = 0; index < 10; index += 1) {
    result = dispatchWorldMovement(session, {
      schemaVersion: 1,
      type: "player.walk",
      axis: 1,
    });
    if (!result.ok) break;
    session = result.session;
  }
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "movement_blocked_by_collision");
  assert.deepEqual(result.state, session.state);

  const malformed = dispatchWorldMovement(session, {
    schemaVersion: 1,
    type: "player.walk",
    axis: 0,
  });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error.code, "invalid_walk_axis");
});

test("city-scale collision checks only the local conservative grid cell", async () => {
  const { isLocalPoseWalkable, isSupportedCollisionDocument } =
    await import("../src/client/worldMovement.mjs");
  const collision = {
    schemaVersion: 2,
    representation: "conservative-building-aabb-grid-v1",
    cellSizeM: 128,
    cells: {
      "0:0": [[10, 10, 20, 20]],
      "8:8": [[1_024, 1_024, 1_050, 1_050]],
    },
  };

  assert.equal(isSupportedCollisionDocument(collision), true);
  assert.equal(isLocalPoseWalkable({ x: 0, z: 0 }, collision), true);
  assert.equal(isLocalPoseWalkable({ x: 15, z: 15 }, collision), false);
  assert.equal(isLocalPoseWalkable({ x: 1_030, z: 1_030 }, collision), false);
  assert.equal(
    isSupportedCollisionDocument({ ...collision, cellSizeM: 2_048 }),
    false,
  );
});

test("nearest road orientation uses only named semantic centerlines", async () => {
  const { nearestNamedRoad } = await import("../src/client/worldMovement.mjs");
  const { navigation } = fixture();
  const nearTranPhu = nearestNamedRoad({ x: 0, z: 1 }, navigation);
  assert.equal(nearTranPhu.name, "Trần Phú");
  assert.equal(nearTranPhu.distanceM, 1);
  const nearHungVuong = nearestNamedRoad({ x: 4.8, z: 8 }, navigation);
  assert.equal(nearHungVuong.name, "Hùng Vương");
  assert.ok(nearHungVuong.distanceM < 0.21);
  assert.equal(nearestNamedRoad(null, navigation), null);
  assert.equal(
    nearestNamedRoad(
      { x: 0, z: 0 },
      { roadCenterlines: [{ id: "unnamed", name: null, points: [] }] },
    ),
    null,
  );
});

test("world movement validates pack contracts and spawn collision", async () => {
  const { createWorldMovementSession, isLocalPoseWalkable } =
    await import("../src/client/worldMovement.mjs");
  assert.equal(isLocalPoseWalkable(null, { obstacles: [] }), false);
  assert.equal(isLocalPoseWalkable({ x: 0, z: 0 }, null), false);
  assert.equal(
    isLocalPoseWalkable({ x: 0, z: 0 }, { obstacles: [] }, 3),
    false,
  );
  assert.throws(() => createWorldMovementSession(null), {
    code: "invalid_world_movement_input",
  });
  assert.throws(
    () =>
      createWorldMovementSession(
        fixture({ manifest: { coordinateSystem: { origin: {} } } }),
      ),
    { code: "invalid_world_movement_input" },
  );
  const tooFewNodes = fixture();
  tooFewNodes.navigation.roadGraph.nodes = [{ x: 0, z: 0 }];
  assert.throws(() => createWorldMovementSession(tooFewNodes), {
    code: "invalid_world_navigation",
  });
  const unsafe = fixture();
  unsafe.collision.obstacles[0].footprint = [
    { x: -1, z: -1 },
    { x: 1, z: -1 },
    { x: 1, z: 1 },
    { x: -1, z: 1 },
    { x: -1, z: -1 },
  ];
  assert.throws(() => createWorldMovementSession(unsafe), {
    code: "unsafe_world_spawn",
  });
});
