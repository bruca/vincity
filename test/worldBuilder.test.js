const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const jobPath = path.join(
  projectRoot,
  "data/world/nha-trang-core-v1/jobs/downtown-preview.json",
);
const sourcePath = path.join(
  projectRoot,
  "data/world/nha-trang-core-v1/downtown-2026-08-02.overpass.json",
);

function fixtureJob() {
  return JSON.parse(fs.readFileSync(jobPath, "utf8"));
}

function ring(offset = 0) {
  return [
    { lon: 109.196 + offset, lat: 12.24 },
    { lon: 109.1961 + offset, lat: 12.24 },
    { lon: 109.1961 + offset, lat: 12.2401 },
    { lon: 109.196 + offset, lat: 12.2401 },
    { lon: 109.196 + offset, lat: 12.24 },
  ];
}

function parseGlbJson(glb) {
  const jsonLength = glb.readUInt32LE(12);
  return JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
}

function geometryCoordinatePairs(geometry) {
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "Polygon") return geometry.coordinates.flat();
  return geometry.coordinates;
}

function ringDoubleArea(ring) {
  const points = ring.slice(0, -1);
  const [originLongitude, originLatitude] = points[0];
  return points.reduce((area, current, index) => {
    const next = points[(index + 1) % points.length];
    return (
      area +
      (current[0] - originLongitude) * (next[1] - originLatitude) -
      (next[0] - originLongitude) * (current[1] - originLatitude)
    );
  }, 0);
}

test("WGS84 projection creates a stable UTM 49N local frame", async () => {
  const { localizeWgs84, projectBoundsCenter, projectWgs84ToUtm49 } =
    await import("../src/world/build/projection.mjs");
  const projected = projectWgs84ToUtm49({
    longitude: 109.197,
    latitude: 12.24075,
  });
  assert.equal(projected.crs, "EPSG:32649");
  assert.ok(Math.abs(projected.eastingM - 303873.299) < 0.01);
  assert.ok(Math.abs(projected.northingM - 1353829.958) < 0.01);
  const origin = projectBoundsCenter([109.195, 12.239, 109.199, 12.2425]);
  const local = localizeWgs84([109.197, 12.24075], origin);
  assert.ok(Math.abs(local.x) < 0.001);
  assert.ok(Math.abs(local.z) < 0.001);

  assert.throws(() => projectWgs84ToUtm49({ longitude: 0, latitude: 12 }), {
    code: "invalid_coordinate",
  });
  assert.throws(() => projectWgs84ToUtm49({ longitude: 109, latitude: -1 }), {
    code: "invalid_coordinate",
  });
  assert.throws(() => projectBoundsCenter([1, 2]), { code: "invalid_bounds" });
  assert.throws(() => projectBoundsCenter([109, 12, 108, 13]), {
    code: "invalid_bounds",
  });
});

