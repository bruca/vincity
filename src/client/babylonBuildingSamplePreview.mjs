// @ts-check

import earcut from "earcut";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder.js";
import { PolygonMeshBuilder } from "@babylonjs/core/Meshes/polygonMesh.js";

const VARIANTS = new Set(["original", "modern", "retro"]);
const TRIMS = new Set(["slim", "grid", "heavy"]);
const CANOPIES = new Set(["flat", "blade", "striped"]);
const COLOR_PATTERN = /^#[0-9A-F]{6}$/;
const SAMPLE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,95}$/;

function polygonPoints(feature) {
  if (
    feature?.kind !== "building" ||
    !Array.isArray(feature.localGeometry) ||
    feature.localGeometry.length < 3
  ) {
    return null;
  }
  const points = feature.localGeometry
    .filter(({ x, z }) => Number.isFinite(x) && Number.isFinite(z))
    .map(({ x, z }) => ({ x, z }));
  if (points.length > 3) {
    const first = points[0];
    const last = points.at(-1);
    if (first.x === last.x && first.z === last.z) points.pop();
  }
  return points.length >= 3 ? points : null;
}

function buildingHeight(feature) {
  const value =
    feature?.mockProfile?.massing?.heightM ?? feature?.properties?.heightM;
  return Number.isFinite(value) && value >= 1 ? value : null;
}

function material(scene, name, hex, { alpha = 1, emissive = 0 } = {}) {
  const result = new StandardMaterial(name, scene);
  const color = Color3.FromHexString(hex);
  result.diffuseColor = color;
  result.specularColor = new Color3(0.1, 0.13, 0.12);
  result.emissiveColor = color.scale(emissive);
  result.alpha = alpha;
  result.backFaceCulling = false;
  result.zOffset = -2;
  result.zOffsetUnits = -2;
  return result;
}

function polygonMesh(scene, name, points, topY, depth, meshMaterial) {
  const builder = new PolygonMeshBuilder(
    name,
    points.map(({ x, z }) => new Vector2(x, z)),
    scene,
    earcut,
  );
  const mesh = builder.build(false, depth);
  mesh.position.y = topY;
  mesh.material = meshMaterial;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

function highlightLines(scene, featureId, points, heightM, presentationRoot) {
  const lower = points.map(({ x, z }) => new Vector3(x, 0.08, z));
  const upper = points.map(({ x, z }) => new Vector3(x, heightM + 0.08, z));
  const close = (values) => [...values, values[0]];
  const lines = [
    close(lower),
    close(upper),
    ...points.map((_, index) => [lower[index], upper[index]]),
  ];
  const mesh = MeshBuilder.CreateLineSystem(
    `creator-building-selection-${featureId}`,
    { lines, updatable: false },
    scene,
  );
  mesh.color = Color3.FromHexString("#FFC45C");
  mesh.alpha = 0.95;
  mesh.isPickable = false;
  mesh.renderingGroupId = 2;
  if (presentationRoot) mesh.parent = presentationRoot;
  return mesh;
}

function facadeGridLines(scene, name, points, heightM, columns, color) {
  const lines = [];
  for (let edge = 0; edge < points.length; edge += 1) {
    const start = points[edge];
    const end = points[(edge + 1) % points.length];
    const edgeLength = Math.hypot(end.x - start.x, end.z - start.z);
    const divisions = Math.max(
      1,
      Math.min(columns, Math.floor(edgeLength / 2)),
    );
    for (let column = 1; column < divisions; column += 1) {
      const ratio = column / divisions;
      const x = start.x + (end.x - start.x) * ratio;
      const z = start.z + (end.z - start.z) * ratio;
      lines.push([
        new Vector3(x, 0.18, z),
        new Vector3(x, Math.max(0.2, heightM - 0.08), z),
      ]);
    }
  }
  if (lines.length === 0) return null;
  const mesh = MeshBuilder.CreateLineSystem(
    name,
    { lines, updatable: false },
    scene,
  );
  mesh.color = Color3.FromHexString(color);
  mesh.alpha = 0.72;
  mesh.isPickable = false;
  mesh.renderingGroupId = 2;
  return mesh;
}

function validateSample(sample) {
  return (
    sample &&
    SAMPLE_ID_PATTERN.test(sample.sampleId || "") &&
    VARIANTS.has(sample.variantId) &&
    sample.palette &&
    [
      sample.palette.primary,
      sample.palette.secondary,
      sample.palette.accent,
    ].every((value) => COLOR_PATTERN.test(value || "")) &&
    Number.isInteger(sample.facade?.rows) &&
    sample.facade.rows >= 1 &&
    sample.facade.rows <= 8 &&
    Number.isInteger(sample.facade.columns) &&
    sample.facade.columns >= 2 &&
    sample.facade.columns <= 12 &&
    TRIMS.has(sample.facade.trim) &&
    CANOPIES.has(sample.facade.canopy)
  );
}

function createSampleVisual(scene, feature, sample, presentationRoot) {
  const points = polygonPoints(feature);
  const heightM = buildingHeight(feature);
  if (!points || heightM === null || !validateSample(sample)) {
    throw new TypeError("The building sample preview is invalid.");
  }
  const prefix = `creator-${feature.id}-${sample.sampleId}`;
  const materials = [
    material(scene, `${prefix}-wall`, sample.palette.primary),
    material(scene, `${prefix}-glass`, sample.palette.secondary, {
      emissive: sample.variantId === "modern" ? 0.08 : 0.035,
    }),
    material(scene, `${prefix}-accent`, sample.palette.accent, {
      emissive: 0.03,
    }),
  ];
  const roofRatio =
    sample.variantId === "modern"
      ? 0.035
      : sample.variantId === "retro"
        ? 0.075
        : 0.055;
  const roofHeight = Math.min(0.58, Math.max(0.18, heightM * roofRatio));
  const wallTop = heightM - roofHeight;
  const meshes = [
    polygonMesh(
      scene,
      `${prefix}-body`,
      points,
      wallTop,
      wallTop,
      materials[0],
    ),
    polygonMesh(
      scene,
      `${prefix}-roof-cap`,
      points,
      heightM,
      roofHeight,
      materials[1],
    ),
  ];

  const rows = Math.max(
    1,
    Math.min(sample.facade.rows, Math.floor(heightM / 1.5)),
  );
  const floorHeight = wallTop / rows;
  for (let row = 0; row < rows; row += 1) {
    const bandRatio =
      sample.facade.trim === "grid"
        ? 0.34
        : sample.facade.trim === "heavy"
          ? 0.2
          : 0.27;
    const bandHeight = Math.min(0.98, Math.max(0.3, floorHeight * bandRatio));
    const topY = Math.min(
      wallTop - 0.08,
      row * floorHeight + floorHeight * 0.72,
    );
    meshes.push(
      polygonMesh(
        scene,
        `${prefix}-window-band-${row}`,
        points,
        topY,
        bandHeight,
        materials[1],
      ),
    );
  }
  const accentHeight = Math.min(0.36, Math.max(0.16, heightM * 0.025));
  const accentTop =
    sample.variantId === "retro"
      ? Math.min(wallTop - 0.04, Math.max(accentHeight, wallTop * 0.34))
      : wallTop - 0.04;
  meshes.push(
    polygonMesh(
      scene,
      `${prefix}-accent-band`,
      points,
      accentTop,
      accentHeight,
      materials[2],
    ),
  );
  const grid = facadeGridLines(
    scene,
    `${prefix}-facade-grid`,
    points,
    wallTop,
    sample.facade.columns,
    sample.palette.accent,
  );
  if (grid) meshes.push(grid);
  for (const mesh of meshes) mesh.renderingGroupId = 1;
  if (grid) grid.renderingGroupId = 2;
  if (presentationRoot) {
    for (const mesh of meshes) mesh.parent = presentationRoot;
  }

  return {
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      for (const value of materials) value.dispose();
    },
  };
}

