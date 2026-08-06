// @ts-check

import { createRequire } from "node:module";
import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";
import {
  assertJsonSchema,
  loadJsonSchema,
} from "../generation/jsonSchemaValidation.mjs";
import {
  createKenneyBuildingLayout,
  KENNEY_ALL_BUILDING_ASSET_IDS,
  KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE,
} from "../presentation/kenneyCityLayout.mjs";

export const BUILDING_PRESENTATION_TILE_KIND =
  "canonical-building-presentation-input";
export const BUILDING_PRESENTATION_OWNERSHIP_RULE =
  "geometry-vertex-mean-half-open-tile-v1";
export const MAX_BUILDING_PRESENTATION_FEATURES_PER_TILE = 4_096;
export const BUILDING_PRESENTATION_TILE_SCHEMA = loadJsonSchema(
  new URL(
    "../presentation/schemas/building-presentation-tile-v1.schema.json",
    import.meta.url,
  ),
);

const require = createRequire(import.meta.url);
const BUILDING_REGISTRIES = Object.freeze([
  {
    namespace: "starter",
    registry: require("../../client/public/vendor/kenney/starter-kit-city-builder/asset-registry.json"),
  },
  {
    namespace: "commercial",
    registry: require("../../client/public/vendor/kenney/city-kit-commercial/asset-registry.json"),
  },
  {
    namespace: "industrial",
    registry: require("../../client/public/vendor/kenney/city-kit-industrial/asset-registry.json"),
  },
  {
    namespace: "suburban",
    registry: require("../../client/public/vendor/kenney/city-kit-suburban/asset-registry.json"),
  },
  {
    namespace: "modular",
    registry: require("../../client/public/vendor/kenney/modular-buildings/asset-registry.json"),
  },
]);
const ALLOWED_BUILDING_ASSET_IDS = new Set(KENNEY_ALL_BUILDING_ASSET_IDS);
const BUILDING_ASSET_BOUNDS = deepFreeze(
  Object.fromEntries(
    BUILDING_REGISTRIES.flatMap(({ namespace, registry }) =>
      registry.assets.flatMap((asset) => {
        const qualifiedId = `${namespace}:${asset.id}`;
        const requestedId =
          namespace === "starter" && ALLOWED_BUILDING_ASSET_IDS.has(asset.id)
            ? asset.id
            : qualifiedId;
        if (
          !ALLOWED_BUILDING_ASSET_IDS.has(requestedId) ||
          asset.mediaType !== "model/gltf-binary" ||
          !asset.bounds ||
          !Array.isArray(asset.bounds.min) ||
          !Array.isArray(asset.bounds.max)
        ) {
          return [];
        }
        return [
          [
            requestedId,
            {
              kind: asset.kind,
              min: {
                x: asset.bounds.min[0],
                y: asset.bounds.min[1],
                z: asset.bounds.min[2],
              },
              max: {
                x: asset.bounds.max[0],
                y: asset.bounds.max[1],
                z: asset.bounds.max[2],
              },
            },
          ],
        ];
      }),
    ),
  ),
);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function validLocalPoint(point) {
  return (
    point &&
    typeof point === "object" &&
    !Array.isArray(point) &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.z) &&
    (point.y === undefined || Number.isFinite(point.y))
  );
}

function geometryCenter(points) {
  const ring =
    points.length > 1 &&
    points[0].x === points.at(-1).x &&
    points[0].z === points.at(-1).z
      ? points.slice(0, -1)
      : points;
  return {
    x: ring.reduce((total, point) => total + point.x, 0) / ring.length,
    z: ring.reduce((total, point) => total + point.z, 0) / ring.length,
  };
}

function compactProperties(properties) {
  const source =
    properties && typeof properties === "object" && !Array.isArray(properties)
      ? properties
      : {};
  const allowed = [
    "name",
    "nameEn",
    "building",
    "category",
    "use",
    "landuse",
    "industrial",
    "manMade",
    "heightM",
    "buildingLevels",
    "sourceBuildingLevels",
  ];
  return Object.fromEntries(
    allowed
      .filter((key) => source[key] !== undefined && source[key] !== null)
      .map((key) => [key, source[key]]),
  );
}

function compactSource(source) {
  if (
    !source ||
    typeof source !== "object" ||
    Array.isArray(source) ||
    typeof source.registrySourceId !== "string" ||
    typeof source.featureId !== "string" ||
    typeof source.confidence !== "string" ||
    typeof source.pipeline !== "string"
  ) {
    fail(
      "invalid_building_presentation_provenance",
      "Every building presentation input requires canonical source provenance.",
    );
  }
  return {
    registrySourceId: source.registrySourceId,
    featureId: source.featureId,
    confidence: source.confidence,
    pipeline: source.pipeline,
    ...(typeof source.datasetRelease === "string"
      ? { datasetRelease: source.datasetRelease }
      : {}),
  };
}

