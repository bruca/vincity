const test = require("node:test");
const assert = require("node:assert/strict");

const ORIGIN = Object.freeze({
  crs: "EPSG:32649",
  eastingM: 300_032,
  northingM: 1_350_016,
});

function provenance(featureId, confidence = "sourced") {
  return {
    registrySourceId: "fixture-osm",
    featureId,
    confidence,
    pipeline: "fixture-projector@1.0.0",
  };
}

function roadFeature() {
  return {
    id: "osm-way-1-road",
    kind: "road",
    localGeometry: [
      { x: 40, y: 0, z: -64 },
      { x: 200, y: 0, z: -64 },
    ],
    properties: {
      name: "Trần Phú",
      highway: "primary",
      widthM: 10,
      widthRule: "road-class-width-v1",
    },
    source: provenance("way/1"),
  };
}

function fixtureFeatures() {
  return [
    roadFeature(),
    {
      id: "osm-way-2-building",
      kind: "building",
      localGeometry: [
        { x: 20, y: 0, z: -40 },
        { x: 60, y: 0, z: -40 },
        { x: 60, y: 0, z: -90 },
        { x: 20, y: 0, z: -90 },
        { x: 20, y: 0, z: -40 },
      ],
      properties: { heightM: 9.6 },
      source: provenance("way/2", "inferred"),
    },
    {
      id: "osm-node-3-place",
      kind: "place",
      localGeometry: { x: 120, y: 0, z: -70 },
      properties: { name: "Điểm thử", category: "amenity:cafe" },
      source: provenance("node/3"),
    },
    {
      id: "osm-node-4-place",
      kind: "place",
      localGeometry: { x: 128, y: 0, z: -72 },
      properties: { name: "Điểm biên", category: "tourism:hotel" },
      source: provenance("node/4"),
    },
  ];
}

function pedestrianEdge({ id, from, to, lengthM, confidence = "inferred" }) {
  return {
    id,
    from,
    to,
    roadFeatureId: "osm-way-1-road",
    name: "Trần Phú",
    highway: "primary",
    widthM: 10,
    lengthM,
    headingRad: Math.PI / 2,
    access: { pedestrian: true, vehicle: true },
    confidence,
    ruleIds: ["road-class-width-v1"],
  };
}

function fixtureNavigation() {
  return {
    schemaVersion: 1,
    coordinateSystem: "EPSG:32649-local",
    ruleVersion: "road-graph-preview-v1",
    nodes: [
      { id: "road-node-left", x: 40, z: -64 },
      { id: "road-node-boundary", x: 128, z: -64 },
      { id: "road-node-right", x: 200, z: -64 },
      { id: "road-node-cross-start", x: 60, z: -90 },
      { id: "road-node-cross-end", x: 196, z: -90 },
    ],
    edges: [
      pedestrianEdge({
        id: "osm-way-1-road-segment-left",
        from: "road-node-left",
        to: "road-node-boundary",
        lengthM: 88,
        confidence: "sourced",
      }),
      pedestrianEdge({
        id: "osm-way-1-road-segment-right",
        from: "road-node-boundary",
        to: "road-node-right",
        lengthM: 72,
      }),
      pedestrianEdge({
        id: "osm-way-1-road-segment-crossing",
        from: "road-node-cross-start",
        to: "road-node-cross-end",
        lengthM: 136,
      }),
      {
        ...pedestrianEdge({
          id: "osm-way-1-road-segment-vehicle-only",
          from: "road-node-left",
          to: "road-node-right",
          lengthM: 160,
        }),
        access: { pedestrian: false, vehicle: true },
      },
    ],
    adjacency: {},
    safeSpawns: [],
    counts: {},
    limitations: [],
  };
}

function fixtureInput() {
  return {
    releaseId: "nha-trang-core-v1",
    origin: ORIGIN,
    features: fixtureFeatures(),
    navigationGraph: fixtureNavigation(),
    tileSizeM: 128,
    processingBufferM: 12,
  };
}

function emptyNavigation() {
  return {
    schemaVersion: 1,
    coordinateSystem: "EPSG:32649-local",
    ruleVersion: "road-graph-preview-v1",
    nodes: [],
    edges: [],
  };
}

