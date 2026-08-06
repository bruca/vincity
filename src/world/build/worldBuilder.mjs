import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import {
  EngineContractError,
  assertIdentifier,
  assertVersion,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";
import { normalizeOsmSnapshot } from "./osmSnapshot.mjs";
import {
  mergeOvertureBuildingCoverage,
  normalizeOvertureBuildings,
} from "./overtureBuildings.mjs";
import { createNavigationGraph } from "./navigationGraph.mjs";
import {
  createMockBuildingProfile,
  pointIsInsideFootprint,
} from "./mockBuildingProfile.mjs";
import {
  BUILDING_DIMENSION_LIMITS,
  classifyBuildingDimensionEvidence,
} from "./buildingDimensionEvidence.mjs";
import {
  createCityBuilderVisualProfile,
  resolveCityBuilderRecipe,
} from "./cityBuilderBuildingStyle.mjs";
import { localizeWgs84, projectBoundsCenter } from "./projection.mjs";
import { createTexturedWorldRenderArtifacts } from "./texturedGlb.mjs";
import {
  attachWorldTileRenderProducts,
  createWorldTileIndex,
} from "./worldTiles.mjs";
import {
  createBuildingPresentationCollisionFootprints,
  createBuildingPresentationTileDocuments,
} from "./buildingPresentationTiles.mjs";

const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const JOB_KEYS_V1 = new Set([
  "schemaVersion",
  "jobId",
  "releaseId",
  "packId",
  "mode",
  "bounds",
  "source",
  "recipe",
]);
const JOB_KEYS_V2 = new Set([...JOB_KEYS_V1, "buildingSource"]);
const JOB_KEYS_V3 = new Set([...JOB_KEYS_V2, "tileSizeM"]);
const SOURCE_KEYS = new Set([
  "registrySourceId",
  "path",
  "sha256",
  "bytes",
  "license",
  "attribution",
  "acquiredAt",
]);
const BUILDING_SOURCE_KEYS = new Set([...SOURCE_KEYS, "datasetRelease"]);
const RECIPE_KEYS = new Set(["id", "version", "seed"]);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function assertExactKeys(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_world_build_job", `${label} must be an object.`);
  }
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length) {
    fail(
      "invalid_world_build_job",
      `${label} contains unsupported fields: ${unknown.join(", ")}.`,
    );
  }
}

function assertSafeRelativePath(value) {
  if (
    typeof value !== "string" ||
    value.length > 240 ||
    value.startsWith("/") ||
    value.includes("\\") ||
    value.split("/").some((part) => !part || part === "." || part === "..") ||
    !value.startsWith("data/world/")
  ) {
    fail(
      "unsafe_source_path",
      "World build sources must be safe relative paths below data/world/.",
    );
  }
}

function assertBounds(bounds, maximumAreaM2 = 2_000_000) {
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    bounds.some((coordinate) => !Number.isFinite(coordinate))
  ) {
    fail(
      "invalid_world_build_bounds",
      "World build bounds must contain four finite WGS84 coordinates.",
    );
  }
  const [minLon, minLat, maxLon, maxLat] = bounds;
  if (
    minLon < 108 ||
    maxLon > 114 ||
    minLat < 0 ||
    maxLat > 84 ||
    minLon >= maxLon ||
    minLat >= maxLat
  ) {
    fail(
      "invalid_world_build_bounds",
      "World build bounds must be an ordered area inside UTM zone 49N.",
    );
  }
  const southwest = localizeWgs84(
    [minLon, minLat],
    projectBoundsCenter(bounds),
  );
  const northeast = localizeWgs84(
    [maxLon, maxLat],
    projectBoundsCenter(bounds),
  );
  const areaM2 = Math.abs(
    (northeast.x - southwest.x) * (northeast.z - southwest.z),
  );
  if (areaM2 > maximumAreaM2) {
    fail(
      "world_build_area_exceeded",
      `This world build schema may cover at most ${maximumAreaM2 / 1_000_000} km².`,
    );
  }
}

