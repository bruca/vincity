// @ts-check

import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";

const MIN_CONTEXT_SPAN_M = 120;
const MAX_MOUNTAINS = 12;

function pointsFromGeometry(geometry) {
  if (Array.isArray(geometry)) {
    return geometry.flatMap(pointsFromGeometry);
  }
  return geometry && Number.isFinite(geometry.x) && Number.isFinite(geometry.z)
    ? [{ x: geometry.x, z: geometry.z }]
    : [];
}

function localBounds(features) {
  const points = features.flatMap((feature) =>
    pointsFromGeometry(feature?.localGeometry),
  );
  if (points.length === 0) return null;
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

function centroid(points) {
  return points.reduce(
    (total, point) => ({
      x: total.x + point.x / points.length,
      z: total.z + point.z / points.length,
    }),
    { x: 0, z: 0 },
  );
}

function nearestBoundarySide(point, bounds) {
  return [
    { side: "west", distance: Math.abs(point.x - bounds.minX) },
    { side: "east", distance: Math.abs(bounds.maxX - point.x) },
    { side: "north", distance: Math.abs(point.z - bounds.minZ) },
    { side: "south", distance: Math.abs(bounds.maxZ - point.z) },
  ].sort(
    (left, right) =>
      left.distance - right.distance || left.side.localeCompare(right.side),
  )[0].side;
}

function seaDescriptor(side, bounds, sourceFeatureIds) {
  const spanX = Math.max(MIN_CONTEXT_SPAN_M, bounds.maxX - bounds.minX);
  const spanZ = Math.max(MIN_CONTEXT_SPAN_M, bounds.maxZ - bounds.minZ);
  const depthM = Math.max(260, Math.max(spanX, spanZ) * 0.9);
  const crossMarginM = Math.max(70, Math.min(spanX, spanZ) * 0.18);
  if (side === "east" || side === "west") {
    return Object.freeze({
      side,
      center: Object.freeze({
        x:
          side === "east" ? bounds.maxX + depthM / 2 : bounds.minX - depthM / 2,
        z: (bounds.minZ + bounds.maxZ) / 2,
      }),
      widthM: depthM,
      depthM: spanZ + crossMarginM * 2,
      sourceFeatureIds: Object.freeze([...sourceFeatureIds]),
      ruleId: "source-beach-nearest-boundary-sea-context-v1",
    });
  }
  return Object.freeze({
    side,
    center: Object.freeze({
      x: (bounds.minX + bounds.maxX) / 2,
      z: side === "south" ? bounds.maxZ + depthM / 2 : bounds.minZ - depthM / 2,
    }),
    widthM: spanX + crossMarginM * 2,
    depthM,
    sourceFeatureIds: Object.freeze([...sourceFeatureIds]),
    ruleId: "source-beach-nearest-boundary-sea-context-v1",
  });
}

function mountainDescriptors(bounds, seaSide) {
  const spanX = Math.max(MIN_CONTEXT_SPAN_M, bounds.maxX - bounds.minX);
  const spanZ = Math.max(MIN_CONTEXT_SPAN_M, bounds.maxZ - bounds.minZ);
  const sides = ["west", "east", "north", "south"].filter(
    (side) => side !== seaSide,
  );
  const mountains = [];
  for (const side of sides) {
    for (
      let slot = 0;
      slot < 4 && mountains.length < MAX_MOUNTAINS;
      slot += 1
    ) {
      const progress = (slot + 0.5) / 4;
      const seed = mountains.length + 1;
      const heightM = 42 + ((seed * 19) % 43);
      const radiusM = 34 + ((seed * 13) % 29);
      const outwardM = radiusM * 0.7 + 32;
      const x =
        side === "west"
          ? bounds.minX - outwardM
          : side === "east"
            ? bounds.maxX + outwardM
            : bounds.minX + spanX * progress;
      const z =
        side === "north"
          ? bounds.minZ - outwardM
          : side === "south"
            ? bounds.maxZ + outwardM
            : bounds.minZ + spanZ * progress;
      mountains.push(
        Object.freeze({
          id: `presentation-mountain-${side}-${slot + 1}`,
          position: Object.freeze({ x, z }),
          heightM,
          radiusM,
          tessellation: 5 + (seed % 3),
        }),
      );
    }
  }
  return Object.freeze(mountains);
}

/**
 * Create deterministic scenery outside the canonical release envelope. The
 * beach chooses only which edge receives a sea continuation. Mountains remain
 * explicitly non-geographic atmosphere until a registered elevation source is
 * available.
 */
export function createScenicBackdropLayout(features) {
  if (!Array.isArray(features)) {
    throw new TypeError("Scenic backdrop features must be an array.");
  }
  const bounds = localBounds(features);
  if (!bounds) {
    return Object.freeze({ sea: null, mountains: Object.freeze([]) });
  }
  const beaches = features
    .filter(({ kind }) => kind === "beach")
    .map((feature) => ({
      id: String(feature.id),
      points: pointsFromGeometry(feature.localGeometry),
    }))
    .filter(({ points }) => points.length >= 3);
  const beachPoints = beaches.flatMap(({ points }) => points);
  const seaSide =
    beachPoints.length > 0
      ? nearestBoundarySide(centroid(beachPoints), bounds)
      : null;
  return Object.freeze({
    sea: seaSide
      ? seaDescriptor(
          seaSide,
          bounds,
          beaches.map(({ id }) => id),
        )
      : null,
    mountains: mountainDescriptors(bounds, seaSide),
  });
}

function scenicMetadata(kind, extra = {}) {
  return Object.freeze({
    vincityPresentation: "scenic-backdrop",
    kind,
    canonicalGeometry: false,
    geographicTruth: false,
    collision: "none",
    presentationOnly: true,
    ...extra,
  });
}

/** Build non-pickable Babylon scenery without touching collision or semantic data. */
export function createBabylonScenicBackdrop({
  scene,
  semantic,
  presentationRoot = null,
  createLayout = createScenicBackdropLayout,
}) {
  if (
    !scene ||
    !Array.isArray(semantic?.features) ||
    typeof createLayout !== "function" ||
    (presentationRoot !== null && typeof presentationRoot !== "object")
  ) {
    throw new Error("The scenic backdrop ports are invalid.");
  }
  const layout = createLayout(semantic.features);
  const root = new TransformNode("vincity-scenic-backdrop", scene);
  root.parent = presentationRoot;
  root.metadata = scenicMetadata("root", {
    mountainRuleId: "presentation-only-low-poly-mountain-context-v1",
  });

  const seaMaterial = new StandardMaterial("vincity-sea-context", scene);
  seaMaterial.diffuseColor = new Color3(0.22, 0.57, 0.82);
  seaMaterial.specularColor = new Color3(0.08, 0.18, 0.24);
  seaMaterial.roughness = 0.72;
  let seaMesh = null;
  if (layout.sea) {
    seaMesh = MeshBuilder.CreateGround(
      "vincity-presentation-sea",
      { width: layout.sea.widthM, height: layout.sea.depthM, subdivisions: 1 },
      scene,
    );
    seaMesh.position.set(layout.sea.center.x, -0.04, layout.sea.center.z);
    seaMesh.material = seaMaterial;
    seaMesh.parent = root;
    seaMesh.isPickable = false;
    seaMesh.checkCollisions = false;
    seaMesh.receiveShadows = false;
    seaMesh.metadata = scenicMetadata("sea-context", {
      sourceFeatureIds: layout.sea.sourceFeatureIds,
      ruleId: layout.sea.ruleId,
    });
  }

  const mountainMaterials = [0, 1].map((index) => {
    const material = new StandardMaterial(
      `vincity-mountain-context-${index + 1}`,
      scene,
    );
    material.diffuseColor =
      index === 0 ? new Color3(0.27, 0.42, 0.34) : new Color3(0.36, 0.5, 0.39);
    material.specularColor = Color3.Black();
    material.roughness = 1;
    return material;
  });
  const mountainMeshes = layout.mountains.map((mountain, index) => {
    const mesh = MeshBuilder.CreateCylinder(
      mountain.id,
      {
        height: mountain.heightM,
        diameterBottom: mountain.radiusM * 2,
        diameterTop: 0,
        tessellation: mountain.tessellation,
        subdivisions: 1,
      },
      scene,
    );
    mesh.position.set(
      mountain.position.x,
      mountain.heightM / 2 - 0.08,
      mountain.position.z,
    );
    mesh.rotation.y = (index * Math.PI) / 7;
    mesh.material = mountainMaterials[index % mountainMaterials.length];
    mesh.parent = root;
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.receiveShadows = false;
    mesh.metadata = scenicMetadata("mountain-context", {
      ruleId: "presentation-only-low-poly-mountain-context-v1",
    });
    return mesh;
  });
  let disposed = false;

  function snapshot() {
    return Object.freeze({
      state: disposed ? "disposed" : "ready",
      seaState: layout.sea ? "presentation-only" : "unavailable",
      mountainCount: disposed ? 0 : mountainMeshes.length,
      geographicTruth: false,
    });
  }

  return Object.freeze({
    getSnapshot: snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      root.dispose(false, true);
      seaMaterial.dispose();
      mountainMaterials.forEach((material) => material.dispose());
      return snapshot();
    },
  });
}