test("world tiles deterministically preserve stable UTM memberships and provenance", async () => {
  const { createWorldTileIndex, WORLD_TILE_DEFAULTS, WORLD_TILE_LIMITS } =
    await import("../src/world/build/worldTiles.mjs");
  const input = fixtureInput();
  const originalInput = structuredClone(input);
  const first = createWorldTileIndex(input);
  const second = createWorldTileIndex({
    ...input,
    features: [...input.features].reverse(),
    navigationGraph: {
      ...input.navigationGraph,
      nodes: [...input.navigationGraph.nodes].reverse(),
      edges: [...input.navigationGraph.edges].reverse(),
    },
  });

  assert.deepEqual(first, second);
  assert.deepEqual(input, originalInput);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(first.coordinateSystem.crs, "EPSG:32649");
  assert.equal(first.grid.scheme, "global-zero-anchored-square-grid-v1");
  assert.equal(first.grid.tileSizeM, 128);
  assert.equal(first.grid.processingBufferM, 12);
  assert.equal(first.tiles.length, 2);
  assert.deepEqual(
    first.tiles.map(({ id }) => id),
    ["utm49n-s128-ep2344-np10547", "utm49n-s128-ep2345-np10547"],
  );
  assert.deepEqual(first.tiles[0].bounds, {
    crs: "EPSG:32649",
    minEastingM: 300_032,
    minNorthingM: 1_350_016,
    maxEastingM: 300_160,
    maxNorthingM: 1_350_144,
  });
  assert.equal(first.tiles[1].processingBounds.minEastingM, 300_148);
  assert.equal(first.lods.length, 3);
  assert.equal(first.lods[0].availability, "indexed-not-generated");
  assert.deepEqual(first.tiles[0].lodIds, [
    "street-lod0",
    "block-lod1",
    "overview-lod2",
  ]);
  assert.equal(WORLD_TILE_DEFAULTS.tileSizeM, 128);
  assert.deepEqual(WORLD_TILE_LIMITS.allowedTileSizesM, [64, 128, 256, 512]);

  const catalogPlace = first.featureCatalog.find(
    ({ id }) => id === "osm-node-3-place",
  );
  assert.deepEqual(catalogPlace.source, provenance("node/3"));
  assert.equal(catalogPlace.confidence, "sourced");
  assert.deepEqual(catalogPlace.bounds, {
    crs: "EPSG:32649",
    minEastingM: 300_152,
    minNorthingM: 1_350_086,
    maxEastingM: 300_152,
    maxNorthingM: 1_350_086,
  });

  const left = first.tiles[0];
  const right = first.tiles[1];
  assert.ok(left.coreFeatureIds.includes("osm-node-3-place"));
  assert.equal(right.coreFeatureIds.includes("osm-node-3-place"), false);
  assert.ok(right.featureIds.includes("osm-node-3-place"));
  assert.ok(right.coreFeatureIds.includes("osm-node-4-place"));
  assert.ok(left.featureIds.includes("osm-node-4-place"));
  assert.deepEqual(left.neighborTileIds, [right.id]);
  assert.deepEqual(right.neighborTileIds, [left.id]);

  assert.equal(
    first.pedestrianNavigation.productKind,
    "pedestrian-centerline-navigation-tiles",
  );
  assert.match(first.pedestrianNavigation.limitations[0], /not a navmesh/);
  assert.equal(first.pedestrianNavigation.edges.length, 3);
  assert.equal(
    first.pedestrianNavigation.edges.some(
      ({ id }) => id === "osm-way-1-road-segment-vehicle-only",
    ),
    false,
  );
  assert.equal(first.pedestrianNavigation.edges[0].confidence, "inferred");
  assert.deepEqual(first.pedestrianNavigation.edges[0].ruleIds, [
    "road-class-width-v1",
  ]);
});

