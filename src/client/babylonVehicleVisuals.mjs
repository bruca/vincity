// @ts-check

import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { deepFreeze } from "../engine/contracts.mjs";

const VEHICLE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const KINDS = new Set(["scooter", "compact-car", "city-bus"]);
const VARIANTS = new Set(["jade", "coral", "sky", "sand"]);
const MAX_UPDATE_SECONDS = 0.25;
const MAX_VISUAL_SPEED_MPS = 60;

const VARIANT_COLORS = deepFreeze({
  jade: [0.055, 0.42, 0.34],
  coral: [0.76, 0.2, 0.14],
  sky: [0.12, 0.42, 0.66],
  sand: [0.72, 0.57, 0.34],
});

export const BABYLON_VEHICLE_VISUAL_SPECS = deepFreeze({
  scooter: {
    kind: "scooter",
    label: "Mock scooter",
    dimensionsM: { width: 0.72, height: 1.52, length: 1.88 },
    wheelRadiusM: 0.27,
    wheelCount: 2,
    maximumMeshCount: 11,
  },
  "compact-car": {
    kind: "compact-car",
    label: "Mock compact car",
    dimensionsM: { width: 1.72, height: 1.55, length: 3.8 },
    wheelRadiusM: 0.34,
    wheelCount: 4,
    maximumMeshCount: 15,
  },
  "city-bus": {
    kind: "city-bus",
    label: "Mock city bus",
    dimensionsM: { width: 2.45, height: 3.15, length: 8.8 },
    wheelRadiusM: 0.48,
    wheelCount: 6,
    maximumMeshCount: 19,
  },
});

function fail(code, message) {
  const error = new Error(message);
  error.name = "BabylonVehicleVisualError";
  error.code = code;
  throw error;
}

function color(values) {
  return new Color3(values[0], values[1], values[2]);
}

function validateFactoryInput(scene) {
  if (
    !scene ||
    typeof scene.getEngine !== "function" ||
    typeof scene.addTransformNode !== "function"
  ) {
    fail(
      "invalid_vehicle_visual_scene",
      "Vehicle visuals require a Babylon scene adapter.",
    );
  }
}

function validateCreateInput(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !VEHICLE_ID_PATTERN.test(input.vehicleId || "")
  ) {
    fail(
      "invalid_vehicle_visual_id",
      "Vehicle visuals require a safe, stable vehicle ID.",
    );
  }
  if (!KINDS.has(input.kind)) {
    fail(
      "unsupported_vehicle_visual_kind",
      "Vehicle visual kind must be scooter, compact-car, or city-bus.",
    );
  }
  const variant = input.variant || "jade";
  if (!VARIANTS.has(variant)) {
    fail(
      "unsupported_vehicle_visual_variant",
      "Vehicle visual variant is not supported.",
    );
  }
  return { vehicleId: input.vehicleId, kind: input.kind, variant };
}

function validateUpdate(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    ![input.x, input.y, input.z, input.yawRad, input.speedMps].every(
      Number.isFinite,
    ) ||
    Math.abs(input.speedMps) > MAX_VISUAL_SPEED_MPS ||
    !Number.isFinite(input.deltaSeconds) ||
    input.deltaSeconds < 0 ||
    input.deltaSeconds > MAX_UPDATE_SECONDS ||
    typeof input.parked !== "boolean" ||
    typeof input.interactionAvailable !== "boolean"
  ) {
    fail(
      "invalid_vehicle_visual_update",
      "Vehicle visual updates require a finite local pose and bounded frame state.",
    );
  }
  return input;
}

function createContext(scene, config) {
  const prefix = `vehicle-${config.vehicleId}`;
  const root = new TransformNode(prefix, scene);
  root.metadata = {
    vincityVehicle: {
      schemaVersion: 1,
      vehicleId: config.vehicleId,
      kind: config.kind,
      presentationOnly: true,
    },
  };
  const meshes = [];
  const materials = [];
  const material = (name, diffuse, emissive = null, alpha = 1) => {
    const value = new StandardMaterial(`${prefix}-${name}`, scene);
    value.diffuseColor = color(diffuse);
    value.specularColor = new Color3(0.2, 0.23, 0.22);
    if (emissive) value.emissiveColor = color(emissive);
    value.alpha = alpha;
    materials.push(value);
    return value;
  };
  const attach = (mesh) => {
    mesh.parent = root;
    mesh.isPickable = false;
    meshes.push(mesh);
    return mesh;
  };
  return { scene, prefix, root, meshes, materials, material, attach };
}

