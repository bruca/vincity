import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";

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
  const sourceHeight = properties.heightRule === "osm-height";
  const sourceLevels = properties.heightRule?.startsWith("building-levels-");
  const levelCount = Math.max(
    1,
    Math.min(MAX_MOCK_LEVELS, Math.round(properties.heightM / FLOOR_HEIGHT_M)),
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
      heightBasis: sourceHeight
        ? "source-height"
        : sourceLevels
          ? "source-level-count-with-3.2m-rule"
          : "category-default-height",
    },
    interior: {
      status: "unverified-procedural-mock",
      templateId: interiorTemplate(properties),
      levelCount,
      levelCountBasis: sourceLevels
        ? "source-level-count"
        : "height-derived-3.2m-per-level",
      entranceBasis: "not-surveyed",
    },
    placeAnchors: placeAnchors.map((anchor) => ({ ...anchor })),
    limitations: [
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