test("world tile seams share buffered features, pedestrian edges, and stable portals", async () => {
  const { createWorldTileIndex, validateWorldTileSeams } =
    await import("../src/world/build/worldTiles.mjs");
  const index = createWorldTileIndex(fixtureInput());

  assert.equal(index.seams.length, 1);
  const seam = index.seams[0];
  assert.equal(seam.axis, "easting");
  assert.equal(seam.boundary.minEastingM, 300_160);
  assert.equal(seam.boundary.maxEastingM, 300_160);
  assert.ok(seam.featureIds.includes("osm-way-1-road"));
  assert.ok(seam.featureIds.includes("osm-node-3-place"));
  assert.ok(seam.featureIds.includes("osm-node-4-place"));
  assert.equal(seam.pedestrianEdgeIds.length, 3);
  assert.equal(seam.boundaryPortalIds.length, 2);

  const portals = index.pedestrianNavigation.boundaryPortals;
  assert.equal(portals.length, 2);
  const crossing = portals.find(({ kind }) => kind === "edge-crossing");
  assert.deepEqual(crossing.position, {
    crs: "EPSG:32649",
    eastingM: 300_160,
    northingM: 1_350_106,
  });
  assert.deepEqual(crossing.boundaryAxes, ["easting"]);
  assert.deepEqual(crossing.adjacentTileIds, seam.tileIds);
  const boundaryNode = portals.find(({ kind }) => kind === "boundary-node");
  assert.equal(boundaryNode.position.eastingM, 300_160);
  assert.deepEqual(boundaryNode.adjacentTileIds, seam.tileIds);
  for (const tile of index.tiles) {
    assert.deepEqual(
      tile.pedestrianNavigation.boundaryPortalIds,
      seam.boundaryPortalIds,
    );
  }

  assert.deepEqual(validateWorldTileSeams(index), index.seamValidation);
  assert.equal(index.seamValidation.status, "pass");
  assert.equal(index.seamValidation.matchedBoundaryPortals, 2);
  assert.equal(index.seamValidation.unmatchedBoundaryPortals, 0);
  assert.equal(index.seamValidation.featureReferenceFailures, 0);
  assert.equal(index.seamValidation.pedestrianEdgeReferenceFailures, 0);
  assert.equal(index.seamValidation.portalReferenceFailures, 0);

  const damaged = JSON.parse(JSON.stringify(index));
  damaged.tiles[0].pedestrianNavigation.boundaryPortalIds = [];
  const damagedMetrics = validateWorldTileSeams(damaged);
  assert.equal(damagedMetrics.status, "fail");
  assert.ok(damagedMetrics.portalReferenceFailures > 0);
  assert.ok(damagedMetrics.seamPortalReferenceFailures > 0);
});

test("validated street-lod0 render products bind to exact tile-centre anchors", async () => {
  const { attachWorldTileRenderProducts, createWorldTileIndex } =
    await import("../src/world/build/worldTiles.mjs");
  const logical = createWorldTileIndex(fixtureInput());
  const products = logical.tiles.map((tile, index) => ({
    tileId: tile.id,
    productKey: "render-street-lod0",
    role: "render",
    lodId: "street-lod0",
    artifactId: `render-street-lod0-${tile.id}`,
    localOrigin: {
      crs: "EPSG:32649",
      eastingM: (tile.bounds.minEastingM + tile.bounds.maxEastingM) / 2,
      northingM: (tile.bounds.minNorthingM + tile.bounds.maxNorthingM) / 2,
      elevationM: 0,
    },
    estimatedDecodedBytes: 10_000 + index,
    estimatedGpuBytes: 20_000 + index,
  }));
  const validation = {
    status: "pass",
    tileCount: logical.tiles.length,
    boundsFailures: 0,
    seamSignatureFailures: 0,
    nonGroundSeamSignatureFailures: 0,
  };
  const attached = attachWorldTileRenderProducts(logical, products, validation);

  assert.equal(attached.schemaVersion, 2);
  assert.equal(
    attached.tiles.every(({ products }) => products.length === 1),
    true,
  );
  assert.equal(attached.tiles[0].products[0].tileId, undefined);
  assert.equal(attached.tiles[0].products[0].role, "render");
  assert.equal(attached.renderTileValidation.status, "pass");
  assert.equal(logical.tiles[0].products, undefined);
  assert.equal(
    attached.lods.find(({ id }) => id === "street-lod0").availability,
    "partially-generated-preview",
  );

  const wrongAnchor = structuredClone(products);
  wrongAnchor[0].localOrigin.eastingM += 1;
  assert.throws(
    () => attachWorldTileRenderProducts(logical, wrongAnchor, validation),
    { code: "invalid_world_tile_render_products" },
  );
  assert.throws(
    () =>
      attachWorldTileRenderProducts(
        logical,
        products.map((product, index) =>
          index === 0 ? { ...product, unsupported: true } : product,
        ),
        validation,
      ),
    { code: "invalid_world_tile_render_products" },
  );
  assert.throws(
    () => attachWorldTileRenderProducts(logical, products.slice(1), validation),
    { code: "invalid_world_tile_render_products" },
  );
  assert.throws(
    () =>
      attachWorldTileRenderProducts(logical, products, {
        ...validation,
        status: "fail",
      }),
    { code: "invalid_world_tile_render_products" },
  );
});

