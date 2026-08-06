const test = require("node:test");
const assert = require("node:assert/strict");

function fleetCheckpoint(activeKind = null) {
  const playerId = "solo-player-v1";
  const vehicles = ["bus", "car", "scooter"].map((archetypeId, index) => ({
    vehicleId: `downtown-preview-${archetypeId}-v1`,
    archetypeId,
    spawnRef: {
      id: `downtown-preview-${archetypeId}-spawn-v1`,
      version: 1,
    },
    position: {
      crs: "EPSG:32649",
      eastingM: 303_825 + index * 8,
      northingM: 1_353_860,
      elevationM: archetypeId === "scooter" ? 0.18 : 0.12,
    },
    headingRad: 0.3,
    speedMps: 0,
    steeringAngleRad: 0,
    velocityEastMps: 0,
    velocityNorthMps: 0,
    occupancy:
      archetypeId === activeKind
        ? { mode: "ridden", riderId: playerId }
        : { mode: "parked", riderId: null },
  }));
  return {
    schemaVersion: 1,
    playerId,
    activeVehicleId:
      vehicles.find(({ archetypeId }) => archetypeId === activeKind)
        ?.vehicleId || null,
    vehicles,
  };
}

test("solo realm switches camera modes without mutating input", async () => {
  const { createEngine } = await import("../src/engine/mods.mjs");
  const { SOLO_REALM_MOD, NHA_TRANG_CORE_MOD, createSoloState } =
    await import("../src/game/soloRealm.mjs");
  const engine = createEngine({ mods: [NHA_TRANG_CORE_MOD, SOLO_REALM_MOD] });
  const original = createSoloState();
  const street = engine.dispatch(original, {
    type: "set-view-mode",
    mode: "street",
  });

  assert.equal(original.view.mode, "overview");
  assert.equal(street.state.view.mode, "street");
  assert.equal(street.state.view.pitch, 68);
  assert.equal(street.events[0].type, "view-mode-changed");
});

test("solo state validation rejects malformed and out-of-range data", async () => {
  const { createSoloState, validateSoloState } =
    await import("../src/game/soloRealm.mjs");
  assert.equal(validateSoloState(createSoloState()), true);
  assert.equal(validateSoloState({}), false);
  assert.equal(
    validateSoloState({
      ...createSoloState(),
      view: { ...createSoloState().view, zoom: 200 },
    }),
    false,
  );
});

test("solo state validation covers structure, coordinates, and boundary values", async () => {
  const { createSoloState, validateSoloState } =
    await import("../src/game/soloRealm.mjs");
  const mutableState = () => JSON.parse(JSON.stringify(createSoloState()));

  const structuralMutations = [
    (state) => {
      state.schemaVersion = 3;
    },
    (state) => {
      state.realm = "shared";
    },
    (state) => {
      state.worldReleaseId = "another-release";
    },
    (state) => {
      state.view.mode = "cinematic";
    },
    (state) => {
      state.view.center.crs = "EPSG:3857";
    },
    (state) => {
      state.player.position.crs = "EPSG:3857";
    },
    (state) => {
      state.player.transport = "flying";
    },
    (state) => {
      state.player.checkpoint = { crs: "EPSG:32649" };
    },
    (state) => {
      state.claimedParcelIds = {};
    },
    (state) => {
      state.claimedParcelIds = ["parcel-one", 2];
    },
  ];
  for (const mutate of structuralMutations) {
    const state = mutableState();
    mutate(state);
    assert.equal(validateSoloState(state), false);
  }

  const numericMutations = [
    (state) => {
      state.view.center.longitude = Number.NaN;
    },
    (state) => {
      state.view.center.latitude = -91;
    },
    (state) => {
      state.player.position.longitude = 181;
    },
    (state) => {
      state.player.position.latitude = Number.POSITIVE_INFINITY;
    },
    (state) => {
      state.view.zoom = "15";
    },
    (state) => {
      state.view.bearing = -361;
    },
    (state) => {
      state.view.pitch = 86;
    },
  ];
  for (const mutate of numericMutations) {
    const state = mutableState();
    mutate(state);
    assert.equal(validateSoloState(state), false);
  }

  const boundaryState = mutableState();
  boundaryState.view.center.longitude = -180;
  boundaryState.view.center.latitude = 90;
  boundaryState.player.position.longitude = 180;
  boundaryState.player.position.latitude = -90;
  boundaryState.view.zoom = 0;
  boundaryState.view.bearing = -360;
  boundaryState.view.pitch = 85;
  boundaryState.claimedParcelIds = ["parcel-one"];
  assert.equal(validateSoloState(boundaryState), true);

  const cyclic = mutableState();
  cyclic.self = cyclic;
  assert.equal(validateSoloState(cyclic), false);
});

