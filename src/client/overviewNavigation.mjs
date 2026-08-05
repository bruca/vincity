const MIN_DIRECTION_LENGTH = 1e-9;
const MIN_GROUND_DIRECTION_Y = 1e-6;

function finiteNumber(value) {
  return Number.isFinite(value);
}

function requireFinitePoint(point, label) {
  if (!point || !finiteNumber(point.x) || !finiteNumber(point.z)) {
    throw new TypeError(`${label} must contain finite x and z values.`);
  }
  return point;
}

function requireBounds(bounds) {
  if (
    !bounds ||
    !finiteNumber(bounds.minX) ||
    !finiteNumber(bounds.maxX) ||
    !finiteNumber(bounds.minZ) ||
    !finiteNumber(bounds.maxZ) ||
    bounds.minX > bounds.maxX ||
    bounds.minZ > bounds.maxZ
  ) {
    throw new TypeError("Overview bounds must be finite and ordered.");
  }
  return bounds;
}

function requireRadiusLimits(minRadiusM, maxRadiusM) {
  if (
    !finiteNumber(minRadiusM) ||
    !finiteNumber(maxRadiusM) ||
    minRadiusM <= 0 ||
    minRadiusM > maxRadiusM
  ) {
    throw new TypeError("Overview radius limits must be finite and ordered.");
  }
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

export function createOverviewBounds(tileIndex) {
  const origin = tileIndex?.coordinateSystem?.origin;
  const tiles = tileIndex?.tiles;
  if (
    tileIndex?.coordinateSystem?.crs !== "EPSG:32649" ||
    origin?.crs !== "EPSG:32649" ||
    !finiteNumber(origin.eastingM) ||
    !finiteNumber(origin.northingM) ||
    !Array.isArray(tiles) ||
    tiles.length === 0
  ) {
    throw new TypeError(
      "Overview bounds require a non-empty EPSG:32649 world tile index.",
    );
  }

  let minEastingM = Number.POSITIVE_INFINITY;
  let maxEastingM = Number.NEGATIVE_INFINITY;
  let minNorthingM = Number.POSITIVE_INFINITY;
  let maxNorthingM = Number.NEGATIVE_INFINITY;
  for (const tile of tiles) {
    const bounds = tile?.bounds;
    if (
      bounds?.crs !== "EPSG:32649" ||
      !finiteNumber(bounds.minEastingM) ||
      !finiteNumber(bounds.maxEastingM) ||
      !finiteNumber(bounds.minNorthingM) ||
      !finiteNumber(bounds.maxNorthingM) ||
      bounds.minEastingM > bounds.maxEastingM ||
      bounds.minNorthingM > bounds.maxNorthingM
    ) {
      throw new TypeError("Every overview tile needs ordered UTM bounds.");
    }
    minEastingM = Math.min(minEastingM, bounds.minEastingM);
    maxEastingM = Math.max(maxEastingM, bounds.maxEastingM);
    minNorthingM = Math.min(minNorthingM, bounds.minNorthingM);
    maxNorthingM = Math.max(maxNorthingM, bounds.maxNorthingM);
  }

  return Object.freeze({
    minX: minEastingM - origin.eastingM,
    maxX: maxEastingM - origin.eastingM,
    minZ: origin.northingM - maxNorthingM,
    maxZ: origin.northingM - minNorthingM,
  });
}

export function clampOverviewPoint(point, bounds) {
  requireFinitePoint(point, "Overview point");
  requireBounds(bounds);
  return Object.freeze({
    x: clamp(point.x, bounds.minX, bounds.maxX),
    z: clamp(point.z, bounds.minZ, bounds.maxZ),
  });
}

export function clampOverviewState({
  target,
  radiusM,
  bounds,
  minRadiusM,
  maxRadiusM,
}) {
  requireFinitePoint(target, "Overview target");
  requireBounds(bounds);
  requireRadiusLimits(minRadiusM, maxRadiusM);
  if (!finiteNumber(radiusM)) {
    throw new TypeError("Overview radius must be finite.");
  }
  return Object.freeze({
    target: clampOverviewPoint(target, bounds),
    radiusM: clamp(radiusM, minRadiusM, maxRadiusM),
  });
}

export function zoomOverviewTowardAnchor({
  target,
  radiusM,
  anchor,
  zoomFactor,
  bounds,
  minRadiusM,
  maxRadiusM,
}) {
  requireFinitePoint(anchor, "Overview zoom anchor");
  if (!finiteNumber(zoomFactor) || zoomFactor <= 0) {
    throw new TypeError("Overview zoom factor must be positive and finite.");
  }
  const current = clampOverviewState({
    target,
    radiusM,
    bounds,
    minRadiusM,
    maxRadiusM,
  });
  const nextRadiusM = clamp(
    current.radiusM * zoomFactor,
    minRadiusM,
    maxRadiusM,
  );
  const appliedFactor = nextRadiusM / current.radiusM;
  return clampOverviewState({
    target: {
      x: current.target.x + (anchor.x - current.target.x) * (1 - appliedFactor),
      z: current.target.z + (anchor.z - current.target.z) * (1 - appliedFactor),
    },
    radiusM: nextRadiusM,
    bounds,
    minRadiusM,
    maxRadiusM,
  });
}

export function focusOverviewAtAnchor({
  radiusM,
  anchor,
  zoomFactor,
  bounds,
  minRadiusM,
  maxRadiusM,
}) {
  requireFinitePoint(anchor, "Overview focus anchor");
  if (!finiteNumber(radiusM) || !finiteNumber(zoomFactor) || zoomFactor <= 0) {
    throw new TypeError(
      "Overview focus requires a finite radius and zoom factor.",
    );
  }
  return clampOverviewState({
    target: anchor,
    radiusM: radiusM * zoomFactor,
    bounds,
    minRadiusM,
    maxRadiusM,
  });
}

export function panOverviewBetweenAnchors({
  target,
  radiusM,
  previousAnchor,
  currentAnchor,
  bounds,
  minRadiusM,
  maxRadiusM,
}) {
  requireFinitePoint(previousAnchor, "Previous overview pan anchor");
  requireFinitePoint(currentAnchor, "Current overview pan anchor");
  const current = clampOverviewState({
    target,
    radiusM,
    bounds,
    minRadiusM,
    maxRadiusM,
  });
  return clampOverviewState({
    target: {
      x: current.target.x + previousAnchor.x - currentAnchor.x,
      z: current.target.z + previousAnchor.z - currentAnchor.z,
    },
    radiusM: current.radiusM,
    bounds,
    minRadiusM,
    maxRadiusM,
  });
}

export function groundAnchorFromRay({
  origin,
  direction,
  fallbackDistanceM,
  bounds,
}) {
  if (
    !origin ||
    !direction ||
    !finiteNumber(origin.x) ||
    !finiteNumber(origin.y) ||
    !finiteNumber(origin.z) ||
    !finiteNumber(direction.x) ||
    !finiteNumber(direction.y) ||
    !finiteNumber(direction.z) ||
    !finiteNumber(fallbackDistanceM) ||
    fallbackDistanceM <= 0
  ) {
    throw new TypeError("Overview ground rays must contain finite 3D values.");
  }
  requireBounds(bounds);
  const directionLength = Math.hypot(direction.x, direction.y, direction.z);
  if (directionLength < MIN_DIRECTION_LENGTH) {
    throw new TypeError("Overview ground ray direction cannot be zero.");
  }
  const normalized = {
    x: direction.x / directionLength,
    y: direction.y / directionLength,
    z: direction.z / directionLength,
  };
  const groundDistanceM =
    normalized.y < -MIN_GROUND_DIRECTION_Y
      ? -origin.y / normalized.y
      : fallbackDistanceM;
  const distanceM =
    finiteNumber(groundDistanceM) && groundDistanceM > 0
      ? groundDistanceM
      : fallbackDistanceM;
  return clampOverviewPoint(
    {
      x: origin.x + normalized.x * distanceM,
      z: origin.z + normalized.z * distanceM,
    },
    bounds,
  );
}

export function wheelOverviewZoomFactor(
  deltaY,
  deltaMode = 0,
  viewportHeightPx = 800,
) {
  if (
    !finiteNumber(deltaY) ||
    ![0, 1, 2].includes(deltaMode) ||
    !finiteNumber(viewportHeightPx) ||
    viewportHeightPx <= 0
  ) {
    throw new TypeError("Overview wheel input must be finite and supported.");
  }
  const deltaScale =
    deltaMode === 1 ? 16 : deltaMode === 2 ? viewportHeightPx : 1;
  const normalizedDelta = clamp(deltaY * deltaScale, -240, 240);
  return Math.exp(normalizedDelta * 0.00088);
}

export function pinchOverviewZoomFactor(previousDistancePx, distancePx) {
  if (
    !finiteNumber(previousDistancePx) ||
    !finiteNumber(distancePx) ||
    previousDistancePx <= 0 ||
    distancePx <= 0
  ) {
    throw new TypeError(
      "Overview pinch distances must be positive and finite.",
    );
  }
  return clamp(previousDistancePx / distancePx, 0.5, 2);
}

export function isOverviewDoubleTap(previousTap, currentTap, limits = {}) {
  if (!previousTap || !currentTap) return false;
  const maxDelayMs = limits.maxDelayMs ?? 360;
  const maxDistancePx = limits.maxDistancePx ?? 24;
  if (
    !finiteNumber(previousTap.x) ||
    !finiteNumber(previousTap.y) ||
    !finiteNumber(previousTap.timeMs) ||
    !finiteNumber(currentTap.x) ||
    !finiteNumber(currentTap.y) ||
    !finiteNumber(currentTap.timeMs) ||
    !finiteNumber(maxDelayMs) ||
    !finiteNumber(maxDistancePx) ||
    maxDelayMs < 0 ||
    maxDistancePx < 0
  ) {
    return false;
  }
  const delayMs = currentTap.timeMs - previousTap.timeMs;
  return (
    delayMs >= 0 &&
    delayMs <= maxDelayMs &&
    Math.hypot(currentTap.x - previousTap.x, currentTap.y - previousTap.y) <=
      maxDistancePx
  );
}

export const OVERVIEW_NAVIGATION_DEFAULTS = Object.freeze({
  minRadiusM: 80,
  maxRadiusM: 1_600,
  doubleFocusZoomFactor: 0.75,
  groundRayFallbackRadiusFactor: 2,
  doubleTapMaxDelayMs: 360,
  doubleTapMaxDistancePx: 24,
});
