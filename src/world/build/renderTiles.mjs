// @ts-check

import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";

const CLIP_EPSILON_M = 1e-7;
const SIGNATURE_PRECISION_M = 1e-6;
const MAX_ENUMERATED_SPATIAL_CELLS = 16_384;

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function finiteArray(values, multiple, label) {
  if (
    !Array.isArray(values) ||
    values.length % multiple !== 0 ||
    values.some((value) => !Number.isFinite(value))
  ) {
    fail(
      "invalid_render_tile_geometry",
      `${label} must contain finite values.`,
    );
  }
}

function validateBucket(bucket, materialName) {
  if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) {
    fail(
      "invalid_render_tile_geometry",
      `Material ${materialName} requires a mesh bucket.`,
    );
  }
  finiteArray(bucket.positions, 3, `${materialName} positions`);
  finiteArray(bucket.normals, 3, `${materialName} normals`);
  finiteArray(bucket.uvs, 2, `${materialName} texture coordinates`);
  finiteArray(bucket.indices, 3, `${materialName} indices`);
  const vertexCount = bucket.positions.length / 3;
  if (
    bucket.normals.length / 3 !== vertexCount ||
    bucket.uvs.length / 2 !== vertexCount ||
    bucket.indices.some(
      (index) =>
        !Number.isSafeInteger(index) || index < 0 || index >= vertexCount,
    )
  ) {
    fail(
      "invalid_render_tile_geometry",
      `Material ${materialName} has inconsistent mesh attributes.`,
    );
  }
}

function validateOrigin(origin) {
  if (
    !origin ||
    origin.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM)
  ) {
    fail(
      "invalid_render_tile_origin",
      "Render tiles require a finite EPSG:32649 release origin.",
    );
  }
}

function validateTile(tile) {
  const bounds = tile?.bounds;
  if (
    typeof tile?.id !== "string" ||
    !tile.id ||
    !tile.grid ||
    !Number.isSafeInteger(tile.grid.eastingIndex) ||
    !Number.isSafeInteger(tile.grid.northingIndex) ||
    bounds?.crs !== "EPSG:32649" ||
    !Number.isFinite(bounds.minEastingM) ||
    !Number.isFinite(bounds.maxEastingM) ||
    !Number.isFinite(bounds.minNorthingM) ||
    !Number.isFinite(bounds.maxNorthingM) ||
    bounds.minEastingM >= bounds.maxEastingM ||
    bounds.minNorthingM >= bounds.maxNorthingM
  ) {
    fail(
      "invalid_render_tile_index",
      "Every render tile requires stable grid coordinates and EPSG:32649 bounds.",
    );
  }
}

function meshBucket() {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function tileFrame(tile, origin) {
  const localOrigin = {
    crs: "EPSG:32649",
    eastingM: (tile.bounds.minEastingM + tile.bounds.maxEastingM) / 2,
    northingM: (tile.bounds.minNorthingM + tile.bounds.maxNorthingM) / 2,
    elevationM: 0,
  };
  return {
    localOrigin,
    minX: tile.bounds.minEastingM - origin.eastingM,
    maxX: tile.bounds.maxEastingM - origin.eastingM,
    minZ: origin.northingM - tile.bounds.maxNorthingM,
    maxZ: origin.northingM - tile.bounds.minNorthingM,
    anchorX: localOrigin.eastingM - origin.eastingM,
    anchorZ: origin.northingM - localOrigin.northingM,
  };
}

function vertex(bucket, index) {
  return {
    position: bucket.positions.slice(index * 3, index * 3 + 3),
    normal: bucket.normals.slice(index * 3, index * 3 + 3),
    uv: bucket.uvs.slice(index * 2, index * 2 + 2),
  };
}

function interpolate(left, right, ratio) {
  const mix = (first, second) =>
    first.map((value, index) => value + (second[index] - value) * ratio);
  const normal = mix(left.normal, right.normal);
  const length = Math.hypot(...normal) || 1;
  return {
    position: mix(left.position, right.position),
    normal: normal.map((value) => value / length),
    uv: mix(left.uv, right.uv),
  };
}

function clipAgainstPlane(polygon, coordinateIndex, boundary, keepGreater) {
  if (polygon.length === 0) return polygon;
  const result = [];
  const inside = (candidate) =>
    keepGreater
      ? candidate.position[coordinateIndex] >= boundary - CLIP_EPSILON_M
      : candidate.position[coordinateIndex] <= boundary + CLIP_EPSILON_M;
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const previous = polygon[(index + polygon.length - 1) % polygon.length];
    const currentInside = inside(current);
    const previousInside = inside(previous);
    if (currentInside !== previousInside) {
      const denominator =
        current.position[coordinateIndex] - previous.position[coordinateIndex];
      const ratio =
        Math.abs(denominator) <= CLIP_EPSILON_M
          ? 0
          : (boundary - previous.position[coordinateIndex]) / denominator;
      const intersection = interpolate(previous, current, ratio);
      intersection.position[coordinateIndex] = boundary;
      result.push(intersection);
    }
    if (currentInside) result.push(current);
  }
  return result;
}

