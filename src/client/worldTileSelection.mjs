// @ts-check

import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";

const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SHA256_PATTERN = /^sha256:[a-f0-9]{64}$/;
const CATALOG_KIND = "world-render-product-catalog";
const SELECTION_KIND = "world-render-product-selection";
const SUPPORTED_INDEX_SCHEMAS = new Set([1, 2, 3]);
const RESIDENCY_STATES = new Set(["loading", "resident"]);
const BUILDING_PRESENTATION_MEDIA_TYPE =
  "application/vnd.vincity.building-presentation+json";
const BUILDING_PRESENTATION_KIND = "canonical-building-presentation-input";
const BUILDING_PRESENTATION_OWNERSHIP_RULE =
  "geometry-vertex-mean-half-open-tile-v1";

const DEFAULT_MAX_PRODUCTS = 24;
const DEFAULT_MAX_DECODED_BYTES = 64 * 1024 * 1024;
const DEFAULT_MAX_GPU_BYTES = 256 * 1024 * 1024;

/**
 * @typedef {{
 *   crs: "EPSG:32649",
 *   eastingM: number,
 *   northingM: number
 * }} CanonicalPoint
 *
 * @typedef {{
 *   crs: "EPSG:32649",
 *   minEastingM: number,
 *   minNorthingM: number,
 *   maxEastingM: number,
 *   maxNorthingM: number
 * }} CanonicalBounds
 *
 * @typedef {{
 *   residencyKey: string,
 *   tileId: string,
 *   productKey: string,
 *   role: "render",
 *   lodId: string,
 *   artifactId: string,
 *   artifact: {id: string, mediaType: string, digest: string, bytes: number, url: string},
 *   localOrigin: CanonicalPoint & {elevationM: number},
 *   estimatedDecodedBytes: number,
 *   estimatedGpuBytes: number,
 *   buildingPresentation?: {productKind: string, artifactId: string, artifact: {id: string, mediaType: string, digest: string, bytes: number, url: string}, canonicalFeatureCount: number, placementCount: number, ownershipRule: string}
 * }} WorldRenderProduct
 *
 * @typedef {{
 *   schemaVersion: number,
 *   productKind: string,
 *   releaseId: string,
 *   lods: Array<{id: string, level: number, minViewDistanceM: number, maxViewDistanceM: number | null}>,
 *   tiles: Array<{id: string, bounds: CanonicalBounds, neighborTileIds: string[], products: WorldRenderProduct[]}>,
 *   products: WorldRenderProduct[]
 * }} WorldProductCatalog
 */

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function validIdentifier(value) {
  return (
    typeof value === "string" &&
    value.length <= 240 &&
    IDENTIFIER_PATTERN.test(value)
  );
}

function finiteCanonicalPoint(point) {
  return (
    point &&
    typeof point === "object" &&
    !Array.isArray(point) &&
    point.crs === "EPSG:32649" &&
    Number.isFinite(point.eastingM) &&
    Number.isFinite(point.northingM)
  );
}

function canonicalBounds(bounds, label) {
  if (
    !bounds ||
    typeof bounds !== "object" ||
    Array.isArray(bounds) ||
    bounds.crs !== "EPSG:32649" ||
    !Number.isFinite(bounds.minEastingM) ||
    !Number.isFinite(bounds.maxEastingM) ||
    !Number.isFinite(bounds.minNorthingM) ||
    !Number.isFinite(bounds.maxNorthingM) ||
    bounds.minEastingM >= bounds.maxEastingM ||
    bounds.minNorthingM >= bounds.maxNorthingM
  ) {
    fail(
      "invalid_world_product_catalog",
      `${label} must contain finite, ordered EPSG:32649 bounds.`,
    );
  }
  return {
    crs: "EPSG:32649",
    minEastingM: bounds.minEastingM,
    minNorthingM: bounds.minNorthingM,
    maxEastingM: bounds.maxEastingM,
    maxNorthingM: bounds.maxNorthingM,
  };
}

function selectionBounds(bounds) {
  try {
    return canonicalBounds(bounds, "Overview selection");
  } catch (error) {
    if (error instanceof EngineContractError) {
      fail(
        "invalid_world_tile_selection",
        "Overview selection requires finite, ordered EPSG:32649 bounds.",
      );
    }
    throw error;
  }
}

function assertCatalog(catalog) {
  if (
    !catalog ||
    typeof catalog !== "object" ||
    catalog.productKind !== CATALOG_KIND ||
    !validIdentifier(catalog.releaseId) ||
    !Array.isArray(catalog.lods) ||
    !Array.isArray(catalog.tiles) ||
    !Array.isArray(catalog.products)
  ) {
    fail(
      "invalid_world_product_catalog",
      "World tile selection requires a validated render-product catalog.",
    );
  }
}

