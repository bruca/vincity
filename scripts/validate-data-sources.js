#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const projectRoot = path.resolve(__dirname, "..");
const dataRoot = path.join(projectRoot, "data", "world");
const identifierPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const digestPattern = /^[a-f0-9]{64}$/;
const blockedSourcePattern =
  /(?:google\.[^/]+\/maps|maps\.googleapis\.com|streetview|earth\.google)/i;
const reviewedLicenses = new Set([
  "Apache-2.0",
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "CC0-1.0",
  "CDLA-Permissive-2.0",
  "ODbL-1.0",
  "review-required",
]);

function validateWgs84Bbox(values, label) {
  if (
    !Array.isArray(values) ||
    values.length !== 4 ||
    values.some((value) => typeof value !== "number" || !Number.isFinite(value))
  ) {
    throw new Error(
      `${label} must contain four finite numbers ordered as [west, south, east, north].`,
    );
  }

  const [west, south, east, north] = values;
  if (west < -180 || west > 180 || east < -180 || east > 180) {
    throw new Error(`${label} longitudes must be within [-180, 180].`);
  }
  if (south < -90 || south > 90 || north < -90 || north > 90) {
    throw new Error(`${label} latitudes must be within [-90, 90].`);
  }
  if (west >= east || south >= north) {
    throw new Error(`${label} must have west < east and south < north.`);
  }

  return values;
}

function bboxContains(outer, inner) {
  const [outerWest, outerSouth, outerEast, outerNorth] = outer;
  const [innerWest, innerSouth, innerEast, innerNorth] = inner;
  return (
    innerWest >= outerWest &&
    innerSouth >= outerSouth &&
    innerEast <= outerEast &&
    innerNorth <= outerNorth
  );
}

function registryFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return registryFiles(entryPath);
      return entry.name === "DATA_SOURCES.json" ? [entryPath] : [];
    })
    .sort();
}

function validateRegistry(file) {
  const relative = path.relative(projectRoot, file);
  const registry = JSON.parse(fs.readFileSync(file, "utf8"));
  if (registry.schemaVersion !== 1)
    throw new Error(`${relative} has an unknown schema.`);
  if (!identifierPattern.test(registry.worldReleaseId)) {
    throw new Error(`${relative} has an invalid world release id.`);
  }
  if (!["planned", "preview", "published"].includes(registry.status)) {
    throw new Error(`${relative} has an invalid status.`);
  }
  if (
    registry.bounds?.crs !== "EPSG:4326" ||
    registry.bounds?.type !== "bbox" ||
    !Array.isArray(registry.bounds.values) ||
    registry.bounds.values.length !== 4
  ) {
    throw new Error(`${relative} must label source bounds as EPSG:4326.`);
  }
  validateWgs84Bbox(
    registry.bounds.values,
    `${relative} EPSG:4326 source bounds`,
  );
  if (!Array.isArray(registry.sources) || registry.sources.length === 0) {
    throw new Error(`${relative} has no sources.`);
  }
  const ids = new Set();
  for (const source of registry.sources) {
    if (!identifierPattern.test(source.sourceId) || ids.has(source.sourceId)) {
      throw new Error(
        `${relative} contains an invalid or duplicate source id.`,
      );
    }
    ids.add(source.sourceId);
    if (
      !["candidate", "approved", "rejected"].includes(source.review?.status)
    ) {
      throw new Error(
        `${relative}:${source.sourceId} has an invalid review status.`,
      );
    }
    if (!reviewedLicenses.has(source.license?.id)) {
      throw new Error(`${relative}:${source.sourceId} has an unknown license.`);
    }
    if (
      typeof source.homepage !== "string" ||
      !source.homepage.startsWith("https://") ||
      blockedSourcePattern.test(source.homepage) ||
      typeof source.license.url !== "string" ||
      !source.license.url.startsWith("https://")
    ) {
      throw new Error(
        `${relative}:${source.sourceId} has a blocked or invalid source URL.`,
      );
    }
    if (
      !source.title?.trim() ||
      !source.custodian?.trim() ||
      !source.role?.trim() ||
      !source.license.attribution?.trim()
    ) {
      throw new Error(
        `${relative}:${source.sourceId} has incomplete descriptive metadata.`,
      );
    }
    const permissionValues = [
      source.permissions?.commercialUse,
      source.permissions?.modify,
      source.permissions?.redistribute,
      source.permissions?.offlineCache,
    ];
    if (
      permissionValues.some(
        (value) => value !== true && value !== false && value !== null,
      )
    ) {
      throw new Error(
        `${relative}:${source.sourceId} has invalid permission metadata.`,
      );
    }
    if (source.review.status === "approved") {
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(source.acquiredAt) ||
        !digestPattern.test(source.artifact?.sha256) ||
        !Number.isSafeInteger(source.artifact?.bytes) ||
        source.artifact.bytes <= 0 ||
        permissionValues.some((value) => value !== true)
      ) {
        throw new Error(
          `${relative}:${source.sourceId} has incomplete approved provenance.`,
        );
      }
      if (
        source.license.id === "review-required" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(source.review.reviewedAt)
      ) {
        throw new Error(
          `${relative}:${source.sourceId} needs a resolved licence and review.`,
        );
      }
      if (
        source.artifact.bounds?.crs !== "EPSG:4326" ||
        source.artifact.bounds?.type !== "bbox"
      ) {
        throw new Error(
          `${relative}:${source.sourceId} must label approved artifact bounds as an EPSG:4326 bbox.`,
        );
      }
      const artifactBounds = validateWgs84Bbox(
        source.artifact.bounds.values,
        `${relative}:${source.sourceId} EPSG:4326 artifact bounds`,
      );
      if (!bboxContains(registry.bounds.values, artifactBounds)) {
        throw new Error(
          `${relative}:${source.sourceId} approved artifact bounds must be contained within the release registry bounds.`,
        );
      }
      const artifactPath = path.resolve(
        projectRoot,
        source.artifact.path || "",
      );
      if (
        !source.artifact.path?.startsWith("data/world/") ||
        !artifactPath.startsWith(`${dataRoot}${path.sep}`) ||
        !fs.existsSync(artifactPath)
      ) {
        throw new Error(
          `${relative}:${source.sourceId} has a missing or unsafe artifact path.`,
        );
      }
      const artifactBytes = fs.readFileSync(artifactPath);
      const digest = crypto
        .createHash("sha256")
        .update(artifactBytes)
        .digest("hex");
      if (
        artifactBytes.length !== source.artifact.bytes ||
        digest !== source.artifact.sha256
      ) {
        throw new Error(
          `${relative}:${source.sourceId} artifact bytes do not match its registry.`,
        );
      }
    }
  }
  if (registry.status === "published") {
    if (!registry.sources.some(({ review }) => review.status === "approved")) {
      throw new Error(`${relative} publishes no approved source.`);
    }
    if (!Array.isArray(registry.artifacts) || registry.artifacts.length === 0) {
      throw new Error(`${relative} publishes no content-addressed artifact.`);
    }
  }
  return registry;
}

