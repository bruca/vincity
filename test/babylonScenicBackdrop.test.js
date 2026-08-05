const test = require("node:test");
const assert = require("node:assert/strict");

function semanticFeatures() {
  return [
    {
      id: "building-1",
      kind: "building",
      localGeometry: [
        { x: -100, y: 0, z: -80 },
        { x: 100, y: 0, z: -80 },
        { x: 100, y: 0, z: 80 },
        { x: -100, y: 0, z: 80 },
        { x: -100, y: 0, z: -80 },
      ],
    },
    {
      id: "beach-1",
      kind: "beach",
      localGeometry: [
        { x: 88, y: 0, z: -70 },
        { x: 100, y: 0, z: -70 },
        { x: 100, y: 0, z: 70 },
        { x: 88, y: 0, z: 70 },
        { x: 88, y: 0, z: -70 },
      ],
    },
  ];
}

test("scenic layout puts sea beyond the sourced beach and mountains elsewhere", async () => {
  const { createScenicBackdropLayout } =
    await import("../src/client/babylonScenicBackdrop.mjs");
  const layout = createScenicBackdropLayout(semanticFeatures());

  assert.equal(layout.sea.side, "east");
  assert.ok(layout.sea.center.x > 100);
  assert.deepEqual(layout.sea.sourceFeatureIds, ["beach-1"]);
  assert.equal(
    layout.sea.ruleId,
    "source-beach-nearest-boundary-sea-context-v1",
  );
  assert.equal(layout.mountains.length, 12);
  assert.ok(layout.mountains.every(({ position }) => position.x < 100));
  assert.equal(Object.isFrozen(layout), true);
  assert.deepEqual(createScenicBackdropLayout([]), {
    sea: null,
    mountains: [],
  });
});

test("Babylon scenic meshes are presentation-only and never pickable", async (t) => {
  const { NullEngine } = await import("@babylonjs/core/Engines/nullEngine.js");
  const { Scene } = await import("@babylonjs/core/scene.js");
  const { TransformNode } =
    await import("@babylonjs/core/Meshes/transformNode.js");
  const { createBabylonScenicBackdrop } =
    await import("../src/client/babylonScenicBackdrop.mjs");
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const presentationRoot = new TransformNode("presentation-root", scene);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });

  const adapter = createBabylonScenicBackdrop({
    scene,
    semantic: { features: semanticFeatures() },
    presentationRoot,
  });
  const snapshot = adapter.getSnapshot();
  assert.deepEqual(snapshot, {
    state: "ready",
    seaState: "presentation-only",
    mountainCount: 12,
    geographicTruth: false,
  });
  const scenicMeshes = scene.meshes.filter(
    ({ metadata }) => metadata?.vincityPresentation === "scenic-backdrop",
  );
  assert.equal(scenicMeshes.length, 13);
  assert.equal(
    scenicMeshes.every(
      (mesh) =>
        mesh.parent?.parent === presentationRoot &&
        mesh.isPickable === false &&
        mesh.checkCollisions === false &&
        mesh.metadata.geographicTruth === false &&
        mesh.metadata.collision === "none",
    ),
    true,
  );

  assert.deepEqual(adapter.dispose(), {
    state: "disposed",
    seaState: "presentation-only",
    mountainCount: 0,
    geographicTruth: false,
  });
  assert.equal(adapter.dispose().state, "disposed");
});