export function defineWorldBuildJob(input) {
  const job = cloneJson(input, "world build job");
  const jobKeys =
    job.schemaVersion === 3
      ? JOB_KEYS_V3
      : job.schemaVersion === 2
        ? JOB_KEYS_V2
        : JOB_KEYS_V1;
  assertExactKeys(job, jobKeys, "World build job");
  if (![1, 2, 3].includes(job.schemaVersion)) {
    fail(
      "unsupported_world_build_schema",
      "World build schema must be 1, 2, or 3.",
    );
  }
  assertIdentifier(job.jobId, "world build job id");
  assertIdentifier(job.releaseId, "world release id");
  assertIdentifier(job.packId, "world pack id");
  if (!["preview", "staging"].includes(job.mode)) {
    fail(
      "invalid_world_build_mode",
      "World builds must target preview or staging.",
    );
  }
  assertBounds(job.bounds, job.schemaVersion === 3 ? 40_000_000 : 2_000_000);

  assertExactKeys(job.source, SOURCE_KEYS, "World build source");
  assertIdentifier(job.source.registrySourceId, "world source id");
  assertSafeRelativePath(job.source.path);
  if (!DIGEST_PATTERN.test(job.source.sha256)) {
    fail(
      "invalid_source_digest",
      "World build source requires a SHA-256 digest.",
    );
  }
  if (!Number.isSafeInteger(job.source.bytes) || job.source.bytes <= 0) {
    fail(
      "invalid_source_size",
      "World build source requires a positive byte size.",
    );
  }
  if (
    job.source.license !== "ODbL-1.0" ||
    job.source.attribution !== "© OpenStreetMap contributors"
  ) {
    fail(
      "unapproved_source_terms",
      "The initial builder accepts only the registered OSM ODbL source notice.",
    );
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(job.source.acquiredAt)) {
    fail(
      "invalid_source_time",
      "World build source requires an acquisition time.",
    );
  }

  if (job.schemaVersion >= 2) {
    assertExactKeys(
      job.buildingSource,
      BUILDING_SOURCE_KEYS,
      "World build building source",
    );
    assertIdentifier(
      job.buildingSource.registrySourceId,
      "world building source id",
    );
    assertSafeRelativePath(job.buildingSource.path);
    if (
      !DIGEST_PATTERN.test(job.buildingSource.sha256) ||
      !Number.isSafeInteger(job.buildingSource.bytes) ||
      job.buildingSource.bytes <= 0
    ) {
      fail(
        "invalid_building_source_integrity",
        "World building source requires a positive byte size and SHA-256 digest.",
      );
    }
    if (
      job.buildingSource.license !== "ODbL-1.0" ||
      job.buildingSource.attribution !==
        "© OpenStreetMap contributors, Overture Maps Foundation"
    ) {
      fail(
        "unapproved_source_terms",
        "The supplemental building source must retain the registered Overture ODbL notice.",
      );
    }
    if (
      !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}\.[0-9]+$/.test(
        job.buildingSource.datasetRelease,
      ) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(
        job.buildingSource.acquiredAt,
      )
    ) {
      fail(
        "invalid_building_source_release",
        "World building source requires a pinned Overture release and acquisition time.",
      );
    }
  }

  if (job.schemaVersion === 3 && job.tileSizeM !== 512) {
    fail(
      "invalid_world_tile_config",
      "City-scale schema-3 builds require 512 metre render tiles.",
    );
  }

  assertExactKeys(job.recipe, RECIPE_KEYS, "World build recipe");
  assertIdentifier(job.recipe.id, "world build recipe id");
  assertVersion(job.recipe.version, "world build recipe version");
  assertIdentifier(job.recipe.seed, "world build seed");
  const resolvedRecipe = resolveCityBuilderRecipe(job.recipe);
  if (job.schemaVersion === 3 && !resolvedRecipe.cityScale) {
    fail(
      "unsupported_world_build_recipe",
      "City-scale schema-3 builds require a city-scale streaming recipe.",
    );
  }
  return deepFreeze(job);
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function jsonBytes(value, compact = false) {
  return Buffer.from(
    `${JSON.stringify(value, null, compact ? undefined : 2)}\n`,
    "utf8",
  );
}

function parseRegisteredJson(bytes, sourcePath, errorCode, message) {
  try {
    const decoded = sourcePath.endsWith(".gz") ? gunzipSync(bytes) : bytes;
    return JSON.parse(decoded.toString("utf8"));
  } catch {
    fail(errorCode, message);
  }
}

function localCoordinates(geometry, origin) {
  if (geometry.type === "Point") {
    return localizeWgs84(geometry.coordinates, origin);
  }
  if (geometry.type === "LineString") {
    return geometry.coordinates.map((coordinate) =>
      localizeWgs84(coordinate, origin),
    );
  }
  return geometry.coordinates[0].map((coordinate) =>
    localizeWgs84(coordinate, origin),
  );
}

function artifact(id, mediaType, extension, bytes) {
  const digest = sha256(bytes);
  return {
    id,
    mediaType,
    digest: `sha256:${digest}`,
    bytes: bytes.length,
    url: `objects/${digest}.${extension}`,
  };
}

function distinctNonempty(values) {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, "vi"),
  );
}

function countValues(values) {
  return Object.fromEntries(
    [...new Set(values.filter(Boolean))]
      .sort((left, right) => left.localeCompare(right))
      .map((value) => [
        value,
        values.filter((candidate) => candidate === value).length,
      ]),
  );
}

function geometryCenter(localGeometry) {
  if (!Array.isArray(localGeometry) || localGeometry.length === 0) {
    return { x: 0, z: 0 };
  }
  const points = localGeometry.slice(
    0,
    localGeometry.length > 1 &&
      localGeometry[0].x === localGeometry.at(-1).x &&
      localGeometry[0].z === localGeometry.at(-1).z
      ? -1
      : undefined,
  );
  return {
    x: points.reduce((total, point) => total + point.x, 0) / points.length,
    z: points.reduce((total, point) => total + point.z, 0) / points.length,
  };
}

function compactSource(source) {
  return {
    registrySourceId: source.registrySourceId,
    featureId: source.featureId,
    confidence: source.confidence,
    pipeline: source.pipeline,
    ...(source.datasetRelease ? { datasetRelease: source.datasetRelease } : {}),
  };
}