function box(context, name, dimensions, position, material) {
  const mesh = context.attach(
    MeshBuilder.CreateBox(
      `${context.prefix}-${name}`,
      {
        width: dimensions[0],
        height: dimensions[1],
        depth: dimensions[2],
      },
      context.scene,
    ),
  );
  mesh.position.set(position[0], position[1], position[2]);
  mesh.material = material;
  return mesh;
}

function sphere(context, name, diameters, position, material, segments = 10) {
  const mesh = context.attach(
    MeshBuilder.CreateSphere(
      `${context.prefix}-${name}`,
      {
        diameterX: diameters[0],
        diameterY: diameters[1],
        diameterZ: diameters[2],
        segments,
      },
      context.scene,
    ),
  );
  mesh.position.set(position[0], position[1], position[2]);
  mesh.material = material;
  return mesh;
}

function cylinder(
  context,
  name,
  height,
  diameter,
  position,
  rotation,
  material,
  tessellation = 12,
) {
  const mesh = context.attach(
    MeshBuilder.CreateCylinder(
      `${context.prefix}-${name}`,
      { height, diameter, tessellation },
      context.scene,
    ),
  );
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.material = material;
  return mesh;
}

function createMaterials(context, variant) {
  const materials = {
    body: context.material("body", VARIANT_COLORS[variant]),
    bodyLight: context.material("body-light", [0.82, 0.78, 0.64]),
    glass: context.material("glass", [0.12, 0.26, 0.3], [0.02, 0.05, 0.06]),
    rubber: context.material("rubber", [0.025, 0.032, 0.03]),
    metal: context.material("metal", [0.48, 0.53, 0.51]),
    lamp: context.material("lamp", [0.96, 0.8, 0.38], [0.42, 0.24, 0.04]),
    tail: context.material("tail", [0.7, 0.05, 0.035], [0.3, 0.01, 0.005]),
    marker: context.material(
      "interaction-marker",
      [0.96, 0.57, 0.16],
      [0.38, 0.13, 0.01],
      0.82,
    ),
    pickProxy: context.material("pick-proxy", [0.02, 0.04, 0.035], null, 0.001),
  };
  materials.pickProxy.disableLighting = true;
  return materials;
}

function wheel(context, name, position, radiusM, materials) {
  return cylinder(
    context,
    name,
    radiusM * 0.48,
    radiusM * 2,
    position,
    [0, 0, Math.PI / 2],
    materials.rubber,
    14,
  );
}

function buildScooter(context, materials, spec) {
  const wheels = [
    wheel(
      context,
      "wheel-front",
      [0, 0.28, -0.64],
      spec.wheelRadiusM,
      materials,
    ),
    wheel(context, "wheel-rear", [0, 0.28, 0.64], spec.wheelRadiusM, materials),
  ];
  box(context, "deck", [0.48, 0.12, 1.18], [0, 0.44, 0.06], materials.body);
  sphere(context, "body", [0.58, 0.68, 0.72], [0, 0.67, 0.3], materials.body);
  const shield = box(
    context,
    "front-shield",
    [0.54, 0.68, 0.18],
    [0, 0.82, -0.38],
    materials.bodyLight,
  );
  shield.rotation.x = -0.12;
  box(context, "saddle", [0.43, 0.16, 0.62], [0, 1.02, 0.24], materials.rubber);
  cylinder(
    context,
    "steering-column",
    0.72,
    0.075,
    [0, 1.08, -0.48],
    [-0.16, 0, 0],
    materials.metal,
    10,
  );
  cylinder(
    context,
    "handlebar",
    0.58,
    0.06,
    [0, 1.42, -0.55],
    [0, 0, Math.PI / 2],
    materials.metal,
    10,
  );
  sphere(
    context,
    "headlamp",
    [0.2, 0.2, 0.11],
    [0, 1.28, -0.61],
    materials.lamp,
    8,
  );
  return wheels;
}

function buildCompactCar(context, materials, spec) {
  const wheels = [];
  for (const x of [-0.72, 0.72]) {
    for (const z of [-1.15, 1.15]) {
      wheels.push(
        wheel(
          context,
          `wheel-${x < 0 ? "left" : "right"}-${z < 0 ? "front" : "rear"}`,
          [x, 0.36, z],
          spec.wheelRadiusM,
          materials,
        ),
      );
    }
  }
  box(context, "lower-body", [1.7, 0.52, 3.65], [0, 0.55, 0], materials.body);
  box(context, "hood", [1.58, 0.3, 0.9], [0, 0.9, -1.34], materials.body);
  box(context, "cabin", [1.48, 0.68, 1.75], [0, 1.1, 0.15], materials.glass);
  box(context, "roof", [1.5, 0.12, 1.55], [0, 1.47, 0.18], materials.body);
  box(
    context,
    "front-lamps",
    [1.2, 0.16, 0.06],
    [0, 0.67, -1.85],
    materials.lamp,
  );
  box(
    context,
    "rear-lamps",
    [1.22, 0.16, 0.06],
    [0, 0.67, 1.85],
    materials.tail,
  );
  return wheels;
}