function featureForPresentation(feature) {
  if (
    !feature ||
    typeof feature !== "object" ||
    Array.isArray(feature) ||
    typeof feature.id !== "string" ||
    feature.id.length === 0 ||
    feature.kind !== "building" ||
    !Array.isArray(feature.localGeometry) ||
    feature.localGeometry.length < 3 ||
    !feature.localGeometry.every(validLocalPoint)
  ) {
    fail(
      "invalid_building_presentation_feature",
      "Building presentation inputs require a stable ID and finite local polygon.",
    );
  }
  return {
    id: feature.id,
    kind: "building",
    localGeometry: feature.localGeometry.map((point) => ({
      x: point.x,
      y: Number.isFinite(point.y) ? point.y : 0,
      z: point.z,
    })),
    properties: compactProperties(feature.properties),
    source: compactSource(feature.source),
  };
}

function assertInput({ releaseId, origin, features, tileIndex }) {
  if (
    typeof releaseId !== "string" ||
    releaseId.length === 0 ||
    !origin ||
    origin.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    !Array.isArray(features) ||
    tileIndex?.productKind !== "world-tile-index" ||
    tileIndex.releaseId !== releaseId ||
    tileIndex.coordinateSystem?.origin?.eastingM !== origin.eastingM ||
    tileIndex.coordinateSystem?.origin?.northingM !== origin.northingM ||
    !Number.isFinite(tileIndex.grid?.tileSizeM) ||
    !Array.isArray(tileIndex.tiles) ||
    tileIndex.tiles.length === 0
  ) {
    fail(
      "invalid_building_presentation_input",
      "Building presentation tiles require one validated release, UTM origin, feature set, and logical tile index.",
    );
  }
}

function samePlacement(left, right) {
  return (
    left.instanceId === right.instanceId &&
    left.assetId === right.assetId &&
    left.featureId === right.featureId &&
    left.kind === right.kind &&
    left.position.x === right.position.x &&
    left.position.y === right.position.y &&
    left.position.z === right.position.z &&
    left.yawRad === right.yawRad &&
    left.uniformScale === right.uniformScale
  );
}

function visiblePlacementFootprint(placement) {
  const asset = BUILDING_ASSET_BOUNDS[placement.assetId];
  if (!asset) {
    fail(
      "invalid_building_presentation_collision_asset",
      `Building placement ${placement.instanceId} has no registered model bounds.`,
    );
  }
  const cos = Math.cos(placement.yawRad);
  const sin = Math.sin(placement.yawRad);
  const corners = [
    [asset.min.x, asset.min.z],
    [asset.max.x, asset.min.z],
    [asset.max.x, asset.max.z],
    [asset.min.x, asset.max.z],
  ].map(([x, z]) => {
    const scaledX = x * placement.uniformScale;
    const scaledZ = z * placement.uniformScale;
    return {
      x: placement.position.x + scaledX * cos + scaledZ * sin,
      z: placement.position.z - scaledX * sin + scaledZ * cos,
    };
  });
  return [...corners, { ...corners[0] }];
}

/**
 * Derive immutable gameplay-solid footprints from the exact registered model
 * bounds and transforms used by the streamed presentation. Canonical source
 * envelopes remain unchanged; this is a release-owned gameplay layer.
 */
export function createBuildingPresentationCollisionFootprints(tileSet) {
  if (
    !tileSet ||
    tileSet.productKind !== "building-presentation-tile-set" ||
    !Number.isSafeInteger(tileSet.canonicalBuildingCount) ||
    !Number.isSafeInteger(tileSet.placementCount) ||
    !Array.isArray(tileSet.documents)
  ) {
    fail(
      "invalid_building_presentation_collision_input",
      "Presentation collision requires one validated building tile set.",
    );
  }
  const placementsById = new Map();
  for (const entry of tileSet.documents) {
    for (const placement of entry?.document?.placements ?? []) {
      const previous = placementsById.get(placement.instanceId);
      if (previous && !samePlacement(previous, placement)) {
        fail(
          "conflicting_building_presentation_collision_placement",
          `Building placement ${placement.instanceId} has conflicting tile references.`,
        );
      }
      if (!previous) placementsById.set(placement.instanceId, placement);
    }
  }
  if (placementsById.size !== tileSet.placementCount) {
    fail(
      "incomplete_building_presentation_collision",
      "Presentation collision did not recover every unique building placement.",
    );
  }
  const footprintsByFeatureId = new Map();
  for (const placement of [...placementsById.values()].sort((left, right) =>
    left.instanceId.localeCompare(right.instanceId),
  )) {
    if (!footprintsByFeatureId.has(placement.featureId)) {
      footprintsByFeatureId.set(placement.featureId, []);
    }
    footprintsByFeatureId
      .get(placement.featureId)
      .push(visiblePlacementFootprint(placement));
  }
  if (footprintsByFeatureId.size !== tileSet.canonicalBuildingCount) {
    fail(
      "incomplete_building_presentation_collision",
      "Presentation collision must cover every canonical building identity.",
    );
  }
  return deepFreeze(
    [...footprintsByFeatureId.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([id, footprints]) => ({ id, footprints })),
  );
}