function validateBuildJobSource(job) {
  if (
    !job ||
    typeof job !== "object" ||
    Array.isArray(job) ||
    !identifierPattern.test(job.releaseId) ||
    !job.source ||
    typeof job.source !== "object" ||
    Array.isArray(job.source) ||
    !identifierPattern.test(job.source.registrySourceId)
  ) {
    throw new Error(
      "World build job needs a valid release id and registry source id.",
    );
  }

  const registryFile = path.join(dataRoot, job.releaseId, "DATA_SOURCES.json");
  if (!fs.existsSync(registryFile)) {
    throw new Error(
      `World build ${job.jobId || "job"} has no source registry for release ${job.releaseId}.`,
    );
  }
  const registry = validateRegistry(registryFile);
  if (registry.worldReleaseId !== job.releaseId) {
    throw new Error(
      `${path.relative(projectRoot, registryFile)} does not belong to release ${job.releaseId}.`,
    );
  }

  const jobLabel = `World build ${job.jobId || "job"}`;
  const jobBounds = validateWgs84Bbox(job.bounds, `${jobLabel} bounds`);
  const [releaseWest, releaseSouth, releaseEast, releaseNorth] =
    registry.bounds.values;
  if (
    !bboxContains(
      [releaseWest, releaseSouth, releaseEast, releaseNorth],
      jobBounds,
    )
  ) {
    throw new Error(
      `${jobLabel} bounds must be contained within the EPSG:4326 registry bounds for release ${job.releaseId}.`,
    );
  }

  const validateJobSourceRecord = (jobSource) => {
    if (
      !jobSource ||
      typeof jobSource !== "object" ||
      Array.isArray(jobSource) ||
      !identifierPattern.test(jobSource.registrySourceId)
    ) {
      throw new Error(`${jobLabel} contains an invalid registered source.`);
    }
    const matches = registry.sources.filter(
      ({ sourceId }) => sourceId === jobSource.registrySourceId,
    );
    if (matches.length !== 1) {
      throw new Error(
        `World build ${job.jobId || "job"} must reference exactly one registered source named ${jobSource.registrySourceId}.`,
      );
    }
    const source = matches[0];
    if (source.review.status !== "approved") {
      throw new Error(
        `World build ${job.jobId || "job"} source ${source.sourceId} is not approved.`,
      );
    }
    if (!bboxContains(source.artifact.bounds.values, jobBounds)) {
      throw new Error(
        `${jobLabel} bounds must be contained within approved source artifact bounds for ${source.sourceId}.`,
      );
    }
    const expectedFields = {
      path: source.artifact.path,
      sha256: source.artifact.sha256,
      bytes: source.artifact.bytes,
      license: source.license.id,
      attribution: source.license.attribution,
      acquiredAt: source.acquiredAt,
      ...(source.datasetRelease
        ? { datasetRelease: source.datasetRelease }
        : {}),
    };
    const mismatches = Object.entries(expectedFields)
      .filter(([field, expected]) => jobSource[field] !== expected)
      .map(([field]) => field);
    if (mismatches.length > 0) {
      throw new Error(
        `World build ${job.jobId || "job"} source ${source.sourceId} differs from its approved registry record: ${mismatches.join(", ")}.`,
      );
    }
    return source;
  };

  const source = validateJobSourceRecord(job.source);
  if (job.schemaVersion === 2) {
    validateJobSourceRecord(job.buildingSource);
  }
  return source;
}

function validateAll(directory = dataRoot) {
  const files = registryFiles(directory);
  if (files.length === 0)
    throw new Error("No world data source registries found.");
  files.forEach(validateRegistry);
  return files.length;
}

if (require.main === module) {
  const count = validateAll();
  console.log(`Validated ${count} world data source registry.`);
}

module.exports = {
  registryFiles,
  validateAll,
  validateBuildJobSource,
  validateRegistry,
};
