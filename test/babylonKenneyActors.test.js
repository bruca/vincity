const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const test = require("node:test");

async function sceneFixture() {
  const { NullEngine } = await import("@babylonjs/core/Engines/nullEngine.js");
  const { Scene } = await import("@babylonjs/core/scene.js");
  const { TransformNode } =
    await import("@babylonjs/core/Meshes/transformNode.js");
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const presentationRoot = new TransformNode("compact-city-root", scene);
  return {
    engine,
    presentationRoot,
    scene,
    dispose() {
      scene.dispose();
      engine.dispose();
    },
  };
}

function descriptor(id, mediaType = "model/gltf-binary") {
  const bytes = Buffer.from(`verified:${id}`);
  return {
    id,
    url: `https://vincity.test/vendor/${id.replace(":", "/")}`,
    mediaType,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    dependencies: mediaType === "model/gltf-binary" ? ["shared:texture"] : [],
    bounds:
      mediaType === "model/gltf-binary"
        ? { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }
        : null,
    testBytes: bytes,
  };
}

function catalogue(additionalModelIds = []) {
  const modelIds = new Set([
    "characters:variant-b",
    "pets:animal-dog",
    "pets:animal-cat",
    "cars:sedan",
    "cars:taxi",
    "cars:kart-oobi",
    ...additionalModelIds,
  ]);
  const assets = [
    ...[...modelIds].map((id) => descriptor(id)),
    descriptor("shared:texture", "image/png"),
  ];
  return {
    assets,
    assetsById: Object.fromEntries(assets.map((asset) => [asset.id, asset])),
  };
}

function animation(name, starts) {
  return {
    name,
    start() {
      starts.push(name);
    },
    stop() {},
    dispose() {},
  };
}

test("the Kenney presentation binds all 25 complete vehicles to a small-vehicle-heavy roster", async () => {
  const { KENNEY_ACTOR_ASSET_IDS, createKenneyAmbientTrafficPresentation } =
    await import("../src/client/babylonKenneyActors.mjs");
  const routes = [
    ...Array.from({ length: 31 }, (_, index) => ({
      id: `small-${index + 1}`,
      trafficKind: "small-vehicle",
    })),
    ...Array.from({ length: 20 }, (_, index) => ({
      id: `car-${index + 1}`,
      trafficKind: "car",
    })),
  ];
  const presentation = createKenneyAmbientTrafficPresentation(routes);
  const smallVehicles = presentation.filter(
    ({ trafficKind }) => trafficKind === "small-vehicle",
  );
  const cars = presentation.filter(({ trafficKind }) => trafficKind === "car");

  assert.equal(presentation.length, 51);
  assert.equal(smallVehicles.length, 31);
  assert.equal(cars.length, 20);
  assert.equal(new Set(smallVehicles.map(({ modelId }) => modelId)).size, 5);
  assert.equal(new Set(cars.map(({ modelId }) => modelId)).size, 20);
  assert.deepEqual(
    new Set(presentation.map(({ modelId }) => modelId)),
    new Set(KENNEY_ACTOR_ASSET_IDS.traffic),
  );
  assert.equal(Object.isFrozen(presentation), true);
  assert.equal(Object.isFrozen(presentation[0]), true);
  assert.throws(
    () =>
      createKenneyAmbientTrafficPresentation([
        { id: "duplicate", trafficKind: "car" },
        { id: "duplicate", trafficKind: "small-vehicle" },
      ]),
    /roster is invalid/,
  );
});