function buildCityBus(context, materials, spec) {
  const wheels = [];
  for (const x of [-1.05, 1.05]) {
    for (const z of [-3.18, 0.2, 3.18]) {
      wheels.push(
        wheel(
          context,
          `wheel-${x < 0 ? "left" : "right"}-${String(z).replace("-", "n").replace(".", "p")}`,
          [x, 0.5, z],
          spec.wheelRadiusM,
          materials,
        ),
      );
    }
  }
  box(context, "body", [2.4, 1.25, 8.7], [0, 1.15, 0], materials.body);
  box(
    context,
    "window-band-left",
    [0.06, 0.86, 6.95],
    [-1.19, 2.15, 0],
    materials.glass,
  );
  box(
    context,
    "window-band-right",
    [0.06, 0.86, 6.95],
    [1.19, 2.15, 0],
    materials.glass,
  );
  box(
    context,
    "windshield",
    [2.08, 0.9, 0.06],
    [0, 2.13, -4.37],
    materials.glass,
  );
  box(
    context,
    "rear-window",
    [2.08, 0.72, 0.06],
    [0, 2.12, 4.37],
    materials.glass,
  );
  box(context, "roof", [2.42, 0.14, 8.35], [0, 3.08, 0], materials.bodyLight);
  box(
    context,
    "door",
    [0.05, 1.75, 1.22],
    [1.19, 1.25, -2.25],
    materials.glass,
  );
  box(
    context,
    "front-lamps",
    [1.65, 0.18, 0.06],
    [0, 0.82, -4.37],
    materials.lamp,
  );
  box(
    context,
    "rear-lamps",
    [1.68, 0.18, 0.06],
    [0, 0.82, 4.37],
    materials.tail,
  );
  return wheels;
}

function createInteractionMarker(context, materials, spec) {
  const marker = context.attach(
    MeshBuilder.CreateTorus(
      `${context.prefix}-parked-interaction-marker`,
      { diameter: 0.88, thickness: 0.075, tessellation: 20 },
      context.scene,
    ),
  );
  marker.position.set(spec.dimensionsM.width / 2 + 0.62, 0.045, 0);
  marker.material = materials.marker;
  marker.metadata = {
    vincityInteractionMarker: {
      schemaVersion: 1,
      action: "vehicle.enter-exit",
      presentationOnly: true,
    },
  };
  return marker;
}

function createPickProxy(context, materials, spec, config) {
  const proxy = MeshBuilder.CreateBox(
    `${context.prefix}-pick-proxy`,
    {
      width: spec.dimensionsM.width,
      height: spec.dimensionsM.height,
      depth: spec.dimensionsM.length,
    },
    context.scene,
  );
  proxy.parent = context.root;
  proxy.position.y = spec.dimensionsM.height / 2;
  proxy.isPickable = true;
  proxy.visibility = 0.001;
  proxy.material = materials.pickProxy;
  proxy.metadata = {
    vincityVehiclePickProxy: {
      schemaVersion: 1,
      vehicleId: config.vehicleId,
      kind: config.kind,
      presentationOnly: true,
    },
  };
  context.meshes.push(proxy);
  return proxy;
}

function stateSnapshot(config, input, enabled, highlighted) {
  return deepFreeze({
    schemaVersion: 1,
    vehicleId: config.vehicleId,
    kind: config.kind,
    localPose: {
      x: input.x,
      y: input.y,
      z: input.z,
      yawRad: input.yawRad,
    },
    speedMps: input.speedMps,
    parked: input.parked,
    interactionAvailable: input.interactionAvailable,
    enabled,
    highlighted,
  });
}