/**
 * Assign each canonical building to exactly one streamed tile. The compact
 * document is renderer input only: geometry, identity, source provenance, and
 * metric evidence remain unchanged, while the browser may fit admitted art
 * inside the supplied envelope.
 */
export function createBuildingPresentationTileDocuments(input) {
  assertInput(input);
  const { releaseId, origin, features, tileIndex } = input;
  const featureById = new Map(
    features
      .filter(
        (feature) =>
          feature &&
          typeof feature.id === "string" &&
          typeof feature.kind === "string",
      )
      .map((feature) => [feature.id, feature]),
  );
  const tileByGrid = new Map(
    tileIndex.tiles.map((tile) => [
      `${tile.grid.eastingIndex}:${tile.grid.northingIndex}`,
      tile,
    ]),
  );
  const featuresByTileId = new Map(
    tileIndex.tiles.map((tile) => [tile.id, []]),
  );
  const seen = new Set();

  for (const sourceFeature of features) {
    if (sourceFeature?.kind !== "building") continue;
    const feature = featureForPresentation(sourceFeature);
    if (seen.has(feature.id)) {
      fail(
        "duplicate_building_presentation_feature",
        `Duplicate canonical building presentation ID: ${feature.id}.`,
      );
    }
    seen.add(feature.id);
    const center = geometryCenter(feature.localGeometry);
    const eastingIndex = Math.floor(
      (origin.eastingM + center.x) / tileIndex.grid.tileSizeM,
    );
    const northingIndex = Math.floor(
      (origin.northingM - center.z) / tileIndex.grid.tileSizeM,
    );
    const tile = tileByGrid.get(`${eastingIndex}:${northingIndex}`);
    if (!tile) {
      fail(
        "missing_building_presentation_tile",
        `Canonical building ${feature.id} has no owning render tile.`,
      );
    }
    const owned = featuresByTileId.get(tile.id);
    owned.push(feature);
    if (owned.length > MAX_BUILDING_PRESENTATION_FEATURES_PER_TILE) {
      fail(
        "building_presentation_tile_budget_exceeded",
        `${tile.id} exceeds the per-tile building presentation budget.`,
      );
    }
  }

  const placementsByFeatureId = new Map();
  for (const tile of tileIndex.tiles) {
    const owned = featuresByTileId
      .get(tile.id)
      .sort((left, right) => left.id.localeCompare(right.id));
    const roadFeatures = tile.featureIds
      .map((featureId) => featureById.get(featureId))
      .filter(({ kind } = {}) => kind === "road");
    const ownedPlacements = createKenneyBuildingLayout({
      features: owned,
      roadFeatures,
      maxInstances: KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE,
      assetBounds: BUILDING_ASSET_BOUNDS,
    });
    const coveredIds = new Set(
      ownedPlacements.map(({ featureId }) => featureId),
    );
    if (
      coveredIds.size !== owned.length ||
      owned.some(({ id }) => !coveredIds.has(id))
    ) {
      fail(
        "building_presentation_coverage_failed",
        `${tile.id} did not receive one admitted in-footprint model for every canonical building.`,
      );
    }
    const tilePlacementsByFeatureId = new Map(owned.map(({ id }) => [id, []]));
    for (const placement of ownedPlacements) {
      tilePlacementsByFeatureId.get(placement.featureId)?.push({
        instanceId: placement.instanceId,
        assetId: placement.assetId,
        featureId: placement.featureId,
        kind: "building",
        position: placement.position,
        yawRad: placement.yawRad,
        uniformScale: placement.uniformScale,
      });
    }
    for (const feature of owned) {
      const featurePlacements = tilePlacementsByFeatureId.get(feature.id);
      if (!featurePlacements || featurePlacements.length === 0) {
        fail(
          "building_presentation_coverage_failed",
          `${tile.id} lost the fitted placement for ${feature.id}.`,
        );
      }
      placementsByFeatureId.set(
        feature.id,
        featurePlacements.sort((left, right) =>
          left.instanceId.localeCompare(right.instanceId),
        ),
      );
    }
  }
  if (placementsByFeatureId.size !== seen.size) {
    fail(
      "building_presentation_coverage_failed",
      "Canonical building presentation ownership is incomplete.",
    );
  }

  const documents = tileIndex.tiles
    .map((tile) => {
      const canonicalFeatureIds = tile.coreFeatureIds
        .filter((featureId) => featureById.get(featureId)?.kind === "building")
        .sort();
      const placements = canonicalFeatureIds
        .flatMap((featureId) => placementsByFeatureId.get(featureId) ?? [])
        .sort((left, right) => left.instanceId.localeCompare(right.instanceId));
      const lowConfidenceScaleFeatureIds = [
        ...new Set(
          placements
            .filter(({ uniformScale }) => uniformScale < 0.35)
            .map(({ featureId }) => featureId),
        ),
      ].sort();
      if (
        canonicalFeatureIds.length >
          MAX_BUILDING_PRESENTATION_FEATURES_PER_TILE ||
        placements.length > KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE ||
        new Set(placements.map(({ featureId }) => featureId)).size !==
          canonicalFeatureIds.length
      ) {
        fail(
          "building_presentation_tile_budget_exceeded",
          `${tile.id} exceeds or fails its complete per-tile building presentation coverage.`,
        );
      }
      return {
        tileId: tile.id,
        artifactId: `building-presentation-${tile.id}`,
        featureCount: canonicalFeatureIds.length,
        placementCount: placements.length,
        document: {
          schemaVersion: 1,
          productKind: BUILDING_PRESENTATION_TILE_KIND,
          releaseId,
          tileId: tile.id,
          coordinateSystem: {
            crs: "EPSG:32649-local",
            localAxes: "X=east, Y=up, -Z=north",
            origin,
          },
          ownershipRule: BUILDING_PRESENTATION_OWNERSHIP_RULE,
          tileReferenceRule: "canonical-core-intersection-v1",
          canonicalFeatureCount: canonicalFeatureIds.length,
          placementCount: placements.length,
          assetSelectionRule: "kenney-complete-prefab-in-footprint-v2",
          minimumUniformScaleM: 0.02,
          lowConfidenceScaleRule: "source-sliver-uniform-prefab-reduction-v1",
          lowConfidenceScaleFeatureIds,
          assetCatalogueRegistryIds: BUILDING_REGISTRIES.map(
            ({ registry }) => registry.registryId,
          ).sort(),
          placements,
          limitations: [
            "Every placement was deterministically fitted inside its canonical source envelope during the reproducible world build; its registered bounds define a release-owned gameplay-solid part without replacing geographic geometry, identity, metrics, or provenance.",
            "Boundary-crossing placements may be referenced by adjacent core tiles; the renderer deduplicates immutable instance IDs while either tile remains resident.",
            "A real-world building use or business observation does not imply endorsement, ownership, or permanent parcel identity.",
          ],
        },
      };
    })
    .sort((left, right) => left.tileId.localeCompare(right.tileId));

  const uniquePlacementCount = [...placementsByFeatureId.values()].reduce(
    (total, placements) => total + placements.length,
    0,
  );
  const lowConfidenceScaleFeatureIds = [...placementsByFeatureId.entries()]
    .filter(([, placements]) =>
      placements.some(({ uniformScale }) => uniformScale < 0.35),
    )
    .map(([featureId]) => featureId)
    .sort();
  for (const { tileId, document } of documents) {
    assertJsonSchema(BUILDING_PRESENTATION_TILE_SCHEMA, document, {
      code: "invalid_building_presentation_document",
      label: `Building presentation tile ${tileId}`,
    });
  }
  return deepFreeze({
    schemaVersion: 1,
    productKind: "building-presentation-tile-set",
    releaseId,
    ownershipRule: BUILDING_PRESENTATION_OWNERSHIP_RULE,
    canonicalBuildingCount: seen.size,
    tileCount: documents.length,
    maximumFeaturesPerTile: documents.reduce(
      (maximum, document) => Math.max(maximum, document.featureCount),
      0,
    ),
    placementCount: uniquePlacementCount,
    tilePlacementReferenceCount: documents.reduce(
      (total, document) => total + document.placementCount,
      0,
    ),
    maximumPlacementsPerTile: documents.reduce(
      (maximum, document) => Math.max(maximum, document.placementCount),
      0,
    ),
    minimumUniformScaleM: 0.02,
    lowConfidenceScaleRule: "source-sliver-uniform-prefab-reduction-v1",
    lowConfidenceScaleFeatureIds,
    documents,
  });
}