function clipTriangle(vertices, frame) {
  let polygon = vertices;
  polygon = clipAgainstPlane(polygon, 0, frame.minX, true);
  polygon = clipAgainstPlane(polygon, 0, frame.maxX, false);
  polygon = clipAgainstPlane(polygon, 2, frame.minZ, true);
  polygon = clipAgainstPlane(polygon, 2, frame.maxZ, false);
  return polygon;
}

function triangleArea(first, second, third) {
  const left = first.position;
  const right = second.position;
  const last = third.position;
  const ab = [right[0] - left[0], right[1] - left[1], right[2] - left[2]];
  const ac = [last[0] - left[0], last[1] - left[1], last[2] - left[2]];
  return (
    Math.hypot(
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ) / 2
  );
}

function coordinateOnGrid(value, tileSizeM) {
  return (
    Math.abs(value / tileSizeM - Math.round(value / tileSizeM)) <=
    CLIP_EPSILON_M
  );
}

function coplanarOwnerMatches(vertices, tile, origin, tileSizeM) {
  const eastings = vertices.map(
    ({ position }) => origin.eastingM + position[0],
  );
  const northings = vertices.map(
    ({ position }) => origin.northingM - position[2],
  );
  const sameEasting =
    Math.max(...eastings) - Math.min(...eastings) <= CLIP_EPSILON_M;
  if (sameEasting && coordinateOnGrid(eastings[0], tileSizeM)) {
    if (tile.grid.eastingIndex !== Math.floor(eastings[0] / tileSizeM)) {
      return false;
    }
  }
  const sameNorthing =
    Math.max(...northings) - Math.min(...northings) <= CLIP_EPSILON_M;
  if (sameNorthing && coordinateOnGrid(northings[0], tileSizeM)) {
    if (tile.grid.northingIndex !== Math.floor(northings[0] / tileSizeM)) {
      return false;
    }
  }
  return true;
}

function addTriangle(bucket, vertices, frame) {
  if (triangleArea(vertices[0], vertices[1], vertices[2]) <= CLIP_EPSILON_M) {
    return false;
  }
  const start = bucket.positions.length / 3;
  for (const entry of vertices) {
    bucket.positions.push(
      entry.position[0] - frame.anchorX,
      entry.position[1],
      entry.position[2] - frame.anchorZ,
    );
    bucket.normals.push(...entry.normal);
    bucket.uvs.push(...entry.uv);
  }
  bucket.indices.push(start, start + 1, start + 2);
  return true;
}

function rounded(value) {
  return Math.round(value / SIGNATURE_PRECISION_M);
}

function pointSignature(vertex) {
  return vertex.position.map(rounded).join(":");
}

function edgeSignature(materialName, triangleId, left, right) {
  const points = [pointSignature(left), pointSignature(right)].sort();
  return `${materialName}|${triangleId}|${points.join("|")}`;
}

function boundaryEdges({ polygon, vertices, frame, materialName, triangleId }) {
  const originalX = vertices.map(({ position }) => position[0]);
  const originalZ = vertices.map(({ position }) => position[2]);
  const strictCrossing = {
    minX:
      Math.min(...originalX) < frame.minX - CLIP_EPSILON_M &&
      Math.max(...originalX) > frame.minX + CLIP_EPSILON_M,
    maxX:
      Math.min(...originalX) < frame.maxX - CLIP_EPSILON_M &&
      Math.max(...originalX) > frame.maxX + CLIP_EPSILON_M,
    minZ:
      Math.min(...originalZ) < frame.minZ - CLIP_EPSILON_M &&
      Math.max(...originalZ) > frame.minZ + CLIP_EPSILON_M,
    maxZ:
      Math.min(...originalZ) < frame.maxZ - CLIP_EPSILON_M &&
      Math.max(...originalZ) > frame.maxZ + CLIP_EPSILON_M,
  };
  const result = [];
  for (let index = 0; index < polygon.length; index += 1) {
    const left = polygon[index];
    const right = polygon[(index + 1) % polygon.length];
    for (const boundary of [
      { key: "minX", axis: "easting", coordinateM: frame.minX },
      { key: "maxX", axis: "easting", coordinateM: frame.maxX },
      { key: "minZ", axis: "northing", coordinateM: frame.minZ },
      { key: "maxZ", axis: "northing", coordinateM: frame.maxZ },
    ]) {
      const component = boundary.axis === "easting" ? 0 : 2;
      if (
        strictCrossing[boundary.key] &&
        Math.abs(left.position[component] - boundary.coordinateM) <=
          CLIP_EPSILON_M &&
        Math.abs(right.position[component] - boundary.coordinateM) <=
          CLIP_EPSILON_M &&
        Math.hypot(
          right.position[0] - left.position[0],
          right.position[1] - left.position[1],
          right.position[2] - left.position[2],
        ) > CLIP_EPSILON_M
      ) {
        result.push({
          axis: boundary.axis,
          coordinateM: boundary.coordinateM,
          materialName,
          signature: edgeSignature(materialName, triangleId, left, right),
        });
      }
    }
  }
  return result;
}

