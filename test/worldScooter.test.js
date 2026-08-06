const test = require("node:test");
const assert = require("node:assert/strict");

const RIDER_ID = "solo-player-v1";

function fixture() {
  return {
    manifest: {
      coordinateSystem: {
        origin: {
          crs: "EPSG:32649",
          eastingM: 303_873,
          northingM: 1_353_830,
        },
      },
    },
    navigation: {
      vehicleSpawns: [
        {
          id: "downtown-preview-scooter-spawn-v1",
          vehicleId: "downtown-preview-scooter-v1",
          vehicleKind: "scooter",
          position: { x: 2, y: 0.18, z: 0 },
          headingRad: Math.PI / 2,
        },
      ],
      roadGraph: {
        nodes: [
          { id: "a", x: -20, z: 0 },
          { id: "b", x: 20, z: 0 },
        ],
        edges: [
          {
            id: "edge",
            roadFeatureId: "road-tran-phu",
            access: { pedestrian: true, vehicle: true },
          },
        ],
      },
      roadCenterlines: [
        {
          id: "road-tran-phu",
          name: "Trần Phú",
          widthM: 8,
          points: [
            { x: -20, z: 0 },
            { x: 20, z: 0 },
          ],
        },
      ],
    },
    collision: { obstacles: [] },
    riderId: RIDER_ID,
  };
}

function command(type, extra = {}) {
  return { schemaVersion: 1, type, riderId: RIDER_ID, ...extra };
}

test("world scooter creates, enters, drives, and resumes a verified session", async () => {
  const {
    createWorldScooterSession,
    dispatchWorldScooter,
    scooterCheckpoint,
    WORLD_SCOOTER_DEFAULTS,
  } = await import("../src/client/worldScooter.mjs");
  let session = createWorldScooterSession(fixture());
  assert.equal(session.usedCheckpoint, false);
  assert.equal(WORLD_SCOOTER_DEFAULTS.fixedStepSeconds, 1 / 60);
  let result = dispatchWorldScooter(session, {
    schemaVersion: 1,
    type: "scooter.enter",
    riderId: RIDER_ID,
    riderPosition: {
      crs: "EPSG:32649",
      eastingM: 303_873,
      northingM: 1_353_830,
      elevationM: 0.18,
    },
  });
  assert.equal(result.ok, true);
  session = result.session;
  result = dispatchWorldScooter(
    session,
    command("scooter.accelerate", { axis: 1 }),
  );
  assert.equal(result.ok, true);
  assert.ok(result.session.state.position.eastingM > 303_875);
  const checkpoint = scooterCheckpoint(result.session);
  const resumed = createWorldScooterSession({
    ...fixture(),
    checkpoint,
  });
  assert.equal(resumed.usedCheckpoint, true);
  assert.deepEqual(resumed.state.position, result.session.state.position);
});

test("world scooter rejects a ridden checkpoint owned by another rider", async () => {
  const { createWorldScooterSession, dispatchWorldScooter, scooterCheckpoint } =
    await import("../src/client/worldScooter.mjs");
  let session = createWorldScooterSession(fixture());
  session = dispatchWorldScooter(session, {
    schemaVersion: 1,
    type: "scooter.enter",
    riderId: RIDER_ID,
    riderPosition: session.state.position,
  }).session;
  const foreignCheckpoint = {
    ...scooterCheckpoint(session),
    occupancy: { mode: "ridden", riderId: "another-player" },
  };

  const recovered = createWorldScooterSession({
    ...fixture(),
    checkpoint: foreignCheckpoint,
  });

  assert.equal(recovered.usedCheckpoint, false);
  assert.deepEqual(recovered.state.occupancy, {
    mode: "parked",
    riderId: null,
  });
});

test("world scooter enforces road surface, collision, and safe recovery", async () => {
  const {
    createWorldScooterSession,
    dispatchWorldScooter,
    isLocalPoseDrivable,
    scooterCheckpoint,
  } = await import("../src/client/worldScooter.mjs");
  const input = fixture();
  assert.equal(isLocalPoseDrivable({ x: 0, z: 1 }, input.navigation), true);
  assert.equal(isLocalPoseDrivable({ x: 0, z: 8 }, input.navigation), false);
  assert.equal(isLocalPoseDrivable(null, input.navigation), false);

  input.collision.obstacles = [
    {
      id: "building",
      footprint: [
        { x: 2.3, z: -1 },
        { x: 4, z: -1 },
        { x: 4, z: 1 },
        { x: 2.3, z: 1 },
        { x: 2.3, z: -1 },
      ],
    },
  ];
  let session = createWorldScooterSession(fixture());
  session = dispatchWorldScooter(session, {
    schemaVersion: 1,
    type: "scooter.enter",
    riderId: RIDER_ID,
    riderPosition: session.state.position,
  }).session;
  let blocked;
  for (let index = 0; index < 30; index += 1) {
    blocked = dispatchWorldScooter(
      { ...session, collision: input.collision },
      command("scooter.accelerate", { axis: 1 }),
    );
    if (!blocked.ok) break;
    session = blocked.session;
  }
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "scooter_blocked_by_collision");

  const invalidCheckpoint = {
    ...scooterCheckpoint(session),
    eastingM: 400_000,
  };
  assert.equal(
    createWorldScooterSession({ ...fixture(), checkpoint: invalidCheckpoint })
      .usedCheckpoint,
    false,
  );
});

test("world scooter rejects missing and unsafe pack contracts", async () => {
  const { createWorldScooterSession } =
    await import("../src/client/worldScooter.mjs");
  assert.throws(() => createWorldScooterSession(null), {
    code: "invalid_world_scooter_input",
  });
  const missingSpawn = fixture();
  missingSpawn.navigation.vehicleSpawns = [];
  assert.throws(() => createWorldScooterSession(missingSpawn), {
    code: "invalid_world_scooter_input",
  });
  const unsafeSpawn = fixture();
  unsafeSpawn.navigation.roadGraph.nodes.push({ id: "c", x: 0, z: 12 });
  unsafeSpawn.navigation.vehicleSpawns[0].position.z = 10;
  assert.throws(() => createWorldScooterSession(unsafeSpawn), {
    code: "unsafe_world_scooter_spawn",
  });
});

test("v3 scooter rejects a legacy collision-schema downgrade", async () => {
  const { createWorldScooterSession } =
    await import("../src/client/worldScooter.mjs");
  const input = fixture();
  input.manifest.releaseId = "nha-trang-downtown-v3";
  input.manifest.recipe = {
    id: "downtown-corridor-streaming",
    version: "1.0.0",
  };
  input.collision = {
    schemaVersion: 2,
    representation: "conservative-building-aabb-grid-v1",
    cellSizeM: 128,
    cells: {},
  };
  assert.throws(() => createWorldScooterSession(input), {
    code: "invalid_world_scooter_input",
  });
});