/**
 * Presentation-only overlay for local Creator samples. Canonical tile meshes,
 * collisions, semantic geometry, and published world data are never mutated.
 */
export function createBabylonBuildingSamplePreview({
  scene,
  semantic,
  presentationRoot = null,
}) {
  if (
    !scene ||
    !Array.isArray(semantic?.features) ||
    (presentationRoot !== null && typeof presentationRoot !== "object")
  ) {
    throw new TypeError(
      "A Babylon scene and semantic feature list are required.",
    );
  }
  const buildings = new Map(
    semantic.features
      .filter((feature) => feature?.kind === "building")
      .map((feature) => [feature.id, feature]),
  );
  let selectedFeatureId = null;
  let activeSampleId = null;
  let highlight = null;
  let visual = null;

  function snapshot() {
    return Object.freeze({
      schemaVersion: 1,
      selectedFeatureId,
      activeSampleId,
    });
  }

  function selectFeature(featureId) {
    const feature = buildings.get(featureId);
    const points = polygonPoints(feature);
    const heightM = buildingHeight(feature);
    if (!feature || !points || heightM === null) return null;
    if (selectedFeatureId === featureId && highlight) return snapshot();
    highlight?.dispose();
    visual?.dispose();
    visual = null;
    activeSampleId = null;
    selectedFeatureId = featureId;
    highlight = highlightLines(
      scene,
      featureId,
      points,
      heightM,
      presentationRoot,
    );
    return snapshot();
  }

  return Object.freeze({
    selectFeature,
    showSample(featureId, sample) {
      const feature = buildings.get(featureId);
      if (!feature || !validateSample(sample)) {
        throw new TypeError("The selected building sample does not exist.");
      }
      selectFeature(featureId);
      const nextVisual = createSampleVisual(
        scene,
        feature,
        sample,
        presentationRoot,
      );
      visual?.dispose();
      visual = nextVisual;
      activeSampleId = sample.sampleId;
      return snapshot();
    },
    clearSample() {
      visual?.dispose();
      visual = null;
      activeSampleId = null;
      return snapshot();
    },
    clear() {
      visual?.dispose();
      highlight?.dispose();
      visual = null;
      highlight = null;
      selectedFeatureId = null;
      activeSampleId = null;
      return snapshot();
    },
    getSnapshot: snapshot,
    dispose() {
      visual?.dispose();
      highlight?.dispose();
      visual = null;
      highlight = null;
    },
  });
}
