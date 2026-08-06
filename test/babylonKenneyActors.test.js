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

function catalogue() {
  const assets = [
    descriptor("characters:variant-b"),
    descriptor("pets:animal-dog"),
    descriptor("pets:animal-cat"),
    descriptor("cars:sedan"),
    descriptor("cars:taxi"),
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
        id: "ambient-car-01",
        modelId: "cars:taxi",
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
    schemaVersion: 1,
    state: "ready",
    playerCount: 1,
    companionCount: 0,
    trafficCount: 1,
    drivableCarAssetBacked: true,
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
        id: "ambient-car-01",
        modelId: "cars:taxi",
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
        id: "ambient-car-01",
        modelId: "cars:taxi",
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
        id: "ambient-car-01",
        modelId: "cars:taxi",
        x: 12,
        y: 0.08,
        z: 8,
        headingRad: 2.2,
      },
    ],
  });
  assert.equal(actors.getRoot("local-player-character").isEnabled(), false);
  assert.equal(actors.getRoot("local-companion-dog"), null);

  actors.dispose();
  assert.equal(actors.getSnapshot().state, "disposed");
  assert.deepEqual(revoked, ["blob:verified-1"]);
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