function triangleEnvelope(vertices) {
  const x = vertices.map(({ position }) => position[0]);
  const z = vertices.map(({ position }) => position[2]);
  return {
    minX: Math.min(...x),
    maxX: Math.max(...x),
    minZ: Math.min(...z),
    maxZ: Math.max(...z),
  };
}

function envelopeIntersectsFrame(envelope, frame) {
  return (
    envelope.minX <= frame.maxX + CLIP_EPSILON_M &&
    envelope.maxX >= frame.minX - CLIP_EPSILON_M &&
    envelope.minZ <= frame.maxZ + CLIP_EPSILON_M &&
    envelope.maxZ >= frame.minZ - CLIP_EPSILON_M
  );
}

function spatialCellRange(envelope, cellSizeM) {
  const minimumEastingIndex = Math.floor(envelope.minX / cellSizeM);
  const maximumEastingIndex = Math.floor(envelope.maxX / cellSizeM);
  const minimumNorthingIndex = Math.floor(envelope.minZ / cellSizeM);
  const maximumNorthingIndex = Math.floor(envelope.maxZ / cellSizeM);
  if (
    !Number.isSafeInteger(minimumEastingIndex) ||
    !Number.isSafeInteger(maximumEastingIndex) ||
    !Number.isSafeInteger(minimumNorthingIndex) ||
    !Number.isSafeInteger(maximumNorthingIndex)
  ) {
    return null;
  }
  const eastingCount = maximumEastingIndex - minimumEastingIndex + 1;
  const northingCount = maximumNorthingIndex - minimumNorthingIndex + 1;
  const cellCount = eastingCount * northingCount;
  if (
    !Number.isSafeInteger(cellCount) ||
    cellCount <= 0 ||
    cellCount > MAX_ENUMERATED_SPATIAL_CELLS
  ) {
    return null;
  }
  return {
    minimumEastingIndex,
    maximumEastingIndex,
    minimumNorthingIndex,
    maximumNorthingIndex,
  };
}

function spatialCellKey(eastingIndex, northingIndex) {
  return `${eastingIndex}:${northingIndex}`;
}

function forEachSpatialCell(range, visit) {
  for (
    let eastingIndex = range.minimumEastingIndex;
    eastingIndex <= range.maximumEastingIndex;
    eastingIndex += 1
  ) {
    for (
      let northingIndex = range.minimumNorthingIndex;
      northingIndex <= range.maximumNorthingIndex;
      northingIndex += 1
    ) {
      visit(spatialCellKey(eastingIndex, northingIndex));
    }
  }
}

function expandedEnvelope(envelope) {
  return {
    minX: envelope.minX - CLIP_EPSILON_M,
    maxX: envelope.maxX + CLIP_EPSILON_M,
    minZ: envelope.minZ - CLIP_EPSILON_M,
    maxZ: envelope.maxZ + CLIP_EPSILON_M,
  };
}

