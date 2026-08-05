const test = require("node:test");
const assert = require("node:assert/strict");

const bounds = [109.1927, 12.239, 109.199, 12.2441];

function polygon(offset = 0) {
  return {
    type: "Polygon",
    coordinates: [
      [
        [109.194 + offset, 12.24],
        [109.1941 + offset, 12.24],
        [109.1941 + offset, 12.2401],
        [109.194 + offset, 12.2401],
        [109.194 + offset, 12.24],
      ],
    ],
  };
}

test("Overture Buildings retains GERS lineage and bounded height evidence", async () => {
  const { normalizeOvertureBuildings, OVERTURE_BUILDING_LIMITS } =
    await import("../src/world/build/overtureBuildings.mjs");
  const world = normalizeOvertureBuildings(
    {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "11111111-1111-4111-8111-111111111111",
          geometry: polygon(),
          properties: {
            names: { primary: "Nhà mẫu" },
            num_floors: 4,
            sources: [
              {
                dataset: "OpenStreetMap",
                record_id: "w42@3",
                update_time: "2026-07-01T00:00:00.000Z",
              },
              {
                dataset: "Microsoft ML Buildings",
                record_id: "ml-42",
                confidence: 0.82,
              },
            ],
          },
        },
        {
          type: "Feature",
          id: "22222222-2222-4222-8222-222222222222",
          geometry: polygon(0.0003),
          properties: { is_underground: true },
        },
      ],
    },
    {
      sourceId: "overture-buildings",
      datasetRelease: "2026-07-22.0",
      bounds,
    },
  );

  assert.equal(world.features.length, 1);
  assert.equal(world.features[0].properties.name, "Nhà mẫu");
  assert.equal(world.features[0].properties.heightM, 12.8);
  assert.equal(
    world.features[0].properties.heightRule,
    "overture-num-floors-3-2m-v1",
  );
  assert.equal(world.features[0].source.datasetRelease, "2026-07-22.0");
  assert.deepEqual(world.upstreamDatasetCounts, {
    "Microsoft ML Buildings": 1,
    OpenStreetMap: 1,
  });
  assert.equal(world.features[0].source.upstreamSources[1].confidence, 0.82);
  assert.equal(Object.isFrozen(world), true);
  assert.equal(OVERTURE_BUILDING_LIMITS.maxFeatures, 50_000);
});

test("OSM-first coverage replacement preserves every unmatched base footprint", async () => {
  const { mergeOvertureBuildingCoverage, normalizeOvertureBuildings } =
    await import("../src/world/build/overtureBuildings.mjs");
  const buildingWorld = normalizeOvertureBuildings(
    {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "11111111-1111-4111-8111-111111111111",
          geometry: polygon(),
          properties: {
            sources: [{ dataset: "OpenStreetMap", record_id: "w42@3" }],
          },
        },
      ],
    },
    {
      sourceId: "overture-buildings",
      datasetRelease: "2026-07-22.0",
      bounds,
    },
  );
  const baseBuilding = (id) => ({
    id: `osm-way-${id}-building`,
    kind: "building",
    source: { featureId: `way/${id}` },
  });
  const merged = mergeOvertureBuildingCoverage(
    {
      attribution: "© OpenStreetMap contributors",
      features: [
        baseBuilding(42),
        baseBuilding(99),
        { id: "road", kind: "road" },
      ],
    },
    buildingWorld,
  );

  assert.equal(merged.counts.building, 2);
  assert.deepEqual(merged.buildingCoverage, {
    ruleId: "overture-osm-first-building-coverage-v1",
    baseBuildingCount: 2,
    supplementalBuildingCount: 1,
    replacedBaseBuildingCount: 1,
    preservedUnmatchedBaseBuildingCount: 1,
    additionalBuildingCount: 0,
    finalBuildingCount: 2,
    unresolvedBaseFeatureIds: ["osm-way-99-building"],
    upstreamDatasetCounts: { OpenStreetMap: 1 },
  });
  assert.ok(merged.features.some(({ id }) => id === "osm-way-99-building"));
  assert.ok(!merged.features.some(({ id }) => id === "osm-way-42-building"));
});

test("Overture Buildings rejects unpinned releases and malformed documents", async () => {
  const { normalizeOvertureBuildings } =
    await import("../src/world/build/overtureBuildings.mjs");
  assert.throws(
    () =>
      normalizeOvertureBuildings(
        { type: "FeatureCollection", features: [] },
        {
          sourceId: "overture-buildings",
          datasetRelease: "latest",
          bounds,
        },
      ),
    { code: "invalid_overture_release" },
  );
  assert.throws(
    () =>
      normalizeOvertureBuildings(
        {},
        {
          sourceId: "overture-buildings",
          datasetRelease: "2026-07-22.0",
          bounds,
        },
      ),
    { code: "invalid_overture_buildings" },
  );
});