function artifactDescriptor(artifact) {
  if (
    !artifact ||
    typeof artifact !== "object" ||
    Array.isArray(artifact) ||
    !validIdentifier(artifact.id) ||
    typeof artifact.mediaType !== "string" ||
    artifact.mediaType.length === 0 ||
    artifact.mediaType.length > 160 ||
    !SHA256_PATTERN.test(artifact.digest || "") ||
    !Number.isSafeInteger(artifact.bytes) ||
    artifact.bytes <= 0 ||
    typeof artifact.url !== "string" ||
    artifact.url.length === 0 ||
    artifact.url.length > 2_048
  ) {
    fail(
      "invalid_world_product_catalog",
      "Every world artifact needs a safe ID, media type, URL, byte size, and SHA-256 digest.",
    );
  }
  return {
    id: artifact.id,
    mediaType: artifact.mediaType,
    digest: artifact.digest,
    bytes: artifact.bytes,
    url: artifact.url,
  };
}

function lodDescriptor(lod) {
  if (
    !lod ||
    typeof lod !== "object" ||
    Array.isArray(lod) ||
    !validIdentifier(lod.id) ||
    !Number.isSafeInteger(lod.level) ||
    lod.level < 0 ||
    !Number.isFinite(lod.minViewDistanceM) ||
    lod.minViewDistanceM < 0 ||
    (lod.maxViewDistanceM !== null &&
      (!Number.isFinite(lod.maxViewDistanceM) ||
        lod.maxViewDistanceM < lod.minViewDistanceM)) ||
    !Array.isArray(lod.productRoles) ||
    !lod.productRoles.includes("render")
  ) {
    fail(
      "invalid_world_product_catalog",
      "Render LODs require stable IDs, unique levels, ordered distances, and the render role.",
    );
  }
  return {
    id: lod.id,
    level: lod.level,
    minViewDistanceM: lod.minViewDistanceM,
    maxViewDistanceM: lod.maxViewDistanceM,
  };
}

function localOrigin(origin, tileId, productKey) {
  if (
    !origin ||
    typeof origin !== "object" ||
    Array.isArray(origin) ||
    origin.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    !Number.isFinite(origin.elevationM) ||
    origin.eastingM < 100_000 ||
    origin.eastingM > 900_000 ||
    origin.northingM < 0 ||
    origin.northingM > 10_000_000
  ) {
    fail(
      "invalid_world_product_reference",
      `${tileId}/${productKey} requires a finite EPSG:32649 local origin.`,
    );
  }
  return {
    crs: "EPSG:32649",
    eastingM: origin.eastingM,
    northingM: origin.northingM,
    elevationM: origin.elevationM,
  };
}

function positiveEstimate(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail(
      "invalid_world_product_reference",
      `${label} must be a positive safe-integer byte estimate.`,
    );
  }
  return value;
}

function buildingPresentationDescriptor(
  input,
  artifactById,
  tileId,
  schemaVersion,
) {
  if (input === undefined) {
    return null;
  }
  if (
    schemaVersion !== 3 ||
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    input.productKind !== BUILDING_PRESENTATION_KIND ||
    !validIdentifier(input.artifactId) ||
    !Number.isSafeInteger(input.canonicalFeatureCount) ||
    input.canonicalFeatureCount < 0 ||
    input.canonicalFeatureCount > 4_096 ||
    !Number.isSafeInteger(input.placementCount) ||
    input.placementCount < input.canonicalFeatureCount ||
    input.placementCount > 4_096 ||
    input.ownershipRule !== BUILDING_PRESENTATION_OWNERSHIP_RULE
  ) {
    fail(
      "invalid_world_product_reference",
      `Tile ${tileId} contains an invalid building-presentation reference.`,
    );
  }
  const artifact = artifactById.get(input.artifactId);
  if (!artifact || artifact.mediaType !== BUILDING_PRESENTATION_MEDIA_TYPE) {
    fail(
      "invalid_world_product_reference",
      `Tile ${tileId} references a missing building-presentation artifact.`,
    );
  }
  return {
    productKind: input.productKind,
    artifactId: input.artifactId,
    artifact,
    canonicalFeatureCount: input.canonicalFeatureCount,
    placementCount: input.placementCount,
    ownershipRule: input.ownershipRule,
  };
}

/**
 * Returns the stable runtime key for one tile-scoped product. Product keys may
 * repeat between tiles; the tile ID is therefore part of cache identity.
 * @param {string} tileId
 * @param {string} productKey
 * @returns {string}
 */
export function worldTileProductResidencyKey(tileId, productKey) {
  if (!validIdentifier(tileId) || !validIdentifier(productKey)) {
    fail(
      "invalid_world_product_reference",
      "World tile and product IDs must be lowercase kebab-case identifiers.",
    );
  }
  return `${tileId}/${productKey}`;
}

/**
 * Validates and joins immutable manifest artifacts to tile render products.
 * The returned catalog contains JSON values only and has no renderer objects.
 * @param {{manifest: *, tileIndex: *}} input
 * @returns {Readonly<WorldProductCatalog>}
 */