// Index the tile core AABBs in release-local metre cells. The epsilon-expanded
// entries intentionally over-select both sides of an exact seam; the existing
// clipper and half-open coplanar ownership rule remain the semantic authority.
function createTileCandidateIndex(tileEntries, tileSizeM) {
  const cellSizeM =
    Math.abs(tileSizeM) > CLIP_EPSILON_M ? Math.abs(tileSizeM) : 1;
  const entriesByCell = new Map();
  const overflowEntries = [];
  for (const entry of tileEntries) {
    const range = spatialCellRange(
      expandedEnvelope({
        minX: entry.frame.minX,
        maxX: entry.frame.maxX,
        minZ: entry.frame.minZ,
        maxZ: entry.frame.maxZ,
      }),
      cellSizeM,
    );
    if (!range) {
      overflowEntries.push(entry);
      continue;
    }
    forEachSpatialCell(range, (key) => {
      const entries = entriesByCell.get(key) || [];
      entries.push(entry);
      entriesByCell.set(key, entries);
    });
  }

  return (vertices) => {
    const envelope = triangleEnvelope(vertices);
    const range = spatialCellRange(expandedEnvelope(envelope), cellSizeM);
    if (!range) {
      // A pathological triangle must not cause an unbounded cell walk. Fall
      // back to one deterministic AABB pass for this triangle only.
      return tileEntries.filter((entry) =>
        envelopeIntersectsFrame(envelope, entry.frame),
      );
    }
    const candidates = [];
    const seenOrders = new Set();
    const include = (entry) => {
      if (
        seenOrders.has(entry.order) ||
        !envelopeIntersectsFrame(envelope, entry.frame)
      ) {
        return;
      }
      seenOrders.add(entry.order);
      candidates.push(entry);
    };
    forEachSpatialCell(range, (key) => {
      for (const entry of entriesByCell.get(key) || []) include(entry);
    });
    for (const entry of overflowEntries) include(entry);
    return candidates.sort((left, right) => left.order - right.order);
  };
}

function validatePartition(tiles, tileIndex, origin) {
  const tileById = new Map(tiles.map((tile) => [tile.tileId, tile]));
  let boundsChecks = 0;
  let boundsFailures = 0;
  for (const tile of tiles) {
    const indexed = tileIndex.tiles.find(({ id }) => id === tile.tileId);
    for (const bucket of Object.values(tile.buckets)) {
      for (let offset = 0; offset < bucket.positions.length; offset += 3) {
        boundsChecks += 1;
        const eastingM = tile.localOrigin.eastingM + bucket.positions[offset];
        const northingM =
          tile.localOrigin.northingM - bucket.positions[offset + 2];
        if (
          eastingM < indexed.bounds.minEastingM - CLIP_EPSILON_M ||
          eastingM > indexed.bounds.maxEastingM + CLIP_EPSILON_M ||
          northingM < indexed.bounds.minNorthingM - CLIP_EPSILON_M ||
          northingM > indexed.bounds.maxNorthingM + CLIP_EPSILON_M
        ) {
          boundsFailures += 1;
        }
      }
    }
  }

  let seamSignatureChecks = 0;
  let seamSignatureFailures = 0;
  let seamsWithGeometry = 0;
  let nonGroundSeamSignatureChecks = 0;
  let nonGroundSeamSignatureFailures = 0;
  let seamsWithNonGroundGeometry = 0;
  const nonGroundMaterials = new Set();
  for (const seam of tileIndex.seams) {
    const [left, right] = seam.tileIds.map((id) => tileById.get(id));
    if (!left || !right) {
      seamSignatureFailures += 1;
      continue;
    }
    const coordinateLocal =
      seam.axis === "easting"
        ? seam.boundary.minEastingM - origin.eastingM
        : origin.northingM - seam.boundary.minNorthingM;
    const boundaryEntries = [left, right].map((tile) =>
      tile.boundaryEdges.filter(
        (edge) =>
          edge.axis === seam.axis &&
          Math.abs(edge.coordinateM - coordinateLocal) <= CLIP_EPSILON_M,
      ),
    );
    const signatures = boundaryEntries.map(
      (entries) => new Set(entries.map(({ signature }) => signature)),
    );
    const union = new Set([...signatures[0], ...signatures[1]]);
    if (union.size > 0) seamsWithGeometry += 1;
    for (const signature of union) {
      seamSignatureChecks += 1;
      if (!signatures[0].has(signature) || !signatures[1].has(signature)) {
        seamSignatureFailures += 1;
      }
    }
    const nonGroundSignatures = boundaryEntries.map(
      (entries) =>
        new Set(
          entries
            .filter(({ materialName }) => materialName !== "ground")
            .map(({ signature, materialName }) => {
              nonGroundMaterials.add(materialName);
              return signature;
            }),
        ),
    );
    const nonGroundUnion = new Set([
      ...nonGroundSignatures[0],
      ...nonGroundSignatures[1],
    ]);
    if (nonGroundUnion.size > 0) seamsWithNonGroundGeometry += 1;
    for (const signature of nonGroundUnion) {
      nonGroundSeamSignatureChecks += 1;
      if (
        !nonGroundSignatures[0].has(signature) ||
        !nonGroundSignatures[1].has(signature)
      ) {
        nonGroundSeamSignatureFailures += 1;
      }
    }
  }
  const totalFailures = boundsFailures + seamSignatureFailures;
  return deepFreeze({
    status: totalFailures === 0 ? "pass" : "fail",
    policy: "triangle-core-aabb-clip-v1",
    boundaryOwnership: "half-open-min-inclusive-max-exclusive-v1",
    toleranceM: SIGNATURE_PRECISION_M,
    tileCount: tiles.length,
    seamCount: tileIndex.seams.length,
    seamsWithGeometry,
    boundsChecks,
    boundsFailures,
    seamSignatureChecks,
    seamSignatureFailures,
    seamsWithNonGroundGeometry,
    nonGroundSeamSignatureChecks,
    nonGroundSeamSignatureFailures,
    nonGroundMaterials: [...nonGroundMaterials].sort(),
  });
}

