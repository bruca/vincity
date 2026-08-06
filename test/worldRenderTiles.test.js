const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

const ORIGIN = Object.freeze({
  crs: "EPSG:32649",
  eastingM: 300_160,
  northingM: 1_350_100,
});

function bucket(positions, indices) {
  const vertices = positions.length / 3;
  return {
    positions,
    normals: Array.from({ length: vertices }, () => [0, 1, 0]).flat(),
    uvs: Array.from({ length: vertices }, (_, index) => [index % 2, 0]).flat(),
    indices,
  };
}

function tileIndex() {
  const left = {
    id: "utm49n-s128-ep2344-np10547",
    grid: { eastingIndex: 2344, northingIndex: 10547 },
    bounds: {
      crs: "EPSG:32649",
      minEastingM: 300_032,
      minNorthingM: 1_350_016,
      maxEastingM: 300_160,
      maxNorthingM: 1_350_144,
    },
  };
  const right = {
    id: "utm49n-s128-ep2345-np10547",
    grid: { eastingIndex: 2345, northingIndex: 10547 },
    bounds: {
      crs: "EPSG:32649",
      minEastingM: 300_160,
      minNorthingM: 1_350_016,
      maxEastingM: 300_288,
      maxNorthingM: 1_350_144,
    },
  };
  return {
    grid: { tileSizeM: 128 },
    tiles: [left, right],
    seams: [
      {
        id: `seam-${left.id}-${right.id}`,
        tileIds: [left.id, right.id],
        axis: "easting",
        boundary: {
          crs: "EPSG:32649",
          minEastingM: 300_160,
          maxEastingM: 300_160,
          minNorthingM: 1_350_016,
          maxNorthingM: 1_350_144,
        },
      },
    ],
  };
}

function tileId(eastingIndex, northingIndex, tileSizeM) {
  return `utm49n-s${tileSizeM}-ep${eastingIndex}-np${northingIndex}`;
}

function rectangularTileIndex({
  eastingIndices,
  northingIndices,
  tileSizeM = 128,
}) {
  const tiles = [];
  const tileByGrid = new Map();
  for (const eastingIndex of eastingIndices) {
    for (const northingIndex of northingIndices) {
      const tile = {
        id: tileId(eastingIndex, northingIndex, tileSizeM),
        grid: { eastingIndex, northingIndex },
        bounds: {
          crs: "EPSG:32649",
          minEastingM: eastingIndex * tileSizeM,
          minNorthingM: northingIndex * tileSizeM,
          maxEastingM: (eastingIndex + 1) * tileSizeM,
          maxNorthingM: (northingIndex + 1) * tileSizeM,
        },
      };
      tiles.push(tile);
      tileByGrid.set(`${eastingIndex}:${northingIndex}`, tile);
    }
  }
  const seams = [];
  for (const tile of tiles) {
    for (const neighbor of [
      {
        axis: "easting",
        tile: tileByGrid.get(
          `${tile.grid.eastingIndex + 1}:${tile.grid.northingIndex}`,
        ),
      },
      {
        axis: "northing",
        tile: tileByGrid.get(
          `${tile.grid.eastingIndex}:${tile.grid.northingIndex + 1}`,
        ),
      },
    ]) {
      if (!neighbor.tile) continue;
      const boundary =
        neighbor.axis === "easting"
          ? {
              crs: "EPSG:32649",
              minEastingM: tile.bounds.maxEastingM,
              maxEastingM: tile.bounds.maxEastingM,
              minNorthingM: tile.bounds.minNorthingM,
              maxNorthingM: tile.bounds.maxNorthingM,
            }
          : {
              crs: "EPSG:32649",
              minEastingM: tile.bounds.minEastingM,
              maxEastingM: tile.bounds.maxEastingM,
              minNorthingM: tile.bounds.maxNorthingM,
              maxNorthingM: tile.bounds.maxNorthingM,
            };
      seams.push({
        id: `seam-${tile.id}-${neighbor.tile.id}`,
        tileIds: [tile.id, neighbor.tile.id],
        axis: neighbor.axis,
        boundary,
      });
    }
  }
  return { grid: { tileSizeM }, tiles, seams };
}