test("solo realm checkpoints canonical walking position without mutating input", async () => {
  const { createEngine } = await import("../src/engine/mods.mjs");
  const {
    SOLO_REALM_MOD,
    NHA_TRANG_CORE_MOD,
    createSoloState,
    validateSoloState,
  } = await import("../src/game/soloRealm.mjs");
  const gameEngine = createEngine({
    mods: [NHA_TRANG_CORE_MOD, SOLO_REALM_MOD],
  });
  const original = createSoloState();
  const checkpoint = {
    crs: "EPSG:32649",
    eastingM: 303_823.8,
    northingM: 1_353_859.88,
    elevationM: 0.15,
    headingRad: 0.31,
    spawnId: "downtown-walking-spawn-v1",
    spawnVersion: 1,
  };
  const result = gameEngine.dispatch(original, {
    type: "checkpoint-player",
    checkpoint,
  });

  assert.equal(original.player.checkpoint, null);
  assert.deepEqual(result.state.player.checkpoint, checkpoint);
  assert.equal(validateSoloState(result.state), true);
  assert.equal(result.events[0].type, "player-checkpointed");
  assert.equal(result.events[0].position.crs, "EPSG:32649");

  checkpoint.eastingM = 1;
  assert.equal(result.state.player.checkpoint.eastingM, 303_823.8);
  const unchanged = gameEngine.dispatch(result.state, {
    type: "checkpoint-player",
    checkpoint: result.state.player.checkpoint,
  });
  assert.deepEqual(unchanged.events, []);

  const invalidCheckpoints = [
    [null, "invalid_command"],
    [
      { ...result.state.player.checkpoint, crs: "EPSG:4326" },
      "invalid_command",
    ],
    [
      { ...result.state.player.checkpoint, eastingM: Number.NaN },
      "non_serializable_value",
    ],
    [
      { ...result.state.player.checkpoint, headingRad: Math.PI * 2 },
      "invalid_command",
    ],
    [{ ...result.state.player.checkpoint, spawnId: "" }, "invalid_command"],
    [{ ...result.state.player.checkpoint, spawnVersion: 0 }, "invalid_command"],
    [{ ...result.state.player.checkpoint, extra: true }, "invalid_command"],
  ];
  for (const [candidate, code] of invalidCheckpoints) {
    assert.throws(
      () =>
        gameEngine.dispatch(original, {
          type: "checkpoint-player",
          checkpoint: candidate,
        }),
      (error) => error?.code === code,
    );
  }
});