export function createWorldProductCatalog(input) {
  let manifest;
  let tileIndex;
  try {
    ({ manifest, tileIndex } = cloneJson(input, "world product catalog input"));
  } catch {
    fail(
      "invalid_world_product_catalog",
      "World product catalog input must contain finite JSON values.",
    );
  }
  if (
    manifest?.schemaVersion !== 1 ||
    !validIdentifier(manifest.releaseId) ||
    !Array.isArray(manifest.artifacts) ||
    !SUPPORTED_INDEX_SCHEMAS.has(tileIndex?.schemaVersion) ||
    tileIndex.productKind !== "world-tile-index" ||
    tileIndex.releaseId !== manifest.releaseId ||
    tileIndex.coordinateSystem?.crs !== "EPSG:32649" ||
    tileIndex.coordinateSystem?.origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(tileIndex.coordinateSystem.origin.eastingM) ||
    !Number.isFinite(tileIndex.coordinateSystem.origin.northingM) ||
    !Array.isArray(tileIndex.lods) ||
    tileIndex.lods.length === 0 ||
    !Array.isArray(tileIndex.tiles) ||
    tileIndex.tiles.length === 0 ||
    !Number.isFinite(tileIndex.grid?.tileSizeM) ||
    tileIndex.grid.tileSizeM <= 0 ||
    !Number.isFinite(tileIndex.grid?.processingBufferM) ||
    tileIndex.grid.processingBufferM < 0
  ) {
    fail(
      "invalid_world_product_catalog",
      "Manifest and tile index metadata are missing or incompatible.",
    );
  }

  const artifacts = manifest.artifacts.map(artifactDescriptor);
  const artifactById = new Map();
  for (const artifact of artifacts) {
    if (artifactById.has(artifact.id)) {
      fail(
        "invalid_world_product_catalog",
        `Duplicate world artifact ID: ${artifact.id}.`,
      );
    }
    artifactById.set(artifact.id, artifact);
  }

  const lods = tileIndex.lods.map(lodDescriptor);
  const lodById = new Map();
  const lodLevels = new Set();
  for (const lod of lods) {
    if (lodById.has(lod.id) || lodLevels.has(lod.level)) {
      fail(
        "invalid_world_product_catalog",
        "Render LOD IDs and levels must be unique.",
      );
    }
    lodById.set(lod.id, lod);
    lodLevels.add(lod.level);
  }
  lods.sort(
    (left, right) =>
      left.level - right.level || left.id.localeCompare(right.id),
  );

  const tileIds = new Set();
  const products = [];
  const tiles = tileIndex.tiles.map((sourceTile) => {
    if (
      !sourceTile ||
      typeof sourceTile !== "object" ||
      Array.isArray(sourceTile) ||
      !validIdentifier(sourceTile.id) ||
      tileIds.has(sourceTile.id) ||
      !Array.isArray(sourceTile.neighborTileIds) ||
      !Array.isArray(sourceTile.products) ||
      sourceTile.products.length === 0
    ) {
      fail(
        "invalid_world_product_catalog",
        "Every streamed tile requires a unique ID, neighbors, bounds, and render products.",
      );
    }
    tileIds.add(sourceTile.id);
    const bounds = canonicalBounds(sourceTile.bounds, `Tile ${sourceTile.id}`);
    const neighborTileIds = [...sourceTile.neighborTileIds];
    if (
      neighborTileIds.some(
        (neighborId) =>
          !validIdentifier(neighborId) || neighborId === sourceTile.id,
      ) ||
      new Set(neighborTileIds).size !== neighborTileIds.length
    ) {
      fail(
        "invalid_world_product_catalog",
        `Tile ${sourceTile.id} has invalid or duplicate neighbor references.`,
      );
    }
    neighborTileIds.sort();

    const tileProductKeys = new Set();
    const renderProducts = sourceTile.products.map((sourceProduct) => {
      if (
        !sourceProduct ||
        typeof sourceProduct !== "object" ||
        Array.isArray(sourceProduct) ||
        !validIdentifier(sourceProduct.productKey) ||
        tileProductKeys.has(sourceProduct.productKey) ||
        sourceProduct.role !== "render" ||
        !validIdentifier(sourceProduct.lodId) ||
        !lodById.has(sourceProduct.lodId) ||
        !validIdentifier(sourceProduct.artifactId)
      ) {
        fail(
          "invalid_world_product_reference",
          `Tile ${sourceTile.id} contains an invalid or duplicate render-product reference.`,
        );
      }
      const artifact = artifactById.get(sourceProduct.artifactId);
      if (!artifact) {
        fail(
          "invalid_world_product_reference",
          `Tile ${sourceTile.id} references missing artifact ${sourceProduct.artifactId}.`,
        );
      }
      tileProductKeys.add(sourceProduct.productKey);
      const buildingPresentation = buildingPresentationDescriptor(
        sourceProduct.buildingPresentation,
        artifactById,
        sourceTile.id,
        tileIndex.schemaVersion,
      );
      const product = {
        residencyKey: worldTileProductResidencyKey(
          sourceTile.id,
          sourceProduct.productKey,
        ),
        tileId: sourceTile.id,
        productKey: sourceProduct.productKey,
        role: "render",
        lodId: sourceProduct.lodId,
        artifactId: sourceProduct.artifactId,
        artifact,
        localOrigin: localOrigin(
          sourceProduct.localOrigin,
          sourceTile.id,
          sourceProduct.productKey,
        ),
        estimatedDecodedBytes: positiveEstimate(
          sourceProduct.estimatedDecodedBytes,
          `${sourceTile.id}/${sourceProduct.productKey} decoded bytes`,
        ),
        estimatedGpuBytes: positiveEstimate(
          sourceProduct.estimatedGpuBytes,
          `${sourceTile.id}/${sourceProduct.productKey} GPU bytes`,
        ),
        ...(buildingPresentation ? { buildingPresentation } : {}),
      };
      products.push(product);
      return product;
    });
    renderProducts.sort((left, right) => {
      const leftLevel = lodById.get(left.lodId).level;
      const rightLevel = lodById.get(right.lodId).level;
      return (
        leftLevel - rightLevel ||
        left.productKey.localeCompare(right.productKey)
      );
    });
    return {
      id: sourceTile.id,
      bounds,
      neighborTileIds,
      products: renderProducts,
    };
  });

  const tileById = new Map(tiles.map((tile) => [tile.id, tile]));
  for (const tile of tiles) {
    for (const neighborId of tile.neighborTileIds) {
      const neighbor = tileById.get(neighborId);
      if (!neighbor || !neighbor.neighborTileIds.includes(tile.id)) {
        fail(
          "invalid_world_product_catalog",
          `Tile ${tile.id} has an unknown or asymmetric neighbor ${neighborId}.`,
        );
      }
    }
  }
  tiles.sort((left, right) => left.id.localeCompare(right.id));
  products.sort((left, right) =>
    left.residencyKey.localeCompare(right.residencyKey),
  );

  return deepFreeze({
    schemaVersion: 1,
    productKind: CATALOG_KIND,
    releaseId: manifest.releaseId,
    coordinateSystem: {
      crs: "EPSG:32649",
      origin: {
        crs: "EPSG:32649",
        eastingM: tileIndex.coordinateSystem.origin.eastingM,
        northingM: tileIndex.coordinateSystem.origin.northingM,
      },
    },
    grid: {
      tileSizeM: tileIndex.grid.tileSizeM,
      processingBufferM: tileIndex.grid.processingBufferM,
    },
    lods,
    tiles,
    products,
  });
}

