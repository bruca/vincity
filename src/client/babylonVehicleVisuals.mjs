// @ts-check

import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { deepFreeze } from "../engine/contracts.mjs";

const VEHICLE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const KINDS = new Set(["scooter", "compact-car", "city-bus"]);
const MAX_UPDATE_SECONDS = 0.25;
const MAX_VISUAL_SPEED_MPS = 60;

function fail(code, message) {
  const error = new Error(message);
  error.name = "BabylonVehicleAnchorError";
  error.code = code;
  throw error;
}

function validateFactoryInput(scene) {
  if (
    !scene ||
    typeof scene.getEngine !== "function" ||
    typeof scene.addTransformNode !== "function"
  ) {
    fail(
      "invalid_vehicle_anchor_scene",
      "Vehicle anchors require a Babylon scene adapter.",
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
      "invalid_vehicle_anchor_id",
      "Vehicle anchors require a safe, stable vehicle ID.",
    );
  }
  if (!KINDS.has(input.kind)) {
    fail(
      "unsupported_vehicle_anchor_kind",
      "Vehicle anchor kind must be scooter, compact-car, or city-bus.",
    );
  }
  return { vehicleId: input.vehicleId, kind: input.kind };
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
      "invalid_vehicle_anchor_update",
      "Vehicle anchor updates require a finite local pose and bounded frame state.",
    );
  }
  return input;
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

function createVehicleAnchor(scene, config, onDispose, presentationRoot) {
  const root = new TransformNode(`vehicle-anchor-${config.vehicleId}`, scene);
  if (presentationRoot) root.parent = presentationRoot;
  root.metadata = {
    vincityVehicleAnchor: {
      schemaVersion: 1,
      vehicleId: config.vehicleId,
      kind: config.kind,
      assetPolicy: "registered-assets-only",
      generatedMeshCount: 0,
      presentationOnly: true,
    },
  };

  let disposed = false;
  let enabled = true;
  let highlighted = false;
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
        "vehicle_anchor_disposed",
        "A disposed vehicle anchor cannot be updated.",
      );
    }
  };

  return Object.freeze({
    vehicleId: config.vehicleId,
    kind: config.kind,
    root,
    summary: deepFreeze({
      schemaVersion: 1,
      vehicleId: config.vehicleId,
      kind: config.kind,
      assetPolicy: "registered-assets-only",
      generatedMeshCount: 0,
      presentationOnly: true,
    }),
    get state() {
      return snapshot;
    },
    update(input) {
      assertActive();
      const value = validateUpdate(input);
      root.position.set(value.x, value.y, value.z);
      root.rotation.y = value.yawRad;
      snapshot = stateSnapshot(config, value, enabled, highlighted);
      return snapshot;
    },
    setHighlighted(value) {
      assertActive();
      if (typeof value !== "boolean") {
        fail(
          "invalid_vehicle_anchor_highlight",
          "Vehicle anchor highlight state must be boolean.",
        );
      }
      highlighted = value;
      snapshot = deepFreeze({ ...snapshot, highlighted });
      return snapshot;
    },
    setEnabled(value) {
      assertActive();
      if (typeof value !== "boolean") {
        fail(
          "invalid_vehicle_anchor_enabled",
          "Vehicle anchor enabled state must be boolean.",
        );
      }
      enabled = value;
      root.setEnabled(enabled);
      snapshot = deepFreeze({ ...snapshot, enabled });
      return snapshot;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.dispose(false, false);
      onDispose(config.vehicleId);
    },
  });
}

/**
 * Babylon-only pose anchors for the logical fleet. This adapter deliberately
 * creates no meshes or materials. Exact registered assets may attach to an
 * anchor; a missing or rejected asset never revives procedural fallback art.
 */
export function createBabylonVehicleAnchorFactory(
  scene,
  { presentationRoot = null } = {},
) {
  validateFactoryInput(scene);
  if (presentationRoot !== null && typeof presentationRoot !== "object") {
    fail(
      "invalid_vehicle_anchor_parent",
      "Vehicle presentation root must be a Babylon node.",
    );
  }
  const anchors = new Map();
  let disposed = false;
  const assertActive = () => {
    if (disposed) {
      fail(
        "vehicle_anchor_factory_disposed",
        "A disposed vehicle anchor factory cannot create instances.",
      );
    }
  };
  return Object.freeze({
    get count() {
      return anchors.size;
    },
    get generatedMeshCount() {
      return 0;
    },
    create(input) {
      assertActive();
      const config = validateCreateInput(input);
      if (anchors.has(config.vehicleId)) {
        fail(
          "duplicate_vehicle_anchor_id",
          "Each vehicle anchor instance requires a unique vehicle ID.",
        );
      }
      const anchor = createVehicleAnchor(
        scene,
        config,
        (vehicleId) => {
          anchors.delete(vehicleId);
        },
        presentationRoot,
      );
      anchors.set(config.vehicleId, anchor);
      return anchor;
    },
    get(vehicleId) {
      return anchors.get(vehicleId) || null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const anchor of [...anchors.values()]) anchor.dispose();
      anchors.clear();
    },
  });
}

export const BABYLON_VEHICLE_ANCHOR_LIMITS = deepFreeze({
  maxUpdateSeconds: MAX_UPDATE_SECONDS,
  maxVisualSpeedMps: MAX_VISUAL_SPEED_MPS,
  supportedKinds: [...KINDS],
  generatedMeshCount: 0,
});
