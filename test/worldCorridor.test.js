const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const jobPath = path.join(
  projectRoot,
  "data/world/nha-trang-downtown-v3/jobs/downtown-corridor-preview.json",
);

test(
  "the v3 corridor covers the requested Nha Trang extent in bounded render tiles",
  { timeout: 90_000 },
  async () => {
    const { buildWorldPack, serializeWorldManifest, sha256 } =
      await import("../src/world/build/worldBuilder.mjs");
    const job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
    const pack = buildWorldPack({
      job,
      sourceBytes: fs.readFileSync(path.join(projectRoot, job.source.path)),
      buildingSourceBytes: fs.readFileSync(
        path.join(projectRoot, job.buildingSource.path),
      ),
    });
    const artifacts = new Map(
      pack.manifest.artifacts.map((artifact) => [artifact.id, artifact]),
    );
    const assetFor = (id) => {
      const descriptor = artifacts.get(id);
      return pack.assets.find(
        ({ path: assetPath }) => assetPath === descriptor.url,
      );
    };

    assert.deepEqual(
      pack.manifest.bounds.values,
      [109.179, 12.193, 109.22, 12.263],
    );
    assert.deepEqual(pack.manifest.coverage.normalizedFeatureCounts, {
      place: 1901,
      tree: 184,
      road: 2781,
      building: 30307,
      "green-space": 135,
      water: 17,
      beach: 2,
    });
    assert.deepEqual(pack.manifest.coverage.buildingPresentation, {
      canonicalBuildingCount: 30307,
      placementCount: 30806,
      collisionFootprintRule: "registered-model-xz-bounds-transformed-v1",
    });
    assert.equal(artifacts.has("render-glb"), false);
    const renderArtifacts = [...artifacts.keys()].filter((id) =>
      id.startsWith("render-street-lod0-utm49n-"),
    );
    const buildingPresentationArtifacts = [...artifacts.values()].filter(
      ({ mediaType }) =>
        mediaType === "application/vnd.vincity.building-presentation+json",
    );
    assert.equal(renderArtifacts.length, 114);
    assert.equal(buildingPresentationArtifacts.length, 114);
    assert.equal(pack.manifest.artifacts.length, 235);

    const semantic = JSON.parse(assetFor("semantic-scene").bytes);
    assert.deepEqual(semantic.presentation, {
      canonicalBuildingShells: "replace-streamed-kenney-v1",
      semanticBuildingSample: 4096,
      canonicalBuildingCount: 30307,
      sampleRule: "nearest-to-reviewed-downtown-focus-then-stable-id-v1",
      streamedBuildingOwnershipRule: "geometry-vertex-mean-half-open-tile-v1",
    });
    assert.equal(
      semantic.features.filter(({ kind }) => kind === "building").length,
      4096,
    );

    let collision = JSON.parse(assetFor("collision").bytes);
    assert.equal(collision.schemaVersion, 4);
    assert.equal(
      collision.representation,
      "building-presentation-footprints-grid-v1",
    );
    assert.equal(collision.obstacles.length, 30307);
    assert.equal(collision.presentationPlacementCount, 30806);
    assert.equal(
      collision.obstacles.reduce(
        (count, obstacle) => count + obstacle.footprints.length,
        0,
      ),
      30806,
    );
    assert.ok(Object.keys(collision.cells).length > 1_000);
    assert.equal(
      collision.pedestrianRoadCorridors.representation,
      "pedestrian-centerline-clearance-grid-v1",
    );
    assert.equal(collision.pedestrianRoadCorridors.segmentCount, 12928);

    const navigation = JSON.parse(assetFor("navigation-preview").bytes);
    assert.equal("roadCenterlines" in navigation, false);
    const { createPointRunRoute } = await import("../src/game/pointRun.mjs");
    const cityScaleRoute = createPointRunRoute({
      start: navigation.safeSpawns[0].position,
      target: navigation.roadGraph.nodes.at(-1),
      roadGraph: navigation.roadGraph,
    });
    assert.notEqual(cityScaleRoute.status, "unreachable");
    const {
      createWorldMovementSession,
      isLocalPoseWalkable,
      prepareWorldCollisionDocument,
    } = await import("../src/client/worldMovement.mjs");
    collision = prepareWorldCollisionDocument({
      collision,
      origin: pack.manifest.coordinateSystem.origin,
      navigation,
      expectedBuildingCount:
        pack.manifest.coverage.normalizedFeatureCounts.building,
      expectedPresentationPlacementCount:
        pack.manifest.coverage.buildingPresentation.placementCount,
    });
    assert.ok(collision, "the v4 collision artifact must cross-validate");
    const regressionObstacle = collision.obstacles.find(
      ({ id }) =>
        id === "overture-4920b791-cf74-47ba-b4e2-9041a7eb3831-building",
    );
    assert.equal(regressionObstacle.footprints.length, 2);
    assert.equal(
      isLocalPoseWalkable({ x: -32.7631075, z: -34.5185335 }, collision),
      true,
      "the measured 0.96 m visible gap must admit the 0.84 m player",
    );
    const firstVisiblePart = regressionObstacle.footprints[0];
    const firstVisiblePartCenter = firstVisiblePart
      .slice(0, -1)
      .reduce(
        (center, [x, z]) => ({ x: center.x + x / 4, z: center.z + z / 4 }),
        { x: 0, z: 0 },
      );
    assert.equal(
      isLocalPoseWalkable(firstVisiblePartCenter, collision),
      false,
      "the matching visible model footprint must remain solid",
    );
    const { createWorldVehicleFleetSession } =
      await import("../src/client/worldVehicleFleet.mjs");
    assert.equal(
      createWorldMovementSession({
        manifest: pack.manifest,
        navigation,
        collision,
      }).usedCheckpoint,
      false,
    );
    assert.equal(
      createWorldVehicleFleetSession({
        manifest: pack.manifest,
        navigation,
        collision,
        riderId: "solo-player-v1",
      }).state.vehicles.length,
      3,
    );

    const tileIndex = JSON.parse(assetFor("world-tile-index").bytes);
    assert.equal(tileIndex.schemaVersion, 3);
    assert.equal(tileIndex.tiles.length, 114);
    assert.equal(tileIndex.seamValidation.status, "pass");
    assert.equal(tileIndex.renderTileValidation.status, "pass");
    assert.equal(
      tileIndex.tiles.every(({ products }) => products.length === 1),
      true,
    );
    assert.equal(
      tileIndex.tiles.every(
        ({ products }) =>
          products[0].buildingPresentation?.productKind ===
            "canonical-building-presentation-input" &&
          Number.isSafeInteger(
            products[0].buildingPresentation.canonicalFeatureCount,
          ) &&
          Number.isSafeInteger(products[0].buildingPresentation.placementCount),
      ),
      true,
    );

    const presentationDocuments = buildingPresentationArtifacts.map(({ id }) =>
      JSON.parse(assetFor(id).bytes),
    );
    const placementsById = new Map();
    const coveredFeatureIds = new Set();
    for (const document of presentationDocuments) {
      assert.equal(document.tileId.length > 0, true);
      assert.equal(
        document.placements.length,
        document.placementCount,
        document.tileId,
      );
      for (const placement of document.placements) {
        coveredFeatureIds.add(placement.featureId);
        const previous = placementsById.get(placement.instanceId);
        if (previous) assert.deepEqual(placement, previous);
        else placementsById.set(placement.instanceId, placement);
      }
    }
    assert.equal(coveredFeatureIds.size, 30307);
    assert.equal(placementsById.size, 30806);

    const report = JSON.parse(assetFor("build-report").bytes);
    assert.equal(report.mesh.details.buildingCount, 30307);
    assert.equal(report.renderTiles.tileCount, 114);
    assert.equal(report.quality.buildingCoverage.finalBuildingCount, 30307);
    assert.deepEqual(report.buildingPresentationTiles, {
      generated: true,
      tileCount: 114,
      canonicalBuildingCount: 30307,
      maximumFeaturesPerTile: 1262,
      placementCount: 30806,
      tilePlacementReferenceCount: 32625,
      maximumPlacementsPerTile: 1264,
      minimumUniformScaleM: 0.02,
      lowConfidenceScaleRule: "source-sliver-uniform-prefab-reduction-v1",
      lowConfidenceScaleFeatureIds: [
        "overture-0039b916-7938-413f-9027-7218294498d1-building",
        "overture-04bd7f97-b13d-4820-a840-ebca7e881d5b-building",
        "overture-1fb3f5f9-8ed5-4c1f-9ab4-6242b1626de4-building",
        "overture-2366c374-6d68-4560-b9e9-d7eda0dcd24b-building",
        "overture-30dc401a-05c9-49ac-bc48-794ca3524700-building",
        "overture-9f5ee4c1-8266-462d-bcc2-7d1680e7aebc-building",
        "overture-a500e0a9-2287-4378-9d79-25178435aec7-building",
        "overture-a844281f-8ff8-4cef-a1eb-afb2d8f8375e-building",
        "overture-a99b9723-ff26-45a3-8e92-3e7404db1687-building",
        "overture-b5e0b260-e30b-4635-a63b-258afe7881c2-building",
        "overture-cd9c9203-eac8-4336-853b-07b3c432f065-building",
        "overture-d5c19a3f-4395-4e63-91df-13d80eb0f2be-building",
        "overture-dfa4bcc4-4d47-46b3-83c8-2bac6f56cb34-building",
      ],
      ownershipRule: "geometry-vertex-mean-half-open-tile-v1",
      limitations: [
        "These immutable JSON products drive both streamed building presentation and schema-4 gameplay collision; a tile whose admitted art fails is rejected rather than shown with mismatched canonical shells.",
      ],
    });
    assert.equal(
      semantic.features.some(
        ({ kind, properties }) =>
          kind === "place" && properties.name === "Chợ Đầm",
      ),
      true,
    );
    assert.equal(
      report.quality.streaming.runtimeRenderTileStreamingEnabled,
      true,
    );

    for (const id of [
      "semantic-scene",
      "collision",
      "navigation-preview",
      "world-tile-index",
    ]) {
      assert.ok(artifacts.get(id).bytes < 8 * 1024 * 1024, id);
    }
    assert.equal(
      sha256(serializeWorldManifest(pack.manifest)),
      "9d8c70de3361f3c7f91aaa0dc8bc84b1a05b2ad7fdbbd834d04cc4e1a26b7e6d",
    );
  },
);