test("solo realm checkpoints a parked or ridden vehicle fleet consistently", async () => {
  const { createEngine } = await import("../src/engine/mods.mjs");
  const {
    SOLO_REALM_MOD,
    NHA_TRANG_CORE_MOD,
    createSoloState,
    validateSoloState,
  } = await import("../src/game/soloRealm.mjs");
  const gameEngine = createEngine({
    mods: [NHA_TRANG_CORE_MOD, SOLO_REALM_MOD],
  });
  const playerCheckpoint = {
    crs: "EPSG:32649",
    eastingM: 303_823.8,
    northingM: 1_353_859.88,
    elevationM: 0.15,
    headingRad: 0.31,
    spawnId: "downtown-walking-spawn-v1",
    spawnVersion: 1,
  };
  const parkedFleet = fleetCheckpoint();
  const walking = gameEngine.dispatch(createSoloState(), {
    type: "checkpoint-exploration",
    transport: "walking",
    playerCheckpoint,
    vehicleFleetCheckpoint: parkedFleet,
  });
  assert.equal(walking.state.player.transport, "walking");
  assert.equal(validateSoloState(walking.state), true);
  assert.equal(walking.events[0].type, "exploration-checkpointed");

  const riddenCarFleet = fleetCheckpoint("car");
  const riding = gameEngine.dispatch(walking.state, {
    type: "checkpoint-exploration",
    transport: "car",
    playerCheckpoint,
    vehicleFleetCheckpoint: riddenCarFleet,
  });
  assert.equal(riding.state.player.transport, "car");
  assert.equal(validateSoloState(riding.state), true);
  riddenCarFleet.vehicles[1].occupancy.riderId = "changed";
  assert.equal(
    riding.state.player.vehicleFleetCheckpoint.vehicles[1].occupancy.riderId,
    "solo-player-v1",
  );

  assert.throws(
    () =>
      gameEngine.dispatch(walking.state, {
        type: "checkpoint-exploration",
        transport: "car",
        playerCheckpoint,
        vehicleFleetCheckpoint: parkedFleet,
      }),
    (error) => error?.code === "invalid_command",
  );
  assert.equal(
    validateSoloState({
      ...walking.state,
      player: { ...walking.state.player, transport: "bus" },
    }),
    false,
  );
});

test("solo realm migrates retired saves across the release boundary", async () => {
  const { createSoloState, migrateSoloState, validateSoloState } =
    await import("../src/game/soloRealm.mjs");
  const { NHA_TRANG_DOWNTOWN_RELEASE } =
    await import("../src/world/releases/nhaTrangDowntown.mjs");
  const legacy = {
    schemaVersion: 1,
    realm: "solo",
    worldReleaseId: "nha-trang-core-v1",
    view: {
      mode: "street",
      center: { crs: "EPSG:4326", longitude: 109.1975, latitude: 12.24 },
      zoom: 18,
      bearing: 12,
      pitch: 68,
    },
    player: {
      position: {
        crs: "EPSG:4326",
        longitude: 109.1975,
        latitude: 12.24,
      },
      transport: "scooter",
      checkpoint: {
        crs: "EPSG:32649",
        eastingM: 303_825,
        northingM: 1_353_860,
        elevationM: 0.18,
        headingRad: 0.3,
        spawnId: "downtown-walking-spawn-v1",
        spawnVersion: 1,
      },
      scooterCheckpoint: { untrustedLegacyVehiclePayload: true },
    },
    claimedParcelIds: ["parcel-one"],
  };
  const migrated = migrateSoloState(legacy);
  assert.equal(migrated.schemaVersion, 4);
  assert.equal(migrated.worldReleaseId, NHA_TRANG_DOWNTOWN_RELEASE.id);
  assert.equal(migrated.player.transport, "walking");
  assert.equal(migrated.player.vehicleFleetCheckpoint, null);
  assert.equal("scooterCheckpoint" in migrated.player, false);
  assert.deepEqual(migrated.claimedParcelIds, []);
  assert.equal(migrated.player.checkpoint, null);
  assert.deepEqual(migrated.view.center, NHA_TRANG_DOWNTOWN_RELEASE.center);
  assert.equal(migrated.view.mode, "street");
  assert.equal(migrated.view.zoom, 18);
  assert.equal(validateSoloState(migrated), true);
  assert.equal(migrateSoloState({ schemaVersion: 99 }), null);

  const current = createSoloState();
  const currentAgain = migrateSoloState(current);
  assert.deepEqual(currentAgain, current);
  assert.equal(Object.isFrozen(currentAgain), true);
  assert.equal(Object.isFrozen(currentAgain.player), true);

  const retiredV2 = {
    ...current,
    schemaVersion: 3,
    worldReleaseId: "nha-trang-core-v2",
  };
  assert.equal(
    migrateSoloState(retiredV2).worldReleaseId,
    NHA_TRANG_DOWNTOWN_RELEASE.id,
  );
});