test("OSM normalization retains geography and labels inference honestly", async () => {
  const { normalizeOsmSnapshot, OSM_NORMALIZER_LIMITS } =
    await import("../src/world/build/osmSnapshot.mjs");
  const snapshot = {
    osm3s: { timestamp_osm_base: "2026-08-02T00:00:00Z" },
    elements: [
      {
        type: "node",
        id: 1,
        lon: 109.196,
        lat: 12.24,
        tags: { natural: "tree" },
      },
      {
        type: "node",
        id: 2,
        lon: 109.1961,
        lat: 12.2401,
        tags: {
          amenity: "cafe",
          "name:vi": "Cà phê Mẫu",
          "name:en": "Sample Cafe",
        },
      },
      {
        type: "way",
        id: 3,
        geometry: ring(),
        tags: {
          building: "yes",
          height: "12 m",
          "roof:shape": "flat",
          "addr:housenumber": " 42 ",
          "addr:street": "Đường Mẫu",
          amenity: "restaurant",
          name: "Nhà hàng",
        },
      },
      {
        type: "way",
        id: 4,
        geometry: ring(0.0002),
        tags: { building: "apartments", "building:levels": "4" },
      },
      {
        type: "way",
        id: 5,
        geometry: ring(0.0004),
        tags: { building: "hotel", tourism: "hotel" },
      },
      { type: "way", id: 6, geometry: ring(0.0006), tags: { building: "yes" } },
      {
        type: "way",
        id: 7,
        geometry: ring(0.0008),
        tags: { natural: "water", name: "Hồ" },
      },
      { type: "way", id: 8, geometry: ring(0.001), tags: { leisure: "park" } },
      {
        type: "way",
        id: 9,
        geometry: ring(0.0012),
        tags: { landuse: "forest" },
      },
      {
        type: "way",
        id: 10,
        geometry: ring(0.0014),
        tags: { natural: "scrub" },
      },
      {
        type: "way",
        id: 11,
        geometry: ring(0.0016),
        tags: { waterway: "riverbank" },
      },
      {
        type: "way",
        id: 12,
        geometry: ring(0.0018),
        tags: { highway: "primary", width: "7.5", name: "Đường A" },
      },
      {
        type: "way",
        id: 13,
        geometry: ring(0.002),
        tags: { highway: "service", lanes: "2" },
      },
      {
        type: "way",
        id: 14,
        geometry: ring(0.0022),
        tags: { highway: "footway" },
      },
      {
        type: "way",
        id: 15,
        geometry: ring(0.0024),
        tags: { highway: "mystery" },
      },
      {
        type: "way",
        id: 16,
        geometry: ring(0.0026),
        tags: { shop: "mall", name: "Khu mua sắm" },
      },
      {
        type: "relation",
        id: 17,
        geometries: [ring(0.0027), ring(0.0029)],
        tags: {
          type: "multipolygon",
          building: "yes",
          shop: "mall",
          name: "Chợ Đầm",
          "name:en": "Đầm Market",
        },
      },
      { type: "node", id: 18, lon: null, lat: 12, tags: { amenity: "cafe" } },
      {
        type: "way",
        id: 19,
        geometry: ring(0.0028),
        tags: { natural: "beach", surface: "sand", name: "Bãi biển" },
      },
    ],
  };
  const world = normalizeOsmSnapshot(snapshot, { sourceId: "fixture-osm" });
  assert.equal(world.sourceTimestamp, "2026-08-02T00:00:00Z");
  assert.equal(world.counts.building, 6);
  assert.equal(world.counts.road, 4);
  assert.equal(world.counts.water, 2);
  assert.equal(world.counts["green-space"], 3);
  assert.equal(world.counts.beach, 1);
  assert.equal(world.counts.tree, 1);
  assert.equal(world.counts.place, 5);
  assert.ok(Object.isFrozen(world));
  assert.deepEqual(
    world.features
      .filter(({ kind }) => kind === "building")
      .map(({ properties }) => [properties.heightM, properties.heightRule]),
    [
      [9.6, "building-default-3-levels-v1"],
      [9.6, "building-default-3-levels-v1"],
      [12, "osm-height"],
      [12.8, "building-levels-3-2m-v1"],
      [19.2, "hotel-default-6-levels-v1"],
      [9.6, "building-default-3-levels-v1"],
    ],
  );
  const sourcedBuilding = world.features.find(
    ({ id }) => id === "osm-way-3-building",
  );
  assert.equal(sourcedBuilding.properties.roofShape, "flat");
  assert.deepEqual(sourcedBuilding.properties.address, {
    houseNumber: "42",
    street: "Đường Mẫu",
  });
  assert.equal(sourcedBuilding.properties.buildingLevels, null);
  const levelDerivedBuilding = world.features.find(
    ({ id }) => id === "osm-way-4-building",
  );
  assert.equal(levelDerivedBuilding.properties.buildingLevels, 4);
  assert.equal(
    levelDerivedBuilding.properties.buildingLevelsRule,
    "osm-building-levels",
  );
  assert.deepEqual(
    world.features
      .filter(({ kind }) => kind === "road")
      .map(({ properties }) => [properties.widthM, properties.widthRule]),
    [
      [7.5, "osm-width"],
      [6.4, "lane-width-3-2m-v1"],
      [2, "road-class-width-v1"],
      [3.5, "road-class-width-v1"],
    ],
  );
  const cafe = world.features.find(({ id }) => id === "osm-node-2-place");
  assert.equal(cafe.properties.name, "Cà phê Mẫu");
  assert.equal(cafe.properties.nameEn, "Sample Cafe");
  assert.deepEqual(cafe.geometry.coordinates, [109.1961, 12.2401]);
  const mall = world.features.find(({ id }) => id === "osm-way-16-place");
  assert.equal(mall.properties.category, "shop:mall");
  const relationBuilding = world.features.find(
    ({ id }) => id === "osm-relation-17-building-part-1",
  );
  assert.equal(relationBuilding.properties.name, "Chợ Đầm");
  assert.equal(relationBuilding.properties.nameEn, "Đầm Market");
  assert.equal(relationBuilding.source.featureId, "relation/17");
  assert.equal(
    world.features.some(({ id }) => id === "osm-relation-17-building-part-2"),
    true,
  );
  assert.equal(
    world.features.some(({ id }) => id === "osm-relation-17-place"),
    true,
  );
  assert.equal(OSM_NORMALIZER_LIMITS.maxSourceElements, 50_000);

  const clipped = normalizeOsmSnapshot(
    {
      elements: [
        {
          type: "way",
          id: 99,
          tags: { highway: "primary" },
          geometry: [
            { lon: 109.194, lat: 12.24 },
            { lon: 109.196, lat: 12.24 },
            { lon: 109.2, lat: 12.24 },
          ],
        },
        {
          type: "way",
          id: 100,
          tags: { highway: "service" },
          geometry: [
            { lon: 109.19, lat: 12.23 },
            { lon: 109.19, lat: 12.24 },
          ],
        },
      ],
    },
    {
      sourceId: "fixture-osm",
      bounds: [109.195, 12.239, 109.199, 12.2425],
    },
  );
  assert.equal(clipped.features.length, 1);
  assert.deepEqual(clipped.features[0].geometry.coordinates, [
    [109.195, 12.24],
    [109.196, 12.24],
    [109.199, 12.24],
  ]);

  assert.throws(() => normalizeOsmSnapshot(null, { sourceId: "fixture-osm" }), {
    code: "invalid_osm_snapshot",
  });
  assert.throws(() => normalizeOsmSnapshot({}, { sourceId: "fixture-osm" }), {
    code: "invalid_osm_snapshot",
  });
  assert.throws(
    () =>
      normalizeOsmSnapshot(
        { elements: Array(OSM_NORMALIZER_LIMITS.maxSourceElements + 1) },
        { sourceId: "fixture-osm" },
      ),
    { code: "source_budget_exceeded" },
  );
});

test("OSM normalization clips every bounded geometry and excludes degenerate results", async () => {
  const { normalizeOsmSnapshot } =
    await import("../src/world/build/osmSnapshot.mjs");
  const bounds = [1, 1, 3, 3];
  const closedRectangle = (minLon, minLat, maxLon, maxLat) => [
    { lon: minLon, lat: minLat },
    { lon: maxLon, lat: minLat },
    { lon: maxLon, lat: maxLat },
    { lon: minLon, lat: maxLat },
    { lon: minLon, lat: minLat },
  ];
  const snapshot = {
    elements: [
      {
        type: "node",
        id: 1,
        lon: 0.5,
        lat: 2,
        tags: { natural: "tree", amenity: "cafe" },
      },
      {
        type: "node",
        id: 2,
        lon: 1,
        lat: 1,
        tags: { natural: "tree" },
      },
      {
        type: "node",
        id: 3,
        lon: 2,
        lat: 2,
        tags: { amenity: "cafe", name: "Trong ranh giới" },
      },
      {
        type: "way",
        id: 10,
        geometry: closedRectangle(0, 0, 2, 2),
        tags: { building: "yes" },
      },
      {
        type: "way",
        id: 11,
        geometry: closedRectangle(4, 4, 5, 5),
        tags: { building: "yes" },
      },
      {
        type: "way",
        id: 12,
        geometry: closedRectangle(0, 1.5, 1, 2.5),
        tags: { building: "yes" },
      },
      {
        type: "way",
        id: 13,
        geometry: closedRectangle(0, 0, 4, 4),
        tags: { leisure: "park" },
      },
      {
        type: "way",
        id: 14,
        geometry: closedRectangle(2, 2, 4, 4),
        tags: { natural: "water" },
      },
      {
        type: "way",
        id: 15,
        geometry: [
          { lon: 0, lat: 2 },
          { lon: 4, lat: 2 },
        ],
        tags: { highway: "residential" },
      },
      {
        type: "way",
        id: 16,
        geometry: closedRectangle(4, 1, 5, 2),
        tags: { shop: "bakery" },
      },
    ],
  };

  const first = normalizeOsmSnapshot(snapshot, {
    sourceId: "fixture-osm",
    bounds,
  });
  const second = normalizeOsmSnapshot(snapshot, {
    sourceId: "fixture-osm",
    bounds,
  });
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.features.map(({ id }) => id),
    [
      "osm-node-2-tree",
      "osm-node-3-place",
      "osm-way-10-building",
      "osm-way-13-green-space",
      "osm-way-14-water",
      "osm-way-15-road",
    ],
  );
  assert.equal(
    first.features.some(({ id }) => id === "osm-way-12-building"),
    false,
  );
  assert.deepEqual(
    first.features.find(({ id }) => id === "osm-way-10-building").geometry
      .coordinates[0],
    [
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 2],
      [1, 1],
    ],
  );
  assert.deepEqual(
    first.features
      .filter(({ geometry }) => geometry.type === "Polygon")
      .map(
        ({ geometry }) => Math.abs(ringDoubleArea(geometry.coordinates[0])) / 2,
      ),
    [1, 4, 1],
  );
  assert.deepEqual(
    first.features.find(({ id }) => id === "osm-way-15-road").geometry
      .coordinates,
    [
      [1, 2],
      [3, 2],
    ],
  );

  for (const feature of first.features) {
    assert.equal(feature.source.registrySourceId, "fixture-osm");
    for (const [longitude, latitude] of geometryCoordinatePairs(
      feature.geometry,
    )) {
      assert.ok(longitude >= bounds[0] && longitude <= bounds[2]);
      assert.ok(latitude >= bounds[1] && latitude <= bounds[3]);
    }
    if (feature.geometry.type === "Polygon") {
      const featureRing = feature.geometry.coordinates[0];
      assert.deepEqual(featureRing[0], featureRing.at(-1));
      assert.ok(featureRing.length >= 4);
      assert.notEqual(ringDoubleArea(featureRing), 0);
    }
  }
  assert.equal(
    first.features.find(({ id }) => id === "osm-way-10-building").source
      .featureId,
    "way/10",
  );

  for (const invalidBounds of [
    [1, 2],
    [3, 1, 1, 3],
    [-181, 1, 3, 3],
    [1, -91, 3, 3],
    [1, 1, Number.NaN, 3],
  ]) {
    assert.throws(
      () =>
        normalizeOsmSnapshot(snapshot, {
          sourceId: "fixture-osm",
          bounds: invalidBounds,
        }),
      { code: "invalid_osm_bounds" },
    );
  }
});

