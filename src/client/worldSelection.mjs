// @ts-check

const CURATOR_REVIEW_MODE = "curator-review";

/**
 * The browser has one supported local world. Historical release inputs remain
 * available to offline curation tools, but URL parameters cannot reactivate a
 * retired runtime pack.
 */
export const CURRENT_WORLD_SELECTION = Object.freeze({
  key: "nha-trang",
  releaseId: "nha-trang-downtown-v3",
  packId: "nha-trang-downtown-corridor-preview",
  collisionSchemaVersion: 3,
  manifestUrl: "./worlds/nha-trang-downtown-corridor-preview/manifest.json",
});

export function isCuratorReviewMode(mode) {
  return mode === CURATOR_REVIEW_MODE;
}

/**
 * Resolve the single checked-in current world. The URL is accepted only to
 * keep the adapter signature explicit; it never selects a path or release.
 *
 * @param {{ mode: string, url: string }} _input
 */
export function resolveWorldSelection(_input) {
  return CURRENT_WORLD_SELECTION;
}