/**
 * Resolves canonical positions with minimum-inclusive, maximum-exclusive tile
 * ownership. A point on an internal boundary belongs to the east/north tile.
 * @param {WorldProductCatalog} catalog
 * @param {CanonicalPoint} position
 * @returns {WorldProductCatalog["tiles"][number] | null}
 */
export function findWorldTileAtPosition(catalog, position) {
  assertCatalog(catalog);
  if (!finiteCanonicalPoint(position)) {
    fail(
      "invalid_world_tile_selection",
      "World tile lookup requires a finite EPSG:32649 position.",
    );
  }
  return (
    catalog.tiles.find(
      ({ bounds }) =>
        position.eastingM >= bounds.minEastingM &&
        position.eastingM < bounds.maxEastingM &&
        position.northingM >= bounds.minNorthingM &&
        position.northingM < bounds.maxNorthingM,
    ) || null
  );
}

function boundsOverlap(left, right) {
  return (
    left.maxEastingM > right.minEastingM &&
    left.minEastingM < right.maxEastingM &&
    left.maxNorthingM > right.minNorthingM &&
    left.minNorthingM < right.maxNorthingM
  );
}

function clippedBounds(bounds, clip) {
  return {
    minEastingM: Math.max(bounds.minEastingM, clip.minEastingM),
    minNorthingM: Math.max(bounds.minNorthingM, clip.minNorthingM),
    maxEastingM: Math.min(bounds.maxEastingM, clip.maxEastingM),
    maxNorthingM: Math.min(bounds.maxNorthingM, clip.maxNorthingM),
  };
}

function rectanglesCoverBounds(bounds, rectangles) {
  if (rectangles.length === 0) return false;
  const eastingBreaks = [
    bounds.minEastingM,
    bounds.maxEastingM,
    ...rectangles.flatMap(({ minEastingM, maxEastingM }) => [
      minEastingM,
      maxEastingM,
    ]),
  ]
    .sort((left, right) => left - right)
    .filter(
      (value, index, values) => index === 0 || value !== values[index - 1],
    );
  for (let index = 1; index < eastingBreaks.length; index += 1) {
    const minEastingM = eastingBreaks[index - 1];
    const maxEastingM = eastingBreaks[index];
    if (maxEastingM <= minEastingM) continue;
    const eastingM = (minEastingM + maxEastingM) / 2;
    const northingSpans = rectangles
      .filter(
        (rectangle) =>
          rectangle.minEastingM <= eastingM &&
          rectangle.maxEastingM >= eastingM,
      )
      .map(({ minNorthingM, maxNorthingM }) => [minNorthingM, maxNorthingM])
      .sort(
        ([leftMinimum, leftMaximum], [rightMinimum, rightMaximum]) =>
          leftMinimum - rightMinimum || leftMaximum - rightMaximum,
      );
    let coveredNorthingM = bounds.minNorthingM;
    for (const [minNorthingM, maxNorthingM] of northingSpans) {
      if (minNorthingM > coveredNorthingM) break;
      coveredNorthingM = Math.max(coveredNorthingM, maxNorthingM);
      if (coveredNorthingM >= bounds.maxNorthingM) break;
    }
    if (coveredNorthingM < bounds.maxNorthingM) return false;
  }
  return true;
}

