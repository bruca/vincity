import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";

const WGS84_SEMI_MAJOR_AXIS_M = 6_378_137;
const WGS84_ECCENTRICITY_SQUARED = 0.00669437999014;
const UTM_SCALE_FACTOR = 0.9996;
const UTM_ZONE_49_CENTRAL_MERIDIAN_RAD = (111 * Math.PI) / 180;

function radians(degrees) {
  return (degrees * Math.PI) / 180;
}

function assertCoordinate(value, min, max, label) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new EngineContractError(
      "invalid_coordinate",
      `${label} is outside the supported coordinate range.`,
    );
  }
}

/**
 * Projects WGS84 coordinates into UTM zone 49N using the EPSG transverse
 * Mercator parameters. Vincity keeps source geometry in WGS84 and uses these
 * metre coordinates only for deterministic gameplay and render assets.
 */
export function projectWgs84ToUtm49({ longitude, latitude }) {
  assertCoordinate(longitude, 108, 114, "Longitude");
  assertCoordinate(latitude, 0, 84, "Latitude");

  const phi = radians(latitude);
  const lambda = radians(longitude);
  const eccentricityPrimeSquared =
    WGS84_ECCENTRICITY_SQUARED / (1 - WGS84_ECCENTRICITY_SQUARED);
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);
  const radius =
    WGS84_SEMI_MAJOR_AXIS_M /
    Math.sqrt(1 - WGS84_ECCENTRICITY_SQUARED * sinPhi ** 2);
  const tangentSquared = tanPhi ** 2;
  const curvature = eccentricityPrimeSquared * cosPhi ** 2;
  const longitudinalArc = cosPhi * (lambda - UTM_ZONE_49_CENTRAL_MERIDIAN_RAD);
  const e2 = WGS84_ECCENTRICITY_SQUARED;
  const meridionalArc =
    WGS84_SEMI_MAJOR_AXIS_M *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) *
        Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));

  const eastingM =
    UTM_SCALE_FACTOR *
      radius *
      (longitudinalArc +
        ((1 - tangentSquared + curvature) * longitudinalArc ** 3) / 6 +
        ((5 -
          18 * tangentSquared +
          tangentSquared ** 2 +
          72 * curvature -
          58 * eccentricityPrimeSquared) *
          longitudinalArc ** 5) /
          120) +
    500_000;
  const northingM =
    UTM_SCALE_FACTOR *
    (meridionalArc +
      radius *
        tanPhi *
        (longitudinalArc ** 2 / 2 +
          ((5 - tangentSquared + 9 * curvature + 4 * curvature ** 2) *
            longitudinalArc ** 4) /
            24 +
          ((61 -
            58 * tangentSquared +
            tangentSquared ** 2 +
            600 * curvature -
            330 * eccentricityPrimeSquared) *
            longitudinalArc ** 6) /
            720));

  return deepFreeze({ crs: "EPSG:32649", eastingM, northingM });
}

export function localizeWgs84(coordinate, origin) {
  const projected = projectWgs84ToUtm49({
    longitude: coordinate[0],
    latitude: coordinate[1],
  });
  return deepFreeze({
    x: projected.eastingM - origin.eastingM,
    y: 0,
    z: origin.northingM - projected.northingM,
  });
}

export function projectBoundsCenter(bounds) {
  if (!Array.isArray(bounds) || bounds.length !== 4) {
    throw new EngineContractError(
      "invalid_bounds",
      "Bounds must be [minLon, minLat, maxLon, maxLat].",
    );
  }
  const [minLon, minLat, maxLon, maxLat] = bounds;
  if (minLon >= maxLon || minLat >= maxLat) {
    throw new EngineContractError(
      "invalid_bounds",
      "Bounds minimums must be less than maximums.",
    );
  }
  return projectWgs84ToUtm49({
    longitude: (minLon + maxLon) / 2,
    latitude: (minLat + maxLat) / 2,
  });
}