test("OSM normalization preserves capped source dimension evidence", async () => {
  const { normalizeOsmSnapshot, OSM_NORMALIZER_LIMITS } =
    await import("../src/world/build/osmSnapshot.mjs");
  const world = normalizeOsmSnapshot(
    {
      elements: [
        {
          type: "way",
          id: 201,
          geometry: ring(),
          tags: { building: "yes", height: "240", "building:levels": "8" },
        },
        {
          type: "way",
          id: 202,
          geometry: ring(0.0002),
          tags: { building: "yes", "building:levels": "300" },
        },
      ],
    },
    { sourceId: "fixture-osm" },
  );
  const heightCapped = world.features.find(
    ({ id }) => id === "osm-way-201-building",
  ).properties;
  assert.equal(heightCapped.sourceHeightM, 240);
  assert.equal(heightCapped.heightM, 180);
  assert.equal(heightCapped.heightRule, "osm-height-capped-180m");
  assert.equal(heightCapped.sourceBuildingLevels, 8);
  assert.equal(heightCapped.buildingLevels, 8);
  assert.equal(heightCapped.buildingLevelsRule, "osm-building-levels");

  const levelsCapped = world.features.find(
    ({ id }) => id === "osm-way-202-building",
  ).properties;
  assert.equal(levelsCapped.sourceBuildingLevels, 300);
  assert.equal(levelsCapped.buildingLevels, 256);
  assert.equal(
    levelsCapped.buildingLevelsRule,
    "osm-building-levels-capped-256",
  );
  assert.equal(levelsCapped.heightM, 180);
  assert.equal(levelsCapped.heightRule, "building-levels-3-2m-capped-180m-v1");
  assert.equal(OSM_NORMALIZER_LIMITS.maxBuildingHeightM, 180);
  assert.equal(OSM_NORMALIZER_LIMITS.maxBuildingLevels, 256);
});

test("world quality counts capped OSM dimensions as sourced subsets", async () => {
  const { buildWorldPack, sha256 } =
    await import("../src/world/build/worldBuilder.mjs");
  const sourceBytes = Buffer.from(
    JSON.stringify({
      osm3s: { timestamp_osm_base: "2026-08-03T00:00:00Z" },
      elements: [
        {
          type: "way",
          id: 301,
          geometry: ring(),
          tags: { building: "yes", height: "240" },
        },
        {
          type: "way",
          id: 302,
          geometry: ring(0.0002),
          tags: { building: "yes", "building:levels": "300" },
        },
        {
          type: "way",
          id: 303,
          geometry: ring(0.0004),
          tags: { building: "yes" },
        },
      ],
    }),
  );
  const job = fixtureJob();
  job.source = {
    ...job.source,
    bytes: sourceBytes.length,
    sha256: sha256(sourceBytes),
  };
  const pack = buildWorldPack({ job, sourceBytes });
  const report = JSON.parse(
    pack.assets.find(({ extension }) => extension === "report.json").bytes,
  );
  assert.deepEqual(
    {
      features: report.quality.buildings.features,
      sourcedHeights: report.quality.buildings.sourcedHeights,
      cappedSourcedHeights: report.quality.buildings.cappedSourcedHeights,
      inferredHeights: report.quality.buildings.inferredHeights,
      sourcedLevelCounts: report.quality.buildings.sourcedLevelCounts,
      cappedSourcedLevelCounts:
        report.quality.buildings.cappedSourcedLevelCounts,
      cappedLevelDerivedHeights:
        report.quality.buildings.cappedLevelDerivedHeights,
      dimensionLimits: report.quality.buildings.dimensionLimits,
    },
    {
      features: 3,
      sourcedHeights: 1,
      cappedSourcedHeights: 1,
      inferredHeights: 2,
      sourcedLevelCounts: 1,
      cappedSourcedLevelCounts: 1,
      cappedLevelDerivedHeights: 1,
      dimensionLimits: { heightM: 180, sourceLevels: 256 },
    },
  );
});

test("the checked-in OSM baseline stays deterministic and inside its WGS84 bounds", async () => {
  const { normalizeOsmSnapshot } =
    await import("../src/world/build/osmSnapshot.mjs");
  const job = fixtureJob();
  const snapshot = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  const first = normalizeOsmSnapshot(snapshot, {
    sourceId: job.source.registrySourceId,
    bounds: job.bounds,
  });
  const second = normalizeOsmSnapshot(snapshot, {
    sourceId: job.source.registrySourceId,
    bounds: job.bounds,
  });

  assert.deepEqual(first, second);
  assert.deepEqual(first.counts, {
    place: 42,
    road: 40,
    building: 17,
    "green-space": 3,
    beach: 1,
  });
  for (const feature of first.features) {
    for (const [longitude, latitude] of geometryCoordinatePairs(
      feature.geometry,
    )) {
      assert.ok(longitude >= job.bounds[0] && longitude <= job.bounds[2]);
      assert.ok(latitude >= job.bounds[1] && latitude <= job.bounds[3]);
    }
  }
});