/**
 * Proves that an actor's next collision-query envelope is covered by resident
 * render-tile cores. This keeps whole-release collision from revealing a
 * building whose verified presentation tile has not reached the scene yet.
 */
export function worldTraversalResidency({
  catalog,
  position,
  clearanceM,
  residentTileIds,
}) {
  assertCatalog(catalog);
  if (
    !finiteCanonicalPoint(position) ||
    !Number.isFinite(clearanceM) ||
    clearanceM <= 0 ||
    clearanceM > catalog.grid.tileSizeM ||
    !Array.isArray(residentTileIds) ||
    new Set(residentTileIds).size !== residentTileIds.length
  ) {
    fail(
      "invalid_world_traversal_residency",
      "Traversal residency requires a finite position, bounded clearance, and unique resident tile IDs.",
    );
  }
  const tileIds = new Set(catalog.tiles.map(({ id }) => id));
  if (
    residentTileIds.some(
      (tileId) => typeof tileId !== "string" || !tileIds.has(tileId),
    )
  ) {
    fail(
      "invalid_world_traversal_residency",
      "Traversal residency may reference only tiles in the selected release.",
    );
  }
  const bounds = {
    crs: "EPSG:32649",
    minEastingM: position.eastingM - clearanceM,
    minNorthingM: position.northingM - clearanceM,
    maxEastingM: position.eastingM + clearanceM,
    maxNorthingM: position.northingM + clearanceM,
  };
  const requiredTiles = catalog.tiles.filter((tile) =>
    boundsOverlap(tile.bounds, bounds),
  );
  const resident = new Set(residentTileIds);
  const catalogueRectangles = requiredTiles.map(({ bounds: tileBounds }) =>
    clippedBounds(tileBounds, bounds),
  );
  const residentRectangles = requiredTiles
    .filter(({ id }) => resident.has(id))
    .map(({ bounds: tileBounds }) => clippedBounds(tileBounds, bounds));
  const requiredTileIds = requiredTiles.map(({ id }) => id).sort();
  const missingTileIds = requiredTileIds.filter((id) => !resident.has(id));
  const catalogueCovered = rectanglesCoverBounds(bounds, catalogueRectangles);
  return deepFreeze({
    schemaVersion: 1,
    covered:
      catalogueCovered && rectanglesCoverBounds(bounds, residentRectangles),
    catalogueCovered,
    bounds,
    requiredTileIds,
    missingTileIds,
  });
}

/**
 * Returns the Euclidean distance from a canonical point to a tile AABB.
 * @param {CanonicalPoint} position
 * @param {CanonicalBounds} bounds
 * @returns {number}
 */
export function distanceToWorldTileBounds(position, bounds) {
  if (!finiteCanonicalPoint(position)) {
    fail(
      "invalid_world_tile_selection",
      "World tile distance requires a finite EPSG:32649 position.",
    );
  }
  const validated = selectionBounds(bounds);
  const eastDistance = Math.max(
    validated.minEastingM - position.eastingM,
    0,
    position.eastingM - validated.maxEastingM,
  );
  const northDistance = Math.max(
    validated.minNorthingM - position.northingM,
    0,
    position.northingM - validated.maxNorthingM,
  );
  return Math.hypot(eastDistance, northDistance);
}

function boundsIntersect(left, right) {
  return (
    left.maxEastingM > right.minEastingM &&
    left.minEastingM < right.maxEastingM &&
    left.maxNorthingM > right.minNorthingM &&
    left.minNorthingM < right.maxNorthingM
  );
}

function lodContainsDistance(lod, distanceM) {
  return (
    distanceM >= lod.minViewDistanceM &&
    (lod.maxViewDistanceM === null || distanceM <= lod.maxViewDistanceM)
  );
}

function lodDistance(lod, distanceM) {
  if (distanceM < lod.minViewDistanceM) {
    return lod.minViewDistanceM - distanceM;
  }
  if (lod.maxViewDistanceM !== null && distanceM > lod.maxViewDistanceM) {
    return distanceM - lod.maxViewDistanceM;
  }
  return 0;
}

