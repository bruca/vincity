import {
  EngineContractError,
  assertIdentifier,
  deepFreeze,
} from "../../engine/contracts.mjs";
import { BUILDING_DIMENSION_LIMITS } from "./buildingDimensionEvidence.mjs";

const MAX_SOURCE_ELEMENTS = 50_000;
const MAX_NAME_LENGTH = 160;
const POLYGON_AREA_RATIO_EPSILON = 1e-12;
const ROAD_WIDTHS_M = Object.freeze({
  motorway: 14,
  trunk: 12,
  primary: 10,
  secondary: 9,
  tertiary: 8,
  residential: 6,
  service: 4.5,
  living_street: 4.5,
  pedestrian: 4,
  cycleway: 2.5,
  footway: 2,
  path: 1.6,
  steps: 1.6,
});

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function finiteCoordinate(point) {
  return (
    point &&
    Number.isFinite(point.lon) &&
    Number.isFinite(point.lat) &&
    point.lon >= -180 &&
    point.lon <= 180 &&
    point.lat >= -90 &&
    point.lat <= 90
  );
}

function assertWgs84Bounds(bounds) {
  if (bounds === null) return;
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    bounds.some((coordinate) => !Number.isFinite(coordinate))
  ) {
    fail(
      "invalid_osm_bounds",
      "OSM normalization bounds must contain four finite WGS84 coordinates.",
    );
  }
  const [minLon, minLat, maxLon, maxLat] = bounds;
  if (
    minLon < -180 ||
    maxLon > 180 ||
    minLat < -90 ||
    maxLat > 90 ||
    minLon >= maxLon ||
    minLat >= maxLat
  ) {
    fail(
      "invalid_osm_bounds",
      "OSM normalization bounds must be an ordered WGS84 rectangle.",
    );
  }
}

function normalizeName(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().normalize("NFC");
  if (!normalized) return null;
  return normalized.slice(0, MAX_NAME_LENGTH);
}

function names(tags) {
  return {
    name: normalizeName(tags["name:vi"] || tags.name),
    nameEn: normalizeName(tags["name:en"]),
  };
}

function sourceReference(element) {
  return `${element.type}/${element.id}`;
}

function coordinateParts(element) {
  const geometries = Array.isArray(element.geometries)
    ? element.geometries
    : [element.geometry];
  return geometries
    .filter(Array.isArray)
    .map((geometry) =>
      geometry.filter(finiteCoordinate).map(({ lon, lat }) => [lon, lat]),
    )
    .filter((geometry) => geometry.length > 0);
}

function coordinates(element) {
  return coordinateParts(element).flat();
}

function isClosedPolygon(points) {
  if (points.length < 4) return false;
  const first = points[0];
  const last = points.at(-1);
  return first[0] === last[0] && first[1] === last[1];
}

function clipSegmentToBounds(start, end, bounds) {
  const [minLon, minLat, maxLon, maxLat] = bounds;
  const deltaLon = end[0] - start[0];
  const deltaLat = end[1] - start[1];
  const p = [-deltaLon, deltaLon, -deltaLat, deltaLat];
  const q = [
    start[0] - minLon,
    maxLon - start[0],
    start[1] - minLat,
    maxLat - start[1],
  ];
  let minimum = 0;
  let maximum = 1;
  for (let index = 0; index < p.length; index += 1) {
    if (p[index] === 0 && q[index] < 0) return null;
    if (p[index] === 0) continue;
    const ratio = q[index] / p[index];
    if (p[index] < 0) minimum = Math.max(minimum, ratio);
    if (p[index] > 0) maximum = Math.min(maximum, ratio);
    if (minimum > maximum) return null;
  }
  return [
    [start[0] + minimum * deltaLon, start[1] + minimum * deltaLat],
    [start[0] + maximum * deltaLon, start[1] + maximum * deltaLat],
  ];
}

function sameCoordinate(left, right) {
  return (
    Math.abs(left[0] - right[0]) < 1e-12 && Math.abs(left[1] - right[1]) < 1e-12
  );
}

function pointInsideBounds(point, bounds) {
  if (!bounds) return true;
  return (
    point[0] >= bounds[0] &&
    point[0] <= bounds[2] &&
    point[1] >= bounds[1] &&
    point[1] <= bounds[3]
  );
}