test("solo state rejects forged or inconsistent fleet checkpoints", async () => {
  const { createSoloState, validateSoloState } =
    await import("../src/game/soloRealm.mjs");
  const withFleet = (checkpoint, transport = "walking") => ({
    ...createSoloState(),
    player: {
      ...createSoloState().player,
      transport,
      vehicleFleetCheckpoint: checkpoint,
    },
  });
  assert.equal(validateSoloState(withFleet(fleetCheckpoint())), true);

  const duplicate = fleetCheckpoint();
  duplicate.vehicles[1].vehicleId = duplicate.vehicles[0].vehicleId;
  const activeMismatch = fleetCheckpoint("car");
  activeMismatch.activeVehicleId = activeMismatch.vehicles[0].vehicleId;
  const movingParked = fleetCheckpoint();
  movingParked.vehicles[0].speedMps = 1;
  const malformedPosition = fleetCheckpoint();
  malformedPosition.vehicles[0].position.crs = "EPSG:4326";
  const extraField = fleetCheckpoint();
  extraField.vehicles[0].extra = true;
  for (const checkpoint of [
    duplicate,
    activeMismatch,
    movingParked,
    malformedPosition,
    extraField,
  ]) {
    assert.equal(validateSoloState(withFleet(checkpoint)), false);
  }
  assert.equal(
    validateSoloState(withFleet(fleetCheckpoint("bus"), "car")),
    false,
  );
});

test("solo realm validates camera commands and ignores unknown commands", async () => {
  const { createEngine } = await import("../src/engine/mods.mjs");
  const { SOLO_REALM_MOD, NHA_TRANG_CORE_MOD, createSoloState } =
    await import("../src/game/soloRealm.mjs");
  const engine = createEngine({ mods: [NHA_TRANG_CORE_MOD, SOLO_REALM_MOD] });
  const original = createSoloState();
  const center = {
    crs: "EPSG:4326",
    longitude: 109.2,
    latitude: 12.24,
  };

  const camera = engine.dispatch(original, {
    type: "set-camera",
    center,
    zoom: 17,
    bearing: 45,
    pitch: 60,
  });
  assert.deepEqual(camera.state.view, {
    ...original.view,
    center,
    zoom: 17,
    bearing: 45,
    pitch: 60,
  });
  assert.deepEqual(camera.events, []);

  const overview = engine.dispatch(
    engine.dispatch(original, { type: "set-view-mode", mode: "street" }).state,
    { type: "set-view-mode", mode: "overview" },
  );
  assert.equal(overview.state.view.mode, "overview");
  assert.equal(overview.state.view.zoom, 16);
  assert.equal(overview.state.view.pitch, 0);

  const ignored = engine.dispatch(original, { type: "unknown-command" });
  assert.deepEqual(ignored.state, original);
  assert.deepEqual(ignored.events, []);

  assert.throws(
    () =>
      engine.dispatch(original, {
        type: "set-view-mode",
        mode: "cinematic",
      }),
    (error) => error?.code === "invalid_command",
  );

  const invalidCameraCommands = [
    { center: null, zoom: 17, bearing: 0, pitch: 0 },
    {
      center: { ...center, crs: "EPSG:3857" },
      zoom: 17,
      bearing: 0,
      pitch: 0,
    },
    { center: { ...center, longitude: 181 }, zoom: 17, bearing: 0, pitch: 0 },
    { center: { ...center, latitude: -91 }, zoom: 17, bearing: 0, pitch: 0 },
    { center, zoom: 25, bearing: 0, pitch: 0 },
    { center, zoom: 17, bearing: 361, pitch: 0 },
    { center, zoom: 17, bearing: 0, pitch: -1 },
  ];
  for (const command of invalidCameraCommands) {
    assert.throws(
      () => engine.dispatch(original, { type: "set-camera", ...command }),
      (error) => error?.code === "invalid_command",
    );
  }
});