test("empty world tile inputs produce an honest empty index", async () => {
  const { createWorldTileIndex, validateWorldTileSeams } =
    await import("../src/world/build/worldTiles.mjs");
  const index = createWorldTileIndex({
    releaseId: "empty-preview-v1",
    origin: ORIGIN,
    features: [],
    navigationGraph: emptyNavigation(),
  });
  assert.deepEqual(index.tiles, []);
  assert.deepEqual(index.seams, []);
  assert.deepEqual(index.featureCatalog, []);
  assert.deepEqual(index.pedestrianNavigation.nodes, []);
  assert.deepEqual(index.pedestrianNavigation.edges, []);
  assert.deepEqual(index.pedestrianNavigation.boundaryPortals, []);
  assert.equal(index.counts.tiles, 0);
  assert.equal(index.seamValidation.status, "pass");
  assert.deepEqual(validateWorldTileSeams(index), index.seamValidation);
});

test("polygon coverage and diagonal crossings retain northing and corner seams", async () => {
  const { createWorldTileIndex } =
    await import("../src/world/build/worldTiles.mjs");
  const diagonalRoad = {
    ...roadFeature(),
    localGeometry: [
      { x: 40, z: -40 },
      { x: 200, z: -200 },
    ],
  };
  const graph = {
    ...emptyNavigation(),
    nodes: [
      { id: "diagonal-start", x: 40, z: -40 },
      { id: "diagonal-end", x: 200, z: -200 },
    ],
    edges: [
      pedestrianEdge({
        id: "diagonal-edge",
        from: "diagonal-start",
        to: "diagonal-end",
        lengthM: Math.hypot(160, 160),
      }),
    ],
  };
  const diagonal = createWorldTileIndex({
    releaseId: "diagonal-preview-v1",
    origin: ORIGIN,
    features: [diagonalRoad],
    navigationGraph: graph,
    tileSizeM: 128,
    processingBufferM: 8,
  });
  assert.equal(diagonal.seamValidation.status, "pass");
  assert.ok(diagonal.seams.some(({ axis }) => axis === "northing"));
  const cornerPortal = diagonal.pedestrianNavigation.boundaryPortals.find(
    ({ kind }) => kind === "edge-crossing",
  );
  assert.deepEqual(cornerPortal.boundaryAxes, ["easting", "northing"]);
  assert.deepEqual(cornerPortal.position, {
    crs: "EPSG:32649",
    eastingM: 300_160,
    northingM: 1_350_144,
  });

  const polygon = {
    id: "osm-way-20-green-space",
    kind: "green-space",
    localGeometry: [
      { x: 0, z: 0 },
      { x: 400, z: 0 },
      { x: 400, z: -400 },
      { x: 0, z: -400 },
    ],
    properties: { category: "green-space" },
    source: provenance("way/20"),
  };
  const area = createWorldTileIndex({
    releaseId: "area-preview-v1",
    origin: ORIGIN,
    features: [polygon],
    navigationGraph: emptyNavigation(),
    tileSizeM: 128,
    processingBufferM: 0,
  });
  assert.equal(area.tiles.length, 16);
  assert.equal(
    area.tiles.every(({ coreFeatureIds }) =>
      coreFeatureIds.includes("osm-way-20-green-space"),
    ),
    true,
  );
  assert.ok(area.seams.some(({ axis }) => axis === "northing"));
  assert.equal(area.seamValidation.status, "pass");
});