function semanticBuildingSample(projectedFeatures, origin, limit) {
  const focus = localizeWgs84([109.19585, 12.24155], origin);
  return projectedFeatures
    .filter(({ kind }) => kind === "building")
    .map((feature) => {
      const center = geometryCenter(feature.localGeometry);
      return {
        feature,
        distanceM: Math.hypot(center.x - focus.x, center.z - focus.z),
      };
    })
    .sort(
      (left, right) =>
        left.distanceM - right.distanceM ||
        left.feature.id.localeCompare(right.feature.id),
    )
    .slice(0, limit)
    .map(({ feature }) => ({
      id: feature.id,
      kind: feature.kind,
      localGeometry: feature.localGeometry,
      properties: {
        name: feature.properties.name,
        nameEn: feature.properties.nameEn,
        building: feature.properties.building,
        category: feature.properties.category,
        heightM: feature.properties.heightM,
        buildingLevels: feature.properties.buildingLevels,
        sourceBuildingLevels: feature.properties.sourceBuildingLevels,
      },
      source: compactSource(feature.source),
    }));
}

function axisAlignedBounds(points) {
  return points.reduce(
    (bounds, point) => ({
      minX: Math.min(bounds.minX, point.x),
      minZ: Math.min(bounds.minZ, point.z),
      maxX: Math.max(bounds.maxX, point.x),
      maxZ: Math.max(bounds.maxZ, point.z),
    }),
    { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity },
  );
}

const COLLISION_COORDINATE_PRECISION_M = 0.01;

function collisionCoordinate(value) {
  const quantized = Number(value.toFixed(2));
  return Object.is(quantized, -0) ? 0 : quantized;
}

function pairBounds(points) {
  return points.reduce(
    (bounds, [x, z]) => ({
      minX: Math.min(bounds.minX, x),
      minZ: Math.min(bounds.minZ, z),
      maxX: Math.max(bounds.maxX, x),
      maxZ: Math.max(bounds.maxZ, z),
    }),
    { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity },
  );
}

function orderedSegment(start, end) {
  return start.x < end.x || (start.x === end.x && start.z <= end.z)
    ? [start, end]
    : [end, start];
}

function compareNumberTuples(left, right) {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return left.length - right.length;
}