function selectTileProduct(tile, catalog, distanceM, activeProduct) {
  const lodById = new Map(catalog.lods.map((lod) => [lod.id, lod]));
  if (
    activeProduct?.tileId === tile.id &&
    tile.products.some(
      ({ residencyKey }) => residencyKey === activeProduct.residencyKey,
    ) &&
    lodContainsDistance(lodById.get(activeProduct.lodId), distanceM)
  ) {
    return activeProduct;
  }
  return [...tile.products].sort((left, right) => {
    const leftLod = lodById.get(left.lodId);
    const rightLod = lodById.get(right.lodId);
    return (
      lodDistance(leftLod, distanceM) - lodDistance(rightLod, distanceM) ||
      leftLod.level - rightLod.level ||
      left.productKey.localeCompare(right.productKey)
    );
  })[0];
}

function selectionEntry(product, distanceM, reason, pinned, priority) {
  return {
    ...product,
    distanceM,
    reason,
    pinned,
    priority,
  };
}

function selectionSort(left, right) {
  return (
    left.priority - right.priority ||
    left.distanceM - right.distanceM ||
    left.tileId.localeCompare(right.tileId) ||
    left.productKey.localeCompare(right.productKey)
  );
}

/**
 * Selects render products without touching network, cache, or renderer state.
 * Street mode pins its containing tile and prefetches exactly one neighbor ring;
 * overview mode requires each tile intersecting its canonical view bounds.
 * @param {{
 *   catalog: WorldProductCatalog,
 *   view: {mode: "street", focus: CanonicalPoint} | {mode: "overview", focus: CanonicalPoint, bounds: CanonicalBounds},
 *   activeResidencyKeys?: string[]
 * }} input
 * @returns {Readonly<object>}
 */
export function selectWorldTileProducts({
  catalog,
  view,
  activeResidencyKeys = [],
}) {
  assertCatalog(catalog);
  if (
    !view ||
    !["overview", "street"].includes(view.mode) ||
    !finiteCanonicalPoint(view.focus) ||
    !Array.isArray(activeResidencyKeys) ||
    new Set(activeResidencyKeys).size !== activeResidencyKeys.length
  ) {
    fail(
      "invalid_world_tile_selection",
      "World selection requires a mode, canonical focus, and unique active product keys.",
    );
  }
  const productByKey = new Map(
    catalog.products.map((product) => [product.residencyKey, product]),
  );
  const activeByTile = new Map();
  for (const residencyKey of activeResidencyKeys) {
    const product = productByKey.get(residencyKey);
    if (!product || activeByTile.has(product.tileId)) {
      fail(
        "invalid_world_tile_selection",
        "Active render products must be known and unique per tile.",
      );
    }
    activeByTile.set(product.tileId, product);
  }

  const focusTile = findWorldTileAtPosition(catalog, view.focus);
  const required = [];
  const prefetch = [];
  if (view.mode === "street") {
    if (focusTile) {
      const distanceM = distanceToWorldTileBounds(view.focus, focusTile.bounds);
      const product = selectTileProduct(
        focusTile,
        catalog,
        distanceM,
        activeByTile.get(focusTile.id),
      );
      required.push(
        selectionEntry(product, distanceM, "street-focus", true, 0),
      );
      const tileById = new Map(catalog.tiles.map((tile) => [tile.id, tile]));
      for (const neighborId of focusTile.neighborTileIds) {
        const neighbor = tileById.get(neighborId);
        const neighborDistanceM = distanceToWorldTileBounds(
          view.focus,
          neighbor.bounds,
        );
        const neighborProduct = selectTileProduct(
          neighbor,
          catalog,
          neighborDistanceM,
          activeByTile.get(neighbor.id),
        );
        prefetch.push(
          selectionEntry(
            neighborProduct,
            neighborDistanceM,
            "street-neighbor",
            false,
            2,
          ),
        );
      }
    }
  } else {
    const viewBounds = selectionBounds(view.bounds);
    for (const tile of catalog.tiles) {
      if (!boundsIntersect(tile.bounds, viewBounds)) continue;
      const distanceM = distanceToWorldTileBounds(view.focus, tile.bounds);
      const product = selectTileProduct(
        tile,
        catalog,
        distanceM,
        activeByTile.get(tile.id),
      );
      required.push(
        selectionEntry(product, distanceM, "overview-visible", false, 1),
      );
    }
  }
  required.sort(selectionSort);
  prefetch.sort(selectionSort);
  const desired = [...required, ...prefetch];
  return deepFreeze({
    schemaVersion: 1,
    productKind: SELECTION_KIND,
    releaseId: catalog.releaseId,
    mode: view.mode,
    focusTileId: focusTile?.id || null,
    required,
    prefetch,
    desired,
    pinnedResidencyKeys: required
      .filter(({ pinned }) => pinned)
      .map(({ residencyKey }) => residencyKey),
  });
}

function productUsage(products) {
  return products.reduce(
    (usage, product) => ({
      products: usage.products + 1,
      decodedBytes: usage.decodedBytes + product.estimatedDecodedBytes,
      gpuBytes: usage.gpuBytes + product.estimatedGpuBytes,
    }),
    { products: 0, decodedBytes: 0, gpuBytes: 0 },
  );
}

