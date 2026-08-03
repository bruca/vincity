const test = require("node:test");
const assert = require("node:assert/strict");

test("building previews are deterministic, bounded contracts with three distinct styles", async () => {
  const { createBuildingPreviewSet, buildingPreviewSample } =
    await import("../src/client/creatorBuildingSamples.mjs");
  const input = {
    target: {
      worldReleaseId: "nha-trang-core-v1",
      featureId: "osm-way-1472130256-building",
    },
    sourceImageSha256: `sha256:${"a".repeat(64)}`,
    sourceColor: "#277D75",
  };
  const first = createBuildingPreviewSet(input);
  const second = createBuildingPreviewSet(input);

  assert.deepEqual(first, second);
  assert.equal(first.scope, "solo-local-preview");
  assert.equal(first.reference.use, "palette-only");
  assert.equal(first.generator.kind, "procedural");
  assert.equal(first.generator.modelId, null);
  assert.equal(first.publication.status, "not-published");
  assert.deepEqual(
    first.samples.map(({ variantId }) => variantId),
    ["original", "modern", "retro"],
  );
  assert.equal(
    new Set(first.samples.map(({ palette }) => palette.primary)).size,
    3,
  );
  assert.equal(
    buildingPreviewSample(first, first.samples[1].sampleId).style,
    "modern",
  );
  assert.equal(buildingPreviewSample(first, "missing"), null);
  assert.throws(
    () => createBuildingPreviewSet({ ...input, sourceColor: "red" }),
    /valid building target/,
  );
});