test("world build jobs reject unsafe, oversized, and unregistered inputs", async () => {
  const { defineWorldBuildJob } =
    await import("../src/world/build/worldBuilder.mjs");
  const valid = fixtureJob();
  assert.equal(defineWorldBuildJob(valid).mode, "preview");
  const cases = [
    [{ ...valid, surprise: true }, "invalid_world_build_job"],
    [{ ...valid, schemaVersion: 4 }, "unsupported_world_build_schema"],
    [{ ...valid, mode: "production" }, "invalid_world_build_mode"],
    [{ ...valid, bounds: [1, 2] }, "invalid_world_build_bounds"],
    [
      { ...valid, bounds: [109.2, 12.2, 109.1, 12.3] },
      "invalid_world_build_bounds",
    ],
    [
      { ...valid, bounds: [109.18, 12.22, 109.22, 12.26] },
      "world_build_area_exceeded",
    ],
    [
      { ...valid, source: { ...valid.source, extra: true } },
      "invalid_world_build_job",
    ],
    [
      { ...valid, source: { ...valid.source, path: "../secret" } },
      "unsafe_source_path",
    ],
    [
      { ...valid, source: { ...valid.source, sha256: "bad" } },
      "invalid_source_digest",
    ],
    [
      { ...valid, source: { ...valid.source, bytes: 0 } },
      "invalid_source_size",
    ],
    [
      { ...valid, source: { ...valid.source, license: "unknown" } },
      "unapproved_source_terms",
    ],
    [
      { ...valid, source: { ...valid.source, acquiredAt: "today" } },
      "invalid_source_time",
    ],
    [
      { ...valid, recipe: { ...valid.recipe, extra: true } },
      "invalid_world_build_job",
    ],
    [
      {
        ...valid,
        recipe: { ...valid.recipe, id: "unknown-world-massing" },
      },
      "unsupported_world_build_recipe",
    ],
  ];
  for (const [candidate, code] of cases) {
    assert.throws(() => defineWorldBuildJob(candidate), { code });
  }
});

test("world builder entrypoint rejects source provenance that differs from the registry", async (t) => {
  const { run } = require("../scripts/build-world");
  const job = fixtureJob();
  job.source.path = "data/world/nha-trang-core-v1/unregistered.json";
  const invalidJobPath = path.join(
    path.dirname(jobPath),
    `.registry-link-test-${process.pid}.json`,
  );
  fs.writeFileSync(invalidJobPath, `${JSON.stringify(job)}\n`, { flag: "wx" });
  t.after(() => fs.rmSync(invalidJobPath, { force: true }));

  await assert.rejects(run(invalidJobPath), /approved registry record: path/);
});

test("city-scale collision indexes presentation parts and deduplicated pedestrian metadata", async () => {
  const { createCityScaleCollisionDocument } =
    await import("../src/world/build/worldBuilder.mjs");
  const origin = {
    crs: "EPSG:32649",
    eastingM: 303_000,
    northingM: 1_353_000,
    elevationM: 0,
  };
  const buildingCollisionFootprints = [
    {
      id: "building-z",
      footprints: [
        [
          { x: -4, z: -2 },
          { x: -1, z: -2 },
          { x: -1, z: 2 },
          { x: -4, z: 2 },
          { x: -4, z: -2 },
        ],
        [
          { x: 1, z: -2 },
          { x: 4, z: -2 },
          { x: 4, z: 2 },
          { x: 1, z: 2 },
          { x: 1, z: -2 },
        ],
      ],
    },
    {
      id: "building-a",
      footprints: [
        [
          { x: 130, z: -2 },
          { x: 134, z: -2 },
          { x: 134, z: 2 },
          { x: 130, z: 2 },
          { x: 130, z: -2 },
        ],
      ],
    },
  ];
  const nodes = [
    { id: "road-node-west", x: -10, z: 0 },
    { id: "road-node-east", x: 10, z: 0 },
  ];
  const pedestrianEdge = {
    id: "road-edge-z",
    from: "road-node-west",
    to: "road-node-east",
    widthM: 6,
    access: { pedestrian: true, vehicle: true },
  };
  const roadGraph = {
    nodes,
    edges: [
      pedestrianEdge,
      {
        ...pedestrianEdge,
        id: "road-edge-a",
        from: pedestrianEdge.to,
        to: pedestrianEdge.from,
      },
      {
        ...pedestrianEdge,
        id: "road-edge-motorway",
        widthM: 14,
        access: { pedestrian: false, vehicle: true },
      },
    ],
  };
  const first = createCityScaleCollisionDocument(
    [...buildingCollisionFootprints].reverse(),
    origin,
    { nodes: [...nodes].reverse(), edges: [...roadGraph.edges].reverse() },
  );
  const second = createCityScaleCollisionDocument(
    buildingCollisionFootprints,
    origin,
    roadGraph,
  );

  assert.deepEqual(first, second);
  assert.equal(first.schemaVersion, 4);
  assert.equal(
    first.representation,
    "building-presentation-footprints-grid-v1",
  );
  assert.equal(first.presentationPlacementCount, 3);
  assert.equal(
    first.presentationCollisionRule,
    "registered-model-xz-bounds-transformed-v1",
  );
  assert.equal(first.cellSizeM, 128);
  assert.equal(first.coordinatePrecisionM, 0.01);
  assert.equal(first.coordinatePrecisionRule, "decimal-to-fixed-2-v1");
  assert.deepEqual(
    first.obstacles.map(({ id }) => id),
    ["building-a", "building-z"],
  );
  assert.deepEqual(first.obstacles[0], {
    id: "building-a",
    bounds: [130, -2, 134, 2],
    footprints: buildingCollisionFootprints[1].footprints.map((footprint) =>
      footprint.map(({ x, z }) => [x, z]),
    ),
  });
  assert.deepEqual(first.obstacles[1], {
    id: "building-z",
    bounds: [-4, -2, 4, 2],
    footprints: buildingCollisionFootprints[0].footprints.map((footprint) =>
      footprint.map(({ x, z }) => [x, z]),
    ),
  });
  assert.deepEqual(first.cells["1:-1"], [0]);
  assert.deepEqual(first.cells["1:0"], [0]);
  assert.deepEqual(first.cells["-1:-1"], [1]);
  assert.equal(
    Object.values(first.cells)
      .flat()
      .every((index) => Number.isSafeInteger(index)),
    true,
  );

  assert.equal(
    first.pedestrianRoadCorridors.representation,
    "pedestrian-centerline-clearance-grid-v1",
  );
  assert.equal(first.pedestrianRoadCorridors.segmentCount, 1);
  const corridorEntries = Object.values(
    first.pedestrianRoadCorridors.cells,
  ).flat();
  assert.ok(corridorEntries.length > 0);
  for (const entry of corridorEntries) {
    assert.deepEqual(entry, [-10, 0, 10, 0, 3]);
  }
});