function addUsage(usage, product) {
  return {
    products: usage.products + 1,
    decodedBytes: usage.decodedBytes + product.estimatedDecodedBytes,
    gpuBytes: usage.gpuBytes + product.estimatedGpuBytes,
  };
}

function removeUsage(usage, product) {
  return {
    products: usage.products - 1,
    decodedBytes: usage.decodedBytes - product.estimatedDecodedBytes,
    gpuBytes: usage.gpuBytes - product.estimatedGpuBytes,
  };
}

function fitsBudgets(usage, budgets) {
  return (
    usage.products <= budgets.maxProducts &&
    usage.decodedBytes <= budgets.maxDecodedBytes &&
    usage.gpuBytes <= budgets.maxGpuBytes
  );
}

function maximumUsage(left, right) {
  return {
    products: Math.max(left.products, right.products),
    decodedBytes: Math.max(left.decodedBytes, right.decodedBytes),
    gpuBytes: Math.max(left.gpuBytes, right.gpuBytes),
  };
}

function validatedBudgets(input) {
  const budgets = {
    maxProducts: input?.maxProducts ?? DEFAULT_MAX_PRODUCTS,
    maxDecodedBytes: input?.maxDecodedBytes ?? DEFAULT_MAX_DECODED_BYTES,
    maxGpuBytes: input?.maxGpuBytes ?? DEFAULT_MAX_GPU_BYTES,
  };
  if (
    !Number.isSafeInteger(budgets.maxProducts) ||
    budgets.maxProducts <= 0 ||
    !Number.isSafeInteger(budgets.maxDecodedBytes) ||
    budgets.maxDecodedBytes <= 0 ||
    !Number.isSafeInteger(budgets.maxGpuBytes) ||
    budgets.maxGpuBytes <= 0
  ) {
    fail(
      "invalid_world_tile_budget",
      "World tile budgets must be positive safe integers.",
    );
  }
  return budgets;
}

/**
 * Plans bounded residency. Existing pinned/loading products and the street
 * focus cannot be evicted. LRU ties resolve by residency key. LOD fallbacks are
 * retained until their replacement has loaded, preventing a blank swap.
 * @param {{
 *   catalog: WorldProductCatalog,
 *   selection: *,
 *   residency?: Array<{residencyKey: string, state: "loading" | "resident", lastUsedGeneration: number, pinned?: boolean}>,
 *   budgets?: {maxProducts?: number, maxDecodedBytes?: number, maxGpuBytes?: number},
 *   generation?: number
 * }} input
 * @returns {Readonly<object>}
 */