function createVehicleVisual(scene, config, onDispose, presentationRoot) {
  const spec = BABYLON_VEHICLE_VISUAL_SPECS[config.kind];
  const context = createContext(scene, config);
  if (presentationRoot) context.root.parent = presentationRoot;
  const materials = createMaterials(context, config.variant);
  const wheels =
    config.kind === "scooter"
      ? buildScooter(context, materials, spec)
      : config.kind === "compact-car"
        ? buildCompactCar(context, materials, spec)
        : buildCityBus(context, materials, spec);
  const marker = createInteractionMarker(context, materials, spec);
  createPickProxy(context, materials, spec, config);
  if (context.meshes.length > spec.maximumMeshCount) {
    fail(
      "vehicle_visual_budget_exceeded",
      `${config.kind} exceeded its procedural mesh budget.`,
    );
  }
  let disposed = false;
  let enabled = true;
  let highlighted = false;
  let wheelTravelM = 0;
  let snapshot = stateSnapshot(
    config,
    {
      x: 0,
      y: 0,
      z: 0,
      yawRad: 0,
      speedMps: 0,
      deltaSeconds: 0,
      parked: true,
      interactionAvailable: true,
    },
    enabled,
    highlighted,
  );

  const assertActive = () => {
    if (disposed) {
      fail(
        "vehicle_visual_disposed",
        "A disposed vehicle visual cannot be updated.",
      );
    }
  };

  return Object.freeze({
    vehicleId: config.vehicleId,
    kind: config.kind,
    root: context.root,
    summary: deepFreeze({
      schemaVersion: 1,
      vehicleId: config.vehicleId,
      kind: config.kind,
      label: spec.label,
      dimensionsM: spec.dimensionsM,
      meshCount: context.meshes.length,
      wheelCount: wheels.length,
      presentationOnly: true,
    }),
    get state() {
      return snapshot;
    },
    update(input) {
      assertActive();
      const value = validateUpdate(input);
      context.root.position.set(value.x, value.y, value.z);
      context.root.rotation.y = value.yawRad;
      wheelTravelM += value.speedMps * value.deltaSeconds;
      for (const valueWheel of wheels) {
        valueWheel.rotation.x = wheelTravelM / spec.wheelRadiusM;
      }
      marker.setEnabled(enabled && value.parked && value.interactionAvailable);
      snapshot = stateSnapshot(config, value, enabled, highlighted);
      return snapshot;
    },
    setHighlighted(value) {
      assertActive();
      if (typeof value !== "boolean") {
        fail(
          "invalid_vehicle_visual_highlight",
          "Vehicle highlight state must be boolean.",
        );
      }
      highlighted = value;
      marker.scaling.setAll(value ? 1.18 : 1);
      snapshot = deepFreeze({ ...snapshot, highlighted });
      return snapshot;
    },
    setEnabled(value) {
      assertActive();
      if (typeof value !== "boolean") {
        fail(
          "invalid_vehicle_visual_enabled",
          "Vehicle enabled state must be boolean.",
        );
      }
      enabled = value;
      context.root.setEnabled(enabled);
      snapshot = deepFreeze({ ...snapshot, enabled });
      return snapshot;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      context.root.dispose(false, false);
      for (const value of context.materials) value.dispose();
      onDispose(config.vehicleId);
    },
  });
}

/**
 * Babylon-only adapter that owns procedural presentation nodes for a fleet.
 * It does not decide vehicle authority, entry eligibility, movement, or saving.
 */
export function createBabylonVehicleVisualFactory(
  scene,
  { presentationRoot = null } = {},
) {
  validateFactoryInput(scene);
  if (presentationRoot !== null && typeof presentationRoot !== "object") {
    fail(
      "invalid_vehicle_visual_parent",
      "Vehicle presentation root must be a Babylon node.",
    );
  }
  const visuals = new Map();
  let disposed = false;
  const assertActive = () => {
    if (disposed) {
      fail(
        "vehicle_visual_factory_disposed",
        "A disposed vehicle visual factory cannot create instances.",
      );
    }
  };
  return Object.freeze({
    get count() {
      return visuals.size;
    },
    create(input) {
      assertActive();
      const config = validateCreateInput(input);
      if (visuals.has(config.vehicleId)) {
        fail(
          "duplicate_vehicle_visual_id",
          "Each vehicle visual instance requires a unique vehicle ID.",
        );
      }
      const visual = createVehicleVisual(
        scene,
        config,
        (vehicleId) => {
          visuals.delete(vehicleId);
        },
        presentationRoot,
      );
      visuals.set(config.vehicleId, visual);
      return visual;
    },
    get(vehicleId) {
      return visuals.get(vehicleId) || null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const visual of [...visuals.values()]) visual.dispose();
      visuals.clear();
    },
  });
}

export const BABYLON_VEHICLE_VISUAL_LIMITS = deepFreeze({
  maxUpdateSeconds: MAX_UPDATE_SECONDS,
  maxVisualSpeedMps: MAX_VISUAL_SPEED_MPS,
  supportedKinds: [...KINDS],
  supportedVariants: [...VARIANTS],
});