test("the checked-in Nha Trang snapshot deterministically produces textured GLB and game data", async () => {
  const { buildWorldPack, serializeWorldManifest, sha256 } =
    await import("../src/world/build/worldBuilder.mjs");
  const job = fixtureJob();
  const sourceBytes = fs.readFileSync(sourcePath);
  const first = buildWorldPack({ job, sourceBytes });
  const second = buildWorldPack({ job, sourceBytes });
  assert.equal(first.manifest.status, "preview");
  const renderTileArtifacts = first.manifest.artifacts.filter(({ id }) =>
    id.startsWith("render-street-lod0-utm49n-"),
  );
  assert.equal(renderTileArtifacts.length, 12);
  assert.equal(first.manifest.artifacts.length, 8 + renderTileArtifacts.length);
  assert.match(first.manifest.sourceRegistryUrl, /\.sources\.json$/);
  assert.match(first.manifest.attributionUrl, /\.attribution\.txt$/);
  assert.deepEqual(
    first.manifest.artifacts.map(({ digest }) => digest),
    second.manifest.artifacts.map(({ digest }) => digest),
  );
  const glb = first.assets.find(({ extension }) => extension === "glb").bytes;
  const secondGlb = second.assets.find(
    ({ extension }) => extension === "glb",
  ).bytes;
  assert.equal(glb.readUInt32LE(0), 0x46546c67);
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  assert.deepEqual(glb, secondGlb);
  assert.ok(glb.length < 2_000_000);
  assert.ok(glb.includes(Buffer.from("image/png")));
  assert.equal(glb.includes(Buffer.from("Trần Phú")), false);
  assert.equal(glb.includes(Buffer.from("Tháp Trầm Hương")), false);
  const gltf = parseGlbJson(glb);
  assert.equal(gltf.asset.generator, "Vincity world-builder 2.0.0");
  assert.deepEqual(gltf.extras.artRecipe, {
    id: "vincity-coastal-streetscape",
    version: "2.0.0",
    generator: "deterministic-procedural",
  });
  assert.deepEqual(gltf.extras.buildRecipe, job.recipe);
  assert.match(gltf.extras.artTruthBoundary, /Generic procedural detail/);
  const materialNames = gltf.materials.map(({ name }) => name);
  for (const material of [
    "asphalt",
    "sidewalk",
    "roadMarking",
    "storefront",
    "roofTerracotta",
    "green",
    "treeFoliage",
    "streetMetal",
  ]) {
    assert.ok(materialNames.includes(material), `${material} should be used`);
  }
  const reportAsset = first.assets.find(
    ({ extension }) => extension === "report.json",
  );
  const report = JSON.parse(reportAsset.bytes);
  assert.equal(report.mesh.artRecipe.version, "2.0.0");
  assert.deepEqual(report.mesh.buildRecipe, job.recipe);
  assert.equal(report.mesh.details.buildingCount, 17);
  assert.equal(report.mesh.details.roadCount, 40);
  assert.ok(report.mesh.details.parapetSegmentCount > 100);
  assert.ok(report.mesh.details.sidewalkSegmentCount > 100);
  assert.ok(report.mesh.details.roadMarkingCount > 50);
  assert.ok(report.mesh.details.streetlightCount > 10);
  assert.ok(report.mesh.details.proceduralTreeCount > 5);
  assert.equal(report.mesh.details.placeBeaconCount, 42);
  assert.equal(
    Object.values(report.mesh.details.buildingArchetypes).reduce(
      (total, count) => total + count,
      0,
    ),
    17,
  );
  assert.ok(report.mesh.vertexCount < 25_000);
  const semanticAsset = first.assets.find(
    ({ extension }) => extension === "scene.json",
  );
  const semantic = JSON.parse(semanticAsset.bytes);
  const collision = JSON.parse(
    first.assets.find(({ extension }) => extension === "collision.json").bytes,
  );
  assert.equal(collision.schemaVersion, 1);
  assert.equal("representation" in collision, false);
  assert.equal(
    semantic.features.filter(({ kind }) => kind === "building").length,
    17,
  );
  for (const building of semantic.features.filter(
    ({ kind }) => kind === "building",
  )) {
    assert.equal(building.mockProfile.schemaVersion, 1);
    assert.equal(
      building.mockProfile.massing.footprintBasis,
      "source-projected-footprint",
    );
    assert.ok(building.mockProfile.massing.footprintAreaM2 > 0);
    assert.equal(
      building.mockProfile.interior.status,
      "unverified-procedural-mock",
    );
    assert.ok(Array.isArray(building.mockProfile.placeAnchors));
    assert.equal(building.visualProfile.schemaVersion, 1);
    assert.equal(building.visualProfile.metricContract.metresPerRenderUnit, 1);
    assert.equal(building.visualProfile.metricContract.horizontalScale, 1);
    assert.equal(building.visualProfile.metricContract.verticalScale, 1);
    assert.equal(
      building.visualProfile.metricContract.canonicalFootprintMutation,
      false,
    );
    assert.equal(
      building.visualProfile.metricContract.canonicalHeightMutation,
      false,
    );
  }
  assert.ok(
    semantic.features
      .filter(({ kind }) => kind === "building")
      .some(({ mockProfile }) => mockProfile.placeAnchors.length > 0),
  );
  assert.ok(
    semantic.features.some(({ properties }) => properties.name === "Trần Phú"),
  );
  assert.ok(
    semantic.features.some(
      ({ properties }) => properties.name === "Tháp Trầm Hương",
    ),
  );
  for (const road of semantic.features.filter(({ kind }) => kind === "road")) {
    for (const point of road.localGeometry) {
      assert.ok(Math.abs(point.x) < 220);
      assert.ok(Math.abs(point.z) < 196);
    }
  }
  const tileIndex = JSON.parse(
    first.assets.find(({ extension }) => extension === "tiles.json").bytes,
  );
  assert.equal(tileIndex.schemaVersion, 2);
  assert.equal(tileIndex.productKind, "world-tile-index");
  assert.equal(tileIndex.seamValidation.status, "pass");
  assert.equal(tileIndex.renderTileValidation.status, "pass");
  assert.equal(tileIndex.renderTileValidation.boundsFailures, 0);
  assert.equal(tileIndex.renderTileValidation.seamSignatureFailures, 0);
  assert.ok(tileIndex.renderTileValidation.seamsWithNonGroundGeometry > 0);
  assert.ok(tileIndex.renderTileValidation.nonGroundSeamSignatureChecks > 0);
  assert.equal(
    tileIndex.renderTileValidation.nonGroundSeamSignatureFailures,
    0,
  );
  assert.ok(
    tileIndex.renderTileValidation.nonGroundMaterials.includes("asphalt"),
  );
  assert.ok(
    tileIndex.renderTileValidation.nonGroundMaterials.includes("sidewalk"),
  );
  assert.ok(tileIndex.counts.tiles > 1);
  assert.ok(tileIndex.counts.boundaryPortals > 0);
  assert.equal(
    tileIndex.lods.find(({ id }) => id === "street-lod0").availability,
    "partially-generated-preview",
  );
  assert.equal(
    tileIndex.lods
      .filter(({ id }) => id !== "street-lod0")
      .every(({ availability }) => availability === "indexed-not-generated"),
    true,
  );
  const artifactById = new Map(
    first.manifest.artifacts.map((entry) => [entry.id, entry]),
  );
  for (const tile of tileIndex.tiles) {
    assert.equal(tile.products.length, 1);
    const product = tile.products[0];
    assert.deepEqual(Object.keys(product).sort(), [
      "artifactId",
      "estimatedDecodedBytes",
      "estimatedGpuBytes",
      "localOrigin",
      "lodId",
      "productKey",
      "role",
    ]);
    assert.equal(product.productKey, "render-street-lod0");
    assert.equal(product.role, "render");
    assert.equal(product.lodId, "street-lod0");
    assert.ok(artifactById.has(product.artifactId));
    assert.deepEqual(product.localOrigin, {
      crs: "EPSG:32649",
      eastingM: (tile.bounds.minEastingM + tile.bounds.maxEastingM) / 2,
      northingM: (tile.bounds.minNorthingM + tile.bounds.maxNorthingM) / 2,
      elevationM: 0,
    });
    assert.ok(product.estimatedDecodedBytes > 0);
    assert.ok(product.estimatedGpuBytes > 0);
    const tileGlb = first.assets.find(
      ({ path }) => path === artifactById.get(product.artifactId).url,
    ).bytes;
    const tileGltf = parseGlbJson(tileGlb);
    assert.equal(tileGltf.extras.tileId, tile.id);
    assert.equal(tileGltf.extras.lodId, "street-lod0");
    assert.equal(
      tileGltf.extras.coordinateSystem,
      "tile-anchor-local right-handed metres; X=east, Y=up, -Z=north",
    );
    assert.deepEqual(tileGltf.extras.origin, product.localOrigin);
    for (const primitive of tileGltf.meshes[0].primitives) {
      const position = tileGltf.accessors[primitive.attributes.POSITION];
      assert.ok(position.min[0] >= -64.001);
      assert.ok(position.max[0] <= 64.001);
      assert.ok(position.min[2] >= -64.001);
      assert.ok(position.max[2] <= 64.001);
    }
  }
  const reportStreaming = report.quality.streaming;
  assert.equal(reportStreaming.renderTileArtifactsGenerated, true);
  assert.equal(reportStreaming.renderStreetLod0Generated, true);
  assert.equal(reportStreaming.collisionTileArtifactsGenerated, false);
  assert.equal(reportStreaming.navigationTileArtifactsGenerated, false);
  assert.equal(reportStreaming.runtimeRenderTileStreamingEnabled, true);
  assert.equal(reportStreaming.runtimeCollisionStreamingEnabled, false);
  assert.equal(reportStreaming.runtimeNavigationStreamingEnabled, false);
  assert.equal(report.renderTiles.tileCount, tileIndex.tiles.length);
  assert.equal(report.renderTiles.validation.status, "pass");
  assert.match(
    report.renderTiles.limitations.join(" "),
    /separate client responsibilities/,
  );
  const manifestBytes = serializeWorldManifest(first.manifest);
  assert.match(sha256(manifestBytes), /^[a-f0-9]{64}$/);

  assert.throws(() => buildWorldPack({ job, sourceBytes: "not-a-buffer" }), {
    code: "invalid_source_bytes",
  });
  assert.throws(() => buildWorldPack({ job, sourceBytes: Buffer.from("{}") }), {
    code: "source_integrity_failed",
  });
  const invalidJson = Buffer.alloc(job.source.bytes, 0x20);
  const matchingJob = {
    ...job,
    source: { ...job.source, sha256: sha256(invalidJson) },
  };
  assert.throws(
    () => buildWorldPack({ job: matchingJob, sourceBytes: invalidJson }),
    { code: "invalid_source_json" },
  );
});