test("verified Kenney character, pickable drivable car, and traffic share the compact world", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { MeshBuilder } = await import("@babylonjs/core/Meshes/meshBuilder.js");
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const { createBabylonKenneyActors } =
    await import("../src/client/babylonKenneyActors.mjs");
  const runtimeCatalogue = catalogue();
  const starts = [];
  const revoked = [];
  let objectUrlSequence = 0;
  const vehicleFactory = createBabylonVehicleAnchorFactory(fixture.scene, {
    presentationRoot: fixture.presentationRoot,
  });
  const drivableCar = vehicleFactory.create({
    vehicleId: "drivable-car",
    kind: "compact-car",
  });
  assert.deepEqual(drivableCar.root.getChildMeshes(), []);
  t.after(() => vehicleFactory.dispose());

  const actors = await createBabylonKenneyActors({
    scene: fixture.scene,
    baseUrl: "https://vincity.test/",
    presentationRoot: fixture.presentationRoot,
    drivableCarAnchor: drivableCar,
    trafficRoutes: [
      {
        id: "ambient-traffic-01",
        trafficKind: "small-vehicle",
      },
    ],
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue,
    fetchAsset: async (asset) => asset.testBytes,
    loadContainer: async (_bytes, scene, asset) => ({
      instantiateModelsToScene(rename) {
        const root = MeshBuilder.CreateBox(rename("root"), { size: 1 }, scene);
        return {
          rootNodes: [root],
          animationGroups: [
            animation("idle", starts),
            animation("walk", starts),
            animation("sprint", starts),
          ],
        };
      },
      dispose() {},
      assetId: asset.id,
    }),
    createObjectUrl: () => `blob:verified-${++objectUrlSequence}`,
    revokeObjectUrl: (url) => revoked.push(url),
  });
  t.after(() => actors.dispose());

  assert.deepEqual(actors.getSnapshot(), {
    schemaVersion: 2,
    state: "ready",
    playerState: "ready",
    playerCount: 1,
    companionCount: 0,
    trafficState: "ready",
    trafficCount: 1,
    trafficRequestedCount: 1,
    trafficFailedCount: 0,
    trafficFailedModelCount: 0,
    drivableCarState: "ready",
    drivableCarAssetBacked: true,
    optionalFailureCount: 0,
    failedOptionalModelIds: [],
  });
  assert.equal(
    actors.getRoot("local-player-character").parent,
    fixture.presentationRoot,
  );
  assert.equal(
    actors.getRoot("local-drivable-car-model").parent,
    drivableCar.root,
  );
  const assetCarMeshes = actors
    .getRoot("local-drivable-car-model")
    .getChildMeshes();
  assert.ok(assetCarMeshes.length > 0);
  assert.equal(
    assetCarMeshes.every(({ isPickable }) => isPickable),
    true,
  );
  assert.equal(
    assetCarMeshes.every(
      ({ metadata }) =>
        metadata?.vincityVehiclePickProxy?.vehicleId === "drivable-car" &&
        metadata.vincityVehiclePickProxy.source === "registered-asset-mesh",
    ),
    true,
  );

  actors.update({
    walking: true,
    player: { x: 3, y: 0.1, z: -4, headingRad: 0.8, motion: "sprinting" },
    traffic: [
      {
        id: "ambient-traffic-01",
        trafficKind: "small-vehicle",
        x: 11,
        y: 0.08,
        z: 7,
        headingRad: 2.2,
      },
    ],
  });
  assert.deepEqual(
    actors.getRoot("local-player-character").position.asArray(),
    [3, 0.1, -4],
  );
  assert.equal(actors.getRoot("local-player-character").isEnabled(), true);
  assert.equal(starts.includes("sprint"), true);
  assert.deepEqual(
    actors.getRoot("local-player-character").scaling.asArray(),
    [0.95, 1.72, 0.82],
  );

  actors.update({
    walking: true,
    playerPresentationScale: 0.72,
    player: { x: 3, y: 0.1, z: -4, headingRad: 0.8, motion: "walking" },
    traffic: [
      {
        id: "ambient-traffic-01",
        trafficKind: "small-vehicle",
        x: 11,
        y: 0.08,
        z: 7,
        headingRad: 2.2,
      },
    ],
  });
  assert.deepEqual(
    actors
      .getRoot("local-player-character")
      .scaling.asArray()
      .map((value) => Number(value.toFixed(4))),
    [0.684, 1.2384, 0.5904],
  );

  actors.update({
    walking: false,
    player: { x: 3, y: 0.1, z: -4, headingRad: 0.8, motion: "stopped" },
    traffic: [
      {
        id: "ambient-traffic-01",
        trafficKind: "small-vehicle",
        x: 12,
        y: 0.08,
        z: 8,
        headingRad: 2.2,
      },
    ],
  });
  assert.equal(actors.getRoot("local-player-character").isEnabled(), false);
  assert.equal(actors.getRoot("local-companion-dog"), null);
  assert.equal(
    actors.getRoot("ambient-traffic-01").metadata.vincityCosmeticActor.assetId,
    "cars:kart-oobi",
  );

  actors.dispose();
  assert.equal(actors.getSnapshot().state, "disposed");
  assert.deepEqual(revoked, ["blob:verified-1"]);
});