export function planWorldTileResidency({
  catalog,
  selection,
  residency = [],
  budgets: inputBudgets,
  generation = 0,
}) {
  assertCatalog(catalog);
  if (
    selection?.productKind !== SELECTION_KIND ||
    selection.releaseId !== catalog.releaseId ||
    !Array.isArray(selection.required) ||
    !Array.isArray(selection.prefetch) ||
    !Array.isArray(selection.desired) ||
    !Array.isArray(selection.pinnedResidencyKeys) ||
    !Array.isArray(residency) ||
    !Number.isSafeInteger(generation) ||
    generation < 0
  ) {
    fail(
      "invalid_world_tile_residency",
      "Residency planning requires a compatible selection, residency list, and generation.",
    );
  }
  const budgets = validatedBudgets(inputBudgets);
  const productByKey = new Map(
    catalog.products.map((product) => [product.residencyKey, product]),
  );
  const desiredKeys = new Set();
  for (const entry of selection.desired) {
    const catalogProduct = productByKey.get(entry?.residencyKey);
    if (
      !catalogProduct ||
      entry.tileId !== catalogProduct.tileId ||
      entry.productKey !== catalogProduct.productKey ||
      desiredKeys.has(entry.residencyKey)
    ) {
      fail(
        "invalid_world_tile_residency",
        "Selections must contain unique products from the supplied catalog.",
      );
    }
    desiredKeys.add(entry.residencyKey);
  }
  const requiredKeys = new Set(
    selection.required.map(({ residencyKey }) => residencyKey),
  );
  const pinnedSelectionKeys = new Set(selection.pinnedResidencyKeys);
  if (
    [...pinnedSelectionKeys].some((key) => !requiredKeys.has(key)) ||
    [...requiredKeys].some((key) => !desiredKeys.has(key))
  ) {
    fail(
      "invalid_world_tile_residency",
      "Pinned products must be required products from the current selection.",
    );
  }

  const currentByKey = new Map();
  for (const entry of residency) {
    if (
      !entry ||
      typeof entry !== "object" ||
      !productByKey.has(entry.residencyKey) ||
      currentByKey.has(entry.residencyKey) ||
      !RESIDENCY_STATES.has(entry.state) ||
      !Number.isSafeInteger(entry.lastUsedGeneration) ||
      entry.lastUsedGeneration < 0 ||
      (entry.pinned !== undefined && typeof entry.pinned !== "boolean")
    ) {
      fail(
        "invalid_world_tile_residency",
        "Resident products require unique known keys, state, usage generation, and optional pin.",
      );
    }
    currentByKey.set(entry.residencyKey, {
      residencyKey: entry.residencyKey,
      state: entry.state,
      lastUsedGeneration: entry.lastUsedGeneration,
      pinned: entry.pinned === true,
    });
  }

  const missingDesired = selection.desired.filter(
    ({ residencyKey }) => !currentByKey.has(residencyKey),
  );
  const fallbackKeys = new Set();
  for (const desired of missingDesired) {
    for (const key of currentByKey.keys()) {
      const currentProduct = productByKey.get(key);
      if (
        currentProduct.tileId === desired.tileId &&
        key !== desired.residencyKey
      ) {
        fallbackKeys.add(key);
      }
    }
  }
  const protectedKeys = new Set([
    ...requiredKeys,
    ...pinnedSelectionKeys,
    ...fallbackKeys,
  ]);
  for (const entry of currentByKey.values()) {
    if (entry.pinned || entry.state === "loading") {
      protectedKeys.add(entry.residencyKey);
    }
  }

  const evictionCandidates = [...currentByKey.values()]
    .filter(
      (entry) =>
        !desiredKeys.has(entry.residencyKey) &&
        !protectedKeys.has(entry.residencyKey) &&
        entry.state === "resident",
    )
    .sort(
      (left, right) =>
        left.lastUsedGeneration - right.lastUsedGeneration ||
        left.residencyKey.localeCompare(right.residencyKey),
    );
  const evictedKeys = new Set();
  const evictBeforeLoad = [];
  const evictAfterLoad = [];
  const loads = [];
  const blocked = [];
  const skippedPrefetch = [];
  let usage = productUsage(
    [...currentByKey.keys()].map((key) => productByKey.get(key)),
  );
  let peakUsage = { ...usage };

  const evictNextCandidate = () => {
    const candidate = evictionCandidates.find(
      ({ residencyKey }) => !evictedKeys.has(residencyKey),
    );
    if (!candidate) return false;
    evictedKeys.add(candidate.residencyKey);
    usage = removeUsage(usage, productByKey.get(candidate.residencyKey));
    evictBeforeLoad.push({
      residencyKey: candidate.residencyKey,
      reason: "budget-lru",
    });
    return true;
  };

  while (!fitsBudgets(usage, budgets) && evictNextCandidate()) {
    // Remove only unselected, unpinned LRU entries until current usage fits.
  }

  for (const desired of selection.desired) {
    if (currentByKey.has(desired.residencyKey)) continue;
    let trialUsage = addUsage(usage, desired);
    while (!fitsBudgets(trialUsage, budgets) && evictNextCandidate()) {
      trialUsage = addUsage(usage, desired);
    }
    if (!fitsBudgets(trialUsage, budgets)) {
      const failure = {
        residencyKey: desired.residencyKey,
        tileId: desired.tileId,
        lodId: desired.lodId,
        reason: "budget-exceeded",
      };
      if (requiredKeys.has(desired.residencyKey)) blocked.push(failure);
      else skippedPrefetch.push(failure);
      continue;
    }
    usage = trialUsage;
    peakUsage = maximumUsage(peakUsage, usage);
    loads.push(desired);

    const replaced = [...currentByKey.keys()]
      .filter((key) => {
        if (evictedKeys.has(key) || desiredKeys.has(key)) return false;
        const current = currentByKey.get(key);
        return (
          current.state === "resident" &&
          !current.pinned &&
          productByKey.get(key).tileId === desired.tileId
        );
      })
      .sort();
    for (const residencyKey of replaced) {
      evictedKeys.add(residencyKey);
      usage = removeUsage(usage, productByKey.get(residencyKey));
      evictAfterLoad.push({
        residencyKey,
        replacementResidencyKey: desired.residencyKey,
        reason: "lod-replaced",
      });
    }
  }

  const retain = [...currentByKey.keys()]
    .filter((key) => !evictedKeys.has(key))
    .sort();
  return deepFreeze({
    schemaVersion: 1,
    releaseId: catalog.releaseId,
    generation,
    budgets,
    retain,
    load: loads,
    evictBeforeLoad,
    evictAfterLoad,
    blocked,
    skippedPrefetch,
    usageAfterPlan: usage,
    peakUsage,
    withinBudget: fitsBudgets(usage, budgets),
    requiredReady: blocked.length === 0,
  });
}

export const WORLD_TILE_RESIDENCY_DEFAULTS = deepFreeze({
  maxProducts: DEFAULT_MAX_PRODUCTS,
  maxDecodedBytes: DEFAULT_MAX_DECODED_BYTES,
  maxGpuBytes: DEFAULT_MAX_GPU_BYTES,
  streetPrefetchRings: 1,
});