test("the v2 expansion uses a flat compact diorama without changing canonical world data", async () => {
  const { buildWorldPack } =
    await import("../src/world/build/worldBuilder.mjs");
  const v2JobPath = path.join(
    projectRoot,
    "data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json",
  );
  const job = JSON.parse(fs.readFileSync(v2JobPath, "utf8"));
  const pack = buildWorldPack({
    job,
    sourceBytes: fs.readFileSync(path.join(projectRoot, job.source.path)),
    buildingSourceBytes: fs.readFileSync(
      path.join(projectRoot, job.buildingSource.path),
    ),
  });
  assert.deepEqual(job.recipe, {
    id: "compact-city-diorama",
    version: "1.0.0",
    seed: "nha-trang-downtown-northwest-diorama-v1",
  });
  assert.deepEqual(pack.manifest.recipe, job.recipe);

  const semantic = JSON.parse(
    pack.assets.find(({ extension }) => extension === "scene.json").bytes,
  );
  const collision = JSON.parse(
    pack.assets.find(({ extension }) => extension === "collision.json").bytes,
  );
  assert.equal(collision.schemaVersion, 1);
  assert.equal("representation" in collision, false);
  const buildings = semantic.features.filter(({ kind }) => kind === "building");
  assert.equal(buildings.length, 392);
  assert.equal(
    buildings.filter(
      ({ properties }) =>
        properties.buildingLevelsRule === "overture-num-floors",
    ).length,
    32,
  );
  assert.equal(
    buildings.every(
      ({ source }) =>
        source.registrySourceId === "overture-buildings" &&
        source.datasetRelease === "2026-07-22.0" &&
        Array.isArray(source.upstreamSources),
    ),
    true,
  );
  assert.equal(
    buildings.every(
      ({ visualProfile }) =>
        visualProfile.styleFamily === "compact-low-poly-city-diorama" &&
        visualProfile.presentationProfile === "flat-diorama" &&
        visualProfile.facade.modeledWindows ===
          (visualProfile.formArchetype !== "canopy") &&
        visualProfile.metricContract.metresPerRenderUnit === 1 &&
        visualProfile.metricContract.horizontalScale === 1 &&
        visualProfile.metricContract.verticalScale === 1 &&
        visualProfile.metricContract.canonicalFootprintMutation === false &&
        visualProfile.metricContract.canonicalHeightMutation === false,
    ),
    true,
  );

  const report = JSON.parse(
    pack.assets.find(({ extension }) => extension === "report.json").bytes,
  );
  assert.deepEqual(report.mesh.artRecipe, {
    id: "vincity-compact-city-diorama",
    version: "1.0.0",
    generator: "deterministic-procedural",
  });
  assert.deepEqual(report.mesh.buildRecipe, job.recipe);
  assert.equal(report.quality.buildings.sourcedHeights, 0);
  assert.equal(report.quality.buildings.inferredHeights, 392);
  assert.equal(report.quality.buildings.sourcedLevelCounts, 32);
  assert.equal(report.quality.buildings.sourcedRoofShapes, 0);
  assert.equal(report.quality.buildings.visualProfiles, 392);
  assert.deepEqual(report.quality.buildingCoverage, {
    ruleId: "overture-osm-first-building-coverage-v1",
    baseBuildingCount: 65,
    supplementalBuildingCount: 392,
    replacedBaseBuildingCount: 65,
    preservedUnmatchedBaseBuildingCount: 0,
    additionalBuildingCount: 327,
    finalBuildingCount: 392,
    unresolvedBaseFeatureIds: [],
    upstreamDatasetCounts: {
      "Google Open Buildings": 172,
      "Microsoft ML Buildings": 154,
      OpenStreetMap: 66,
    },
  });
  assert.equal(report.mesh.details.beachAreaCount, 1);
  assert.deepEqual(report.quality.buildings.archetypes, {
    "compact-block": 242,
    "large-slab": 8,
    lowrise: 11,
    rowhouse: 128,
    tower: 3,
  });
  assert.deepEqual(report.quality.buildings.uses, {
    commercial: 5,
    generic: 387,
  });
  assert.deepEqual(
    report.mesh.details.buildingArchetypes,
    report.quality.buildings.archetypes,
  );
  assert.ok(report.mesh.details.facadeFloorBandCount > 0);
  assert.ok(report.mesh.details.facadeBayCount > 0);
  assert.ok(report.mesh.details.facadeWindowCount > 0);
  assert.ok(report.mesh.details.awningSegmentCount > 0);
  assert.ok(report.mesh.details.roofTierCount > 0);
  assert.equal(report.mesh.details.canopyColumnCount, 0);
  assert.ok(report.mesh.details.conicalTreeCount > 0);
  assert.ok(report.mesh.details.roadAsphaltJoinCount > 0);
  assert.ok(report.mesh.details.roadAsphaltJoinMaximumCornerCount <= 4);
  assert.ok(
    report.mesh.details.roadAsphaltJoinCornerCount <=
      report.mesh.details.roadAsphaltJoinCount * 4,
  );
  assert.ok(report.mesh.vertexCount < 200_000);
  assert.equal(report.renderTiles.validation.status, "pass");

  const glb = pack.assets.find(
    ({ id, extension }) => id === "render-glb" || extension === "glb",
  ).bytes;
  const gltf = parseGlbJson(glb);
  assert.deepEqual(gltf.extras.buildRecipe, job.recipe);
  const materialNames = gltf.materials.map(({ name }) => name);
  assert.equal(
    materialNames.every((name) => name.startsWith("diorama")),
    true,
  );
  for (const name of [
    "dioramaAsphalt",
    "dioramaSidewalk",
    "dioramaRoadMarking",
    "dioramaTrim",
    "dioramaRoof",
    "dioramaWindow",
    "dioramaGreen",
    "dioramaSand",
    "dioramaTreeFoliage",
  ]) {
    assert.ok(materialNames.includes(name), `missing ${name}`);
  }
  const maximumGeneratedY = Math.max(
    ...gltf.meshes[0].primitives.map(
      (primitive) => gltf.accessors[primitive.attributes.POSITION].max[1],
    ),
  );
  const maximumCanonicalHeight = Math.max(
    ...buildings.map(({ properties }) => properties.heightM),
  );
  assert.ok(maximumGeneratedY <= maximumCanonicalHeight + 1e-5);

  const sourceBytes = fs.readFileSync(path.join(projectRoot, job.source.path));
  const priorPresentationPack = buildWorldPack({
    job: {
      ...job,
      recipe: {
        id: "compact-city-builder-massing",
        version: "1.0.0",
        seed: job.recipe.seed,
      },
    },
    sourceBytes,
    buildingSourceBytes: fs.readFileSync(
      path.join(projectRoot, job.buildingSource.path),
    ),
  });
  const priorSemantic = JSON.parse(
    priorPresentationPack.assets.find(
      ({ extension }) => extension === "scene.json",
    ).bytes,
  );
  const canonicalOnly = (document) => ({
    ...document,
    features: document.features.map(
      ({ visualProfile: _visualProfile, ...feature }) => feature,
    ),
  });
  assert.deepEqual(canonicalOnly(semantic), canonicalOnly(priorSemantic));
  for (const extension of ["collision.json", "navigation.json"]) {
    assert.deepEqual(
      pack.assets.find((asset) => asset.extension === extension).bytes,
      priorPresentationPack.assets.find(
        (asset) => asset.extension === extension,
      ).bytes,
    );
  }
});

