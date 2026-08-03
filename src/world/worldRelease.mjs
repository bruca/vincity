import {
  EngineContractError,
  assertIdentifier,
  assertVersion,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";

const SOURCE_LICENSES = new Set([
  "Apache-2.0",
  "CC-BY-4.0",
  "CC0-1.0",
  "CDLA-Permissive-2.0",
  "ODbL-1.0",
]);

function assertCoordinate(value, min, max, label) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    throw new EngineContractError(
      "invalid_bounds",
      `${label} is outside the valid coordinate range.`,
    );
  }
}

export function defineWorldRelease(input) {
  const release = cloneJson(input, "world release");
  assertIdentifier(release.id, "world release id");
  assertVersion(release.version, "world release version");
  if (!["planned", "preview", "published"].includes(release.status)) {
    throw new EngineContractError(
      "invalid_release_status",
      "World release status must be planned, preview, or published.",
    );
  }
  if (
    release.storageCrs !== "EPSG:4326" ||
    release.gameplayCrs !== "EPSG:32649" ||
    release.center?.crs !== "EPSG:4326"
  ) {
    throw new EngineContractError(
      "invalid_coordinate_system",
      "World releases must label WGS84 storage and UTM 49N gameplay coordinates.",
    );
  }
  assertCoordinate(release.center.longitude, -180, 180, "center longitude");
  assertCoordinate(release.center.latitude, -90, 90, "center latitude");
  if (!Array.isArray(release.bounds) || release.bounds.length !== 4) {
    throw new EngineContractError(
      "invalid_bounds",
      "World release bounds must be [minLon, minLat, maxLon, maxLat].",
    );
  }
  const [minLon, minLat, maxLon, maxLat] = release.bounds;
  assertCoordinate(minLon, -180, 180, "minLon");
  assertCoordinate(maxLon, -180, 180, "maxLon");
  assertCoordinate(minLat, -90, 90, "minLat");
  assertCoordinate(maxLat, -90, 90, "maxLat");
  if (minLon >= maxLon || minLat >= maxLat) {
    throw new EngineContractError(
      "invalid_bounds",
      "World release minimum bounds must be less than maximum bounds.",
    );
  }
  if (!Array.isArray(release.sources) || release.sources.length === 0) {
    throw new EngineContractError(
      "missing_sources",
      "World releases require at least one licensed source.",
    );
  }
  const sourceIds = new Set();
  for (const source of release.sources) {
    assertIdentifier(source.id, "world source id");
    if (sourceIds.has(source.id)) {
      throw new EngineContractError(
        "duplicate_source",
        `World source ${source.id} is duplicated.`,
      );
    }
    sourceIds.add(source.id);
    if (!SOURCE_LICENSES.has(source.license)) {
      throw new EngineContractError(
        "unsupported_source_license",
        `World source ${source.id} has an unreviewed license.`,
      );
    }
    if (!/^https:\/\//.test(source.url) || !source.attribution?.trim()) {
      throw new EngineContractError(
        "incomplete_source_provenance",
        `World source ${source.id} requires an HTTPS URL and attribution.`,
      );
    }
  }
  if (!Array.isArray(release.artifacts)) {
    throw new EngineContractError(
      "invalid_artifacts",
      "World release artifacts must be an array.",
    );
  }
  if (release.status === "published" && release.artifacts.length === 0) {
    throw new EngineContractError(
      "missing_artifacts",
      "A published world release must contain immutable artifacts.",
    );
  }
  for (const artifact of release.artifacts) {
    assertIdentifier(artifact.id, "world artifact id");
    if (!/^sha256:[a-f0-9]{64}$/.test(artifact.digest)) {
      throw new EngineContractError(
        "invalid_artifact_digest",
        `World artifact ${artifact.id} requires a SHA-256 digest.`,
      );
    }
  }
  return deepFreeze(release);
}