test("the valid adapter instantiates all 51 routes across all 25 traffic models", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { MeshBuilder } = await import("@babylonjs/core/Meshes/meshBuilder.js");
  const { KENNEY_ACTOR_ASSET_IDS, createBabylonKenneyActors } =
    await import("../src/client/babylonKenneyActors.mjs");
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const routes = [
    ...Array.from({ length: 31 }, (_, index) => ({
      id: `small-${index + 1}`,
      trafficKind: "small-vehicle",
    })),
    ...Array.from({ length: 20 }, (_, index) => ({
      id: `car-${index + 1}`,
      trafficKind: "car",
    })),
  ];
  const runtimeCatalogue = catalogue(KENNEY_ACTOR_ASSET_IDS.traffic);
  const loadedModelIds = [];
  const vehicleFactory = createBabylonVehicleAnchorFactory(fixture.scene, {
    presentationRoot: fixture.presentationRoot,
  });
  const drivableCar = vehicleFactory.create({
    vehicleId: "all-models-car",
    kind: "compact-car",
  });
  t.after(() => vehicleFactory.dispose());

  const actors = await createBabylonKenneyActors({
    scene: fixture.scene,
    baseUrl: "https://vincity.test/",
    presentationRoot: fixture.presentationRoot,
    drivableCarAnchor: drivableCar,
    trafficRoutes: routes,
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue,
    fetchAsset: async (asset) => asset.testBytes,
    loadContainer: async (_bytes, scene, asset) => {
      loadedModelIds.push(asset.id);
      return {
        instantiateModelsToScene(rename) {
          return {
            rootNodes: [MeshBuilder.CreateBox(rename("root"), {}, scene)],
            animationGroups: [],
          };
        },
        dispose() {},
      };
    },
    createObjectUrl: () => "blob:verified-texture",
    revokeObjectUrl: () => {},
  });
  t.after(() => actors.dispose());

  assert.equal(actors.getSnapshot().state, "ready");
  assert.equal(actors.getSnapshot().trafficCount, 51);
  assert.equal(actors.getSnapshot().trafficRequestedCount, 51);
  assert.equal(actors.getSnapshot().drivableCarAssetBacked, true);
  assert.deepEqual(
    new Set(loadedModelIds),
    new Set([KENNEY_ACTOR_ASSET_IDS.player, ...KENNEY_ACTOR_ASSET_IDS.traffic]),
  );
  assert.equal(
    routes.every(({ id }) => actors.getRoot(id)),
    true,
  );
});

test("optional car and traffic failures leave the required player usable", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { MeshBuilder } = await import("@babylonjs/core/Meshes/meshBuilder.js");
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const { createBabylonKenneyActors } =
    await import("../src/client/babylonKenneyActors.mjs");
  const runtimeCatalogue = catalogue();
  const vehicleFactory = createBabylonVehicleAnchorFactory(fixture.scene, {
    presentationRoot: fixture.presentationRoot,
  });
  const drivableCar = vehicleFactory.create({
    vehicleId: "degraded-car",
    kind: "compact-car",
  });
  t.after(() => vehicleFactory.dispose());
  const routes = [
    { id: "surviving-small-vehicle", trafficKind: "small-vehicle" },
    { id: "missing-car", trafficKind: "car" },
  ];

  const actors = await createBabylonKenneyActors({
    scene: fixture.scene,
    baseUrl: "https://vincity.test/",
    presentationRoot: fixture.presentationRoot,
    drivableCarAnchor: drivableCar,
    trafficRoutes: routes,
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue,
    fetchAsset: async (asset) => asset.testBytes,
    loadContainer: async (_bytes, scene, asset) => {
      if (asset.id === "cars:sedan") {
        throw new Error("The optional sedan could not be decoded.");
      }
      return {
        instantiateModelsToScene(rename) {
          return {
            rootNodes: [MeshBuilder.CreateBox(rename("root"), {}, scene)],
            animationGroups: [],
          };
        },
        dispose() {},
      };
    },
    createObjectUrl: () => "blob:verified-texture",
    revokeObjectUrl: () => {},
  });
  t.after(() => actors.dispose());

  assert.deepEqual(actors.getSnapshot(), {
    schemaVersion: 2,
    state: "degraded",
    playerState: "ready",
    playerCount: 1,
    companionCount: 0,
    trafficState: "degraded",
    trafficCount: 1,
    trafficRequestedCount: 2,
    trafficFailedCount: 1,
    trafficFailedModelCount: 1,
    drivableCarState: "unavailable",
    drivableCarAssetBacked: false,
    optionalFailureCount: 1,
    failedOptionalModelIds: ["cars:sedan"],
  });
  assert.ok(actors.getRoot("local-player-character"));
  assert.ok(actors.getRoot("surviving-small-vehicle"));
  assert.equal(actors.getRoot("missing-car"), null);
  assert.equal(actors.getRoot("local-drivable-car-model"), null);
  assert.doesNotThrow(() =>
    actors.update({
      walking: true,
      player: { x: 1, y: 0, z: 2, headingRad: 0, motion: "walking" },
      traffic: [
        {
          id: "surviving-small-vehicle",
          trafficKind: "small-vehicle",
          x: 3,
          y: 0.08,
          z: 4,
          headingRad: 0.4,
        },
        {
          id: "missing-car",
          trafficKind: "car",
          x: 5,
          y: 0.08,
          z: 6,
          headingRad: 0.8,
        },
      ],
    }),
  );
  assert.deepEqual(
    actors.getRoot("local-player-character").position.asArray(),
    [1, 0, 2],
  );
  assert.deepEqual(
    actors.getRoot("surviving-small-vehicle").position.asArray(),
    [3, 0.08, 4],
  );
});