test("world tiles reject malformed, unprovenanced, and unbounded inputs", async () => {
  const { createWorldTileIndex, validateWorldTileSeams, WORLD_TILE_LIMITS } =
    await import("../src/world/build/worldTiles.mjs");
  const valid = fixtureInput();
  const cases = [
    [null, "invalid_world_tile_input"],
    [{ ...valid, releaseId: "" }, "invalid_world_tile_input"],
    [
      { ...valid, origin: { ...ORIGIN, crs: "EPSG:4326" } },
      "invalid_world_tile_origin",
    ],
    [{ ...valid, tileSizeM: 100 }, "invalid_world_tile_config"],
    [{ ...valid, processingBufferM: 33 }, "invalid_world_tile_config"],
    [{ ...valid, features: null }, "invalid_world_tile_input"],
    [
      {
        ...valid,
        features: [{}],
        navigationGraph: emptyNavigation(),
      },
      "invalid_world_tile_feature",
    ],
    [
      {
        ...valid,
        features: [
          {
            ...roadFeature(),
            localGeometry: [
              { x: -300_000, z: 0 },
              { x: 0, z: 0 },
            ],
          },
        ],
        navigationGraph: emptyNavigation(),
      },
      "invalid_world_tile_coordinate",
    ],
    [
      {
        ...valid,
        features: [{ ...roadFeature(), localGeometry: [{ x: 0, z: 0 }] }],
        navigationGraph: emptyNavigation(),
      },
      "invalid_world_tile_feature",
    ],
    [
      {
        ...valid,
        features: [{ ...roadFeature(), source: null }],
        navigationGraph: emptyNavigation(),
      },
      "invalid_world_tile_provenance",
    ],
    [
      {
        ...valid,
        features: [roadFeature(), roadFeature()],
        navigationGraph: emptyNavigation(),
      },
      "invalid_world_tile_feature",
    ],
    [
      {
        ...valid,
        navigationGraph: {
          ...fixtureNavigation(),
          coordinateSystem: "EPSG:4326",
        },
      },
      "invalid_world_tile_navigation",
    ],
    [
      {
        ...valid,
        navigationGraph: {
          ...fixtureNavigation(),
          nodes: [
            { id: "duplicate-node", x: 0, z: 0 },
            { id: "duplicate-node", x: 1, z: 0 },
          ],
          edges: [],
        },
      },
      "invalid_world_tile_navigation",
    ],
    [
      {
        ...valid,
        navigationGraph: {
          ...fixtureNavigation(),
          edges: [
            {
              ...pedestrianEdge({
                id: "missing-rule-edge",
                from: "road-node-left",
                to: "road-node-right",
                lengthM: 160,
              }),
              ruleIds: [],
            },
          ],
        },
      },
      "invalid_world_tile_navigation",
    ],
    [
      {
        ...valid,
        navigationGraph: {
          ...fixtureNavigation(),
          edges: [
            pedestrianEdge({
              id: "duplicate-edge",
              from: "road-node-left",
              to: "road-node-right",
              lengthM: 160,
            }),
            pedestrianEdge({
              id: "duplicate-edge",
              from: "road-node-left",
              to: "road-node-right",
              lengthM: 160,
            }),
          ],
        },
      },
      "invalid_world_tile_navigation",
    ],
    [
      {
        ...valid,
        navigationGraph: {
          ...fixtureNavigation(),
          nodes: [{ id: "bad-node", x: Number.NaN, z: 0 }],
          edges: [],
        },
      },
      "invalid_world_tile_navigation",
    ],
    [
      {
        ...valid,
        navigationGraph: {
          ...fixtureNavigation(),
          edges: [
            pedestrianEdge({
              id: "orphan-road-edge",
              from: "road-node-left",
              to: "road-node-right",
              lengthM: 160,
            }),
          ].map((edge) => ({ ...edge, roadFeatureId: "missing-road" })),
        },
      },
      "invalid_world_tile_provenance",
    ],
    [
      {
        ...valid,
        features: Array(WORLD_TILE_LIMITS.maxFeatures + 1),
        navigationGraph: emptyNavigation(),
      },
      "world_tile_budget_exceeded",
    ],
  ];
  for (const [candidate, code] of cases) {
    assert.throws(() => createWorldTileIndex(candidate), { code });
  }

  assert.throws(
    () =>
      createWorldTileIndex({
        releaseId: "wide-preview-v1",
        origin: ORIGIN,
        tileSizeM: 64,
        processingBufferM: 0,
        features: [
          {
            ...roadFeature(),
            localGeometry: [
              { x: 0, z: 0 },
              { x: 300_000, z: 0 },
            ],
          },
        ],
        navigationGraph: emptyNavigation(),
      }),
    { code: "world_tile_budget_exceeded" },
  );
  assert.throws(() => validateWorldTileSeams(null), {
    code: "invalid_world_tile_index",
  });
  const malformedIndex = {
    tiles: [{ id: "broken" }],
    seams: [],
    featureCatalog: [],
    pedestrianNavigation: { nodes: [], edges: [], boundaryPortals: [] },
  };
  assert.throws(() => validateWorldTileSeams(malformedIndex), {
    code: "invalid_world_tile_index",
  });
});
