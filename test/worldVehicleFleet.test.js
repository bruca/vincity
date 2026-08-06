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
          id: "spawn-scooter",
          vehicleId: "vehicle-scooter",
          vehicleKind: "scooter",
          position: { x: 2, y: 0.18, z: 0 },
          headingRad: Math.PI / 2,
        },
        {
          id: "spawn-car",
          vehicleId: "vehicle-car",
          vehicleKind: "car",
          position: { x: 14, y: 0.12, z: 0 },
          headingRad: Math.PI / 2,
        },
        {
          id: "spawn-bus",
          vehicleId: "vehicle-bus",
          vehicleKind: "bus",
          position: { x: -18, y: 0.12, z: 0 },
          headingRad: Math.PI / 2,
        },
      ],
      roadGraph: {
        nodes: [
          { id: "a", x: -60, z: 0 },
          { id: "b", x: 60, z: 0 },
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
          widthM: 12,
          points: [
            { x: -60, z: 0 },
            { x: 60, z: 0 },
          ],
        },
      ],
    },
    collision: { obstacles: [] },
    riderId: RIDER_ID,
  };
}

function command(type, extra = {}) {
  return { schemaVersion: 1, type, playerId: RIDER_ID, ...extra };
}

test("world fleet enters the nearest parked vehicle and drives on verified roads", async () => {
  const {
    activeWorldVehicle,
    createWorldVehicleFleetSession,
    dispatchWorldVehicleFleet,
    nearestWorldVehicle,
    WORLD_VEHICLE_FLEET_DEFAULTS,
  } = await import("../src/client/worldVehicleFleet.mjs");
  let session = createWorldVehicleFleetSession(fixture());
  assert.equal(session.state.vehicles.length, 3);
  assert.equal(session.usedCheckpoint, false);
  assert.equal(WORLD_VEHICLE_FLEET_DEFAULTS.fixedStepSeconds, 1 / 60);
  const riderPosition = {
    crs: "EPSG:32649",
    eastingM: 303_873,
    northingM: 1_353_830,
    elevationM: 0.18,
  };
  assert.deepEqual(nearestWorldVehicle(session, riderPosition), {
    vehicleId: "vehicle-scooter",
    archetypeId: "scooter",
    distanceM: 2,
    canEnter: true,
  });

  let result = dispatchWorldVehicleFleet(
    session,
    command("vehicle.enter-nearest", { playerPosition: riderPosition }),
  );
  assert.equal(result.ok, true);
  session = result.session;
  assert.equal(activeWorldVehicle(session).archetypeId, "scooter");
  const before = activeWorldVehicle(session).position.eastingM;
  result = dispatchWorldVehicleFleet(
    session,
    command("vehicle.drive", {
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 0,
    }),
  );
  assert.equal(result.ok, true);
  assert.ok(activeWorldVehicle(result.session).position.eastingM > before);
});

test("world fleet targets a car, checkpoints it, and safely resumes", async () => {
  const {
    activeWorldVehicle,
    createWorldVehicleFleetSession,
    dispatchWorldVehicleFleet,
    vehicleFleetCheckpoint,
  } = await import("../src/client/worldVehicleFleet.mjs");
  let session = createWorldVehicleFleetSession(fixture());
  const car = session.state.vehicles.find(
    ({ archetypeId }) => archetypeId === "car",
  );
  session = dispatchWorldVehicleFleet(
    session,
    command("vehicle.enter", {
      vehicleId: car.vehicleId,
      playerPosition: car.position,
    }),
  ).session;
  session = dispatchWorldVehicleFleet(
    session,
    command("vehicle.drive", {
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 0,
    }),
  ).session;
  const checkpoint = vehicleFleetCheckpoint(session);
  const resumed = createWorldVehicleFleetSession({
    ...fixture(),
    checkpoint,
  });
  assert.equal(resumed.usedCheckpoint, true);
  assert.equal(activeWorldVehicle(resumed).archetypeId, "car");
  assert.deepEqual(resumed.state, checkpoint);

  checkpoint.activeVehicleId = "changed";
  assert.equal(activeWorldVehicle(resumed).vehicleId, car.vehicleId);
});

test("world fleet rejects collision and road departures without moving state", async () => {
  const { createWorldVehicleFleetSession, dispatchWorldVehicleFleet } =
    await import("../src/client/worldVehicleFleet.mjs");
  let session = createWorldVehicleFleetSession(fixture());
  const scooter = session.state.vehicles.find(
    ({ archetypeId }) => archetypeId === "scooter",
  );
  session = dispatchWorldVehicleFleet(
    session,
    command("vehicle.enter", {
      vehicleId: scooter.vehicleId,
      playerPosition: scooter.position,
    }),
  ).session;
  const collision = {
    obstacles: [
      {
        id: "barrier",
        footprint: [
          { x: 2.02, z: -1 },
          { x: 3, z: -1 },
          { x: 3, z: 1 },
          { x: 2.02, z: 1 },
          { x: 2.02, z: -1 },
        ],
      },
    ],
  };
  const blocked = dispatchWorldVehicleFleet(
    { ...session, collision },
    command("vehicle.drive", {
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 0,
    }),
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "vehicle_blocked_by_collision");
  assert.deepEqual(blocked.state, session.state);

  const narrowNavigation = structuredClone(session.navigation);
  narrowNavigation.roadCenterlines[0].points = [
    { x: -60, z: 8 },
    { x: 60, z: 8 },
  ];
  const offRoad = dispatchWorldVehicleFleet(
    { ...session, navigation: narrowNavigation },
    command("vehicle.drive", {
      throttleAxis: 1,
      brakeAxis: 0,
      steeringAxis: 0,
    }),
  );
  assert.equal(offRoad.ok, false);
  assert.equal(offRoad.error.code, "vehicle_left_suitable_road");
});

test("world fleet validates generated spawns and ignores unsafe checkpoints", async () => {
  const {
    createWorldVehicleFleetSession,
    nearestWorldVehicle,
    vehicleFleetCheckpoint,
  } = await import("../src/client/worldVehicleFleet.mjs");
  assert.throws(() => createWorldVehicleFleetSession(null), {
    code: "invalid_world_vehicle_fleet_input",
  });
  const missingBus = fixture();
  missingBus.navigation.vehicleSpawns.pop();
  assert.throws(() => createWorldVehicleFleetSession(missingBus), {
    code: "invalid_world_vehicle_fleet_input",
  });
  const roadTooNarrowForBus = fixture();
  roadTooNarrowForBus.navigation.roadCenterlines[0].widthM = 6;
  assert.throws(() => createWorldVehicleFleetSession(roadTooNarrowForBus), {
    code: "unsafe_world_vehicle_spawn",
  });
  const session = createWorldVehicleFleetSession(fixture());
  assert.equal(nearestWorldVehicle(session, null), null);
  const unsafe = structuredClone(vehicleFleetCheckpoint(session));
  unsafe.vehicles[0].position.eastingM = 400_000;
  const recovered = createWorldVehicleFleetSession({
    ...fixture(),
    checkpoint: unsafe,
  });
  assert.equal(recovered.usedCheckpoint, false);
});

test("v3 fleet rejects a legacy collision-schema downgrade", async () => {
  const { createWorldVehicleFleetSession } =
    await import("../src/client/worldVehicleFleet.mjs");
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
  assert.throws(() => createWorldVehicleFleetSession(input), {
    code: "invalid_world_vehicle_fleet_input",
  });
});