function withoutAdjacentDuplicates(points) {
  const result = [];
  for (const point of points) {
    if (!result.length || !sameCoordinate(result.at(-1), point)) {
      result.push(point);
    }
  }
  if (result.length > 1 && sameCoordinate(result[0], result.at(-1))) {
    result.pop();
  }
  return result;
}

function boundaryIntersection(start, end, axis, value) {
  const delta = end[axis] - start[axis];
  if (delta === 0) return null;
  const ratio = (value - start[axis]) / delta;
  const coordinate = [
    start[0] + ratio * (end[0] - start[0]),
    start[1] + ratio * (end[1] - start[1]),
  ];
  coordinate[axis] = value;
  return coordinate;
}

function clipOpenRingAgainstBoundary(points, axis, value, keepGreater) {
  if (points.length === 0) return [];
  const inside = (point) =>
    keepGreater ? point[axis] >= value : point[axis] <= value;
  const result = [];
  let previous = points.at(-1);
  let previousInside = inside(previous);
  for (const current of points) {
    const currentInside = inside(current);
    if (currentInside !== previousInside) {
      const intersection = boundaryIntersection(previous, current, axis, value);
      if (intersection) result.push(intersection);
    }
    if (currentInside) result.push(current);
    previous = current;
    previousInside = currentInside;
  }
  return withoutAdjacentDuplicates(result);
}

function hasNonDegenerateArea(points) {
  if (points.length < 3) return false;
  const coordinateKeys = new Set(
    points.map(([longitude, latitude]) => `${longitude},${latitude}`),
  );
  if (coordinateKeys.size !== points.length) return false;

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let doubleArea = 0;
  const [originLon, originLat] = points[0];
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    minLon = Math.min(minLon, current[0]);
    minLat = Math.min(minLat, current[1]);
    maxLon = Math.max(maxLon, current[0]);
    maxLat = Math.max(maxLat, current[1]);
    doubleArea +=
      (current[0] - originLon) * (next[1] - originLat) -
      (next[0] - originLon) * (current[1] - originLat);
  }
  const envelopeArea = (maxLon - minLon) * (maxLat - minLat);
  return (
    envelopeArea > 0 &&
    Math.abs(doubleArea) > envelopeArea * POLYGON_AREA_RATIO_EPSILON
  );
}

export function clipWgs84PolygonRing(points, bounds) {
  let openRing = withoutAdjacentDuplicates(points);
  if (bounds) {
    openRing = clipOpenRingAgainstBoundary(openRing, 0, bounds[0], true);
    openRing = clipOpenRingAgainstBoundary(openRing, 0, bounds[2], false);
    openRing = clipOpenRingAgainstBoundary(openRing, 1, bounds[1], true);
    openRing = clipOpenRingAgainstBoundary(openRing, 1, bounds[3], false);
    openRing = withoutAdjacentDuplicates(
      openRing.map(([longitude, latitude]) => [
        Math.min(Math.max(longitude, bounds[0]), bounds[2]),
        Math.min(Math.max(latitude, bounds[1]), bounds[3]),
      ]),
    );
  }
  if (!hasNonDegenerateArea(openRing)) return null;
  return [...openRing, [...openRing[0]]];
}

function clippedLineParts(points, bounds) {
  if (!bounds) return [points];
  const parts = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const clipped = clipSegmentToBounds(
      points[index],
      points[index + 1],
      bounds,
    );
    if (!clipped || sameCoordinate(clipped[0], clipped[1])) continue;
    const current = parts.at(-1);
    if (current && sameCoordinate(current.at(-1), clipped[0])) {
      current.push(clipped[1]);
    } else {
      parts.push(clipped);
    }
  }
  return parts;
}

