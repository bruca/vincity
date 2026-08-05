// @ts-check

const CAMERA_MODES = new Set(["overview", "street"]);
const TRANSPORT_KINDS = new Set(["walking", "scooter", "car", "bus"]);
const WALKING_MOTIONS = new Set(["stopped", "turning", "walking", "sprinting"]);

export const STREET_PLAYER_PRESENTATION_SCALE = 0.72;
export const DISABLED_SHADOW_DARKNESS = 1;

const DISABLED_SHADOW_PRESENTATION = Object.freeze({
  state: "disabled",
  darkness: DISABLED_SHADOW_DARKNESS,
});

/**
 * Keep overview proportions unchanged while making the close third-person
 * character less dominant. This is renderer-only and never changes collision.
 *
 * @param {string} cameraMode
 */
export function playerPresentationScaleForMode(cameraMode) {
  if (!CAMERA_MODES.has(cameraMode)) {
    throw new TypeError("Player presentation requires a known camera mode.");
  }
  return cameraMode === "street" ? STREET_PLAYER_PRESENTATION_SCALE : 1;
}

/**
 * The current preview deliberately has no live shadow map. This avoids
 * camera-dependent shimmer on buildings, roads, and sidewalks in both modes.
 *
 * @param {{transport:string, motion:string}} state
 */
export function shadowPresentationForMotion({ transport, motion }) {
  if (!TRANSPORT_KINDS.has(transport) || !WALKING_MOTIONS.has(motion)) {
    throw new TypeError("Shadow presentation requires a valid player motion.");
  }
  return DISABLED_SHADOW_PRESENTATION;
}
