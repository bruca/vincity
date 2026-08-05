// @ts-check

import {
  EngineContractError,
  assertIdentifier,
  deepFreeze,
} from "../../engine/contracts.mjs";
import { BUILDING_DIMENSION_LIMITS } from "./buildingDimensionEvidence.mjs";
import { clipWgs84PolygonRing } from "./osmSnapshot.mjs";

const MAX_FEATURES = 50_000;
const MAX_SOURCE_RECORDS = 16;
const MAX_TEXT_LENGTH = 180;
const OSM_RECORD_PATTERN = /^w([1-9][0-9]*)@/;

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function cleanText(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().normalize("NFC");
  return normalized ? normalized.slice(0, MAX_TEXT_LENGTH) : null;
}

function positiveNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function finiteWgs84Coordinate(value) {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    value[0] >= -180 &&
    value[0] <= 180 &&
    value[1] >= -90 &&
    value[1] <= 90
  );
}

function assertBounds(bounds) {
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    bounds.some((value) => !Number.isFinite(value)) ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3]
  ) {
    fail(
      "invalid_overture_bounds",
      "Overture normalization bounds must be an ordered WGS84 rectangle.",
    );
  }
}

function buildingDimensions(properties) {
  const sourceHeightM = positiveNumber(properties.height);
  const sourceLevels = positiveNumber(properties.num_floors);
  const buildingLevels = sourceLevels
    ? Math.min(sourceLevels, BUILDING_DIMENSION_LIMITS.normalizedSourceLevels)
    : null;
  const buildingLevelsRule = buildingLevels
    ? sourceLevels > BUILDING_DIMENSION_LIMITS.normalizedSourceLevels
      ? "overture-num-floors-capped-256"
      : "overture-num-floors"
    : null;
  if (sourceHeightM) {
    return {
      sourceHeightM,
      heightM: Math.min(
        sourceHeightM,
        BUILDING_DIMENSION_LIMITS.normalizedHeightM,
      ),
      heightRule:
        sourceHeightM > BUILDING_DIMENSION_LIMITS.normalizedHeightM
          ? "overture-height-capped-180m"
          : "overture-height",
      sourceBuildingLevels: sourceLevels,
      buildingLevels,
      buildingLevelsRule,
    };
  }
  if (buildingLevels) {
    const inferredHeightM = buildingLevels * 3.2;
    return {
      sourceHeightM: null,
      heightM: Math.min(
        inferredHeightM,
        BUILDING_DIMENSION_LIMITS.normalizedHeightM,
      ),
      heightRule:
        inferredHeightM > BUILDING_DIMENSION_LIMITS.normalizedHeightM
          ? "overture-num-floors-3-2m-capped-180m-v1"
          : "overture-num-floors-3-2m-v1",
      sourceBuildingLevels: sourceLevels,
      buildingLevels,
      buildingLevelsRule,
    };
  }
  return {
    sourceHeightM: null,
    heightM: 9.6,
    heightRule: "overture-building-default-3-levels-v1",
    sourceBuildingLevels: null,
    buildingLevels: null,
    buildingLevelsRule: null,
  };
}

function upstreamSources(properties) {
  if (!Array.isArray(properties.sources)) return Object.freeze([]);
  return Object.freeze(
    properties.sources.slice(0, MAX_SOURCE_RECORDS).map((source) =>
      deepFreeze({
        dataset: cleanText(source?.dataset),
        recordId: cleanText(source?.record_id),
        updateTime: cleanText(source?.update_time),
        license: cleanText(source?.license),
        confidence:
          Number.isFinite(source?.confidence) &&
          source.confidence >= 0 &&
          source.confidence <= 1
            ? source.confidence
            : null,
      }),
    ),
  );
}

function outerRings(geometry) {
  if (!geometry || typeof geometry !== "object") return [];
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates.length > 0
      ? [
          {
            ring: geometry.coordinates[0],
            interiorRingCount: Math.max(0, geometry.coordinates.length - 1),
          },
        ]
      : [];
  }
  if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates
      .filter((polygon) => Array.isArray(polygon) && polygon.length > 0)
      .map((polygon) => ({
        ring: polygon[0],
        interiorRingCount: Math.max(0, polygon.length - 1),
      }));
  }
  return [];
}

function sourceDatasetCounts(features) {
  const counts = {};
  for (const feature of features) {
    for (const source of feature.source.upstreamSources) {
      if (!source.dataset) continue;
      counts[source.dataset] = (counts[source.dataset] || 0) + 1;
    }
  }
  return Object.fromEntries(
    Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)),
  );
}