test("a required player model failure rejects actor world readiness before optional loads", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { createBabylonKenneyActors } =
    await import("../src/client/babylonKenneyActors.mjs");
  const loadedModelIds = [];

  await assert.rejects(
    createBabylonKenneyActors({
      scene: fixture.scene,
      baseUrl: "https://vincity.test/",
      presentationRoot: fixture.presentationRoot,
      trafficRoutes: [{ id: "optional-car", trafficKind: "car" }],
      cryptoImpl: webcrypto,
      loadCatalogue: async () => catalogue(),
      fetchAsset: async (asset) => asset.testBytes,
      loadContainer: async (_bytes, _scene, asset) => {
        loadedModelIds.push(asset.id);
        if (asset.id === "characters:variant-b") {
          throw new Error("The required player could not be decoded.");
        }
        throw new Error("An optional model loaded before the player.");
      },
      createObjectUrl: () => "blob:verified-texture",
      revokeObjectUrl: () => {},
    }),
    /required player could not be decoded/,
  );
  assert.deepEqual(loadedModelIds, ["characters:variant-b"]);
});

test("actor updates reject malformed or unsupported cosmetic poses", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { MeshBuilder } = await import("@babylonjs/core/Meshes/meshBuilder.js");
  const { createBabylonKenneyActors } =
    await import("../src/client/babylonKenneyActors.mjs");
  const runtimeCatalogue = catalogue();
  const actors = await createBabylonKenneyActors({
    scene: fixture.scene,
    baseUrl: "https://vincity.test/",
    presentationRoot: fixture.presentationRoot,
    trafficRoutes: [],
    cryptoImpl: webcrypto,
    loadCatalogue: async () => runtimeCatalogue,
    fetchAsset: async (asset) => asset.testBytes,
    loadContainer: async (_bytes, scene) => ({
      instantiateModelsToScene(rename) {
        return {
          rootNodes: [MeshBuilder.CreateBox(rename("root"), {}, scene)],
          animationGroups: [],
        };
      },
      dispose() {},
    }),
    createObjectUrl: () => "blob:verified-texture",
    revokeObjectUrl: () => {},
  });
  t.after(() => actors.dispose());

  assert.throws(
    () =>
      actors.update({
        walking: true,
        player: {
          x: Number.NaN,
          y: 0,
          z: 0,
          headingRad: 0,
          motion: "walking",
        },
        traffic: [],
      }),
    /update is invalid/,
  );
  assert.throws(
    () =>
      actors.update({
        walking: true,
        playerPresentationScale: 0.1,
        player: {
          x: 0,
          y: 0,
          z: 0,
          headingRad: 0,
          motion: "walking",
        },
        traffic: [],
      }),
    /update is invalid/,
  );
});

test("a rejected actor asset never creates fallback vehicle meshes", async (t) => {
  const fixture = await sceneFixture();
  t.after(() => fixture.dispose());
  const { createBabylonVehicleAnchorFactory } =
    await import("../src/client/babylonVehicleVisuals.mjs");
  const { createBabylonKenneyActors } =
    await import("../src/client/babylonKenneyActors.mjs");
  const vehicleFactory = createBabylonVehicleAnchorFactory(fixture.scene, {
    presentationRoot: fixture.presentationRoot,
  });
  t.after(() => vehicleFactory.dispose());
  const carAnchor = vehicleFactory.create({
    vehicleId: "rejected-car",
    kind: "compact-car",
  });

  await assert.rejects(
    createBabylonKenneyActors({
      scene: fixture.scene,
      baseUrl: "https://vincity.test/",
      presentationRoot: fixture.presentationRoot,
      drivableCarAnchor: carAnchor,
      trafficRoutes: [],
      cryptoImpl: webcrypto,
      loadCatalogue: async () => catalogue(),
      fetchAsset: async () => Buffer.from("wrong bytes"),
      createObjectUrl: () => "blob:must-not-survive",
      revokeObjectUrl: () => {},
    }),
    /integrity check/,
  );
  assert.equal(vehicleFactory.generatedMeshCount, 0);
  assert.deepEqual(carAnchor.root.getChildMeshes(), []);
});
