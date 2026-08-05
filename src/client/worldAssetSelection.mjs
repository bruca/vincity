import { frozenJson } from "../engine/contracts.mjs";

const SELECTABLE_KINDS = new Set(["building", "green-space", "place", "tree"]);

function finitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.z);
}

function boundsFor(points, minimumY = 0, maximumY = 0.25) {
  return {
    minX: Math.min(...points.map(({ x }) => x)),
    maxX: Math.max(...points.map(({ x }) => x)),
    minY: minimumY,
    maxY: maximumY,
    minZ: Math.min(...points.map(({ z }) => z)),
    maxZ: Math.max(...points.map(({ z }) => z)),
  };
}

function pointBounds(point, radiusM, heightM) {
  return {
    minX: point.x - radiusM,
    maxX: point.x + radiusM,
    minY: 0,
    maxY: heightM,
    minZ: point.z - radiusM,
    maxZ: point.z + radiusM,
  };
}

function rayBoxDistance(ray, bounds) {
  let minimum = 0;
  let maximum = Number.POSITIVE_INFINITY;
  for (const axis of ["X", "Y", "Z"]) {
    const origin = ray.origin[axis.toLowerCase()];
    const direction = ray.direction[axis.toLowerCase()];
    const low = bounds[`min${axis}`];
    const high = bounds[`max${axis}`];
    if (Math.abs(direction) < 1e-9) {
      if (origin < low || origin > high) return null;
      continue;
    }
    const first = (low - origin) / direction;
    const second = (high - origin) / direction;
    minimum = Math.max(minimum, Math.min(first, second));
    maximum = Math.min(maximum, Math.max(first, second));
    if (minimum > maximum) return null;
  }
  return maximum >= 0 ? minimum : null;
}

function containingBuildingForPlace(features, placeFeatureId) {
  return (
    features.find(
      (candidate) =>
        candidate?.kind === "building" &&
        Array.isArray(candidate.mockProfile?.placeAnchors) &&
        candidate.mockProfile.placeAnchors.some(
          ({ featureId }) => featureId === placeFeatureId,
        ),
    ) || null
  );
}

function sourceDescriptor(source = {}) {
  return {
    registrySourceId: source.registrySourceId || null,
    featureId: source.featureId || null,
    confidence: source.confidence || null,
    pipeline: source.pipeline || null,
  };
}

function descriptor(feature, features) {
  const properties = feature.properties || {};
  const placeAnchors = Array.isArray(feature.mockProfile?.placeAnchors)
    ? feature.mockProfile.placeAnchors
    : [];
  const targetBuilding =
    feature.kind === "place"
      ? containingBuildingForPlace(features, feature.id)
      : feature.kind === "building"
        ? feature
        : null;
  return frozenJson(
    {
      schemaVersion: 2,
      featureId: feature.id,
      kind: feature.kind,
      targetFeatureId: targetBuilding?.id || null,
      targetKind: targetBuilding?.kind || null,
      name: properties.name || null,
      nameEn: properties.nameEn || null,
      nameBasis: properties.name ? "source-feature-name" : "unnamed",
      category: properties.category || properties.building || null,
      placeAnchors: placeAnchors.map((anchor) => ({ ...anchor })),
      mockProfile: targetBuilding?.mockProfile || feature.mockProfile || null,
      visualProfile:
        targetBuilding?.visualProfile || feature.visualProfile || null,
      observationSource: sourceDescriptor(feature.source),
      buildingMassingSource: sourceDescriptor(
        targetBuilding?.source || feature.source,
      ),
    },
    "world asset selection",
  );
}

/**
 * Describe one semantic feature and, for a mapped place, resolve the immutable
 * host-building target separately from the displayed place observation.
 */
export function describeWorldAsset(features, featureId) {
  if (!Array.isArray(features) || typeof featureId !== "string") return null;
  const feature = features.find((candidate) => candidate?.id === featureId);
  if (!feature || !SELECTABLE_KINDS.has(feature.kind)) return null;
  return descriptor(feature, features);
}

/**
 * Select the closest source-backed semantic asset intersected by a 3D ray.
 * Render meshes are intentionally not trusted as identifiers.
 *
 * @param {Array<object>} features
 * @param {{origin: {x:number,y:number,z:number}, direction: {x:number,y:number,z:number}}} ray
 * @param {{pointRadiusM?: number, pointHeightM?: number}=} options
 */
export function selectWorldAssetFromRay(features, ray, options = {}) {
  if (
    !Array.isArray(features) ||
    ![ray?.origin?.x, ray?.origin?.y, ray?.origin?.z].every(Number.isFinite) ||
    ![ray?.direction?.x, ray?.direction?.y, ray?.direction?.z].every(
      Number.isFinite,
    ) ||
    Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z) < 1e-9
  ) {
    return null;
  }
  const pointRadiusM = Math.max(0.5, options.pointRadiusM || 4);
  const pointHeightM = Math.max(1, options.pointHeightM || 8);
  const matches = [];
  for (const feature of features) {
    if (!feature?.id || !SELECTABLE_KINDS.has(feature.kind)) continue;
    let bounds;
    if (finitePoint(feature.localGeometry)) {
      bounds = pointBounds(feature.localGeometry, pointRadiusM, pointHeightM);
    } else if (
      Array.isArray(feature.localGeometry) &&
      feature.localGeometry.length >= 3 &&
      feature.localGeometry.every(finitePoint)
    ) {
      bounds = boundsFor(
        feature.localGeometry,
        0,
        feature.kind === "building"
          ? Math.max(1, feature.properties?.heightM || 3.2)
          : 0.35,
      );
    } else {
      continue;
    }
    const distance = rayBoxDistance(ray, bounds);
    if (distance === null) continue;
    matches.push({ distance, feature });
  }
  matches.sort(
    (left, right) =>
      left.distance - right.distance ||
      left.feature.id.localeCompare(right.feature.id),
  );
  return matches.length > 0 ? descriptor(matches[0].feature, features) : null;
}

export const WORLD_ASSET_SELECTION = Object.freeze({
  kinds: Object.freeze([...SELECTABLE_KINDS].sort()),
});