/** Normalize one pinned, bounded Overture Buildings GeoJSON extract. */
export function normalizeOvertureBuildings(
  collection,
  { sourceId, datasetRelease, bounds },
) {
  assertIdentifier(sourceId, "Overture source id");
  if (!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}\.[0-9]+$/.test(datasetRelease)) {
    fail(
      "invalid_overture_release",
      "Overture Buildings requires a pinned date-version release.",
    );
  }
  assertBounds(bounds);
  if (
    !collection ||
    collection.type !== "FeatureCollection" ||
    !Array.isArray(collection.features)
  ) {
    fail(
      "invalid_overture_buildings",
      "Overture Buildings must be a GeoJSON FeatureCollection.",
    );
  }
  if (collection.features.length > MAX_FEATURES) {
    fail(
      "source_budget_exceeded",
      `Overture Buildings exceeds ${MAX_FEATURES} source features.`,
    );
  }

  const features = [];
  for (const candidate of collection.features) {
    if (
      !candidate ||
      candidate.type !== "Feature" ||
      typeof candidate.id !== "string" ||
      !/^[a-f0-9-]{16,64}$/.test(candidate.id) ||
      candidate.properties?.is_underground === true
    ) {
      continue;
    }
    const sourceRecords = upstreamSources(candidate.properties || {});
    const rings = outerRings(candidate.geometry);
    rings.forEach(({ ring, interiorRingCount }, partIndex) => {
      if (!Array.isArray(ring) || !ring.every(finiteWgs84Coordinate)) return;
      const polygon = clipWgs84PolygonRing(
        ring.map(([longitude, latitude]) => [longitude, latitude]),
        bounds,
      );
      if (!polygon) return;
      const partSuffix = rings.length > 1 ? `-part-${partIndex + 1}` : "";
      const properties = candidate.properties || {};
      features.push({
        id: `overture-${candidate.id}-building${partSuffix}`,
        kind: "building",
        geometry: { type: "Polygon", coordinates: [polygon] },
        properties: {
          name: cleanText(properties.names?.primary),
          nameEn: null,
          building: cleanText(properties.subtype) || "yes",
          category: cleanText(properties.class),
          roofShape: null,
          address: { houseNumber: null, street: null },
          sourceInteriorRingCount: interiorRingCount,
          ...buildingDimensions(properties),
        },
        source: {
          registrySourceId: sourceId,
          featureId: candidate.id,
          confidence: "sourced",
          pipeline: "overture-buildings-normalizer@1.0.0",
          datasetRelease,
          upstreamSources: sourceRecords,
        },
      });
    });
  }
  features.sort((left, right) => left.id.localeCompare(right.id));
  return deepFreeze({
    schemaVersion: 1,
    sourceId,
    datasetRelease,
    attribution: "© OpenStreetMap contributors, Overture Maps Foundation",
    license: "ODbL-1.0",
    features,
    counts: { building: features.length },
    upstreamDatasetCounts: sourceDatasetCounts(features),
  });
}

function osmWayIdFromBaseFeature(feature) {
  if (feature.kind !== "building") return null;
  const match = /^way\/([1-9][0-9]*)$/.exec(feature.source?.featureId || "");
  return match?.[1] || null;
}

function osmWayIdsFromOvertureFeature(feature) {
  return feature.source.upstreamSources
    .filter(({ dataset }) => dataset === "OpenStreetMap")
    .map(({ recordId }) => OSM_RECORD_PATTERN.exec(recordId || "")?.[1])
    .filter(Boolean);
}

/**
 * Replace only OSM footprints represented by Overture's OSM-first conflation.
 * An unmatched base footprint is preserved and reported as a conflict.
 */
export function mergeOvertureBuildingCoverage(baseWorld, buildingWorld) {
  if (
    !Array.isArray(baseWorld?.features) ||
    !Array.isArray(buildingWorld?.features)
  ) {
    fail(
      "invalid_building_coverage_merge",
      "Building coverage merge requires normalized base and building worlds.",
    );
  }
  const representedOsmWays = new Set(
    buildingWorld.features.flatMap(osmWayIdsFromOvertureFeature),
  );
  const baseBuildings = baseWorld.features.filter(
    ({ kind }) => kind === "building",
  );
  const preservedBaseBuildings = baseBuildings.filter((feature) => {
    const wayId = osmWayIdFromBaseFeature(feature);
    return !wayId || !representedOsmWays.has(wayId);
  });
  const replacedBaseBuildingCount =
    baseBuildings.length - preservedBaseBuildings.length;
  const features = [
    ...baseWorld.features.filter(({ kind }) => kind !== "building"),
    ...preservedBaseBuildings,
    ...buildingWorld.features,
  ].sort((left, right) => left.id.localeCompare(right.id));
  const counts = features.reduce((result, feature) => {
    result[feature.kind] = (result[feature.kind] || 0) + 1;
    return result;
  }, {});
  return deepFreeze({
    ...baseWorld,
    attribution: `${baseWorld.attribution}; ${buildingWorld.attribution}`,
    features,
    counts,
    buildingCoverage: {
      ruleId: "overture-osm-first-building-coverage-v1",
      baseBuildingCount: baseBuildings.length,
      supplementalBuildingCount: buildingWorld.features.length,
      replacedBaseBuildingCount,
      preservedUnmatchedBaseBuildingCount: preservedBaseBuildings.length,
      additionalBuildingCount:
        buildingWorld.features.length - replacedBaseBuildingCount,
      finalBuildingCount: counts.building || 0,
      unresolvedBaseFeatureIds: preservedBaseBuildings.map(({ id }) => id),
      upstreamDatasetCounts: buildingWorld.upstreamDatasetCounts,
    },
  });
}

export const OVERTURE_BUILDING_LIMITS = deepFreeze({
  maxFeatures: MAX_FEATURES,
  maxSourceRecords: MAX_SOURCE_RECORDS,
  maxTextLength: MAX_TEXT_LENGTH,
});
