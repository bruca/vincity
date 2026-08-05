const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");

test("downtown pack publishes source-backed orientation and honest quality metrics", async () => {
  const { buildWorldPack } =
    await import("../src/world/build/worldBuilder.mjs");
  const job = JSON.parse(
    fs.readFileSync(
      path.join(
        projectRoot,
        "data/world/nha-trang-core-v1/jobs/downtown-preview.json",
      ),
      "utf8",
    ),
  );
  const sourceBytes = fs.readFileSync(path.join(projectRoot, job.source.path));
  const buildingSourceBytes = job.buildingSource
    ? fs.readFileSync(path.join(projectRoot, job.buildingSource.path))
    : null;
  const pack = buildWorldPack({ job, sourceBytes, buildingSourceBytes });
  const reportAsset = pack.assets.find(
    ({ extension }) => extension === "report.json",
  );
  const navigationAsset = pack.assets.find(
    ({ extension }) => extension === "navigation.json",
  );
  const report = JSON.parse(reportAsset.bytes);
  const navigation = JSON.parse(navigationAsset.bytes);

  assert.ok(report.quality.roads.features > 0);
  assert.ok(report.quality.roads.namedFeatures > 0);
  assert.ok(report.quality.roads.unnamedFeatures > 0);
  assert.ok(report.quality.roads.inferredWidths > 0);
  assert.ok(report.quality.buildings.inferredHeights > 0);
  assert.ok(report.quality.places.namedFeatures >= 25);
  assert.ok(report.quality.navigation.edges > 0);
  assert.equal(report.quality.streaming.seamValidation, "pass");
  assert.ok(report.quality.streaming.tiles > 1);
  assert.ok(report.quality.streaming.pedestrianBoundaryPortals > 0);
  assert.equal(report.quality.streaming.renderTileArtifactsGenerated, true);
  assert.equal(report.quality.streaming.renderStreetLod0Generated, true);
  assert.equal(report.quality.streaming.renderPhysicalSeamValidation, "pass");
  assert.equal(report.quality.streaming.collisionTileArtifactsGenerated, false);
  assert.equal(
    report.quality.streaming.navigationTileArtifactsGenerated,
    false,
  );
  assert.equal(report.quality.streaming.pedestrianNavmeshGenerated, false);
  assert.equal(
    report.quality.streaming.runtimeRenderTileStreamingEnabled,
    true,
  );
  assert.equal(
    report.quality.streaming.runtimeCollisionStreamingEnabled,
    false,
  );
  assert.equal(
    report.quality.streaming.runtimeNavigationStreamingEnabled,
    false,
  );
  assert.equal(report.renderTiles.generated, true);
  assert.equal(report.renderTiles.validation.status, "pass");
  assert.ok(report.renderTiles.validation.seamsWithNonGroundGeometry > 0);
  assert.ok(report.renderTiles.validation.nonGroundSeamSignatureChecks > 0);
  assert.ok(pack.manifest.coverage.namedRoads.includes("Trần Phú"));
  assert.ok(pack.manifest.coverage.namedPlaces.includes("Highlands Coffee"));
  assert.equal(pack.manifest.coverage.sourceTimestamp, "2026-08-02T04:42:16Z");

  assert.equal(navigation.roadGraph.schemaVersion, 1);
  assert.deepEqual(navigation.safeSpawns, navigation.roadGraph.safeSpawns);
  assert.equal(navigation.safeSpawns.length, 1);
  assert.ok(navigation.safeSpawns[0].roadName);
  assert.equal(navigation.safeSpawns[0].confidence, "procedural");
  assert.match(navigation.safeSpawns[0].ruleId, /nearest-pack-origin-v1$/);
  assert.deepEqual(
    navigation.vehicleSpawns,
    navigation.roadGraph.vehicleSpawns,
  );
  assert.equal(navigation.roadGraph.ruleVersion, "road-graph-preview-v2");
  assert.equal(navigation.vehicleSpawns.length, 3);
  assert.deepEqual(
    navigation.vehicleSpawns.map(({ vehicleKind }) => vehicleKind),
    ["scooter", "car", "bus"],
  );
  assert.equal(
    new Set(navigation.vehicleSpawns.map(({ vehicleId }) => vehicleId)).size,
    3,
  );
  const bus = navigation.vehicleSpawns.find(
    ({ vehicleKind }) => vehicleKind === "bus",
  );
  assert.ok(
    navigation.roadGraph.edges.some(
      ({ roadFeatureId, widthM }) =>
        roadFeatureId === bus.roadFeatureId && widthM >= 7,
    ),
  );
});