test("world mesh generator covers water, vegetation, and POI placeholders", async () => {
  const { normalizeOsmSnapshot } =
    await import("../src/world/build/osmSnapshot.mjs");
  const { projectBoundsCenter } =
    await import("../src/world/build/projection.mjs");
  const { createTexturedWorldGlb, WORLD_MESH_LIMITS } =
    await import("../src/world/build/texturedGlb.mjs");
  const bounds = [109.195, 12.239, 109.199, 12.2425];
  const world = normalizeOsmSnapshot(
    {
      elements: [
        {
          type: "node",
          id: 1,
          lon: 109.196,
          lat: 12.24,
          tags: { natural: "tree" },
        },
        {
          type: "node",
          id: 2,
          lon: 109.1962,
          lat: 12.2402,
          tags: { shop: "cafe", name: "Điểm xây dựng" },
        },
        { type: "way", id: 3, geometry: ring(), tags: { natural: "water" } },
        {
          type: "way",
          id: 4,
          geometry: ring(0.0004),
          tags: { natural: "beach", surface: "sand" },
        },
      ],
    },
    { sourceId: "fixture-osm" },
  );
  const result = createTexturedWorldGlb({
    world,
    bounds,
    origin: projectBoundsCenter(bounds),
  });
  assert.ok(result.bytes.length > 2_000);
  assert.ok(result.stats.vertexCount > 200);
  assert.equal(result.stats.materialCount, 7);
  assert.equal(result.stats.artRecipe.version, "2.0.0");
  assert.equal(result.stats.details.sourcedTreeCount, 1);
  assert.equal(result.stats.details.proceduralTreeCount, 0);
  assert.equal(result.stats.details.placeBeaconCount, 1);
  assert.equal(result.stats.details.beachAreaCount, 1);
  assert.equal(parseGlbJson(result.bytes).materials.length, 7);
  assert.equal(WORLD_MESH_LIMITS.maxVertices, 250_000);
  assert.equal(WORLD_MESH_LIMITS.maxProceduralTrees, 48);
  assert.equal(WORLD_MESH_LIMITS.maxStreetlights, 64);
});