function parsePositiveNumber(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = Number.parseFloat(String(value).replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function buildingHeight(tags) {
  const sourceLevels = parsePositiveNumber(tags["building:levels"]);
  const levels = sourceLevels
    ? Math.min(sourceLevels, BUILDING_DIMENSION_LIMITS.normalizedSourceLevels)
    : null;
  const levelEvidence = {
    sourceBuildingLevels: sourceLevels,
    buildingLevels: levels,
    buildingLevelsRule: levels
      ? sourceLevels > BUILDING_DIMENSION_LIMITS.normalizedSourceLevels
        ? "osm-building-levels-capped-256"
        : "osm-building-levels"
      : null,
  };
  const sourcedHeight = parsePositiveNumber(tags.height);
  if (sourcedHeight) {
    return {
      sourceHeightM: sourcedHeight,
      heightM: Math.min(
        sourcedHeight,
        BUILDING_DIMENSION_LIMITS.normalizedHeightM,
      ),
      heightRule:
        sourcedHeight > BUILDING_DIMENSION_LIMITS.normalizedHeightM
          ? "osm-height-capped-180m"
          : "osm-height",
      ...levelEvidence,
    };
  }
  if (levels) {
    const derivedHeightM = 3.2 * levels;
    return {
      sourceHeightM: null,
      heightM: Math.min(
        derivedHeightM,
        BUILDING_DIMENSION_LIMITS.normalizedHeightM,
      ),
      heightRule:
        derivedHeightM > BUILDING_DIMENSION_LIMITS.normalizedHeightM
          ? "building-levels-3-2m-capped-180m-v1"
          : "building-levels-3-2m-v1",
      ...levelEvidence,
    };
  }
  const category = tags.tourism || tags.building;
  if (category === "hotel") {
    return {
      sourceHeightM: null,
      heightM: 19.2,
      heightRule: "hotel-default-6-levels-v1",
      ...levelEvidence,
    };
  }
  return {
    sourceHeightM: null,
    heightM: 9.6,
    heightRule: "building-default-3-levels-v1",
    ...levelEvidence,
  };
}

function roadWidth(tags) {
  const sourcedWidth = parsePositiveNumber(tags.width);
  if (sourcedWidth) {
    return { widthM: Math.min(sourcedWidth, 40), widthRule: "osm-width" };
  }
  const laneCount = parsePositiveNumber(tags.lanes);
  if (laneCount) {
    return {
      widthM: Math.min(Math.max(laneCount * 3.2, 2), 40),
      widthRule: "lane-width-3-2m-v1",
    };
  }
  return {
    widthM: ROAD_WIDTHS_M[tags.highway] || 3.5,
    widthRule: "road-class-width-v1",
  };
}

function areaKind(tags) {
  if (tags.natural === "beach") {
    return "beach";
  }
  if (tags.natural === "water" || tags.water || tags.waterway === "riverbank") {
    return "water";
  }
  if (
    ["park", "garden", "playground"].includes(tags.leisure) ||
    ["grass", "forest", "recreation_ground"].includes(tags.landuse) ||
    ["wood", "scrub", "grassland"].includes(tags.natural)
  ) {
    return "green-space";
  }
  return null;
}

function placeCategory(tags) {
  if (tags.shop) return `shop:${tags.shop}`;
  if (tags.amenity) return `amenity:${tags.amenity}`;
  if (tags.tourism) return `tourism:${tags.tourism}`;
  return null;
}

function centroid(points) {
  const ring = isClosedPolygon(points) ? points.slice(0, -1) : points;
  if (ring.length === 0) return null;
  const total = ring.reduce(
    (sum, [longitude, latitude]) => ({
      longitude: sum.longitude + longitude,
      latitude: sum.latitude + latitude,
    }),
    { longitude: 0, latitude: 0 },
  );
  return [total.longitude / ring.length, total.latitude / ring.length];
}

function baseFeature(element, sourceId, kind) {
  return {
    id: `osm-${element.type}-${element.id}-${kind}`,
    kind,
    source: {
      registrySourceId: sourceId,
      featureId: sourceReference(element),
      confidence: "sourced",
      pipeline: "osm-normalizer@1.0.0",
    },
  };
}

function makePointFeature(element, sourceId, kind, category, bounds) {
  const coordinate =
    element.type === "node"
      ? finiteCoordinate(element)
        ? [element.lon, element.lat]
        : null
      : centroid(coordinates(element));
  if (!coordinate || !pointInsideBounds(coordinate, bounds)) return null;
  return {
    ...baseFeature(element, sourceId, kind),
    geometry: { type: "Point", coordinates: coordinate },
    properties: { ...names(element.tags || {}), category },
  };
}

export function normalizeOsmSnapshot(snapshot, { sourceId, bounds = null }) {
  assertIdentifier(sourceId, "world source id");
  assertWgs84Bounds(bounds);
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    fail("invalid_osm_snapshot", "OSM snapshot must be a JSON object.");
  }
  if (!Array.isArray(snapshot.elements)) {
    fail("invalid_osm_snapshot", "OSM snapshot requires an elements array.");
  }
  if (snapshot.elements.length > MAX_SOURCE_ELEMENTS) {
    fail(
      "source_budget_exceeded",
      `OSM snapshot exceeds ${MAX_SOURCE_ELEMENTS} elements.`,
    );
  }

  const features = [];
  for (const element of snapshot.elements) {
    if (
      !element ||
      !["node", "way", "relation"].includes(element.type) ||
      !Number.isSafeInteger(element.id)
    ) {
      continue;
    }
    const tags = element.tags || {};
    const parts = coordinateParts(element);
    const points = parts.flat();
    const polygons = parts
      .filter(isClosedPolygon)
      .map((part) => clipWgs84PolygonRing(part, bounds))
      .filter(Boolean);

    if (element.type !== "node" && tags.building && polygons.length > 0) {
      const height = buildingHeight(tags);
      polygons.forEach((polygon, index) => {
        const feature = baseFeature(element, sourceId, "building");
        if (polygons.length > 1) {
          feature.id = `${feature.id}-part-${index + 1}`;
        }
        features.push({
          ...feature,
          geometry: { type: "Polygon", coordinates: [polygon] },
          properties: {
            ...names(tags),
            building: normalizeName(tags.building),
            category: placeCategory(tags),
            roofShape: normalizeName(tags["roof:shape"]),
            address: {
              houseNumber: normalizeName(tags["addr:housenumber"]),
              street: normalizeName(tags["addr:street"]),
            },
            ...height,
          },
        });
      });
    }

    if (element.type === "way" && tags.highway && points.length >= 2) {
      const parts = clippedLineParts(points, bounds);
      parts.forEach((part, index) => {
        const feature = baseFeature(element, sourceId, "road");
        if (parts.length > 1) feature.id = `${feature.id}-part-${index + 1}`;
        features.push({
          ...feature,
          geometry: { type: "LineString", coordinates: part },
          properties: {
            ...names(tags),
            highway: normalizeName(tags.highway),
            surface: normalizeName(tags.surface),
            ...roadWidth(tags),
          },
        });
      });
    }

    const area = areaKind(tags);
    if (element.type !== "node" && area && polygons.length > 0) {
      polygons.forEach((polygon, index) => {
        const feature = baseFeature(element, sourceId, area);
        if (polygons.length > 1) {
          feature.id = `${feature.id}-part-${index + 1}`;
        }
        features.push({
          ...feature,
          geometry: { type: "Polygon", coordinates: [polygon] },
          properties: {
            ...names(tags),
            category: area,
            surface: normalizeName(tags.surface),
          },
        });
      });
    }

    if (element.type === "node" && tags.natural === "tree") {
      const tree = makePointFeature(element, sourceId, "tree", "tree", bounds);
      if (tree) features.push(tree);
    }

    const category = placeCategory(tags);
    if (category) {
      const place = makePointFeature(
        element,
        sourceId,
        "place",
        category,
        bounds,
      );
      if (place) features.push(place);
    }
  }

  features.sort((left, right) => left.id.localeCompare(right.id));
  const counts = features.reduce((result, feature) => {
    result[feature.kind] = (result[feature.kind] || 0) + 1;
    return result;
  }, {});
  return deepFreeze({
    schemaVersion: 1,
    sourceId,
    sourceTimestamp: snapshot.osm3s?.timestamp_osm_base || null,
    attribution: "© OpenStreetMap contributors",
    license: "ODbL-1.0",
    features,
    counts,
  });
}

export const OSM_NORMALIZER_LIMITS = deepFreeze({
  maxSourceElements: MAX_SOURCE_ELEMENTS,
  maxNameLength: MAX_NAME_LENGTH,
  maxBuildingHeightM: BUILDING_DIMENSION_LIMITS.normalizedHeightM,
  maxBuildingLevels: BUILDING_DIMENSION_LIMITS.normalizedSourceLevels,
});