test("render triangles clip to core bounds, match seams, and use half-open ownership", async () => {
  const { partitionMeshBucketsToWorldTiles, RENDER_TILE_POLICY } =
    await import("../src/world/build/renderTiles.mjs");
  const input = {
    buckets: {
      surface: bucket(
        [
          // A horizontal triangle crosses the easting seam.
          -10, 0, -10, 10, 0, -10, 0, 0, 10,
          // This positive-area vertical triangle is exactly on the seam and
          // must belong only to the east/min-inclusive tile.
          0, 0, -5, 0, 3, -5, 0, 0, 5,
        ],
        [0, 1, 2, 3, 4, 5],
      ),
    },
    tileIndex: tileIndex(),
    origin: ORIGIN,
  };
  const first = partitionMeshBucketsToWorldTiles(input);
  const second = partitionMeshBucketsToWorldTiles(structuredClone(input));

  assert.deepEqual(first, second);
  assert.equal(first.validation.status, "pass");
  assert.equal(first.validation.tileCount, 2);
  assert.equal(first.validation.seamsWithGeometry, 1);
  assert.ok(first.validation.seamSignatureChecks > 0);
  assert.equal(first.validation.seamSignatureFailures, 0);
  assert.equal(first.validation.seamsWithNonGroundGeometry, 1);
  assert.ok(first.validation.nonGroundSeamSignatureChecks > 0);
  assert.equal(first.validation.nonGroundSeamSignatureFailures, 0);
  assert.deepEqual(first.validation.nonGroundMaterials, ["surface"]);
  assert.equal(first.validation.boundsFailures, 0);
  assert.equal(
    first.validation.boundaryOwnership,
    RENDER_TILE_POLICY.boundaryOwnership,
  );

  const [left, right] = first.tiles;
  assert.deepEqual(left.localOrigin, {
    crs: "EPSG:32649",
    eastingM: 300_096,
    northingM: 1_350_080,
    elevationM: 0,
  });
  assert.deepEqual(right.localOrigin, {
    crs: "EPSG:32649",
    eastingM: 300_224,
    northingM: 1_350_080,
    elevationM: 0,
  });
  assert.equal(left.stats.triangleCount, 1);
  assert.equal(right.stats.triangleCount, 2);
  for (const tile of first.tiles) {
    assert.ok(tile.stats.vertexCount > 0);
    assert.ok(tile.stats.geometryBytes > 0);
    for (
      let offset = 0;
      offset < tile.buckets.surface.positions.length;
      offset += 3
    ) {
      const eastingM =
        tile.localOrigin.eastingM + tile.buckets.surface.positions[offset];
      const northingM =
        tile.localOrigin.northingM - tile.buckets.surface.positions[offset + 2];
      const indexed = input.tileIndex.tiles.find(
        ({ id }) => id === tile.tileId,
      );
      assert.ok(eastingM >= indexed.bounds.minEastingM - 1e-6);
      assert.ok(eastingM <= indexed.bounds.maxEastingM + 1e-6);
      assert.ok(northingM >= indexed.bounds.minNorthingM - 1e-6);
      assert.ok(northingM <= indexed.bounds.maxNorthingM + 1e-6);
    }
  }
});

test("spatial routing remains byte-for-byte equivalent for multi-tile triangles", async () => {
  const { partitionMeshBucketsToWorldTiles } =
    await import("../src/world/build/renderTiles.mjs");
  const input = {
    buckets: {
      ground: bucket(
        [
          // One triangle crosses both grid axes and reaches every tile.
          -150, 0, 150, 150, 0, 150, 0, 0, -150,
          // A distant triangle must not be routed into this tile index.
          400, 0, 400, 420, 0, 400, 410, 0, 420,
        ],
        [0, 1, 2, 3, 4, 5],
      ),
      structure: bucket(
        [
          // A vertical triangle lies on the easting seam, spans the
          // northing seam, and belongs only to the east-side tiles.
          0, 0, -70, 0, 8, 0, 0, 0, 70,
          // A vertical triangle on the northing seam belongs only to the
          // north/min-inclusive tile row.
          -70, 0, 0, 0, 8, 0, 70, 0, 0,
        ],
        [0, 1, 2, 3, 4, 5],
      ),
    },
    tileIndex: rectangularTileIndex({
      eastingIndices: [2344, 2345],
      northingIndices: [10546, 10547],
    }),
    origin: {
      crs: "EPSG:32649",
      eastingM: 300_160,
      northingM: 1_350_016,
    },
  };

  const first = partitionMeshBucketsToWorldTiles(input);
  const second = partitionMeshBucketsToWorldTiles(structuredClone(input));
  const digest = createHash("sha256")
    .update(JSON.stringify(first))
    .digest("hex");

  assert.deepEqual(first, second);
  assert.equal(first.validation.status, "pass");
  assert.equal(first.validation.tileCount, 4);
  assert.equal(first.validation.seamCount, 4);
  assert.equal(first.validation.seamSignatureFailures, 0);
  assert.equal(first.validation.nonGroundSeamSignatureFailures, 0);
  assert.ok(
    first.tiles.every(
      ({ buckets: bucketsByName }) => bucketsByName.ground.indices.length > 0,
    ),
  );
  assert.equal(
    first.tiles.reduce(
      (count, tile) => count + tile.buckets.structure.indices.length / 3,
      0,
    ),
    4,
  );
  // Captured from the original exhaustive tile-by-triangle partitioner. The
  // digest protects tile order, source-triangle order, interpolation, seam
  // signatures, local frames, and statistics while the routing changes.
  assert.equal(
    digest,
    "d8b9e9195be01f59c1df6c5c57ebed81a3833f40744baaac9e124403a987a372",
  );
});

test("render tile partitioning rejects malformed mesh and coordinate contracts", async () => {
  const { partitionMeshBucketsToWorldTiles } =
    await import("../src/world/build/renderTiles.mjs");
  const valid = {
    buckets: { surface: bucket([-1, 0, 0, 1, 0, 0, 0, 0, 1], [0, 1, 2]) },
    tileIndex: tileIndex(),
    origin: ORIGIN,
  };
  assert.throws(
    () =>
      partitionMeshBucketsToWorldTiles({
        ...valid,
        origin: { ...ORIGIN, crs: "EPSG:4326" },
      }),
    { code: "invalid_render_tile_origin" },
  );
  assert.throws(
    () =>
      partitionMeshBucketsToWorldTiles({
        ...valid,
        buckets: {
          surface: { ...valid.buckets.surface, positions: [Number.NaN, 0, 0] },
        },
      }),
    { code: "invalid_render_tile_geometry" },
  );
  assert.throws(
    () =>
      partitionMeshBucketsToWorldTiles({
        ...valid,
        tileIndex: { ...valid.tileIndex, tiles: [{}] },
      }),
    { code: "invalid_render_tile_index" },
  );
});