test("diorama roads close only true source bends and junctions with width-derived asphalt", async () => {
  const { projectBoundsCenter } =
    await import("../src/world/build/projection.mjs");
  const { createTexturedWorldGlb } =
    await import("../src/world/build/texturedGlb.mjs");
  const bounds = [109.1965, 12.24, 109.198, 12.241];
  const shared = [109.197, 12.2405];
  const features = [
    {
      id: "fixture-road-main",
      kind: "road",
      geometry: {
        type: "LineString",
        coordinates: [[109.1968, 12.2405], shared, [109.197, 12.2407]],
      },
      properties: { highway: "primary", widthM: 8 },
    },
    {
      id: "fixture-road-branch",
      kind: "road",
      geometry: {
        type: "LineString",
        coordinates: [shared, [109.1972, 12.2405]],
      },
      properties: { highway: "secondary", widthM: 6 },
    },
    {
      id: "fixture-road-bend",
      kind: "road",
      geometry: {
        type: "LineString",
        coordinates: [
          [109.1974, 12.2402],
          [109.19755, 12.2402],
          [109.19755, 12.24035],
        ],
      },
      properties: { highway: "residential", widthM: 4 },
    },
    {
      id: "fixture-road-near-but-distinct",
      kind: "road",
      geometry: {
        type: "LineString",
        coordinates: [
          [109.19700001, 12.2405],
          [109.1972, 12.2407],
        ],
      },
      properties: { highway: "service", widthM: 3 },
    },
  ];
  const input = {
    world: { features },
    bounds,
    origin: projectBoundsCenter(bounds),
  };
  const recipe = {
    id: "compact-city-diorama",
    version: "1.0.0",
    seed: "fixture-road-joins",
  };
  const first = createTexturedWorldGlb({ ...input, recipe });
  const second = createTexturedWorldGlb({ ...input, recipe });
  const priorPresentation = createTexturedWorldGlb(input);

  assert.deepEqual(first.bytes, second.bytes);
  assert.equal(first.stats.details.roadCount, 4);
  assert.equal(first.stats.details.roadAsphaltJoinCount, 2);
  assert.equal(first.stats.details.roadAsphaltJoinCornerCount, 8);
  assert.equal(first.stats.details.roadAsphaltJoinMaximumCornerCount, 4);
  assert.equal(first.stats.details.roadSidewalkJoinCount, 1);
  assert.equal(priorPresentation.stats.details.roadAsphaltJoinCount, undefined);
  assert.equal(
    priorPresentation.stats.details.roadAsphaltJoinCornerCount,
    undefined,
  );
  assert.equal(
    priorPresentation.stats.details.roadAsphaltJoinMaximumCornerCount,
    undefined,
  );
  assert.equal(
    priorPresentation.stats.details.roadSidewalkJoinCount,
    undefined,
  );
  assert.ok(first.stats.vertexCount > priorPresentation.stats.vertexCount);

  const gltf = parseGlbJson(first.bytes);
  const asphaltMaterial = gltf.materials.findIndex(
    ({ name }) => name === "dioramaAsphalt",
  );
  const sidewalkMaterial = gltf.materials.findIndex(
    ({ name }) => name === "dioramaSidewalk",
  );
  const asphaltPrimitive = gltf.meshes[0].primitives.find(
    ({ material }) => material === asphaltMaterial,
  );
  const sidewalkPrimitive = gltf.meshes[0].primitives.find(
    ({ material }) => material === sidewalkMaterial,
  );
  const roadMarkingMaterial = gltf.materials.findIndex(
    ({ name }) => name === "dioramaRoadMarking",
  );
  const roadMarkingPrimitive = gltf.meshes[0].primitives.find(
    ({ material }) => material === roadMarkingMaterial,
  );
  const asphaltMaximumY =
    gltf.accessors[asphaltPrimitive.attributes.POSITION].max[1];
  const sidewalkMaximumY =
    gltf.accessors[sidewalkPrimitive.attributes.POSITION].max[1];
  const roadMarkingMinimumY =
    gltf.accessors[roadMarkingPrimitive.attributes.POSITION].min[1];
  assert.equal(gltf.accessors[asphaltPrimitive.attributes.POSITION].count, 32);
  assert.equal(asphaltMaximumY, 0.18);
  assert.equal(sidewalkMaximumY, 0.165);
  assert.equal(roadMarkingMinimumY, 0.155);
  assert.ok(asphaltMaximumY > sidewalkMaximumY);
  assert.ok(roadMarkingMinimumY - 0.08 >= 0.07);
});

test("world mesh generator rejects detail beyond the bounded vertex budget", async () => {
  const { projectBoundsCenter } =
    await import("../src/world/build/projection.mjs");
  const { createTexturedWorldGlb } =
    await import("../src/world/build/texturedGlb.mjs");
  const bounds = [109.195, 12.239, 109.199, 12.2425];
  const features = Array.from({ length: 1_100 }, (_, index) => ({
    id: `procedural-budget-tree-${index}`,
    kind: "tree",
    geometry: {
      type: "Point",
      coordinates: [
        109.1951 + (index % 50) * 0.00007,
        12.2391 + (index % 40) * 0.00007,
      ],
    },
    properties: { name: null, category: "tree" },
    source: {
      registrySourceId: "fixture-osm",
      featureId: `node/${index}`,
      confidence: "sourced",
      pipeline: "fixture",
    },
  }));
  assert.throws(
    () =>
      createTexturedWorldGlb({
        world: { features },
        bounds,
        origin: projectBoundsCenter(bounds),
      }),
    { code: "geometry_budget_exceeded" },
  );
});
