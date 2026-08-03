// @ts-check

const DEVELOPMENT_PREVIEW_MODE = "development-preview";
const CURATOR_REVIEW_MODE = "curator-review";
const DEFAULT_WORLD_KEY = "downtown";

const WORLD_SELECTIONS = Object.freeze({
  downtown: Object.freeze({
    key: "downtown",
    releaseId: "nha-trang-core-v1",
    packId: "nha-trang-downtown-preview",
    manifestUrl: "./worlds/nha-trang-downtown-preview/manifest.json",
    temporary: false,
  }),
  northwest: Object.freeze({
    key: "northwest",
    releaseId: "nha-trang-core-v2",
    packId: "nha-trang-downtown-northwest-preview",
    manifestUrl: "./worlds/nha-trang-downtown-northwest-preview/manifest.json",
    temporary: true,
  }),
});

/**
 * Development world selection is intentionally build-mode gated. Production
 * clients always resolve the supported v1 world even if an untrusted URL asks
 * for another pack.
 *
 * @param {string} mode
 */
export function isDevelopmentWorldSelectionEnabled(mode) {
  return mode === DEVELOPMENT_PREVIEW_MODE;
}

export function isCuratorReviewMode(mode) {
  return mode === CURATOR_REVIEW_MODE;
}

/**
 * Resolve only checked-in development packs. Query values never become paths.
 * Missing, repeated, malformed, and unknown selections fail closed to v1.
 *
 * @param {{ mode: string, url: string }} input
 */
export function resolveDevelopmentWorldSelection({ mode, url }) {
  if (isCuratorReviewMode(mode)) {
    return WORLD_SELECTIONS.northwest;
  }
  if (!isDevelopmentWorldSelectionEnabled(mode)) {
    return WORLD_SELECTIONS[DEFAULT_WORLD_KEY];
  }

  let requestedKeys;
  try {
    requestedKeys = new URL(url).searchParams.getAll("world");
  } catch {
    return WORLD_SELECTIONS[DEFAULT_WORLD_KEY];
  }
  if (requestedKeys.length !== 1) {
    return WORLD_SELECTIONS[DEFAULT_WORLD_KEY];
  }
  return (
    WORLD_SELECTIONS[requestedKeys[0]] || WORLD_SELECTIONS[DEFAULT_WORLD_KEY]
  );
}
