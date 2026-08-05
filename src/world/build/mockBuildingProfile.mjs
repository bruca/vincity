import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";
import {
  BUILDING_DIMENSION_LIMITS,
  classifyBuildingDimensionEvidence,
} from "./buildingDimensionEvidence.mjs";

const FLOOR_HEIGHT_M = 3.2;
const MAX_MOCK_LEVELS = 56;

function fail(message) {
  throw new EngineContractError("invalid_mock_building", message);
}

function rounded(value) {
  return Math.round(value * 100) / 100;
}

function finitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.z);
}

function polygonArea(points) {
  const ring =
    points.length > 1 &&
    points[0].x === points.at(-1).x &&
    points[0].z === points.at(-1).z
      ? points.slice(0, -1)
      : points;
  return Math.abs(
    ring.reduce((sum, point, index) => {
      const next = ring[(index + 1) % ring.length];
      return sum + point.x * next.z - next.x * point.z;
    }, 0) / 2,
  );
}

function pointOnSegment(point, start, end) {
  const squaredLength = (end.x - start.x) ** 2 + (end.z - start.z) ** 2;
  if (squaredLength < 1e-12) {
    return (
      Math.abs(point.x - start.x) < 1e-7 && Math.abs(point.z - start.z) < 1e-7
    );
  }
  const cross =
    (point.z - start.z) * (end.x - start.x) -
    (point.x - start.x) * (end.z - start.z);
  if (Math.abs(cross) > 1e-7) return false;
  const dot =
    (point.x - start.x) * (end.x - start.x) +
    (point.z - start.z) * (end.z - start.z);
  if (dot < 0) return false;
  return dot <= squaredLength;
}

export function pointIsInsideFootprint(point, points) {
  if (!finitePoint(point) || !Array.isArray(points) || points.length < 4) {
    return false;
  }
  let inside = false;
  for (
    let index = 0, prior = points.length - 1;
    index < points.length;
    prior = index++
  ) {
    const current = points[index];
    const previous = points[prior];
    if (!finitePoint(current) || !finitePoint(previous)) return false;
    if (pointOnSegment(point, previous, current)) return true;
    if (
      current.z > point.z !== previous.z > point.z &&
      point.x <
        ((previous.x - current.x) * (point.z - current.z)) /
          (previous.z - current.z) +
          current.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function interiorTemplate(properties) {
  const category = properties.category || "";
  const building = properties.building || "";
  if (category === "tourism:hotel" || building === "hotel") {
    return "generic-hotel-lobby-v1";
  }
  if (
    category === "amenity:cafe" ||
    category === "amenity:restaurant" ||
    category === "shop:cafe"
  ) {
    return "generic-hospitality-front-room-v1";
  }
  if (category.startsWith("shop:")) return "generic-retail-shell-v1";
  if (["apartments", "residential"].includes(building)) {
    return "generic-residential-common-area-v1";
  }
  return "generic-flexible-ground-floor-v1";
}

function mappedValue(value, fallback) {
  return Number.isFinite(value) ? rounded(value) : fallback;
}

function dimensionLimitations(properties, evidence) {
  const limitations = [];
  if (evidence.hasCappedSourcedHeight) {
    limitations.push(
      `The mapped source height (${mappedValue(properties.sourceHeightM, "more than 180")} m) exceeds this preview's ${BUILDING_DIMENSION_LIMITS.normalizedHeightM} m limit; the displayed and rendered height is capped.`,
    );
  }
  if (evidence.hasCappedSourcedLevelCount) {
    limitations.push(
      `The mapped building level count (${mappedValue(properties.sourceBuildingLevels, "more than 256")}) exceeds the normalizer's ${BUILDING_DIMENSION_LIMITS.normalizedSourceLevels}-level evidence limit; it remains sourced evidence but is capped.`,
    );
  }
  if (evidence.hasCappedLevelDerivedHeight) {
    limitations.push(
      `The height calculated from mapped building levels exceeds ${BUILDING_DIMENSION_LIMITS.normalizedHeightM} m and is capped for this preview.`,
    );
  }
  return limitations;
}

/**
 * Derive an honestly labelled, scale-preserving mock profile from a canonical
 * projected building footprint. It never supplies factual interior data.
 *
 * @param {{localGeometry: Array<{x: number, z: number}>, properties: object}} feature
 */
export function createMockBuildingProfile(feature, placeAnchors = []) {
  const points = feature?.localGeometry;
  const properties = feature?.properties;
  if (
    !Array.isArray(points) ||
    points.length < 4 ||
    points.some((point) => !finitePoint(point)) ||
    !properties ||
    typeof properties !== "object" ||
    !Number.isFinite(properties.heightM) ||
    properties.heightM <= 0
  ) {
    fail("A mock building requires a finite footprint and positive height.");
  }
  if (
    !Array.isArray(placeAnchors) ||
    placeAnchors.some(
      (anchor) =>
        !anchor ||
        typeof anchor.featureId !== "string" ||
        typeof anchor.relationship !== "string",
    )
  ) {
    fail("Mock building place anchors must be bounded semantic records.");
  }
  const xs = points.map(({ x }) => x);
  const zs = points.map(({ z }) => z);
  const evidence = classifyBuildingDimensionEvidence(properties);
  const sourceLevelCount =
    evidence.hasSourcedLevelCount && Number.isFinite(properties.buildingLevels)
      ? properties.buildingLevels
      : null;
  const levelCount = Math.max(
    1,
    Math.min(
      MAX_MOCK_LEVELS,
      Math.round(sourceLevelCount ?? properties.heightM / FLOOR_HEIGHT_M),
    ),
  );
  return deepFreeze({
    schemaVersion: 1,
    kind: "scale-preserving-building-mock",
    massing: {
      footprintAreaM2: rounded(polygonArea(points)),
      eastWestSpanM: rounded(Math.max(...xs) - Math.min(...xs)),
      northSouthSpanM: rounded(Math.max(...zs) - Math.min(...zs)),
      heightM: rounded(properties.heightM),
      footprintBasis: "source-projected-footprint",
      heightBasis: evidence.hasSourcedHeight
        ? "source-height"
        : evidence.heightDerivedFromSourcedLevels
          ? "source-level-count-with-3.2m-rule"
          : "category-default-height",
      heightAdjustment:
        evidence.hasCappedSourcedHeight || evidence.hasCappedLevelDerivedHeight
          ? "capped-at-180m"
          : null,
    },
    interior: {
      status: "unverified-procedural-mock",
      templateId: interiorTemplate(properties),
      levelCount,
      levelCountBasis:
        evidence.hasSourcedLevelCount || evidence.heightDerivedFromSourcedLevels
          ? "source-level-count"
          : "height-derived-3.2m-per-level",
      levelCountAdjustment: evidence.hasCappedSourcedLevelCount
        ? "source-evidence-capped-at-256-levels"
        : sourceLevelCount !== null && sourceLevelCount > MAX_MOCK_LEVELS
          ? "mock-interior-capped-at-56-levels"
          : null,
      entranceBasis: "not-surveyed",
    },
    placeAnchors: placeAnchors.map((anchor) => ({ ...anchor })),
    limitations: [
      ...dimensionLimitations(properties, evidence),
      "The exterior envelope is scaled to the projected source footprint.",
      "Facade appearance, floor layout, entrances, and unseen sides are not observations.",
      "The interior is a generic game mock and must not be presented as the real interior.",
    ],
  });
}

export const MOCK_BUILDING_RULES = deepFreeze({
  floorHeightM: FLOOR_HEIGHT_M,
  maxLevels: MAX_MOCK_LEVELS,
});
