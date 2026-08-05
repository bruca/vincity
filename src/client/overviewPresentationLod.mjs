// @ts-check

/**
 * Camera radii and renderer-only scale limits for the compact overview.
 * The scale is applied to one presentation root containing roads, buildings,
 * vegetation, vehicles, and optional overlays. Canonical world geometry stays
 * in local metres and Street 3D always restores scale 1.
 */
export const OVERVIEW_PRESENTATION_LOD_DEFAULTS = Object.freeze({
  nearRadiusM: 120,
  farRadiusM: 1_000,
  minimumScale: 0.24,
  maximumScale: 1,
  responsePerSecond: 10,
});

function finitePositive(value, label) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${label} must be positive and finite.`);
  }
  return value;
}

function finitePoint(point, label) {
  if (
    !point ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.z) ||
    (point.y !== undefined && !Number.isFinite(point.y))
  ) {
    throw new TypeError(`${label} must have finite local coordinates.`);
  }
  return point;
}

function presentationInput(point, focus, scale) {
  finitePoint(point, "Overview point");
  finitePoint(focus, "Overview focus");
  finitePositive(scale, "Overview presentation scale");
  return { point, focus, scale };
}

/**
 * Convert overview camera radius to a smooth presentation scale. Logarithmic
 * distance follows perceived zoom more naturally than linear interpolation.
 *
 * @param {number} radiusM
 * @returns {number}
 */
export function overviewPresentationScaleForRadius(radiusM) {
  finitePositive(radiusM, "Overview camera radius");
  const { nearRadiusM, farRadiusM, minimumScale, maximumScale } =
    OVERVIEW_PRESENTATION_LOD_DEFAULTS;
  const progress = Math.max(
    0,
    Math.min(
      1,
      Math.log(radiusM / nearRadiusM) / Math.log(farRadiusM / nearRadiusM),
    ),
  );
  const eased = progress * progress * (3 - 2 * progress);
  return maximumScale + (minimumScale - maximumScale) * eased;
}

/**
 * Smooth one presentation scale toward another without frame-rate coupling.
 *
 * @param {{currentScale: number, targetScale: number, deltaSeconds: number}} input
 * @returns {number}
 */
export function approachOverviewPresentationScale({
  currentScale,
  targetScale,
  deltaSeconds,
}) {
  finitePositive(currentScale, "Current overview presentation scale");
  finitePositive(targetScale, "Target overview presentation scale");
  if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
    throw new TypeError(
      "Overview presentation scale delta must be finite and non-negative.",
    );
  }
  if (deltaSeconds === 0 || currentScale === targetScale) return currentScale;
  const boundedDeltaSeconds = Math.min(deltaSeconds, 0.25);
  const blend =
    1 -
    Math.exp(
      -OVERVIEW_PRESENTATION_LOD_DEFAULTS.responsePerSecond *
        boundedDeltaSeconds,
    );
  const next = currentScale + (targetScale - currentScale) * blend;
  return Math.abs(next - targetScale) < 1e-4 ? targetScale : next;
}

/**
 * Map a canonical local point into the compact overview around a fixed focus.
 *
 * @param {{x:number,y?:number,z:number}} point
 * @param {{focus:{x:number,y?:number,z:number},scale:number}} presentation
 */
export function presentOverviewPoint(point, { focus, scale }) {
  presentationInput(point, focus, scale);
  return {
    x: focus.x + (point.x - focus.x) * scale,
    ...(point.y === undefined
      ? {}
      : {
          y: (focus.y ?? 0) + (point.y - (focus.y ?? 0)) * scale,
        }),
    z: focus.z + (point.z - focus.z) * scale,
  };
}

/**
 * Map a compact-overview point back into canonical local metres.
 *
 * @param {{x:number,y?:number,z:number}} point
 * @param {{focus:{x:number,y?:number,z:number},scale:number}} presentation
 */
export function restoreOverviewPoint(point, { focus, scale }) {
  presentationInput(point, focus, scale);
  return {
    x: focus.x + (point.x - focus.x) / scale,
    ...(point.y === undefined
      ? {}
      : {
          y: (focus.y ?? 0) + (point.y - (focus.y ?? 0)) / scale,
        }),
    z: focus.z + (point.z - focus.z) / scale,
  };
}

/**
 * Transform canonical local bounds into the current overview presentation.
 *
 * @param {{minX:number,maxX:number,minZ:number,maxZ:number}} bounds
 * @param {{focus:{x:number,y?:number,z:number},scale:number}} presentation
 */
export function presentOverviewBounds(bounds, presentation) {
  if (
    !bounds ||
    ![bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ].every(
      Number.isFinite,
    ) ||
    bounds.minX > bounds.maxX ||
    bounds.minZ > bounds.maxZ
  ) {
    throw new TypeError("Overview bounds must be finite and ordered.");
  }
  const minimum = presentOverviewPoint(
    { x: bounds.minX, z: bounds.minZ },
    presentation,
  );
  const maximum = presentOverviewPoint(
    { x: bounds.maxX, z: bounds.maxZ },
    presentation,
  );
  return {
    minX: minimum.x,
    maxX: maximum.x,
    minZ: minimum.z,
    maxZ: maximum.z,
  };
}
