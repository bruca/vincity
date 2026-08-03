const test = require("node:test");
const assert = require("node:assert/strict");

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