function addCellReferences(cells, bounds, cellSizeM, value) {
  const minimumEastingIndex = Math.floor(bounds.minX / cellSizeM);
  const maximumEastingIndex = Math.floor(bounds.maxX / cellSizeM);
  const minimumNorthingIndex = Math.floor(bounds.minZ / cellSizeM);
  const maximumNorthingIndex = Math.floor(bounds.maxZ / cellSizeM);
  for (
    let eastingIndex = minimumEastingIndex;
    eastingIndex <= maximumEastingIndex;
    eastingIndex += 1
  ) {
    for (
      let northingIndex = minimumNorthingIndex;
      northingIndex <= maximumNorthingIndex;
      northingIndex += 1
    ) {
      const key = `${eastingIndex}:${northingIndex}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(value);
    }
  }
}

function orderedCells(cells, compareValues = null) {
  return Object.fromEntries(
    [...cells.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, values]) => [
        key,
        compareValues ? [...values].sort(compareValues) : values,
      ]),
  );
}

/**
 * Build the whole-pack v4 gameplay collision query document from the exact
 * registered model bounds and transforms used by building presentation. The
 * canonical source envelopes remain unchanged in source/semantic products;
 * the grid is only a deterministic broad phase over visible solid parts.
 * Pedestrian corridors retain the same normalized navigation centerlines and
 * sourced-or-versioned-inferred widths as the rendered roads.
 */
export function createCityScaleCollisionDocument(
  buildingCollisionFootprints,
  origin,
  roadGraph,
) {
  const cellSizeM = 128;
  const obstacles = [...buildingCollisionFootprints]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map(({ id, footprints: sourceFootprints }) => {
      const footprints = sourceFootprints.map((sourceFootprint) =>
        sourceFootprint.map(({ x, z }) => [
          collisionCoordinate(x),
          collisionCoordinate(z),
        ]),
      );
      const bounds = pairBounds(footprints.flat());
      return {
        id,
        bounds: [bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ],
        footprints,
      };
    });
  const presentationPlacementCount = obstacles.reduce(
    (total, obstacle) => total + obstacle.footprints.length,
    0,
  );
  const cells = new Map();
  obstacles.forEach(({ bounds }, obstacleIndex) => {
    addCellReferences(
      cells,
      {
        minX: bounds[0],
        minZ: bounds[1],
        maxX: bounds[2],
        maxZ: bounds[3],
      },
      cellSizeM,
      obstacleIndex,
    );
  });

  const nodeById = new Map(
    (roadGraph?.nodes || []).map((node) => [node.id, node]),
  );
  const pedestrianSegments = new Map();
  for (const edge of [...(roadGraph?.edges || [])].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    if (edge.access?.pedestrian !== true) continue;
    const start = nodeById.get(edge.from);
    const end = nodeById.get(edge.to);
    if (!start || !end) continue;
    const [first, second] = orderedSegment(start, end);
    const halfWidthM =
      Number.isFinite(edge.widthM) && edge.widthM > 0 ? edge.widthM / 2 : 1;
    const segment = [
      collisionCoordinate(first.x),
      collisionCoordinate(first.z),
      collisionCoordinate(second.x),
      collisionCoordinate(second.z),
      collisionCoordinate(halfWidthM),
    ];
    const key = segment.join(":");
    if (!pedestrianSegments.has(key)) pedestrianSegments.set(key, segment);
  }
  const corridorCells = new Map();
  for (const segment of [...pedestrianSegments.values()].sort(
    compareNumberTuples,
  )) {
    const [startX, startZ, endX, endZ, halfWidthM] = segment;
    addCellReferences(
      corridorCells,
      {
        minX: Math.min(startX, endX) - halfWidthM,
        minZ: Math.min(startZ, endZ) - halfWidthM,
        maxX: Math.max(startX, endX) + halfWidthM,
        maxZ: Math.max(startZ, endZ) + halfWidthM,
      },
      cellSizeM,
      segment,
    );
  }
  return {
    schemaVersion: 4,
    crs: "EPSG:32649-local",
    origin,
    representation: "building-presentation-footprints-grid-v1",
    cellSizeM,
    coordinatePrecisionM: COLLISION_COORDINATE_PRECISION_M,
    coordinatePrecisionRule: "decimal-to-fixed-2-v1",
    presentationRule: "kenney-complete-prefab-in-footprint-v2",
    presentationCollisionRule: "registered-model-xz-bounds-transformed-v1",
    sourceEnvelopeRelationship:
      "each-part-fitted-within-canonical-building-envelope-v1",
    presentationPlacementCount,
    obstacles,
    cells: orderedCells(cells),
    pedestrianRoadCorridors: {
      representation: "pedestrian-centerline-clearance-grid-v1",
      halfWidthRule: "generated-road-width-half-v1",
      widthEvidence: "navigation-edge-widthM-sourced-or-versioned-inference",
      segmentCount: pedestrianSegments.size,
      cells: orderedCells(corridorCells, compareNumberTuples),
    },
    limitations: [
      "Gameplay-solid building parts follow the exact admitted prefab bounds and transforms at declared centimetre precision; canonical source envelopes remain separate geographic evidence.",
      "Pedestrian road corridors are deterministic centerline metadata, not surveyed sidewalks or a pedestrian navmesh, and never override a visible building part.",
    ],
  };
}

function createRuntimeRenderTileIndex(index, buildingPresentationTiles = null) {
  const buildingPresentationByTileId = buildingPresentationTiles
    ? new Map(
        buildingPresentationTiles.documents.map((entry) => [
          entry.tileId,
          entry,
        ]),
      )
    : null;
  if (
    buildingPresentationTiles &&
    (buildingPresentationTiles.releaseId !== index.releaseId ||
      buildingPresentationTiles.tileCount !== index.tiles.length ||
      buildingPresentationByTileId.size !== index.tiles.length)
  ) {
    fail(
      "invalid_building_presentation_tiles",
      "The runtime tile index requires one building presentation document per render tile.",
    );
  }
  return {
    schemaVersion: 3,
    productKind: index.productKind,
    releaseId: index.releaseId,
    coordinateSystem: index.coordinateSystem,
    grid: index.grid,
    lods: index.lods,
    tiles: index.tiles.map(({ id, bounds, neighborTileIds, products }) => {
      const buildingPresentation = buildingPresentationByTileId?.get(id);
      if (buildingPresentationByTileId && !buildingPresentation) {
        fail(
          "invalid_building_presentation_tiles",
          `Render tile ${id} has no building presentation document.`,
        );
      }
      return {
        id,
        bounds,
        neighborTileIds,
        products: products.map((product) => ({
          ...product,
          ...(buildingPresentation
            ? {
                buildingPresentation: {
                  productKind: "canonical-building-presentation-input",
                  artifactId: buildingPresentation.artifactId,
                  canonicalFeatureCount: buildingPresentation.featureCount,
                  placementCount: buildingPresentation.placementCount,
                  ownershipRule: buildingPresentationTiles.ownershipRule,
                },
              }
            : {}),
        })),
      };
    }),
    counts: {
      tiles: index.counts.tiles,
      featureCatalogEntries: index.counts.featureCatalogEntries,
      boundaryPortals: index.counts.boundaryPortals,
      seams: index.counts.seams,
    },
    seamValidation: {
      status: index.seamValidation.status,
      tileCount: index.seamValidation.tileCount,
      seamCount: index.seamValidation.seamCount,
      boundaryPortalCount: index.seamValidation.boundaryPortalCount,
    },
    renderTileValidation: index.renderTileValidation,
    limitations: [
      "This bounded browser index carries render residency metadata only; canonical feature and pedestrian topology catalogues remain build-time validation products.",
      ...(buildingPresentationTiles
        ? [
            "Each render tile references one immutable, compact building-presentation input document so admitted cosmetic models can be streamed without changing canonical footprints or loading the whole city at startup.",
          ]
        : []),
      ...index.limitations,
    ],
  };
}

function qualitySummary(features, roadGraph) {
  const roads = features.filter(({ kind }) => kind === "road");
  const buildings = features.filter(({ kind }) => kind === "building");
  const places = features.filter(({ kind }) => kind === "place");
  const roadNames = distinctNonempty(
    roads.map(({ properties }) => properties.name),
  );
  const placeNames = distinctNonempty(
    places.map(({ properties }) => properties.name),
  );
  const buildingEvidence = buildings.map(({ properties }) =>
    classifyBuildingDimensionEvidence(properties),
  );
  const sourcedBuildingHeights = buildingEvidence.filter(
    ({ hasSourcedHeight }) => hasSourcedHeight,
  ).length;
  const sourcedRoadWidths = roads.filter(
    ({ properties }) => properties.widthRule === "osm-width",
  ).length;
  const archetypes = buildings.map(
    ({ visualProfile }) => visualProfile?.formArchetype,
  );
  const uses = buildings.map(
    ({ visualProfile }) => visualProfile?.useArchetype,
  );
  return {
    roads: {
      features: roads.length,
      namedFeatures: roads.filter(({ properties }) => properties.name).length,
      unnamedFeatures: roads.filter(({ properties }) => !properties.name)
        .length,
      uniqueNames: roadNames,
      sourcedWidths: sourcedRoadWidths,
      inferredWidths: roads.length - sourcedRoadWidths,
    },
    buildings: {
      features: buildings.length,
      sourcedHeights: sourcedBuildingHeights,
      cappedSourcedHeights: buildingEvidence.filter(
        ({ hasCappedSourcedHeight }) => hasCappedSourcedHeight,
      ).length,
      inferredHeights: buildings.length - sourcedBuildingHeights,
      sourcedLevelCounts: buildingEvidence.filter(
        ({ hasSourcedLevelCount }) => hasSourcedLevelCount,
      ).length,
      cappedSourcedLevelCounts: buildingEvidence.filter(
        ({ hasCappedSourcedLevelCount }) => hasCappedSourcedLevelCount,
      ).length,
      cappedLevelDerivedHeights: buildingEvidence.filter(
        ({ hasCappedLevelDerivedHeight }) => hasCappedLevelDerivedHeight,
      ).length,
      dimensionLimits: {
        heightM: BUILDING_DIMENSION_LIMITS.normalizedHeightM,
        sourceLevels: BUILDING_DIMENSION_LIMITS.normalizedSourceLevels,
      },
      sourcedRoofShapes: buildings.filter(
        ({ properties }) => properties.roofShape,
      ).length,
      sourcedAddresses: buildings.filter(
        ({ properties }) =>
          properties.address?.houseNumber || properties.address?.street,
      ).length,
      visualProfiles: archetypes.filter(Boolean).length,
      archetypes: countValues(archetypes),
      uses: countValues(uses),
    },
    places: {
      features: places.length,
      namedFeatures: places.filter(({ properties }) => properties.name).length,
      unnamedFeatures: places.filter(({ properties }) => !properties.name)
        .length,
      uniqueNames: placeNames,
    },
    navigation: roadGraph.counts,
  };
}

export function buildWorldPack({
  job: inputJob,
  sourceBytes,
  buildingSourceBytes = null,
}) {
  const job = defineWorldBuildJob(inputJob);
  if (!Buffer.isBuffer(sourceBytes)) {
    fail("invalid_source_bytes", "World build source must be a Buffer.");
  }
  if (
    sourceBytes.length !== job.source.bytes ||
    sha256(sourceBytes) !== job.source.sha256
  ) {
    fail(
      "source_integrity_failed",
      "World build source bytes do not match the registered size and digest.",
    );
  }
  const snapshot = parseRegisteredJson(
    sourceBytes,
    job.source.path,
    "invalid_source_json",
    "World build source is not valid JSON.",
  );
  let world = normalizeOsmSnapshot(snapshot, {
    sourceId: job.source.registrySourceId,
    bounds: job.bounds,
  });
  let buildingCollection = null;
  if (job.buildingSource) {
    if (!Buffer.isBuffer(buildingSourceBytes)) {
      fail(
        "invalid_building_source_bytes",
        "World building source must be a Buffer.",
      );
    }
    if (
      buildingSourceBytes.length !== job.buildingSource.bytes ||
      sha256(buildingSourceBytes) !== job.buildingSource.sha256
    ) {
      fail(
        "building_source_integrity_failed",
        "World building source bytes do not match the registered size and digest.",
      );
    }
    buildingCollection = parseRegisteredJson(
      buildingSourceBytes,
      job.buildingSource.path,
      "invalid_building_source_json",
      "World building source is not valid JSON.",
    );
    const buildingWorld = normalizeOvertureBuildings(buildingCollection, {
      sourceId: job.buildingSource.registrySourceId,
      datasetRelease: job.buildingSource.datasetRelease,
      bounds: job.bounds,
    });
    world = mergeOvertureBuildingCoverage(world, buildingWorld);
  }
  const origin = projectBoundsCenter(job.bounds);
  const resolvedRecipe = resolveCityBuilderRecipe(job.recipe);
  const projectedFeatures = world.features.map((feature) => ({
    id: feature.id,
    kind: feature.kind,
    localGeometry: localCoordinates(feature.geometry, origin),
    properties: feature.properties,
    source: feature.source,
  }));
  const placeFeatures = projectedFeatures.filter(
    ({ kind, localGeometry }) =>
      kind === "place" && !Array.isArray(localGeometry),
  );
  const semanticFeatures = resolvedRecipe.cityScale
    ? [
        ...projectedFeatures
          .filter(({ kind }) => kind !== "building")
          .map((feature) => ({
            ...feature,
            source: compactSource(feature.source),
          })),
        ...semanticBuildingSample(
          projectedFeatures,
          origin,
          resolvedRecipe.semanticBuildingLimit,
        ),
      ].sort((left, right) => left.id.localeCompare(right.id))
    : projectedFeatures.map((feature) => {
        if (feature.kind !== "building") return feature;
        const placeAnchors = placeFeatures
          .filter(({ localGeometry }) =>
            pointIsInsideFootprint(localGeometry, feature.localGeometry),
          )
          .map((place) => ({
            featureId: place.id,
            name: place.properties.name,
            nameEn: place.properties.nameEn,
            category: place.properties.category,
            relationship: "source-place-anchor-within-footprint",
          }));
        const mockProfile = createMockBuildingProfile(feature, placeAnchors);
        return {
          ...feature,
          mockProfile,
          visualProfile: createCityBuilderVisualProfile({
            feature,
            mockProfile,
            recipe: job.recipe,
          }),
        };
      });
  const semanticDocument = {
    schemaVersion: 1,
    releaseId: job.releaseId,
    packId: job.packId,
    coordinateSystem: {
      sourceCrs: "EPSG:4326",
      gameplayCrs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
      origin,
    },
    source: {
      registrySourceId: job.source.registrySourceId,
      sha256: job.source.sha256,
      sourceTimestamp: world.sourceTimestamp,
      attribution: job.source.attribution,
      license: job.source.license,
    },
    ...(job.buildingSource
      ? {
          buildingCoverageSource: {
            registrySourceId: job.buildingSource.registrySourceId,
            sha256: job.buildingSource.sha256,
            datasetRelease: job.buildingSource.datasetRelease,
            attribution: job.buildingSource.attribution,
            license: job.buildingSource.license,
          },
        }
      : {}),
    ...(resolvedRecipe.cityScale
      ? {
          presentation: {
            canonicalBuildingShells: "replace-streamed-kenney-v1",
            semanticBuildingSample: semanticFeatures.filter(
              ({ kind }) => kind === "building",
            ).length,
            canonicalBuildingCount: world.counts.building,
            sampleRule: "nearest-to-reviewed-downtown-focus-then-stable-id-v1",
            streamedBuildingOwnershipRule:
              "geometry-vertex-mean-half-open-tile-v1",
          },
        }
      : {}),
    features: semanticFeatures,
  };
  const roadGraph = createNavigationGraph(projectedFeatures);
  const navigationDocument = {
    schemaVersion: 1,
    crs: "EPSG:32649-local",
    origin,
    ...(resolvedRecipe.cityScale
      ? {}
      : {
          roadCenterlines: semanticDocument.features
            .filter(({ kind }) => kind === "road")
            .map(({ id, localGeometry, properties }) => ({
              id,
              points: localGeometry,
              widthM: properties.widthM,
              name: properties.name,
            })),
        }),
    roadGraph,
    safeSpawns: roadGraph.safeSpawns,
    vehicleSpawns: roadGraph.vehicleSpawns,
    limitations: [
      ...roadGraph.limitations,
      "This preview graph is not yet a pedestrian navmesh or lane-level vehicle graph.",
    ],
  };
  const logicalTileIndex = createWorldTileIndex({
    releaseId: job.releaseId,
    origin,
    features: resolvedRecipe.cityScale
      ? projectedFeatures.map((feature) => ({
          ...feature,
          source: compactSource(feature.source),
        }))
      : semanticDocument.features,
    navigationGraph: roadGraph,
    ...(job.tileSizeM ? { tileSizeM: job.tileSizeM } : {}),
  });
  const buildingPresentationTiles = resolvedRecipe.cityScale
    ? createBuildingPresentationTileDocuments({
        releaseId: job.releaseId,
        origin,
        features: projectedFeatures,
        tileIndex: logicalTileIndex,
      })
    : null;
  const collisionDocument = buildingPresentationTiles
    ? createCityScaleCollisionDocument(
        createBuildingPresentationCollisionFootprints(
          buildingPresentationTiles,
        ),
        origin,
        roadGraph,
      )
    : {
        schemaVersion: 1,
        crs: "EPSG:32649-local",
        origin,
        obstacles: semanticDocument.features
          .filter(({ kind }) => kind === "building")
          .map(({ id, localGeometry, properties }) => ({
            id,
            footprint: localGeometry,
            heightM: properties.heightM,
          })),
      };
  const render = createTexturedWorldRenderArtifacts({
    world,
    bounds: job.bounds,
    origin,
    tileIndex: logicalTileIndex,
    recipe: job.recipe,
    visualProfiles: new Map(
      semanticDocument.features
        .filter(({ kind }) => kind === "building")
        .filter(({ visualProfile }) => visualProfile)
        .map(({ id, visualProfile }) => [id, visualProfile]),
    ),
  });
  const mesh = render.worldGlb;
  const tileRenderGenerated = render.tiles.map((tile) => ({
    id: `render-street-lod0-${tile.tileId}`,
    mediaType: "model/gltf-binary",
    extension: "glb",
    bytes: tile.bytes,
  }));
  const attachedTileIndexDocument = attachWorldTileRenderProducts(
    logicalTileIndex,
    render.tiles.map((tile) => ({
      tileId: tile.tileId,
      productKey: "render-street-lod0",
      role: "render",
      lodId: "street-lod0",
      artifactId: `render-street-lod0-${tile.tileId}`,
      localOrigin: tile.localOrigin,
      estimatedDecodedBytes: tile.stats.estimatedDecodedBytes,
      estimatedGpuBytes: tile.stats.estimatedGpuBytes,
    })),
    render.validation,
  );
  const tileIndexDocument = resolvedRecipe.cityScale
    ? createRuntimeRenderTileIndex(
        attachedTileIndexDocument,
        buildingPresentationTiles,
      )
    : attachedTileIndexDocument;
  const quality = qualitySummary(
    resolvedRecipe.cityScale ? projectedFeatures : semanticDocument.features,
    roadGraph,
  );
  if (world.buildingCoverage) {
    quality.buildingCoverage = world.buildingCoverage;
  }
  quality.streaming = {
    tiles: attachedTileIndexDocument.counts.tiles,
    seams: attachedTileIndexDocument.counts.seams,
    pedestrianBoundaryPortals: attachedTileIndexDocument.counts.boundaryPortals,
    seamValidation: attachedTileIndexDocument.seamValidation.status,
    renderPhysicalSeamValidation: render.validation.status,
    renderTileArtifactsGenerated: true,
    renderStreetLod0Generated: true,
    collisionTileArtifactsGenerated: false,
    navigationTileArtifactsGenerated: false,
    pedestrianNavmeshGenerated: false,
    runtimeRenderTileStreamingEnabled: true,
    runtimeCollisionStreamingEnabled: false,
    runtimeNavigationStreamingEnabled: false,
    buildingPresentationTileArtifactsGenerated:
      buildingPresentationTiles !== null,
    buildingPresentationCanonicalCoverage:
      buildingPresentationTiles?.canonicalBuildingCount ?? 0,
    buildingPresentationMaximumFeaturesPerTile:
      buildingPresentationTiles?.maximumFeaturesPerTile ?? 0,
  };
  const reportDocument = {
    schemaVersion: 1,
    jobId: job.jobId,
    outcome: "staged",
    deterministic: true,
    publishable: false,
    reason:
      "Preview packs require geometry, visual, licence, and curator gates before publication.",
    sourceFeatureCount:
      snapshot.elements.length + (buildingCollection?.features?.length || 0),
    sourceFeatureCounts: {
      [job.source.registrySourceId]: snapshot.elements.length,
      ...(job.buildingSource
        ? {
            [job.buildingSource.registrySourceId]:
              buildingCollection?.features?.length || 0,
          }
        : {}),
    },
    normalizedFeatureCounts: world.counts,
    mesh: mesh?.stats ?? render.geometryStats,
    renderTiles: {
      lodId: "street-lod0",
      generated: true,
      tileCount: render.tiles.length,
      artifactBytes: render.tiles.reduce(
        (total, tile) => total + tile.bytes.length,
        0,
      ),
      vertexCount: render.tiles.reduce(
        (total, tile) => total + tile.stats.vertexCount,
        0,
      ),
      triangleCount: render.tiles.reduce(
        (total, tile) => total + tile.stats.triangleCount,
        0,
      ),
      validation: render.validation,
      limitations: render.limitations,
    },
    ...(buildingPresentationTiles
      ? {
          buildingPresentationTiles: {
            generated: true,
            tileCount: buildingPresentationTiles.tileCount,
            canonicalBuildingCount:
              buildingPresentationTiles.canonicalBuildingCount,
            maximumFeaturesPerTile:
              buildingPresentationTiles.maximumFeaturesPerTile,
            placementCount: buildingPresentationTiles.placementCount,
            tilePlacementReferenceCount:
              buildingPresentationTiles.tilePlacementReferenceCount,
            maximumPlacementsPerTile:
              buildingPresentationTiles.maximumPlacementsPerTile,
            minimumUniformScaleM:
              buildingPresentationTiles.minimumUniformScaleM,
            lowConfidenceScaleRule:
              buildingPresentationTiles.lowConfidenceScaleRule,
            lowConfidenceScaleFeatureIds:
              buildingPresentationTiles.lowConfidenceScaleFeatureIds,
            ownershipRule: buildingPresentationTiles.ownershipRule,
            limitations: [
              "These immutable JSON products drive both streamed building presentation and schema-4 gameplay collision; a tile whose admitted art fails is rejected rather than shown with mismatched canonical shells.",
            ],
          },
        }
      : {}),
    quality,
  };
  const sourceRegistryDocument = {
    schemaVersion: 1,
    releaseId: job.releaseId,
    sources: [
      {
        sourceId: job.source.registrySourceId,
        acquiredAt: job.source.acquiredAt,
        observedAt: world.sourceTimestamp,
        license: job.source.license,
        attribution: job.source.attribution,
        artifact: {
          sha256: job.source.sha256,
          bytes: job.source.bytes,
        },
      },
      ...(job.buildingSource
        ? [
            {
              sourceId: job.buildingSource.registrySourceId,
              acquiredAt: job.buildingSource.acquiredAt,
              observedAt: `${job.buildingSource.datasetRelease.slice(0, 10)}T00:00:00Z`,
              datasetRelease: job.buildingSource.datasetRelease,
              license: job.buildingSource.license,
              attribution: job.buildingSource.attribution,
              artifact: {
                sha256: job.buildingSource.sha256,
                bytes: job.buildingSource.bytes,
              },
            },
          ]
        : []),
    ],
  };
  const attributionText = [
    job.source.attribution,
    `Data available under ${job.source.license}: https://www.openstreetmap.org/copyright`,
    ...(job.buildingSource
      ? [
          job.buildingSource.attribution,
          `Overture Buildings ${job.buildingSource.datasetRelease} available under ${job.buildingSource.license}: https://docs.overturemaps.org/attribution/`,
        ]
      : []),
    "",
  ].join("\n");

  const compactJson = resolvedRecipe.cityScale;
  const generated = [
    ...(mesh
      ? [
          {
            id: "render-glb",
            mediaType: "model/gltf-binary",
            extension: "glb",
            bytes: mesh.bytes,
          },
        ]
      : []),
    {
      id: "semantic-scene",
      mediaType: "application/json",
      extension: "scene.json",
      bytes: jsonBytes(semanticDocument, compactJson),
    },
    {
      id: "collision",
      mediaType: "application/json",
      extension: "collision.json",
      bytes: jsonBytes(collisionDocument, compactJson),
    },
    {
      id: "navigation-preview",
      mediaType: "application/json",
      extension: "navigation.json",
      bytes: jsonBytes(navigationDocument, compactJson),
    },
    {
      id: "world-tile-index",
      mediaType: "application/json",
      extension: "tiles.json",
      bytes: jsonBytes(tileIndexDocument, compactJson),
    },
    {
      id: "build-report",
      mediaType: "application/json",
      extension: "report.json",
      bytes: jsonBytes(reportDocument, compactJson),
    },
    {
      id: "source-registry",
      mediaType: "application/json",
      extension: "sources.json",
      bytes: jsonBytes(sourceRegistryDocument, compactJson),
    },
    {
      id: "attribution",
      mediaType: "text/plain; charset=utf-8",
      extension: "attribution.txt",
      bytes: Buffer.from(attributionText, "utf8"),
    },
    ...(buildingPresentationTiles
      ? buildingPresentationTiles.documents.map(
          ({ artifactId: id, document }) => ({
            id,
            mediaType: "application/vnd.vincity.building-presentation+json",
            extension: "buildings.json",
            bytes: jsonBytes(document, true),
          }),
        )
      : []),
    ...tileRenderGenerated,
  ];
  const artifacts = generated.map(({ id, mediaType, extension, bytes }) =>
    artifact(id, mediaType, extension, bytes),
  );
  const manifest = {
    schemaVersion: 1,
    releaseId: job.releaseId,
    packId: job.packId,
    status: "preview",
    defaultLocale: "vi-VN",
    supportedLocales: ["vi-VN", "en"],
    bounds: { crs: "EPSG:4326", values: job.bounds },
    coordinateSystem: semanticDocument.coordinateSystem,
    recipe: job.recipe,
    source: semanticDocument.source,
    coverage: {
      sourceTimestamp: world.sourceTimestamp,
      normalizedFeatureCounts: world.counts,
      ...(buildingPresentationTiles
        ? {
            buildingPresentation: {
              canonicalBuildingCount:
                buildingPresentationTiles.canonicalBuildingCount,
              placementCount: buildingPresentationTiles.placementCount,
              collisionFootprintRule:
                "registered-model-xz-bounds-transformed-v1",
            },
          }
        : {}),
      namedRoads: quality.roads.uniqueNames,
      namedPlaces: quality.places.uniqueNames,
      navigation: quality.navigation,
      streaming: quality.streaming,
    },
    attribution: [
      {
        text: job.source.attribution,
        license: job.source.license,
        url: "https://www.openstreetmap.org/copyright",
      },
      ...(job.buildingSource
        ? [
            {
              text: job.buildingSource.attribution,
              license: job.buildingSource.license,
              url: "https://docs.overturemaps.org/attribution/",
            },
          ]
        : []),
    ],
    artifacts,
    sourceRegistryUrl: artifacts.find(({ id }) => id === "source-registry").url,
    attributionUrl: artifacts.find(({ id }) => id === "attribution").url,
    compatibility: {
      client: ">=0.1.0 <0.2.0",
      modApi: ">=1.0.0 <2.0.0",
    },
  };
  return {
    manifest: deepFreeze(manifest),
    assets: generated.map(({ extension, bytes }, index) => ({
      path: artifacts[index].url,
      bytes,
      mediaType: artifacts[index].mediaType,
      extension,
    })),
  };
}

export function serializeWorldManifest(manifest) {
  return jsonBytes(manifest);
}