/**
 * Deterministically partitions complete release-origin mesh buckets into core
 * tile AABBs. Positive-area geometry is clipped, while geometry exactly on a
 * grid boundary follows half-open UTM ownership so two loaded tiles never
 * render the same surface.
 */
export function partitionMeshBucketsToWorldTiles({
  buckets,
  tileIndex,
  origin,
}) {
  validateOrigin(origin);
  if (
    !buckets ||
    typeof buckets !== "object" ||
    Array.isArray(buckets) ||
    !tileIndex ||
    !Array.isArray(tileIndex.tiles) ||
    !Array.isArray(tileIndex.seams) ||
    !Number.isFinite(tileIndex.grid?.tileSizeM)
  ) {
    fail(
      "invalid_render_tile_input",
      "Render tile partitioning requires mesh buckets and a world tile index.",
    );
  }
  const materialNames = Object.keys(buckets);
  for (const materialName of materialNames) {
    validateBucket(buckets[materialName], materialName);
  }
  for (const tile of tileIndex.tiles) validateTile(tile);

  const tileEntries = tileIndex.tiles.map((tile, order) => {
    const frame = tileFrame(tile, origin);
    return {
      order,
      tile,
      frame,
      output: Object.fromEntries(
        materialNames.map((materialName) => [materialName, meshBucket()]),
      ),
      boundary: [],
    };
  });
  const candidatesForTriangle = createTileCandidateIndex(
    tileEntries,
    tileIndex.grid.tileSizeM,
  );
  for (const materialName of materialNames) {
    const source = buckets[materialName];
    for (let offset = 0; offset < source.indices.length; offset += 3) {
      const vertices = source.indices
        .slice(offset, offset + 3)
        .map((index) => vertex(source, index));
      const triangleId = `${materialName}-${offset / 3}`;
      for (const entry of candidatesForTriangle(vertices)) {
        if (
          !coplanarOwnerMatches(
            vertices,
            entry.tile,
            origin,
            tileIndex.grid.tileSizeM,
          )
        ) {
          continue;
        }
        const polygon = clipTriangle(vertices, entry.frame);
        if (polygon.length < 3) continue;
        entry.boundary.push(
          ...boundaryEdges({
            polygon,
            vertices,
            frame: entry.frame,
            materialName,
            triangleId,
          }),
        );
        for (let index = 1; index < polygon.length - 1; index += 1) {
          addTriangle(
            entry.output[materialName],
            [polygon[0], polygon[index], polygon[index + 1]],
            entry.frame,
          );
        }
      }
    }
  }
  const tiles = tileEntries.map(({ tile, frame, output, boundary }) => {
    const vertexCount = Object.values(output).reduce(
      (count, bucket) => count + bucket.positions.length / 3,
      0,
    );
    const triangleCount = Object.values(output).reduce(
      (count, bucket) => count + bucket.indices.length / 3,
      0,
    );
    const geometryBytes = Object.values(output).reduce(
      (count, bucket) =>
        count +
        (bucket.positions.length +
          bucket.normals.length +
          bucket.uvs.length +
          bucket.indices.length) *
          4,
      0,
    );
    return {
      tileId: tile.id,
      localOrigin: frame.localOrigin,
      buckets: output,
      boundaryEdges: boundary,
      stats: { vertexCount, triangleCount, geometryBytes },
    };
  });
  const validation = validatePartition(tiles, tileIndex, origin);
  if (validation.status !== "pass") {
    fail(
      "render_tile_seam_validation_failed",
      "Generated render tiles failed core-bounds or physical-seam validation.",
    );
  }
  return { tiles, validation };
}

export const RENDER_TILE_POLICY = deepFreeze({
  clipping: "triangle-core-aabb-clip-v1",
  boundaryOwnership: "half-open-min-inclusive-max-exclusive-v1",
  toleranceM: SIGNATURE_PRECISION_M,
});
