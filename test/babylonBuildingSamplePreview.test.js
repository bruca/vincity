const test = require("node:test");
const assert = require("node:assert/strict");

test("building sample overlays stay non-pickable and inside the semantic envelope", async (t) => {
  const { NullEngine } = await import("@babylonjs/core/Engines/nullEngine.js");
  const { Scene } = await import("@babylonjs/core/scene.js");
  const { TransformNode } =
    await import("@babylonjs/core/Meshes/transformNode.js");
  const { createBabylonBuildingSamplePreview } =
    await import("../src/client/babylonBuildingSamplePreview.mjs");
  const { createBuildingPreviewSet } =
    await import("../src/client/creatorBuildingSamples.mjs");
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const presentationRoot = new TransformNode("compact-city-root", scene);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });
  const feature = {
    id: "building-1",
    kind: "building",
    localGeometry: [
      { x: -4, y: 0, z: -3 },
      { x: 6, y: 0, z: -3 },
      { x: 6, y: 0, z: 5 },
      { x: -4, y: 0, z: 5 },
      { x: -4, y: 0, z: -3 },
    ],
    properties: { heightM: 9.6 },
    mockProfile: { massing: { heightM: 9.6 } },
  };
  const adapter = createBabylonBuildingSamplePreview({
    scene,
    semantic: { features: [feature] },
    presentationRoot,
  });
  const previewSet = createBuildingPreviewSet({
    target: {
      worldReleaseId: "nha-trang-core-v1",
      featureId: feature.id,
    },
    sourceImageSha256: `sha256:${"b".repeat(64)}`,
    sourceColor: "#277D75",
  });

  assert.deepEqual(adapter.selectFeature(feature.id), {
    schemaVersion: 1,
    selectedFeatureId: feature.id,
    activeSampleId: null,
  });
  const selected = adapter.showSample(feature.id, previewSet.samples[1]);
  assert.equal(selected.activeSampleId, previewSet.samples[1].sampleId);
  const creatorMeshes = scene.meshes.filter(({ name }) =>
    name.startsWith("creator-"),
  );
  assert.ok(creatorMeshes.length >= 5);
  assert.equal(
    creatorMeshes.every(({ isPickable }) => !isPickable),
    true,
  );
  assert.equal(
    creatorMeshes.every(({ parent }) => parent === presentationRoot),
    true,
  );
  for (const mesh of creatorMeshes) {
    mesh.computeWorldMatrix(true);
    const bounds = mesh.getBoundingInfo().boundingBox;
    assert.ok(bounds.minimumWorld.x >= -4.001);
    assert.ok(bounds.maximumWorld.x <= 6.001);
    assert.ok(bounds.minimumWorld.z >= -3.001);
    assert.ok(bounds.maximumWorld.z <= 5.001);
    assert.ok(bounds.minimumWorld.y >= -0.001);
    assert.ok(bounds.maximumWorld.y <= 9.681);
  }

  const switched = adapter.showSample(feature.id, previewSet.samples[2]);
  assert.equal(switched.activeSampleId, previewSet.samples[2].sampleId);
  assert.throws(
    () => adapter.showSample("missing", previewSet.samples[0]),
    /does not exist/,
  );
  assert.equal(adapter.clearSample().activeSampleId, null);
  assert.equal(adapter.clear().selectedFeatureId, null);
  assert.equal(
    scene.meshes.some(({ name }) => name.startsWith("creator-")),
    false,
  );
  adapter.dispose();
  adapter.dispose();
});
